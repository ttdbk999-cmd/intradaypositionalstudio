import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  History,
  Loader2,
  Pin,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  PositionalBreakoutScope,
  PositionalFilterConfig,
  PositionalStrictMode,
  Side,
  StockAnalyticsRow,
  Timeframe,
} from '../types/market.js';
import { useAngelOneOrder } from './AngelOneOrderContext.js';
import { FilterScanActionBar } from './FilterScanActionBar.js';
import {
  createDefaultMonthlyRsiFilter,
  formatMonthlyRsiCrossBadge,
  getMonthlyRsiPoint,
  matchesMonthlyRsiFilter,
  MonthlyRsiFilterCard,
} from './MonthlyRsiFilterCard.js';
import { PositionalBacktestPanel } from './PositionalBacktestPanel.js';
import {
  createDefaultRsiBounds,
  hasActiveRsiBounds,
  matchesRsiBounds,
  RsiMultiTfGrid,
} from './RsiMultiTfGrid.js';
import { useStockHover } from './StockHoverChart.js';
import { getStockFlashSignal } from '../utils/stockFlashSignal.js';

interface PositionalViewProps {
  stocks: StockAnalyticsRow[];
  ceConfig: PositionalFilterConfig;
  peConfig: PositionalFilterConfig;
  specialSessionNaRvol: boolean;
  oiDaysLoaded: number;
  deliveryDaysLoaded: number;
  lastFullRefreshIst: string;
  isSyncingNse: boolean;
  confirmedSymbols: Set<string>;
  pinnedSymbols: Set<string>;
  onToggleConfirmSymbol: (symbol: string) => void;
  onTogglePinSymbol: (symbol: string) => void;
  onChangeCeConfig: (next: PositionalFilterConfig) => void;
  onChangePeConfig: (next: PositionalFilterConfig) => void;
  onResetCeConfig: () => void;
  onResetPeConfig: () => void;
  onRefreshEverything: () => void;
  onSelectStock: (symbol: string) => void;
}

const RSI_TFS: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1D', '1W'];

const STREAK_TF_OPTIONS: Array<{ id: 'ANY_MTF' | Timeframe; label: string }> = [
  { id: 'ANY_MTF', label: 'Any' },
  { id: '1D', label: '1D' },
  { id: '4h', label: '4h' },
  { id: '1h', label: '1h' },
  { id: '15m', label: '15m' },
  { id: '5m', label: '5m' },
  { id: '1m', label: '1m' },
  { id: '1W', label: '1W' },
];

function countLast10Match(
  r: StockAnalyticsRow,
  tf: Timeframe,
  threshold: number,
  comparator: 'GT' | 'LT'
): number {
  const arr = r.mtfRsi[tf]?.last10Rsi;
  if (arr && arr.length > 0) {
    return comparator === 'GT'
      ? arr.filter((v) => v > threshold).length
      : arr.filter((v) => v < threshold).length;
  }
  return comparator === 'GT'
    ? r.mtfRsi[tf]?.candlesGt70Last10 ?? 0
    : r.mtfRsi[tf]?.candlesLt30Last10 ?? 0;
}

function getBestStreakCount(
  r: StockAnalyticsRow,
  config: PositionalFilterConfig
): number {
  if (config.rsiTimeframeMode === 'ANY_MTF') {
    let best = 0;
    for (const tf of RSI_TFS) {
      const cnt = countLast10Match(r, tf, config.rsiThreshold, config.rsiComparator);
      if (cnt > best) best = cnt;
    }
    return best;
  }
  return countLast10Match(
    r,
    config.rsiTimeframeMode,
    config.rsiThreshold,
    config.rsiComparator
  );
}

function matchesPositionalBreakoutScope(
  s: StockAnalyticsRow,
  onlyBreakouts: boolean,
  scope?: PositionalBreakoutScope
): boolean {
  const effectiveScope: PositionalBreakoutScope =
    scope ?? (onlyBreakouts ? 'ANY_BO' : 'ALL');
  const t = s.positionalBreakoutType;
  if (effectiveScope === 'ALL') {
    return onlyBreakouts ? t !== 'NONE' : true;
  }
  if (effectiveScope === 'ANY_BO') return t !== 'NONE';
  if (effectiveScope === '20D_5D') {
    return (
      t === '20D_HIGH_BREAK' ||
      t === '20D_LOW_BREAK' ||
      t === '5D_HIGH_BREAK' ||
      t === '5D_LOW_BREAK'
    );
  }
  if (effectiveScope === '20D') return t === '20D_HIGH_BREAK' || t === '20D_LOW_BREAK';
  if (effectiveScope === '5D') return t === '5D_HIGH_BREAK' || t === '5D_LOW_BREAK';
  if (effectiveScope === '1D') return t === '1D_HIGH_BREAK' || t === '1D_LOW_BREAK';
  return true;
}

function matchesStrictConfluenceMode(
  s: StockAnalyticsRow,
  targetSide: Side,
  mode?: PositionalStrictMode
): boolean {
  const m = mode ?? 'OFF';
  if (m === 'OFF') return true;
  const sc = s.strictConfluence;
  if (!sc) return false;
  if (targetSide === 'CE') {
    if (m === 'TREND_3') {
      return sc.ceChecks.aboveSma20 && sc.ceChecks.aboveSma200 && sc.ceChecks.aboveSupertrend;
    }
    if (m === 'DAILY_4') return sc.ceDailyCoreOk;
    if (m === 'POS_6' || m === 'ARMED_5') return sc.ceHigherTfReady;
    if (m === 'STRICT_7') return sc.ceFullAligned;
  } else {
    if (m === 'TREND_3') {
      return sc.peChecks.belowSma20 && sc.peChecks.belowSma200 && sc.peChecks.belowSupertrend;
    }
    if (m === 'DAILY_4') return sc.peDailyCoreOk;
    if (m === 'POS_6' || m === 'ARMED_5') return sc.peHigherTfReady;
    if (m === 'STRICT_7') return sc.peFullAligned;
  }
  return true;
}

export function filterAndSortPositionalSide(
  stocks: StockAnalyticsRow[],
  targetSide: Side,
  config: PositionalFilterConfig,
  specialSessionNaRvol: boolean,
  confirmedSymbols: Set<string>
): StockAnalyticsRow[] {
  return stocks
    .filter((s) => {
      if (s.side !== targetSide) return false;
      if (s.cashShares < config.minCashShares) return false;

      if (!specialSessionNaRvol) {
        const rvolVal = s.rvolTm20 ?? 0;
        if (rvolVal < config.minRvol) return false;
      } else if (s.vol60Burst < config.minRvol) {
        return false;
      }

      if (!matchesStrictConfluenceMode(s, targetSide, config.strictConfluenceMode)) {
        return false;
      }

      const minWeeklyRvol = config.minWeeklyRvol ?? 0;
      if (minWeeklyRvol > 0 && (s.weeklyRvol ?? 0) < minWeeklyRvol) {
        return false;
      }
      const minWeeklyRturn = config.minWeeklyRturnover ?? 0;
      if (minWeeklyRturn > 0 && (s.weeklyRturnover ?? 0) < minWeeklyRturn) {
        return false;
      }
      const minWeek1Rvol = config.minWeek1Rvol ?? 0;
      if (minWeek1Rvol > 0 && (s.week1Rvol ?? 0) < minWeek1Rvol) {
        return false;
      }
      const minWeek1Rturn = config.minWeek1Rturnover ?? 0;
      if (minWeek1Rturn > 0 && (s.week1Rturnover ?? 0) < minWeek1Rturn) {
        return false;
      }

      if (!matchesRsiBounds(s, config.rsiBounds)) return false;
      if (!matchesMonthlyRsiFilter(s, config.monthlyRsi, targetSide)) return false;

      const streakCount = getBestStreakCount(s, config);
      if (streakCount < config.minRsiCandlesGt70) return false;

      if (!matchesPositionalBreakoutScope(s, config.onlyBreakouts, config.breakoutScope)) {
        return false;
      }
      if (
        config.onlyConfirmed &&
        !s.positionalBreakoutConfirmed &&
        !confirmedSymbols.has(s.symbol)
      ) {
        return false;
      }

      if (
        config.onlyRisingRvol &&
        s.rvolTrend !== 'SURGING' &&
        s.rvolTrend !== 'RISING' &&
        !s.lateStartSurge
      ) {
        return false;
      }

      if (config.minDeliveryPct > 0 && (s.deliveryPct ?? 0) < config.minDeliveryPct) {
        return false;
      }
      if (
        config.minOiChangePct > -100 &&
        (s.oiChange1dPct ?? -999) < config.minOiChangePct
      ) {
        return false;
      }

      return true;
    })
    .sort((a, b) => {
      if (config.sortBy === 'WEEKLY_RVOL') {
        if ((b.weeklyRvol ?? 0) !== (a.weeklyRvol ?? 0)) {
          return (b.weeklyRvol ?? 0) - (a.weeklyRvol ?? 0);
        }
        return (b.weeklyRturnover ?? 0) - (a.weeklyRturnover ?? 0);
      }
      if (config.sortBy === 'WEEKLY_RTURN') {
        if ((b.weeklyRturnover ?? 0) !== (a.weeklyRturnover ?? 0)) {
          return (b.weeklyRturnover ?? 0) - (a.weeklyRturnover ?? 0);
        }
        return (b.weeklyRvol ?? 0) - (a.weeklyRvol ?? 0);
      }
      if (config.sortBy === 'WEEK1_RVOL') {
        if ((b.week1Rvol ?? 0) !== (a.week1Rvol ?? 0)) {
          return (b.week1Rvol ?? 0) - (a.week1Rvol ?? 0);
        }
        return (b.week1Rturnover ?? 0) - (a.week1Rturnover ?? 0);
      }
      if (config.sortBy === 'RVOL_SURGE') {
        const la = a.lateStartSurge ? 1 : 0;
        const lb = b.lateStartSurge ? 1 : 0;
        if (lb !== la) return lb - la;
        if (b.rvolAcceleration !== a.rvolAcceleration) return b.rvolAcceleration - a.rvolAcceleration;
        return b.breakoutScore - a.breakoutScore;
      }
      if (config.sortBy === 'MOVE_DESC') {
        return targetSide === 'CE'
          ? b.liveChangePct - a.liveChangePct
          : a.liveChangePct - b.liveChangePct;
      }
      if (config.sortBy === 'SCORE_DESC') {
        return b.breakoutScore - a.breakoutScore;
      }
      if (config.sortBy === 'DELIV_DESC') {
        return (b.deliveryPct ?? -1) - (a.deliveryPct ?? -1);
      }

      const aConf = a.positionalBreakoutConfirmed || confirmedSymbols.has(a.symbol) ? 1 : 0;
      const bConf = b.positionalBreakoutConfirmed || confirmedSymbols.has(b.symbol) ? 1 : 0;
      if (aConf !== bConf) return bConf - aConf;
      const am = getBestStreakCount(a, config);
      const bm = getBestStreakCount(b, config);
      if (bm !== am) return bm - am;
      return b.breakoutScore - a.breakoutScore;
    });
}

interface PositionalSidePanelProps {
  side: Side;
  totalSideCount: number;
  allSideStocks: StockAnalyticsRow[];
  rows: StockAnalyticsRow[];
  config: PositionalFilterConfig;
  specialSessionNaRvol: boolean;
  confirmedSymbols: Set<string>;
  pinnedSymbols: Set<string>;
  expandedSymbol: string | null;
  onToggleExpand: (symbol: string) => void;
  onToggleConfirmSymbol: (symbol: string) => void;
  onTogglePinSymbol: (symbol: string) => void;
  onChangeConfig: (next: PositionalFilterConfig) => void;
  onResetConfig: () => void;
  onSelectStock: (symbol: string) => void;
  onMirrorFromOther?: () => void;
}

const PositionalSidePanel: React.FC<PositionalSidePanelProps> = ({
  side,
  totalSideCount,
  allSideStocks,
  rows,
  config,
  specialSessionNaRvol,
  confirmedSymbols,
  pinnedSymbols,
  expandedSymbol,
  onToggleExpand,
  onToggleConfirmSymbol,
  onTogglePinSymbol,
  onChangeConfig,
  onResetConfig,
  onSelectStock,
  onMirrorFromOther,
}) => {
  const isCe = side === 'CE';
  const { getHoverProps, dismissHover } = useStockHover();
  const {
    settings: angelSettings,
    placingKey: angelPlacingKey,
    triggerOneClickAtmOrder,
  } = useAngelOneOrder();
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [draftConfig, setDraftConfig] = useState<PositionalFilterConfig>(config);
  const [lastScannedIst, setLastScannedIst] = useState<string | null>(null);
  const [scanPulse, setScanPulse] = useState<boolean>(false);
  const tableWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftConfig(config);
  }, [config]);

  const updateConfig = (next: PositionalFilterConfig) => {
    setDraftConfig(next);
    if (autoRefresh) {
      onChangeConfig(next);
    }
  };

  const hasPendingChanges =
    !autoRefresh && JSON.stringify(draftConfig) !== JSON.stringify(config);

  const handleSearchNow = () => {
    onChangeConfig(draftConfig);
    const ist = new Date(Date.now() + 19800 * 1000).toISOString().slice(11, 19);
    setLastScannedIst(ist);
    setScanPulse(true);
    setTimeout(() => setScanPulse(false), 700);
    tableWrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const activeViewCfg = draftConfig;
  const compSymbol = activeViewCfg.rsiComparator === 'GT' ? '>' : '<';
  const strictCount = rows.filter((s) => getBestStreakCount(s, config) === 10).length;

  // Live step-by-step filter funnel so user can immediately see which filter is narrowing CE/PE results
  const funnel = useMemo(() => {
    const step1SharesRvol = allSideStocks.filter((s) => {
      if (s.cashShares < config.minCashShares) return false;
      if (!specialSessionNaRvol) {
        if ((s.rvolTm20 ?? 0) < config.minRvol) return false;
      } else if (s.vol60Burst < config.minRvol) {
        return false;
      }
      return true;
    });
    const step1bStrict = step1SharesRvol.filter((s) =>
      matchesStrictConfluenceMode(s, side, config.strictConfluenceMode)
    );
    const step2Weekly = step1bStrict.filter((s) => {
      if ((config.minWeeklyRvol ?? 0) > 0 && (s.weeklyRvol ?? 0) < (config.minWeeklyRvol ?? 0)) return false;
      if ((config.minWeeklyRturnover ?? 0) > 0 && (s.weeklyRturnover ?? 0) < (config.minWeeklyRturnover ?? 0)) return false;
      if ((config.minWeek1Rvol ?? 0) > 0 && (s.week1Rvol ?? 0) < (config.minWeek1Rvol ?? 0)) return false;
      if ((config.minWeek1Rturnover ?? 0) > 0 && (s.week1Rturnover ?? 0) < (config.minWeek1Rturnover ?? 0)) return false;
      return true;
    });
    const step3Rsi7 = step2Weekly.filter((s) => matchesRsiBounds(s, config.rsiBounds));
    const step4Monthly = step3Rsi7.filter((s) => matchesMonthlyRsiFilter(s, config.monthlyRsi, side));
    const step5Streak = step4Monthly.filter(
      (s) => getBestStreakCount(s, config) >= config.minRsiCandlesGt70
    );
    const step6Breakout = step5Streak.filter((s) => {
      if (!matchesPositionalBreakoutScope(s, config.onlyBreakouts, config.breakoutScope)) return false;
      if (config.onlyConfirmed && !s.positionalBreakoutConfirmed && !confirmedSymbols.has(s.symbol)) return false;
      if (
        config.onlyRisingRvol &&
        s.rvolTrend !== 'SURGING' &&
        s.rvolTrend !== 'RISING' &&
        !s.lateStartSurge
      ) {
        return false;
      }
      if (config.minDeliveryPct > 0 && (s.deliveryPct ?? 0) < config.minDeliveryPct) return false;
      if (config.minOiChangePct > -100 && (s.oiChange1dPct ?? -999) < config.minOiChangePct) return false;
      return true;
    });
    return {
      total: allSideStocks.length,
      sharesRvol: step1SharesRvol.length,
      strictGate: step1bStrict.length,
      weekly: step2Weekly.length,
      rsi7: step3Rsi7.length,
      monthly: step4Monthly.length,
      streak: step5Streak.length,
      finalCount: step6Breakout.length,
    };
  }, [allSideStocks, config, specialSessionNaRvol, confirmedSymbols, side]);

  return (
    <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden space-y-0">
      {/* Side Set Header */}
      <div className="px-4 py-3 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {isCe ? (
            <ArrowUpRight className="w-4 h-4 text-emerald-400" />
          ) : (
            <ArrowDownRight className="w-4 h-4 text-rose-400" />
          )}
          <h3 className="font-display font-semibold text-sm text-slate-100">
            {isCe ? 'CE Positional Set (Bullish ATM Call)' : 'PE Positional Set (Bearish ATM Put)'}
          </h3>
          <span
            className={`px-2 py-0.5 rounded font-mono-num text-[11px] font-semibold ${
              isCe
                ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/50'
                : 'bg-rose-950/60 text-rose-300 border border-rose-700/50'
            }`}
          >
            {rows.length} {side} Matches
          </span>
          <span className="font-mono-num text-[11px] text-slate-400">
            · {strictCount} at 10/10 RSI {compSymbol} {config.rsiThreshold}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {/* Strict Positional Core Selector (Daily RSI(6) · 1H RSI(5) · 1H Opt RSI(10) · SMA20/200 · ST(7,3)) */}
          <div className="inline-flex rounded border border-slate-700 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
            {(
              [
                ['DAILY_4', '4/4 Daily R(6)'],
                ['POS_6', '6/6 Held Pool'],
                ['STRICT_7', '5m/1m Alert'],
                ['TREND_3', 'SMA+ST(7,3)'],
                ['OFF', 'Off'],
              ] as const
            ).map(([mode, label]) => {
              const active = (activeViewCfg.strictConfluenceMode ?? 'OFF') === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() =>
                    updateConfig({
                      ...activeViewCfg,
                      strictConfluenceMode: mode,
                      minRvol: mode === 'OFF' ? activeViewCfg.minRvol : Math.max(1.2, activeViewCfg.minRvol),
                      minCashShares:
                        mode === 'OFF'
                          ? activeViewCfg.minCashShares
                          : Math.max(50000, activeViewCfg.minCashShares),
                    })
                  }
                  title={
                    mode === 'DAILY_4'
                      ? `${side}: Price ${isCe ? '>' : '<'} Daily SMA20 & SMA200, Supertrend(7,3), Daily RSI(6) ${isCe ? '>70' : '<30'} + RVOL ≥1.2x & Shares ≥50k`
                      : mode === 'POS_6'
                      ? `${side}: Full 6/6 Background Held Core (Daily RSI(6) + 1H RSI(5) + 1H ${side} Option RSI(10) >70 + SMA20/200 + ST(7,3))`
                      : mode === 'STRICT_7'
                      ? `${side}: Held 6/6 Core + 5m (8/8c) OR 1m (10/10c) OR Both Triggered`
                      : mode === 'TREND_3'
                      ? `${side}: Price ${isCe ? '>' : '<'} Daily SMA20, SMA200 & Supertrend(7,3)`
                      : 'Disable SMA20/SMA200/Supertrend(7,3) gate'
                  }
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    active
                      ? isCe
                        ? 'bg-emerald-700 text-white font-semibold'
                        : 'bg-rose-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() =>
              updateConfig({
                ...activeViewCfg,
                minRvol: 0,
                minCashShares: 0,
                minWeeklyRvol: 0,
                minWeeklyRturnover: 0,
                minWeek1Rvol: 0,
                minWeek1Rturnover: 0,
                rsiBounds: createDefaultRsiBounds(),
                monthlyRsi: createDefaultMonthlyRsiFilter(side),
                minRsiCandlesGt70: 0,
                onlyBreakouts: false,
                breakoutScope: 'ALL',
                strictConfluenceMode: 'OFF',
                onlyConfirmed: false,
                onlyRisingRvol: false,
                minDeliveryPct: 0,
                minOiChangePct: -100,
              })
            }
            className="px-2.5 py-1 rounded border border-sky-600/70 bg-sky-950/40 text-sky-200 hover:bg-sky-950/70 font-medium cursor-pointer"
          >
            Show All {side} ({totalSideCount})
          </button>

          <button
            type="button"
            onClick={() =>
              updateConfig({
                ...activeViewCfg,
                minRvol: 1.5,
                minCashShares: 50000,
                rsiComparator: isCe ? 'GT' : 'LT',
                rsiThreshold: isCe ? 70 : 30,
                minRsiCandlesGt70: 10,
                onlyBreakouts: true,
                breakoutScope: 'ANY_BO',
                onlyConfirmed: false,
              })
            }
            className={`px-2.5 py-1 rounded border cursor-pointer ${
              isCe
                ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-200'
                : 'border-rose-700/60 bg-rose-950/40 text-rose-200'
            }`}
          >
            {isCe ? 'Strict 10/10 > 70' : 'Strict 10/10 < 30'}
          </button>

          <button
            type="button"
            onClick={() =>
              updateConfig({
                ...activeViewCfg,
                minRvol: 1.2,
                minCashShares: 25000,
                rsiComparator: isCe ? 'GT' : 'LT',
                rsiThreshold: isCe ? 65 : 35,
                minRsiCandlesGt70: 5,
                onlyBreakouts: false,
                breakoutScope: 'ALL',
                onlyConfirmed: false,
              })
            }
            className="px-2.5 py-1 rounded border border-slate-700 bg-[#0B1120] text-slate-300 hover:border-slate-600 cursor-pointer"
          >
            {isCe ? 'Sustained ≥5/10 > 65' : 'Sustained ≥5/10 < 35'}
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeConfig({
                ...config,
                onlyConfirmed: !config.onlyConfirmed,
              })
            }
            className={`px-2.5 py-1 rounded border cursor-pointer ${
              config.onlyConfirmed
                ? 'border-sky-600/70 bg-sky-950/50 text-sky-200 font-medium'
                : 'border-slate-700 bg-[#0B1120] text-slate-300'
            }`}
          >
            Confirmed Only
          </button>

          {onMirrorFromOther && (
            <button
              type="button"
              onClick={onMirrorFromOther}
              title="Copy RVOL, Cash Shares, Delivery % & OI Δ% settings from CE Set"
              className="px-2.5 py-1 rounded border border-slate-700 bg-[#0B1120] text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>Sync RVOL/Shares from CE</span>
            </button>
          )}

          <button
            type="button"
            onClick={onResetConfig}
            className="px-2.5 py-1 rounded border border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset {side}</span>
          </button>
        </div>
      </div>

      {/* Independent Filter Controls for this Side Set */}
      <div className="p-3.5 border-b border-slate-800 space-y-3 text-xs bg-[#0F172A]">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* RVOL & Cash Shares */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2">
            <div className="font-semibold text-slate-200">
              {side} RVOL &amp; Cash Shares
            </div>
            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Min RVOL</span>
                <span className="font-mono-num text-sky-400">{activeViewCfg.minRvol.toFixed(1)}x</span>
              </div>
              <div className="flex items-center gap-2 mt-1">
                <input
                  type="range"
                  min="0"
                  max="10"
                  step="0.1"
                  value={Math.min(10, activeViewCfg.minRvol)}
                  onChange={(e) =>
                    updateConfig({ ...activeViewCfg, minRvol: Number(e.target.value) })
                  }
                  className="flex-1 accent-sky-500"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="50"
                  value={activeViewCfg.minRvol}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...activeViewCfg,
                      minRvol: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-16 h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 text-right"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Min Cash Shares</span>
                <span className="font-mono-num text-slate-200">
                  {activeViewCfg.minCashShares.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-1">
                <input
                  type="range"
                  min="0"
                  max="1000000"
                  step="10000"
                  value={Math.min(1000000, activeViewCfg.minCashShares)}
                  onChange={(e) =>
                    updateConfig({ ...activeViewCfg, minCashShares: Number(e.target.value) })
                  }
                  className="flex-1 accent-sky-500"
                />
                <input
                  type="number"
                  step="5000"
                  min="0"
                  value={activeViewCfg.minCashShares}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...activeViewCfg,
                      minCashShares: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-24 h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 text-right"
                />
              </div>
              <div className="flex gap-1 mt-1.5">
                {[0, 25000, 50000, 100000, 250000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => updateConfig({ ...activeViewCfg, minCashShares: v })}
                    className={`flex-1 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                      activeViewCfg.minCashShares === v
                        ? 'border-sky-600/70 bg-sky-950/50 text-sky-200'
                        : 'border-slate-800 bg-[#0F172A] text-slate-400'
                    }`}
                  >
                    {v === 0 ? '0' : `${v / 1000}k`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 10-Candle RSI Streak (Independent > / < Comparator & TF) */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2">
            <div className="flex items-center justify-between font-semibold text-slate-200">
              <span>{side} 10-Candle RSI Streak</span>
              <span className={`font-mono-num ${isCe ? 'text-emerald-400' : 'text-rose-400'}`}>
                {activeViewCfg.minRsiCandlesGt70}/10 {compSymbol} {activeViewCfg.rsiThreshold}
              </span>
            </div>

            <div className="flex flex-wrap gap-1">
              {STREAK_TF_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    updateConfig({
                      ...activeViewCfg,
                      rsiTimeframeMode: opt.id,
                    })
                  }
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                    activeViewCfg.rsiTimeframeMode === opt.id
                      ? 'border-sky-500 bg-sky-950/50 text-sky-200 font-semibold'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <div>
                <span className="text-[10px] text-slate-400">Rule</span>
                <div className="mt-0.5 inline-flex w-full rounded border border-slate-800 bg-[#0F172A] p-0.5 h-7">
                  {(['GT', 'LT'] as const).map((cmp) => (
                    <button
                      key={cmp}
                      type="button"
                      onClick={() => updateConfig({ ...activeViewCfg, rsiComparator: cmp })}
                      className={`flex-1 rounded text-[11px] font-mono-num cursor-pointer ${
                        activeViewCfg.rsiComparator === cmp
                          ? 'bg-sky-700 text-white font-semibold'
                          : 'text-slate-400'
                      }`}
                    >
                      {cmp === 'GT' ? '>' : '<'}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block">
                <span className="text-[10px] text-slate-400">RSI {compSymbol}</span>
                <input
                  type="number"
                  min="5"
                  max="95"
                  value={activeViewCfg.rsiThreshold}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    updateConfig({
                      ...activeViewCfg,
                      rsiThreshold:
                        e.target.value === '' || Number.isNaN(parsed)
                          ? isCe
                            ? 70
                            : 30
                          : Math.max(5, Math.min(95, parsed)),
                    });
                  }}
                  className="mt-0.5 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>

              <label className="block">
                <span className="text-[10px] text-slate-400">Candles/10</span>
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={activeViewCfg.minRsiCandlesGt70}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...activeViewCfg,
                      minRsiCandlesGt70: Math.max(
                        0,
                        Math.min(10, Number(e.target.value) || 0)
                      ),
                    })
                  }
                  className="mt-0.5 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>

            <input
              type="range"
              min="0"
              max="10"
              value={activeViewCfg.minRsiCandlesGt70}
              onChange={(e) =>
                updateConfig({ ...activeViewCfg, minRsiCandlesGt70: Number(e.target.value) })
              }
              className="w-full accent-sky-500"
            />
          </div>

          {/* Weekly RVOL & Weekly R-Turnover + Delivery % & OI Δ% */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5">
            <div className="flex items-center justify-between font-semibold text-slate-200">
              <span>{side} Weekly RVOL &amp; R-Turn</span>
              <span className="font-mono-num text-[10.5px] text-amber-300">
                {(activeViewCfg.minWeeklyRvol ?? 0).toFixed(1)}x /{' '}
                {(activeViewCfg.minWeeklyRturnover ?? 0).toFixed(1)}x
              </span>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Min Weekly RVOL</span>
                <span className="font-mono-num text-sky-400">
                  {(activeViewCfg.minWeeklyRvol ?? 0).toFixed(1)}x
                </span>
              </div>
              <div className="flex items-center gap-2 mt-1">
                <input
                  type="range"
                  min="0"
                  max="6"
                  step="0.1"
                  value={Math.min(6, activeViewCfg.minWeeklyRvol ?? 0)}
                  onChange={(e) =>
                    updateConfig({ ...activeViewCfg, minWeeklyRvol: Number(e.target.value) })
                  }
                  className="flex-1 accent-sky-500"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="20"
                  value={activeViewCfg.minWeeklyRvol ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...activeViewCfg,
                      minWeeklyRvol: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-14 h-6 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 text-right"
                />
              </div>
              <div className="flex gap-1 mt-1">
                {[0, 1.2, 1.5, 2, 3].map((v) => (
                  <button
                    key={`live-wrv-${v}`}
                    type="button"
                    onClick={() => updateConfig({ ...activeViewCfg, minWeeklyRvol: v })}
                    className={`flex-1 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                      (activeViewCfg.minWeeklyRvol ?? 0) === v
                        ? 'border-sky-600/70 bg-sky-950/50 text-sky-200'
                        : 'border-slate-800 bg-[#0F172A] text-slate-400'
                    }`}
                  >
                    {v === 0 ? 'Off' : `${v}x`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Min Weekly R-Turnover</span>
                <span className="font-mono-num text-amber-300">
                  {(activeViewCfg.minWeeklyRturnover ?? 0).toFixed(1)}x
                </span>
              </div>
              <div className="flex items-center gap-2 mt-1">
                <input
                  type="range"
                  min="0"
                  max="6"
                  step="0.1"
                  value={Math.min(6, activeViewCfg.minWeeklyRturnover ?? 0)}
                  onChange={(e) =>
                    updateConfig({ ...activeViewCfg, minWeeklyRturnover: Number(e.target.value) })
                  }
                  className="flex-1 accent-amber-500"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="20"
                  value={activeViewCfg.minWeeklyRturnover ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...activeViewCfg,
                      minWeeklyRturnover: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-14 h-6 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 text-right"
                />
              </div>
              <div className="flex gap-1 mt-1">
                {[0, 1.2, 1.5, 2, 3].map((v) => (
                  <button
                    key={`live-wrt-${v}`}
                    type="button"
                    onClick={() => updateConfig({ ...activeViewCfg, minWeeklyRturnover: v })}
                    className={`flex-1 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                      (activeViewCfg.minWeeklyRturnover ?? 0) === v
                        ? 'border-amber-600/70 bg-amber-950/40 text-amber-200'
                        : 'border-slate-800 bg-[#0F172A] text-slate-400'
                    }`}
                  >
                    {v === 0 ? 'Off' : `${v}x`}
                  </button>
                ))}
              </div>
            </div>

            {/* Extra Week1 Filter: Current Week vs 1 Immediately Previous Week ONLY */}
            <div className="pt-1.5 border-t border-cyan-900/50 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-cyan-300">
                  Week1 (vs 1 Prev Week Only)
                </span>
                <span className="font-mono-num text-[10.5px] text-cyan-300">
                  {(activeViewCfg.minWeek1Rvol ?? 0).toFixed(1)}x /{' '}
                  {(activeViewCfg.minWeek1Rturnover ?? 0).toFixed(1)}x
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Min Week1 RVOL</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="20"
                    value={activeViewCfg.minWeek1Rvol ?? 0}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) =>
                      updateConfig({
                        ...activeViewCfg,
                        minWeek1Rvol: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="mt-0.5 w-full h-6 px-1.5 bg-[#0F172A] border border-cyan-900/60 rounded font-mono-num text-slate-100 text-right"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Min Week1 R-Turn</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="20"
                    value={activeViewCfg.minWeek1Rturnover ?? 0}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) =>
                      updateConfig({
                        ...activeViewCfg,
                        minWeek1Rturnover: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="mt-0.5 w-full h-6 px-1.5 bg-[#0F172A] border border-cyan-900/60 rounded font-mono-num text-slate-100 text-right"
                  />
                </label>
              </div>
              <div className="flex gap-1">
                {[0, 1.2, 1.5, 2, 3].map((v) => (
                  <button
                    key={`live-w1-${v}`}
                    type="button"
                    onClick={() => updateConfig({ ...activeViewCfg, minWeek1Rvol: v })}
                    className={`flex-1 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                      (activeViewCfg.minWeek1Rvol ?? 0) === v
                        ? 'border-cyan-500/80 bg-cyan-950/50 text-cyan-200 font-semibold'
                        : 'border-slate-800 bg-[#0F172A] text-slate-400'
                    }`}
                  >
                    {v === 0 ? 'Off' : `${v}x`}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/80">
              <label className="block">
                <span className="text-[10.5px] text-slate-400">Min Deliv %</span>
                <input
                  type="number"
                  step="5"
                  min="0"
                  max="100"
                  value={activeViewCfg.minDeliveryPct}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({ ...activeViewCfg, minDeliveryPct: Number(e.target.value) || 0 })
                  }
                  className="mt-0.5 w-full h-7 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[10.5px] text-slate-400">Min 1D OI Δ%</span>
                <input
                  type="number"
                  step="2"
                  min="-100"
                  max="100"
                  value={activeViewCfg.minOiChangePct}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...activeViewCfg,
                      minOiChangePct: e.target.value === '' ? -100 : Number(e.target.value),
                    })
                  }
                  className="mt-0.5 w-full h-7 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>
          </div>

          {/* Breakout Confirmation & Sort Order */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2">
            <div className="font-semibold text-slate-200">Breakout &amp; Sort</div>
            <div>
              <div className="text-[10px] text-slate-400 mb-1">Breakout Horizon</div>
              <div className="grid grid-cols-3 gap-1 text-[10px] font-mono-num">
                {(
                  [
                    ['20D_5D', '20D+5D'],
                    ['20D', '20D'],
                    ['5D', '5D'],
                    ['1D', '1D'],
                    ['ANY_BO', 'Any BO'],
                    ['ALL', 'All'],
                  ] as const
                ).map(([scopeId, lbl]) => {
                  const activeScope: PositionalBreakoutScope =
                    activeViewCfg.breakoutScope ??
                    (activeViewCfg.onlyBreakouts ? 'ANY_BO' : 'ALL');
                  const isActive = activeScope === scopeId;
                  return (
                    <button
                      key={scopeId}
                      type="button"
                      onClick={() =>
                        updateConfig({
                          ...activeViewCfg,
                          breakoutScope: scopeId,
                          onlyBreakouts: scopeId !== 'ALL',
                        })
                      }
                      className={`py-0.5 rounded border cursor-pointer ${
                        isActive
                          ? isCe
                            ? 'border-emerald-500 bg-emerald-950/60 text-emerald-200 font-semibold'
                            : 'border-rose-500 bg-rose-950/60 text-rose-200 font-semibold'
                          : 'border-slate-800 bg-[#0F172A] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-slate-300">Any Breakout Only</span>
              <input
                type="checkbox"
                checked={activeViewCfg.onlyBreakouts}
                onChange={(e) =>
                  updateConfig({
                    ...activeViewCfg,
                    onlyBreakouts: e.target.checked,
                    breakoutScope: e.target.checked
                      ? activeViewCfg.breakoutScope && activeViewCfg.breakoutScope !== 'ALL'
                        ? activeViewCfg.breakoutScope
                        : 'ANY_BO'
                      : 'ALL',
                  })
                }
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-emerald-300 font-medium">Confirmed Setups Only</span>
              <input
                type="checkbox"
                checked={activeViewCfg.onlyConfirmed}
                onChange={(e) =>
                  updateConfig({ ...activeViewCfg, onlyConfirmed: e.target.checked })
                }
                className="accent-emerald-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-amber-300 font-medium">Rising / Late-Surge RVOL ↑</span>
              <input
                type="checkbox"
                checked={Boolean(activeViewCfg.onlyRisingRvol)}
                onChange={(e) =>
                  updateConfig({ ...activeViewCfg, onlyRisingRvol: e.target.checked })
                }
                className="accent-amber-500"
              />
            </label>
            <div className="pt-1">
              <div className="text-[10px] text-slate-400 mb-1">Order By</div>
              <div className="grid grid-cols-4 gap-1 text-[10px] font-mono-num">
                {(
                  [
                    ['CONFIRMED_STREAK', 'Streak'],
                    ['WEEKLY_RVOL', 'W-RVOL'],
                    ['WEEKLY_RTURN', 'W-RTurn'],
                    ['WEEK1_RVOL', 'Week1'],
                    ['RVOL_SURGE', 'RVOL ↑'],
                    ['MOVE_DESC', 'Move %'],
                    ['SCORE_DESC', 'Score'],
                    ['DELIV_DESC', 'Deliv %'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => updateConfig({ ...activeViewCfg, sortBy: k })}
                    className={`py-1 rounded border cursor-pointer ${
                      activeViewCfg.sortBy === k
                        ? k === 'WEEK1_RVOL'
                          ? 'border-cyan-500/80 bg-cyan-950/50 text-cyan-200 font-semibold'
                          : 'border-sky-600/70 bg-sky-950/50 text-sky-200 font-semibold'
                        : 'border-slate-800 bg-[#0F172A] text-slate-400'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Always-Visible Multi-Timeframe RSI Controls for this Side */}
        <RsiMultiTfGrid
          bounds={activeViewCfg.rsiBounds}
          onChange={(next) => updateConfig({ ...activeViewCfg, rsiBounds: next })}
          side={side}
          defaultBounds={createDefaultRsiBounds()}
          title={`${side} Positional RSI Filters (0 → 100 Open · Adjust Any TF)`}
        />

        {/* Adjustable Monthly RSI (2–14 Candles) Filter for this Side */}
        <MonthlyRsiFilterCard
          value={activeViewCfg.monthlyRsi ?? createDefaultMonthlyRsiFilter(side)}
          onChange={(next) => updateConfig({ ...activeViewCfg, monthlyRsi: next })}
          side={side}
          stocks={allSideStocks}
          title={`${side} Positional Monthly RSI Adjustment (2–14 Candles · ${
            isCe ? '50–100 & >70' : '50–0 & <30'
          })`}
        />

        <FilterScanActionBar
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={() => {
            const next = !autoRefresh;
            setAutoRefresh(next);
            if (next) onChangeConfig(draftConfig);
          }}
          hasPendingChanges={hasPendingChanges}
          onSearchNow={handleSearchNow}
          onReset={onResetConfig}
          matchCount={rows.length}
          totalCount={totalSideCount}
          lastScannedIst={lastScannedIst}
          searchLabel={`Search ${side} Set`}
        />

        {/* Live Filter Pipeline Diagnostics (shows exact drop-off per filter + 1-click clear) */}
        <div className="px-2.5 py-1.5 rounded border border-slate-800 bg-[#0B1120] flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono-num">
          <span className="text-slate-500 font-sans font-semibold uppercase text-[10px]">
            {side} Filter Funnel:
          </span>
          <span className="text-slate-300">All {side} ({funnel.total})</span>
          <span className="text-slate-600">→</span>
          <span className={funnel.sharesRvol === 0 && funnel.total > 0 ? 'text-rose-400 font-semibold' : 'text-slate-300'}>
            RVOL/Shares ({funnel.sharesRvol})
            {(config.minRvol > 0 || config.minCashShares > 0) && (
              <button
                type="button"
                onClick={() => updateConfig({ ...activeViewCfg, minRvol: 0, minCashShares: 0 })}
                className="ml-1 text-sky-400 hover:underline cursor-pointer"
              >
                ×
              </button>
            )}
          </span>
          <span className="text-slate-600">→</span>
          <span className={funnel.strictGate === 0 && funnel.sharesRvol > 0 ? 'text-rose-400 font-semibold' : 'text-sky-300'}>
            SMA20/200+ST7,3 ({funnel.strictGate})
            {config.strictConfluenceMode && config.strictConfluenceMode !== 'OFF' && (
              <button
                type="button"
                onClick={() => updateConfig({ ...activeViewCfg, strictConfluenceMode: 'OFF' })}
                className="ml-1 text-sky-400 hover:underline cursor-pointer"
              >
                ×
              </button>
            )}
          </span>
          <span className="text-slate-600">→</span>
          <span className={funnel.weekly === 0 && funnel.strictGate > 0 ? 'text-rose-400 font-semibold' : 'text-slate-300'}>
            Weekly/W1 ({funnel.weekly})
            {((config.minWeeklyRvol ?? 0) > 0 ||
              (config.minWeeklyRturnover ?? 0) > 0 ||
              (config.minWeek1Rvol ?? 0) > 0 ||
              (config.minWeek1Rturnover ?? 0) > 0) && (
              <button
                type="button"
                onClick={() =>
                  updateConfig({
                    ...activeViewCfg,
                    minWeeklyRvol: 0,
                    minWeeklyRturnover: 0,
                    minWeek1Rvol: 0,
                    minWeek1Rturnover: 0,
                  })
                }
                className="ml-1 text-sky-400 hover:underline cursor-pointer"
              >
                ×
              </button>
            )}
          </span>
          <span className="text-slate-600">→</span>
          <span className={funnel.rsi7 === 0 && funnel.weekly > 0 ? 'text-rose-400 font-semibold' : 'text-slate-300'}>
            7-TF RSI ({funnel.rsi7})
            {hasActiveRsiBounds(config.rsiBounds) && (
              <button
                type="button"
                onClick={() => updateConfig({ ...activeViewCfg, rsiBounds: createDefaultRsiBounds() })}
                className="ml-1 text-sky-400 hover:underline cursor-pointer"
              >
                ×
              </button>
            )}
          </span>
          <span className="text-slate-600">→</span>
          <span className={funnel.monthly === 0 && funnel.rsi7 > 0 ? 'text-rose-400 font-semibold' : 'text-slate-300'}>
            Monthly ({funnel.monthly})
            {config.monthlyRsi?.enabled && (
              <button
                type="button"
                onClick={() =>
                  updateConfig({ ...activeViewCfg, monthlyRsi: createDefaultMonthlyRsiFilter(side) })
                }
                className="ml-1 text-sky-400 hover:underline cursor-pointer"
              >
                ×
              </button>
            )}
          </span>
          <span className="text-slate-600">→</span>
          <span className={funnel.streak === 0 && funnel.monthly > 0 ? 'text-rose-400 font-semibold' : 'text-slate-300'}>
            Streak ({funnel.streak})
            {config.minRsiCandlesGt70 > 0 && (
              <button
                type="button"
                onClick={() => updateConfig({ ...activeViewCfg, minRsiCandlesGt70: 0 })}
                className="ml-1 text-sky-400 hover:underline cursor-pointer"
              >
                ×
              </button>
            )}
          </span>
          <span className="text-slate-600">→</span>
          <span className={funnel.finalCount === 0 && funnel.streak > 0 ? 'text-rose-400 font-semibold' : 'text-emerald-300 font-semibold'}>
            Final ({funnel.finalCount})
            {(config.onlyBreakouts ||
              (config.breakoutScope && config.breakoutScope !== 'ALL') ||
              config.onlyConfirmed ||
              config.onlyRisingRvol ||
              config.minDeliveryPct > 0 ||
              config.minOiChangePct > -100) && (
              <button
                type="button"
                onClick={() =>
                  updateConfig({
                    ...activeViewCfg,
                    onlyBreakouts: false,
                    breakoutScope: 'ALL',
                    onlyConfirmed: false,
                    onlyRisingRvol: false,
                    minDeliveryPct: 0,
                    minOiChangePct: -100,
                  })
                }
                className="ml-1 text-sky-400 hover:underline cursor-pointer"
              >
                ×
              </button>
            )}
          </span>
        </div>
      </div>

      {/* Results Table with ATM Strike & Option Price + Expandable 5-Day History */}
      <div
        ref={tableWrapRef}
        className={`overflow-x-auto transition-shadow ${
          scanPulse ? 'ring-1 ring-inset ring-sky-500/70' : ''
        }`}
      >
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
              <th className="py-2.5 px-2.5">Stock · {side}</th>
              <th className="py-2.5 px-2.5 text-right">Cash LTP</th>
              <th className="py-2.5 px-2.5 text-right">ATM Strike · Opt Price &amp; Val</th>
              <th className="py-2.5 px-2.5 text-right">Shares · RVOL</th>
              <th className="py-2.5 px-2.5 text-right">Weekly RVOL · R-Turn · Week1</th>
              <th className="py-2.5 px-2.5 text-right">OI Δ% (1D / 5D)</th>
              <th className="py-2.5 px-2.5 text-right">Deliv % (1D / 5D)</th>
              <th className="py-2.5 px-2.5 text-center">
                Live RSI(14) · Streak {compSymbol}{config.rsiThreshold} (1m–1W)
              </th>
              <th className="py-2.5 px-2.5">Breakout Signal</th>
              <th className="py-2.5 px-2.5 text-right">Confirm</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-8 text-center text-slate-400 space-y-2">
                  <div>
                    No {side} F&amp;O stocks match the active Weekly/Week1 RVOL, Daily RVOL, Cash Shares, and {side} RSI filters.
                  </div>
                  <button
                    type="button"
                    onClick={onResetConfig}
                    className="px-3 py-1 rounded border border-sky-600/60 bg-sky-950/40 text-sky-200 text-xs cursor-pointer"
                  >
                    Clear All {side} Filters &amp; Show All {totalSideCount} {side} Stocks
                  </button>
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const isExpanded = expandedSymbol === `${side}:${r.symbol}`;
                const isManualConfirmed = confirmedSymbols.has(r.symbol);
                const isConfirmed = r.positionalBreakoutConfirmed || isManualConfirmed;

                  const flash = getStockFlashSignal(r);
                  return (
                  <React.Fragment key={`${side}-${r.symbol}`}>
                    <tr
                      {...getHoverProps(r.symbol)}
                      className={`hover:bg-slate-800/40 transition-colors ${flash.rowClass}`}
                    >
                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onToggleExpand(`${side}:${r.symbol}`)}
                            title="Toggle 5-day OI & Delivery % history"
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onTogglePinSymbol(r.symbol)}
                            title={
                              pinnedSymbols.has(r.symbol)
                                ? `Unpin ${r.symbol} from Breakout Watchlist`
                                : `Pin ${r.symbol} to Breakout Watchlist`
                            }
                            className={`p-0.5 rounded transition-colors cursor-pointer ${
                              pinnedSymbols.has(r.symbol)
                                ? 'text-amber-400'
                                : 'text-slate-600 hover:text-amber-300'
                            }`}
                          >
                            <Pin
                              className={`w-3.5 h-3.5 ${
                                pinnedSymbols.has(r.symbol) ? 'fill-amber-400/25' : ''
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              dismissHover();
                              onSelectStock(r.symbol);
                            }}
                            className={`font-semibold hover:text-sky-300 cursor-pointer ${flash.symbolClass}`}
                          >
                            {r.symbol}
                          </button>
                          <span
                            className={`text-[10px] font-mono-num font-semibold ${
                              r.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {r.side}
                          </span>
                          {flash.tier !== 'NONE' && (
                            <span
                              title={flash.tooltip}
                              className={`inline-flex items-center gap-1 text-[10px] font-mono-num font-semibold whitespace-nowrap ${flash.tagClass}`}
                            >
                              <span className="relative flex h-2 w-2 shrink-0">
                                <span
                                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-85 ${flash.pingClass}`}
                                />
                                <span
                                  className={`relative inline-flex rounded-full h-2 w-2 ${flash.dotClass}`}
                                />
                              </span>
                              <span>{flash.shortLabel}</span>
                              {flash.secondaryRsiLabel && (
                                <span className="text-amber-300">· {flash.secondaryRsiLabel}</span>
                              )}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 pl-9">
                          {r.tier} · {r.sector} · Lot {r.lotSize}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100">₹{r.ltp.toFixed(2)}</div>
                        <div
                          className={
                            r.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {r.liveChangePct >= 0 ? '+' : ''}
                          {r.liveChangePct.toFixed(2)}%
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="flex items-center justify-end gap-1.5">
                          <span className="font-semibold text-sky-300">
                            ₹{r.option.strike.toLocaleString('en-IN')} {r.option.side}
                          </span>
                          <span className="font-semibold text-amber-300">
                            @ ₹{r.option.ltp.toFixed(2)}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-300">
                          1-Lot ₹
                          {(
                            r.option.lotValue ?? Math.round(r.option.ltp * r.lotSize)
                          ).toLocaleString('en-IN')}{' '}
                          <span className="text-slate-500">
                            ({r.lotSize} qty · BS Est · IV {r.option.ivPct.toFixed(0)}%)
                          </span>
                        </div>
                      </td>

                      <td
                        className="py-2 px-2.5 text-right font-mono-num"
                        title={r.rvolSurgeNote}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          {r.lateStartSurge && (
                            <span className="text-[9.5px] font-semibold text-amber-300">LATE</span>
                          )}
                          <span className="text-slate-200">
                            {r.cashShares.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="text-[11px] text-sky-400">
                          {r.rvolTm20 !== null
                            ? `${r.rvolTm20.toFixed(1)}x`
                            : `60s ${r.vol60Burst.toFixed(1)}x`}{' '}
                          <span
                            className={
                              r.rvolTrend === 'SURGING'
                                ? 'text-emerald-400 font-semibold'
                                : r.rvolTrend === 'RISING'
                                ? 'text-amber-300'
                                : 'text-slate-500'
                            }
                          >
                            · {r.rvolTrend === 'SURGING' || r.rvolTrend === 'RISING' ? '↑' : ''}
                            {r.rvolAcceleration.toFixed(1)}x
                          </span>
                        </div>
                      </td>

                      <td
                        className="py-2 px-2.5 text-right font-mono-num"
                        title={`Weekly (vs 4W avg): W-RV ${(r.weeklyRvol ?? 1).toFixed(2)}x · W-RT ${(r.weeklyRturnover ?? 1).toFixed(2)}x | Week1 (vs 1 Prev Week Only): ${(r.week1Rvol ?? 1).toFixed(2)}x / ${(r.week1Rturnover ?? 1).toFixed(2)}x`}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          <span
                            className={
                              (r.weeklyRvol ?? 0) >= 2
                                ? 'text-emerald-300 font-semibold'
                                : (r.weeklyRvol ?? 0) >= 1.5
                                ? 'text-sky-300 font-medium'
                                : 'text-slate-200'
                            }
                          >
                            W-RV {(r.weeklyRvol ?? 1).toFixed(2)}x
                          </span>
                          <span className="text-slate-600">·</span>
                          <span
                            className={
                              (r.weeklyRturnover ?? 0) >= 2
                                ? 'text-amber-300 font-semibold'
                                : (r.weeklyRturnover ?? 0) >= 1.5
                                ? 'text-amber-200 font-medium'
                                : 'text-slate-300'
                            }
                          >
                            W-RT {(r.weeklyRturnover ?? 1).toFixed(2)}x
                          </span>
                        </div>
                        <div className="text-[10.5px] flex items-center justify-end gap-1.5">
                          <span
                            className={
                              (r.week1Rvol ?? 0) >= 1.5
                                ? 'text-cyan-300 font-semibold'
                                : 'text-cyan-400/80'
                            }
                          >
                            W1 {(r.week1Rvol ?? 1).toFixed(2)}x/{(r.week1Rturnover ?? 1).toFixed(2)}x
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-400">
                            5D ₹{(r.weeklyTurnoverCr ?? 0).toLocaleString('en-IN')}Cr
                          </span>
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div
                          className={
                            (r.oiChange1dPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {r.oiChange1dPct !== null
                            ? `${r.oiChange1dPct >= 0 ? '+' : ''}${r.oiChange1dPct.toFixed(1)}%`
                            : '—'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          5D:{' '}
                          {r.oiChange5dPct !== null
                            ? `${r.oiChange5dPct >= 0 ? '+' : ''}${r.oiChange5dPct.toFixed(1)}%`
                            : '—'}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div
                          className={`font-medium ${
                            (r.deliveryPct ?? 0) >= 50 ? 'text-amber-300' : 'text-slate-200'
                          }`}
                        >
                          {r.deliveryPct !== null ? `${r.deliveryPct.toFixed(1)}%` : '—'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          5D Avg:{' '}
                          {r.delivery5dAvgPct !== null
                            ? `${r.delivery5dAvgPct.toFixed(1)}%`
                            : '—'}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-center font-mono-num">
                        <div className="inline-flex flex-wrap items-center justify-center gap-1 text-[10px]">
                          {RSI_TFS.map((tf) => {
                            const rsiVal = r.mtfRsi[tf]?.rsi14 ?? 50;
                            const cnt = countLast10Match(
                              r,
                              tf,
                              config.rsiThreshold,
                              config.rsiComparator
                            );
                            const isSelectedTf = config.rsiTimeframeMode === tf;
                            return (
                              <span
                                key={tf}
                                title={`${tf} Live RSI(14): ${rsiVal.toFixed(1)} · Streak: ${cnt}/10 candles ${compSymbol} ${config.rsiThreshold}`}
                                className={`px-1.5 py-0.5 rounded border ${
                                  isSelectedTf ? 'border-sky-400' : 'border-slate-800/80'
                                } ${
                                  cnt === 10
                                    ? isCe
                                      ? 'bg-emerald-950/60 text-emerald-300 font-semibold'
                                      : 'bg-rose-950/60 text-rose-300 font-semibold'
                                    : cnt >= 5
                                    ? 'bg-sky-950/50 text-sky-300'
                                    : isCe
                                    ? rsiVal >= 60
                                      ? 'bg-emerald-950/25 text-emerald-200'
                                      : 'bg-slate-900 text-slate-300'
                                    : rsiVal <= 40
                                    ? 'bg-rose-950/25 text-rose-200'
                                    : 'bg-slate-900 text-slate-300'
                                }`}
                              >
                                <span className="text-slate-400">{tf}</span>{' '}
                                <span>{rsiVal.toFixed(0)}</span>
                                {cnt > 0 && (
                                  <span className="text-[9px] opacity-80 ml-0.5">({cnt}c)</span>
                                )}
                              </span>
                            );
                          })}
                          {(() => {
                            const mp = config.monthlyRsi?.period ?? 2;
                            const pt = getMonthlyRsiPoint(r, mp);
                            const cross = formatMonthlyRsiCrossBadge(r, mp);
                            if (!pt) return null;
                            return (
                              <span
                                title={`Monthly RSI(${mp}): Prev ${pt.prev.toFixed(1)} → Live ${pt.current.toFixed(1)}${
                                  cross ? ` · ${cross.label}` : ''
                                }`}
                                className={`px-1.5 py-0.5 rounded border ${
                                  cross
                                    ? 'border-purple-500/80 bg-purple-950/60 text-purple-200 font-semibold'
                                    : 'border-purple-900/60 bg-[#0F172A] text-purple-300'
                                }`}
                              >
                                <span className="text-purple-400">1M({mp})</span>{' '}
                                <span>{pt.current.toFixed(0)}</span>
                                {pt.crossedAbove70
                                  ? '↑70'
                                  : pt.crossedBelow30
                                  ? '↓30'
                                  : pt.crossedAbove50
                                  ? '↑50'
                                  : pt.crossedBelow50
                                  ? '↓50'
                                  : ''}
                              </span>
                            );
                          })()}
                        </div>
                      </td>

                      <td className="py-2 px-2.5">
                        <div
                          className={`font-medium ${
                            r.positionalBreakoutType !== 'NONE'
                              ? 'text-sky-300'
                              : 'text-slate-400'
                          }`}
                        >
                          {r.positionalBreakoutLabel}
                        </div>
                        <div className="text-[10px] font-mono-num text-slate-500">
                          20D: ₹{r.low20d.toFixed(0)}–₹{r.high20d.toFixed(0)} · Score {r.breakoutScore}
                        </div>
                        {r.strictConfluence && (() => {
                          const sc = r.strictConfluence;
                          const coreScore = isCe ? sc.ceCoreScore : sc.peCoreScore;
                          const held = isCe ? sc.ceHeldInBackground : sc.peHeldInBackground;
                          const fullHit = isCe ? sc.ceFullAligned : sc.peFullAligned;
                          const optRsi = isCe ? sc.rsi10_1hOptCe : sc.rsi10_1hOptPe;
                          const m5c = isCe ? sc.m5CandlesGt70Of8 : sc.m5CandlesLt30Of8;
                          const m1c = isCe ? sc.m1CandlesGt70Of10 : sc.m1CandlesLt30Of10;
                          const trig = isCe ? sc.ceTriggerState : sc.peTriggerState;
                          return (
                            <div
                              className={`text-[10px] font-mono-num mt-0.5 ${
                                fullHit
                                  ? isCe
                                    ? 'text-emerald-300 font-semibold'
                                    : 'text-rose-300 font-semibold'
                                  : held
                                  ? 'text-cyan-300 font-medium'
                                  : 'text-slate-400'
                              }`}
                              title={`SMA20 ₹${sc.sma20Daily} · SMA200 ₹${sc.sma200Daily} · ST(7,3) ₹${sc.supertrend73} (${sc.supertrendDir}) · 1D RSI(6) ${sc.rsi6Daily} · 1H RSI(5) ${sc.rsi5_1h} · 1H ${side} Opt RSI(10) ${optRsi} · 5m ${m5c}/8c · 1m ${m1c}/10c`}
                            >
                              {fullHit
                                ? trig === 'BOTH_5M_1M'
                                  ? '5m+1m ALERT'
                                  : trig === 'M5_8C'
                                  ? '5m 8/8c ALERT'
                                  : '1m 10/10c ALERT'
                                : held
                                ? '6/6 HELD'
                                : `${coreScore}/6 Core`}{' '}
                              · 1D R6:{sc.rsi6Daily} · 1H R5:{sc.rsi5_1h} · Opt R10:{optRsi} · 5m:{m5c}/8c · 1m:{m1c}/10c
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-2 px-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {(() => {
                            const orderKey = `${r.symbol}:${r.option.side}:BUY`;
                            const isPlacing = angelPlacingKey === orderKey;
                            return (
                              <button
                                type="button"
                                disabled={isPlacing}
                                onClick={() =>
                                  void triggerOneClickAtmOrder(r, {
                                    side: r.option.side,
                                    transactionType: 'BUY',
                                    productType: 'CARRYFORWARD',
                                  })
                                }
                                title={`Angel One 1-Click Positional BUY ATM ₹${r.option.strike} ${r.option.side} · ${angelSettings.lots}L NRML ${angelSettings.orderType}${
                                  angelSettings.dryRun ? ' (Dry-Run)' : ''
                                }`}
                                className={`px-2 py-1 rounded border text-[10.5px] font-mono-num font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 ${
                                  isCe
                                    ? 'border-[#26a69a]/80 bg-[#26a69a]/15 text-[#26a69a] hover:bg-[#26a69a] hover:text-white'
                                    : 'border-[#ef5350]/80 bg-[#ef5350]/15 text-[#ef5350] hover:bg-[#ef5350] hover:text-white'
                                }`}
                              >
                                {isPlacing ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Zap className="w-3 h-3" />
                                )}
                                <span>BUY {r.option.side}</span>
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => onToggleConfirmSymbol(r.symbol)}
                            className={`px-2 py-1 rounded border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                              isConfirmed
                                ? 'border-emerald-700/70 bg-emerald-950/50 text-emerald-300'
                                : 'border-slate-700 bg-[#0B1120] text-slate-300 hover:border-sky-500'
                            }`}
                          >
                            {isConfirmed ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" />
                                <span>
                                  {r.positionalBreakoutConfirmed ? 'Auto' : 'Confirmed'}
                                </span>
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="w-3 h-3" />
                                <span>Confirm</span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-[#0B1120]/90">
                        <td colSpan={10} className="p-3">
                          <div className="text-[11px] font-semibold text-slate-300 mb-2">
                            Last {r.fiveDayHistory.length} NSE Trading Days — Price, Volume, Official OI Δ% &amp; Delivery % · ATM {r.option.optionSymbol} @ ₹{r.option.ltp.toFixed(2)} (1-Lot ₹{(r.option.lotValue ?? Math.round(r.option.ltp * r.lotSize)).toLocaleString('en-IN')})
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 font-mono-num text-[11px]">
                            {r.fiveDayHistory.map((day) => (
                              <div
                                key={day.date}
                                className="p-2 rounded border border-slate-800 bg-[#0F172A] space-y-1"
                              >
                                <div className="flex justify-between text-slate-400">
                                  <span className="font-semibold text-slate-200">{day.date}</span>
                                  <span
                                    className={
                                      day.changePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                    }
                                  >
                                    {day.changePct >= 0 ? '+' : ''}
                                    {day.changePct.toFixed(2)}%
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-500">Close</span>
                                  <span className="text-slate-200">₹{day.close.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-500">OI Δ%</span>
                                  <span
                                    className={
                                      (day.oiChangePct ?? 0) >= 0
                                        ? 'text-emerald-400'
                                        : 'text-rose-400'
                                    }
                                  >
                                    {day.oiChangePct !== null
                                      ? `${day.oiChangePct >= 0 ? '+' : ''}${day.oiChangePct.toFixed(2)}%`
                                      : '—'}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-500">Deliv %</span>
                                  <span className="text-amber-300">
                                    {day.deliveryPct !== null
                                      ? `${day.deliveryPct.toFixed(1)}%`
                                      : '—'}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-500">RVOL</span>
                                  <span className="text-slate-300">{day.rvol.toFixed(2)}x</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const PositionalView: React.FC<PositionalViewProps> = ({
  stocks,
  ceConfig,
  peConfig,
  specialSessionNaRvol,
  oiDaysLoaded,
  deliveryDaysLoaded,
  lastFullRefreshIst,
  isSyncingNse,
  confirmedSymbols,
  pinnedSymbols,
  onToggleConfirmSymbol,
  onTogglePinSymbol,
  onChangeCeConfig,
  onChangePeConfig,
  onResetCeConfig,
  onResetPeConfig,
  onRefreshEverything,
  onSelectStock,
}) => {
  const [viewMode, setViewMode] = useState<'BOTH' | Side | 'BACKTEST'>('BOTH');
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);

  const ceRows = useMemo(
    () =>
      filterAndSortPositionalSide(
        stocks,
        'CE',
        ceConfig,
        specialSessionNaRvol,
        confirmedSymbols
      ),
    [stocks, ceConfig, specialSessionNaRvol, confirmedSymbols]
  );

  const peRows = useMemo(
    () =>
      filterAndSortPositionalSide(
        stocks,
        'PE',
        peConfig,
        specialSessionNaRvol,
        confirmedSymbols
      ),
    [stocks, peConfig, specialSessionNaRvol, confirmedSymbols]
  );

  const stats = useMemo(() => {
    const combined = [...ceRows, ...peRows];
    const confirmed = combined.filter(
      (s) => s.positionalBreakoutConfirmed || confirmedSymbols.has(s.symbol)
    ).length;
    const delivArr = combined
      .map((s) => s.deliveryPct)
      .filter((v): v is number => v !== null);
    const avgDeliv =
      delivArr.length > 0
        ? (delivArr.reduce((a, b) => a + b, 0) / delivArr.length).toFixed(1)
        : '—';
    const highWeeklyCount = stocks.filter(
      (s) => (s.weeklyRvol ?? 0) >= 1.5 && (s.weeklyRturnover ?? 0) >= 1.5
    ).length;
    return {
      ceCount: ceRows.length,
      peCount: peRows.length,
      confirmed,
      avgDeliv,
      highWeeklyCount,
    };
  }, [ceRows, peRows, confirmedSymbols, stocks]);

  return (
    <div className="p-4 space-y-4">
      {/* Top Positional Header, View Mode Switcher & Refresh Everything */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <div>
            <div className="text-[11px] text-slate-400">CE Positional Set</div>
            <div className="font-mono-num text-base font-semibold text-emerald-400">
              {stats.ceCount}
            </div>
          </div>
          <div className="border-l border-slate-800 pl-5">
            <div className="text-[11px] text-slate-400">PE Positional Set</div>
            <div className="font-mono-num text-base font-semibold text-rose-400">
              {stats.peCount}
            </div>
          </div>
          <div className="border-l border-slate-800 pl-5">
            <div className="text-[11px] text-slate-400">W-RVOL &amp; W-RTurn &ge;1.5x</div>
            <div className="font-mono-num text-base font-semibold text-amber-300">
              {stats.highWeeklyCount}
            </div>
          </div>
          <div className="border-l border-slate-800 pl-5">
            <div className="text-[11px] text-slate-400">Confirmed Breakouts</div>
            <div className="font-mono-num text-base font-semibold text-sky-400">
              {stats.confirmed}
            </div>
          </div>
          <div className="border-l border-slate-800 pl-5 hidden md:block">
            <div className="text-[11px] text-slate-400">Avg Delivery %</div>
            <div className="font-mono-num text-base font-semibold text-slate-200">
              {stats.avgDeliv}%
            </div>
          </div>
          <div className="border-l border-slate-800 pl-5 hidden xl:block">
            <div className="text-[11px] text-slate-400">NSE 5D Archives</div>
            <div className="font-mono-num text-xs text-slate-300 mt-0.5">
              {oiDaysLoaded}d OI · {deliveryDaysLoaded}d Deliv · {lastFullRefreshIst} IST
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            {(
              [
                ['BOTH', 'CE & PE Sets'],
                ['CE', 'CE Set Only'],
                ['PE', 'PE Set Only'],
                ['BACKTEST', '1M Backtest & Cross-Verify'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  viewMode === m
                    ? m === 'BACKTEST'
                      ? 'bg-sky-900/70 text-sky-100 font-semibold'
                      : 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m === 'BACKTEST' && <History className="w-3.5 h-3.5 text-sky-400" />}
                <span>{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRefreshEverything}
            disabled={isSyncingNse}
            className="h-8 px-3 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingNse ? 'animate-spin' : ''}`} />
            <span>{isSyncingNse ? 'Refreshing All...' : 'Refresh Everything'}</span>
          </button>
        </div>
      </div>

      {/* 1-Month Backtest & Cross-Verification Mode */}
      {viewMode === 'BACKTEST' && (
        <PositionalBacktestPanel
          initialMinWeeklyRvol={ceConfig.minWeeklyRvol ?? 0}
          initialMinWeeklyRturnover={ceConfig.minWeeklyRturnover ?? 0}
          initialMinWeek1Rvol={ceConfig.minWeek1Rvol ?? 0}
          initialMinWeek1Rturnover={ceConfig.minWeek1Rturnover ?? 0}
          onSelectStock={onSelectStock}
          onApplyWeeklyFiltersToLive={(
            minWeeklyRvol,
            minWeeklyRturnover,
            minWeek1Rvol,
            minWeek1Rturnover
          ) => {
            onChangeCeConfig({
              ...ceConfig,
              minWeeklyRvol,
              minWeeklyRturnover,
              minWeek1Rvol,
              minWeek1Rturnover,
            });
            onChangePeConfig({
              ...peConfig,
              minWeeklyRvol,
              minWeeklyRturnover,
              minWeek1Rvol,
              minWeek1Rturnover,
            });
          }}
        />
      )}

      {/* Independent CE Positional Set */}
      {(viewMode === 'BOTH' || viewMode === 'CE') && (
        <PositionalSidePanel
          side="CE"
          totalSideCount={stocks.filter((s) => s.side === 'CE').length}
          allSideStocks={stocks.filter((s) => s.side === 'CE')}
          rows={ceRows}
          config={ceConfig}
          specialSessionNaRvol={specialSessionNaRvol}
          confirmedSymbols={confirmedSymbols}
          pinnedSymbols={pinnedSymbols}
          expandedSymbol={expandedSymbol}
          onToggleExpand={(k) => setExpandedSymbol((cur) => (cur === k ? null : k))}
          onToggleConfirmSymbol={onToggleConfirmSymbol}
          onTogglePinSymbol={onTogglePinSymbol}
          onChangeConfig={onChangeCeConfig}
          onResetConfig={onResetCeConfig}
          onSelectStock={onSelectStock}
        />
      )}

      {/* Independent PE Positional Set */}
      {(viewMode === 'BOTH' || viewMode === 'PE') && (
        <PositionalSidePanel
          side="PE"
          totalSideCount={stocks.filter((s) => s.side === 'PE').length}
          allSideStocks={stocks.filter((s) => s.side === 'PE')}
          rows={peRows}
          config={peConfig}
          specialSessionNaRvol={specialSessionNaRvol}
          confirmedSymbols={confirmedSymbols}
          pinnedSymbols={pinnedSymbols}
          expandedSymbol={expandedSymbol}
          onToggleExpand={(k) => setExpandedSymbol((cur) => (cur === k ? null : k))}
          onToggleConfirmSymbol={onToggleConfirmSymbol}
          onTogglePinSymbol={onTogglePinSymbol}
          onChangeConfig={onChangePeConfig}
          onResetConfig={onResetPeConfig}
          onSelectStock={onSelectStock}
          onMirrorFromOther={() => {
            const ceMonthly = ceConfig.monthlyRsi ?? createDefaultMonthlyRsiFilter('CE');
            onChangePeConfig({
              ...peConfig,
              minRvol: ceConfig.minRvol,
              minWeeklyRvol: ceConfig.minWeeklyRvol ?? 0,
              minWeeklyRturnover: ceConfig.minWeeklyRturnover ?? 0,
              minWeek1Rvol: ceConfig.minWeek1Rvol ?? 0,
              minWeek1Rturnover: ceConfig.minWeek1Rturnover ?? 0,
              monthlyRsi: {
                enabled: ceMonthly.enabled,
                period: ceMonthly.period,
                min: 0,
                max: ceMonthly.crossRule === 'CROSS_70_30' || ceMonthly.min >= 70 ? 30 : 50,
                crossRule: ceMonthly.crossRule,
              },
              minCashShares: ceConfig.minCashShares,
              minDeliveryPct: ceConfig.minDeliveryPct,
              minOiChangePct: ceConfig.minOiChangePct,
              onlyBreakouts: ceConfig.onlyBreakouts,
              strictConfluenceMode: ceConfig.strictConfluenceMode,
              onlyConfirmed: ceConfig.onlyConfirmed,
            });
          }}
        />
      )}
    </div>
  );
};
