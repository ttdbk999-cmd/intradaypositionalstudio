import type {
  CandleBar,
  CapTier,
  ThreeVolBarPoint,
  ThreeVolScannerResponse,
  ThreeVolSeriesResponse,
  ThreeVolStockRow,
  ThreeVolTimeframe,
  ThreeVolTimeMode,
} from '../types/market.js';

const IST_OFFSET_MS = 19800 * 1000;

export interface ThreeVolConfig {
  timeframe: ThreeVolTimeframe;
  timeLength?: number; // default 10 (tvta.relativeVolume length)
  timeMode?: ThreeVolTimeMode; // default 'Cumulative'
  adjustRealtime?: boolean; // default true
  lsmaLength?: number; // default 50
  avgLength?: number; // default 30
  showLsma21?: boolean; // default true
  showLsma6?: boolean; // default true
  atrLength?: number; // default 10
  atrMultiplier?: number; // default 3
  bandwidth?: number; // default 0.10
  steps?: number; // default 100
  kdeThresholdPct?: number; // default 70
  barLength?: number; // default 25
  thresholdEnabled?: boolean; // default false
}

export interface ThreeVolStockInput {
  symbol: string;
  sector: string;
  tier: CapTier;
  ltp: number;
  liveChangePct: number;
  dayVolume: number;
  bars: CandleBar[];
}

function getIstParts(tsMs: number): { dateIso: string; timeIst: string; slotMin: number } {
  const d = new Date(tsMs + IST_OFFSET_MS);
  const iso = d.toISOString();
  return {
    dateIso: iso.slice(0, 10),
    timeIst: iso.slice(11, 19),
    slotMin: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

function tfMinutes(tf: ThreeVolTimeframe): number {
  if (tf === '5m') return 5;
  if (tf === '15m') return 15;
  if (tf === '1h') return 60;
  return 375;
}

function round2(v: number | null): number | null {
  if (v === null || !Number.isFinite(v)) return null;
  return Number(v.toFixed(2));
}

function round1(v: number | null): number | null {
  if (v === null || !Number.isFinite(v)) return null;
  return Number(v.toFixed(1));
}

/** Exact Pine ta.sma over non-null sliding window */
function pineSma(src: Array<number | null>, len: number): Array<number | null> {
  const n = src.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (len <= 0) return out;
  for (let i = len - 1; i < n; i++) {
    let sum = 0;
    let valid = true;
    for (let k = i - len + 1; k <= i; k++) {
      const v = src[k];
      if (v === null || !Number.isFinite(v)) {
        valid = false;
        break;
      }
      sum += v;
    }
    if (valid) out[i] = sum / len;
  }
  return out;
}

/** Exact Pine ta.wma (weights 1..len) */
function pineWma(src: Array<number | null>, len: number): Array<number | null> {
  const n = src.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (len <= 0) return out;
  const norm = (len * (len + 1)) / 2;
  for (let i = len - 1; i < n; i++) {
    let sum = 0;
    let valid = true;
    for (let j = 0; j < len; j++) {
      const v = src[i - len + 1 + j];
      if (v === null || !Number.isFinite(v)) {
        valid = false;
        break;
      }
      sum += v * (j + 1);
    }
    if (valid) out[i] = sum / norm;
  }
  return out;
}

/** Exact Pine ta.linreg(source, length, offset=0) */
function pineLinreg(src: Array<number | null>, len: number): Array<number | null> {
  const n = src.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (len <= 1) {
    for (let i = 0; i < n; i++) out[i] = src[i];
    return out;
  }
  const sumX = ((len - 1) * len) / 2;
  const sumX2 = ((len - 1) * len * (2 * len - 1)) / 6;
  const denom = len * sumX2 - sumX * sumX;
  for (let i = len - 1; i < n; i++) {
    let sumY = 0;
    let sumXY = 0;
    let valid = true;
    for (let j = 0; j < len; j++) {
      const y = src[i - len + 1 + j];
      if (y === null || !Number.isFinite(y)) {
        valid = false;
        break;
      }
      sumY += y;
      sumXY += j * y;
    }
    if (!valid || denom === 0) continue;
    const slope = (len * sumXY - sumX * sumY) / denom;
    const intercept = (sumY - slope * sumX) / len;
    out[i] = intercept + slope * (len - 1);
  }
  return out;
}

/** Exact Pine ta.alma(source, length, offset=0.85, sigma=6) */
function pineAlma(
  src: Array<number | null>,
  len: number,
  offset = 0.85,
  sigma = 6
): Array<number | null> {
  const n = src.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (len <= 0) return out;
  const m = Math.floor(offset * (len - 1));
  const s = len / sigma;
  const weights: number[] = [];
  let wSum = 0;
  for (let j = 0; j < len; j++) {
    const w = Math.exp(-((j - m) * (j - m)) / (2 * s * s));
    weights.push(w);
    wSum += w;
  }
  for (let i = len - 1; i < n; i++) {
    let acc = 0;
    let valid = true;
    for (let j = 0; j < len; j++) {
      const v = src[i - len + 1 + j];
      if (v === null || !Number.isFinite(v)) {
        valid = false;
        break;
      }
      acc += v * weights[j];
    }
    if (valid && wSum > 0) out[i] = acc / wSum;
  }
  return out;
}

/** Exact Pine ta.stdev(source, length) (population std dev) */
function pineStdev(src: Array<number | null>, len: number): Array<number | null> {
  const n = src.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (len <= 1) return out;
  for (let i = len - 1; i < n; i++) {
    let sum = 0;
    let valid = true;
    for (let k = i - len + 1; k <= i; k++) {
      const v = src[k];
      if (v === null || !Number.isFinite(v)) {
        valid = false;
        break;
      }
      sum += v;
    }
    if (!valid) continue;
    const mean = sum / len;
    let sq = 0;
    for (let k = i - len + 1; k <= i; k++) {
      const diff = (src[k] as number) - mean;
      sq += diff * diff;
    }
    out[i] = Math.sqrt(sq / len);
  }
  return out;
}

/** Exact Pine ta.ema(source, length) with safe null handling */
function pineEma(src: Array<number | null>, len: number): Array<number | null> {
  const n = src.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (len <= 0) return out;
  const alpha = 2 / (len + 1);
  let prev: number | null = null;
  for (let i = 0; i < n; i++) {
    const v = src[i];
    if (v === null || !Number.isFinite(v)) {
      out[i] = prev;
      continue;
    }
    if (prev === null) {
      prev = v;
    } else {
      prev = alpha * v + (1 - alpha) * prev;
    }
    out[i] = prev;
  }
  return out;
}

/** Exact Pine ta.supertrend(factor, atrPeriod) using Wilder's RMA ATR */
function pineSupertrend(
  bars: CandleBar[],
  atrLength = 10,
  factor = 3
): { st: Array<number | null>; dir: Array<number> } {
  const n = bars.length;
  const st: Array<number | null> = new Array(n).fill(null);
  const dir: Array<number> = new Array(n).fill(1); // 1 = BEAR, -1 = BULL (exact Pine convention)
  if (n === 0) return { st, dir };

  const tr: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      tr[i] = Math.max(0.01, bars[i].high - bars[i].low);
    } else {
      const pc = bars[i - 1].close;
      tr[i] = Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - pc),
        Math.abs(bars[i].low - pc)
      );
    }
  }

  const atr: Array<number | null> = new Array(n).fill(null);
  if (n >= atrLength) {
    let initSum = 0;
    for (let i = 0; i < atrLength; i++) initSum += tr[i];
    atr[atrLength - 1] = initSum / atrLength;
    for (let i = atrLength; i < n; i++) {
      atr[i] = ((atr[i - 1] as number) * (atrLength - 1) + tr[i]) / atrLength;
    }
  }

  const finalUpper: Array<number | null> = new Array(n).fill(null);
  const finalLower: Array<number | null> = new Array(n).fill(null);

  for (let i = 0; i < n; i++) {
    const a = atr[i];
    if (a === null) {
      dir[i] = i > 0 ? dir[i - 1] : 1;
      continue;
    }
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const rawUpper = hl2 + factor * a;
    const rawLower = hl2 - factor * a;

    const prevUpper = i > 0 ? finalUpper[i - 1] : null;
    const prevLower = i > 0 ? finalLower[i - 1] : null;
    const prevClose = i > 0 ? bars[i - 1].close : bars[i].close;

    const upper =
      prevUpper === null || rawUpper < prevUpper || prevClose > prevUpper ? rawUpper : prevUpper;
    const lower =
      prevLower === null || rawLower > prevLower || prevClose < prevLower ? rawLower : prevLower;

    finalUpper[i] = upper;
    finalLower[i] = lower;

    const prevSt = i > 0 ? st[i - 1] : null;
    let nextDir: number;
    if (prevSt === null) {
      nextDir = 1;
    } else if (prevSt === prevUpper) {
      nextDir = bars[i].close > upper ? -1 : 1;
    } else {
      nextDir = bars[i].close < lower ? 1 : -1;
    }

    dir[i] = nextDir;
    st[i] = nextDir === -1 ? lower : upper;
  }

  return { st, dir };
}

function gaussianPdf(distance: number, bw: number): number {
  return (1.0 / Math.sqrt(2.0 * Math.PI)) * Math.exp(-0.5 * Math.pow(distance / bw, 2.0));
}

function arrayMeanAndStdev(samples: number[]): { mean: number; sd: number } {
  const n = samples.length;
  if (n < 2) return { mean: 0, sd: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += samples[i];
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = samples[i] - mean;
    sq += d * d;
  }
  // Pine v6 array.stdev default is biased=true (population std dev)
  return { mean, sd: Math.sqrt(sq / n) };
}

/** Exact Flux Gaussian KDE CDF on [-3, 3) grid with normalized cumulative density */
function rebuildFluxCdf(samples: number[], bins: number, bw: number): number[] {
  if (samples.length < 2) return [];
  const { mean, sd } = arrayMeanAndStdev(samples);
  if (!Number.isFinite(sd) || sd <= 0) return [];
  const cdf: number[] = new Array(bins).fill(0);
  let total = 0;
  for (let i = 0; i < bins; i++) {
    const x = -3.0 + (i * 6.0) / bins;
    let density = 0;
    for (let j = 0; j < samples.length; j++) {
      density += gaussianPdf(x - (samples[j] - mean) / sd, bw);
    }
    total += density;
    cdf[i] = total;
  }
  if (total <= 0) return [];
  for (let i = 0; i < bins; i++) {
    cdf[i] /= total;
  }
  return cdf;
}

function getFluxProb(value: number | null, samples: number[], cdf: number[], bins: number): number | null {
  if (value === null || !Number.isFinite(value) || samples.length < 2 || cdf.length !== bins) {
    return null;
  }
  const { mean, sd } = arrayMeanAndStdev(samples);
  if (!Number.isFinite(sd) || sd <= 0) return null;
  const z = (value - mean) / sd;
  const idx = Math.max(0, Math.min(bins - 1, Math.round(((z + 3.0) * bins) / 6.0)));
  return cdf[idx];
}

/**
 * 1. Official TradingView Relative Volume at Time (`tvta.relativeVolume`)
 * Anchored to 1D sessions (IST date), supporting Cumulative & Regular modes.
 */
function computeTimeRvolSeries(
  bars: CandleBar[],
  timeframe: ThreeVolTimeframe,
  timeLength: number,
  timeMode: ThreeVolTimeMode,
  adjustRealtime: boolean,
  nowMs: number
): {
  timeRvol: Array<number | null>;
  currentVol: number[];
  pastVol: Array<number | null>;
  sessionsComparedLast: number;
} {
  const n = bars.length;
  const timeRvol: Array<number | null> = new Array(n).fill(null);
  const currentVol: number[] = new Array(n).fill(0);
  const pastVol: Array<number | null> = new Array(n).fill(null);

  if (n === 0) {
    return { timeRvol, currentVol, pastVol, sessionsComparedLast: 0 };
  }

  // Daily bars: compare current day volume vs average of prior `timeLength` days
  if (timeframe === '1D') {
    let lastCompared = 0;
    for (let i = 0; i < n; i++) {
      const cur = Math.max(0, bars[i].volume);
      currentVol[i] = cur;
      const start = Math.max(0, i - timeLength);
      const count = i - start;
      if (count > 0) {
        let sum = 0;
        for (let k = start; k < i; k++) sum += Math.max(0, bars[k].volume);
        const avg = sum / count;
        pastVol[i] = avg;
        timeRvol[i] = avg > 0 ? cur / avg : null;
        if (i === n - 1) lastCompared = count;
      }
    }
    return { timeRvol, currentVol, pastVol, sessionsComparedLast: lastCompared };
  }

  // Intraday bars anchored to 1D sessions (IST date)
  interface SessionBarInfo {
    slotMin: number;
    vol: number;
    cumVol: number;
  }

  const completedSessions: Array<{ dateIso: string; bars: SessionBarInfo[] }> = [];
  let curSessionDate = '';
  let curSessionBars: SessionBarInfo[] = [];
  let curSessionCum = 0;
  let sessionsComparedLast = 0;
  const intervalMs = tfMinutes(timeframe) * 60_000;

  for (let i = 0; i < n; i++) {
    const b = bars[i];
    const parts = getIstParts(b.ts);
    if (parts.dateIso !== curSessionDate) {
      if (curSessionDate && curSessionBars.length > 0) {
        completedSessions.push({ dateIso: curSessionDate, bars: curSessionBars });
        if (completedSessions.length > timeLength + 2) {
          completedSessions.shift();
        }
      }
      curSessionDate = parts.dateIso;
      curSessionBars = [];
      curSessionCum = 0;
    }

    let effBarVol = Math.max(0, b.volume);
    // Optional TradingView `adjustRealtime` on the very last live unconfirmed bar
    if (adjustRealtime && i === n - 1) {
      const elapsed = nowMs - b.ts;
      if (elapsed > intervalMs * 0.2 && elapsed < intervalMs * 0.98) {
        const factor = Math.min(3.0, intervalMs / elapsed);
        effBarVol = effBarVol * factor;
      }
    }

    const barCumVol = curSessionCum + effBarVol;
    curSessionCum += Math.max(0, b.volume);
    curSessionBars.push({
      slotMin: parts.slotMin,
      vol: Math.max(0, b.volume),
      cumVol: curSessionCum,
    });

    const curMetric = timeMode === 'Cumulative' ? barCumVol : effBarVol;
    currentVol[i] = curMetric;

    const priorSlice = completedSessions.slice(-timeLength);
    let pastSum = 0;
    let matchedCount = 0;

    for (const s of priorSlice) {
      if (timeMode === 'Cumulative') {
        // Latest bar in prior session with slotMin <= current slotMin
        let matchedCum: number | null = null;
        for (let k = 0; k < s.bars.length; k++) {
          if (s.bars[k].slotMin <= parts.slotMin) {
            matchedCum = s.bars[k].cumVol;
          } else {
            break;
          }
        }
        if (matchedCum !== null && matchedCum > 0) {
          pastSum += matchedCum;
          matchedCount += 1;
        }
      } else {
        // Regular mode: exact slot match (or closest within half interval)
        let bestVol: number | null = null;
        let bestDiff = Infinity;
        for (let k = 0; k < s.bars.length; k++) {
          const diff = Math.abs(s.bars[k].slotMin - parts.slotMin);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestVol = s.bars[k].vol;
          }
        }
        if (bestVol !== null && bestDiff <= tfMinutes(timeframe)) {
          pastSum += bestVol;
          matchedCount += 1;
        }
      }
    }

    if (matchedCount > 0) {
      const avgPast = pastSum / matchedCount;
      pastVol[i] = avgPast;
      timeRvol[i] = avgPast > 0 ? curMetric / avgPast : null;
      if (i === n - 1) sessionsComparedLast = matchedCount;
    }
  }

  return { timeRvol, currentVol, pastVol, sessionsComparedLast };
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export class ThreeVolEngine {
  /**
   * Compute full per-bar 3VOL series + latest summary for a single symbol.
   * Pure standalone implementation of `Three Volume Indicators | Clean` (Pine v6).
   */
  public evaluateStock(
    input: ThreeVolStockInput,
    cfg: ThreeVolConfig,
    nowMs = Date.now()
  ): { summary: ThreeVolStockRow | null; bars: ThreeVolBarPoint[] } {
    const bars = input.bars;
    const n = bars.length;
    if (n === 0) return { summary: null, bars: [] };

    const timeLength = Math.max(1, cfg.timeLength ?? 10);
    const timeMode: ThreeVolTimeMode = cfg.timeMode ?? 'Cumulative';
    const adjustRealtime = cfg.adjustRealtime ?? true;
    const lsmaLength = Math.max(2, cfg.lsmaLength ?? 50);
    const avgLength = Math.max(1, cfg.avgLength ?? 30);
    const showLsma21 = cfg.showLsma21 ?? true;
    const showLsma6 = cfg.showLsma6 ?? true;
    const atrLength = Math.max(1, cfg.atrLength ?? 10);
    const atrMultiplier = Math.max(1, cfg.atrMultiplier ?? 3);
    const bandwidth = Math.max(0.01, cfg.bandwidth ?? 0.1);
    const steps = Math.max(2, Math.min(200, cfg.steps ?? 100));
    const kdeThreshold = Math.max(0, Math.min(1, (cfg.kdeThresholdPct ?? 70) / 100));
    const barLength = Math.max(1, cfg.barLength ?? 25);
    const thresholdEnabled = cfg.thresholdEnabled ?? false;

    // 1. Official Relative Volume at Time
    const timePack = computeTimeRvolSeries(
      bars,
      cfg.timeframe,
      timeLength,
      timeMode,
      adjustRealtime,
      nowMs
    );

    // 2. veryfid Classic Relative Volume
    const vols: Array<number | null> = bars.map((b) =>
      Number.isFinite(b.volume) ? Math.max(0, b.volume) : null
    );
    const prevVols: Array<number | null> = vols.map((_, i) => (i > 0 ? vols[i - 1] : null));
    const classicAvg = pineSma(prevVols, avgLength);
    const classicRvol = vols.map((v, i) => {
      const avg = classicAvg[i];
      if (v === null || avg === null || avg <= 0) return null;
      return v / avg;
    });

    const ma1 = pineSma(vols, 20);
    const ma2 = pineLinreg(vols, lsmaLength);
    const ma3 = pineLinreg(vols, 21);
    const ma4 = pineLinreg(vols, 6);
    const wma10 = pineWma(vols, 10);
    const wma21 = pineWma(vols, 21);
    const hullSrc: Array<number | null> = wma10.map((a, i) => {
      const b = wma21[i];
      return a !== null && b !== null ? 2 * a - b : null;
    });
    const hullMa = pineWma(hullSrc, 4);
    const almaVol = pineAlma(vols, 9, 0.85, 6);
    const stdVol = pineStdev(vols, 21);
    const lsma2 = pineLinreg(ma2, 20);
    const zlsmaDiff = ma2.map((m, i) => {
      const l2 = lsma2[i];
      if (m === null || l2 === null) return null;
      const z = m + (m - l2);
      return z - m;
    });

    // 3. fluxchart SuperTrend(10,3) + Directional Close-Location RV + Gaussian KDE
    const { st, dir: stDir } = pineSupertrend(bars, atrLength, atrMultiplier);

    const buyTotal: Array<number | null> = bars.map((b) =>
      b.high > b.low && b.volume >= 0 ? (b.volume * (b.close - b.low)) / (b.high - b.low) : null
    );
    const sellTotal: Array<number | null> = bars.map((b) =>
      b.high > b.low && b.volume >= 0 ? (b.volume * (b.high - b.close)) / (b.high - b.low) : null
    );
    const buyLong = pineEma(buyTotal, barLength);
    const buyShort = pineEma(buyTotal, 10);
    const sellLong = pineEma(sellTotal, barLength);
    const sellShort = pineEma(sellTotal, 10);

    const buyRv: Array<number | null> = buyLong.map((bl, i) => {
      const bs = buyShort[i];
      return bl !== null && bl > 0 && bs !== null ? bs / bl : null;
    });
    const sellRv: Array<number | null> = sellLong.map((sl, i) => {
      const ss = sellShort[i];
      return sl !== null && sl > 0 && ss !== null ? ss / sl : null;
    });

    const bullSamples: number[] = [];
    const bearSamples: number[] = [];
    let bullCdf: number[] = [];
    let bearCdf: number[] = [];

    const outBars: ThreeVolBarPoint[] = [];
    let lastSignalSide: 'BULL' | 'BEAR' | null = null;
    let lastSignalTimeIst: string | null = null;
    let lastSignalIdx: number | null = null;
    let lastSignalKdePct: number | null = null;
    let lastEntrySources: string[] = [];

    for (let i = 0; i < n; i++) {
      const b = bars[i];
      const v = vols[i] ?? 0;
      const prevSt = i > 0 ? st[i - 1] : null;
      const curSt = st[i];
      const bullCross =
        i > 0 &&
        prevSt !== null &&
        curSt !== null &&
        bars[i - 1].close <= prevSt &&
        b.close > curSt;
      const bearCross =
        i > 0 &&
        prevSt !== null &&
        curSt !== null &&
        bars[i - 1].close >= prevSt &&
        b.close < curSt;

      // Update KDE sample arrays on confirmed breaks (matching Pine barstate.isconfirmed)
      if (bullCross && buyRv[i] !== null) {
        if (bullSamples.length >= steps) bullSamples.shift();
        bullSamples.push(buyRv[i] as number);
        bullCdf = rebuildFluxCdf(bullSamples, steps, bandwidth);
      }
      if (bearCross && sellRv[i] !== null) {
        if (bearSamples.length >= steps) bearSamples.shift();
        bearSamples.push(sellRv[i] as number);
        bearCdf = rebuildFluxCdf(bearSamples, steps, bandwidth);
      }

      const isBull = stDir[i] < 0;
      const volProb = isBull
        ? getFluxProb(buyRv[i], bullSamples, bullCdf, steps)
        : getFluxProb(sellRv[i], bearSamples, bearCdf, steps);

      const thresholdOk = !thresholdEnabled || (volProb !== null && volProb >= kdeThreshold);
      const bullSignal = bullCross && thresholdOk;
      const bearSignal = bearCross && thresholdOk;
      const fluxKdePct = volProb !== null ? round1(volProb * 100) : null;

      if (bullSignal) {
        lastSignalSide = 'BULL';
        lastSignalTimeIst = getIstParts(b.ts).timeIst;
        lastSignalIdx = i;
        lastSignalKdePct = fluxKdePct;
      } else if (bearSignal) {
        lastSignalSide = 'BEAR';
        lastSignalTimeIst = getIstParts(b.ts).timeIst;
        lastSignalIdx = i;
        lastSignalKdePct = fluxKdePct;
      }

      const cross50 =
        i > 0 && ma2[i - 1] !== null && ma2[i] !== null && (ma2[i - 1] as number) <= 0 && (ma2[i] as number) > 0;
      const cross21 =
        i > 0 && ma3[i - 1] !== null && ma3[i] !== null && (ma3[i - 1] as number) <= 0 && (ma3[i] as number) > 0;
      const cross6 =
        i > 0 && ma4[i - 1] !== null && ma4[i] !== null && (ma4[i - 1] as number) <= 0 && (ma4[i] as number) > 0;

      const entrySources: string[] = [];
      if (cross50) entrySources.push('LSMA50');
      if (showLsma21 && cross21) entrySources.push('LSMA21');
      if (showLsma6 && cross6) entrySources.push('LSMA6');
      const entrySignal = entrySources.length > 0;
      if (i === n - 1) lastEntrySources = entrySources;

      const curMa2 = ma2[i];
      const curStd = stdVol[i];
      const isAnomaly = curMa2 !== null && curStd !== null && v - curMa2 > curStd;
      const increasedVolume = curMa2 !== null && v > curMa2;

      outBars.push({
        time: b.time,
        ts: b.ts,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: Math.round(v),
        timeRvol: round2(timePack.timeRvol[i]),
        currentTimeVol: Math.round(timePack.currentVol[i]),
        pastTimeVol: timePack.pastVol[i] !== null ? Math.round(timePack.pastVol[i] as number) : null,
        classicAvg: classicAvg[i] !== null ? Math.round(classicAvg[i] as number) : null,
        classicRvol: round2(classicRvol[i]),
        sma20: ma1[i] !== null ? Math.round(ma1[i] as number) : null,
        lsma50: curMa2 !== null ? Math.round(curMa2) : null,
        hullMa: hullMa[i] !== null ? Math.round(hullMa[i] as number) : null,
        almaVol: almaVol[i] !== null ? Math.round(almaVol[i] as number) : null,
        stdVol21: curStd !== null ? Math.round(curStd) : null,
        zlsmaDiff: zlsmaDiff[i] !== null ? Math.round(zlsmaDiff[i] as number) : null,
        isAnomaly,
        entrySignal,
        increasedVolume,
        stValue: round2(curSt),
        stDirection: isBull ? 'BULL' : 'BEAR',
        buyRv: round2(buyRv[i]),
        sellRv: round2(sellRv[i]),
        fluxKdePct,
        bullSignal,
        bearSignal,
      });
    }

    const last = outBars[outBars.length - 1];
    const lastBarTimeIst = getIstParts(last.ts).timeIst;
    const lastSignalBarsAgo = lastSignalIdx !== null ? n - 1 - lastSignalIdx : null;
    const freshBullSignal =
      lastSignalSide === 'BULL' && lastSignalBarsAgo !== null && lastSignalBarsAgo <= 2;
    const freshBearSignal =
      lastSignalSide === 'BEAR' && lastSignalBarsAgo !== null && lastSignalBarsAgo <= 2;

    const distToStPct =
      last.stValue !== null && last.stValue > 0
        ? round2(((input.ltp - last.stValue) / last.stValue) * 100)
        : null;

    const activeDirRv = last.stDirection === 'BULL' ? last.buyRv : last.sellRv;

    const summary: ThreeVolStockRow = {
      symbol: input.symbol,
      sector: input.sector,
      tier: input.tier,
      ltp: Number(input.ltp.toFixed(2)),
      liveChangePct: Number(input.liveChangePct.toFixed(2)),
      dayVolume: Math.round(input.dayVolume),
      barTimeIst: lastBarTimeIst,
      timeRvol: last.timeRvol,
      currentTimeVol: last.currentTimeVol,
      pastTimeVol: last.pastTimeVol,
      sessionsCompared: timePack.sessionsComparedLast,
      classicRvol: last.classicRvol,
      classicAvg: last.classicAvg,
      barVolume: last.volume,
      lsma50: last.lsma50,
      stdVol21: last.stdVol21,
      zlsmaDiff: last.zlsmaDiff,
      isAnomaly: last.isAnomaly,
      entrySignal: last.entrySignal,
      entrySources: lastEntrySources,
      increasedVolume: last.increasedVolume,
      isGreenBar: last.close >= last.open,
      stValue: last.stValue,
      stDirection: last.stDirection,
      distToStPct,
      buyRv: last.buyRv,
      sellRv: last.sellRv,
      activeDirRv,
      fluxKdePct: last.fluxKdePct,
      kdeBullSamples: bullSamples.length,
      kdeBearSamples: bearSamples.length,
      freshBullSignal,
      freshBearSignal,
      lastSignalSide,
      lastSignalTimeIst,
      lastSignalBarsAgo,
      lastSignalKdePct,
    };

    return { summary, bars: outBars };
  }

  public scanUniverse(
    inputs: ThreeVolStockInput[],
    cfg: ThreeVolConfig,
    nowMs = Date.now()
  ): ThreeVolScannerResponse {
    const rows: ThreeVolStockRow[] = [];
    for (const item of inputs) {
      if (item.bars.length < 15) continue;
      const { summary } = this.evaluateStock(item, cfg, nowMs);
      if (summary) rows.push(summary);
    }

    // Default clean sort: Fresh Flux Breaks first, then Anomalies, then highest Time RVOL / Classic RVOL
    rows.sort((a, b) => {
      const aFresh = a.freshBullSignal || a.freshBearSignal ? 1 : 0;
      const bFresh = b.freshBullSignal || b.freshBearSignal ? 1 : 0;
      if (bFresh !== aFresh) return bFresh - aFresh;
      if (Number(b.isAnomaly) !== Number(a.isAnomaly)) return Number(b.isAnomaly) - Number(a.isAnomaly);
      const aTr = a.timeRvol ?? -1;
      const bTr = b.timeRvol ?? -1;
      if (bTr !== aTr) return bTr - aTr;
      return (b.classicRvol ?? -1) - (a.classicRvol ?? -1);
    });

    const kdeThresholdPct = cfg.kdeThresholdPct ?? 70;
    const summary = {
      timeRvolGt15Count: rows.filter((r) => (r.timeRvol ?? 0) >= 1.5).length,
      classicRvolGt15Count: rows.filter((r) => (r.classicRvol ?? 0) >= 1.5).length,
      anomalyCount: rows.filter((r) => r.isAnomaly).length,
      entrySignalCount: rows.filter((r) => r.entrySignal).length,
      freshBullCount: rows.filter((r) => r.freshBullSignal).length,
      freshBearCount: rows.filter((r) => r.freshBearSignal).length,
      highKdeCount: rows.filter((r) => (r.fluxKdePct ?? -1) >= kdeThresholdPct).length,
    };

    return {
      generatedAtIst: getIstParts(nowMs).timeIst,
      timeframe: cfg.timeframe,
      timeMode: cfg.timeMode ?? 'Cumulative',
      timeLength: cfg.timeLength ?? 10,
      avgLength: cfg.avgLength ?? 30,
      kdeThresholdPct,
      thresholdEnabled: cfg.thresholdEnabled ?? false,
      universeEvaluated: rows.length,
      summary,
      rows,
    };
  }

  public getSeriesForSymbol(
    input: ThreeVolStockInput,
    cfg: ThreeVolConfig,
    nowMs = Date.now()
  ): ThreeVolSeriesResponse {
    const { summary, bars } = this.evaluateStock(input, cfg, nowMs);
    return {
      symbol: input.symbol,
      sector: input.sector,
      timeframe: cfg.timeframe,
      timeMode: cfg.timeMode ?? 'Cumulative',
      generatedAtIst: getIstParts(nowMs).timeIst,
      summary,
      bars: bars.slice(-140),
    };
  }

  public exportCsv(
    inputs: ThreeVolStockInput[],
    cfg: ThreeVolConfig,
    nowMs = Date.now()
  ): { filename: string; csv: string } {
    const scan = this.scanUniverse(inputs, cfg, nowMs);
    const dateIso = getIstParts(nowMs).dateIso;
    const headers = [
      'Date',
      'Time (IST)',
      'Timeframe',
      'Time Mode',
      'Symbol',
      'Sector',
      'Cap Tier',
      'LTP (Rs)',
      'Change %',
      'Time RVOL (x)',
      'Cur Time Vol',
      'Past Avg Time Vol',
      'Sessions Compared',
      'Classic RVOL (x)',
      'Bar Volume',
      'Classic Avg30 Vol',
      'LSMA50 Vol',
      'StdDev21 Vol',
      'Anomaly (Vol-LSMA50>Std)',
      'LSMA Entry Signal',
      'Flux ST(10,3) Dir',
      'Flux ST(10,3) Price',
      'Dist to ST %',
      'Buy RV (EMA10/25)',
      'Sell RV (EMA10/25)',
      'Flux KDE %',
      'Last Signal',
      'Last Signal Time (IST)',
      'Signal Bars Ago',
      'Last Signal KDE %',
    ];
    const lines: string[] = [headers.map(csvCell).join(',')];
    for (const r of scan.rows) {
      lines.push(
        [
          dateIso,
          r.barTimeIst,
          scan.timeframe,
          scan.timeMode,
          r.symbol,
          r.sector,
          r.tier,
          r.ltp,
          r.liveChangePct,
          r.timeRvol ?? 'N/A',
          r.currentTimeVol,
          r.pastTimeVol ?? 'N/A',
          r.sessionsCompared,
          r.classicRvol ?? 'N/A',
          r.barVolume,
          r.classicAvg ?? 'N/A',
          r.lsma50 ?? 'N/A',
          r.stdVol21 ?? 'N/A',
          r.isAnomaly ? 'YES' : 'NO',
          r.entrySignal ? r.entrySources.join('+') : 'NO',
          r.stDirection,
          r.stValue ?? 'N/A',
          r.distToStPct ?? 'N/A',
          r.buyRv ?? 'N/A',
          r.sellRv ?? 'N/A',
          r.fluxKdePct ?? 'N/A',
          r.lastSignalSide ?? '-',
          r.lastSignalTimeIst ?? '-',
          r.lastSignalBarsAgo ?? '-',
          r.lastSignalKdePct ?? 'N/A',
        ]
          .map(csvCell)
          .join(',')
      );
    }
    const filename = `3VOL_${scan.timeframe}_${scan.timeMode}_${dateIso}.csv`;
    return { filename, csv: `\uFEFF${lines.join('\r\n')}\r\n` };
  }
}

export const threeVolEngine = new ThreeVolEngine();
