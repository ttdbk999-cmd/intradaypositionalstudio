import {
  BellOff,
  BellRing,
  Clock,
  Flame,
  History,
  Maximize2,
  Pin,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type {
  OptionMiniChartItem,
  OptionMiniChartsResponse,
  Side,
  StockAnalyticsRow,
} from '../types/market.js';
import { useStockHover } from './StockHoverChart.js';
import { TradingViewOptionChart } from './TradingViewOptionChart.js';
import { SkeletonBar } from './ViewSkeletonLoaders.js';

export type CandleNotifyMin = 6 | 7 | 8;

export interface CandleAlertEvent {
  id: string;
  symbol: string;
  side: Side;
  countOf8: 6 | 7 | 8;
  timeIst: string;
  rsi9_5m: number;
  optionSymbol: string;
  optionLtp: number;
  optZoneLabel: string;
  isUpgrade: boolean;
}

interface CandlesMomentumViewProps {
  stocks: StockAnalyticsRow[];
  timestampIst: string;
  isRefreshing?: boolean;
  candleAlertsEnabled: boolean;
  candleNotifyMin: CandleNotifyMin;
  recentCandleAlerts: CandleAlertEvent[];
  pinnedSymbols: Set<string>;
  onToggleCandleAlerts: () => void;
  onChangeCandleNotifyMin: (min: CandleNotifyMin) => void;
  onTestCandleAlert: () => void;
  onTogglePinSymbol: (symbol: string) => void;
  onSelectStock: (symbol: string) => void;
  onRefreshEverything: () => void;
}

type CandleBucket = 'ALL' | 8 | 7 | 6;
type ChartTf = '5m' | '15m' | '1h' | '1D';
type DisplayMode = 'BOTH' | 'CHARTS' | 'TABLE';
type SortMode = 'STREAK' | 'LATEST';
type SessionScope = 'LIVE' | 'TODAY';

interface CandleRow {
  stock: StockAnalyticsRow;
  streakSide: Side; // 'CE' (>70) or 'PE' (<30)
  isReversalVsGap: boolean; // True when 5m streak is opposite to morning gap vs prevClose
  isLiveNow: boolean; // Currently holding >= 6/8 right now
  liveCountOf8: number; // Current live count 0..8 on streakSide
  bucketOf8: 6 | 7 | 8; // Live count if LIVE, else today's peak (6, 7, or 8)
  peakCountOf8: number; // Highest streak reached today (6, 7, or 8)
  m1CountOf10: number;
  rsi9_5m: number;
  rsi14_1m: number;
  heldAligned: boolean;
  isSevenOfSeven: boolean;
  optAboveR1: boolean;
  optZoneLabel: string;
  cashZoneLabel: string;
  posScore: number;
  firstAppearedIst: string | null;
  firstAppearedMs: number;
  alignedAtIst: string | null;
  alignedAtMs: number;
  peakAtIst: string | null;
  minutesAgo: number | null;
  streak6AtIst: string | null;
  streak7AtIst: string | null;
  streak8AtIst: string | null;
  spotAtAppear: number | null;
  optLtpAtAlign: number | null;
  optMoveSinceAlignPct: number | null;
}

function formatOptZone(zone?: string): string {
  switch (zone) {
    case 'OPT_ABOVE_R3':
      return 'Opt > R3';
    case 'OPT_ABOVE_R2':
      return 'Opt > R2';
    case 'OPT_ABOVE_R1':
      return 'Opt > R1';
    case 'OPT_ABOVE_P':
      return 'Opt > P';
    default:
      return 'Opt ≤ P';
  }
}

function formatCashZone(side: Side, zone?: string): string {
  if (side === 'CE') {
    if (zone === 'ABOVE_R3') return 'CE > R3';
    if (zone === 'ABOVE_R2') return 'CE > R2';
    if (zone === 'ABOVE_R1') return 'CE > R1';
    return 'Inside';
  }
  if (zone === 'BELOW_S3') return 'PE < S3';
  if (zone === 'BELOW_S2') return 'PE < S2';
  if (zone === 'BELOW_S1') return 'PE < S1';
  return 'Inside';
}

function shortHm(ist: string | null): string | null {
  if (!ist) return null;
  return ist.slice(0, 5);
}

function formatElapsedLabel(mins: number | null): string {
  if (mins === null) return '';
  if (mins <= 0) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m ago` : `${h}h ago`;
}

export const CandlesMomentumView: React.FC<CandlesMomentumViewProps> = ({
  stocks,
  timestampIst,
  isRefreshing = false,
  candleAlertsEnabled,
  candleNotifyMin,
  recentCandleAlerts,
  pinnedSymbols,
  onToggleCandleAlerts,
  onChangeCandleNotifyMin,
  onTestCandleAlert,
  onTogglePinSymbol,
  onSelectStock,
  onRefreshEverything,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [sessionScope, setSessionScope] = useState<SessionScope>('LIVE');
  const [bucketFilter, setBucketFilter] = useState<CandleBucket>('ALL');
  const [sideFilter, setSideFilter] = useState<'ALL' | Side>('ALL');
  const [onlyOptAboveR1, setOnlyOptAboveR1] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortMode, setSortMode] = useState<SortMode>('STREAK');
  const [chartTf, setChartTf] = useState<ChartTf>('5m');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('BOTH');
  const [miniCharts, setMiniCharts] = useState<Record<string, OptionMiniChartItem>>({});

  // Build full Today's Session universe (every stock that hit 6/8, 7/8, or 8/8 on EITHER CE >70 or PE <30 today)
  const allTodayRows = useMemo<CandleRow[]>(() => {
    const out: CandleRow[] = [];
    for (const s of stocks) {
      const sc = s.strictConfluence;
      if (!sc) continue;
      const isLiveNow = Boolean(sc.m5StreakIsLiveNow);
      const peak = sc.m5StreakPeakCount ?? 0;
      const liveCnt = sc.m5StreakActiveCount ?? 0;
      if (!isLiveNow && peak < 6) continue;

      const streakSide: Side =
        sc.m5StreakSide ?? (sc.m5CandlesLt30Of8 > sc.m5CandlesGt70Of8 ? 'PE' : 'CE');
      const rawBucket = isLiveNow ? liveCnt : peak;
      const bucketOf8: 6 | 7 | 8 = rawBucket >= 8 ? 8 : rawBucket === 7 ? 7 : 6;
      const pp = s.positionalPriority;
      const m1Cnt = streakSide === 'CE' ? sc.m1CandlesGt70Of10 : sc.m1CandlesLt30Of10;
      const optAtAlign = sc.m5StreakOptionLtpAtAlign ?? null;
      const sameOptionSide = streakSide === s.side;
      const optMovePct =
        sameOptionSide && optAtAlign && optAtAlign > 0
          ? Number((((s.option.ltp - optAtAlign) / optAtAlign) * 100).toFixed(1))
          : null;

      out.push({
        stock: s,
        streakSide,
        isReversalVsGap: streakSide !== s.side,
        isLiveNow,
        liveCountOf8: liveCnt,
        bucketOf8,
        peakCountOf8: Math.min(8, Math.max(6, peak)),
        m1CountOf10: m1Cnt,
        rsi9_5m: sc.rsi9_5m,
        rsi14_1m: sc.rsi14_1m,
        heldAligned: sc.heldSide === streakSide,
        isSevenOfSeven: (pp?.sevenConditionScore ?? 0) === 7,
        optAboveR1: sameOptionSide && Boolean(pp?.optionAbovePivotR1),
        optZoneLabel: sameOptionSide
          ? formatOptZone(pp?.optionPivotZone)
          : `Intraday Rev ${streakSide}`,
        cashZoneLabel: formatCashZone(streakSide, pp?.pivotBreakoutZone),
        posScore: pp?.totalScore ?? 0,
        firstAppearedIst:
          s.firstDetectedAtIst ??
          sc.m5StreakFirstAppearedIst ??
          sc.m5Streak6AtIst ??
          sc.m5StreakLatestAtIst ??
          null,
        firstAppearedMs: sc.m5StreakFirstAppearedMs ?? sc.m5StreakLatestAtMs ?? 0,
        alignedAtIst: sc.m5StreakLatestAtIst ?? sc.m5StreakPeakAtIst ?? null,
        alignedAtMs: sc.m5StreakLatestAtMs ?? sc.m5StreakPeakAtMs ?? 0,
        peakAtIst: sc.m5StreakPeakAtIst ?? sc.m5StreakLatestAtIst ?? null,
        minutesAgo: sc.m5StreakMinutesAgo ?? null,
        streak6AtIst: sc.m5Streak6AtIst ?? null,
        streak7AtIst: sc.m5Streak7AtIst ?? null,
        streak8AtIst: sc.m5Streak8AtIst ?? null,
        spotAtAppear: sc.m5StreakSpotAtAppear ?? null,
        optLtpAtAlign: optAtAlign,
        optMoveSinceAlignPct: optMovePct,
      });
    }

    return out.sort((a, b) => {
      // If searching or viewing TODAY, put LIVE first when sorting by STREAK, or strictly chronological when sorting by LATEST
      if (sortMode === 'LATEST') {
        if (b.alignedAtMs !== a.alignedAtMs) return b.alignedAtMs - a.alignedAtMs;
        if (b.bucketOf8 !== a.bucketOf8) return b.bucketOf8 - a.bucketOf8;
      } else {
        if (Number(b.isLiveNow) !== Number(a.isLiveNow)) {
          return Number(b.isLiveNow) - Number(a.isLiveNow);
        }
        if (b.bucketOf8 !== a.bucketOf8) return b.bucketOf8 - a.bucketOf8;
        if (b.alignedAtMs !== a.alignedAtMs) return b.alignedAtMs - a.alignedAtMs;
      }
      if (Number(b.isSevenOfSeven) !== Number(a.isSevenOfSeven)) {
        return Number(b.isSevenOfSeven) - Number(a.isSevenOfSeven);
      }
      if (Number(b.optAboveR1) !== Number(a.optAboveR1)) {
        return Number(b.optAboveR1) - Number(a.optAboveR1);
      }
      return b.stock.activityScore - a.stock.activityScore;
    });
  }, [stocks, sortMode]);

  const liveNowTotal = useMemo(
    () => allTodayRows.filter((r) => r.isLiveNow).length,
    [allTodayRows]
  );

  // When user types a search query (e.g. "BRITANNIA"), automatically search across ALL Today's Appearances!
  const trimmedSearch = searchQuery.trim().toUpperCase();
  const scopedRows = useMemo(() => {
    if (trimmedSearch.length > 0) {
      return allTodayRows.filter(
        (r) =>
          r.stock.symbol.toUpperCase().includes(trimmedSearch) ||
          r.stock.sector.toUpperCase().includes(trimmedSearch)
      );
    }
    return sessionScope === 'LIVE'
      ? allTodayRows.filter((r) => r.isLiveNow)
      : allTodayRows;
  }, [allTodayRows, sessionScope, trimmedSearch]);

  const filteredRows = useMemo(() => {
    return scopedRows.filter((r) => {
      if (bucketFilter !== 'ALL' && r.bucketOf8 !== bucketFilter) return false;
      if (sideFilter !== 'ALL' && r.streakSide !== sideFilter) return false;
      if (onlyOptAboveR1 && !r.optAboveR1) return false;
      return true;
    });
  }, [scopedRows, bucketFilter, sideFilter, onlyOptAboveR1]);

  const counts = useMemo(() => {
    let c8 = 0;
    let c7 = 0;
    let c6 = 0;
    for (const r of scopedRows) {
      if (sideFilter !== 'ALL' && r.streakSide !== sideFilter) continue;
      if (onlyOptAboveR1 && !r.optAboveR1) continue;
      if (r.bucketOf8 === 8) c8++;
      else if (r.bucketOf8 === 7) c7++;
      else if (r.bucketOf8 === 6) c6++;
    }
    return { all: c8 + c7 + c6, c8, c7, c6 };
  }, [scopedRows, sideFilter, onlyOptAboveR1]);

  const groups = useMemo(() => {
    if (sortMode === 'LATEST' && bucketFilter === 'ALL') {
      return [
        {
          bucket: 'LATEST' as const,
          title:
            sessionScope === 'TODAY' || trimmedSearch
              ? 'Today’s 6/8 · 7/8 · 8/8 Appearances (Latest First)'
              : 'Latest Aligned First (6/8 · 7/8 · 8/8 Chronological)',
          subtitle: 'Most recently aligned 5m RSI(9) streaks on top — exact NSE IST appearance time',
          accentText: 'text-amber-300',
          borderCls: 'border-amber-500/45',
          rows: filteredRows,
        },
      ];
    }
    const sections: Array<{
      bucket: 8 | 7 | 6 | 'LATEST';
      title: string;
      subtitle: string;
      accentText: string;
      borderCls: string;
      rows: CandleRow[];
    }> = [
      {
        bucket: 8,
        title:
          sessionScope === 'TODAY' || trimmedSearch
            ? '8/8 Candles — Reached Full 8/8 Today'
            : '8/8 Candles — Full Sustained Momentum',
        subtitle: 'All 8 of 8 five-minute candles holding RSI(9) > 70 (CE) or < 30 (PE)',
        accentText: 'text-amber-300',
        borderCls: 'border-amber-500/50',
        rows: filteredRows.filter((r) => r.bucketOf8 === 8),
      },
      {
        bucket: 7,
        title:
          sessionScope === 'TODAY' || trimmedSearch
            ? '7/8 Candles — Reached 7/8 Today'
            : '7/8 Candles — High Continuation Momentum',
        subtitle: '7 of 8 five-minute candles holding RSI(9) extreme — 1 candle from full 8/8',
        accentText: 'text-emerald-300',
        borderCls: 'border-emerald-600/45',
        rows: filteredRows.filter((r) => r.bucketOf8 === 7),
      },
      {
        bucket: 6,
        title:
          sessionScope === 'TODAY' || trimmedSearch
            ? '6/8 Candles — Reached 6/8 Today'
            : '6/8 Candles — Building Breakout Momentum',
        subtitle: '6 of 8 five-minute candles holding RSI(9) > 70 (CE) or < 30 (PE)',
        accentText: 'text-sky-300',
        borderCls: 'border-sky-600/45',
        rows: filteredRows.filter((r) => r.bucketOf8 === 6),
      },
    ];
    return sections.filter((sec) => bucketFilter === 'ALL' || sec.bucket === bucketFilter);
  }, [filteredRows, bucketFilter, sortMode, sessionScope, trimmedSearch]);

  const symbolList = useMemo(() => {
    return filteredRows
      .slice(0, 30)
      .map((r) => r.stock.symbol)
      .join(',');
  }, [filteredRows]);

  useEffect(() => {
    if (!symbolList) return;
    let cancelled = false;
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      fetch(`/api/market/option-charts?symbols=${encodeURIComponent(symbolList)}&tf=${chartTf}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: OptionMiniChartsResponse | null) => {
          if (!cancelled && data?.charts) {
            setMiniCharts(data.charts);
          }
        })
        .catch(() => {
          // Ignore transient fetch errors
        });
    };
    load();
    const id = window.setInterval(load, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [symbolList, chartTf]);

  const buildTrailParts = (r: CandleRow): string[] => {
    const parts: string[] = [];
    const h6 = shortHm(r.streak6AtIst);
    const h7 = shortHm(r.streak7AtIst);
    const h8 = shortHm(r.streak8AtIst);
    if (h6) parts.push(`6/8 ${h6}`);
    if (h7) parts.push(`7/8 ${h7}`);
    if (h8) parts.push(`8/8 ${h8}`);
    return parts;
  };

  return (
    <div className="p-4 space-y-5">
      {/* Header & Controls */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-400 shrink-0" />
              <h2 className="font-display font-bold text-base text-slate-100 tracking-tight">
                Candles 6/8 · 7/8 · 8/8 Momentum Workspace
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Tracks BOTH CE (&gt;70) &amp; PE (&lt;30) 5m RSI(9) streaks with exact IST first
              appearance &amp; 8/8 times · Full today session log preserved · Updated {timestampIst} IST
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Live Now vs Appeared Today Scope Switcher */}
            <div className="inline-flex rounded border border-amber-500/45 bg-[#0B1120] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSessionScope('LIVE')}
                className={`px-2.5 py-1 rounded font-mono-num whitespace-nowrap cursor-pointer transition-colors ${
                  sessionScope === 'LIVE' && !trimmedSearch
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Live Now ({liveNowTotal})
              </button>
              <button
                type="button"
                onClick={() => setSessionScope('TODAY')}
                className={`px-2.5 py-1 rounded font-mono-num inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                  sessionScope === 'TODAY' || Boolean(trimmedSearch)
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <History className="w-3 h-3" />
                <span>Appeared Today ({allTodayRows.length})</span>
              </button>
            </div>

            {/* Quick Symbol Lookup (searches full Today's Session automatically, e.g. BRITANNIA) */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Check stock (e.g. BRITANNIA)..."
                className="pl-8 pr-2.5 py-1 w-48 rounded border border-slate-800 bg-[#0B1120] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/70"
              />
            </div>

            {/* Candle Alerts Self-Toggle (OFF by default — voice stays IMP Positional ONLY) */}
            <button
              type="button"
              onClick={onToggleCandleAlerts}
              title={
                candleAlertsEnabled
                  ? 'Candle popup alerts are ON (visual only — voice stays IMP Positional only). Click to turn OFF.'
                  : 'Candle alerts are OFF. Click to turn ON visual candle popup alerts.'
              }
              className={`px-2.5 py-1 rounded border text-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                candleAlertsEnabled
                  ? 'border-amber-500/80 bg-amber-950/45 text-amber-200 font-semibold'
                  : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
              }`}
            >
              {candleAlertsEnabled ? (
                <BellRing className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span>Candle Alerts: {candleAlertsEnabled ? 'ON' : 'OFF'}</span>
            </button>

            {candleAlertsEnabled && (
              <>
                <div className="inline-flex items-center rounded border border-slate-700 bg-[#0B1120] p-0.5 text-xs">
                  <span className="px-2 text-[11px] text-amber-300 whitespace-nowrap">
                    Level
                  </span>
                  {(
                    [
                      [6, '6/7/8'],
                      [7, '7/8+'],
                      [8, '8/8'],
                    ] as const
                  ).map(([lvl, lbl]) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => onChangeCandleNotifyMin(lvl)}
                      className={`px-2 py-1 rounded font-mono-num whitespace-nowrap cursor-pointer transition-colors ${
                        candleNotifyMin === lvl
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onTestCandleAlert}
                  className="px-2.5 py-1 rounded border border-slate-700 bg-[#0B1120] text-xs text-cyan-300 hover:border-cyan-500/70 whitespace-nowrap cursor-pointer"
                >
                  Test Popup
                </button>
              </>
            )}

            {/* Sort Order */}
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
              {(
                [
                  ['STREAK', '8/8 → 6/8'],
                  ['LATEST', 'Latest Aligned'],
                ] as const
              ).map(([sm, lbl]) => (
                <button
                  key={sm}
                  type="button"
                  onClick={() => setSortMode(sm)}
                  className={`px-2.5 py-1 rounded whitespace-nowrap cursor-pointer transition-colors ${
                    sortMode === sm
                      ? 'bg-slate-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {/* Side Filter */}
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
              {(['ALL', 'CE', 'PE'] as const).map((sd) => (
                <button
                  key={sd}
                  type="button"
                  onClick={() => setSideFilter(sd)}
                  className={`px-2.5 py-1 rounded whitespace-nowrap cursor-pointer transition-colors ${
                    sideFilter === sd
                      ? sd === 'CE'
                        ? 'bg-emerald-600 text-white font-semibold'
                        : sd === 'PE'
                        ? 'bg-rose-600 text-white font-semibold'
                        : 'bg-slate-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sd === 'ALL' ? 'All' : sd}
                </button>
              ))}
            </div>

            {/* Option > Pivot R1/R2/R3 Toggle */}
            <button
              type="button"
              onClick={() => setOnlyOptAboveR1((v) => !v)}
              className={`px-3 py-1 rounded border text-xs font-mono-num whitespace-nowrap cursor-pointer transition-colors ${
                onlyOptAboveR1
                  ? 'border-emerald-500/80 bg-emerald-950/50 text-emerald-200 font-semibold'
                  : 'border-slate-800 bg-[#0B1120] text-slate-300 hover:border-slate-600'
              }`}
            >
              Opt &gt; R1/R2/R3
            </button>

            {/* Chart Timeframe */}
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs font-mono-num">
              {(['5m', '15m', '1h', '1D'] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setChartTf(tf)}
                  className={`px-2.5 py-1 rounded whitespace-nowrap cursor-pointer transition-colors ${
                    chartTf === tf
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            {/* Display Mode */}
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
              {(
                [
                  ['BOTH', 'Both'],
                  ['CHARTS', 'Charts'],
                  ['TABLE', 'Table'],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDisplayMode(m)}
                  className={`px-2.5 py-1 rounded whitespace-nowrap cursor-pointer transition-colors ${
                    displayMode === m
                      ? 'bg-sky-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onRefreshEverything}
              disabled={isRefreshing}
              className="px-3 py-1 rounded border border-slate-800 bg-[#0B1120] text-xs text-slate-300 hover:border-sky-500/60 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-sky-400' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {/* Live Session Candle Trigger Strip (only shown when user turns Candle Alerts ON) */}
        {candleAlertsEnabled && recentCandleAlerts.length > 0 && (
          <div className="border-t border-slate-800/90 pt-2.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono-num text-[11px] font-semibold text-amber-300 inline-flex items-center gap-1 shrink-0">
              <BellRing className="w-3 h-3" />
              Live Triggers:
            </span>
            {recentCandleAlerts.slice(0, 6).map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => onSelectStock(ev.symbol)}
                className="px-2 py-0.5 rounded border border-slate-700/80 bg-[#0B1120] hover:border-amber-500/70 font-mono-num text-[11px] text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span
                  className={
                    ev.countOf8 === 8
                      ? 'text-amber-300 font-bold'
                      : ev.countOf8 === 7
                      ? 'text-emerald-300 font-semibold'
                      : 'text-sky-300 font-semibold'
                  }
                >
                  {ev.countOf8}/8
                </span>
                <span className="font-semibold text-white">{ev.symbol}</span>
                <span className={ev.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'}>
                  {ev.side}
                </span>
                <span className="text-slate-400">@ {ev.timeIst}</span>
              </button>
            ))}
          </div>
        )}

        {/* Interactive Bucket Selector Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(
            [
              {
                id: 'ALL' as const,
                label:
                  sessionScope === 'TODAY' || trimmedSearch
                    ? 'All Appeared Today'
                    : 'All Live 6/8 · 7/8 · 8/8',
                desc:
                  sessionScope === 'TODAY' || trimmedSearch
                    ? 'Session History'
                    : 'Active Right Now',
                count: counts.all,
                tone: 'text-slate-100',
                activeCls: 'border-sky-500/80 bg-sky-950/35',
              },
              {
                id: 8 as const,
                label: '8/8 Candles',
                desc: 'Full 8-Bar Extreme',
                count: counts.c8,
                tone: 'text-amber-300',
                activeCls: 'border-amber-400/90 bg-amber-950/35',
              },
              {
                id: 7 as const,
                label: '7/8 Candles',
                desc: '7 of 8 Bars Aligned',
                count: counts.c7,
                tone: 'text-emerald-300',
                activeCls: 'border-emerald-500/80 bg-emerald-950/35',
              },
              {
                id: 6 as const,
                label: '6/8 Candles',
                desc: '6 of 8 Bars Building',
                count: counts.c6,
                tone: 'text-sky-300',
                activeCls: 'border-sky-500/80 bg-sky-950/35',
              },
            ] as const
          ).map((b) => {
            const active = bucketFilter === b.id;
            return (
              <button
                key={String(b.id)}
                type="button"
                onClick={() => setBucketFilter(active && b.id !== 'ALL' ? 'ALL' : b.id)}
                className={`text-left rounded border p-3 transition-colors cursor-pointer ${
                  active
                    ? b.activeCls
                    : 'bg-[#0B1120] border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className={b.tone}>{b.label}</span>
                  <span className="text-[11px] font-normal text-slate-500">{b.desc}</span>
                </div>
                <div className="mt-1.5 font-mono-num text-xl font-bold text-slate-100">
                  {isRefreshing ? <SkeletonBar className="h-6 w-10" /> : b.count}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty State */}
      {filteredRows.length === 0 && (
        <div className="rounded border border-slate-800 bg-[#0F172A] p-8 text-center space-y-2">
          <div className="text-sm font-semibold text-slate-200">
            No stocks match the active filter right now
          </div>
          <p className="text-xs text-slate-400">
            Switch to <span className="text-amber-300 font-semibold">Appeared Today</span> to see
            every stock that hit 6/8, 7/8, or 8/8 anytime during today&apos;s session and the exact
            IST time it appeared.
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            {sessionScope === 'LIVE' && !trimmedSearch && (
              <button
                type="button"
                onClick={() => setSessionScope('TODAY')}
                className="px-3.5 py-1.5 rounded border border-amber-500/60 bg-amber-950/40 text-xs text-amber-200 hover:border-amber-400 cursor-pointer"
              >
                View Today&apos;s Session Log ({allTodayRows.length})
              </button>
            )}
            {(bucketFilter !== 'ALL' || sideFilter !== 'ALL' || onlyOptAboveR1 || trimmedSearch) && (
              <button
                type="button"
                onClick={() => {
                  setBucketFilter('ALL');
                  setSideFilter('ALL');
                  setOnlyOptAboveR1(false);
                  setSearchQuery('');
                }}
                className="px-3.5 py-1.5 rounded border border-slate-700 bg-[#0B1120] text-xs text-sky-300 hover:border-sky-500 cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bucketed Option Chart Sections */}
      {displayMode !== 'TABLE' &&
        groups.map((group) => (
          <section key={String(group.bucket)} className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h3 className={`font-display font-semibold text-sm ${group.accentText}`}>
                  {group.title}
                </h3>
                <span className="font-mono-num text-xs text-slate-400">
                  {group.rows.length} {group.rows.length === 1 ? 'stock' : 'stocks'}
                </span>
              </div>
              <p className="text-xs text-slate-500">{group.subtitle}</p>
            </div>

            {group.rows.length === 0 ? (
              <div className="rounded border border-slate-800/80 bg-[#0F172A]/60 px-4 py-4 text-xs text-slate-500">
                No stocks at {group.bucket}/8 candles under the current filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                {group.rows.slice(0, 30).map((r) => {
                  const s = r.stock;
                  const pp = s.positionalPriority;
                  const isPinned = pinnedSymbols.has(s.symbol);
                  const optChgPct =
                    s.option.firstLtp > 0
                      ? ((s.option.ltp - s.option.firstLtp) / s.option.firstLtp) * 100
                      : 0;
                  const highlightGold = r.isLiveNow && r.bucketOf8 === 8 && r.optAboveR1;
                  const trailParts = buildTrailParts(r);
                  const elapsed = formatElapsedLabel(r.minutesAgo);
                  const cardAccent =
                    r.bucketOf8 === 8
                      ? 'text-amber-300'
                      : r.bucketOf8 === 7
                      ? 'text-emerald-300'
                      : 'text-sky-300';
                  const cardBorder = highlightGold
                    ? 'border-amber-400/80'
                    : !r.isLiveNow
                    ? 'border-slate-700/80'
                    : r.bucketOf8 === 8
                    ? 'border-amber-500/50'
                    : r.bucketOf8 === 7
                    ? 'border-emerald-600/45'
                    : 'border-sky-600/45';

                  return (
                    <div
                      key={`${String(group.bucket)}-${s.symbol}-${r.streakSide}`}
                      className={`rounded border bg-[#0F172A] p-3.5 space-y-2.5 ${cardBorder}`}
                    >
                      {/* Top Row: Symbol, Streak Side, Status, Actions */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <button
                              type="button"
                              onClick={() => onSelectStock(s.symbol)}
                              className="font-display font-bold text-sm text-white hover:text-amber-300 truncate cursor-pointer"
                            >
                              {s.symbol}
                            </button>
                            <span
                              className={`font-mono-num text-xs font-bold inline-flex items-center gap-0.5 ${
                                r.streakSide === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {r.streakSide === 'CE' ? (
                                <TrendingUp className="w-3.5 h-3.5" />
                              ) : (
                                <TrendingDown className="w-3.5 h-3.5" />
                              )}
                              {r.streakSide}
                            </span>
                            <span className={`font-mono-num text-xs font-bold ${cardAccent}`}>
                              {r.isLiveNow
                                ? `${r.bucketOf8}/8 LIVE`
                                : `HIT ${r.peakCountOf8}/8 · Now ${r.liveCountOf8}/8`}
                            </span>
                            {r.isReversalVsGap && (
                              <span className="font-mono-num text-[10.5px] font-semibold text-amber-300">
                                · Rev {r.streakSide}
                              </span>
                            )}
                            {r.isSevenOfSeven && (
                              <span className="font-mono-num text-[11px] font-bold text-amber-300">
                                · 7/7 TOP
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] font-mono-num text-slate-400 flex flex-wrap items-center gap-x-1.5">
                            <span className="text-sky-300 font-semibold">
                              {r.isReversalVsGap
                                ? `${s.symbol} ${s.option.strike} ${r.streakSide}`
                                : s.option.optionSymbol}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={r.optAboveR1 ? 'text-emerald-300' : 'text-slate-400'}>
                              {r.optZoneLabel}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-300">{r.cashZoneLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span>1m {r.m1CountOf10}/10</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onTogglePinSymbol(s.symbol)}
                            title={isPinned ? 'Unpin' : 'Pin to Watchlist'}
                            className={`p-1.5 rounded border cursor-pointer ${
                              isPinned
                                ? 'border-amber-500/70 bg-amber-950/40 text-amber-300'
                                : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-amber-300'
                            }`}
                          >
                            <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-400/25' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectStock(s.symbol)}
                            title="Open Full Interactive ATM Option Chart"
                            className="p-1.5 rounded border border-sky-700/60 bg-sky-950/40 text-sky-300 hover:bg-sky-900/60 cursor-pointer"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Exact First Appeared & 6/8 -> 7/8 -> 8/8 Progression Strip */}
                      <div className="rounded border border-slate-800/90 bg-[#0B1120] px-2.5 py-1.5 space-y-1 font-mono-num text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                          <div className="inline-flex items-center gap-1.5">
                            <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                            <span className="text-slate-400">Detected</span>
                            <span className="text-amber-300 font-semibold">
                              {(r.firstAppearedIst ?? r.alignedAtIst)
                                ? `${r.firstAppearedIst ?? r.alignedAtIst} IST`
                                : 'Session'}
                            </span>
                            {elapsed && <span className="text-slate-400">({elapsed})</span>}
                          </div>
                          {r.alignedAtIst && r.firstAppearedIst && r.alignedAtIst !== r.firstAppearedIst && (
                            <span className="text-[10.5px] text-sky-300">
                              {r.bucketOf8 === 8 ? '8/8' : `${r.bucketOf8}/8`} @ {shortHm(r.alignedAtIst)}
                            </span>
                          )}
                        </div>
                        {trailParts.length > 0 && (
                          <div className="text-[10.5px] text-slate-400 flex flex-wrap items-center justify-between gap-x-2">
                            <span>{trailParts.join(' → ')}</span>
                            {r.spotAtAppear !== null && (
                              <span className="text-slate-500">
                                Spot @Align ₹{r.spotAtAppear.toFixed(1)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 8-Candle Streak Bar */}
                      <div className="flex items-center justify-between gap-3">
                        <div
                          className="grid grid-cols-8 gap-1 flex-1"
                          aria-label={`${r.liveCountOf8} of 8 live five-minute candles aligned`}
                        >
                          {Array.from({ length: 8 }).map((_, idx) => {
                            const filledLive = idx < r.liveCountOf8;
                            const filledPeak = !r.isLiveNow && idx < r.peakCountOf8;
                            return (
                              <div
                                key={idx}
                                className={`h-1.5 rounded-sm ${
                                  filledLive
                                    ? r.streakSide === 'CE'
                                      ? 'bg-emerald-400'
                                      : 'bg-rose-400'
                                    : filledPeak
                                    ? r.streakSide === 'CE'
                                      ? 'bg-emerald-500/35'
                                      : 'bg-rose-500/35'
                                    : 'bg-slate-800'
                                }`}
                              />
                            );
                          })}
                        </div>
                        <span className="font-mono-num text-[11px] text-slate-300 shrink-0">
                          5m RSI(9): <span className="font-semibold text-white">{r.rsi9_5m.toFixed(1)}</span>
                        </span>
                      </div>

                      {/* Live Interactive TradingView ATM Option-Only Chart */}
                      <TradingViewOptionChart
                        chart={miniCharts[s.symbol]}
                        stock={s}
                        height={176}
                      />

                      {/* Tabular Metrics Footer */}
                      <div className="pt-1.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 font-mono-num text-[11px]">
                        <div>
                          {!r.isReversalVsGap && r.optLtpAtAlign !== null ? (
                            <>
                              <span className="text-slate-400">@Align </span>
                              <span className="text-slate-200">₹{r.optLtpAtAlign.toFixed(1)}</span>
                              <span className="text-slate-500"> → </span>
                              <span className="text-amber-300 font-semibold">
                                ₹{s.option.ltp.toFixed(2)}
                              </span>
                              {r.optMoveSinceAlignPct !== null && (
                                <span
                                  className={
                                    r.optMoveSinceAlignPct >= 0
                                      ? 'text-emerald-400'
                                      : 'text-rose-400'
                                  }
                                >
                                  {' '}
                                  ({r.optMoveSinceAlignPct >= 0 ? '+' : ''}
                                  {r.optMoveSinceAlignPct.toFixed(1)}%)
                                </span>
                              )}
                            </>
                          ) : r.isReversalVsGap && r.optLtpAtAlign !== null ? (
                            <>
                              <span className="text-slate-400">{r.streakSide} Opt @Align </span>
                              <span className="text-amber-300 font-semibold">
                                ₹{r.optLtpAtAlign.toFixed(2)}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="text-slate-400">Opt </span>
                              <span className="text-amber-300 font-semibold">
                                ₹{s.option.ltp.toFixed(2)}
                              </span>{' '}
                              <span className={optChgPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                ({optChgPct >= 0 ? '+' : ''}
                                {optChgPct.toFixed(1)}%)
                              </span>
                            </>
                          )}
                        </div>
                        <div className="text-slate-400 flex items-center gap-2">
                          {pp && !r.isReversalVsGap && (
                            <span>
                              R1 ₹{pp.optionPivotR1.toFixed(1)} · R2 ₹{pp.optionPivotR2.toFixed(1)}
                            </span>
                          )}
                          <span>
                            Spot <span className="text-slate-100 font-semibold">₹{s.ltp.toFixed(1)}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ))}

      {/* Compact Comparison & Session Appearance Log Table */}
      {displayMode !== 'CHARTS' && filteredRows.length > 0 && (
        <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
            <h3 className="font-display font-semibold text-sm text-slate-100">
              {sessionScope === 'TODAY' || trimmedSearch
                ? `Today's 6/8 · 7/8 · 8/8 Session Appearance Log (${filteredRows.length})`
                : `6/8 · 7/8 · 8/8 Live Momentum Table (${filteredRows.length})`}
            </h3>
            <span className="text-xs font-mono-num text-slate-400">
              Click any row for full ATM Option Chart Drawer
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-[#0B1120] text-[11px] font-semibold text-slate-400">
                  <th className="py-2.5 px-3">Stock</th>
                  <th className="py-2.5 px-3 text-center">Status / Peak</th>
                  <th className="py-2.5 px-3">1st Appeared (6/8)</th>
                  <th className="py-2.5 px-3">7/8 Time</th>
                  <th className="py-2.5 px-3">8/8 Time</th>
                  <th className="py-2.5 px-3 text-right">5m RSI(9)</th>
                  <th className="py-2.5 px-3">Spot @Align → Live</th>
                  <th className="py-2.5 px-3">ATM Option</th>
                  <th className="py-2.5 px-3 text-right">Opt LTP / @Align</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredRows.map((r) => {
                  const s = r.stock;
                  const elapsed = formatElapsedLabel(r.minutesAgo);
                  return (
                    <tr
                      key={`tbl-${s.symbol}-${r.streakSide}`}
                      {...getHoverProps(s.symbol)}
                      onClick={() => {
                        dismissHover();
                        onSelectStock(s.symbol);
                      }}
                      className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-100">{s.symbol}</span>
                          <span
                            className={`font-mono-num text-[11px] font-bold ${
                              r.streakSide === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {r.streakSide}
                          </span>
                          {r.isReversalVsGap && (
                            <span className="font-mono-num text-[10px] text-amber-300">Rev</span>
                          )}
                          {r.isSevenOfSeven && (
                            <span className="font-mono-num text-[10px] font-bold text-amber-300">
                              7/7
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-slate-500">{s.sector}</div>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono-num">
                        <div
                          className={`font-bold ${
                            r.bucketOf8 === 8
                              ? 'text-amber-300'
                              : r.bucketOf8 === 7
                              ? 'text-emerald-300'
                              : 'text-sky-300'
                          }`}
                        >
                          {r.isLiveNow ? `${r.bucketOf8}/8 LIVE` : `${r.peakCountOf8}/8 PEAK`}
                        </div>
                        {!r.isLiveNow && (
                          <div className="text-[10px] text-slate-500">Now {r.liveCountOf8}/8</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-sky-300">
                        {r.firstAppearedIst ? `${r.firstAppearedIst} IST` : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-emerald-300">
                        {r.streak7AtIst ? `${r.streak7AtIst}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num">
                        {r.streak8AtIst ? (
                          <div>
                            <span className="text-amber-300 font-semibold">{r.streak8AtIst} IST</span>
                            {elapsed && r.bucketOf8 === 8 && (
                              <div className="text-[10px] text-slate-500">{elapsed}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-100 font-semibold">
                        {r.rsi9_5m.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-[11px] text-slate-300">
                        {r.spotAtAppear !== null ? (
                          <>
                            ₹{r.spotAtAppear.toFixed(1)} →{' '}
                            <span className="text-white font-semibold">₹{s.ltp.toFixed(1)}</span>
                          </>
                        ) : (
                          <span className="text-white font-semibold">₹{s.ltp.toFixed(1)}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-sky-300">
                        {r.isReversalVsGap
                          ? `${s.symbol} ${s.option.strike} ${r.streakSide}`
                          : s.option.optionSymbol}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num">
                        {!r.isReversalVsGap ? (
                          <>
                            <div className="font-semibold text-amber-300">
                              ₹{s.option.ltp.toFixed(2)}
                            </div>
                            {r.optLtpAtAlign !== null && (
                              <div className="text-[10px] text-slate-400">
                                @₹{r.optLtpAtAlign.toFixed(1)}
                                {r.optMoveSinceAlignPct !== null && (
                                  <span
                                    className={
                                      r.optMoveSinceAlignPct >= 0
                                        ? 'text-emerald-400 ml-1'
                                        : 'text-rose-400 ml-1'
                                    }
                                  >
                                    {r.optMoveSinceAlignPct >= 0 ? '+' : ''}
                                    {r.optMoveSinceAlignPct.toFixed(1)}%
                                  </span>
                                )}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="text-amber-300 font-semibold">
                            {r.optLtpAtAlign !== null ? `@₹${r.optLtpAtAlign.toFixed(2)}` : '—'}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
