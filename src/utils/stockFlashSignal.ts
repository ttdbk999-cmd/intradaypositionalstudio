import type { StockAnalyticsRow } from '../types/market.js';

export type StockFlashTier = 'HIGH_DARK_PURPLE' | 'LIGHT_PURPLE_LEVEL' | 'AMBER_RSI10' | 'NONE';

export interface StockFlashMeta {
  tier: StockFlashTier;
  rowClass: string;
  symbolClass: string;
  tagClass: string;
  pingClass: string;
  dotClass: string;
  borderClass: string;
  shortLabel: string;
  secondaryRsiLabel: string | null;
  tooltip: string;
}

export function getStockFlashSignal(stock: StockAnalyticsRow): StockFlashMeta {
  const hasLevelAvailable =
    stock.roomStatus === 'ROOM_AVAILABLE' &&
    stock.cashTarget !== null &&
    (stock.liveRoomPoints ?? 0) > 0;

  const isFreshRsiCross = Boolean(
    stock.rsi10_15mJustCrossed70 ||
      (stock.rsi10_15mGt70 && (stock.rsi10_15mPrev <= 70 || stock.rsi10_15mStreakGt70 <= 2))
  );

  // HIGH PRIORITY: Levels still available AND 15m RSI(10) just crossed > 70 -> Intense Dark Purple Flash
  if (hasLevelAvailable && isFreshRsiCross) {
    return {
      tier: 'HIGH_DARK_PURPLE',
      rowClass: 'signal-row-dark-purple',
      symbolClass: 'signal-text-dark-purple',
      tagClass: 'signal-text-dark-purple',
      pingClass: 'bg-purple-500',
      dotClass: 'bg-purple-400 ring-1 ring-purple-200/80',
      borderClass: 'border-purple-500/90',
      shortLabel: `HIGH LVL+R10 ${stock.rsi10_15m.toFixed(0)}`,
      secondaryRsiLabel: null,
      tooltip: `HIGH PRIORITY · Level still open (+${stock.liveRoomPoints?.toFixed(1)}pt to ${stock.targetSource ?? 'LVL'} ₹${stock.cashTarget?.toFixed(1)}) AND 15m RSI(10) just crossed > 70 (${stock.rsi10_15mPrev?.toFixed(1) ?? '—'} → ${stock.rsi10_15m.toFixed(1)})`,
    };
  }

  // LEVEL AVAILABLE: Levels still exist -> Light Purple Flash
  if (hasLevelAvailable) {
    const roomStr =
      stock.liveRoomPoints !== null ? `+${stock.liveRoomPoints.toFixed(0)}pt` : 'OPEN';
    return {
      tier: 'LIGHT_PURPLE_LEVEL',
      rowClass: 'signal-row-light-purple',
      symbolClass: 'signal-text-light-purple',
      tagClass: 'signal-text-light-purple',
      pingClass: 'bg-purple-300',
      dotClass: 'bg-purple-300',
      borderClass: 'border-purple-300/65',
      shortLabel: `LVL ${roomStr}`,
      secondaryRsiLabel: stock.rsi10_15mGt70 ? `R10 ${stock.rsi10_15m.toFixed(0)}` : null,
      tooltip: `Level Still Exists · ${roomStr} remaining to ${stock.targetSource ?? 'LVL'} ₹${stock.cashTarget?.toFixed(1)}${
        stock.rsi10_15mGt70 ? ` · 15m RSI(10) = ${stock.rsi10_15m.toFixed(1)} (>70)` : ''
      }`,
    };
  }

  // 15m RSI(10) > 70 without open level room -> Amber-Gold Flash
  if (stock.rsi10_15mGt70) {
    return {
      tier: 'AMBER_RSI10',
      rowClass: 'rsi10-row-flash',
      symbolClass: 'rsi10-stock-flash',
      tagClass: 'rsi10-stock-flash',
      pingClass: 'bg-amber-400',
      dotClass: 'bg-amber-400',
      borderClass: 'border-amber-500/70',
      shortLabel: `R10 ${stock.rsi10_15m.toFixed(0)}`,
      secondaryRsiLabel: null,
      tooltip: `15m Wilder RSI(10) = ${stock.rsi10_15m.toFixed(1)} (>70 · ${stock.rsi10_15mStreakGt70} consecutive 15m bars)`,
    };
  }

  return {
    tier: 'NONE',
    rowClass: '',
    symbolClass: 'text-slate-100',
    tagClass: '',
    pingClass: '',
    dotClass: '',
    borderClass: 'border-slate-800',
    shortLabel: '',
    secondaryRsiLabel: null,
    tooltip: '',
  };
}
