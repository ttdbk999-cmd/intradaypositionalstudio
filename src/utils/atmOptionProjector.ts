import type {
  CandleBar,
  LevelSource,
  OptionContractSnapshot,
  PremarkedLevel,
  Side,
  ZglLevelKind,
} from '../types/market.js';

function normCdf(x: number): number {
  const a = Math.abs(x);
  const t = 1 / (1 + 0.2316419 * a);
  const poly =
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const pdf = Math.exp(-0.5 * a * a) / Math.sqrt(2 * Math.PI);
  const p = pdf * poly;
  return x >= 0 ? 1 - p : p;
}

export function priceBlackScholesClient(
  spot: number,
  strike: number,
  dteDays: number,
  sigma: number,
  side: Side
): number {
  const s = Math.max(1, spot);
  const k = Math.max(1, strike);
  const t = Math.max(1 / 365, dteDays / 365);
  const r = 0.065;
  const vol = Math.max(0.12, Math.min(1.2, sigma));
  const sqrtT = Math.sqrt(t);
  const d1 = (Math.log(s / k) + (r + 0.5 * vol * vol) * t) / (vol * sqrtT);
  const d2 = d1 - vol * sqrtT;
  const intrinsic = side === 'CE' ? Math.max(0, s - k) : Math.max(0, k - s);
  if (side === 'CE') {
    const bs = s * normCdf(d1) - k * Math.exp(-r * t) * normCdf(d2);
    return Math.max(0.25, intrinsic, bs);
  }
  const bs = k * Math.exp(-r * t) * normCdf(-d2) - s * normCdf(-d1);
  return Math.max(0.25, intrinsic, bs);
}

function computeDteDays(): number {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const lastDay = new Date(y, m + 1, 0);
  // Last Tuesday of current month (NSE monthly expiry)
  while (lastDay.getDay() !== 2) {
    lastDay.setDate(lastDay.getDate() - 1);
  }
  const diffDays = (lastDay.getTime() - now.getTime()) / 86_400_000;
  if (diffDays >= 1) return Math.max(1, Math.min(35, diffDays));
  const nextLast = new Date(y, m + 2, 0);
  while (nextLast.getDay() !== 2) {
    nextLast.setDate(nextLast.getDate() - 1);
  }
  return Math.max(1, Math.min(35, (nextLast.getTime() - now.getTime()) / 86_400_000));
}

export function inferStrikeStepClient(price: number): number {
  if (price < 50) return 1;
  if (price < 150) return 2.5;
  if (price < 350) return 5;
  if (price < 900) return 10;
  if (price < 2000) return 20;
  if (price < 4500) return 50;
  if (price < 10000) return 100;
  if (price < 25000) return 250;
  return 500;
}

export interface StrikeQuoteOption {
  strike: number;
  side: Side;
  ltp: number;
  firstLtp: number;
  changePct: number | null;
  lotValue: number | null;
  isAtm: boolean;
  moneynessTag: 'ATM' | 'ITM' | 'OTM';
  ivPct: number;
}

/**
 * Builds a 7-strike chain (-3 to +3 NSE strike steps around ATM) for CE or PE,
 * calibrated directly against the live ATM contract LTP so ATM matches to the paisa.
 */
export function buildStrikeChain(
  liveSpot: number,
  openSpot: number,
  atmOption: OptionContractSnapshot,
  selectedSide: Side,
  lotSize?: number
): StrikeQuoteOption[] {
  const step = inferStrikeStepClient(liveSpot > 0 ? liveSpot : atmOption.strike);
  const dte = computeDteDays();
  const sigma = Math.max(0.12, Math.min(0.95, (atmOption.ivPct || 28) / 100));
  const bsAtmLive = priceBlackScholesClient(
    liveSpot,
    atmOption.strike,
    dte,
    sigma,
    atmOption.side
  );
  const scale = bsAtmLive > 0.25 && atmOption.ltp > 0.25 ? atmOption.ltp / bsAtmLive : 1;
  const clampedScale = Math.max(0.75, Math.min(1.35, scale));

  const seen = new Set<number>();
  const strikes: number[] = [];
  for (let offset = -3; offset <= 3; offset++) {
    const raw = atmOption.strike + offset * step;
    const rounded = Number(Math.max(step, raw).toFixed(2));
    if (!seen.has(rounded)) {
      seen.add(rounded);
      strikes.push(rounded);
    }
  }
  strikes.sort((a, b) => a - b);

  return strikes.map((strike) => {
    const isExactAtmContract = strike === atmOption.strike && selectedSide === atmOption.side;
    const isAtm = strike === atmOption.strike;
    const moneynessTag: 'ATM' | 'ITM' | 'OTM' = isAtm
      ? 'ATM'
      : selectedSide === 'CE'
      ? strike < atmOption.strike
        ? 'ITM'
        : 'OTM'
      : strike > atmOption.strike
      ? 'ITM'
      : 'OTM';

    let ltp: number;
    let firstLtp: number;
    if (isExactAtmContract) {
      ltp = Number(atmOption.ltp.toFixed(2));
      firstLtp = Number(atmOption.firstLtp.toFixed(2));
    } else {
      const bsLive = priceBlackScholesClient(liveSpot, strike, dte, sigma, selectedSide);
      ltp = Number(Math.max(0.25, bsLive * clampedScale).toFixed(2));
      const baseOpen = openSpot > 0 ? openSpot : liveSpot;
      const bsOpen = priceBlackScholesClient(
        baseOpen,
        strike,
        dte,
        sigma,
        selectedSide
      );
      firstLtp = Number(Math.max(0.25, bsOpen * clampedScale).toFixed(2));
    }

    const changePct =
      firstLtp > 0 ? Number((((ltp - firstLtp) / firstLtp) * 100).toFixed(1)) : null;
    const lotValue = lotSize && lotSize > 0 ? Math.round(ltp * lotSize) : null;

    return {
      strike,
      side: selectedSide,
      ltp,
      firstLtp,
      changePct,
      lotValue,
      isAtm,
      moneynessTag,
      ivPct: atmOption.ivPct,
    };
  });
}

/**
 * Synthesizes synchronized option OHLC candles for any user-selected strike & CE/PE side,
 * returning the exact backend ATM optionBars when the ATM contract itself is selected.
 */
export function synthesizeOptionBarsForStrike(
  cashBars: CandleBar[],
  backendAtmBars: CandleBar[],
  selected: StrikeQuoteOption,
  atmOption: OptionContractSnapshot,
  liveSpot: number
): CandleBar[] {
  if (
    selected.strike === atmOption.strike &&
    selected.side === atmOption.side &&
    backendAtmBars.length > 0
  ) {
    return backendAtmBars;
  }
  if (cashBars.length === 0) return [];

  const dte = computeDteDays();
  const sigma = Math.max(0.12, Math.min(0.95, (atmOption.ivPct || 28) / 100));
  const bsAtmLive = priceBlackScholesClient(
    liveSpot,
    atmOption.strike,
    dte,
    sigma,
    atmOption.side
  );
  const scale = bsAtmLive > 0.25 && atmOption.ltp > 0.25 ? atmOption.ltp / bsAtmLive : 1;
  const clampedScale = Math.max(0.75, Math.min(1.35, scale));

  const n = cashBars.length;
  return cashBars.map((b, idx) => {
    const barDte = dte + ((n - 1 - idx) / Math.max(1, n)) * 0.2;
    const o = Math.max(
      0.25,
      priceBlackScholesClient(b.open, selected.strike, barDte, sigma, selected.side) * clampedScale
    );
    const h = Math.max(
      0.25,
      priceBlackScholesClient(b.high, selected.strike, barDte, sigma, selected.side) * clampedScale
    );
    const l = Math.max(
      0.25,
      priceBlackScholesClient(b.low, selected.strike, barDte, sigma, selected.side) * clampedScale
    );
    const c = Math.max(
      0.25,
      priceBlackScholesClient(b.close, selected.strike, barDte, sigma, selected.side) * clampedScale
    );
    const hi = Math.max(o, h, l, c);
    const lo = Math.min(o, h, l, c);
    return {
      time: b.time,
      ts: b.ts,
      open: Number(o.toFixed(2)),
      high: Number(hi.toFixed(2)),
      low: Number(lo.toFixed(2)),
      close: Number(c.toFixed(2)),
      volume: Math.max(1, Math.round(b.volume * 0.35)),
    };
  });
}

export interface ProjectedOptionLevel {
  price: number;
  stockPrice: number;
  source: LevelSource;
  label: string;
  isTarget: boolean;
  isNext: boolean;
  zglKind?: ZglLevelKind;
  zglRank?: number;
  zglColor?: string;
  confluenceCount?: number;
  isDotted?: boolean;
}

/**
 * Maps all premarked Level Guy + zgl MTF stock price levels to the exact option price
 * of the currently selected strike & CE/PE side, calibrated smoothly to live LTP.
 */
export function projectOptionLevelsForStrike(
  levels: PremarkedLevel[],
  selected: StrikeQuoteOption,
  atmOption: OptionContractSnapshot,
  liveSpot: number,
  cashTarget: number | null,
  nextCashTarget?: number | null
): ProjectedOptionLevel[] {
  if (liveSpot <= 0 || (levels.length === 0 && cashTarget === null && nextCashTarget == null)) return [];
  const dte = computeDteDays();
  const sigma = Math.max(0.12, Math.min(0.95, (atmOption.ivPct || 28) / 100));
  const bsAtmLive = priceBlackScholesClient(
    liveSpot,
    atmOption.strike,
    dte,
    sigma,
    atmOption.side
  );
  const scale = bsAtmLive > 0.25 && atmOption.ltp > 0.25 ? atmOption.ltp / bsAtmLive : 1;
  const clampedScale = Math.max(0.75, Math.min(1.35, scale));

  const combinedLevels: PremarkedLevel[] = [...levels];
  if (
    cashTarget !== null &&
    Number.isFinite(cashTarget) &&
    !combinedLevels.some((l) => !l.isDotted && Math.abs(l.price - cashTarget) < 0.05)
  ) {
    combinedLevels.push({
      price: cashTarget,
      source: 'DARK',
      strength: 90,
      label: 'LG DARK',
      zglKind: 'LG_DARK',
      zglColor: '#E6FF00',
      isDotted: false,
    });
  }
  if (
    nextCashTarget != null &&
    Number.isFinite(nextCashTarget) &&
    !combinedLevels.some((l) => !l.isDotted && Math.abs(l.price - nextCashTarget) < 0.05)
  ) {
    combinedLevels.push({
      price: nextCashTarget,
      source: 'DARK',
      strength: 80,
      label: 'LG NEXT',
      zglKind: 'LG_DARK',
      zglColor: '#E6FF00',
      isDotted: false,
    });
  }

  return combinedLevels.map((lvl) => {
    const bsAtLevel = priceBlackScholesClient(
      lvl.price,
      selected.strike,
      dte,
      sigma,
      selected.side
    );
    const optPrice = Number(Math.max(0.25, bsAtLevel * clampedScale).toFixed(2));
    return {
      price: optPrice,
      stockPrice: lvl.price,
      source: lvl.source,
      label: lvl.label || lvl.source,
      isTarget: !lvl.isDotted && cashTarget !== null && Math.abs(lvl.price - cashTarget) < 0.05,
      isNext: !lvl.isDotted && nextCashTarget != null && Math.abs(lvl.price - nextCashTarget) < 0.05,
      zglKind: lvl.zglKind,
      zglRank: lvl.zglRank,
      zglColor: lvl.zglColor,
      confluenceCount: lvl.confluenceCount,
      isDotted: lvl.isDotted,
    };
  });
}

export interface ProjectedAtmExit {
  targetSpot: number;
  projectedOptionPrice: number;
  optionDeltaPts: number;
  projected1LotPnl: number | null;
}

/**
 * Projects the ATM option's price when the underlying stock reaches `targetSpot`,
 * calibrated smoothly against the contract's live LTP at `liveSpot`.
 */
export function projectAtmOptionAtSpot(
  targetSpot: number,
  liveSpot: number,
  option: OptionContractSnapshot,
  lotSize?: number
): ProjectedAtmExit {
  const dte = computeDteDays();
  const sigma = Math.max(0.12, Math.min(0.95, (option.ivPct || 28) / 100));
  const bsLive = priceBlackScholesClient(liveSpot, option.strike, dte, sigma, option.side);
  const bsTarget = priceBlackScholesClient(targetSpot, option.strike, dte, sigma, option.side);
  const scale = bsLive > 0.25 && option.ltp > 0.25 ? option.ltp / bsLive : 1;
  const clampedScale = Math.max(0.75, Math.min(1.35, scale));
  const projectedOptionPrice = Number(Math.max(0.25, bsTarget * clampedScale).toFixed(2));
  const optionDeltaPts = Number((projectedOptionPrice - option.ltp).toFixed(2));
  const projected1LotPnl =
    lotSize && lotSize > 0 ? Math.round(optionDeltaPts * lotSize) : null;

  return {
    targetSpot,
    projectedOptionPrice,
    optionDeltaPts,
    projected1LotPnl,
  };
}

export function formatShortRupees(val: number): string {
  const sign = val >= 0 ? '+' : '-';
  const abs = Math.abs(val);
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}k`;
  return `${sign}₹${Math.round(abs)}`;
}
