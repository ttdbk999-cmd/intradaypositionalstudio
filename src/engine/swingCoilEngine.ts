import type {
  CandleBar,
  Side,
  StockAnalyticsRow,
  SwingCoilFunnelRow,
  SwingCoilHistoryDay,
  SwingCoilHistoryPick,
  SwingCoilLiveStatus,
  SwingCoilSignal,
  SwingCoilTier,
  SwingCoilWatchlistResponse,
} from '../types/market.js';

const IST_OFFSET_MS = 19800 * 1000;
const DEFAULT_NEAR_PCT = 4.5;
const DEFAULT_ZZ_PCT = 2.0;
const DEFAULT_LOOKAHEAD_DAYS = 3;
const DEFAULT_BACKTEST_SESSIONS = 120;

export interface ConfirmedSwingPivot {
  idx: number;
  price: number;
  kind: 'H' | 'L';
  confirmIdx: number;
}

export interface EvaluatedCoilBase {
  side: Side;
  tier: SwingCoilTier | null;
  scoreOf4: number;
  basisDateIso: string;
  basisClose: number;
  triggerPrice: number;
  triggerPivotDateIso: string;
  invalidationPrice: number | null;
  distToTriggerAtClosePct: number;
  vol3ToVol20: number;
  closePos: number;
  near: boolean;
  quiet: boolean;
  strongClose: boolean;
  structureAligned: boolean;
  v20: number;
}

export interface SwingCoilInputStock {
  symbol: string;
  sector: string;
  dailyBars: CandleBar[];
  dailyBarsWithToday: CandleBar[];
  row: StockAnalyticsRow;
}

function barDateIsoIst(bar: CandleBar): string {
  const ts = typeof bar.ts === 'number' && Number.isFinite(bar.ts) ? bar.ts : Date.now();
  return new Date(ts + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function getIstClock(nowMs = Date.now()) {
  const d = new Date(nowMs + IST_OFFSET_MS);
  const dateIso = d.toISOString().slice(0, 10);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  const dow = d.getUTCDay();
  return {
    dateIso,
    timeIst: `${hh}:${mm}:${ss}`,
    mins,
    dow,
    isMarketHours: dow >= 1 && dow <= 5 && mins >= 9 * 60 + 8 && mins <= 15 * 60 + 30,
  };
}

/**
 * Exact causal ZigZag pivot detector (zero look-ahead bias).
 * Each pivot carries `confirmIdx`: the bar index on which the reversal threshold (`zzPct`)
 * was actually crossed. Any evaluation at bar `t` ONLY sees pivots with `confirmIdx <= t`.
 */
export function computeConfirmedSwings(
  highs: number[],
  lows: number[],
  zzPct = DEFAULT_ZZ_PCT
): ConfirmedSwingPivot[] {
  const out: ConfirmedSwingPivot[] = [];
  let mode: 'up' | 'down' | null = null;
  let hiIdx = 0;
  let loIdx = 0;
  const downMult = 1 - zzPct / 100;
  const upMult = 1 + zzPct / 100;

  for (let i = 0; i < highs.length; i++) {
    if (highs[i] >= highs[hiIdx]) hiIdx = i;
    if (lows[i] <= lows[loIdx]) loIdx = i;

    if (mode !== 'down' && hiIdx < i && lows[i] <= highs[hiIdx] * downMult) {
      out.push({ idx: hiIdx, price: highs[hiIdx], kind: 'H', confirmIdx: i });
      mode = 'down';
      loIdx = i;
    } else if (mode !== 'up' && loIdx < i && highs[i] >= lows[loIdx] * upMult) {
      out.push({ idx: loIdx, price: lows[loIdx], kind: 'L', confirmIdx: i });
      mode = 'up';
      hiIdx = i;
    }
  }
  return out;
}

/**
 * Evaluate the 4-condition Pre-Breakout Swing Coil rule at a specific finished daily bar index `t`.
 * Supports BOTH bullish CE (near unbroken swing high + quiet vol + strong close + HL)
 * and bearish PE mirror (near unbroken swing low + quiet vol + weak close + LH).
 */
export function evaluateCoilAtBar(
  bars: CandleBar[],
  highs: number[],
  lows: number[],
  closes: number[],
  volumes: number[],
  swings: ConfirmedSwingPivot[],
  t: number,
  side: Side,
  nearPct = DEFAULT_NEAR_PCT
): EvaluatedCoilBase | null {
  if (t < 24 || t >= bars.length) return null;

  const hs: ConfirmedSwingPivot[] = [];
  const ls: ConfirmedSwingPivot[] = [];
  for (let i = 0; i < swings.length; i++) {
    const p = swings[i];
    if (p.confirmIdx > t) break;
    if (p.kind === 'H') hs.push(p);
    else ls.push(p);
  }

  const closeT = closes[t];
  if (!Number.isFinite(closeT) || closeT <= 0) return null;

  const v3 = (volumes[t] + volumes[t - 1] + volumes[t - 2]) / 3;
  let v20Sum = 0;
  for (let k = t - 22; k < t - 2; k++) {
    v20Sum += volumes[k] || 0;
  }
  const v20 = v20Sum / 20;
  const volRatio = v20 > 0 ? Number((v3 / v20).toFixed(2)) : 1;
  const quiet = v20 > 0 && v3 < v20;

  const rng = highs[t] - lows[t];
  const closePos = rng > 0 ? Number(((closeT - lows[t]) / rng).toFixed(2)) : 0.5;
  const basisDateIso = barDateIsoIst(bars[t]);

  if (side === 'CE') {
    if (hs.length === 0) return null;
    const lastH = hs[hs.length - 1];
    let unbroken = true;
    for (let k = lastH.idx + 1; k <= t; k++) {
      if (highs[k] >= lastH.price) {
        unbroken = false;
        break;
      }
    }
    const distPct = Number(((lastH.price / closeT - 1) * 100).toFixed(2));
    const near = unbroken && distPct > 0 && distPct <= nearPct;
    const strongClose = closePos >= 0.8;
    const structureAligned = ls.length >= 2 && ls[ls.length - 1].price > ls[ls.length - 2].price;
    const invalidationPrice = ls.length >= 1 ? Number(ls[ls.length - 1].price.toFixed(2)) : null;

    let tier: SwingCoilTier | null = null;
    if (near && quiet && strongClose && structureAligned) tier = 'READY_4_OF_4';
    else if (near && quiet && structureAligned) tier = 'COIL_3_OF_4';

    const scoreOf4 =
      (near ? 1 : 0) + (quiet ? 1 : 0) + (strongClose ? 1 : 0) + (structureAligned ? 1 : 0);

    return {
      side: 'CE',
      tier,
      scoreOf4,
      basisDateIso,
      basisClose: Number(closeT.toFixed(2)),
      triggerPrice: Number(lastH.price.toFixed(2)),
      triggerPivotDateIso: barDateIsoIst(bars[lastH.idx]),
      invalidationPrice,
      distToTriggerAtClosePct: distPct,
      vol3ToVol20: volRatio,
      closePos,
      near,
      quiet,
      strongClose,
      structureAligned,
      v20,
    };
  } else {
    if (ls.length === 0) return null;
    const lastL = ls[ls.length - 1];
    let unbroken = true;
    for (let k = lastL.idx + 1; k <= t; k++) {
      if (lows[k] <= lastL.price) {
        unbroken = false;
        break;
      }
    }
    const distPct = Number(((1 - lastL.price / closeT) * 100).toFixed(2));
    const near = unbroken && distPct > 0 && distPct <= nearPct;
    const strongClose = closePos <= 0.2; // Weak close in bottom 20% of range for bearish coil
    const structureAligned = hs.length >= 2 && hs[hs.length - 1].price < hs[hs.length - 2].price; // Lower High
    const invalidationPrice = hs.length >= 1 ? Number(hs[hs.length - 1].price.toFixed(2)) : null;

    let tier: SwingCoilTier | null = null;
    if (near && quiet && strongClose && structureAligned) tier = 'READY_4_OF_4';
    else if (near && quiet && structureAligned) tier = 'COIL_3_OF_4';

    const scoreOf4 =
      (near ? 1 : 0) + (quiet ? 1 : 0) + (strongClose ? 1 : 0) + (structureAligned ? 1 : 0);

    return {
      side: 'PE',
      tier,
      scoreOf4,
      basisDateIso,
      basisClose: Number(closeT.toFixed(2)),
      triggerPrice: Number(lastL.price.toFixed(2)),
      triggerPivotDateIso: barDateIsoIst(bars[lastL.idx]),
      invalidationPrice,
      distToTriggerAtClosePct: distPct,
      vol3ToVol20: volRatio,
      closePos,
      near,
      quiet,
      strongClose,
      structureAligned,
      v20,
    };
  }
}

function getCompletedDailyBarsForBasis(
  bars: CandleBar[],
  excludeDateIso: string | null
): CandleBar[] {
  if (!excludeDateIso) return bars;
  return bars.filter((b) => barDateIsoIst(b) < excludeDateIso);
}

/**
 * Determine the finished daily bar slice used for Today's Active Coil Watchlist.
 * If the latest bar in `dailyBars` is today's in-progress session (or matches today's live session date),
 * exclude it so we evaluate STRICTLY on yesterday's completed close (no intraday contamination!).
 */
function pickTodayBasisBars(
  dailyBars: CandleBar[],
  todayIso: string,
  hasLiveSessionDiff: boolean
): CandleBar[] {
  if (dailyBars.length < 30) return [];
  const lastBarDate = barDateIsoIst(dailyBars[dailyBars.length - 1]);
  if (lastBarDate >= todayIso) {
    return getCompletedDailyBarsForBasis(dailyBars, todayIso);
  }
  // If market session already ran on a date later than lastBarDate (e.g. Yahoo/NSE daily lag),
  // dailyBars already ends at the previous completed close!
  if (hasLiveSessionDiff) {
    return dailyBars;
  }
  // On weekends / holidays with no live move yet, use the latest completed close
  return dailyBars;
}

function computeMedian(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export class SwingCoilEngine {
  /** Tracks exact IST timestamp when a coiled stock first broke its Swing High / Swing Low today */
  private triggerTimeRegistry = new Map<string, string>();
  private lastRegistryDate = '';

  /** Cache for static basis evaluations per symbol + basisDate so 3s ticks stay O(1) */
  private basisCache = new Map<
    string,
    {
      sigKey: string;
      ce: EvaluatedCoilBase | null;
      pe: EvaluatedCoilBase | null;
    }
  >();

  /** Cache for the 120-session backtest funnel (recomputed at most every 5 minutes) */
  private backtestCache: {
    computedAtMs: number;
    universeCount: number;
    backtestSessions: number;
    backtestDateFrom: string | null;
    backtestDateTo: string | null;
    breakoutMedianVolXCe: number | null;
    breakoutMedianVolXPe: number | null;
    funnelCe: SwingCoilFunnelRow[];
    funnelPe: SwingCoilFunnelRow[];
    recentHistoryCe: SwingCoilHistoryDay[];
    recentHistoryPe: SwingCoilHistoryDay[];
  } | null = null;

  private getEvaluatedPair(
    symbol: string,
    bars: CandleBar[]
  ): { ce: EvaluatedCoilBase | null; pe: EvaluatedCoilBase | null } {
    if (bars.length < 30) return { ce: null, pe: null };
    const last = bars[bars.length - 1];
    const sigKey = `${bars.length}:${last.ts}:${last.close}:${last.high}:${last.low}:${last.volume}`;
    const cached = this.basisCache.get(symbol);
    if (cached && cached.sigKey === sigKey) {
      return { ce: cached.ce, pe: cached.pe };
    }

    const highs = bars.map((b) => b.high);
    const lows = bars.map((b) => b.low);
    const closes = bars.map((b) => b.close);
    const volumes = bars.map((b) => b.volume);
    const sw = computeConfirmedSwings(highs, lows, DEFAULT_ZZ_PCT);
    const t = bars.length - 1;
    const ce = evaluateCoilAtBar(bars, highs, lows, closes, volumes, sw, t, 'CE', DEFAULT_NEAR_PCT);
    const pe = evaluateCoilAtBar(bars, highs, lows, closes, volumes, sw, t, 'PE', DEFAULT_NEAR_PCT);

    this.basisCache.set(symbol, { sigKey, ce, pe });
    return { ce, pe };
  }

  /**
   * Fast per-stock live Swing Coil evaluation used on every snapshot build.
   * Returns a `SwingCoilSignal` ONLY if the stock qualified as a 4/4 READY or 3/4 COIL
   * on the previous completed trading session close (CE or PE).
   */
  public evaluateLiveSignalForStock(
    symbol: string,
    sector: string,
    dailyBars: CandleBar[],
    row: StockAnalyticsRow,
    nowMs = Date.now()
  ): SwingCoilSignal | null {
    const clock = getIstClock(nowMs);
    if (this.lastRegistryDate !== clock.dateIso) {
      this.triggerTimeRegistry.clear();
      this.lastRegistryDate = clock.dateIso;
    }

    const hasLiveSessionDiff = Math.abs(row.ltp - row.prevClose) > 0.001 || row.cashShares > 0;
    const basisBars = pickTodayBasisBars(dailyBars, clock.dateIso, hasLiveSessionDiff);
    if (basisBars.length < 30) return null;

    const { ce, pe } = this.getEvaluatedPair(symbol, basisBars);
    const ceValid = ce && ce.tier !== null ? ce : null;
    const peValid = pe && pe.tier !== null ? pe : null;
    if (!ceValid && !peValid) return null;

    // Pick best side: prefer the side matching live direction, or 4/4 over 3/4
    let chosen: EvaluatedCoilBase;
    if (ceValid && peValid) {
      if (ceValid.tier === 'READY_4_OF_4' && peValid.tier !== 'READY_4_OF_4') chosen = ceValid;
      else if (peValid.tier === 'READY_4_OF_4' && ceValid.tier !== 'READY_4_OF_4') chosen = peValid;
      else chosen = row.side === 'PE' ? peValid : ceValid;
    } else {
      chosen = (ceValid ?? peValid)!;
    }

    return this.hydrateLiveTriggerStatus(symbol, sector, chosen, row, clock, false);
  }

  private hydrateLiveTriggerStatus(
    symbol: string,
    sector: string,
    base: EvaluatedCoilBase,
    row: StockAnalyticsRow,
    clock: ReturnType<typeof getIstClock>,
    isTomorrowPreview: boolean
  ): SwingCoilSignal {
    const isCe = base.side === 'CE';
    const liveLtp = row.ltp;
    const liveHigh = Math.max(row.dayHigh || liveLtp, liveLtp);
    const liveLow = Math.min(row.dayLow || liveLtp, liveLtp);

    let distToTriggerLivePct: number;
    let moveBeyondTriggerPct: number;
    let triggeredLive = false;
    let liveStatus: SwingCoilLiveStatus = 'ARMED';

    if (isTomorrowPreview) {
      distToTriggerLivePct = base.distToTriggerAtClosePct;
      moveBeyondTriggerPct = 0;
      liveStatus = base.distToTriggerAtClosePct <= 1.0 ? 'TESTING' : 'ARMED';
    } else if (isCe) {
      distToTriggerLivePct = Number(((base.triggerPrice / Math.max(0.05, liveLtp) - 1) * 100).toFixed(2));
      moveBeyondTriggerPct = Number(((liveLtp / base.triggerPrice - 1) * 100).toFixed(2));
      const highDistPct = (base.triggerPrice / Math.max(0.05, liveHigh) - 1) * 100;
      const brokeLive = liveLtp > base.triggerPrice || liveHigh > base.triggerPrice * 1.0005;
      const failedLive =
        (base.invalidationPrice !== null && liveLtp < base.invalidationPrice) ||
        row.liveChangePct <= -2.2;
      if (brokeLive && liveLtp >= base.triggerPrice * 0.995) {
        triggeredLive = true;
        liveStatus = 'TRIGGERED';
      } else if (failedLive) {
        liveStatus = 'FAILED';
      } else if (distToTriggerLivePct <= 1.0 || highDistPct <= 0.5) {
        liveStatus = 'TESTING';
      } else {
        liveStatus = 'ARMED';
      }
    } else {
      distToTriggerLivePct = Number(((1 - base.triggerPrice / Math.max(0.05, liveLtp)) * 100).toFixed(2));
      moveBeyondTriggerPct = Number(((1 - liveLtp / base.triggerPrice) * 100).toFixed(2));
      const lowDistPct = (1 - base.triggerPrice / Math.max(0.05, liveLow)) * 100;
      const brokeLive = liveLtp < base.triggerPrice || liveLow < base.triggerPrice * 0.9995;
      const failedLive =
        (base.invalidationPrice !== null && liveLtp > base.invalidationPrice) ||
        row.liveChangePct >= 2.2;
      if (brokeLive && liveLtp <= base.triggerPrice * 1.005) {
        triggeredLive = true;
        liveStatus = 'TRIGGERED';
      } else if (failedLive) {
        liveStatus = 'FAILED';
      } else if (distToTriggerLivePct <= 1.0 || lowDistPct <= 0.5) {
        liveStatus = 'TESTING';
      } else {
        liveStatus = 'ARMED';
      }
    }

    let triggeredAtIst: string | null = null;
    if (!isTomorrowPreview && triggeredLive) {
      const regKey = `${clock.dateIso}:${symbol}:${base.side}`;
      const existing = this.triggerTimeRegistry.get(regKey);
      if (existing) {
        triggeredAtIst = existing;
      } else {
        const stamped = clock.isMarketHours
          ? clock.timeIst
          : row.positionalPriority?.highPriorityAtIst ??
            row.positionalPriority?.detectedAtIst ??
            '09:15:00';
        this.triggerTimeRegistry.set(regKey, stamped);
        triggeredAtIst = stamped;
      }
    }

    const pp = row.positionalPriority;
    return {
      symbol,
      sector,
      side: base.side,
      tier: base.tier!,
      scoreOf4: base.tier === 'READY_4_OF_4' ? 4 : 3,
      basisDateIso: base.basisDateIso,
      basisClose: base.basisClose,
      triggerPrice: base.triggerPrice,
      triggerPivotDateIso: base.triggerPivotDateIso,
      invalidationPrice: base.invalidationPrice,
      distToTriggerAtClosePct: base.distToTriggerAtClosePct,
      distToTriggerLivePct,
      moveBeyondTriggerPct: Number(moveBeyondTriggerPct.toFixed(2)),
      vol3ToVol20: base.vol3ToVol20,
      closePos: base.closePos,
      conditions: {
        near: base.near,
        quiet: base.quiet,
        strongClose: base.strongClose,
        structureAligned: base.structureAligned,
      },
      liveStatus,
      triggeredLive,
      triggeredAtIst,
      liveLtp: Number(liveLtp.toFixed(2)),
      liveDayHigh: Number(liveHigh.toFixed(2)),
      liveDayLow: Number(liveLow.toFixed(2)),
      liveChangePct: Number(row.liveChangePct.toFixed(2)),
      liveRvol: row.rvolTm20,
      optionSymbol:
        row.side === base.side
          ? row.option.optionSymbol
          : `${symbol} ${row.option.strike} ${base.side}`,
      optionStrike: row.option.strike,
      optionLtp: Number(row.option.ltp.toFixed(2)),
      optionAboveR1: row.side === base.side && Boolean(pp?.optionAbovePivotR1),
      isGoldNow: Boolean(pp?.isGoldHighlight),
      goldRank: pp?.isGoldHighlight ? pp.rank : null,
      positionalScore: pp?.totalScore ?? null,
    };
  }

  private sortActiveCoils(list: SwingCoilSignal[]): SwingCoilSignal[] {
    const statusOrder: Record<SwingCoilLiveStatus, number> = {
      TRIGGERED: 0,
      TESTING: 1,
      ARMED: 2,
      FAILED: 3,
    };
    return [...list].sort((a, b) => {
      if (statusOrder[a.liveStatus] !== statusOrder[b.liveStatus]) {
        return statusOrder[a.liveStatus] - statusOrder[b.liveStatus];
      }
      if (a.liveStatus === 'TRIGGERED' && b.liveStatus === 'TRIGGERED') {
        if (Number(b.isGoldNow) !== Number(a.isGoldNow)) {
          return Number(b.isGoldNow) - Number(a.isGoldNow);
        }
        if (b.scoreOf4 !== a.scoreOf4) return b.scoreOf4 - a.scoreOf4;
        return b.moveBeyondTriggerPct - a.moveBeyondTriggerPct;
      }
      if (b.scoreOf4 !== a.scoreOf4) return b.scoreOf4 - a.scoreOf4;
      return a.distToTriggerLivePct - b.distToTriggerLivePct;
    });
  }

  /**
   * Run the exact 120-session causal backtest funnel across the entire F&O universe (both CE & PE)
   * matching `test5_swing_watchlist.py`, cached for 5 minutes so API calls are instant (<2ms).
   */
  private computeBacktestFunnel(inputs: SwingCoilInputStock[]) {
    const now = Date.now();
    if (
      this.backtestCache &&
      now - this.backtestCache.computedAtMs < 5 * 60_000 &&
      Math.abs(this.backtestCache.universeCount - inputs.length) <= 3
    ) {
      return this.backtestCache;
    }

    interface EvalRow {
      day: string;
      stock: string;
      sector: string;
      side: Side;
      distPct: number;
      volRatio: number;
      triggerPrice: number;
      near: boolean;
      quiet: boolean;
      strong: boolean;
      hl: boolean;
      all4: boolean;
      coil3: boolean;
      done: boolean;
      broke: boolean;
      maxGainPct: number;
      ret3dPct: number;
      breakVolX: number | null;
    }

    const ceRows: EvalRow[] = [];
    const peRows: EvalRow[] = [];
    const clock = getIstClock(now);

    for (const item of inputs) {
      const bars = getCompletedDailyBarsForBasis(item.dailyBars, clock.dateIso);
      if (bars.length < 40) continue;
      const highs = bars.map((b) => b.high);
      const lows = bars.map((b) => b.low);
      const closes = bars.map((b) => b.close);
      const volumes = bars.map((b) => b.volume);
      const sw = computeConfirmedSwings(highs, lows, DEFAULT_ZZ_PCT);
      const n = bars.length;
      const startT = Math.max(25, n - DEFAULT_BACKTEST_SESSIONS - DEFAULT_LOOKAHEAD_DAYS);

      for (let t = startT; t < n; t++) {
        const done = t + DEFAULT_LOOKAHEAD_DAYS < n;
        const cT = closes[t];
        if (!Number.isFinite(cT) || cT <= 0) continue;

        for (const side of ['CE', 'PE'] as const) {
          const ev = evaluateCoilAtBar(
            bars,
            highs,
            lows,
            closes,
            volumes,
            sw,
            t,
            side,
            DEFAULT_NEAR_PCT
          );
          if (!ev) continue;

          let broke = false;
          let maxGainPct = 0;
          let ret3dPct = 0;
          let breakVolX: number | null = null;

          if (done) {
            if (side === 'CE') {
              let maxFh = -Infinity;
              let brOffset = -1;
              for (let k = 1; k <= DEFAULT_LOOKAHEAD_DAYS; k++) {
                const fh = highs[t + k];
                if (fh > maxFh) maxFh = fh;
                if (brOffset === -1 && fh > ev.triggerPrice) brOffset = k;
              }
              broke = brOffset !== -1;
              maxGainPct = Number(((maxFh / cT - 1) * 100).toFixed(2));
              ret3dPct = Number(((closes[t + DEFAULT_LOOKAHEAD_DAYS] / cT - 1) * 100).toFixed(2));
              if (broke && ev.v20 > 0) {
                breakVolX = Number((volumes[t + brOffset] / ev.v20).toFixed(2));
              }
            } else {
              let minFl = Infinity;
              let brOffset = -1;
              for (let k = 1; k <= DEFAULT_LOOKAHEAD_DAYS; k++) {
                const fl = lows[t + k];
                if (fl < minFl) minFl = fl;
                if (brOffset === -1 && fl < ev.triggerPrice) brOffset = k;
              }
              broke = brOffset !== -1;
              maxGainPct = Number(((1 - minFl / cT) * 100).toFixed(2));
              ret3dPct = Number(((1 - closes[t + DEFAULT_LOOKAHEAD_DAYS] / cT) * 100).toFixed(2));
              if (broke && ev.v20 > 0) {
                breakVolX = Number((volumes[t + brOffset] / ev.v20).toFixed(2));
              }
            }
          }

          const row: EvalRow = {
            day: ev.basisDateIso,
            stock: item.symbol,
            sector: item.sector,
            side,
            distPct: ev.distToTriggerAtClosePct,
            volRatio: ev.vol3ToVol20,
            triggerPrice: ev.triggerPrice,
            near: ev.near,
            quiet: ev.quiet,
            strong: ev.strongClose,
            hl: ev.structureAligned,
            all4: ev.near && ev.quiet && ev.strongClose && ev.structureAligned,
            coil3: ev.near && ev.quiet && ev.structureAligned,
            done,
            broke,
            maxGainPct,
            ret3dPct,
            breakVolX,
          };
          if (side === 'CE') ceRows.push(row);
          else peRows.push(row);
        }
      }
    }

    const buildFunnel = (allRows: EvalRow[], sideLabel: string) => {
      const doneRows = allRows.filter((r) => r.done);
      const uniqueDays = Array.from(new Set(doneRows.map((r) => r.day))).sort();
      const ndays = Math.max(1, uniqueDays.length);
      const makeRow = (label: string, subset: EvalRow[]): SwingCoilFunnelRow => {
        if (subset.length === 0) {
          return {
            label,
            perDay: 0,
            brokePct: 0,
            gainGe3Pct: 0,
            median3dRetPct: 0,
            upRatePct: 0,
            sampleCount: 0,
          };
        }
        const brokeCnt = subset.filter((r) => r.broke).length;
        const g3Cnt = subset.filter((r) => r.maxGainPct >= 3).length;
        const upCnt = subset.filter((r) => r.ret3dPct > 0).length;
        return {
          label,
          perDay: Number((subset.length / ndays).toFixed(1)),
          brokePct: Number(((brokeCnt / subset.length) * 100).toFixed(1)),
          gainGe3Pct: Number(((g3Cnt / subset.length) * 100).toFixed(1)),
          median3dRetPct: Number(computeMedian(subset.map((r) => r.ret3dPct)).toFixed(2)),
          upRatePct: Math.round((upCnt / subset.length) * 100),
          sampleCount: subset.length,
        };
      };

      const pivotLbl = sideLabel === 'CE' ? 'SH' : 'SL';
      const structLbl = sideLabel === 'CE' ? 'HIGHER LOW' : 'LOWER HIGH';
      const closeLbl = sideLabel === 'CE' ? 'STRONG CLOSE' : 'WEAK CLOSE';

      const funnel: SwingCoilFunnelRow[] = [
        makeRow('All stock-days', doneRows),
        makeRow(`1 NEAR (0–4.5% to ${pivotLbl})`, doneRows.filter((r) => r.near)),
        makeRow('1+2 NEAR + QUIET VOL', doneRows.filter((r) => r.near && r.quiet)),
        makeRow(`1+2+3 +${closeLbl}`, doneRows.filter((r) => r.near && r.quiet && r.strong)),
        makeRow(`1+2+3+4 ALL 4 (+${structLbl})`, doneRows.filter((r) => r.all4)),
        makeRow(`1+2+4 PULLBACK COIL (3/4)`, doneRows.filter((r) => r.coil3)),
        makeRow('ALL 4 · Tight (0–2%)', doneRows.filter((r) => r.all4 && r.distPct <= 2)),
        makeRow('ALL 4 · Mid (2–4.5%)', doneRows.filter((r) => r.all4 && r.distPct > 2)),
      ];

      const brokeVols = doneRows
        .filter((r) => r.all4 && r.broke && r.breakVolX !== null)
        .map((r) => r.breakVolX!);
      const medianBreakVolX = brokeVols.length > 0 ? Number(computeMedian(brokeVols).toFixed(2)) : null;

      // Last 10 sessions history (showing all 4/4 READY + top 3/4 COIL picks per day)
      const allDays = Array.from(new Set(allRows.map((r) => r.day))).sort();
      const recentDays = allDays.slice(-10).reverse();
      const history: SwingCoilHistoryDay[] = recentDays.map((dt) => {
        const dayCoils = allRows
          .filter((r) => r.day === dt && (r.all4 || r.coil3))
          .sort((a, b) => {
            if (Number(b.all4) !== Number(a.all4)) return Number(b.all4) - Number(a.all4);
            return a.distPct - b.distPct;
          });
        const picks: SwingCoilHistoryPick[] = dayCoils.map((r) => ({
          symbol: r.stock,
          sector: r.sector,
          side: r.side,
          tier: r.all4 ? 'READY_4_OF_4' : 'COIL_3_OF_4',
          distPct: r.distPct,
          vol3ToVol20: r.volRatio,
          triggerPrice: r.triggerPrice,
          done: r.done,
          broke: r.broke,
          maxGainPct: r.done ? r.maxGainPct : null,
          ret3dPct: r.done ? r.ret3dPct : null,
        }));
        return {
          dateIso: dt,
          totalPicks: picks.length,
          ready4Count: picks.filter((p) => p.tier === 'READY_4_OF_4').length,
          coil3Count: picks.filter((p) => p.tier === 'COIL_3_OF_4').length,
          picks,
        };
      });

      return {
        funnel,
        medianBreakVolX,
        history,
        ndays: uniqueDays.length,
        dateFrom: uniqueDays[0] ?? null,
        dateTo: uniqueDays[uniqueDays.length - 1] ?? null,
      };
    };

    const ceRes = buildFunnel(ceRows, 'CE');
    const peRes = buildFunnel(peRows, 'PE');

    this.backtestCache = {
      computedAtMs: now,
      universeCount: inputs.length,
      backtestSessions: ceRes.ndays,
      backtestDateFrom: ceRes.dateFrom,
      backtestDateTo: ceRes.dateTo,
      breakoutMedianVolXCe: ceRes.medianBreakVolX,
      breakoutMedianVolXPe: peRes.medianBreakVolX,
      funnelCe: ceRes.funnel,
      funnelPe: peRes.funnel,
      recentHistoryCe: ceRes.history,
      recentHistoryPe: peRes.history,
    };
    return this.backtestCache;
  }

  /**
   * Build the complete Swing Coil Watchlist API response:
   *  - Today's Active Coils (computed from previous completed close + live trigger status)
   *  - Next Session Coils (computed using latest/today's close for tomorrow morning)
   *  - 120-Session Causal Backtest Funnels (CE & PE) + Last 10 Sessions Pick Outcomes
   */
  public buildWatchlistResponse(inputs: SwingCoilInputStock[]): SwingCoilWatchlistResponse {
    const nowMs = Date.now();
    const clock = getIstClock(nowMs);
    const todayActiveCoils: SwingCoilSignal[] = [];
    const nextSessionCoils: SwingCoilSignal[] = [];
    let todayBasisDateIso: string | null = null;
    let nextBasisDateIso: string | null = null;

    for (const item of inputs) {
      // 1) Today's Active Coils (from completed bars before today's session)
      const activeSig = this.evaluateLiveSignalForStock(
        item.symbol,
        item.sector,
        item.dailyBars,
        item.row,
        nowMs
      );
      if (activeSig) {
        todayActiveCoils.push(activeSig);
        if (!todayBasisDateIso || activeSig.basisDateIso > todayBasisDateIso) {
          todayBasisDateIso = activeSig.basisDateIso;
        }
      }

      // 2) Next Session Coils (evaluating latest bar including today's close/session)
      const nextBars = item.dailyBarsWithToday;
      if (nextBars.length >= 30) {
        const highs = nextBars.map((b) => b.high);
        const lows = nextBars.map((b) => b.low);
        const closes = nextBars.map((b) => b.close);
        const volumes = nextBars.map((b) => b.volume);
        const sw = computeConfirmedSwings(highs, lows, DEFAULT_ZZ_PCT);
        const t = nextBars.length - 1;
        for (const side of ['CE', 'PE'] as const) {
          const ev = evaluateCoilAtBar(
            nextBars,
            highs,
            lows,
            closes,
            volumes,
            sw,
            t,
            side,
            DEFAULT_NEAR_PCT
          );
          if (ev && ev.tier) {
            const sig = this.hydrateLiveTriggerStatus(
              item.symbol,
              item.sector,
              ev,
              item.row,
              clock,
              true
            );
            nextSessionCoils.push(sig);
            if (!nextBasisDateIso || sig.basisDateIso > nextBasisDateIso) {
              nextBasisDateIso = sig.basisDateIso;
            }
          }
        }
      }
    }

    const bt = this.computeBacktestFunnel(inputs);

    return {
      generatedAtIst: `${clock.dateIso} ${clock.timeIst} IST`,
      todayBasisDateIso,
      nextBasisDateIso,
      universeEvaluated: inputs.length,
      backtestSessions: bt.backtestSessions,
      backtestDateFrom: bt.backtestDateFrom,
      backtestDateTo: bt.backtestDateTo,
      breakoutMedianVolXCe: bt.breakoutMedianVolXCe,
      breakoutMedianVolXPe: bt.breakoutMedianVolXPe,
      todayActiveCoils: this.sortActiveCoils(todayActiveCoils),
      nextSessionCoils: this.sortActiveCoils(nextSessionCoils),
      funnelCe: bt.funnelCe,
      funnelPe: bt.funnelPe,
      recentHistoryCe: bt.recentHistoryCe,
      recentHistoryPe: bt.recentHistoryPe,
    };
  }

  public exportCsv(
    inputs: SwingCoilInputStock[],
    scope: 'today' | 'tomorrow' = 'today'
  ): { filename: string; csv: string } {
    const res = this.buildWatchlistResponse(inputs);
    const rows = scope === 'tomorrow' ? res.nextSessionCoils : res.todayActiveCoils;
    const basisDate =
      (scope === 'tomorrow' ? res.nextBasisDateIso : res.todayBasisDateIso) ??
      getIstClock().dateIso;

    const header = [
      'Basis Close Date',
      'Watchlist Scope',
      'Symbol',
      'Sector',
      'Side',
      'Coil Tier',
      'Live Status',
      'Triggered Time (IST)',
      'Basis Close (Rs)',
      'Trigger Swing High/Low (Rs)',
      'Swing Pivot Date',
      'Invalidation Level (Rs)',
      'Dist At Close (%)',
      'Dist Live (%)',
      'Move Beyond Trigger (%)',
      'Vol3/Vol20 Ratio',
      'Close Position (0-1)',
      'Live LTP (Rs)',
      'Live Change (%)',
      'Live RVOL',
      'ATM Option',
      'Option LTP (Rs)',
      'GOLD Now',
      'GOLD Rank',
    ];

    const lines = [header.map(csvCell).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.basisDateIso,
          scope === 'tomorrow' ? 'NEXT_SESSION_WATCHLIST' : 'TODAY_ACTIVE_COILS',
          r.symbol,
          r.sector,
          r.side,
          r.tier === 'READY_4_OF_4' ? '4/4 READY' : '3/4 COIL',
          r.liveStatus,
          r.triggeredAtIst ?? '',
          r.basisClose,
          r.triggerPrice,
          r.triggerPivotDateIso,
          r.invalidationPrice ?? '',
          r.distToTriggerAtClosePct,
          r.distToTriggerLivePct,
          r.moveBeyondTriggerPct,
          r.vol3ToVol20,
          r.closePos,
          r.liveLtp,
          r.liveChangePct,
          r.liveRvol ?? '',
          r.optionSymbol,
          r.optionLtp,
          r.isGoldNow ? 'YES' : 'NO',
          r.goldRank ?? '',
        ]
          .map(csvCell)
          .join(',')
      );
    }

    return {
      filename: `tradepulse_swing_coil_${scope}_${basisDate}.csv`,
      csv: '\uFEFF' + lines.join('\r\n') + '\r\n',
    };
  }
}

export const swingCoilEngine = new SwingCoilEngine();
