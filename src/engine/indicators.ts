import type {
  CandleBar,
  MaCrossType,
  MaCrossoverSignal,
  PremarkedLevel,
  RsiTimeframeData,
  Timeframe,
} from '../types/market.js';

export function computeSMA(values: number[], period: number): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    const denom = Math.min(i + 1, period);
    out.push(sum / denom);
  }
  return out;
}

export function computeEMA(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function computeWilderRSI(closes: number[], period = 14): number[] {
  if (closes.length === 0) return [];
  if (closes.length === 1) return [50];

  const out: number[] = new Array(closes.length).fill(50);
  let sumGain = 0;
  let sumLoss = 0;
  let avgGain = 0;
  let avgLoss = 0;

  const initLen = Math.min(period, closes.length - 1);
  for (let i = 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;

    if (i <= initLen) {
      sumGain += gain;
      sumLoss += loss;
      avgGain = sumGain / i;
      avgLoss = sumLoss / i;
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
    }

    if (avgLoss === 0 && avgGain === 0) out[i] = 50;
    else if (avgLoss === 0) out[i] = 100;
    else {
      const rs = avgGain / avgLoss;
      out[i] = 100 - 100 / (1 + rs);
    }
  }
  return out;
}

export function computeATR(bars: CandleBar[], period = 14): number {
  if (bars.length < 2) return bars[0] ? Math.max(0.05, bars[0].high - bars[0].low) : 1;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const cur = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
}

export function computeVWAP(bars: CandleBar[]): number {
  let pv = 0;
  let vol = 0;
  for (const b of bars) {
    const typical = (b.high + b.low + b.close) / 3;
    pv += typical * b.volume;
    vol += b.volume;
  }
  if (vol <= 0) return bars[bars.length - 1]?.close ?? 0;
  return pv / vol;
}

export interface SupertrendSnapshot {
  value: number;
  direction: 'BULL' | 'BEAR';
}

/**
 * Computes standard Supertrend(atrPeriod, multiplier) using Wilder's RMA ATR.
 * Default parameters: period = 7, multiplier = 3.
 */
export function computeSupertrend(
  bars: CandleBar[],
  atrPeriod = 7,
  multiplier = 3
): SupertrendSnapshot {
  if (bars.length === 0) {
    return { value: 0, direction: 'BULL' };
  }
  if (bars.length === 1) {
    return { value: Number(bars[0].close.toFixed(2)), direction: 'BULL' };
  }

  const n = bars.length;
  const trs: number[] = new Array(n).fill(0);
  trs[0] = Math.max(0.05, bars[0].high - bars[0].low);
  for (let i = 1; i < n; i++) {
    const cur = bars[i];
    const prevClose = bars[i - 1].close;
    trs[i] = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
  }

  // Wilder's RMA ATR
  const atr: number[] = new Array(n).fill(trs[0]);
  let trSum = trs[0];
  for (let i = 1; i < n; i++) {
    if (i < atrPeriod) {
      trSum += trs[i];
      atr[i] = trSum / (i + 1);
    } else if (i === atrPeriod) {
      trSum += trs[i];
      atr[i] = trSum / (atrPeriod + 1);
    } else {
      atr[i] = (atr[i - 1] * (atrPeriod - 1) + trs[i]) / atrPeriod;
    }
  }

  const finalUpper: number[] = new Array(n).fill(0);
  const finalLower: number[] = new Array(n).fill(0);
  const dir: Array<'BULL' | 'BEAR'> = new Array(n).fill('BULL');

  for (let i = 0; i < n; i++) {
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const basicUpper = hl2 + multiplier * atr[i];
    const basicLower = hl2 - multiplier * atr[i];

    if (i === 0) {
      finalUpper[0] = basicUpper;
      finalLower[0] = basicLower;
      dir[0] = bars[0].close >= hl2 ? 'BULL' : 'BEAR';
      continue;
    }

    const prevClose = bars[i - 1].close;
    finalUpper[i] =
      basicUpper < finalUpper[i - 1] || prevClose > finalUpper[i - 1]
        ? basicUpper
        : finalUpper[i - 1];
    finalLower[i] =
      basicLower > finalLower[i - 1] || prevClose < finalLower[i - 1]
        ? basicLower
        : finalLower[i - 1];

    if (dir[i - 1] === 'BULL') {
      dir[i] = bars[i].close < finalLower[i] ? 'BEAR' : 'BULL';
    } else {
      dir[i] = bars[i].close > finalUpper[i] ? 'BULL' : 'BEAR';
    }
  }

  const last = n - 1;
  const finalVal = dir[last] === 'BULL' ? finalLower[last] : finalUpper[last];
  return {
    value: Number(finalVal.toFixed(2)),
    direction: dir[last],
  };
}

/**
 * Exact TypeScript port of the `zgl` Pine Script v6 indicator:
 *   - Level Guy Primary (Electric Lemon #E6FF00, drawn last on top, never joined/hidden):
 *       DARK  = ref3 Daily wick ZigZag (85d, dev 2.0%, skip newest vertex, club 0.6%, drop weak within 0.8%)
 *       LIGHT = pivotfix Daily wick pivots (85d, dev 2.0%, same-type merge 0.3%)
 *   - Multi-Timeframe Joined Confluence Sets (joinPct = 0.15%, hideWeak drops lone rk >= 4 unless x2+):
 *       rk 0: Daily swings (0.7%, 85d)          #008CFF (electric blue)
 *       rk 1: Weekly swings (1.5%, 730d)        #FF6400 (electric orange)
 *       rk 2: AVWAP-PDL (body + wick HLC3)      #00FFFF (electric cyan)
 *       rk 3: Prev Day (PDC, PDH, PDL)          #FF0028 (electric red)
 *       rk 4: Daily pivots (0.7%, pivotfix)     #FF1493 (electric pink, shown if x2+)
 *       rk 5: 1-Hour swings (0.35%, 20d)        #00FFC8 (electric aqua, shown if x2+)
 *       rk 6: 30-Min swings (0.20%, 10d)        #B400FF (electric purple, shown if x2+)
 */

const DAY_MS = 86_400_000;
const ZGL_LEGS = 2;
const ZGL_WINDOW_DAYS = 85;
const ZGL_DEV_PCT = 2.0;
const ZGL_MAX_LEVELS = 90;
const ZGL_CLUB_PCT = 0.6;
const ZGL_NEAR_PCT = 0.8;
const ZGL_MERGE_PCT = 0.3;
const ZGL_WEEK_WINDOW_DAYS = 730;
const ZGL_DEV_D = 0.7;
const ZGL_DEV_W = 1.5;
const ZGL_DEV_H1 = 0.35;
const ZGL_H1_DAYS = 20;
const ZGL_DEV_30 = 0.2;
const ZGL_M30_DAYS = 10;
const ZGL_JOIN_PCT = 0.15;

interface ZglPivotPoint {
  ts: number;
  price: number;
  isHigh: boolean;
  minLeg: number;
}

function zglLocalPivot(series: number[], idx: number, wing: number, isHigh: boolean): number | null {
  if (idx < wing || idx + wing >= series.length) return null;
  const candidate = series[idx];
  if (!Number.isFinite(candidate) || candidate <= 0) return null;
  for (let d = 1; d <= wing; d++) {
    const older = series[idx - d];
    const newer = series[idx + d];
    if (!Number.isFinite(older) || !Number.isFinite(newer)) return null;
    if (isHigh) {
      if (candidate <= older || candidate < newer) return null;
    } else {
      if (candidate >= older || candidate > newer) return null;
    }
  }
  return candidate;
}

function zglAcceptPivot(
  candidate: number | null,
  candidateTime: number,
  candidateHigh: boolean,
  prices: number[],
  stamps: number[],
  highs: boolean[],
  archivedPrices: number[],
  archivedTimes: number[],
  archivedHighs: boolean[],
  devPct: number
): boolean {
  if (candidate === null || !Number.isFinite(candidate) || candidate <= 0) return false;
  let accepted = false;
  const n = prices.length;
  if (n === 0) {
    prices.push(candidate);
    stamps.push(candidateTime);
    highs.push(candidateHigh);
    accepted = true;
  } else {
    const lastPrice = prices[n - 1];
    const lastHigh = highs[n - 1];
    if (candidateHigh === lastHigh) {
      const better = candidateHigh ? candidate > lastPrice : candidate < lastPrice;
      if (better) {
        prices[n - 1] = candidate;
        stamps[n - 1] = candidateTime;
        accepted = true;
      }
    } else {
      const reversal =
        ((candidateHigh ? candidate - lastPrice : lastPrice - candidate) / lastPrice) * 100.0;
      if (reversal >= devPct) {
        prices.push(candidate);
        stamps.push(candidateTime);
        highs.push(candidateHigh);
        accepted = true;
      }
    }
  }
  if (accepted) {
    archivedPrices.push(candidate);
    archivedTimes.push(candidateTime);
    archivedHighs.push(candidateHigh);
  }
  return accepted;
}

function zglSnapA(
  bars: CandleBar[],
  windowDays: number,
  devPct: number,
  useWick: boolean,
  skipNewest: boolean
): ZglPivotPoint[] {
  if (bars.length < 3) return [];
  const wing = Math.floor(ZGL_LEGS / 2);
  const tops = bars.map((b) => (useWick ? b.high : Math.max(b.open, b.close)));
  const bots = bars.map((b) => (useWick ? b.low : Math.min(b.open, b.close)));

  const prices: number[] = [];
  const stamps: number[] = [];
  const highs: boolean[] = [];
  const archivedPrices: number[] = [];
  const archivedTimes: number[] = [];
  const archivedHighs: boolean[] = [];

  for (let barIdx = 2 * wing; barIdx < bars.length; barIdx++) {
    const pivotIdx = barIdx - wing;
    const ph = zglLocalPivot(tops, pivotIdx, wing, true);
    const pl = zglLocalPivot(bots, pivotIdx, wing, false);
    const ts = bars[pivotIdx].ts;

    // Exact ref3 rule: LOW first, HIGH only if LOW was not taken on this bar
    const lowTaken = zglAcceptPivot(
      pl,
      ts,
      false,
      prices,
      stamps,
      highs,
      archivedPrices,
      archivedTimes,
      archivedHighs,
      devPct
    );
    if (!lowTaken) {
      zglAcceptPivot(
        ph,
        ts,
        true,
        prices,
        stamps,
        highs,
        archivedPrices,
        archivedTimes,
        archivedHighs,
        devPct
      );
    }
  }

  const lastTs = bars[bars.length - 1].ts;
  const cutoff = lastTs - windowDays * DAY_MS;
  const n = prices.length;
  const out: ZglPivotPoint[] = [];

  for (let i = 0; i < n; i++) {
    if (stamps[i] >= cutoff && (!skipNewest || i !== n - 1)) {
      const pxNow = prices[i];
      let legL = 0;
      if (i > 0) {
        const pxPrev = prices[i - 1];
        legL = (Math.abs(pxNow - pxPrev) / Math.max(0.01, pxPrev)) * 100.0;
      }
      let legR = legL;
      if (i < n - 1) {
        legR = (Math.abs(prices[i + 1] - pxNow) / Math.max(0.01, pxNow)) * 100.0;
      }
      out.push({
        ts: stamps[i],
        price: pxNow,
        isHigh: highs[i],
        minLeg: Math.min(legL, legR),
      });
    }
  }
  return out;
}

function zglSnapB(bars: CandleBar[], windowDays: number, devPct: number, useWick: boolean): ZglPivotPoint[] {
  if (bars.length < 3) return [];
  const wing = Math.floor(ZGL_LEGS / 2);
  const tops = bars.map((b) => (useWick ? b.high : Math.max(b.open, b.close)));
  const bots = bars.map((b) => (useWick ? b.low : Math.min(b.open, b.close)));

  const prices: number[] = [];
  const stamps: number[] = [];
  const highs: boolean[] = [];
  const archivedPrices: number[] = [];
  const archivedTimes: number[] = [];
  const archivedHighs: boolean[] = [];

  for (let barIdx = 2 * wing; barIdx < bars.length; barIdx++) {
    const pivotIdx = barIdx - wing;
    const ph = zglLocalPivot(tops, pivotIdx, wing, true);
    const pl = zglLocalPivot(bots, pivotIdx, wing, false);
    const ts = bars[pivotIdx].ts;

    // Exact pivotfix rule: HIGH first, then LOW, keeping archived pivots
    zglAcceptPivot(
      ph,
      ts,
      true,
      prices,
      stamps,
      highs,
      archivedPrices,
      archivedTimes,
      archivedHighs,
      devPct
    );
    zglAcceptPivot(
      pl,
      ts,
      false,
      prices,
      stamps,
      highs,
      archivedPrices,
      archivedTimes,
      archivedHighs,
      devPct
    );
  }

  const lastTs = bars[bars.length - 1].ts;
  const cutoff = lastTs - windowDays * DAY_MS;
  const out: ZglPivotPoint[] = [];
  for (let i = 0; i < archivedPrices.length; i++) {
    if (archivedTimes[i] >= cutoff) {
      out.push({
        ts: archivedTimes[i],
        price: archivedPrices[i],
        isHigh: archivedHighs[i],
        minLeg: 1.0,
      });
    }
  }
  return out;
}

function zglClubZzLevels(
  points: ZglPivotPoint[],
  clubPct: number,
  nearPct: number,
  tick = 0.05
): Array<{ price: number; strength: number; isHigh: boolean }> {
  if (points.length === 0) return [];
  const cluCur: number[] = [];
  const cluSum: number[] = [];
  const cluCnt: number[] = [];
  const cluStr: number[] = [];
  const cluHigh: boolean[] = [];

  for (let i = 0; i < points.length; i++) {
    const px = points[i].price;
    let found = -1;
    for (let j = 0; j < cluCur.length; j++) {
      const cur = cluCur[j];
      const tolerance = Math.max(tick * 0.5, (Math.abs(cur) * clubPct) / 100.0);
      if (Math.abs(px - cur) <= tolerance) {
        found = j;
        break;
      }
    }
    if (found === -1) {
      cluCur.push(px);
      cluSum.push(px);
      cluCnt.push(1);
      cluStr.push(points[i].minLeg);
      cluHigh.push(points[i].isHigh);
    } else {
      cluCur[found] = px;
      cluSum[found] += px;
      cluCnt[found] += 1;
      cluStr[found] = Math.max(cluStr[found], points[i].minLeg);
      cluHigh[found] = points[i].isHigh;
    }
  }

  const cn = cluCur.length;
  const out: Array<{ price: number; strength: number; isHigh: boolean }> = [];
  for (let k = 0; k < cn; k++) {
    const g = cn - 1 - k;
    const meanG = cluSum[g] / cluCnt[g];
    let weak = false;
    if (nearPct > 0) {
      for (let d = 0; d < cn; d++) {
        if (d === g) continue;
        const meanD = cluSum[d] / cluCnt[d];
        if (cluStr[d] > cluStr[g] && Math.abs(meanG - meanD) <= (meanD * nearPct) / 100.0) {
          weak = true;
          break;
        }
      }
    }
    if (!weak) {
      out.push({
        price: Number(meanG.toFixed(2)),
        strength: Number(Math.max(1, cluStr[g]).toFixed(2)),
        isHigh: cluHigh[g],
      });
    }
  }
  return out.slice(0, ZGL_MAX_LEVELS);
}

function zglMergeLightSide(
  points: ZglPivotPoint[],
  wantHigh: boolean,
  mergePct: number,
  tick = 0.05
): number[] {
  const anc: number[] = [];
  const sel: number[] = [];
  for (let offset = 0; offset < points.length; offset++) {
    const i = points.length - 1 - offset;
    if (points[i].isHigh !== wantHigh) continue;
    const px = points[i].price;
    let found = -1;
    for (let j = 0; j < anc.length; j++) {
      const anchor = anc[j];
      const tol = Math.max(tick * 0.5, (Math.abs(anchor) * mergePct) / 100.0);
      if (Math.abs(px - anchor) <= tol) {
        found = j;
        break;
      }
    }
    if (found === -1) {
      anc.push(px);
      sel.push(px);
    } else if ((wantHigh && px > sel[found]) || (!wantHigh && px < sel[found])) {
      sel[found] = px;
    }
  }
  return sel.map((p) => Number(p.toFixed(2)));
}

function zglBuildWeeklyFromDaily(dailyBars: CandleBar[]): CandleBar[] {
  const out: CandleBar[] = [];
  let curWeekKey = '';
  let cur: CandleBar | null = null;
  for (const b of dailyBars) {
    const d = new Date(b.ts + 19800 * 1000);
    const day = d.getUTCDay();
    const diffToMon = (day + 6) % 7;
    const monMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon);
    const wkKey = String(monMs);
    if (wkKey !== curWeekKey || !cur) {
      if (cur) out.push(cur);
      curWeekKey = wkKey;
      cur = { ...b, ts: monMs };
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function zglBuild30mFrom15m(bars15m: CandleBar[]): CandleBar[] {
  const out: CandleBar[] = [];
  const bucketMs = 30 * 60 * 1000;
  let curBucket = -1;
  let cur: CandleBar | null = null;
  for (const b of bars15m) {
    const bk = Math.floor(b.ts / bucketMs) * bucketMs;
    if (bk !== curBucket || !cur) {
      if (cur) out.push(cur);
      curBucket = bk;
      cur = { ...b, ts: bk };
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function zglComputeAvwapPdl(intradayBars: CandleBar[]): { avpdlBody: number | null; avpdlWick: number | null } {
  if (intradayBars.length < 4) return { avpdlBody: null, avpdlWick: null };
  // Group intraday bars by IST trading day and take the previous completed trading session
  const byDay = new Map<string, CandleBar[]>();
  const dayOrder: string[] = [];
  for (const b of intradayBars) {
    const dk = new Date(b.ts + 19800 * 1000).toISOString().slice(0, 10);
    let arr = byDay.get(dk);
    if (!arr) {
      arr = [];
      byDay.set(dk, arr);
      dayOrder.push(dk);
    }
    arr.push(b);
  }
  if (dayOrder.length < 2) return { avpdlBody: null, avpdlWick: null };
  const prevDayBars = byDay.get(dayOrder[dayOrder.length - 2]) ?? [];
  if (prevDayBars.length === 0) return { avpdlBody: null, avpdlWick: null };

  let bodyLowIdx = 0;
  let bodyLowVal = Infinity;
  let wickLowIdx = 0;
  let wickLowVal = Infinity;

  for (let i = 0; i < prevDayBars.length; i++) {
    const b = prevDayBars[i];
    const bLow = Math.min(b.open, b.close);
    if (bLow < bodyLowVal) {
      bodyLowVal = bLow;
      bodyLowIdx = i;
    }
    if (b.low < wickLowVal) {
      wickLowVal = b.low;
      wickLowIdx = i;
    }
  }

  let bodyPv = 0;
  let bodyV = 0;
  for (let i = bodyLowIdx; i < prevDayBars.length; i++) {
    const b = prevDayBars[i];
    const v = Math.max(1, b.volume);
    bodyPv += ((b.open + b.close) / 2) * v;
    bodyV += v;
  }

  let wickPv = 0;
  let wickV = 0;
  for (let i = wickLowIdx; i < prevDayBars.length; i++) {
    const b = prevDayBars[i];
    const v = Math.max(1, b.volume);
    wickPv += ((b.high + b.low + b.close) / 3) * v;
    wickV += v;
  }

  return {
    avpdlBody: bodyV > 0 ? Number((bodyPv / bodyV).toFixed(2)) : null,
    avpdlWick: wickV > 0 ? Number((wickPv / wickV).toFixed(2)) : null,
  };
}

export function computeDarkAndLightLevels(
  dailyBars: CandleBar[],
  hourlyBars?: CandleBar[],
  bars15m?: CandleBar[]
): {
  darkLevels: PremarkedLevel[];
  lightLevels: PremarkedLevel[];
  zglOverlayLevels: PremarkedLevel[];
} {
  if (dailyBars.length < 6) {
    return { darkLevels: [], lightLevels: [], zglOverlayLevels: [] };
  }

  const tick = 0.05;

  // ==================== 1. EXACT LEVEL GUY PRIMARY SETS (ELECTRIC LEMON #E6FF00, ON TOP) ====================
  // myA (DARK): daily wick highs/lows, 2.0% reversal, 85 days, newest swing skipped, club 0.6%, drop weak 0.8%
  const snapMyA = zglSnapA(dailyBars, ZGL_WINDOW_DAYS, ZGL_DEV_PCT, true, true);
  const myA = zglClubZzLevels(snapMyA, ZGL_CLUB_PCT, ZGL_NEAR_PCT, tick);
  const darkLevels: PremarkedLevel[] = myA.map((d) => ({
    price: d.price,
    source: 'DARK',
    strength: d.strength,
    label: d.isHigh ? 'LG H' : 'LG L',
    zglKind: 'LG_DARK',
    zglRank: -2,
    zglColor: '#E6FF00',
    confluenceCount: 1,
    isDotted: false,
  }));

  // myB (LIGHT): daily wick pivotfix, 2.0% reversal, 85 days, same-type merged 0.3%
  const snapMyB = zglSnapB(dailyBars, ZGL_WINDOW_DAYS, ZGL_DEV_PCT, true);
  const myBHighs = zglMergeLightSide(snapMyB, true, ZGL_MERGE_PCT, tick);
  const myBLows = zglMergeLightSide(snapMyB, false, ZGL_MERGE_PCT, tick);
  const lightLevels: PremarkedLevel[] = [
    ...myBHighs.map((px) => ({
      price: px,
      source: 'LIGHT' as const,
      strength: 2,
      label: 'LG Piv H',
      zglKind: 'LG_LIGHT' as const,
      zglRank: -1,
      zglColor: '#E6FF00',
      confluenceCount: 1,
      isDotted: false,
    })),
    ...myBLows.map((px) => ({
      price: px,
      source: 'LIGHT' as const,
      strength: 2,
      label: 'LG Piv L',
      zglKind: 'LG_LIGHT' as const,
      zglRank: -1,
      zglColor: '#E6FF00',
      confluenceCount: 1,
      isDotted: false,
    })),
  ];

  // ==================== 2. JOINED MULTI-TIMEFRAME ZGL CONFLUENCE SETS ====================
  // Exact priority order: 0 Daily(0.7%) > 1 Weekly(1.5%) > 2 AVWAP-PDL > 3 PrevDay > 4 Pivot(0.7%) > 5 1h(0.35%) > 6 30m(0.20%)
  const kp: number[] = [];
  const kr: number[] = [];
  const kc: string[] = [];
  const kn: number[] = [];
  const kKind: Array<NonNullable<PremarkedLevel['zglKind']>> = [];
  const kLabel: string[] = [];

  const addJoined = (
    prices: number[],
    rank: number,
    color: string,
    kind: NonNullable<PremarkedLevel['zglKind']>,
    prefix: string
  ) => {
    for (const px of prices) {
      if (!Number.isFinite(px) || px <= 0) continue;
      let found = -1;
      for (let j = 0; j < kp.length; j++) {
        if (Math.abs(px - kp[j]) <= (kp[j] * ZGL_JOIN_PCT) / 100.0) {
          found = j;
          break;
        }
      }
      if (found === -1) {
        kp.push(Number(px.toFixed(2)));
        kr.push(rank);
        kc.push(color);
        kn.push(1);
        kKind.push(kind);
        kLabel.push(prefix);
      } else {
        kn[found] += 1;
      }
    }
  };

  // rk 0: Daily swings 0.7% (wick, 85d, skipNew = false)
  const daily07 = zglClubZzLevels(
    zglSnapA(dailyBars, ZGL_WINDOW_DAYS, ZGL_DEV_D, true, false),
    0,
    0,
    tick
  );
  addJoined(
    daily07.map((x) => x.price),
    0,
    '#008CFF',
    'DAILY_SWING',
    'D'
  );

  // rk 1: Weekly swings 1.5% (wick, 730d)
  const weeklyBars = zglBuildWeeklyFromDaily(dailyBars);
  const weekly15 = zglClubZzLevels(
    zglSnapA(weeklyBars, ZGL_WEEK_WINDOW_DAYS, ZGL_DEV_W, true, false),
    0,
    0,
    tick
  );
  addJoined(
    weekly15.map((x) => x.price),
    1,
    '#FF6400',
    'WEEKLY',
    'W'
  );

  // rk 2: AVWAP-PDL (body-low & wick-low HLC3 from intraday bars)
  const intradayForAvwap =
    bars15m && bars15m.length >= 6 ? bars15m : hourlyBars && hourlyBars.length >= 6 ? hourlyBars : [];
  const { avpdlBody, avpdlWick } = zglComputeAvwapPdl(intradayForAvwap);
  const avwapArr: number[] = [];
  if (avpdlBody !== null) avwapArr.push(avpdlBody);
  if (avpdlWick !== null) avwapArr.push(avpdlWick);
  addJoined(avwapArr, 2, '#00FFFF', 'AVWAP', 'AVWAP');

  // rk 3: Prev Day (PDC, PDH, PDL)
  const prevDayBar = dailyBars[dailyBars.length - 1];
  if (prevDayBar) {
    addJoined([prevDayBar.close, prevDayBar.high, prevDayBar.low], 3, '#FF0028', 'PREV_DAY', 'PD');
  }

  // rk 4: Daily pivots (0.7%, pivotfix)
  const snapBw = zglSnapB(dailyBars, ZGL_WINDOW_DAYS, ZGL_DEV_D, true);
  const piv07 = [
    ...zglMergeLightSide(snapBw, true, 0, tick),
    ...zglMergeLightSide(snapBw, false, 0, tick),
  ];
  addJoined(piv07, 4, '#FF1493', 'PIVOT', 'Piv');

  // rk 5: 1-Hour swings (0.35%, 20d)
  if (hourlyBars && hourlyBars.length >= 6) {
    const h1Swings = zglClubZzLevels(
      zglSnapA(hourlyBars, ZGL_H1_DAYS, ZGL_DEV_H1, true, false),
      0,
      0,
      tick
    );
    addJoined(
      h1Swings.map((x) => x.price),
      5,
      '#00FFC8',
      'H1_SWING',
      '1h'
    );
  }

  // rk 6: 30-Min swings (0.20%, 10d)
  if (bars15m && bars15m.length >= 8) {
    const bars30m = zglBuild30mFrom15m(bars15m);
    const m30Swings = zglClubZzLevels(
      zglSnapA(bars30m, ZGL_M30_DAYS, ZGL_DEV_30, true, false),
      0,
      0,
      tick
    );
    addJoined(
      m30Swings.map((x) => x.price),
      6,
      '#B400FF',
      'M30_SWING',
      '30m'
    );
  }

  // Exact hideWeak = true filter: skip lone minor lines (rk >= 4 && cnt < 2)
  // Draw weakest sets first (m - 1 down to 0) so strongest sets sit on top
  const zglOverlayLevels: PremarkedLevel[] = [];
  for (let jj = 0; jj < kp.length; jj++) {
    const j = kp.length - 1 - jj;
    const rk = kr[j];
    const cnt = kn[j];
    if (rk >= 4 && cnt < 2) continue;
    zglOverlayLevels.push({
      price: kp[j],
      source: rk <= 1 ? 'DARK' : 'LIGHT',
      strength: cnt * 10 + (7 - rk),
      label: cnt >= 2 ? `${kLabel[j]} x${cnt}` : kLabel[j],
      zglKind: kKind[j],
      zglRank: rk,
      zglColor: kc[j],
      confluenceCount: cnt,
      isDotted: true,
    });
  }

  darkLevels.sort((a, b) => a.price - b.price);
  lightLevels.sort((a, b) => a.price - b.price);

  return { darkLevels, lightLevels, zglOverlayLevels };
}

export function computeRsiSnapshot(
  timeframe: Timeframe,
  closes: number[],
  smaPeriod = 9
): RsiTimeframeData {
  const rsi14Series = computeWilderRSI(closes, 14);
  const rsi3Series = computeWilderRSI(closes, 3);
  const rsiSmaSeries = computeSMA(rsi14Series, smaPeriod);

  const rsi14 = rsi14Series[rsi14Series.length - 1] ?? 50;
  const prevRsi14 = rsi14Series[Math.max(0, rsi14Series.length - 2)] ?? rsi14;
  const rsi3 = rsi3Series[rsi3Series.length - 1] ?? 50;
  const rsiSma = rsiSmaSeries[rsiSmaSeries.length - 1] ?? 50;
  const slope = Number((rsi14 - prevRsi14).toFixed(2));

  const last10 = rsi14Series.slice(-10);
  const last10Rsi = last10.map((v) => Number(v.toFixed(1)));
  const candlesGt70Last10 = last10Rsi.filter((v) => v > 70).length;
  const candlesLt30Last10 = last10Rsi.filter((v) => v < 30).length;

  return {
    timeframe,
    rsi14: Number(rsi14.toFixed(1)),
    rsi3: Number(rsi3.toFixed(1)),
    rsiSma: Number(rsiSma.toFixed(1)),
    slope,
    bullish: rsi14 >= 58 && rsi14 >= rsiSma,
    bearish: rsi14 <= 42 && rsi14 <= rsiSma,
    candlesGt70Last10,
    candlesLt30Last10,
    last10Rsi,
  };
}

export function detectMaCross(
  pair: MaCrossoverSignal['pair'],
  timeframe: Timeframe,
  fastSeries: number[],
  slowSeries: number[]
): MaCrossoverSignal {
  const n = Math.min(fastSeries.length, slowSeries.length);
  if (n < 2) {
    return {
      pair,
      timeframe,
      fastVal: fastSeries[n - 1] ?? 0,
      slowVal: slowSeries[n - 1] ?? 0,
      type: 'NEUTRAL',
      barsAgo: 99,
    };
  }

  const fastNow = fastSeries[n - 1];
  const slowNow = slowSeries[n - 1];

  // Check last 4 bars for fresh crossover
  for (let back = 0; back < Math.min(4, n - 1); back++) {
    const idx = n - 1 - back;
    const prevIdx = idx - 1;
    const fCur = fastSeries[idx];
    const sCur = slowSeries[idx];
    const fPrev = fastSeries[prevIdx];
    const sPrev = slowSeries[prevIdx];
    if (fPrev <= sPrev && fCur > sCur) {
      return {
        pair,
        timeframe,
        fastVal: Number(fastNow.toFixed(2)),
        slowVal: Number(slowNow.toFixed(2)),
        type: 'BULLISH_CROSS',
        barsAgo: back,
      };
    }
    if (fPrev >= sPrev && fCur < sCur) {
      return {
        pair,
        timeframe,
        fastVal: Number(fastNow.toFixed(2)),
        slowVal: Number(slowNow.toFixed(2)),
        type: 'BEARISH_CROSS',
        barsAgo: back,
      };
    }
  }

  const diffPct = Math.abs(fastNow - slowNow) / Math.max(0.01, slowNow);
  let type: MaCrossType = 'NEUTRAL';
  if (diffPct > 0.0012) {
    type = fastNow > slowNow ? 'ALIGNED_BULL' : 'ALIGNED_BEAR';
  }

  return {
    pair,
    timeframe,
    fastVal: Number(fastNow.toFixed(2)),
    slowVal: Number(slowNow.toFixed(2)),
    type,
    barsAgo: 99,
  };
}
