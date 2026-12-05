import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  LayoutGrid,
  Loader2,
  Pin,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';

const GAPBOARD_FILTERS_OPEN_KEY = 'fno_gapboard_filters_open_v1';
import type {
  MonthlyRsiFilterConfig,
  PerTfRsiBounds,
  Side,
  StockAnalyticsRow,
  W1W4LiveTimingItem,
  W1W4LiveTimingResponse,
} from '../types/market.js';
import { getEntryTimingCue } from '../utils/w1w4Analyzer.js';
import { useAngelOneOrder } from './AngelOneOrderContext.js';
import { FilterScanActionBar } from './FilterScanActionBar.js';
import {
  createDefaultMonthlyRsiFilter,
  formatMonthlyRsiCrossBadge,
  getMonthlyRsiPoint,
  matchesMonthlyRsiFilter,
  MonthlyRsiFilterCard,
} from './MonthlyRsiFilterCard.js';
import {
  createCeDefaultRsiBounds,
  createDefaultRsiBounds,
  createPeDefaultRsiBounds,
  hasActiveRsiBounds,
  matchesRsiBounds,
  RsiMultiTfGrid,
} from './RsiMultiTfGrid.js';
import { useStockHover } from './StockHoverChart.js';
import { getStockFlashSignal } from '../utils/stockFlashSignal.js';
import {
  GapBoardTableRowsSkeleton,
  GapBoardWallCardsSkeleton,
  SkeletonBar,
} from './ViewSkeletonLoaders.js';

interface GapBoardViewProps {
  stocks: StockAnalyticsRow[];
  specialSessionNaRvol: boolean;
  pinnedSymbols: Set<string>;
  isRefreshing?: boolean;
  onTogglePinSymbol: (symbol: string) => void;
  onSelectStock: (symbol: string) => void;
}

function formatShares(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export const GapBoardView: React.FC<GapBoardViewProps> = ({
  stocks,
  specialSessionNaRvol,
  pinnedSymbols,
  isRefreshing = false,
  onTogglePinSymbol,
  onSelectStock,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const {
    settings: angelSettings,
    placingKey: angelPlacingKey,
    triggerOneClickAtmOrder,
  } = useAngelOneOrder();
  const [depthMode, setDepthMode] = useState<'CORE' | 'TOP20' | 'ALL'>('TOP20');
  const [sortMode, setSortMode] = useState<'GAP_DESC' | 'RVOL_SURGE' | 'ACTIVITY_DESC'>('GAP_DESC');
  const [sideView, setSideView] = useState<'SPLIT' | Side>('SPLIT');
  const [showWallWindows, setShowWallWindows] = useState<boolean>(true);
  const [filtersOpen, setFiltersOpenState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(GAPBOARD_FILTERS_OPEN_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const toggleFiltersOpen = () => {
    setFiltersOpenState((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(GAPBOARD_FILTERS_OPEN_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [minRvol, setMinRvol] = useState<number>(0);
  const [minWeeklyRvol, setMinWeeklyRvol] = useState<number>(0);
  const [minWeeklyRturnover, setMinWeeklyRturnover] = useState<number>(0);
  const [minCashShares, setMinCashShares] = useState<number>(0);
  const [rvolFilterMode, setRvolFilterMode] = useState<'ALL' | 'RISING' | 'LATE_SURGE'>('ALL');
  const [breakoutFilter, setBreakoutFilter] = useState<'ALL' | 'ANY_BO' | '20D' | '5D' | '1D'>('ALL');
  const [positiveFromOpenOnly, setPositiveFromOpenOnly] = useState<boolean>(true);
  const [wallWindowFocus, setWallWindowFocus] = useState<'ALL' | 'W1' | 'W2' | 'W3' | 'W4'>('ALL');
  const [wallTimingMap, setWallTimingMap] = useState<Record<string, W1W4LiveTimingItem>>({});
  const [wallTimingMeta, setWallTimingMeta] = useState<{
    sessionDate: string | null;
    isFallback: boolean;
  }>({ sessionDate: null, isFallback: false });

  useEffect(() => {
    if (!showWallWindows) return;
    let alive = true;
    const fetchTiming = () => {
      if (document.visibilityState === 'hidden') return;
      fetch('/api/w1w4-records/live-timing')
        .then((r) => (r.ok ? r.json() : null))
        .then((res: W1W4LiveTimingResponse | null) => {
          if (alive && res?.bySymbolSide) {
            setWallTimingMap(res.bySymbolSide);
            setWallTimingMeta({
              sessionDate: res.sessionDate ?? res.date ?? null,
              isFallback: Boolean(res.isLatestSessionFallback),
            });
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
  }, [showWallWindows]);
  const [ceRsiBounds, setCeRsiBounds] = useState<PerTfRsiBounds>(() => createCeDefaultRsiBounds());
  const [peRsiBounds, setPeRsiBounds] = useState<PerTfRsiBounds>(() => createPeDefaultRsiBounds());
  const [ceMonthlyRsi, setCeMonthlyRsi] = useState<MonthlyRsiFilterConfig>(() =>
    createDefaultMonthlyRsiFilter('CE')
  );
  const [peMonthlyRsi, setPeMonthlyRsi] = useState<MonthlyRsiFilterConfig>(() =>
    createDefaultMonthlyRsiFilter('PE')
  );
  const [rsiEditSide, setRsiEditSide] = useState<'CE' | 'PE'>('CE');
  const [draftMinRvol, setDraftMinRvol] = useState<number>(0);
  const [draftMinWeeklyRvol, setDraftMinWeeklyRvol] = useState<number>(0);
  const [draftMinWeeklyRturnover, setDraftMinWeeklyRturnover] = useState<number>(0);
  const [draftMinCashShares, setDraftMinCashShares] = useState<number>(0);
  const [draftRvolFilterMode, setDraftRvolFilterMode] = useState<'ALL' | 'RISING' | 'LATE_SURGE'>('ALL');
  const [draftCeRsiBounds, setDraftCeRsiBounds] = useState<PerTfRsiBounds>(() =>
    createCeDefaultRsiBounds()
  );
  const [draftPeRsiBounds, setDraftPeRsiBounds] = useState<PerTfRsiBounds>(() =>
    createPeDefaultRsiBounds()
  );
  const [draftCeMonthlyRsi, setDraftCeMonthlyRsi] = useState<MonthlyRsiFilterConfig>(() =>
    createDefaultMonthlyRsiFilter('CE')
  );
  const [draftPeMonthlyRsi, setDraftPeMonthlyRsi] = useState<MonthlyRsiFilterConfig>(() =>
    createDefaultMonthlyRsiFilter('PE')
  );
  const [lastScannedIst, setLastScannedIst] = useState<string | null>(null);
  const [scanPulse, setScanPulse] = useState<boolean>(false);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  const activeRsiSide: 'CE' | 'PE' =
    sideView === 'CE' ? 'CE' : sideView === 'PE' ? 'PE' : rsiEditSide;

  const hasPendingChanges =
    !autoRefresh &&
    (draftMinRvol !== minRvol ||
      draftMinWeeklyRvol !== minWeeklyRvol ||
      draftMinWeeklyRturnover !== minWeeklyRturnover ||
      draftMinCashShares !== minCashShares ||
      draftRvolFilterMode !== rvolFilterMode ||
      JSON.stringify(draftCeRsiBounds) !== JSON.stringify(ceRsiBounds) ||
      JSON.stringify(draftPeRsiBounds) !== JSON.stringify(peRsiBounds) ||
      JSON.stringify(draftCeMonthlyRsi) !== JSON.stringify(ceMonthlyRsi) ||
      JSON.stringify(draftPeMonthlyRsi) !== JSON.stringify(peMonthlyRsi));

  const updateRvol = (val: number) => {
    const clean = Math.max(0, val);
    setDraftMinRvol(clean);
    if (autoRefresh) setMinRvol(clean);
  };

  const updateWeeklyRvol = (val: number) => {
    const clean = Math.max(0, val);
    setDraftMinWeeklyRvol(clean);
    if (autoRefresh) setMinWeeklyRvol(clean);
  };

  const updateWeeklyRturnover = (val: number) => {
    const clean = Math.max(0, val);
    setDraftMinWeeklyRturnover(clean);
    if (autoRefresh) setMinWeeklyRturnover(clean);
  };

  const updateShares = (val: number) => {
    const clean = Math.max(0, val);
    setDraftMinCashShares(clean);
    if (autoRefresh) setMinCashShares(clean);
  };

  const updateSideRsiBounds = (side: 'CE' | 'PE', next: PerTfRsiBounds) => {
    if (side === 'CE') {
      setDraftCeRsiBounds(next);
      if (autoRefresh) setCeRsiBounds(next);
    } else {
      setDraftPeRsiBounds(next);
      if (autoRefresh) setPeRsiBounds(next);
    }
  };

  const updateSideMonthlyRsi = (side: 'CE' | 'PE', next: MonthlyRsiFilterConfig) => {
    if (side === 'CE') {
      setDraftCeMonthlyRsi(next);
      if (autoRefresh) setCeMonthlyRsi(next);
    } else {
      setDraftPeMonthlyRsi(next);
      if (autoRefresh) setPeMonthlyRsi(next);
    }
  };

  const updateRvolFilterMode = (mode: 'ALL' | 'RISING' | 'LATE_SURGE') => {
    setDraftRvolFilterMode(mode);
    if (autoRefresh) setRvolFilterMode(mode);
  };

  const handleSearchNow = () => {
    setMinRvol(draftMinRvol);
    setMinWeeklyRvol(draftMinWeeklyRvol);
    setMinWeeklyRturnover(draftMinWeeklyRturnover);
    setMinCashShares(draftMinCashShares);
    setRvolFilterMode(draftRvolFilterMode);
    setCeRsiBounds(draftCeRsiBounds);
    setPeRsiBounds(draftPeRsiBounds);
    setCeMonthlyRsi(draftCeMonthlyRsi);
    setPeMonthlyRsi(draftPeMonthlyRsi);
    const ist = new Date(Date.now() + 19800 * 1000).toISOString().slice(11, 19);
    setLastScannedIst(ist);
    setScanPulse(true);
    setTimeout(() => setScanPulse(false), 700);
    resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleResetFilters = () => {
    const defCe = createCeDefaultRsiBounds();
    const defPe = createPeDefaultRsiBounds();
    const defCeM = createDefaultMonthlyRsiFilter('CE');
    const defPeM = createDefaultMonthlyRsiFilter('PE');
    setDraftMinRvol(0);
    setDraftMinWeeklyRvol(0);
    setDraftMinWeeklyRturnover(0);
    setDraftMinCashShares(0);
    setDraftRvolFilterMode('ALL');
    setDraftCeRsiBounds(defCe);
    setDraftPeRsiBounds(defPe);
    setDraftCeMonthlyRsi(defCeM);
    setDraftPeMonthlyRsi(defPeM);
    setMinRvol(0);
    setMinWeeklyRvol(0);
    setMinWeeklyRturnover(0);
    setMinCashShares(0);
    setRvolFilterMode('ALL');
    setBreakoutFilter('ALL');
    setCeRsiBounds(defCe);
    setPeRsiBounds(defPe);
    setCeMonthlyRsi(defCeM);
    setPeMonthlyRsi(defPeM);
  };

  const hasIntradayCustomFilters =
    minRvol > 0 ||
    minWeeklyRvol > 0 ||
    minWeeklyRturnover > 0 ||
    minCashShares > 0 ||
    rvolFilterMode !== 'ALL' ||
    breakoutFilter !== 'ALL' ||
    ceMonthlyRsi.enabled ||
    peMonthlyRsi.enabled ||
    hasActiveRsiBounds(ceRsiBounds, createCeDefaultRsiBounds()) ||
    hasActiveRsiBounds(peRsiBounds, createPeDefaultRsiBounds());

  const matchesBreakoutFilter = (
    s: StockAnalyticsRow,
    mode: 'ALL' | 'ANY_BO' | '20D' | '5D' | '1D'
  ): boolean => {
    if (mode === 'ALL') return true;
    const t = s.positionalBreakoutType;
    if (mode === 'ANY_BO') return t !== 'NONE';
    if (mode === '20D') return t === '20D_HIGH_BREAK' || t === '20D_LOW_BREAK';
    if (mode === '5D') return t === '5D_HIGH_BREAK' || t === '5D_LOW_BREAK';
    if (mode === '1D') return t === '1D_HIGH_BREAK' || t === '1D_LOW_BREAK';
    return true;
  };

  const breakoutCounts = useMemo(() => {
    let anyBo = 0;
    let d20 = 0;
    let d5 = 0;
    let d1 = 0;
    for (const s of stocks) {
      const t = s.positionalBreakoutType;
      if (t !== 'NONE') anyBo += 1;
      if (t === '20D_HIGH_BREAK' || t === '20D_LOW_BREAK') d20 += 1;
      else if (t === '5D_HIGH_BREAK' || t === '5D_LOW_BREAK') d5 += 1;
      else if (t === '1D_HIGH_BREAK' || t === '1D_LOW_BREAK') d1 += 1;
    }
    return { anyBo, d20, d5, d1 };
  }, [stocks]);

  const formatIntradayBreakoutTag = (s: StockAnalyticsRow) => {
    switch (s.positionalBreakoutType) {
      case '20D_HIGH_BREAK':
        return { short: '20D HIGH', tone: 'text-emerald-300 font-semibold' };
      case '20D_LOW_BREAK':
        return { short: '20D LOW', tone: 'text-rose-300 font-semibold' };
      case '5D_HIGH_BREAK':
        return { short: '5D HIGH', tone: 'text-cyan-300 font-semibold' };
      case '5D_LOW_BREAK':
        return { short: '5D LOW', tone: 'text-rose-300 font-semibold' };
      case '1D_HIGH_BREAK':
        return { short: '1D HIGH', tone: 'text-sky-300 font-medium' };
      case '1D_LOW_BREAK':
        return { short: '1D LOW', tone: 'text-amber-300 font-medium' };
      case 'DARK_LVL_BREAK':
        return { short: 'LVL BRK', tone: 'text-purple-300 font-medium' };
      case 'MA_CROSS_BREAK':
        return { short: 'MA X', tone: 'text-sky-300' };
      default:
        return null;
    }
  };

  const isPositiveFromOpen = (s: StockAnalyticsRow) =>
    s.side === 'CE' ? s.ltp > s.openPrice : s.ltp < s.openPrice;

  const filteredGapStocks = useMemo(() => {
    return stocks.filter((s) => {
      if (positiveFromOpenOnly && !isPositiveFromOpen(s)) return false;
      if (!matchesBreakoutFilter(s, breakoutFilter)) return false;
      if (s.cashShares < minCashShares) return false;
      if (minRvol > 0) {
        const rv = specialSessionNaRvol ? s.vol60Burst : (s.rvolTm20 ?? 0);
        if (rv < minRvol) return false;
      }
      if (minWeeklyRvol > 0 && (s.weeklyRvol ?? 0) < minWeeklyRvol) return false;
      if (minWeeklyRturnover > 0 && (s.weeklyRturnover ?? 0) < minWeeklyRturnover) return false;
      if (
        rvolFilterMode === 'RISING' &&
        s.rvolTrend !== 'SURGING' &&
        s.rvolTrend !== 'RISING' &&
        !s.lateStartSurge
      ) {
        return false;
      }
      if (rvolFilterMode === 'LATE_SURGE' && !s.lateStartSurge) {
        return false;
      }
      const sideBounds = s.side === 'CE' ? ceRsiBounds : peRsiBounds;
      if (!matchesRsiBounds(s, sideBounds)) return false;
      const sideMonthly = s.side === 'CE' ? ceMonthlyRsi : peMonthlyRsi;
      if (!matchesMonthlyRsiFilter(s, sideMonthly, s.side)) return false;
      return true;
    });
  }, [
    stocks,
    positiveFromOpenOnly,
    breakoutFilter,
    minRvol,
    minWeeklyRvol,
    minWeeklyRturnover,
    minCashShares,
    rvolFilterMode,
    ceRsiBounds,
    peRsiBounds,
    ceMonthlyRsi,
    peMonthlyRsi,
    specialSessionNaRvol,
  ]);

  const maxRank = depthMode === 'CORE' ? 10 : depthMode === 'TOP20' ? 20 : 250;

  const sortByRvolSurge = (a: StockAnalyticsRow, b: StockAnalyticsRow) => {
    const la = a.lateStartSurge ? 1 : 0;
    const lb = b.lateStartSurge ? 1 : 0;
    if (lb !== la) return lb - la;
    const ta = a.rvolTrend === 'SURGING' ? 2 : a.rvolTrend === 'RISING' ? 1 : 0;
    const tb = b.rvolTrend === 'SURGING' ? 2 : b.rvolTrend === 'RISING' ? 1 : 0;
    if (tb !== ta) return tb - ta;
    if (b.rvolAcceleration !== a.rvolAcceleration) return b.rvolAcceleration - a.rvolAcceleration;
    return Math.abs(b.liveChangePct) - Math.abs(a.liveChangePct);
  };

  const ceRows = useMemo(() => {
    const base = filteredGapStocks.filter((s) => s.side === 'CE');
    if (sortMode === 'RVOL_SURGE') {
      const sorted = [...base].sort(sortByRvolSurge);
      return depthMode === 'ALL' ? sorted : sorted.slice(0, maxRank);
    }
    if (sortMode === 'GAP_DESC') {
      const sorted = [...base].sort((a, b) => b.liveChangePct - a.liveChangePct);
      return depthMode === 'ALL' ? sorted : sorted.slice(0, maxRank);
    }
    const sorted = [...base].sort((a, b) => b.activityScore - a.activityScore);
    return depthMode === 'ALL' ? sorted : sorted.slice(0, maxRank);
  }, [filteredGapStocks, maxRank, depthMode, sortMode]);

  const peRows = useMemo(() => {
    const base = filteredGapStocks.filter((s) => s.side === 'PE');
    if (sortMode === 'RVOL_SURGE') {
      const sorted = [...base].sort(sortByRvolSurge);
      return depthMode === 'ALL' ? sorted : sorted.slice(0, maxRank);
    }
    if (sortMode === 'GAP_DESC') {
      const sorted = [...base].sort((a, b) => a.liveChangePct - b.liveChangePct);
      return depthMode === 'ALL' ? sorted : sorted.slice(0, maxRank);
    }
    const sorted = [...base].sort((a, b) => b.activityScore - a.activityScore);
    return depthMode === 'ALL' ? sorted : sorted.slice(0, maxRank);
  }, [filteredGapStocks, maxRank, depthMode, sortMode]);

  // Architecture v1.0 Windows 1-3 (12 global activity leaders) + Window 4 (8 additional ROOM candidates)
  // Strictly positive from Open in trade direction (CE: LTP > Open, PE: LTP < Open)
  const wallSeats = useMemo(() => {
    const coreCandidates = stocks
      .filter((s) => (s.priority === 'CORE' || s.priority === 'RESERVE') && isPositiveFromOpen(s))
      .sort((a, b) => {
        const pa = a.priority === 'CORE' ? 0 : 1;
        const pb = b.priority === 'CORE' ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return b.activityScore - a.activityScore;
      });

    const w123 = coreCandidates.slice(0, 12);
    const shownSyms = new Set(w123.map((r) => r.symbol));

    const w4 = stocks
      .filter(
        (s) =>
          !shownSyms.has(s.symbol) &&
          (s.priority === 'CORE' || s.priority === 'RESERVE') &&
          isPositiveFromOpen(s) &&
          s.roomStatus === 'ROOM_AVAILABLE' &&
          (s.liveRoomPoints ?? 0) > 0
      )
      .sort((a, b) => {
        const pa = a.priority === 'CORE' ? 0 : 1;
        const pb = b.priority === 'CORE' ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return (b.liveRoomPct ?? 0) - (a.liveRoomPct ?? 0);
      })
      .slice(0, 8);

    return {
      w1: w123.slice(0, 4),
      w2: w123.slice(4, 8),
      w3: w123.slice(8, 12),
      w4,
    };
  }, [stocks]);

  const summaryStats = useMemo(() => {
    const core = stocks.filter((s) => s.priority === 'CORE');
    const roomValid = core.filter(
      (s) => s.roomStatus === 'ROOM_AVAILABLE' && (s.liveRoomPoints ?? 0) >= s.minRoomRequired
    ).length;
    const earlyEntry = stocks.filter((s) => s.roomAlertStage === 'EARLY_ENTRY').length;
    const rolledNext = stocks.filter((s) => s.roomAlertStage === 'NEXT_LEVEL_ROLLOVER').length;
    const hit2k = core.filter((s) => s.option.reached2kLtp).length;
    const risingRvolCount = stocks.filter(
      (s) => s.rvolTrend === 'SURGING' || s.rvolTrend === 'RISING'
    ).length;
    const lateSurgeCount = stocks.filter((s) => s.lateStartSurge).length;
    return {
      coreCount: core.length,
      roomValid,
      earlyEntry,
      rolledNext,
      hit2k,
      risingRvolCount,
      lateSurgeCount,
    };
  }, [stocks]);

  const handleUnlockAllRsiForSide = (side: Side) => {
    const wide = createDefaultRsiBounds();
    const defM = createDefaultMonthlyRsiFilter(side);
    setDraftMinRvol(0);
    setDraftMinWeeklyRvol(0);
    setDraftMinWeeklyRturnover(0);
    setDraftMinCashShares(0);
    setDraftRvolFilterMode('ALL');
    setMinRvol(0);
    setMinWeeklyRvol(0);
    setMinWeeklyRturnover(0);
    setMinCashShares(0);
    setRvolFilterMode('ALL');
    setBreakoutFilter('ALL');
    if (side === 'CE') {
      setDraftCeRsiBounds(wide);
      setCeRsiBounds(wide);
      setDraftCeMonthlyRsi(defM);
      setCeMonthlyRsi(defM);
    } else {
      setDraftPeRsiBounds(wide);
      setPeRsiBounds(wide);
      setDraftPeMonthlyRsi(defM);
      setPeMonthlyRsi(defM);
    }
  };

  const renderSideTable = (title: string, side: Side, rows: StockAnalyticsRow[]) => {
    const isCe = side === 'CE';
    const rawSideTotal = stocks.filter((s) => s.side === side).length;
    const hiddenByFilterCount = Math.max(0, rawSideTotal - filteredGapStocks.filter((s) => s.side === side).length);

    return (
      <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden flex flex-col">
        <div className="px-3.5 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-[#131C2E]">
          <div className="flex items-center gap-2">
            {isCe ? (
              <ArrowUpRight className="w-4 h-4 text-emerald-400" />
            ) : (
              <ArrowDownRight className="w-4 h-4 text-rose-400" />
            )}
            <h2 className="font-display font-semibold text-sm text-slate-100">{title}</h2>
            <span className="text-xs font-mono-num text-slate-400">
              {rows.length} rows
            </span>
            {hiddenByFilterCount > 0 && (
              <button
                type="button"
                onClick={() => handleUnlockAllRsiForSide(side)}
                title="Show stocks hidden by current MTF RSI / RVOL filters (e.g. 1m pullback)"
                className="text-[11px] font-mono-num text-amber-300 hover:text-amber-200 underline underline-offset-2 cursor-pointer whitespace-nowrap"
              >
                +{hiddenByFilterCount} filtered by RSI/RVOL · Show All
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] font-mono-num text-slate-400">
            <span className="inline-flex items-center gap-1 text-purple-300">
              <span className="w-1.5 h-1.5 rounded-full bg-purple-500 ring-1 ring-purple-200/80" />
              Dark Purple: Level + R10 Cross
            </span>
            <span className="inline-flex items-center gap-1 text-purple-200/90">
              <span className="w-1.5 h-1.5 rounded-full bg-purple-300" />
              Light Purple: Level Open
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              Amber: 15m R10&gt;70
            </span>
          </div>
        </div>

        {!isRefreshing && rows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 space-y-2.5">
            <div>
              {hiddenByFilterCount > 0
                ? `${hiddenByFilterCount} ${side} stock${hiddenByFilterCount === 1 ? '' : 's'} exist in this view, hidden by active MTF RSI / RVOL filters.`
                : `No ${side} candidates match current search or sector filter.`}
            </div>
            {hiddenByFilterCount > 0 && (
              <button
                type="button"
                onClick={() => handleUnlockAllRsiForSide(side)}
                className="px-3 py-1 rounded border border-sky-600/60 bg-sky-950/40 text-sky-200 hover:bg-sky-950/60 text-xs font-medium cursor-pointer"
              >
                Show All {rawSideTotal} {side} Stocks (0–100 RSI)
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto" aria-busy={isRefreshing}>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]/60">
                  <th className="py-2 px-2.5 w-10">#</th>
                  <th className="py-2 px-2.5">Stock · Tier</th>
                  <th className="py-2 px-2.5 text-right">Cash / Move</th>
                  <th className="py-2 px-2.5 text-right">Shares · RVOL</th>
                  <th className="py-2 px-2.5 text-right">OI Δ% · Deliv%</th>
                  <th className="py-2 px-2.5">Level Guy Room</th>
                  <th className="py-2 px-2.5">ATM Strike · Opt Price &amp; Val</th>
                  <th className="py-2 px-2.5 text-right">1-Lot Hyp. P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {isRefreshing ? (
                  <GapBoardTableRowsSkeleton
                    rowCount={rows.length > 0 ? rows.length : 10}
                    side={side}
                  />
                ) : (
                  rows.map((r, idx) => {
                  const roomPctFill = Math.max(0, Math.min(100, r.roomConsumedPct ?? 0));
                  const roomLeftPct = Math.max(0, 100 - roomPctFill);
                  const isCore = r.priority === 'CORE';
                  const validRoom =
                    r.roomStatus === 'ROOM_AVAILABLE' &&
                    (r.liveRoomPoints ?? 0) >= r.minRoomRequired;
                  const stage = r.roomAlertStage ?? 'THIN_OR_NONE';
                  const flash = getStockFlashSignal(r);

                  return (
                    <tr
                      key={r.symbol}
                      {...getHoverProps(r.symbol)}
                      onClick={() => {
                        dismissHover();
                        onSelectStock(r.symbol);
                      }}
                      className={`hover:bg-slate-800/40 transition-colors cursor-pointer ${flash.rowClass}`}
                    >
                      <td className="py-2 px-2.5 font-mono-num">
                        <div className="font-semibold text-slate-200">
                          {idx + 1}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {isCore ? 'CORE' : r.priority === 'RESERVE' ? 'RES' : 'G-BD'}
                        </div>
                      </td>

                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePinSymbol(r.symbol);
                            }}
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
                          <span className={`font-semibold ${flash.symbolClass}`}>
                            {r.symbol}
                          </span>
                          <span
                            className={`text-[10px] font-mono-num font-semibold ${
                              r.pinchHold === 'PINCH' ? 'text-sky-400' : 'text-amber-400'
                            }`}
                          >
                            {r.pinchHold}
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
                        <div className="text-[11px] text-slate-400 pl-5 flex items-center gap-1.5 flex-wrap">
                          <span>
                            {r.tier} · {r.sector}
                          </span>
                          {(() => {
                            const bo = formatIntradayBreakoutTag(r);
                            if (!bo) return null;
                            return (
                              <span
                                title={r.positionalBreakoutLabel}
                                className={`font-mono-num text-[10px] ${bo.tone}`}
                              >
                                · {bo.short}
                                {r.positionalBreakoutConfirmed ? ' ✓' : ''}
                              </span>
                            );
                          })()}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-medium">₹{r.ltp.toFixed(2)}</div>
                        <div className={r.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          {r.liveChangePct >= 0 ? '+' : ''}
                          {r.liveChangePct.toFixed(2)}%
                        </div>
                        {r.lateStartSurge && (
                          <div className="text-[9.5px] text-amber-300/90">
                            Gap {r.gapPct >= 0 ? '+' : ''}
                            {r.gapPct.toFixed(1)}%
                          </div>
                        )}
                      </td>

                      <td
                        className="py-2 px-2.5 text-right font-mono-num"
                        title={r.rvolSurgeNote}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          {r.lateStartSurge && (
                            <span className="text-[9.5px] font-semibold tracking-tight text-amber-300">
                              LATE SURGE
                            </span>
                          )}
                          <span className="text-slate-200">{formatShares(r.cashShares)}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          TM {r.rvolTm20 !== null ? `${r.rvolTm20.toFixed(1)}x` : 'N/A'} ·{' '}
                          <span
                            className={
                              r.rvolTrend === 'SURGING'
                                ? 'text-emerald-400 font-semibold'
                                : r.rvolTrend === 'RISING'
                                ? 'text-sky-300 font-medium'
                                : r.rvolTrend === 'FADING'
                                ? 'text-rose-400/80'
                                : 'text-slate-400'
                            }
                          >
                            {r.rvolTrend === 'SURGING' || r.rvolTrend === 'RISING' ? '↑ ' : ''}
                            5m {r.rvolAcceleration.toFixed(1)}x
                            {r.rvolRisingBars >= 2 ? ` (${r.rvolRisingBars}b)` : ''}
                          </span>
                        </div>
                        {(() => {
                          const mPeriod = (side === 'CE' ? ceMonthlyRsi : peMonthlyRsi).period;
                          const mPt = getMonthlyRsiPoint(r, mPeriod);
                          const mBadge = formatMonthlyRsiCrossBadge(r, mPeriod);
                          return (
                            <div className="text-[10px] text-slate-400 flex items-center justify-end gap-1.5">
                              <span
                                className={
                                  (r.weeklyRvol ?? 0) >= 1.5
                                    ? 'text-sky-300 font-medium'
                                    : 'text-slate-500'
                                }
                              >
                                W-RV {(r.weeklyRvol ?? 1).toFixed(1)}x
                              </span>
                              {mBadge ? (
                                <span className={mBadge.toneClass}>{mBadge.label}</span>
                              ) : mPt ? (
                                <span className="text-purple-300/80">
                                  1M({mPeriod}) {mPt.current.toFixed(0)}
                                </span>
                              ) : null}
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div
                          className={
                            (r.oiChange1dPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          OI{' '}
                          {r.oiChange1dPct !== null
                            ? `${r.oiChange1dPct >= 0 ? '+' : ''}${r.oiChange1dPct.toFixed(1)}%`
                            : '—'}
                        </div>
                        <div className="text-[11px] text-amber-300">
                          Deliv {r.deliveryPct !== null ? `${r.deliveryPct.toFixed(1)}%` : '—'}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 min-w-[185px]" title={r.roomNote}>
                        {r.cashTarget !== null ? (
                          <div>
                            <div className="flex items-center justify-between gap-1.5 text-[11px] font-mono-num">
                              <span
                                className={
                                  stage === 'NEXT_LEVEL_ROLLOVER'
                                    ? 'text-cyan-300 font-semibold'
                                    : stage === 'EARLY_ENTRY'
                                    ? 'text-emerald-300 font-semibold'
                                    : stage === 'APPROACHING_TARGET' || stage === 'PULLBACK_RETEST'
                                    ? 'text-amber-300 font-medium'
                                    : r.roomStatus === 'TARGET_TOUCHED'
                                    ? 'text-slate-400 font-medium'
                                    : validRoom
                                    ? 'text-slate-200'
                                    : 'text-amber-400'
                                }
                              >
                                {stage === 'NEXT_LEVEL_ROLLOVER'
                                  ? 'ROLLED '
                                  : stage === 'EARLY_ENTRY'
                                  ? 'EARLY '
                                  : stage === 'APPROACHING_TARGET'
                                  ? 'NEAR '
                                  : stage === 'PULLBACK_RETEST'
                                  ? 'RETRACE '
                                  : ''}
                                {r.targetSource} ₹{r.cashTarget.toFixed(1)}
                              </span>
                              <span
                                className={
                                  stage === 'EARLY_ENTRY' || stage === 'NEXT_LEVEL_ROLLOVER'
                                    ? 'text-emerald-400 font-semibold'
                                    : stage === 'APPROACHING_TARGET' || stage === 'PULLBACK_RETEST'
                                    ? 'text-amber-300'
                                    : 'text-slate-400'
                                }
                              >
                                {r.roomStatus === 'TARGET_TOUCHED'
                                  ? 'FINAL HIT'
                                  : `+${r.liveRoomPoints?.toFixed(1)}pt (${r.liveRoomPct?.toFixed(2)}%)`}
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full transition-all ${
                                  stage === 'NEXT_LEVEL_ROLLOVER'
                                    ? 'bg-cyan-400'
                                    : stage === 'EARLY_ENTRY'
                                    ? 'bg-emerald-500'
                                    : stage === 'APPROACHING_TARGET'
                                    ? 'bg-amber-400'
                                    : stage === 'PULLBACK_RETEST'
                                    ? 'bg-amber-600/70'
                                    : r.roomStatus === 'TARGET_TOUCHED'
                                    ? 'bg-slate-500'
                                    : 'bg-sky-500'
                                }`}
                                style={{ width: `${roomPctFill}%` }}
                              />
                            </div>
                            <div className="mt-0.5 flex items-center justify-between text-[9.5px] font-mono-num text-slate-400">
                              <span>
                                {stage === 'PULLBACK_RETEST'
                                  ? r.clearedLevelPrice !== null
                                    ? `Swept ₹${r.clearedLevelPrice.toFixed(1)} · Bounce`
                                    : `Retrace vs Open ₹${r.openPrice.toFixed(0)}`
                                  : stage === 'NEXT_LEVEL_ROLLOVER' && r.clearedLevelPrice !== null
                                  ? `Cleared ₹${r.clearedLevelPrice.toFixed(1)}`
                                  : r.roomStatus === 'TARGET_TOUCHED'
                                  ? 'No higher pre-marked lvl'
                                  : `${roomLeftPct}% room left`}
                              </span>
                              {r.nextCashTarget !== null && r.roomStatus === 'ROOM_AVAILABLE' && (
                                <span className="text-slate-500">
                                  Next {r.nextTargetSource} ₹{r.nextCashTarget.toFixed(0)}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500">NO_PREMARKED_LEVEL</span>
                        )}
                      </td>

                      <td className="py-2 px-2.5 font-mono-num">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-sky-300">
                                ₹{r.option.strike.toLocaleString('en-IN')} {r.option.side}
                              </span>
                              <span className="font-semibold text-amber-300">
                                @ ₹{r.option.ltp.toFixed(2)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-300 truncate max-w-[175px]">
                              1-Lot ₹
                              {(
                                r.option.lotValue ?? Math.round(r.option.ltp * r.lotSize)
                              ).toLocaleString('en-IN')}{' '}
                              <span className="text-slate-500">
                                · Lot {r.lotSize}
                              </span>
                            </div>
                          </div>
                          {(() => {
                            const orderKey = `${r.symbol}:${r.option.side}:BUY`;
                            const isPlacing = angelPlacingKey === orderKey;
                            return (
                              <button
                                type="button"
                                disabled={isPlacing}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void triggerOneClickAtmOrder(r, {
                                    side: r.option.side,
                                    transactionType: 'BUY',
                                  });
                                }}
                                title={`Angel One 1-Click BUY ATM ₹${r.option.strike} ${r.option.side} · ${angelSettings.lots}L ${
                                  angelSettings.productType === 'INTRADAY' ? 'MIS' : 'NRML'
                                } ${angelSettings.orderType}${angelSettings.dryRun ? ' (Dry-Run)' : ''}`}
                                className={`h-7 px-2 rounded border text-[10.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                                  side === 'CE'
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
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div
                          className={`font-semibold ${
                            r.option.hypotheticalPnlLtp >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {r.option.hypotheticalPnlLtp >= 0 ? '+' : ''}₹
                          {r.option.hypotheticalPnlLtp.toLocaleString('en-IN')}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          <span className={r.option.reached2kLtp ? 'text-emerald-400' : ''}>2k</span>
                          {' / '}
                          <span className={r.option.reached3kLtp ? 'text-emerald-400' : ''}>3k</span>
                          {' / '}
                          <span className={r.option.reached4kLtp ? 'text-emerald-400' : ''}>4k</span>
                        </div>
                      </td>
                    </tr>
                  );
                })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="p-4 space-y-4">
      {/* Top KPI & Control Strip */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <div>
            <div className="text-[11px] text-slate-400">CORE Shortlist</div>
            <div className="font-mono-num text-base font-semibold text-slate-100">
              {isRefreshing ? (
                <SkeletonBar className="h-4 w-20" />
              ) : (
                <>
                  {summaryStats.coreCount}{' '}
                  <span className="text-xs font-normal text-slate-400">/ 20 max</span>
                </>
              )}
            </div>
          </div>
          <div className="border-l border-slate-800 pl-5">
            <div className="text-[11px] text-slate-400">Valid Cash Room</div>
            <div className="font-mono-num text-base font-semibold text-sky-400">
              {isRefreshing ? <SkeletonBar className="h-4 w-10" /> : summaryStats.roomValid}
            </div>
          </div>
          <div className="border-l border-slate-800 pl-5">
            <div className="text-[11px] text-slate-400">Early / Rolled Room</div>
            <div className="font-mono-num text-base font-semibold text-emerald-400">
              {isRefreshing ? (
                <SkeletonBar className="h-4 w-24" />
              ) : (
                <>
                  {summaryStats.earlyEntry}{' '}
                  <span className="text-xs font-medium text-cyan-300">
                    / {summaryStats.rolledNext} rolled
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="border-l border-slate-800 pl-5">
            <div className="text-[11px] text-slate-400">Hyp. +₹2k/Lot Hit</div>
            <div className="font-mono-num text-base font-semibold text-amber-300">
              {isRefreshing ? <SkeletonBar className="h-4 w-10" /> : summaryStats.hit2k}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const nextMode = rvolFilterMode === 'LATE_SURGE' ? 'ALL' : 'LATE_SURGE';
              setDraftRvolFilterMode(nextMode);
              setRvolFilterMode(nextMode);
              if (nextMode === 'LATE_SURGE') setSortMode('RVOL_SURGE');
            }}
            title="Click to filter Late-Start RVOL Surges (e.g. flat open → mid-session volume ramp)"
            className="border-l border-slate-800 pl-5 text-left cursor-pointer group"
          >
            <div className="text-[11px] text-slate-400 group-hover:text-amber-300 transition-colors">
              Rising RVOL / Late Surges
            </div>
            <div className="font-mono-num text-base font-semibold text-emerald-400">
              {isRefreshing ? (
                <SkeletonBar className="h-4 w-20" />
              ) : (
                <>
                  {summaryStats.risingRvolCount}{' '}
                  <span className="text-xs font-medium text-amber-300">
                    / {summaryStats.lateSurgeCount} late
                  </span>
                </>
              )}
            </div>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Intraday 20D / 5D / 1D Breakout Filter Strip */}
          <div className="inline-flex items-center rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs font-mono-num">
            <span className="px-2 text-[11px] text-slate-500 select-none whitespace-nowrap font-sans">
              Breakout
            </span>
            {(
              [
                ['ALL', 'All'],
                ['ANY_BO', `Any (${breakoutCounts.anyBo})`],
                ['20D', `20D (${breakoutCounts.d20})`],
                ['5D', `5D (${breakoutCounts.d5})`],
                ['1D', `1D (${breakoutCounts.d1})`],
              ] as const
            ).map(([mode, lbl]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setBreakoutFilter(mode)}
                title={
                  mode === '20D'
                    ? '20-Day High Breakout (CE) / 20-Day Low Breakdown (PE)'
                    : mode === '5D'
                    ? '5-Day High Breakout (CE) / 5-Day Low Breakdown (PE)'
                    : mode === '1D'
                    ? '1-Day Previous Day High (PDH) / Low (PDL) Breakout'
                    : mode === 'ANY_BO'
                    ? 'Any 20D, 5D, 1D, Level, or MA Breakout'
                    : 'Show all stocks regardless of breakout status'
                }
                className={`px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                  breakoutFilter === mode
                    ? mode === '20D'
                      ? 'bg-emerald-700 text-white font-semibold'
                      : mode === '5D'
                      ? 'bg-cyan-700 text-white font-semibold'
                      : mode === '1D'
                      ? 'bg-sky-700 text-white font-semibold'
                      : 'bg-slate-700 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            <span className="px-2 text-[11px] text-slate-500 select-none whitespace-nowrap">
              Sort
            </span>
            <button
              type="button"
              onClick={() => setSortMode('GAP_DESC')}
              title="Sort by largest Gap / Live % move first (highest to lowest)"
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                sortMode === 'GAP_DESC' ? 'bg-sky-700 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Gap %
            </button>
            <button
              type="button"
              onClick={() => setSortMode('RVOL_SURGE')}
              title="Sort by strongest RVOL surge & late-start acceleration first (highest to lowest)"
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                sortMode === 'RVOL_SURGE' ? 'bg-emerald-700 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              RVOL Surge
            </button>
            <button
              type="button"
              onClick={() => setSortMode('ACTIVITY_DESC')}
              title="Sort by highest overall Activity Score first (highest to lowest)"
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                sortMode === 'ACTIVITY_DESC' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Activity
            </button>
          </div>

          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setDepthMode('CORE')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                depthMode === 'CORE' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400'
              }`}
            >
              Top 10
            </button>
            <button
              type="button"
              onClick={() => setDepthMode('TOP20')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                depthMode === 'TOP20' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400'
              }`}
            >
              Top 20
            </button>
            <button
              type="button"
              onClick={() => setDepthMode('ALL')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                depthMode === 'ALL' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400'
              }`}
            >
              All
            </button>
          </div>

          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            {(['SPLIT', 'CE', 'PE'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setSideView(m)}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                  sideView === m ? 'bg-slate-800 text-white font-medium' : 'text-slate-400'
                }`}
              >
                {m === 'SPLIT' ? 'CE | PE' : `${m} Only`}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPositiveFromOpenOnly((v) => !v)}
            title="Show only stocks moving in their trade direction from 09:15 Open (CE: LTP > Open, PE: LTP < Open)"
            className={`px-2.5 py-1.5 rounded border text-xs font-mono-num flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              positiveFromOpenOnly
                ? 'border-emerald-600/70 bg-emerald-950/40 text-emerald-200 font-semibold'
                : 'border-slate-800 bg-[#0B1120] text-slate-400'
            }`}
          >
            <span>{positiveFromOpenOnly ? 'From Open +Only' : 'All (Incl. Fades)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowWallWindows((v) => !v)}
            className={`px-2.5 py-1.5 rounded border text-xs flex items-center gap-1.5 cursor-pointer ${
              showWallWindows
                ? 'border-sky-600/60 bg-sky-950/40 text-sky-200'
                : 'border-slate-800 bg-[#0B1120] text-slate-400'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>W1–W4 Wall</span>
          </button>
        </div>
      </div>

      {/* Collapsible Intraday RVOL, Cash Shares & All-TF Visible RSI (collapsed by default so CE/PE tables appear near top) */}
      <div className="bg-[#0F172A] border border-slate-800 rounded text-xs">
        <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleFiltersOpen}
            aria-expanded={filtersOpen}
            className="flex items-center gap-2 text-left cursor-pointer group"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="font-display font-semibold text-slate-200 group-hover:text-white">
              Gap Board Filters (RVOL · Weekly RVOL · MTF RSI · Monthly RSI)
            </span>
            <span className="font-mono-num text-[11px] text-slate-400">
              · {filteredGapStocks.length}/{stocks.length} matching
            </span>
            {hasIntradayCustomFilters && (
              <span className="font-mono-num text-[10.5px] font-semibold text-sky-300 border-l border-slate-700 pl-2">
                Custom Active
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 group-hover:text-slate-200 ml-1">
              {filtersOpen ? (
                <>
                  <span>Hide</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  <span>Open Filters</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </span>
          </button>

          {hasIntradayCustomFilters && !filtersOpen && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-2 py-0.5 rounded border border-slate-700 bg-[#0B1120] text-slate-300 hover:text-white flex items-center gap-1 text-[11px] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {filtersOpen && (
          <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 space-y-2.5">
        <div className="flex flex-wrap items-center gap-4">
          <span className="font-display font-semibold text-slate-200">
            Intraday RVOL &amp; Cash Shares:
          </span>

          <label className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400">Min RVOL</span>
            <input
              type="number"
              step="0.1"
              min="0"
              max="20"
              value={draftMinRvol}
              onFocus={(e) => e.target.select()}
              onChange={(e) => updateRvol(Number(e.target.value) || 0)}
              className="w-16 h-7 px-2 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-slate-100"
            />
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-[11px] text-sky-400 font-medium">Min W-RVOL</span>
            <input
              type="number"
              step="0.1"
              min="0"
              max="20"
              value={draftMinWeeklyRvol}
              onFocus={(e) => e.target.select()}
              onChange={(e) => updateWeeklyRvol(Number(e.target.value) || 0)}
              className="w-16 h-7 px-2 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-slate-100"
            />
          </label>

          <div className="flex items-center gap-1">
            {[0, 1.2, 1.5, 2, 3].map((v) => (
              <button
                key={`gb-wrv-${v}`}
                type="button"
                onClick={() => updateWeeklyRvol(v)}
                className={`px-1.5 py-1 rounded text-[10px] font-mono-num border cursor-pointer ${
                  draftMinWeeklyRvol === v
                    ? 'border-sky-600/70 bg-sky-950/50 text-sky-200'
                    : 'border-slate-800 bg-[#0B1120] text-slate-400'
                }`}
              >
                {v === 0 ? 'Off' : `${v}x`}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-1.5">
            <span className="text-[11px] text-amber-300 font-medium">Min W-RTurn</span>
            <input
              type="number"
              step="0.1"
              min="0"
              max="20"
              value={draftMinWeeklyRturnover}
              onFocus={(e) => e.target.select()}
              onChange={(e) => updateWeeklyRturnover(Number(e.target.value) || 0)}
              className="w-16 h-7 px-2 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-slate-100"
            />
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400">Min Shares</span>
            <input
              type="number"
              step="5000"
              min="0"
              value={draftMinCashShares}
              onFocus={(e) => e.target.select()}
              onChange={(e) => updateShares(Number(e.target.value) || 0)}
              className="w-24 h-7 px-2 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-slate-100"
            />
          </label>

          <div className="flex items-center gap-1">
            {[0, 50000, 100000, 250000].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => updateShares(v)}
                className={`px-2 py-1 rounded text-[10px] font-mono-num border cursor-pointer ${
                  draftMinCashShares === v
                    ? 'border-sky-600/70 bg-sky-950/50 text-sky-200'
                    : 'border-slate-800 bg-[#0B1120] text-slate-400'
                }`}
              >
                {v === 0 ? 'All' : `${v / 1000}k`}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px]">
            {(
              [
                ['ALL', 'All Vol'],
                ['RISING', 'Rising RVOL ↑'],
                ['LATE_SURGE', 'Late Surge'],
              ] as const
            ).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  updateRvolFilterMode(m);
                  if (m !== 'ALL' && autoRefresh) setSortMode('RVOL_SURGE');
                }}
                className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                  draftRvolFilterMode === m
                    ? m === 'LATE_SURGE'
                      ? 'bg-amber-600/80 text-white font-medium'
                      : m === 'RISING'
                      ? 'bg-emerald-700 text-white font-medium'
                      : 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {hasIntradayCustomFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-auto px-2.5 py-1 rounded border border-slate-700 bg-[#0B1120] text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset ({filteredGapStocks.length})</span>
            </button>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setRsiEditSide('CE')}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                  activeRsiSide === 'CE'
                    ? 'bg-emerald-800/80 text-emerald-100 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                CE RSI (40–100) · {filteredGapStocks.filter((s) => s.side === 'CE').length}
              </button>
              <button
                type="button"
                onClick={() => setRsiEditSide('PE')}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                  activeRsiSide === 'PE'
                    ? 'bg-rose-800/80 text-rose-100 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                PE RSI (60–0) · {filteredGapStocks.filter((s) => s.side === 'PE').length}
              </button>
            </div>
            <span className="text-[11px] text-slate-400">
              CE filtered by bullish zone (40 → 100) · PE filtered by bearish zone (60 → 0)
            </span>
          </div>

          <RsiMultiTfGrid
            bounds={activeRsiSide === 'CE' ? draftCeRsiBounds : draftPeRsiBounds}
            onChange={(next) => updateSideRsiBounds(activeRsiSide, next)}
            side={activeRsiSide}
            defaultBounds={
              activeRsiSide === 'CE' ? createCeDefaultRsiBounds() : createPeDefaultRsiBounds()
            }
            title={`Intraday ${activeRsiSide} RSI Filters (${
              activeRsiSide === 'CE' ? '40 → 100' : '60 → 0'
            }) — All Timeframes Visible`}
          />

          <MonthlyRsiFilterCard
            value={activeRsiSide === 'CE' ? draftCeMonthlyRsi : draftPeMonthlyRsi}
            onChange={(next) => updateSideMonthlyRsi(activeRsiSide, next)}
            side={activeRsiSide}
            stocks={stocks}
            title={`Intraday ${activeRsiSide} Monthly RSI Filter (2–14 Candles · ${
              activeRsiSide === 'CE' ? '50–100 / >70' : '50–0 / <30'
            })`}
          />
        </div>

        <FilterScanActionBar
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={() => {
            const next = !autoRefresh;
            setAutoRefresh(next);
            if (next) {
              setMinRvol(draftMinRvol);
              setMinWeeklyRvol(draftMinWeeklyRvol);
              setMinWeeklyRturnover(draftMinWeeklyRturnover);
              setMinCashShares(draftMinCashShares);
              setRvolFilterMode(draftRvolFilterMode);
              setCeRsiBounds(draftCeRsiBounds);
              setPeRsiBounds(draftPeRsiBounds);
              setCeMonthlyRsi(draftCeMonthlyRsi);
              setPeMonthlyRsi(draftPeMonthlyRsi);
            }
          }}
          hasPendingChanges={hasPendingChanges}
          onSearchNow={handleSearchNow}
          onReset={hasIntradayCustomFilters ? handleResetFilters : undefined}
          matchCount={filteredGapStocks.length}
          totalCount={stocks.length}
          lastScannedIst={lastScannedIst}
          searchLabel="Search Gap Board"
        />
          </div>
        )}
      </div>

      {/* Separate W1, W2, W3, W4 Window Panels (Displayed right at top when W1–W4 Wall is ON) */}
      {showWallWindows && (
        <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-sky-400" />
              <h3 className="font-display font-semibold text-sm text-slate-100">
                W1 · W2 · W3 · W4 Separate Window Allocation
              </h3>
              {wallTimingMeta.sessionDate && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-sky-700/60 bg-sky-950/40 text-[10.5px] font-mono-num text-sky-200">
                  <Clock className="w-3 h-3 text-sky-400" />
                  <span>
                    {wallTimingMeta.isFallback
                      ? `Session ${wallTimingMeta.sessionDate} IST`
                      : `Live ${wallTimingMeta.sessionDate} IST`}
                  </span>
                </span>
              )}
              <span className="text-[11px] font-mono-num text-slate-400">
                (Exact IST entry time per window · click stock for Option Chart)
              </span>
            </div>
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
              {(['ALL', 'W1', 'W2', 'W3', 'W4'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWallWindowFocus(w)}
                  className={`px-2.5 py-0.5 rounded cursor-pointer ${
                    wallWindowFocus === w
                      ? 'bg-sky-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {w === 'ALL' ? 'All 4 (W1–W4)' : w}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`grid gap-3 ${
              wallWindowFocus === 'ALL' ? 'grid-cols-1 lg:grid-cols-4' : 'grid-cols-1'
            }`}
          >
            {[
              {
                id: 'W1' as const,
                label: 'Window 1 (W1) · Seats 1–4',
                rows: wallSeats.w1,
                isW4: false,
                accent: 'border-t-sky-500',
                titleColor: 'text-sky-300',
              },
              {
                id: 'W2' as const,
                label: 'Window 2 (W2) · Seats 5–8',
                rows: wallSeats.w2,
                isW4: false,
                accent: 'border-t-emerald-500',
                titleColor: 'text-emerald-300',
              },
              {
                id: 'W3' as const,
                label: 'Window 3 (W3) · Seats 9–12',
                rows: wallSeats.w3,
                isW4: false,
                accent: 'border-t-amber-500',
                titleColor: 'text-amber-300',
              },
              {
                id: 'W4' as const,
                label: 'Window 4 (W4) · Room Study (8)',
                rows: wallSeats.w4,
                isW4: true,
                accent: 'border-t-violet-500',
                titleColor: 'text-violet-300',
              },
            ]
              .filter((win) => wallWindowFocus === 'ALL' || wallWindowFocus === win.id)
              .map((win) => {
                const winGoldCount = win.rows.filter(
                  (r) =>
                    Boolean(
                      r.positionalPriority?.isGoldHighlight ||
                        r.positionalPriority?.tier === 'HIGH_PRIORITY'
                    )
                ).length;
                return (
                <div
                  key={win.id}
                  className={`bg-[#0B1120] border border-slate-800 border-t-2 ${win.accent} rounded p-2.5 space-y-2`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wider truncate ${win.titleColor}`}
                      >
                        {win.label}
                      </span>
                      {winGoldCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded border border-amber-400/70 bg-amber-500/20 text-[9.5px] font-mono-num font-bold text-amber-300 shrink-0">
                          <Crown className="w-2.5 h-2.5 text-amber-400" />
                          {winGoldCount} GOLD
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setWallWindowFocus((cur) => (cur === win.id ? 'ALL' : win.id))
                      }
                      className="text-[10px] font-mono-num text-slate-400 hover:text-sky-300 cursor-pointer shrink-0"
                    >
                      {wallWindowFocus === win.id ? 'Show All 4' : `Focus ${win.id}`}
                    </button>
                  </div>
                  <div
                    className={`grid gap-1.5 ${
                      wallWindowFocus !== 'ALL'
                        ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
                        : win.isW4
                        ? 'grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    {isRefreshing ? (
                      <GapBoardWallCardsSkeleton
                        isW4={win.isW4}
                        count={win.rows.length > 0 ? win.rows.length : win.isW4 ? 8 : 4}
                      />
                    ) : win.rows.length === 0 ? (
                      <div className="text-[11px] text-slate-500 py-3">No room candidates</div>
                    ) : (
                      win.rows.map((r) => {
                        const hasLevelGuyBadge =
                          r.priority === 'CORE' &&
                          r.roomStatus === 'ROOM_AVAILABLE' &&
                          r.roomAlertStage !== 'PULLBACK_RETEST' &&
                          (r.liveRoomPoints ?? 0) >= r.minRoomRequired;
                        const isGoldStock = Boolean(
                          r.positionalPriority?.isGoldHighlight ||
                            r.positionalPriority?.tier === 'HIGH_PRIORITY'
                        );
                        const isPinned = pinnedSymbols.has(r.symbol);
                        return (
                          <div
                            key={r.symbol}
                            role="button"
                            tabIndex={0}
                            {...getHoverProps(r.symbol)}
                            onClick={() => {
                              dismissHover();
                              onSelectStock(r.symbol);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                dismissHover();
                                onSelectStock(r.symbol);
                              }
                            }}
                            className={`text-left p-2 rounded border transition-colors cursor-pointer ${
                              isGoldStock
                                ? 'imp-gold-flash bg-amber-950/20 border-2 border-amber-400/90'
                                : hasLevelGuyBadge
                                ? 'bg-[#131C2E] border-slate-300/70 hover:border-white'
                                : 'bg-[#0F172A] border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-xs">
                              <div className="flex items-center gap-1 min-w-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onTogglePinSymbol(r.symbol);
                                  }}
                                  title={
                                    isPinned
                                      ? `Unpin ${r.symbol}`
                                      : `Pin ${r.symbol} to Breakout Watchlist`
                                  }
                                  className={`p-0.5 rounded cursor-pointer ${
                                    isPinned
                                      ? 'text-amber-400'
                                      : 'text-slate-600 hover:text-amber-300'
                                  }`}
                                >
                                  <Pin
                                    className={`w-3 h-3 ${isPinned ? 'fill-amber-400/25' : ''}`}
                                  />
                                </button>
                                <span
                                  className={`font-semibold truncate ${
                                    isGoldStock ? 'text-amber-200' : 'text-slate-100'
                                  }`}
                                >
                                  {r.symbol} {r.side}
                                </span>
                                {isGoldStock && (
                                  <span
                                    title={`IMP Positional GOLD${r.positionalPriority?.rank ? ` #${r.positionalPriority.rank}` : ''}`}
                                    className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded border border-amber-400/80 bg-amber-500/20 text-[9px] font-mono-num font-bold text-amber-300 shrink-0"
                                  >
                                    <Crown className="w-2.5 h-2.5 text-amber-400" />
                                    GOLD
                                  </span>
                                )}
                                {(() => {
                                  const bo = formatIntradayBreakoutTag(r);
                                  if (!bo) return null;
                                  return (
                                    <span
                                      title={r.positionalBreakoutLabel}
                                      className={`font-mono-num text-[9.5px] shrink-0 ${bo.tone}`}
                                    >
                                      {bo.short}
                                    </span>
                                  );
                                })()}
                              </div>
                              <span
                                className={`font-mono-num text-[11px] ${
                                  r.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {r.liveChangePct >= 0 ? '+' : ''}
                                {r.liveChangePct.toFixed(1)}%
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[10px] font-mono-num text-slate-300">
                              <span className="text-sky-300">
                                ATM ₹{r.option.strike.toLocaleString('en-IN')} {r.option.side}{' '}
                                <span className="text-amber-300 font-semibold">
                                  @ ₹{r.option.ltp.toFixed(2)}
                                </span>
                              </span>
                              <span className="text-slate-400">
                                1L ₹
                                {(
                                  r.option.lotValue ?? Math.round(r.option.ltp * r.lotSize)
                                ).toLocaleString('en-IN')}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono-num text-slate-400">
                              <span
                                className={
                                  r.roomAlertStage === 'PULLBACK_RETEST' ? 'text-amber-300' : ''
                                }
                              >
                                {r.roomAlertStage === 'NEXT_LEVEL_ROLLOVER'
                                  ? 'ROLLED → '
                                  : r.roomAlertStage === 'EARLY_ENTRY'
                                  ? 'EARLY '
                                  : r.roomAlertStage === 'PULLBACK_RETEST'
                                  ? 'RETRACE · '
                                  : ''}
                                {r.targetSource ?? 'LVL'}{' '}
                                {r.liveRoomPoints !== null
                                  ? `${r.liveRoomPoints >= 0 ? '+' : ''}${r.liveRoomPoints.toFixed(1)}pt`
                                  : 'N/A'}
                              </span>
                                {hasLevelGuyBadge && (
                                  <span className="inline-flex items-center gap-0.5 text-slate-100 font-semibold">
                                    <CheckCircle2 className="w-2.5 h-2.5 text-sky-400" />
                                    LG?
                                  </span>
                                )}
                              </div>
                              {(() => {
                                const timing = wallTimingMap[`${r.symbol}:${r.side}`];
                                const fallbackDet =
                                  r.firstDetectedAtIst ?? r.positionalPriority?.detectedAtIst ?? null;
                                if (!timing && !fallbackDet) return null;

                                // Always anchor to the single canonical detected time per stock across all views
                                const earliestDetIst =
                                  r.firstDetectedAtIst ??
                                  timing?.firstEntryIst ??
                                  fallbackDet ??
                                  '--:--:--';
                                const thisWinFirstIst = earliestDetIst;
                                const thisWinMin = timing?.minutesByWindow?.[win.id] ?? 0;
                                const peakLotPnl = Math.max(
                                  0,
                                  timing?.bestEstLotPnlRs ?? timing?.estLotPnlRs ?? 0
                                );
                                const peakSpot = timing?.bestPrice ?? null;
                                const entrySpot = timing?.entryPrice ?? null;
                                const dayLowVal = timing?.dayLow ?? r.dayLow;
                                const dayHighVal = timing?.dayHigh ?? r.dayHigh;
                                const peakOpt = timing?.atmOptionBestEst ?? timing?.atmOptionCurrentEst ?? null;
                                const peakOptEntry = timing?.atmOptionEntryEst ?? null;
                                const optBottomTimeIst = timing?.optBottomTimeIst ?? earliestDetIst;
                                const peakTimeIst = timing?.peakPriceTimeIst ?? earliestDetIst;

                                const cue = timing
                                  ? getEntryTimingCue(
                                      timing.entryMinutesOfDay,
                                      timing.totalMinutes,
                                      timing.active
                                    )
                                  : null;
                                const cueColor =
                                  cue?.tone === 'emerald'
                                    ? 'text-emerald-400'
                                    : cue?.tone === 'sky'
                                    ? 'text-sky-300'
                                    : cue?.tone === 'amber'
                                    ? 'text-amber-300'
                                    : 'text-rose-300';

                                const winBadgeCls =
                                  win.id === 'W1'
                                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                                    : win.id === 'W2'
                                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                                    : win.id === 'W3'
                                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                                    : 'bg-violet-500/20 border-violet-400/60 text-violet-200';

                                // Deduplicated ordered per-window entry pills using canonical stock detected time
                                const windowEntries = timing
                                  ? (['W1', 'W2', 'W3', 'W4'] as const)
                                      .filter((wId) => Boolean(timing.windowEntryTimes?.[wId]))
                                      .map((wId) => ({
                                        wId,
                                        timeIst:
                                          earliestDetIst !== '--:--:--'
                                            ? earliestDetIst
                                            : timing.windowEntryTimes[wId]!,
                                      }))
                                  : [];

                                const tooltipLines = [
                                  `Detected: ${earliestDetIst} IST${thisWinFirstIst !== earliestDetIst ? ` (${win.id} @ ${thisWinFirstIst} IST)` : ''}`,
                                  timing
                                    ? `Hold in ${win.id}: ${thisWinMin.toFixed(1)}m (Total ${timing.totalMinutes.toFixed(1)}m)`
                                    : '',
                                  peakOpt !== null && peakOptEntry !== null
                                    ? `ATM ${timing?.atmStrike ?? r.option.strike} ${r.side} Opt Bottom ₹${peakOptEntry.toFixed(2)} (@ ${optBottomTimeIst.slice(0, 5)}) → Peak ₹${peakOpt.toFixed(2)} (@ ${peakTimeIst.slice(0, 5)}) (+${(timing?.peakOptionPnlPct ?? 0).toFixed(1)}%) · 1-Lot Peak +₹${peakLotPnl.toLocaleString('en-IN')}`
                                    : '',
                                  peakSpot !== null && entrySpot !== null
                                    ? `Spot Bottom ₹${entrySpot.toFixed(2)} → Peak ₹${peakSpot.toFixed(2)} (+${(timing?.bestMovePct ?? 0).toFixed(2)}%)`
                                    : '',
                                  dayLowVal > 0 && dayHighVal > 0
                                    ? `Day Low ₹${dayLowVal.toFixed(2)} · Day High ₹${dayHighVal.toFixed(2)}`
                                    : '',
                                ]
                                  .filter(Boolean)
                                  .join(' | ');

                                return (
                                  <div
                                    className="mt-1 pt-1 border-t border-slate-800/80 space-y-1 text-[10px] font-mono-num"
                                    title={tooltipLines}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="inline-flex items-center gap-1 text-slate-200 truncate">
                                        <Clock className="w-2.5 h-2.5 text-sky-400 shrink-0" />
                                        <span className={`font-bold ${win.titleColor}`}>
                                          {win.id}
                                        </span>
                                        <span className="font-semibold text-white">
                                          {earliestDetIst}
                                        </span>
                                        {timing && timing.totalMinutes > 0 && (
                                          <>
                                            <span className="text-slate-600">·</span>
                                            <span className={cueColor}>
                                              {thisWinMin > 0
                                                ? `${thisWinMin.toFixed(0)}m`
                                                : `${timing.totalMinutes.toFixed(0)}m`}
                                            </span>
                                          </>
                                        )}
                                      </span>
                                      {timing && (
                                        <span className="shrink-0 font-semibold text-emerald-400">
                                          Pk +₹{peakLotPnl.toLocaleString('en-IN')}
                                        </span>
                                      )}
                                    </div>
                                    {timing && peakOpt !== null && peakOptEntry !== null && (
                                      <div className="flex items-center justify-between gap-1 text-[9.5px] text-slate-300">
                                        <span className="truncate">
                                          Opt{' '}
                                          <span className="text-rose-300">
                                            ₹{peakOptEntry.toFixed(2)}
                                          </span>
                                          →
                                          <span className="text-emerald-300 font-semibold">
                                            ₹{peakOpt.toFixed(2)}
                                          </span>
                                          {timing.peakOptionPnlPct !== undefined && timing.peakOptionPnlPct > 0
                                            ? ` (+${timing.peakOptionPnlPct.toFixed(0)}%)`
                                            : ''}
                                        </span>
                                        <span className="shrink-0 text-sky-300/90">
                                          {optBottomTimeIst.slice(0, 5)}→{peakTimeIst.slice(0, 5)}
                                        </span>
                                      </div>
                                    )}
                                    {dayLowVal > 0 && dayHighVal > 0 && (
                                      <div className="flex items-center justify-between gap-1 text-[9px] text-slate-400">
                                        <span>
                                          Spot L <span className="text-rose-300/90">₹{dayLowVal.toFixed(1)}</span>
                                          {' · '}
                                          H <span className="text-emerald-300/90">₹{dayHighVal.toFixed(1)}</span>
                                        </span>
                                        <span className="text-slate-500">
                                          LTP ₹{r.ltp.toFixed(1)}
                                        </span>
                                      </div>
                                    )}
                                    {windowEntries.length > 1 && (
                                      <div className="flex flex-wrap items-center gap-1 text-[9px] leading-tight">
                                        {windowEntries.map((item, idx) => (
                                          <React.Fragment key={`${r.symbol}-${item.wId}`}>
                                            {idx > 0 && (
                                              <span className="text-slate-600">→</span>
                                            )}
                                            <span
                                              className={`px-1 py-0.2 rounded border ${
                                                item.wId === win.id
                                                  ? winBadgeCls
                                                  : 'bg-slate-900/90 border-slate-800 text-slate-400'
                                              }`}
                                            >
                                              {item.wId} {item.timeIst.slice(0, 5)}
                                            </span>
                                          </React.Fragment>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          );
                        })
                    )}
                  </div>
                </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Main CE & PE Gap Boards */}
      <div
        ref={resultsRef}
        className={`grid gap-4 rounded transition-shadow ${
          sideView === 'SPLIT' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
        } ${scanPulse ? 'ring-1 ring-sky-500/70' : ''}`}
      >
        {(sideView === 'SPLIT' || sideView === 'CE') &&
          renderSideTable('Top CE Gapboard (Bullish Leaders)', 'CE', ceRows)}
        {(sideView === 'SPLIT' || sideView === 'PE') &&
          renderSideTable('Top PE Gapboard (Bearish Leaders)', 'PE', peRows)}
      </div>
    </div>
  );
};
