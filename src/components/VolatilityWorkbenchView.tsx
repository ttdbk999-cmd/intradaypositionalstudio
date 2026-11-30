import { Filter, RotateCcw } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CapTier,
  StockAnalyticsRow,
  VolatilityFilters,
} from '../types/market.js';
import { FilterScanActionBar } from './FilterScanActionBar.js';
import {
  createDefaultMonthlyRsiFilter,
  formatMonthlyRsiCrossBadge,
  getMonthlyRsiPoint,
  MonthlyRsiFilterCard,
} from './MonthlyRsiFilterCard.js';
import { RsiMultiTfGrid } from './RsiMultiTfGrid.js';
import { useStockHover } from './StockHoverChart.js';
import { SkeletonBar, VolatilityTableRowsSkeleton } from './ViewSkeletonLoaders.js';

interface VolatilityWorkbenchViewProps {
  allStocks: StockAnalyticsRow[];
  filteredStocks: StockAnalyticsRow[];
  filters: VolatilityFilters;
  specialSessionNaRvol: boolean;
  isRefreshing?: boolean;
  onChangeFilters: (next: VolatilityFilters) => void;
  onResetFilters: () => void;
  onSelectStock: (symbol: string) => void;
}

export const VolatilityWorkbenchView: React.FC<VolatilityWorkbenchViewProps> = ({
  allStocks,
  filteredStocks,
  filters,
  specialSessionNaRvol,
  isRefreshing = false,
  onChangeFilters,
  onResetFilters,
  onSelectStock,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [draftFilters, setDraftFilters] = useState<VolatilityFilters>(filters);
  const [lastScannedIst, setLastScannedIst] = useState<string | null>(null);
  const [scanPulse, setScanPulse] = useState<boolean>(false);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftFilters(filters);
  }, [filters]);

  const updateDraftOrApply = (next: VolatilityFilters) => {
    setDraftFilters(next);
    if (autoRefresh) onChangeFilters(next);
  };

  const hasPendingChanges =
    !autoRefresh && JSON.stringify(draftFilters) !== JSON.stringify(filters);

  const handleSearchNow = () => {
    onChangeFilters(draftFilters);
    const ist = new Date(Date.now() + 19800 * 1000).toISOString().slice(11, 19);
    setLastScannedIst(ist);
    setScanPulse(true);
    setTimeout(() => setScanPulse(false), 700);
    resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const funnel = useMemo(() => {
    const gapWatch = allStocks.filter((s) => Math.abs(s.liveChangePct) >= 0.5).length;
    const liquidVol = filteredStocks.length;
    const roomValid = filteredStocks.filter(
      (s) => s.roomStatus === 'ROOM_AVAILABLE' && (s.liveRoomPoints ?? 0) >= s.minRoomRequired
    ).length;
    const highProb = filteredStocks.filter((s) => s.breakoutScore >= 72).length;
    return {
      universe: allStocks.length,
      gapWatch,
      liquidVol,
      roomValid,
      highProb,
    };
  }, [allStocks, filteredStocks]);

  const toggleTier = (tier: CapTier) => {
    const exists = draftFilters.capTiers.includes(tier);
    const next = exists
      ? draftFilters.capTiers.filter((t) => t !== tier)
      : [...draftFilters.capTiers, tier];
    updateDraftOrApply({
      ...draftFilters,
      capTiers: next.length > 0 ? next : ['LARGE', 'MID', 'SMALL'],
    });
  };

  return (
    <div className="p-4 space-y-4">
      {/* Signal Funnel Strip */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display font-semibold text-sm text-slate-100">
            Intraday Volatility, RVOL, Cash Shares &amp; MTF RSI Funnel
          </h2>
          <button
            type="button"
            onClick={onResetFilters}
            className="text-xs text-slate-400 hover:text-slate-100 flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Filters</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: 'F&O Universe', value: funnel.universe, pct: 100, color: 'bg-slate-500' },
            {
              label: 'Gap Watch (>=0.5%)',
              value: funnel.gapWatch,
              pct: (funnel.gapWatch / Math.max(1, funnel.universe)) * 100,
              color: 'bg-sky-500',
            },
            {
              label: 'Volatility Passed',
              value: funnel.liquidVol,
              pct: (funnel.liquidVol / Math.max(1, funnel.universe)) * 100,
              color: 'bg-indigo-500',
            },
            {
              label: 'Valid DARK/LIGHT Room',
              value: funnel.roomValid,
              pct: (funnel.roomValid / Math.max(1, funnel.universe)) * 100,
              color: 'bg-amber-500',
            },
            {
              label: 'High-Prob Breakouts',
              value: funnel.highProb,
              pct: (funnel.highProb / Math.max(1, funnel.universe)) * 100,
              color: 'bg-emerald-500',
            },
          ].map((step) => (
            <div key={step.label} className="bg-[#0B1120] border border-slate-800 rounded p-2.5">
              <div className="text-[11px] text-slate-400">{step.label}</div>
              <div className="font-mono-num text-lg font-semibold text-slate-100 mt-0.5">
                {isRefreshing ? <SkeletonBar className="h-5 w-12" /> : step.value}
              </div>
              <div className="mt-1.5 h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full ${
                    isRefreshing
                      ? 'bg-slate-700 animate-pulse motion-reduce:animate-none'
                      : step.color
                  }`}
                  style={{ width: `${Math.min(100, Math.max(3, step.pct))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Filter Workbench Grid */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-4 space-y-4">
        <div className="flex items-center gap-2 text-sm font-display font-semibold text-slate-100">
          <Filter className="w-4 h-4 text-sky-400" />
          <span>Refinement Parameters</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
          {/* Gap & Direction */}
          <div className="space-y-2.5 bg-[#0B1120] border border-slate-800 rounded p-3">
            <div className="font-semibold text-slate-200">Gap Band &amp; Side</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-slate-400">Min |Gap %|</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="15"
                  value={draftFilters.minGapPct}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({ ...draftFilters, minGapPct: Number(e.target.value) || 0 })
                  }
                  className="mt-1 w-full h-8 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Max |Gap %|</span>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="20"
                  value={draftFilters.maxGapPct}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({ ...draftFilters, maxGapPct: Number(e.target.value) || 15 })
                  }
                  className="mt-1 w-full h-8 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-400">Side</span>
              <div className="inline-flex rounded border border-slate-800 bg-[#0F172A] p-0.5">
                {(['ALL', 'CE', 'PE'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => updateDraftOrApply({ ...draftFilters, direction: d })}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      draftFilters.direction === d ? 'bg-slate-800 text-white' : 'text-slate-400'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">Prev Day</span>
              <div className="inline-flex rounded border border-slate-800 bg-[#0F172A] p-0.5">
                {(['ALL', 'PINCH', 'HOLD'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => updateDraftOrApply({ ...draftFilters, pinchHold: p })}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      draftFilters.pinchHold === p ? 'bg-slate-800 text-white' : 'text-slate-400'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Self-Adjustable Volume & RVOL */}
          <div className="space-y-2.5 bg-[#0B1120] border border-slate-800 rounded p-3">
            <div className="font-semibold text-slate-200">RVOL &amp; Cash Shares</div>
            <div>
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Min Cash Shares</span>
                <span className="font-mono-num text-slate-200">
                  {draftFilters.minCashShares.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-1">
                <input
                  type="range"
                  min="0"
                  max="1000000"
                  step="10000"
                  value={Math.min(1000000, draftFilters.minCashShares)}
                  onChange={(e) =>
                    updateDraftOrApply({ ...draftFilters, minCashShares: Number(e.target.value) })
                  }
                  className="flex-1 accent-sky-500"
                />
                <input
                  type="number"
                  step="5000"
                  min="0"
                  value={draftFilters.minCashShares}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({
                      ...draftFilters,
                      minCashShares: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-24 h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 text-right"
                />
              </div>
              <div className="flex gap-1 mt-1.5">
                {[0, 50000, 100000, 250000, 500000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => updateDraftOrApply({ ...draftFilters, minCashShares: v })}
                    className={`flex-1 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                      draftFilters.minCashShares === v
                        ? 'border-sky-600/70 bg-sky-950/50 text-sky-200'
                        : 'border-slate-800 bg-[#0F172A] text-slate-400'
                    }`}
                  >
                    {v === 0 ? '0' : `${v / 1000}k`}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <label className="block">
                <span className="text-[10px] text-slate-400">Min RVOL</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="20"
                  disabled={specialSessionNaRvol}
                  value={draftFilters.minTmRvol20}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({
                      ...draftFilters,
                      minTmRvol20: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-1 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 disabled:opacity-40"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Min 5m Accel</span>
                <input
                  type="number"
                  step="0.2"
                  min="0"
                  max="20"
                  value={draftFilters.minRvolAccel ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({
                      ...draftFilters,
                      minRvolAccel: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-1 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Min VOL60</span>
                <input
                  type="number"
                  step="0.2"
                  min="0"
                  max="15"
                  value={draftFilters.minVol60Burst}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({ ...draftFilters, minVol60Burst: Number(e.target.value) || 0 })
                  }
                  className="mt-1 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-800/80">
              <label className="block">
                <span className="text-[10px] text-slate-400">Min W-RVOL</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="20"
                  value={draftFilters.minWeeklyRvol ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({
                      ...draftFilters,
                      minWeeklyRvol: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-0.5 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Min W-RTurn</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="20"
                  value={draftFilters.minWeeklyRturnover ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({
                      ...draftFilters,
                      minWeeklyRturnover: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-0.5 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>
            <div className="flex gap-1">
              {[0, 1.2, 1.5, 2].map((v) => (
                <button
                  key={`vol-wrv-${v}`}
                  type="button"
                  onClick={() => updateDraftOrApply({ ...draftFilters, minWeeklyRvol: v })}
                  className={`flex-1 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                    (draftFilters.minWeeklyRvol ?? 0) === v
                      ? 'border-sky-600/70 bg-sky-950/50 text-sky-200'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400'
                  }`}
                >
                  {v === 0 ? 'W-Off' : `W${v}x`}
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between gap-2 pt-0.5 cursor-pointer">
              <span className="text-amber-300 font-medium">Rising / Late-Surge RVOL ↑ Only</span>
              <input
                type="checkbox"
                checked={Boolean(draftFilters.onlyRisingRvol)}
                onChange={(e) =>
                  updateDraftOrApply({ ...draftFilters, onlyRisingRvol: e.target.checked })
                }
                className="accent-amber-500"
              />
            </label>
          </div>

          {/* Volatility & Spread */}
          <div className="space-y-2.5 bg-[#0B1120] border border-slate-800 rounded p-3">
            <div className="font-semibold text-slate-200">ATR%, IV% &amp; Spread</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-slate-400">Min ATR %</span>
                <input
                  type="number"
                  step="0.2"
                  min="0"
                  max="10"
                  value={draftFilters.minAtrPct}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({ ...draftFilters, minAtrPct: Number(e.target.value) || 0 })
                  }
                  className="mt-1 w-full h-8 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Max Spread (bps)</span>
                <input
                  type="number"
                  step="50"
                  min="50"
                  max="2000"
                  value={draftFilters.maxSpreadBps}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({ ...draftFilters, maxSpreadBps: Number(e.target.value) || 800 })
                  }
                  className="mt-1 w-full h-8 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-slate-400">Min Opt IV %</span>
                <input
                  type="number"
                  step="2"
                  min="0"
                  max="100"
                  value={draftFilters.minIvPct}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({ ...draftFilters, minIvPct: Number(e.target.value) || 0 })
                  }
                  className="mt-1 w-full h-8 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Max Opt IV %</span>
                <input
                  type="number"
                  step="2"
                  min="10"
                  max="120"
                  value={draftFilters.maxIvPct}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({ ...draftFilters, maxIvPct: Number(e.target.value) || 90 })
                  }
                  className="mt-1 w-full h-8 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>
          </div>

          {/* Cap Tier & Room Gate */}
          <div className="space-y-2.5 bg-[#0B1120] border border-slate-800 rounded p-3">
            <div className="font-semibold text-slate-200">Cap Tier &amp; Cash Room</div>
            <div className="flex items-center gap-1.5">
              {(['LARGE', 'MID', 'SMALL'] as CapTier[]).map((t) => {
                const on = draftFilters.capTiers.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleTier(t)}
                    className={`flex-1 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                      on
                        ? 'bg-sky-950/50 border-sky-600/60 text-sky-200'
                        : 'bg-[#0F172A] border-slate-800 text-slate-500'
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
            <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
              <span className="text-slate-300">Valid Level Guy Room Only</span>
              <input
                type="checkbox"
                checked={draftFilters.onlyRoomAvailable}
                onChange={(e) =>
                  updateDraftOrApply({ ...draftFilters, onlyRoomAvailable: e.target.checked })
                }
                className="accent-sky-500"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-slate-400">Min Deliv %</span>
                <input
                  type="number"
                  step="5"
                  min="0"
                  max="100"
                  value={draftFilters.minDeliveryPct}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({ ...draftFilters, minDeliveryPct: Number(e.target.value) || 0 })
                  }
                  className="mt-1 w-full h-7 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Min OI Δ%</span>
                <input
                  type="number"
                  step="2"
                  min="-100"
                  max="100"
                  value={draftFilters.minOiChangePct}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateDraftOrApply({
                      ...draftFilters,
                      minOiChangePct: e.target.value === '' ? -100 : Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full h-7 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-slate-300">Breakout Score &ge; 70</span>
              <input
                type="checkbox"
                checked={draftFilters.onlyBreakoutGrade}
                onChange={(e) =>
                  updateDraftOrApply({ ...draftFilters, onlyBreakoutGrade: e.target.checked })
                }
                className="accent-sky-500"
              />
            </label>
          </div>
        </div>

        {/* Always-Visible Multi-Timeframe RSI Controls */}
        <RsiMultiTfGrid
          bounds={draftFilters.rsiBounds}
          onChange={(next) => updateDraftOrApply({ ...draftFilters, rsiBounds: next })}
          title="Intraday RSI Filters — All Timeframes Visible (1D · 4h · 1h · 15m · 5m · 1m · 1W)"
        />

        {/* Adjustable Monthly RSI (2–14 Candles) Filter */}
        <MonthlyRsiFilterCard
          value={draftFilters.monthlyRsi ?? createDefaultMonthlyRsiFilter()}
          onChange={(next) => updateDraftOrApply({ ...draftFilters, monthlyRsi: next })}
          stocks={allStocks}
          title="Intraday Monthly RSI Filter (2–14 Candles · CE 50–100 / PE 50–0 / 70 & 30)"
        />

        <FilterScanActionBar
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={() => {
            const next = !autoRefresh;
            setAutoRefresh(next);
            if (next) onChangeFilters(draftFilters);
          }}
          hasPendingChanges={hasPendingChanges}
          onSearchNow={handleSearchNow}
          onReset={onResetFilters}
          matchCount={filteredStocks.length}
          totalCount={allStocks.length}
          lastScannedIst={lastScannedIst}
          searchLabel="Search Volatility"
        />
      </div>

      {/* Filtered Volatility Results Table */}
      <div
        ref={resultsRef}
        className={`bg-[#0F172A] border border-slate-800 rounded overflow-hidden transition-shadow ${
          scanPulse ? 'ring-1 ring-sky-500/70' : ''
        }`}
      >
        <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#131C2E] flex items-center justify-between">
          <h3 className="font-display font-semibold text-sm text-slate-100">
            Refined Volatility Candidates (
            {isRefreshing ? <SkeletonBar className="h-3.5 w-7 mx-0.5" /> : filteredStocks.length})
          </h3>
          <span className="text-[11px] text-slate-400">
            Click any row to inspect 1m–1D levels &amp; frozen option milestones
          </span>
        </div>

        <div className="overflow-x-auto" aria-busy={isRefreshing}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
                <th className="py-2 px-3">Stock · Sector</th>
                <th className="py-2 px-3">Side · Flow</th>
                <th className="py-2 px-3 text-right">Move %</th>
                <th className="py-2 px-3 text-right">ATM Strike · Opt Price</th>
                <th className="py-2 px-3 text-right">Cash Shares</th>
                <th className="py-2 px-3 text-right">RVOL · W-RV · 5m</th>
                <th className="py-2 px-3 text-center">RSI (1D/4h/1h/15m/5m/1m · 1M)</th>
                <th className="py-2 px-3 text-right">OI Δ% (1D/5D)</th>
                <th className="py-2 px-3 text-right">Deliv %</th>
                <th className="py-2 px-3 text-right">ATR %</th>
                <th className="py-2 px-3 text-right">Opt IV %</th>
                <th className="py-2 px-3 text-right">Spr bps</th>
                <th className="py-2 px-3 text-right">Room</th>
                <th className="py-2 px-3 text-right">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {isRefreshing ? (
                <VolatilityTableRowsSkeleton
                  rowCount={Math.max(Math.min(filteredStocks.length, 80), 12)}
                />
              ) : (
                filteredStocks.slice(0, 80).map((r) => {
                return (
                  <tr
                    key={r.symbol}
                    {...getHoverProps(r.symbol)}
                    onClick={() => {
                      dismissHover();
                      onSelectStock(r.symbol);
                    }}
                    className="hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="py-2 px-3">
                      <div className="font-semibold text-slate-100">{r.symbol}</div>
                      <div className="text-[11px] text-slate-400">
                        {r.tier} · {r.sector}
                      </div>
                    </td>
                    <td className="py-2 px-3 font-mono-num">
                      <span
                        className={
                          r.side === 'CE'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-rose-400 font-semibold'
                        }
                      >
                        {r.side}
                      </span>{' '}
                      <span className="text-slate-400">· {r.microBadge}</span>
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono-num ${
                        r.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {r.liveChangePct >= 0 ? '+' : ''}
                      {r.liveChangePct.toFixed(2)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num">
                      <div className="flex items-center justify-end gap-1">
                        <span className="font-semibold text-sky-300">
                          ₹{r.option.strike.toLocaleString('en-IN')} {r.option.side}
                        </span>
                        <span className="font-semibold text-amber-300">
                          @ ₹{r.option.ltp.toFixed(2)}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        1-Lot ₹
                        {(
                          r.option.lotValue ?? Math.round(r.option.ltp * r.lotSize)
                        ).toLocaleString('en-IN')}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num text-slate-200">
                      {r.cashShares.toLocaleString('en-IN')}
                    </td>
                    <td
                      className="py-2 px-3 text-right font-mono-num"
                      title={`${r.rvolSurgeNote} · Weekly RVOL ${(r.weeklyRvol ?? 1).toFixed(2)}x · Weekly R-Turn ${(r.weeklyRturnover ?? 1).toFixed(2)}x`}
                    >
                      <div className="text-slate-200">
                        {specialSessionNaRvol || r.rvolTm20 === null
                          ? 'N/A'
                          : `${r.rvolTm20.toFixed(2)}x`}{' '}
                        <span
                          className={`text-[10px] ${
                            (r.weeklyRvol ?? 0) >= 1.5
                              ? 'text-sky-300 font-semibold'
                              : 'text-slate-400'
                          }`}
                        >
                          W{(r.weeklyRvol ?? 1).toFixed(1)}x
                        </span>
                      </div>
                      <div
                        className={`text-[10px] ${
                          r.lateStartSurge
                            ? 'text-amber-300 font-semibold'
                            : r.rvolTrend === 'SURGING'
                            ? 'text-emerald-400 font-semibold'
                            : r.rvolTrend === 'RISING'
                            ? 'text-sky-300'
                            : 'text-slate-500'
                        }`}
                      >
                        {r.lateStartSurge ? 'LATE · ' : ''}
                        {r.rvolTrend === 'SURGING' || r.rvolTrend === 'RISING' ? '↑ ' : ''}
                        5m {r.rvolAcceleration.toFixed(1)}x
                        {r.rvolRisingBars >= 2 ? ` (${r.rvolRisingBars}b)` : ''}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-center font-mono-num text-[10px] text-slate-300">
                      <div>
                        {r.mtfRsi['1D'].rsi14.toFixed(0)}/{r.mtfRsi['4h'].rsi14.toFixed(0)}/
                        {r.mtfRsi['1h'].rsi14.toFixed(0)}/{r.mtfRsi['15m'].rsi14.toFixed(0)}/
                        {r.mtfRsi['5m'].rsi14.toFixed(0)}/{r.mtfRsi['1m'].rsi14.toFixed(0)}
                      </div>
                      {(() => {
                        const mp = filters.monthlyRsi?.period ?? 2;
                        const pt = getMonthlyRsiPoint(r, mp);
                        const cross = formatMonthlyRsiCrossBadge(r, mp);
                        if (!pt) return null;
                        return (
                          <div className="text-[9.5px] mt-0.5">
                            {cross ? (
                              <span className={cross.toneClass}>
                                {cross.label} ({pt.current.toFixed(0)})
                              </span>
                            ) : (
                              <span
                                className={
                                  pt.current >= 70
                                    ? 'text-emerald-300'
                                    : pt.current <= 30
                                    ? 'text-rose-300'
                                    : pt.current >= 50
                                    ? 'text-purple-300'
                                    : 'text-slate-400'
                                }
                              >
                                1M({mp}) {pt.current.toFixed(0)}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num">
                      <span
                        className={
                          (r.oiChange1dPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }
                      >
                        {r.oiChange1dPct !== null
                          ? `${r.oiChange1dPct >= 0 ? '+' : ''}${r.oiChange1dPct.toFixed(1)}%`
                          : '—'}
                      </span>
                      <span className="text-[10px] text-slate-500 block">
                        5D{' '}
                        {r.oiChange5dPct !== null
                          ? `${r.oiChange5dPct >= 0 ? '+' : ''}${r.oiChange5dPct.toFixed(1)}%`
                          : '—'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num text-amber-300">
                      {r.deliveryPct !== null ? `${r.deliveryPct.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num text-slate-300">
                      {r.atrPct.toFixed(2)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num text-slate-300">
                      {r.option.ivPct.toFixed(1)}%
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono-num ${
                        r.option.spreadBps < 800 ? 'text-slate-300' : 'text-amber-400'
                      }`}
                    >
                      {r.option.spreadBps}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num text-slate-300">
                      {r.liveRoomPoints !== null
                        ? `${r.liveRoomPoints.toFixed(1)}pt (${r.targetSource})`
                        : 'NO_LVL'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num font-semibold text-sky-400">
                      {r.breakoutScore}
                    </td>
                    </tr>
                  );
                })
              )}
              {!isRefreshing && filteredStocks.length === 0 && (
                <tr>
                  <td colSpan={14} className="py-10 text-center text-slate-400">
                    No symbols pass these volatility, RVOL, Cash Shares, or RSI constraints.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
