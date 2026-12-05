import {
  ArrowDownRight,
  ArrowUpRight,
  Crown,
  Download,
  Pin,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  BreakoutHorizonResponse,
  BreakoutHorizonRow,
  Side,
} from '../types/market.js';
import { ContinuousTickerTrack } from './ContinuousTickerTrack.js';
import { useStockHover } from './StockHoverChart.js';

interface BreakoutDaysWorkspaceViewProps {
  globalSearch?: string;
  selectedGlobalSector?: string;
  pinnedSymbols: Set<string>;
  onTogglePinSymbol: (symbol: string) => void;
  onSelectStock: (symbol: string) => void;
  onRefreshEverything: () => void;
}

type HorizonFilterKey =
  | 'ALL'
  | '52W_BREAK'
  | 'NEAR_52W'
  | '6M_PLUS'
  | '3M_PLUS'
  | '2M_PLUS'
  | '1M_PLUS';

type SortKey =
  | 'BREAKOUT_DAYS_DESC'
  | 'NEAR_52W_HIGH'
  | 'NEAR_52W_LOW'
  | 'RVOL_DESC'
  | 'MOVE_DESC'
  | 'LOT_MOVE_DESC';

const formatPrice = (v: number | null | undefined) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v >= 1000
    ? v.toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : v.toFixed(2);
};

const formatDateShort = (iso: string | null) => {
  if (!iso) return 'Full 2Y Hist';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${parts[2]} ${months[mIdx]} ${parts[0].slice(2)}`;
};

export const BreakoutDaysWorkspaceView: React.FC<BreakoutDaysWorkspaceViewProps> = ({
  globalSearch = '',
  selectedGlobalSector = 'ALL',
  pinnedSymbols,
  onTogglePinSymbol,
  onSelectStock,
  onRefreshEverything,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [data, setData] = useState<BreakoutHorizonResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const [horizonFilter, setHorizonFilter] = useState<HorizonFilterKey>('ALL');
  const [sideFilter, setSideFilter] = useState<'ALL' | Side>('ALL');
  const [minDays, setMinDays] = useState<number>(20);
  const [minRvol, setMinRvol] = useState<number>(0);
  const [localSector, setLocalSector] = useState<string>('ALL');
  const [localSearch, setLocalSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortKey>('BREAKOUT_DAYS_DESC');
  const [includeNear52wWhenFiltered, setIncludeNear52wWhenFiltered] = useState<boolean>(true);

  const fetchData = useCallback(async (quiet = false) => {
    if (!quiet) setRefreshing(true);
    try {
      const resp = await fetch('/api/market/breakout-horizons');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json: BreakoutHorizonResponse = await resp.json();
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load breakout horizons');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchData(false);
    const id = setInterval(() => {
      void fetchData(true);
    }, 10000);
    return () => clearInterval(id);
  }, [fetchData]);

  const sectors = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    for (const r of data.rows) {
      if (r.sector) set.add(r.sector);
    }
    return Array.from(set).sort();
  }, [data]);

  const effectiveSector =
    selectedGlobalSector && selectedGlobalSector !== 'ALL' ? selectedGlobalSector : localSector;

  const filteredRows = useMemo(() => {
    if (!data) return [];
    const q = (localSearch.trim() || globalSearch.trim()).toUpperCase();

    const list = data.rows.filter((r) => {
      if (sideFilter !== 'ALL' && r.side !== sideFilter) return false;
      if (
        effectiveSector !== 'ALL' &&
        r.sector !== effectiveSector &&
        r.sectorIndex !== effectiveSector
      ) {
        return false;
      }
      if (q && !r.symbol.includes(q) && !r.sector.toUpperCase().includes(q)) return false;
      if (minRvol > 0 && (r.rvolTm20 ?? 0) < minRvol) return false;

      if (horizonFilter === '52W_BREAK') {
        return r.isNew52wHigh || r.isNew52wLow || r.broke252d;
      }
      if (horizonFilter === 'NEAR_52W') {
        return r.isNear52wHigh || r.isNear52wLow;
      }
      if (horizonFilter === '6M_PLUS') {
        return r.broke126d;
      }
      if (horizonFilter === '3M_PLUS') {
        return r.broke63d;
      }
      if (horizonFilter === '2M_PLUS') {
        return r.broke42d;
      }
      if (horizonFilter === '1M_PLUS') {
        return r.broke20d;
      }

      // horizonFilter === 'ALL' -> respect minDays preset (optionally keeping near-52W stocks visible)
      if (minDays > 0) {
        const passesDays = r.breakoutDays >= minDays;
        const passesNear = includeNear52wWhenFiltered && (r.isNear52wHigh || r.isNear52wLow);
        if (!passesDays && !passesNear) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'NEAR_52W_HIGH') {
        // Highest above / closest below 52W High first
        return b.distTo52wHighPct - a.distTo52wHighPct;
      }
      if (sortBy === 'NEAR_52W_LOW') {
        // Deepest below / closest above 52W Low first
        return a.distTo52wLowPct - b.distTo52wLowPct;
      }
      if (sortBy === 'RVOL_DESC') {
        return (b.rvolTm20 ?? 0) - (a.rvolTm20 ?? 0);
      }
      if (sortBy === 'MOVE_DESC') {
        return Math.abs(b.liveChangePct) - Math.abs(a.liveChangePct);
      }
      if (sortBy === 'LOT_MOVE_DESC') {
        return b.est1Lot3PctRs - a.est1Lot3PctRs;
      }
      // Default: BREAKOUT_DAYS_DESC
      if (b.breakoutDays !== a.breakoutDays) return b.breakoutDays - a.breakoutDays;
      const aNear = a.isNear52wHigh || a.isNear52wLow ? 1 : 0;
      const bNear = b.isNear52wHigh || b.isNear52wLow ? 1 : 0;
      if (bNear !== aNear) return bNear - aNear;
      return (b.rvolTm20 ?? 0) - (a.rvolTm20 ?? 0);
    });

    return sorted;
  }, [
    data,
    sideFilter,
    effectiveSector,
    localSearch,
    globalSearch,
    minRvol,
    horizonFilter,
    minDays,
    includeNear52wWhenFiltered,
    sortBy,
  ]);

  const goldScrollRows = useMemo(() => {
    if (!data) return [];
    const goldOnly = data.rows
      .filter((r) => r.positionalTier === 'HIGH_PRIORITY')
      .sort((a, b) => {
        if (b.breakoutDays !== a.breakoutDays) return b.breakoutDays - a.breakoutDays;
        return (b.rvolTm20 ?? 0) - (a.rvolTm20 ?? 0);
      })
      .slice(0, 4);
    if (goldOnly.length === 0) return [];
    const repeatTimes = Math.max(1, Math.ceil(8 / goldOnly.length));
    const padded: BreakoutHorizonRow[] = [];
    for (let i = 0; i < repeatTimes; i++) {
      for (const row of goldOnly) padded.push(row);
    }
    return padded;
  }, [data]);

  const goldBaseCount = useMemo(
    () =>
      data
        ? Math.min(4, data.rows.filter((r) => r.positionalTier === 'HIGH_PRIORITY').length)
        : 0,
    [data]
  );

  const handleDownloadCsv = () => {
    const a = document.createElement('a');
    a.href = '/api/market/breakout-horizons/csv';
    a.download = '';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleResetFilters = () => {
    setHorizonFilter('ALL');
    setSideFilter('ALL');
    setMinDays(20);
    setMinRvol(0);
    setLocalSector('ALL');
    setLocalSearch('');
    setSortBy('BREAKOUT_DAYS_DESC');
    setIncludeNear52wWhenFiltered(true);
  };

  const toggleHorizonBucket = (key: HorizonFilterKey) => {
    setHorizonFilter((prev) => (prev === key ? 'ALL' : key));
  };

  if (loading && !data) {
    return (
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-20 rounded border border-slate-800 bg-[#0F172A] animate-pulse"
            />
          ))}
        </div>
        <div className="h-96 rounded border border-slate-800 bg-[#0F172A] animate-pulse" />
      </div>
    );
  }

  const s = data?.summary;
  const new52wTotal = (s?.new52wHighCount ?? 0) + (s?.new52wLowCount ?? 0);
  const near52wTotal = (s?.near52wHighCount ?? 0) + (s?.near52wLowCount ?? 0);

  const renderSpanTone = (r: BreakoutHorizonRow) => {
    if (r.isNew52wHigh || (r.side === 'CE' && r.broke252d)) return 'text-amber-300';
    if (r.isNew52wLow || (r.side === 'PE' && r.broke252d)) return 'text-rose-300';
    if (r.broke126d) return r.side === 'CE' ? 'text-emerald-300' : 'text-rose-300';
    if (r.broke63d) return r.side === 'CE' ? 'text-emerald-400' : 'text-rose-400';
    if (r.broke42d) return r.side === 'CE' ? 'text-cyan-300' : 'text-orange-300';
    if (r.broke20d) return r.side === 'CE' ? 'text-sky-300' : 'text-amber-300';
    if (r.isNear52wHigh) return 'text-amber-200';
    if (r.isNear52wLow) return 'text-rose-200';
    return 'text-slate-400';
  };

  const renderHorizonChecklist = (r: BreakoutHorizonRow) => {
    const activeCls = r.side === 'CE' ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold';
    const items = [
      { label: '20D', hit: r.broke20d },
      { label: '2M', hit: r.broke42d },
      { label: '3M', hit: r.broke63d },
      { label: '6M', hit: r.broke126d },
      { label: '52W', hit: r.broke252d },
    ];
    return (
      <div className="font-mono-num text-[11px] flex items-center gap-1 whitespace-nowrap">
        {items.map((it, idx) => (
          <React.Fragment key={it.label}>
            <span className={it.hit ? activeCls : 'text-slate-600'}>{it.label}</span>
            {idx < items.length - 1 && <span className="text-slate-700">·</span>}
          </React.Fragment>
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-full pb-12">
    <div className="p-4 space-y-3.5 max-w-[1680px] w-full mx-auto">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-100">
            Real Breakout Days &amp; 52-Week High / Low Scanner
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 font-mono-num">
            {data?.universeEvaluated ?? 0} live F&amp;O stocks scanned across{' '}
            <span className="text-slate-200">~{data?.avgHistoryDays ?? 0} real NSE trading days</span>{' '}
            (max {data?.maxHistoryDays ?? 0}D / 2Y) · Exact consecutive prior days broken (20D · 2M · 3M · 6M · 52W) ·{' '}
            {data?.generatedAtIst ?? '--:--:--'} IST
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onRefreshEverything();
              void fetchData(false);
            }}
            disabled={refreshing}
            className="h-8 px-3 rounded border border-slate-800 bg-[#0F172A] hover:border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="h-8 px-3 rounded border border-slate-700 bg-[#0F172A] hover:bg-slate-800 text-xs font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded border border-rose-800/70 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Clickable Horizon Summary Strip (6 equal-width KPI buttons) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {(
          [
            {
              key: '52W_BREAK' as const,
              title: '52W High / Low Break',
              value: new52wTotal,
              sub: `${s?.new52wHighCount ?? 0} High · ${s?.new52wLowCount ?? 0} Low`,
              accent: 'text-amber-300',
              activeBorder: 'border-amber-500/70 bg-amber-950/25',
            },
            {
              key: 'NEAR_52W' as const,
              title: 'Near 52W (≤3%)',
              value: near52wTotal,
              sub: `${s?.near52wHighCount ?? 0} Near H · ${s?.near52wLowCount ?? 0} Near L`,
              accent: 'text-sky-300',
              activeBorder: 'border-sky-500/70 bg-sky-950/25',
            },
            {
              key: '6M_PLUS' as const,
              title: '6M+ Break (≥126D)',
              value: s?.break6mPlusCount ?? 0,
              sub: 'Half-year+ span',
              accent: 'text-emerald-300',
              activeBorder: 'border-emerald-500/70 bg-emerald-950/25',
            },
            {
              key: '3M_PLUS' as const,
              title: '3M+ Break (≥63D)',
              value: s?.break3mPlusCount ?? 0,
              sub: 'Quarter+ breakout',
              accent: 'text-emerald-400',
              activeBorder: 'border-emerald-600/70 bg-emerald-950/20',
            },
            {
              key: '2M_PLUS' as const,
              title: '2M+ Break (≥42D)',
              value: s?.break2mPlusCount ?? 0,
              sub: '42+ trading days',
              accent: 'text-cyan-300',
              activeBorder: 'border-cyan-500/70 bg-cyan-950/25',
            },
            {
              key: '1M_PLUS' as const,
              title: '1M+ Break (≥20D)',
              value: s?.break1mPlusCount ?? 0,
              sub: `${s?.ceBreak20dCount ?? 0} CE · ${s?.peBreak20dCount ?? 0} PE`,
              accent: 'text-slate-100',
              activeBorder: 'border-slate-500 bg-slate-800/70',
            },
          ] as const
        ).map((card) => {
          const active = horizonFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => toggleHorizonBucket(card.key)}
              className={`text-left rounded border px-3 py-2.5 transition-colors cursor-pointer ${
                active
                  ? card.activeBorder
                  : 'border-slate-800 bg-[#0F172A] hover:border-slate-700'
              }`}
            >
              <div className="text-[11px] text-slate-400 font-medium truncate">{card.title}</div>
              <div className={`font-mono-num text-xl font-bold mt-0.5 ${card.accent}`}>
                {card.value}
              </div>
              <div className="font-mono-num text-[10.5px] text-slate-400 mt-0.5 truncate">
                {card.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter & Controls Bar */}
      <div className="rounded border border-slate-800 bg-[#0F172A] px-3 py-2.5 flex flex-wrap items-center gap-2.5 text-xs">
        {/* Side segmented toggle */}
        <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5">
          {(['ALL', 'CE', 'PE'] as const).map((side) => (
            <button
              key={side}
              type="button"
              onClick={() => setSideFilter(side)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                sideFilter === side
                  ? side === 'CE'
                    ? 'bg-emerald-600/30 text-emerald-300'
                    : side === 'PE'
                    ? 'bg-rose-600/30 text-rose-300'
                    : 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {side === 'ALL' ? 'All Sides' : side === 'CE' ? 'CE Highs' : 'PE Lows'}
            </button>
          ))}
        </div>

        {/* Min Breakout Days presets */}
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-slate-500 mr-1">Min Days:</span>
          {[
            { d: 0, label: 'All' },
            { d: 20, label: '20D' },
            { d: 42, label: '2M' },
            { d: 63, label: '3M' },
            { d: 126, label: '6M' },
            { d: 252, label: '52W' },
          ].map((preset) => {
            const active = horizonFilter === 'ALL' && minDays === preset.d;
            return (
              <button
                key={preset.d}
                type="button"
                onClick={() => {
                  setHorizonFilter('ALL');
                  setMinDays(preset.d);
                }}
                className={`px-2 py-1 rounded border font-mono-num text-[11px] transition-colors cursor-pointer ${
                  active
                    ? 'border-sky-500/70 bg-sky-950/50 text-sky-200 font-semibold'
                    : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Include Near-52W toggle when Min Days > 0 */}
        {horizonFilter === 'ALL' && minDays > 0 && (
          <button
            type="button"
            onClick={() => setIncludeNear52wWhenFiltered((v) => !v)}
            className={`px-2 py-1 rounded border text-[11px] transition-colors cursor-pointer ${
              includeNear52wWhenFiltered
                ? 'border-amber-600/60 bg-amber-950/30 text-amber-200'
                : 'border-slate-800 bg-[#0B1120] text-slate-500 hover:text-slate-300'
            }`}
          >
            + Near 52W (≤3%)
          </button>
        )}

        {/* Min RVOL */}
        <select
          aria-label="Minimum RVOL"
          value={minRvol}
          onChange={(e) => setMinRvol(Number(e.target.value))}
          className="h-7 px-2 rounded border border-slate-800 bg-[#0B1120] text-[11px] text-slate-200 focus:outline-none focus:border-sky-500/70 cursor-pointer"
        >
          <option value={0}>RVOL: Any</option>
          <option value={1.0}>RVOL ≥ 1.0x</option>
          <option value={1.2}>RVOL ≥ 1.2x</option>
          <option value={1.5}>RVOL ≥ 1.5x</option>
          <option value={2.0}>RVOL ≥ 2.0x</option>
        </select>

        {/* Sector dropdown */}
        <select
          aria-label="Filter by sector"
          value={effectiveSector}
          onChange={(e) => setLocalSector(e.target.value)}
          disabled={selectedGlobalSector !== 'ALL'}
          className="h-7 px-2 rounded border border-slate-800 bg-[#0B1120] text-[11px] text-slate-200 focus:outline-none focus:border-sky-500/70 cursor-pointer disabled:opacity-60"
        >
          <option value="ALL">All Sectors</option>
          {sectors.map((sec) => (
            <option key={sec} value={sec}>
              {sec}
            </option>
          ))}
        </select>

        {/* Sort */}
        <select
          aria-label="Sort breakout rows"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortKey)}
          className="h-7 px-2 rounded border border-slate-800 bg-[#0B1120] text-[11px] text-slate-200 focus:outline-none focus:border-sky-500/70 cursor-pointer"
        >
          <option value="BREAKOUT_DAYS_DESC">Sort: Longest Breakout Days</option>
          <option value="NEAR_52W_HIGH">Sort: Nearest / Above 52W High</option>
          <option value="NEAR_52W_LOW">Sort: Nearest / Below 52W Low</option>
          <option value="RVOL_DESC">Sort: Highest RVOL</option>
          <option value="MOVE_DESC">Sort: Biggest Day % Move</option>
          <option value="LOT_MOVE_DESC">Sort: Largest 1-Lot Move</option>
        </select>

        {/* Local Search */}
        <div className="relative flex-1 min-w-[150px] max-w-[220px] ml-auto">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="Symbol or sector..."
            className="w-full h-7 pl-8 pr-2.5 rounded border border-slate-800 bg-[#0B1120] text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
          />
        </div>

        <button
          type="button"
          onClick={handleResetFilters}
          title="Reset all filters"
          className="h-7 px-2 rounded border border-slate-800 bg-[#0B1120] hover:border-slate-700 text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Table Status Strip */}
      <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5">
        <div className="font-mono-num">
          Showing <span className="text-slate-100 font-semibold">{filteredRows.length}</span> of{' '}
          {data?.universeEvaluated ?? 0} stocks
          {horizonFilter !== 'ALL' && (
            <span className="text-sky-300"> · Filter: {horizonFilter.replace('_', ' ')}</span>
          )}
        </div>
        <div className="hidden sm:block text-slate-500">
          Hover any row for instant chart · Click row for full Option &amp; Level Guy deep-dive
        </div>
      </div>

      {/* Main Breakout Days & 52W Data Grid */}
      <div className="rounded border border-slate-800 bg-[#0F172A] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0B1120]/80 text-[10.5px] uppercase tracking-wider text-slate-400 font-semibold">
                <th className="py-2.5 pl-3 pr-2 w-10">#</th>
                <th className="py-2.5 px-2.5">Stock · Sector</th>
                <th className="py-2.5 px-2.5">Real Breakout Span</th>
                <th className="py-2.5 px-2.5">Horizons Cleared</th>
                <th className="py-2.5 px-2.5 min-w-[205px]">52W High / Low Proximity</th>
                <th className="py-2.5 px-2.5 text-right">Spot &amp; Day %</th>
                <th className="py-2.5 px-2.5 text-right">RVOL · Turn</th>
                <th className="py-2.5 px-2.5 text-right">RSI (1D / 1H Opt)</th>
                <th className="py-2.5 pl-2.5 pr-3 text-right">ATM Option</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    No F&amp;O stocks match the current breakout-day and 52-week filters.{' '}
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="text-sky-400 hover:text-sky-300 underline ml-1 cursor-pointer"
                    >
                      Reset filters
                    </button>
                  </td>
                </tr>
              ) : (
                filteredRows.map((r, idx) => {
                  const isPinned = pinnedSymbols.has(r.symbol);
                  const isCe = r.side === 'CE';
                  const spanTone = renderSpanTone(r);
                  const barFillColor = r.isNew52wHigh
                    ? 'bg-amber-400'
                    : r.isNew52wLow
                    ? 'bg-rose-500'
                    : isCe
                    ? 'bg-emerald-500'
                    : 'bg-rose-400';

                  return (
                    <tr
                      key={r.symbol}
                      {...getHoverProps(r.symbol)}
                      onClick={() => {
                        dismissHover();
                        onSelectStock(r.symbol);
                      }}
                      className="hover:bg-slate-800/45 transition-colors cursor-pointer"
                    >
                      {/* Rank & Pin */}
                      <td className="py-2.5 pl-3 pr-2 font-mono-num text-[11px] text-slate-500">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePinSymbol(r.symbol);
                            }}
                            title={isPinned ? 'Unpin from Watchlist' : 'Pin to Watchlist'}
                            className={`p-0.5 rounded transition-colors cursor-pointer ${
                              isPinned
                                ? 'text-amber-400 hover:text-amber-300'
                                : 'text-slate-600 hover:text-slate-300'
                            }`}
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <span>{idx + 1}</span>
                        </div>
                      </td>

                      {/* Stock & Metadata (Zero-pill clean typographic style) */}
                      <td className="py-2.5 px-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-100">{r.symbol}</span>
                          <span
                            className={`font-mono-num text-[11px] font-semibold inline-flex items-center ${
                              isCe ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {isCe ? (
                              <ArrowUpRight className="w-3 h-3" />
                            ) : (
                              <ArrowDownRight className="w-3 h-3" />
                            )}
                            {r.side}
                          </span>
                          {r.positionalTier === 'HIGH_PRIORITY' && (
                            <span className="font-mono-num text-[10px] font-semibold text-amber-300">
                              · GOLD
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-slate-400 truncate max-w-[175px]">
                          {r.sector} · {r.tier}
                          {r.priority === 'CORE' ? ' · CORE' : ''}
                        </div>
                      </td>

                      {/* Real Breakout Days Span */}
                      <td className="py-2.5 px-2.5">
                        <div className="flex items-baseline gap-1.5">
                          <span className={`font-mono-num text-sm font-bold ${spanTone}`}>
                            {r.breakoutDays > 0 ? `${r.breakoutDays}D` : '0D'}
                          </span>
                          <span className={`font-mono-num text-[11px] font-medium ${spanTone}`}>
                            {r.breakoutSpanLabel}
                          </span>
                        </div>
                        <div className="font-mono-num text-[10.5px] text-slate-400 mt-0.5">
                          {r.breakoutDays > 0 ? (
                            r.lastHigherOrLowerDateIso ? (
                              <>
                                {isCe ? 'Prev high' : 'Prev low'}{' '}
                                <span className="text-slate-300">
                                  {formatDateShort(r.lastHigherOrLowerDateIso)}
                                </span>
                                {r.lastHigherOrLowerPrice !== null && (
                                  <span> (₹{formatPrice(r.lastHigherOrLowerPrice)})</span>
                                )}
                              </>
                            ) : (
                              <span className="text-amber-300">
                                Highest/Lowest in full {r.historyDaysAvailable}D history
                              </span>
                            )
                          ) : r.intradayPeakBreakoutDays >= 10 ? (
                            <span>Intraday peak reached {r.intradayPeakBreakoutDays}D</span>
                          ) : (
                            <span>52W Range Pos: {r.range52wPosPct.toFixed(0)}%</span>
                          )}
                          {r.breakoutDays > 0 && r.intradayPeakBreakoutDays > r.breakoutDays + 5 && (
                            <span className="text-slate-500"> · Peak {r.intradayPeakBreakoutDays}D</span>
                          )}
                        </div>
                      </td>

                      {/* Multi-Horizon Checkpoints */}
                      <td className="py-2.5 px-2.5">
                        {renderHorizonChecklist(r)}
                        <div className="font-mono-num text-[10.5px] text-slate-500 mt-0.5 whitespace-nowrap">
                          {isCe ? (
                            <>
                              20D ₹{formatPrice(r.high20d)} · 2M ₹{formatPrice(r.high42d)}
                            </>
                          ) : (
                            <>
                              20D ₹{formatPrice(r.low20d)} · 2M ₹{formatPrice(r.low42d)}
                            </>
                          )}
                        </div>
                      </td>

                      {/* 52-Week High/Low Proximity + Clean Range Track */}
                      <td className="py-2.5 px-2.5">
                        <div className="flex items-center justify-between gap-2 font-mono-num text-[11px]">
                          {isCe ? (
                            <span
                              className={
                                r.isNew52wHigh
                                  ? 'text-amber-300 font-semibold'
                                  : r.isNear52wHigh
                                  ? 'text-sky-300 font-medium'
                                  : 'text-slate-300'
                              }
                            >
                              {r.distTo52wHighPct >= 0
                                ? `+${r.distTo52wHighPct.toFixed(2)}% > 52W H`
                                : `${r.distTo52wHighPct.toFixed(2)}% to 52W H`}
                            </span>
                          ) : (
                            <span
                              className={
                                r.isNew52wLow
                                  ? 'text-rose-300 font-semibold'
                                  : r.isNear52wLow
                                  ? 'text-amber-300 font-medium'
                                  : 'text-slate-300'
                              }
                            >
                              {r.distTo52wLowPct <= 0
                                ? `${r.distTo52wLowPct.toFixed(2)}% < 52W L`
                                : `+${r.distTo52wLowPct.toFixed(2)}% to 52W L`}
                            </span>
                          )}
                          <span className="text-[10px] text-slate-500">
                            {r.range52wPosPct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${barFillColor}`}
                            style={{ width: `${Math.max(3, Math.min(100, r.range52wPosPct))}%` }}
                          />
                        </div>
                        <div className="mt-0.5 flex items-center justify-between font-mono-num text-[10px] text-slate-500">
                          <span>L ₹{formatPrice(r.prior52wLow)}</span>
                          <span>H ₹{formatPrice(r.prior52wHigh)}</span>
                        </div>
                      </td>

                      {/* Spot & Day Change */}
                      <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="text-slate-100 font-semibold">₹{formatPrice(r.ltp)}</div>
                        <div
                          className={`text-[11px] font-medium ${
                            r.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {r.liveChangePct >= 0 ? '+' : ''}
                          {r.liveChangePct.toFixed(2)}%
                        </div>
                      </td>

                      {/* RVOL & Turnover */}
                      <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            (r.rvolTm20 ?? 0) >= 2
                              ? 'text-amber-300'
                              : (r.rvolTm20 ?? 0) >= 1.5
                              ? 'text-emerald-300'
                              : 'text-slate-300'
                          }`}
                        >
                          {r.rvolTm20 !== null ? `${r.rvolTm20.toFixed(2)}x` : 'N/A'}
                        </div>
                        <div className="text-[10.5px] text-slate-400">
                          ₹{r.turnoverCr.toFixed(1)} Cr
                        </div>
                      </td>

                      {/* RSI 1D / 1H Option */}
                      <td className="py-2.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                        <div className="text-slate-200">
                          1D{' '}
                          <span
                            className={
                              r.rsi6Daily !== null && r.rsi6Daily >= 65
                                ? 'text-emerald-400 font-semibold'
                                : r.rsi6Daily !== null && r.rsi6Daily <= 35
                                ? 'text-rose-400 font-semibold'
                                : 'text-slate-300'
                            }
                          >
                            {r.rsi6Daily !== null ? r.rsi6Daily.toFixed(1) : '—'}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-400">
                          Opt{' '}
                          <span className="text-slate-300">
                            {r.rsi5_1hOpt !== null ? r.rsi5_1hOpt.toFixed(1) : '—'}
                          </span>
                        </div>
                      </td>

                      {/* ATM Option */}
                      <td className="py-2.5 pl-2.5 pr-3 text-right font-mono-num whitespace-nowrap">
                        <div className="text-sky-300 font-medium">
                          {r.optionStrike} {r.optionSide}{' '}
                          <span className="text-amber-300 font-semibold">
                            @ ₹{r.optionLtp.toFixed(2)}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-400">
                          3% 1-Lot ≈ ₹{r.est1Lot3PctRs.toLocaleString('en-IN')}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    {/* Fixed Bottom GOLD Breakout Scrolling Tape (GOLD=Gold, 3/3=Green, 2/3=Purple, Unmatched=White/Red) */}
    {goldScrollRows.length > 0 && (
      <div className="fixed bottom-0 left-0 md:left-60 right-0 z-30 border-t border-amber-500/45 bg-[#0B1120]/95 backdrop-blur-sm flex items-center h-9 overflow-hidden shadow-[0_-6px_20px_rgba(0,0,0,0.45)]">
        <div className="h-full px-3 bg-[#151D31] border-r border-slate-800 flex items-center gap-1.5 text-[11px] font-semibold text-amber-400 whitespace-nowrap shrink-0">
          <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>GOLD BREAKOUTS ({goldBaseCount})</span>
        </div>
        <ContinuousTickerTrack speedPxPerSec={54}>
          {goldScrollRows.map((r, idx) => {
            const isCe = r.side === 'CE';
            const hasBo =
              r.broke20d || r.isNew52wHigh || r.isNew52wLow || r.isNear52wHigh || r.isNear52wLow;
            const hasC78 = (r.candleStreak5m ?? 0) >= 7;
            const matchCount = 1 + (hasBo ? 1 : 0) + (hasC78 ? 1 : 0);

            const isGreen = matchCount >= 3;
            const isPurple = matchCount === 2;
            const isRedUnmatched = !isGreen && !isPurple && !isCe;

            const btnCls = isGreen
              ? 'bg-emerald-950/60 hover:bg-emerald-900/65 border-emerald-500/45 text-emerald-200'
              : isPurple
              ? 'bg-purple-950/60 hover:bg-purple-900/65 border-purple-500/45 text-purple-200'
              : 'hover:bg-slate-800/60 border-slate-800/70 text-white';
            const symCls = isGreen
              ? 'font-bold text-emerald-200'
              : isPurple
              ? 'font-bold text-purple-200'
              : isRedUnmatched
              ? 'font-semibold text-rose-400'
              : 'font-semibold text-white';
            const accentCls = isGreen
              ? 'text-emerald-300 font-bold'
              : isPurple
              ? 'text-purple-300 font-bold'
              : isRedUnmatched
              ? 'text-rose-400 font-semibold'
              : 'text-white font-semibold';
            const mutedCls = isGreen
              ? 'text-emerald-300/85'
              : isPurple
              ? 'text-purple-300/85'
              : isRedUnmatched
              ? 'text-rose-300/85'
              : 'text-white/85';
            const sepCls = isGreen
              ? 'text-emerald-700'
              : isPurple
              ? 'text-purple-700'
              : 'text-slate-600';

            return (
              <button
                key={`bot-gold-${r.symbol}-${idx}`}
                type="button"
                {...getHoverProps(r.symbol)}
                onClick={() => {
                  dismissHover();
                  onSelectStock(r.symbol);
                }}
                className={`inline-flex items-center gap-2 px-4 h-9 text-[11.5px] font-mono-num whitespace-nowrap transition-colors cursor-pointer border-r ${btnCls}`}
              >
                <span className="text-amber-400 font-bold">GOLD</span>
                <span className={symCls}>{r.symbol}</span>
                <span className={accentCls}>{r.side}</span>
                <span className={accentCls}>
                  {r.breakoutDays > 0 ? `${r.breakoutDays}D BO` : r.breakoutSpanLabel}
                </span>
                {hasC78 && (
                  <>
                    <span className={sepCls}>·</span>
                    <span className={accentCls}>{r.candleStreak5m}/8</span>
                  </>
                )}
                <span className={sepCls}>·</span>
                <span className={mutedCls}>
                  {isCe
                    ? `${r.distTo52wHighPct >= 0 ? '+' : ''}${r.distTo52wHighPct.toFixed(1)}% 52W H`
                    : `${r.distTo52wLowPct.toFixed(1)}% 52W L`}
                </span>
                <span className={sepCls}>·</span>
                <span className={mutedCls}>
                  {r.liveChangePct >= 0 ? '+' : ''}
                  {r.liveChangePct.toFixed(2)}%
                </span>
                <span className={sepCls}>·</span>
                <span className={symCls}>
                  {r.optionStrike} {r.optionSide} @ ₹{r.optionLtp.toFixed(2)}
                </span>
              </button>
            );
          })}
        </ContinuousTickerTrack>
      </div>
    )}
    </div>
  );
};
