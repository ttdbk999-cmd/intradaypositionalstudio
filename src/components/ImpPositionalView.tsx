import {
  CheckCircle2,
  Clock,
  Crown,
  Maximize2,
  Pin,
  PinOff,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type {
  OptionMiniChartItem,
  OptionMiniChartsResponse,
  PositionalPrioritySignal,
  PositionalPriorityTier,
  Side,
  StockAnalyticsRow,
  W1W4LiveTimingItem,
  W1W4LiveTimingResponse,
} from '../types/market.js';
import { speakPositionalPriorityAlert } from '../utils/sound.js';
import { useStockHover } from './StockHoverChart.js';
import { TradingViewOptionChart } from './TradingViewOptionChart.js';
import { SkeletonBar } from './ViewSkeletonLoaders.js';

interface ImpPositionalViewProps {
  stocks: StockAnalyticsRow[];
  timestampIst: string;
  isRefreshing?: boolean;
  soundEnabled: boolean;
  pinnedSymbols: Set<string>;
  onToggleSound: () => void;
  onTogglePinSymbol: (symbol: string) => void;
  onSelectStock: (symbol: string) => void;
  onRefreshEverything: () => void;
}

type MiniChartTf = '5m' | '15m' | '1h' | '1D';
type WallWindowFilter = 'ALL' | 'W1' | 'W2' | 'W3' | 'W4';
type WallSeatOrder = 'GAPBOARD_26' | 'PRIORITY_26';
type SectionMode = 'BOTH' | 'WALL_26' | 'SCORECARD';
type ScorecardSortMode = 'SCORE' | 'LATEST_DETECTED';

function formatShares(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
  return String(n);
}

function formatElapsedMins(mins: number | null | undefined): string {
  if (mins === null || mins === undefined || !Number.isFinite(mins)) return '';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m ago` : `${h}h ago`;
}

function getFreshnessBadge(
  tag: PositionalPrioritySignal['freshnessTag']
): { label: string; cls: string } | null {
  switch (tag) {
    case 'JUST_DETECTED':
      return {
        label: 'NEW',
        cls: 'border-emerald-400/80 bg-emerald-500/20 text-emerald-200',
      };
    case 'FRESH':
      return {
        label: 'FRESH',
        cls: 'border-sky-400/70 bg-sky-500/20 text-sky-200',
      };
    case 'ACTIVE':
      return {
        label: 'ACTIVE',
        cls: 'border-amber-500/60 bg-amber-950/40 text-amber-200',
      };
    case 'EARLY_SESSION':
      return {
        label: 'EARLY',
        cls: 'border-slate-700 bg-slate-900 text-slate-400',
      };
    default:
      return null;
  }
}

function getTierStyles(tier: PositionalPriorityTier): {
  badge: string;
  text: string;
  bar: string;
} {
  switch (tier) {
    case 'HIGH_PRIORITY':
      return {
        badge: 'border-amber-400/80 bg-amber-500/20 text-amber-200',
        text: 'text-amber-300',
        bar: 'bg-amber-400',
      };
    case 'STRENGTHENING':
      return {
        badge: 'border-emerald-500/70 bg-emerald-950/50 text-emerald-200',
        text: 'text-emerald-400',
        bar: 'bg-emerald-500',
      };
    case 'WATCH':
      return {
        badge: 'border-sky-500/60 bg-sky-950/50 text-sky-200',
        text: 'text-sky-300',
        bar: 'bg-sky-500',
      };
    case 'WAIT':
      return {
        badge: 'border-orange-500/60 bg-orange-950/40 text-orange-200',
        text: 'text-orange-300',
        bar: 'bg-orange-400',
      };
    default:
      return {
        badge: 'border-slate-700 bg-slate-900 text-slate-400',
        text: 'text-slate-400',
        bar: 'bg-slate-600',
      };
  }
}

function getCashPivotBadge(
  side: Side,
  zone: PositionalPrioritySignal['pivotBreakoutZone']
): { label: string; cls: string } | null {
  if (side === 'CE') {
    if (zone === 'ABOVE_R3') {
      return { label: 'CE > R3', cls: 'border-amber-400/90 bg-amber-500/25 text-amber-200' };
    }
    if (zone === 'ABOVE_R2') {
      return { label: 'CE > R2', cls: 'border-amber-500/70 bg-amber-950/50 text-amber-300' };
    }
    if (zone === 'ABOVE_R1') {
      return { label: 'CE > R1', cls: 'border-slate-700 bg-slate-900 text-slate-300' };
    }
  } else {
    if (zone === 'BELOW_S3') {
      return { label: 'PE < S3', cls: 'border-rose-400/90 bg-rose-500/25 text-rose-200' };
    }
    if (zone === 'BELOW_S2') {
      return { label: 'PE < S2', cls: 'border-rose-500/70 bg-rose-950/50 text-rose-300' };
    }
    if (zone === 'BELOW_S1') {
      return { label: 'PE < S1', cls: 'border-slate-700 bg-slate-900 text-slate-300' };
    }
  }
  return null;
}

function getOptPivotBadge(
  zone: PositionalPrioritySignal['optionPivotZone']
): { label: string; cls: string } {
  switch (zone) {
    case 'OPT_ABOVE_R3':
      return { label: 'OPT > R3', cls: 'border-emerald-400/90 bg-emerald-500/25 text-emerald-200' };
    case 'OPT_ABOVE_R2':
      return { label: 'OPT > R2', cls: 'border-emerald-500/70 bg-emerald-950/50 text-emerald-300' };
    case 'OPT_ABOVE_R1':
      return { label: 'OPT > R1', cls: 'border-sky-400/70 bg-sky-950/50 text-sky-200' };
    default:
      return { label: 'OPT ≤ R1', cls: 'border-slate-800 bg-slate-950 text-slate-500' };
  }
}

function computeIstOvernightWindowStatus(): {
  istTimeStr: string;
  inReviewWindow: boolean;
  statusLabel: string;
} {
  const ist = new Date(Date.now() + 19800 * 1000);
  const hh = ist.getUTCHours();
  const mm = ist.getUTCMinutes();
  const ss = ist.getUTCSeconds();
  const mins = hh * 60 + mm;
  const istTimeStr = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')} IST`;
  const inReviewWindow = mins >= 15 * 60 && mins <= 15 * 60 + 15;
  if (inReviewWindow) {
    return {
      istTimeStr,
      inReviewWindow: true,
      statusLabel: 'OVERNIGHT REVIEW ACTIVE (3:00–3:15 PM IST)',
    };
  }
  if (mins < 15 * 60) {
    const diff = 15 * 60 - mins;
    const dh = Math.floor(diff / 60);
    const dm = diff % 60;
    return {
      istTimeStr,
      inReviewWindow: false,
      statusLabel: `Overnight Review 3:00–3:15 PM IST (in ${dh > 0 ? `${dh}h ` : ''}${dm}m)`,
    };
  }
  return {
    istTimeStr,
    inReviewWindow: false,
    statusLabel: 'Next Overnight Review: Tomorrow 3:00–3:15 PM IST',
  };
}


export const ImpPositionalView: React.FC<ImpPositionalViewProps> = ({
  stocks,
  timestampIst,
  isRefreshing = false,
  soundEnabled,
  pinnedSymbols,
  onToggleSound,
  onTogglePinSymbol,
  onSelectStock,
  onRefreshEverything,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [chartTf, setChartTf] = useState<MiniChartTf>('1h');
  const [tierFilter, setTierFilter] = useState<'ALL' | 'STICKY_70' | PositionalPriorityTier>('HIGH_PRIORITY');
  const [pivotFilter, setPivotFilter] = useState<'ALL' | 'R1_S1' | 'R2_S2' | 'R3_S3' | 'SEVEN_OF_SEVEN'>('ALL');
  const [sideFilter, setSideFilter] = useState<'ALL' | Side>('ALL');
  const [orDiscoveryOnly, setOrDiscoveryOnly] = useState<boolean>(false);
  const [wallWindow, setWallWindow] = useState<WallWindowFilter>('ALL');
  const [wallSeatOrder, setWallSeatOrder] = useState<WallSeatOrder>('GAPBOARD_26');
  const [sectionMode, setSectionMode] = useState<SectionMode>('SCORECARD');
  const [spotlightLimit, setSpotlightLimit] = useState<2 | 4 | 6 | 99>(4);
  const [scorecardSort, setScorecardSort] = useState<ScorecardSortMode>('SCORE');
  const [miniCharts, setMiniCharts] = useState<Record<string, OptionMiniChartItem>>({});
  const [clockState, setClockState] = useState(() => computeIstOvernightWindowStatus());
  const [wallTimingMap, setWallTimingMap] = useState<Record<string, W1W4LiveTimingItem>>({});

  useEffect(() => {
    const id = window.setInterval(() => setClockState(computeIstOvernightWindowStatus()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (sectionMode === 'SCORECARD') return;
    let alive = true;
    const fetchTiming = () => {
      if (document.visibilityState === 'hidden') return;
      fetch('/api/w1w4-records/live-timing')
        .then((r) => (r.ok ? r.json() : null))
        .then((res: W1W4LiveTimingResponse | null) => {
          if (alive && res?.bySymbolSide) {
            setWallTimingMap(res.bySymbolSide);
          }
        })
        .catch(() => {
          // Ignore transient fetch errors
        });
    };
    fetchTiming();
    const id = window.setInterval(fetchTiming, 8000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [sectionMode]);

  // All stocks sorted by Positional Priority — ZGL score (GAPBOARD ranking itself stays untouched)
  const rankedByPriority = useMemo(() => {
    return [...stocks]
      .filter((s) => Boolean(s.positionalPriority))
      .sort((a, b) => {
        const pa = a.positionalPriority!;
        const pb = b.positionalPriority!;
        return pa.rank - pb.rank;
      });
  }, [stocks]);

  const tierCounts = useMemo(() => {
    const c = {
      HIGH_PRIORITY: 0,
      OPT_ABOVE_R1: 0,
      STRENGTHENING: 0,
      WATCH: 0,
      LOW_PRIORITY: 0,
      WAIT: 0,
    };
    for (const s of rankedByPriority) {
      const pp = s.positionalPriority;
      const t = pp?.tier ?? 'LOW_PRIORITY';
      c[t]++;
      if (
        pp &&
        pp.tier !== 'WAIT' &&
        pp.sevenConditionScore === 7 &&
        pp.optionAbovePivotR1 &&
        pp.totalScore >= 70 &&
        (pp.pivotBreakoutZone === 'ABOVE_R2' ||
          pp.pivotBreakoutZone === 'ABOVE_R3' ||
          pp.pivotBreakoutZone === 'BELOW_S2' ||
          pp.pivotBreakoutZone === 'BELOW_S3')
      ) {
        c.OPT_ABOVE_R1++;
      }
    }
    return c;
  }, [rankedByPriority]);

  // All stocks locked in HIGH PRIORITY today (Option > R1/R2/R3 + Cash CE>R2/R3 or PE<S2/S3 + Score > 69)
  const stickyAbove70Stocks = useMemo(() => {
    return rankedByPriority
      .filter((s) => Boolean(s.positionalPriority?.stickyHighPriority))
      .sort((a, b) => {
        const pa = a.positionalPriority!;
        const pb = b.positionalPriority!;
        return pa.rank - pb.rank;
      });
  }, [rankedByPriority]);

  // Gold High-Priority Spotlight candidates — strictly Option > R1/R2/R3 + Cash R2/R3 or S2/S3
  const topTwoStocks = useMemo(() => {
    const highPriorityPool = rankedByPriority.filter(
      (s) => s.positionalPriority && s.positionalPriority.tier === 'HIGH_PRIORITY'
    );
    const optBreakoutPool = rankedByPriority.filter(
      (s) =>
        s.positionalPriority &&
        s.positionalPriority.tier !== 'WAIT' &&
        s.positionalPriority.optionAbovePivotR1
    );
    const base =
      highPriorityPool.length > 0
        ? highPriorityPool
        : optBreakoutPool.length > 0
        ? optBreakoutPool
        : rankedByPriority.filter((s) => s.positionalPriority && s.positionalPriority.tier !== 'WAIT');
    return base.slice(0, spotlightLimit);
  }, [rankedByPriority, spotlightLimit]);

  // Existing 4 Windows & 26 Option Chart Seats (6 + 6 + 6 + 8 = 26)
  // Default preserves original intraday GAPBOARD ranking; optional toggle lets user inspect Priority Top 26
  const wall26Seats = useMemo(() => {
    let ordered: StockAnalyticsRow[];
    if (wallSeatOrder === 'PRIORITY_26') {
      ordered = rankedByPriority.slice(0, 26);
    } else {
      // Exact original intraday GAPBOARD ranking (interleaved CE & PE CORE/RESERVE leaders, 26 seats)
      const ceBoard = stocks
        .filter((s) => s.side === 'CE' && s.rankGlobal !== null)
        .sort((a, b) => (a.rankGlobal ?? 999) - (b.rankGlobal ?? 999));
      const peBoard = stocks
        .filter((s) => s.side === 'PE' && s.rankGlobal !== null)
        .sort((a, b) => (a.rankGlobal ?? 999) - (b.rankGlobal ?? 999));
      const interleaved: StockAnalyticsRow[] = [];
      const seen = new Set<string>();
      const maxLen = Math.max(ceBoard.length, peBoard.length);
      for (let i = 0; i < maxLen && interleaved.length < 26; i++) {
        if (ceBoard[i] && !seen.has(ceBoard[i].symbol)) {
          seen.add(ceBoard[i].symbol);
          interleaved.push(ceBoard[i]);
        }
        if (peBoard[i] && !seen.has(peBoard[i].symbol) && interleaved.length < 26) {
          seen.add(peBoard[i].symbol);
          interleaved.push(peBoard[i]);
        }
      }
      if (interleaved.length < 26) {
        for (const s of stocks) {
          if (interleaved.length >= 26) break;
          if (!seen.has(s.symbol)) {
            seen.add(s.symbol);
            interleaved.push(s);
          }
        }
      }
      ordered = interleaved;
    }

    return {
      w1: ordered.slice(0, 6), // Window 1: 6 seats
      w2: ordered.slice(6, 12), // Window 2: 6 seats
      w3: ordered.slice(12, 18), // Window 3: 6 seats
      w4: ordered.slice(18, 26), // Window 4: 8 seats
      all: ordered,
    };
  }, [stocks, rankedByPriority, wallSeatOrder]);

  // Batch-fetch pure ATM Option-Only candlesticks + projected ZGL Option Levels for Top 2 + all 26 seats
  const optionChartSymbolList = useMemo(() => {
    const syms = new Set<string>();
    for (const s of topTwoStocks) syms.add(s.symbol);
    for (const s of wall26Seats.all) syms.add(s.symbol);
    return Array.from(syms).join(',');
  }, [topTwoStocks, wall26Seats.all]);

  useEffect(() => {
    if (!optionChartSymbolList) return;
    let cancelled = false;
    const loadCharts = () => {
      if (document.visibilityState === 'hidden') return;
      fetch(
        `/api/market/option-charts?symbols=${encodeURIComponent(optionChartSymbolList)}&tf=${chartTf}`
      )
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
    loadCharts();
    const id = window.setInterval(loadCharts, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [optionChartSymbolList, chartTf]);

  const filteredScorecard = useMemo(() => {
    const list = rankedByPriority.filter((s) => {
      const pp = s.positionalPriority;
      if (!pp) return false;
      if (tierFilter === 'STICKY_70') {
        const cashR2S2 =
          pp.pivotBreakoutZone === 'ABOVE_R2' ||
          pp.pivotBreakoutZone === 'ABOVE_R3' ||
          pp.pivotBreakoutZone === 'BELOW_S2' ||
          pp.pivotBreakoutZone === 'BELOW_S3';
        if (
          pp.tier === 'WAIT' ||
          pp.sevenConditionScore < 7 ||
          !pp.optionAbovePivotR1 ||
          !cashR2S2 ||
          pp.totalScore < 70
        ) {
          return false;
        }
      } else if (tierFilter !== 'ALL' && pp.tier !== tierFilter) {
        return false;
      }
      if (pivotFilter === 'R1_S1' && pp.pivotBreakoutZone === 'INSIDE') {
        return false;
      } else if (
        pivotFilter === 'R2_S2' &&
        pp.pivotBreakoutZone !== 'ABOVE_R2' &&
        pp.pivotBreakoutZone !== 'ABOVE_R3' &&
        pp.pivotBreakoutZone !== 'BELOW_S2' &&
        pp.pivotBreakoutZone !== 'BELOW_S3'
      ) {
        return false;
      } else if (
        pivotFilter === 'R3_S3' &&
        pp.pivotBreakoutZone !== 'ABOVE_R3' &&
        pp.pivotBreakoutZone !== 'BELOW_S3'
      ) {
        return false;
      } else if (pivotFilter === 'SEVEN_OF_SEVEN' && pp.sevenConditionScore < 7) {
        return false;
      }
      if (sideFilter !== 'ALL' && s.side !== sideFilter) return false;
      if (orDiscoveryOnly && !pp.orDiscoveryMatched) return false;
      return true;
    });
    if (scorecardSort === 'LATEST_DETECTED') {
      return [...list].sort((a, b) => {
        const ta = a.positionalPriority?.detectedAtMs ?? 0;
        const tb = b.positionalPriority?.detectedAtMs ?? 0;
        if (tb !== ta) return tb - ta;
        return (b.positionalPriority?.totalScore ?? 0) - (a.positionalPriority?.totalScore ?? 0);
      });
    }
    return list;
  }, [rankedByPriority, tierFilter, pivotFilter, sideFilter, orDiscoveryOnly, scorecardSort]);

  const handleTestPositionalVoice = () => {
    const sample = topTwoStocks[0] ?? rankedByPriority[0];
    if (!sample?.positionalPriority) return;
    speakPositionalPriorityAlert({
      symbol: sample.symbol,
      side: sample.side,
      score: sample.positionalPriority.totalScore,
      tierLabel: sample.positionalPriority.tierLabel,
      rank: sample.positionalPriority.rank,
      timeIst: sample.firstDetectedAtIst ?? sample.positionalPriority.detectedAtIst ?? timestampIst,
      force: true,
    });
  };

  const renderRubricBars = (pp: PositionalPrioritySignal) => {
    const items = [
      { label: 'Daily Trend & Ind', val: pp.breakdown.dailyTrendIndicators, max: 25 },
      { label: 'Sector 1/3/5/10D', val: pp.breakdown.sectorStrengthMultiDay, max: 20 },
      { label: 'Daily & Multi Vol', val: pp.breakdown.dailyMultiSessionVolume, max: 15 },
      { label: '1H Opt RSI(5)', val: pp.breakdown.h1OptionRsi5, max: 15 },
      { label: 'Fut Price & OI', val: pp.breakdown.futuresPriceOiAlignment, max: 10 },
      { label: 'ZGL Level Room', val: pp.breakdown.zglLevelRoom, max: 10 },
      { label: 'Opt Liq & Spread', val: pp.breakdown.optionLiquiditySpread, max: 5 },
    ];
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
        {items.map((it) => {
          const pct = Math.min(100, Math.round((it.val / it.max) * 100));
          return (
            <div
              key={it.label}
              className="rounded bg-[#0B1120] border border-slate-800/90 px-2 py-1.5"
            >
              <div className="text-[9.5px] text-slate-400 truncate">{it.label}</div>
              <div className="font-mono-num text-[11px] font-semibold text-slate-100 mt-0.5">
                {it.val.toFixed(0)}
                <span className="text-slate-500 font-normal">/{it.max}</span>
              </div>
              <div className="mt-1 h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full ${
                    pct >= 80
                      ? 'bg-amber-400'
                      : pct >= 60
                      ? 'bg-emerald-500'
                      : pct >= 40
                      ? 'bg-sky-500'
                      : 'bg-slate-600'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="p-4 space-y-4">
      {/* 1) Header & 3:00–3:15 PM IST Overnight Review Banner */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <Crown className="w-4 h-4 text-amber-400 shrink-0" />
              <h2 className="font-display font-bold text-sm text-slate-100 tracking-tight">
                IMP POSITIONAL — ZGL PRIORITY (OPTION CHARTS ONLY)
              </h2>
              <span className="px-2 py-0.5 rounded border border-amber-500/50 bg-amber-950/40 text-amber-200 text-[10px] font-mono-num font-semibold">
                100-PT RUBRIC · TOP 2 + 26 OPT SEATS (6+6+6+8)
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Multi-session continuation discovery with Electric Lemon ZGL levels &amp; 1H Option
              RSI(5). Original intraday GAPBOARD ranking stays unchanged.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Overnight Holding Review Window Status */}
            <div
              className={`px-2.5 py-1 rounded border text-[11px] font-mono-num flex items-center gap-1.5 ${
                clockState.inReviewWindow
                  ? 'imp-gold-flash bg-amber-950/50 text-amber-200 font-semibold'
                  : 'border-slate-800 bg-[#0B1120] text-slate-300'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{clockState.statusLabel}</span>
            </div>

            {/* Option Chart Timeframe Switcher */}
            <div className="inline-flex items-center rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
              <span className="px-1.5 text-[10px] text-slate-500 font-sans">Opt TF</span>
              {(['1h', '15m', '5m', '1D'] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setChartTf(tf)}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    chartTf === tf
                      ? 'bg-amber-600 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            {/* Positional Voice Controls */}
            <button
              type="button"
              onClick={handleTestPositionalVoice}
              className="px-2.5 py-1 rounded border border-slate-800 bg-[#0B1120] text-[11px] text-slate-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
              title="Test spoken Positional Priority voice alert"
            >
              Test Voice
            </button>
            <button
              type="button"
              onClick={onToggleSound}
              className={`px-2.5 py-1 rounded border text-[11px] inline-flex items-center gap-1 cursor-pointer ${
                soundEnabled
                  ? 'border-emerald-600/70 bg-emerald-950/40 text-emerald-200 font-medium'
                  : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{soundEnabled ? 'Pos. Voice On' : 'Pos. Voice Off'}</span>
            </button>

            <button
              type="button"
              onClick={onRefreshEverything}
              disabled={isRefreshing}
              className="px-2.5 py-1 rounded border border-slate-800 bg-[#0B1120] text-[11px] text-slate-300 hover:border-sky-500/60 hover:text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-sky-400' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {/* 6 Priority Classification Filter Cards (Strict Pivot Point: CE > R1 / PE < S1 + Opt > R1 + Top 15 Cap) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {(
            [
              {
                id: 'HIGH_PRIORITY' as const,
                label: 'GOLD · HIGH PRIORITY',
                range: 'Top 6 Elite (₹10k–40k)',
                count: tierCounts.HIGH_PRIORITY,
                tone: 'text-amber-300',
                activeBorder: 'border-amber-400 bg-amber-950/45',
              },
              {
                id: 'STICKY_70' as const,
                label: '7/7 FULL ALIGN',
                range: 'R2/S2 · Opt>R1 · ≥70',
                count: tierCounts.OPT_ABOVE_R1,
                tone: 'text-emerald-300',
                activeBorder: 'border-emerald-400/80 bg-emerald-950/30',
              },
              {
                id: 'STRENGTHENING' as const,
                label: 'STRENGTHENING',
                range: 'Top 6 High-RVOL',
                count: tierCounts.STRENGTHENING,
                tone: 'text-emerald-400',
                activeBorder: 'border-emerald-500/70 bg-emerald-950/30',
              },
              {
                id: 'WATCH' as const,
                label: 'WATCH',
                range: 'Inside Pivot / 50–59',
                count: tierCounts.WATCH,
                tone: 'text-sky-300',
                activeBorder: 'border-sky-500/70 bg-sky-950/30',
              },
              {
                id: 'LOW_PRIORITY' as const,
                label: 'LOW PRIORITY',
                range: '< 50 pts',
                count: tierCounts.LOW_PRIORITY,
                tone: 'text-slate-400',
                activeBorder: 'border-slate-600 bg-slate-900',
              },
              {
                id: 'WAIT' as const,
                label: 'WAIT',
                range: 'Stale / Missing',
                count: tierCounts.WAIT,
                tone: 'text-orange-300',
                activeBorder: 'border-orange-500/70 bg-orange-950/30',
              },
            ] as const
          ).map((card) => {
            const active = tierFilter === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setTierFilter(active ? 'ALL' : card.id)}
                className={`text-left rounded border p-2.5 transition-colors cursor-pointer ${
                  active
                    ? card.activeBorder
                    : 'bg-[#0B1120] border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10.5px] font-semibold">
                  <span className={card.tone}>{card.label}</span>
                  <span className="font-mono-num text-[9.5px] text-slate-500 truncate">
                    {card.range}
                  </span>
                </div>
                <div className="mt-1 font-mono-num text-lg font-bold text-slate-100">
                  {isRefreshing ? <SkeletonBar className="h-5 w-10" /> : card.count}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2) High-Priority Positional Opportunities (7/7 Top Priority · CE > R1/R2/R3 · PE < S1/S2/S3 · Opt > R1 · Top 15 Cap) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <h3 className="font-display font-semibold text-sm text-slate-100">
              Elite Institutional Positional (Top 6 Cap · RVOL ≥1.5x Top 25% · Vol Top 35% · Opt RSI5 ≥70 · 1L Cap ≥₹7.5k)
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded border border-amber-500/40 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
              {(
                [
                  [2, 'Top 2'],
                  [4, 'Top 4'],
                  [6, 'Top 6'],
                  [99, `All (${tierCounts.HIGH_PRIORITY})`],
                ] as const
              ).map(([lim, lbl]) => (
                <button
                  key={lim}
                  type="button"
                  onClick={() => setSpotlightLimit(lim)}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    spotlightLimit === lim
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-amber-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px]">
              {(
                [
                  ['BOTH', 'Wall + Scorecard'],
                  ['WALL_26', '26 Opt Seats Only'],
                  ['SCORECARD', 'Scorecard Only'],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSectionMode(m)}
                  className={`px-2.5 py-0.5 rounded cursor-pointer ${
                    sectionMode === m
                      ? 'bg-sky-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {topTwoStocks.length === 0 ? (
            <div className="lg:col-span-2 rounded border border-slate-800 bg-[#0F172A] p-6 text-center text-xs text-slate-400">
              Waiting for live NSE data to compute High-Priority (&gt; 69) Positional opportunities.
            </div>
          ) : (
            topTwoStocks.map((stock, idx) => {
              const pp = stock.positionalPriority!;
              const styles = getTierStyles(pp.tier);
              const isPinned = pinnedSymbols.has(stock.symbol);
              const optChgPct =
                stock.option.firstLtp > 0
                  ? ((stock.option.ltp - stock.option.firstLtp) / stock.option.firstLtp) * 100
                  : 0;

              return (
                <div
                  key={stock.symbol}
                  className={`rounded border-2 bg-[#0F172A] p-3.5 space-y-3 transition-shadow ${
                    pp.isGoldHighlight ? 'imp-gold-flash' : 'border-slate-700'
                  }`}
                >
                  {/* Top Row: Rank, Symbol, Option Contract, Score */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-mono-num text-[11px] font-bold">
                          #{idx + 1} POSITIONAL
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectStock(stock.symbol)}
                          className="font-display font-bold text-base text-white hover:text-amber-300 cursor-pointer"
                        >
                          {stock.symbol}
                        </button>
                        <span
                          className={`font-mono-num text-xs font-bold inline-flex items-center gap-0.5 ${
                            stock.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {stock.side === 'CE' ? (
                            <TrendingUp className="w-3.5 h-3.5" />
                          ) : (
                            <TrendingDown className="w-3.5 h-3.5" />
                          )}
                          {stock.side}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono-num font-semibold ${styles.badge}`}
                        >
                          {pp.isGoldHighlight ? '★ GOLD' : pp.tierLabel}
                        </span>
                        {pp.sevenConditionScore === 7 && (
                          <span className="px-1.5 py-0.5 rounded border border-amber-300 bg-amber-400/25 text-amber-100 text-[10px] font-mono-num font-bold">
                            ★ 7/7 TOP
                          </span>
                        )}
                        {stock.swingCoil && (
                          <span
                            title={`Pre-Breakout Coil (${stock.swingCoil.scoreOf4}/4 from ${stock.swingCoil.basisDateIso}) · Trigger ${stock.swingCoil.side === 'CE' ? 'SH' : 'SL'} ₹${stock.swingCoil.triggerPrice.toFixed(1)} · Vol ${stock.swingCoil.vol3ToVol20.toFixed(2)}x${stock.swingCoil.triggeredAtIst ? ` · Broke at ${stock.swingCoil.triggeredAtIst}` : ''}`}
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono-num font-bold ${
                              stock.swingCoil.triggeredLive
                                ? 'border-emerald-400/90 bg-emerald-500/25 text-emerald-100'
                                : stock.swingCoil.tier === 'READY_4_OF_4'
                                  ? 'border-sky-400/80 bg-sky-500/20 text-sky-100'
                                  : 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                            }`}
                          >
                            {stock.swingCoil.triggeredLive
                              ? `COIL ${stock.swingCoil.scoreOf4}/4 · BROKE ${stock.swingCoil.side === 'CE' ? 'SH' : 'SL'}`
                              : `COIL ${stock.swingCoil.scoreOf4}/4`}
                          </span>
                        )}
                        {(() => {
                          const cb = getCashPivotBadge(stock.side, pp.pivotBreakoutZone);
                          const ob = getOptPivotBadge(pp.optionPivotZone);
                          return (
                            <>
                              {cb && (
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono-num font-bold ${cb.cls}`}
                                >
                                  {cb.label}
                                </span>
                              )}
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-mono-num font-bold ${ob.cls}`}
                              >
                                {ob.label}
                              </span>
                            </>
                          );
                        })()}
                      </div>
                      <div className="text-[11px] font-mono-num text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sky-300 font-semibold">
                          {stock.option.optionSymbol}
                        </span>
                        <span className="text-slate-500">·</span>
                        <span>Exp {stock.option.expiry}</span>
                        <span className="text-slate-500">·</span>
                        <span>
                          First ₹{stock.option.firstLtp.toFixed(1)} →{' '}
                          <span className="text-amber-300 font-semibold">
                            ₹{stock.option.ltp.toFixed(2)}
                          </span>{' '}
                          <span
                            className={optChgPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}
                          >
                            ({optChgPct >= 0 ? '+' : ''}
                            {optChgPct.toFixed(1)}%)
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right font-mono-num">
                        <div className={`text-xl font-bold leading-none ${styles.text}`}>
                          {pp.totalScore}
                          <span className="text-xs text-slate-500 font-normal">/100</span>
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          7-Cond: {pp.sevenConditionScore}/7 · 1H Opt R5: {pp.rsi5_1hOpt.toFixed(0)}
                          {pp.rvolPercentile !== undefined ? ` · RVOL p${pp.rvolPercentile}` : ''}
                          {pp.projected1Lot3PctRs ? ` · 1L Cap ₹${(pp.projected1Lot3PctRs / 1000).toFixed(1)}k` : ''}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1">
                        <button
                          type="button"
                          onClick={() => onTogglePinSymbol(stock.symbol)}
                          title={isPinned ? 'Unpin' : 'Pin to Watchlist'}
                          className={`p-1 rounded border cursor-pointer ${
                            isPinned
                              ? 'border-amber-500/70 bg-amber-950/40 text-amber-300'
                              : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-amber-300'
                          }`}
                        >
                          <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-400/25' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectStock(stock.symbol)}
                          title="Open Full Interactive ATM Option Chart"
                          className="p-1 rounded border border-sky-700/60 bg-sky-950/40 text-sky-300 hover:bg-sky-900/60 cursor-pointer"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Exact Detection Time & Move-Since-Detection Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/35 bg-[#0B1120] px-2.5 py-1.5 text-[10.5px] font-mono-num">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                        <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                        <span>
                          DETECTED{' '}
                          {(stock.firstDetectedAtIst ?? pp.detectedAtIst)
                            ? `${stock.firstDetectedAtIst ?? pp.detectedAtIst} IST`
                            : 'Pending'}
                        </span>
                      </span>
                      {pp.minutesSinceDetection !== null && (
                        <span className="text-slate-400">
                          ({formatElapsedMins(pp.minutesSinceDetection)})
                        </span>
                      )}
                      {(() => {
                        const fb = getFreshnessBadge(pp.freshnessTag);
                        return fb ? (
                          <span
                            className={`px-1.5 py-0.2 rounded border text-[9.5px] font-semibold ${fb.cls}`}
                          >
                            {fb.label}
                          </span>
                        ) : null;
                      })()}
                      {pp.above70AtIst && (
                        <span className="text-emerald-300/95">
                          · ≥70 @ {pp.above70AtIst} IST
                        </span>
                      )}
                      {pp.highPriorityAtIst && pp.highPriorityAtIst !== pp.detectedAtIst && (
                        <span className="text-amber-200/90">
                          · HP @ {pp.highPriorityAtIst} IST
                        </span>
                      )}
                      {pp.peakScore > pp.totalScore && (
                        <span className="text-slate-300">
                          · Peak {pp.peakScore}
                          {pp.peakScoreAtIst ? ` @ ${pp.peakScoreAtIst.slice(0, 5)}` : ''}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {pp.detectedOptionLtp !== null && (
                        <span className="text-slate-300">
                          Opt @ Det ₹{pp.detectedOptionLtp.toFixed(1)} →{' '}
                          <span className="text-amber-300 font-semibold">
                            ₹{stock.option.ltp.toFixed(2)}
                          </span>{' '}
                          {pp.optMoveSinceDetectPct !== null && (
                            <span
                              className={
                                pp.optMoveSinceDetectPct >= 0
                                  ? 'text-emerald-400 font-semibold'
                                  : 'text-rose-400 font-semibold'
                              }
                            >
                              ({pp.optMoveSinceDetectPct >= 0 ? '+' : ''}
                              {pp.optMoveSinceDetectPct.toFixed(1)}%)
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Interactive TradingView-Style ATM Option-Only Candlestick Chart */}
                  <TradingViewOptionChart
                    chart={miniCharts[stock.symbol]}
                    stock={stock}
                    height={196}
                  />

                  {/* 100-Point 7-Component Rubric Breakdown */}
                  {renderRubricBars(pp)}

                  {/* Additional Confirmation Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px] font-mono-num bg-[#0B1120] border border-slate-800/80 rounded p-2">
                    <div>
                      <div className="text-[9.5px] text-slate-500 font-sans">
                        Sector 1D / 3D / 5D / 10D
                      </div>
                      <div className="text-slate-200 mt-0.5">
                        {pp.sector1dPct >= 0 ? '+' : ''}
                        {pp.sector1dPct.toFixed(1)} / {pp.sector3dPct >= 0 ? '+' : ''}
                        {pp.sector3dPct.toFixed(1)} / {pp.sector5dPct >= 0 ? '+' : ''}
                        {pp.sector5dPct.toFixed(1)} / {pp.sector10dPct >= 0 ? '+' : ''}
                        {pp.sector10dPct.toFixed(1)}%
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        {stock.sector} · RS {pp.relativeStrengthVsSectorPct >= 0 ? '+' : ''}
                        {pp.relativeStrengthVsSectorPct.toFixed(1)}%
                      </div>
                    </div>

                    <div>
                      <div className="text-[9.5px] text-slate-500 font-sans">
                        Cash &amp; Option Pivots
                      </div>
                      <div className="text-slate-200 mt-0.5">
                        {stock.side === 'CE'
                          ? `R2 ₹${pp.pivotR2.toFixed(0)} · R3 ₹${pp.pivotR3.toFixed(0)}`
                          : `S2 ₹${pp.pivotS2.toFixed(0)} · S3 ₹${pp.pivotS3.toFixed(0)}`}
                      </div>
                      <div className="text-[9.5px] text-emerald-300/90">
                        Opt R1 ₹{pp.optionPivotR1.toFixed(1)} · R2 ₹{pp.optionPivotR2.toFixed(1)} · R3 ₹
                        {pp.optionPivotR3.toFixed(1)}
                      </div>
                    </div>

                    <div>
                      <div className="text-[9.5px] text-slate-500 font-sans">
                        Remaining ZGL Level Room
                      </div>
                      <div className="text-amber-300 font-semibold mt-0.5 truncate">
                        {stock.liveRoomPoints !== null
                          ? `+${stock.liveRoomPoints.toFixed(1)}pt (${stock.liveRoomPct?.toFixed(2) ?? '0'}%)`
                          : 'No open ZGL'}
                      </div>
                      <div className="text-[9.5px] text-slate-400 truncate">
                        {pp.nextZglLevelLabel ?? stock.targetSource ?? 'ZGL'}{' '}
                        {pp.nextZglLevelPrice ? `₹${pp.nextZglLevelPrice.toFixed(1)}` : ''}
                        {pp.zglConfluenceCount >= 2 ? ` · x${pp.zglConfluenceCount}` : ''}
                      </div>
                    </div>

                    <div>
                      <div className="text-[9.5px] text-slate-500 font-sans">
                        Activity &amp; Option Spread
                      </div>
                      <div className="text-slate-200 mt-0.5 truncate">
                        {pp.sustainedActivityLabel}
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        Spr {stock.option.spreadBps}bps · OI{' '}
                        {formatShares(stock.option.oi)} · 1L ₹
                        {stock.option.lotValue.toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 2B) Sticky High-Priority (>69 / >=70) Session Monitor — Keeps every stock that crossed >69 today locked in HIGH PRIORITY */}
      {stickyAbove70Stocks.length > 0 && (
        <div className="bg-[#0F172A] border border-amber-500/40 rounded p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Crown className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <h3 className="font-display font-semibold text-sm text-amber-200">
                  High-Priority Elite List ({stickyAbove70Stocks.length} / Top 6 Cap)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Strict institutional filter: RVOL ≥1.5x (Top 25% of universe), High Turnover (Top 35%),
                  1H Opt RSI(5) ≥70, Strong Directional RSI, Cash &gt; R2/S2, Option &gt; R1, and ₹10k–₹40k 1-lot move capacity.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setTierFilter((cur) => (cur === 'HIGH_PRIORITY' ? 'ALL' : 'HIGH_PRIORITY'))
              }
              className={`px-2.5 py-1 rounded border text-[11px] font-mono-num cursor-pointer transition-colors ${
                tierFilter === 'HIGH_PRIORITY'
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-semibold'
                  : 'border-slate-700 bg-[#0B1120] text-slate-300 hover:border-amber-500/60'
              }`}
            >
              {tierFilter === 'HIGH_PRIORITY'
                ? 'Showing High Priority Only ✓'
                : 'Filter Scorecard to High Priority'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
            {stickyAbove70Stocks.map((s) => {
              const pp = s.positionalPriority!;
              const isPinned = pinnedSymbols.has(s.symbol);
              const isGoldNow = pp.totalScore >= 70 && pp.optionAbovePivotR1;
              const isPullback = pp.totalScore < 70 && pp.peakScore >= 70;
              const optRef = pp.above70OptionLtp ?? pp.detectedOptionLtp;
              const optMove = pp.optMoveSinceAbove70Pct ?? pp.optMoveSinceDetectPct;
              const cb = getCashPivotBadge(s.side, pp.pivotBreakoutZone);
              const ob = getOptPivotBadge(pp.optionPivotZone);
              return (
                <div
                  key={`sticky70-${s.symbol}`}
                  {...getHoverProps(s.symbol)}
                  onClick={() => {
                    dismissHover();
                    onSelectStock(s.symbol);
                  }}
                  className={`rounded border p-2.5 cursor-pointer transition-colors bg-[#0B1120] hover:border-amber-400/70 ${
                    isGoldNow
                      ? 'border-amber-400/80 bg-amber-950/20'
                      : 'border-sky-600/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono-num text-[10px] text-amber-300 font-bold">
                        #{pp.rank}
                      </span>
                      <span className="font-semibold text-xs text-slate-100 truncate">
                        {s.symbol}
                      </span>
                      <span
                        className={`font-mono-num text-[10.5px] font-bold ${
                          s.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {s.side}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {pp.sevenConditionScore === 7 && (
                        <span className="px-1 py-0.2 rounded border border-amber-300 bg-amber-400/25 text-amber-100 text-[9px] font-mono-num font-bold">
                          ★7/7
                        </span>
                      )}
                      {cb && (
                        <span
                          className={`px-1 py-0.2 rounded border text-[9px] font-mono-num font-bold ${cb.cls}`}
                        >
                          {cb.label}
                        </span>
                      )}
                      <span
                        className={`px-1 py-0.2 rounded border text-[9px] font-mono-num font-bold ${ob.cls}`}
                      >
                        {ob.label}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTogglePinSymbol(s.symbol);
                        }}
                        title={isPinned ? 'Unpin stock' : 'Pin stock'}
                        className={`p-0.5 rounded border cursor-pointer ${
                          isPinned
                            ? 'border-amber-500/60 text-amber-300 bg-amber-950/40'
                            : 'border-slate-800 text-slate-500 hover:text-slate-200'
                        }`}
                      >
                        {isPinned ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>

                  <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono-num text-[11px]">
                    <div>
                      <span className="text-slate-400">Score </span>
                      <span
                        className={`font-bold ${
                          isGoldNow
                            ? 'text-amber-300'
                            : isPullback
                            ? 'text-sky-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        {pp.totalScore}
                      </span>
                      <span className="text-slate-500 text-[10px]">
                        {' '}
                        / Peak <span className="text-slate-200 font-semibold">{pp.peakScore}</span>
                        {pp.peakScoreAtIst ? ` (${pp.peakScoreAtIst.slice(0, 5)})` : ''}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400">
                      1H Opt RSI{' '}
                      <span className="text-amber-300 font-semibold">
                        {pp.rsi5_1hOpt.toFixed(0)}
                      </span>
                    </span>
                  </div>

                  <div className="mt-1 pt-1 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-1 font-mono-num text-[10px]">
                    <span className="text-amber-200/90">
                      ≥70 @ {(pp.above70AtIst ?? pp.detectedAtIst ?? '—').slice(0, 8)}
                      {pp.highPriorityAtIst ? ` · HP ${pp.highPriorityAtIst.slice(0, 5)}` : ''}
                    </span>
                    {optRef !== null && (
                      <span className="text-slate-300">
                        ₹{optRef.toFixed(1)}→₹{s.option.ltp.toFixed(1)}
                        {optMove !== null && (
                          <span
                            className={
                              optMove >= 0
                                ? ' text-emerald-400 font-semibold'
                                : ' text-rose-400 font-semibold'
                            }
                          >
                            {' '}
                            ({optMove >= 0 ? '+' : ''}
                            {optMove.toFixed(1)}%)
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3) Four Windows & 26 Option Chart Seats (6 + 6 + 6 + 8) — Option Charts ONLY */}
      {sectionMode !== 'SCORECARD' && (
        <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-100">
                4-Window · 26 ATM Option Chart Seats (W1: 6 · W2: 6 · W3: 6 · W4: 8)
              </h3>
              <p className="text-[11px] text-slate-400">
                Strictly Option Price Charts — drag freely up/down &amp; left/right, scroll to zoom,
                or drag price/time axes like TradingView. Double-click or click A to auto-fit.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setWallSeatOrder('GAPBOARD_26')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    wallSeatOrder === 'GAPBOARD_26'
                      ? 'bg-slate-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Preserve original intraday GAPBOARD ranking across the 26 seats"
                >
                  Gapboard 26 Seats
                </button>
                <button
                  type="button"
                  onClick={() => setWallSeatOrder('PRIORITY_26')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    wallSeatOrder === 'PRIORITY_26'
                      ? 'bg-amber-600 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="Order 26 seats by 100-pt Positional Priority ZGL score"
                >
                  Priority Top 26
                </button>
              </div>

              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
                {(
                  [
                    ['ALL', 'All 4 (26)'],
                    ['W1', 'W1 (6)'],
                    ['W2', 'W2 (6)'],
                    ['W3', 'W3 (6)'],
                    ['W4', 'W4 (8)'],
                  ] as const
                ).map(([w, lbl]) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWallWindow(w)}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      wallWindow === w
                        ? 'bg-sky-700 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {[
              {
                id: 'W1' as const,
                title: 'Window 1 (W1) · 6 ATM Option Chart Seats (1–6)',
                rows: wall26Seats.w1,
                accent: 'border-t-sky-500',
                titleColor: 'text-sky-300',
                gridCols: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6',
              },
              {
                id: 'W2' as const,
                title: 'Window 2 (W2) · 6 ATM Option Chart Seats (7–12)',
                rows: wall26Seats.w2,
                accent: 'border-t-emerald-500',
                titleColor: 'text-emerald-300',
                gridCols: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6',
              },
              {
                id: 'W3' as const,
                title: 'Window 3 (W3) · 6 ATM Option Chart Seats (13–18)',
                rows: wall26Seats.w3,
                accent: 'border-t-amber-500',
                titleColor: 'text-amber-300',
                gridCols: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6',
              },
              {
                id: 'W4' as const,
                title: 'Window 4 (W4) · 8 ATM Option Chart Seats (19–26)',
                rows: wall26Seats.w4,
                accent: 'border-t-violet-500',
                titleColor: 'text-violet-300',
                gridCols: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
              },
            ]
              .filter((win) => wallWindow === 'ALL' || wallWindow === win.id)
              .map((win) => (
                <div
                  key={win.id}
                  className={`bg-[#0B1120] border border-slate-800 border-t-2 ${win.accent} rounded p-2.5 space-y-2`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wider ${win.titleColor}`}
                    >
                      {win.title}
                    </span>
                    <span className="text-[10px] font-mono-num text-slate-500">
                      Gold Border = IMP High Priority / Top 2
                    </span>
                  </div>

                  <div className={`grid gap-2 ${win.gridCols}`}>
                    {win.rows.map((s) => {
                      const pp = s.positionalPriority;
                      const isGold = Boolean(pp?.isGoldHighlight);
                      const styles = getTierStyles(pp?.tier ?? 'LOW_PRIORITY');
                      return (
                        <div
                          key={s.symbol}
                          className={`rounded border p-2 bg-[#0F172A] transition-colors space-y-1.5 ${
                            isGold ? 'imp-gold-flash border-2' : 'border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            {...getHoverProps(s.symbol)}
                            onClick={() => {
                              dismissHover();
                              onSelectStock(s.symbol);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                dismissHover();
                                onSelectStock(s.symbol);
                              }
                            }}
                            title="Click header to open full TradingView Option Chart Drawer"
                            className="flex items-center justify-between gap-1 text-[11px] cursor-pointer hover:text-amber-300"
                          >
                            <div className="flex items-center gap-1 min-w-0">
                              {isGold && <Crown className="w-3 h-3 text-amber-400 shrink-0" />}
                              <span className="font-semibold text-slate-100 truncate">
                                {s.symbol}
                              </span>
                              <span
                                className={`font-mono-num text-[10px] font-bold ${
                                  s.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {s.side}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <span
                                className={`font-mono-num text-[10px] font-bold px-1.5 py-0.2 rounded border ${styles.badge}`}
                              >
                                {pp ? `${pp.totalScore}` : '—'}
                              </span>
                              <Maximize2 className="w-3 h-3 text-slate-500 hover:text-sky-300" />
                            </div>
                          </div>

                          <TradingViewOptionChart
                            chart={miniCharts[s.symbol]}
                            stock={s}
                            height={128}
                            compact
                          />

                          <div className="flex items-center justify-between text-[10px] font-mono-num">
                            <span className="text-amber-300 font-semibold">
                              ₹{s.option.ltp.toFixed(1)}
                            </span>
                            <span className="text-slate-400">
                              1H R5:{' '}
                              <span
                                className={
                                  (pp?.rsi5_1hOpt ?? 50) > 70
                                    ? 'text-emerald-400 font-semibold'
                                    : 'text-slate-300'
                                }
                              >
                                {pp ? pp.rsi5_1hOpt.toFixed(0) : '—'}
                              </span>
                            </span>
                            <span className="text-sky-300">
                              {s.liveRoomPoints !== null
                                ? `+${s.liveRoomPoints.toFixed(0)}pt`
                                : '—'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[9.5px] font-mono-num border-t border-slate-800/80 pt-1 gap-1">
                            {(() => {
                              const wt = wallTimingMap[`${s.symbol}:${s.side}`];
                              const canonicalDet =
                                s.firstDetectedAtIst ??
                                pp?.detectedAtIst ??
                                wt?.firstEntryIst ??
                                wt?.windowEntryTimes?.[win.id] ??
                                null;
                              return (
                                <span
                                  className="inline-flex items-center gap-1 text-sky-300 truncate"
                                  title={`Detected at ${canonicalDet ?? '—'} IST`}
                                >
                                  <Clock className="w-2.5 h-2.5 shrink-0 text-sky-400" />
                                  <span>
                                    {canonicalDet
                                      ? `${win.id} ${canonicalDet}`
                                      : `Det —`}
                                  </span>
                                </span>
                              );
                            })()}
                            {pp?.optMoveSinceDetectPct !== null &&
                            pp?.optMoveSinceDetectPct !== undefined ? (
                              <span
                                className={
                                  pp.optMoveSinceDetectPct >= 0
                                    ? 'text-emerald-400 font-semibold'
                                    : 'text-rose-400 font-semibold'
                                }
                              >
                                {pp.optMoveSinceDetectPct >= 0 ? '+' : ''}
                                {pp.optMoveSinceDetectPct.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* 4) Full Positional Priority — ZGL 100-Point Scorecard Table */}
      {sectionMode !== 'WALL_26' && (
        <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display font-semibold text-sm text-slate-100">
                Positional Priority — ZGL Scorecard ({filteredScorecard.length}
                {tierFilter !== 'ALL' ? ` · ${tierFilter === 'STICKY_70' ? 'CE>R1/PE<S1' : tierFilter.replace('_', ' ')}` : ''})
              </h3>
              {tierFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setTierFilter('ALL')}
                  className="px-2 py-0.5 rounded border border-slate-700 bg-[#0B1120] text-[10.5px] font-mono-num text-slate-300 hover:border-sky-500/60 hover:text-white cursor-pointer"
                >
                  Show All ({rankedByPriority.length})
                </button>
              )}
              <span className="text-[11px] text-slate-400">
                Click any row to open Full ATM Option Chart
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Pivot Point Directional Filter (CE > R1 / PE < S1, R2/S2, R3/S3, 7/7 Only) */}
              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
                {(
                  [
                    ['ALL', 'All Pivots'],
                    ['R1_S1', 'CE>R1·PE<S1'],
                    ['R2_S2', 'CE>R2·PE<S2'],
                    ['R3_S3', 'CE>R3·PE<S3'],
                    ['SEVEN_OF_SEVEN', '7/7 Only'],
                  ] as const
                ).map(([pv, lbl]) => (
                  <button
                    key={pv}
                    type="button"
                    onClick={() => setPivotFilter(pv)}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      pivotFilter === pv
                        ? pv === 'SEVEN_OF_SEVEN'
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'bg-emerald-600 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setScorecardSort('SCORE')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    scorecardSort === 'SCORE'
                      ? 'bg-amber-600 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Top Score
                </button>
                <button
                  type="button"
                  onClick={() => setScorecardSort('LATEST_DETECTED')}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    scorecardSort === 'LATEST_DETECTED'
                      ? 'bg-sky-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Latest Detected
                </button>
              </div>

              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5">
                {(['ALL', 'CE', 'PE'] as const).map((sd) => (
                  <button
                    key={sd}
                    type="button"
                    onClick={() => setSideFilter(sd)}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      sideFilter === sd
                        ? sd === 'CE'
                          ? 'bg-emerald-700 text-white font-semibold'
                          : sd === 'PE'
                          ? 'bg-rose-700 text-white font-semibold'
                          : 'bg-slate-700 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sd}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setOrDiscoveryOnly((v) => !v)}
                className={`px-2.5 py-1 rounded border text-[11px] cursor-pointer ${
                  orDiscoveryOnly
                    ? 'border-sky-500/70 bg-sky-950/50 text-sky-200 font-medium'
                    : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
                }`}
              >
                7-Cond OR-Discovery Only
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
                  <th className="py-2 px-2.5 w-12">Rank</th>
                  <th className="py-2 px-2.5">Stock · Gapboard</th>
                  <th className="py-2 px-2.5">Detected (IST)</th>
                  <th className="py-2 px-2.5 text-center">Score / Tier</th>
                  <th className="py-2 px-2.5 text-right">Trend /25</th>
                  <th className="py-2 px-2.5 text-right">Sec 1·3·5·10D /20</th>
                  <th className="py-2 px-2.5 text-right">Vol /15</th>
                  <th className="py-2 px-2.5 text-right">1H Opt R5 /15</th>
                  <th className="py-2 px-2.5 text-right">Fut+OI /10</th>
                  <th className="py-2 px-2.5 text-right">ZGL Room /10</th>
                  <th className="py-2 px-2.5 text-right">Opt Liq /5</th>
                  <th className="py-2 px-2.5">7-Cond Daily Indicators</th>
                  <th className="py-2 px-2.5">Option Contract · Det → Live</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredScorecard.slice(0, 60).map((s) => {
                  const pp = s.positionalPriority!;
                  const styles = getTierStyles(pp.tier);
                  const chk = pp.dailyTrendChecks;
                  return (
                    <tr
                      key={s.symbol}
                      {...getHoverProps(s.symbol)}
                      onClick={() => {
                        dismissHover();
                        onSelectStock(s.symbol);
                      }}
                      className={`hover:bg-slate-800/40 cursor-pointer transition-colors ${
                        pp.isGoldHighlight ? 'bg-amber-950/15' : ''
                      }`}
                    >
                      <td className="py-2 px-2.5 font-mono-num">
                        <div className="flex items-center gap-1 font-semibold text-slate-200">
                          {pp.isGoldHighlight && <Crown className="w-3 h-3 text-amber-400" />}
                          <span>#{pp.rank}</span>
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {pp.overnightHoldReady ? 'HOLD OK' : 'WATCH'}
                        </div>
                      </td>

                      <td className="py-2 px-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-semibold text-slate-100">{s.symbol}</span>
                          <span
                            className={`font-mono-num text-[10.5px] font-bold ${
                              s.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {s.side}
                          </span>
                          {pp.sevenConditionScore === 7 && (
                            <span className="px-1 py-0 rounded border border-amber-300 bg-amber-400/25 text-amber-100 text-[9px] font-mono-num font-bold">
                              ★7/7 TOP
                            </span>
                          )}
                          {s.swingCoil && (
                            <span
                              title={`Pre-Breakout Coil (${s.swingCoil.scoreOf4}/4 from ${s.swingCoil.basisDateIso}) · Trigger ${s.swingCoil.side === 'CE' ? 'SH' : 'SL'} ₹${s.swingCoil.triggerPrice.toFixed(1)} · Vol ${s.swingCoil.vol3ToVol20.toFixed(2)}x${s.swingCoil.triggeredAtIst ? ` · Broke at ${s.swingCoil.triggeredAtIst}` : ''}`}
                              className={`px-1 py-0 rounded border text-[9px] font-mono-num font-bold ${
                                s.swingCoil.triggeredLive
                                  ? 'border-emerald-400/90 bg-emerald-500/25 text-emerald-100'
                                  : s.swingCoil.tier === 'READY_4_OF_4'
                                    ? 'border-sky-400/80 bg-sky-500/20 text-sky-100'
                                    : 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                              }`}
                            >
                              {s.swingCoil.triggeredLive
                                ? `COIL ${s.swingCoil.scoreOf4}/4 · BROKE ${s.swingCoil.side === 'CE' ? 'SH' : 'SL'}`
                                : `COIL ${s.swingCoil.scoreOf4}/4`}
                            </span>
                          )}
                          {(() => {
                            const cb = getCashPivotBadge(s.side, pp.pivotBreakoutZone);
                            const ob = getOptPivotBadge(pp.optionPivotZone);
                            return (
                              <>
                                {cb && (
                                  <span
                                    className={`px-1 py-0 rounded border text-[9px] font-mono-num font-bold ${cb.cls}`}
                                  >
                                    {cb.label}
                                  </span>
                                )}
                                <span
                                  className={`px-1 py-0 rounded border text-[9px] font-mono-num font-bold ${ob.cls}`}
                                >
                                  {ob.label}
                                </span>
                              </>
                            );
                          })()}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono-num">
                          {s.sector} · GB #{s.rankGlobal ?? '—'} ({s.liveChangePct >= 0 ? '+' : ''}
                          {s.liveChangePct.toFixed(1)}%)
                        </div>
                      </td>

                      <td className="py-2 px-2.5 font-mono-num whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-amber-300 font-semibold">
                            {s.firstDetectedAtIst ?? pp.detectedAtIst ?? '—'}
                          </span>
                          {(() => {
                            const fb = getFreshnessBadge(pp.freshnessTag);
                            return fb ? (
                              <span
                                className={`px-1 py-0 rounded border text-[9px] font-semibold ${fb.cls}`}
                              >
                                {fb.label}
                              </span>
                            ) : null;
                          })()}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {pp.minutesSinceDetection !== null
                            ? formatElapsedMins(pp.minutesSinceDetection)
                            : 'Not qualified'}
                          {pp.above70AtIst ? ` · ≥70 ${pp.above70AtIst.slice(0, 5)}` : ''}
                          {pp.highPriorityAtIst && pp.highPriorityAtIst !== pp.above70AtIst
                            ? ` · HP ${pp.highPriorityAtIst.slice(0, 5)}`
                            : ''}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-center font-mono-num">
                        <div className={`text-sm font-bold ${styles.text}`}>
                          {pp.totalScore}
                          {pp.peakScore > pp.totalScore && (
                            <span className="text-[10px] font-normal text-slate-400 ml-1">
                              (Pk {pp.peakScore})
                            </span>
                          )}
                        </div>
                        <span
                          className={`inline-block mt-0.5 px-1.5 py-0.2 rounded border text-[9.5px] font-semibold ${styles.badge}`}
                        >
                          {pp.tierLabel}
                        </span>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-semibold">
                          {pp.breakdown.dailyTrendIndicators.toFixed(0)}/25
                        </div>
                        <div className="text-[10px] text-slate-500">
                          R6:{s.strictConfluence?.rsi6Daily.toFixed(0) ?? '—'}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-semibold">
                          {pp.breakdown.sectorStrengthMultiDay.toFixed(0)}/20
                        </div>
                        <div className="text-[9.5px] text-slate-400 whitespace-nowrap">
                          {pp.sector1dPct.toFixed(1)}/{pp.sector3dPct.toFixed(1)}/
                          {pp.sector5dPct.toFixed(1)}/{pp.sector10dPct.toFixed(1)}%
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-semibold">
                          {pp.breakdown.dailyMultiSessionVolume.toFixed(0)}/15
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {(s.rvolTm20 ?? s.vol60Burst).toFixed(1)}x · {formatShares(s.cashShares)}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-semibold">
                          {pp.breakdown.h1OptionRsi5.toFixed(0)}/15
                        </div>
                        <div
                          className={`text-[10px] ${
                            pp.rsi5_1hOpt > 70 ? 'text-emerald-400 font-semibold' : 'text-slate-400'
                          }`}
                        >
                          RSI(5): {pp.rsi5_1hOpt.toFixed(1)}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-semibold">
                          {pp.breakdown.futuresPriceOiAlignment.toFixed(0)}/10
                        </div>
                        <div className="text-[10px] text-slate-500">
                          OI {s.oiChange1dPct !== null ? `${s.oiChange1dPct >= 0 ? '+' : ''}${s.oiChange1dPct.toFixed(1)}%` : '—'}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-semibold">
                          {pp.breakdown.zglLevelRoom.toFixed(0)}/10
                        </div>
                        <div className="text-[10px] text-amber-300">
                          {s.liveRoomPoints !== null ? `+${s.liveRoomPoints.toFixed(1)}pt` : '—'}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-semibold">
                          {pp.breakdown.optionLiquiditySpread.toFixed(0)}/5
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {s.option.spreadBps}bps
                        </div>
                      </td>

                      <td className="py-2 px-2.5 font-mono-num text-[10px]">
                        <div className="flex flex-wrap gap-1 max-w-[200px]">
                          {(
                            [
                              ['R6', chk.rsi6Aligned],
                              ['SMA20', chk.sma20Aligned],
                              ['SMA200', chk.sma200Aligned],
                              ['ST7,3', chk.supertrendAligned],
                              ['RVOL', chk.rvolAligned],
                              ['SH50k', chk.cashSharesAligned],
                              ['1H-OR5', chk.h1OptRsi5Aligned],
                            ] as const
                          ).map(([lbl, ok]) => (
                            <span
                              key={lbl}
                              className={`px-1 rounded border ${
                                ok
                                  ? 'border-emerald-600/60 bg-emerald-950/40 text-emerald-300'
                                  : 'border-slate-800 bg-[#0B1120] text-slate-500'
                              }`}
                            >
                              {lbl}
                            </span>
                          ))}
                        </div>
                        {pp.tier === 'WAIT' && (
                          <div className="text-[9.5px] text-orange-300 mt-0.5">
                            {pp.dataQualityNote}
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-2.5 font-mono-num">
                        <div className="text-sky-300 font-semibold whitespace-nowrap">
                          ₹{s.option.strike.toLocaleString('en-IN')} {s.option.side}{' '}
                          <span className="text-slate-400 font-normal">({s.option.expiry})</span>
                        </div>
                        <div className="text-[10px] text-slate-300 whitespace-nowrap">
                          Det ₹{(pp.detectedOptionLtp ?? s.option.firstLtp).toFixed(1)} →{' '}
                          <span className="text-amber-300 font-semibold">
                            ₹{s.option.ltp.toFixed(2)}
                          </span>
                          {pp.optMoveSinceDetectPct !== null && (
                            <span
                              className={
                                pp.optMoveSinceDetectPct >= 0
                                  ? ' text-emerald-400 font-semibold'
                                  : ' text-rose-400 font-semibold'
                              }
                            >
                              {' '}
                              ({pp.optMoveSinceDetectPct >= 0 ? '+' : ''}
                              {pp.optMoveSinceDetectPct.toFixed(1)}%)
                            </span>
                          )}{' '}
                          · 1L ₹{s.option.lotValue.toLocaleString('en-IN')}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredScorecard.length === 0 && (
                  <tr>
                    <td colSpan={13} className="py-10 text-center text-slate-400">
                      No F&amp;O stocks match the selected Positional Priority tier or side filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5) Holding & Exit Observation Protocol (Section 6) */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-display font-semibold text-slate-200">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <span>Holding &amp; Exit Observation Protocol (Manual Entry &amp; Exit Only)</span>
          </div>
          <span className="text-[10.5px] font-mono-num text-slate-400">
            No automatic orders · Positional scores measure indicator alignment, not guaranteed profitability.
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-2 text-[11px] text-slate-300">
          {[
            'Do not exit solely because of 1-minute or 5-minute RSI weakness.',
            'Monitor 1H Option RSI(5) momentum, sector reversal, and underlying ZGL S/R.',
            'Review overnight holding suitability between 3:00 PM and 3:15 PM IST.',
            'Continue monitoring the exact recorded option contract during the next session.',
            'Assess expiry, time decay (theta), overnight gap risk, and max acceptable loss.',
          ].map((rule, idx) => (
            <div
              key={idx}
              className="rounded border border-slate-800/90 bg-[#0B1120] p-2 flex items-start gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span className="leading-snug">{rule}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
