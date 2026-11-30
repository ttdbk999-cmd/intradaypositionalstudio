import { AlertTriangle, BarChart3, CheckCircle2, SlidersHorizontal, TrendingUp } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  CapTier,
  Side,
  W1W4AllDaysResponse,
  W1W4RecordEntry,
  W1W4WindowId,
} from '../types/market.js';
import {
  type AnalyzerMetricMode,
  type ConditionBucketStats,
  type CustomSetupQuery,
  evaluateCustomConditions,
  runProfitConditionsAnalysis,
  TIME_SLOT_ORDER,
  type TimeSlotId,
} from '../utils/w1w4Analyzer.js';
import { useStockHover } from './StockHoverChart.js';

interface W1W4ProfitAnalyzerPanelProps {
  selectedDate: string;
  dayRecords: W1W4RecordEntry[];
  allDaysData: W1W4AllDaysResponse | null;
  loadingAllDays: boolean;
  onSelectStock: (symbol: string) => void;
}

function fmtRs(val: number): string {
  const abs = Math.abs(Math.round(val)).toLocaleString('en-IN');
  return `${val >= 0 ? '+' : '-'}₹${abs}`;
}

function verdictClass(verdict: ConditionBucketStats['verdict']): string {
  switch (verdict) {
    case 'STRONG EDGE':
      return 'text-emerald-400 font-semibold';
    case 'POSITIVE':
      return 'text-sky-300 font-medium';
    case 'AVOID':
      return 'text-rose-400 font-semibold';
    default:
      return 'text-slate-400';
  }
}

export const W1W4ProfitAnalyzerPanel: React.FC<W1W4ProfitAnalyzerPanelProps> = ({
  selectedDate,
  dayRecords,
  allDaysData,
  loadingAllDays,
  onSelectStock,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [scope, setScope] = useState<'ALL_DAYS' | 'SELECTED_DAY'>('ALL_DAYS');
  const [metricMode, setMetricMode] = useState<AnalyzerMetricMode>('LIVE_PNL');
  const [excludeFlickers, setExcludeFlickers] = useState<boolean>(true);
  const [query, setQuery] = useState<CustomSetupQuery>({
    timeSlot: 'ALL',
    firstWindow: 'ALL',
    side: 'ALL',
    rvolBand: 'ALL',
    levelGuy: 'ALL',
    tier: 'ALL',
  });

  const rawRows = useMemo(() => {
    if (scope === 'ALL_DAYS' && allDaysData?.records) {
      return allDaysData.records;
    }
    return dayRecords;
  }, [scope, allDaysData, dayRecords]);

  const rows = useMemo(
    () => (excludeFlickers ? rawRows.filter((r) => r.active || r.totalMinutes >= 0.5) : rawRows),
    [rawRows, excludeFlickers]
  );

  const analysis = useMemo(
    () => runProfitConditionsAnalysis(rows, metricMode),
    [rows, metricMode]
  );

  const customEval = useMemo(
    () => evaluateCustomConditions(rows, query, metricMode),
    [rows, query, metricMode]
  );

  const renderFactorTable = (title: string, subtitle: string, buckets: ConditionBucketStats[]) => {
    const maxAbs = Math.max(
      1000,
      ...buckets.map((b) => Math.abs(metricMode === 'PEAK_PNL' ? b.avgPeakRs : b.avgPnlRs))
    );
    return (
      <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h4 className="font-display font-semibold text-xs text-slate-100">{title}</h4>
            <div className="text-[10.5px] text-slate-400">{subtitle}</div>
          </div>
          <span className="text-[10px] font-mono-num text-slate-500">
            {buckets.length} groups
          </span>
        </div>
        {buckets.length === 0 ? (
          <div className="p-4 text-xs text-slate-500">No sample data in this group yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[10.5px] font-semibold text-slate-400 bg-[#0B1120]">
                  <th className="py-2 px-3">Condition</th>
                  <th className="py-2 px-2 text-right">Trades</th>
                  <th className="py-2 px-2 text-right">Win %</th>
                  <th className="py-2 px-2.5 text-right">
                    {metricMode === 'PEAK_PNL' ? 'Avg Peak' : 'Avg 1-Lot'}
                  </th>
                  <th className="py-2 px-2.5 text-right">Net P&amp;L</th>
                  <th className="py-2 px-3 text-right">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono-num">
                {buckets.map((b) => {
                  const primaryVal = metricMode === 'PEAK_PNL' ? b.avgPeakRs : b.avgPnlRs;
                  const barPct = Math.min(100, (Math.abs(primaryVal) / maxAbs) * 100);
                  return (
                    <tr key={b.key} className="hover:bg-slate-800/35">
                      <td className="py-2 px-3">
                        <div className="text-slate-100 font-semibold">{b.label}</div>
                        <div className="text-[10px] font-sans text-slate-400">
                          {b.sublabel ? `${b.sublabel} · ` : ''}
                          Avg hold {b.avgHoldMin.toFixed(1)}m
                          {b.bestSymbol ? ` · Top ${b.bestSymbol}` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right text-slate-300">{b.count}</td>
                      <td className="py-2 px-2 text-right">
                        <span
                          className={
                            b.winRatePct >= 55
                              ? 'text-emerald-400 font-semibold'
                              : b.winRatePct >= 42
                              ? 'text-slate-200'
                              : 'text-rose-400'
                          }
                        >
                          {b.winRatePct.toFixed(0)}%
                        </span>
                      </td>
                      <td className="py-2 px-2.5 text-right">
                        <div
                          className={
                            primaryVal >= 0
                              ? 'text-emerald-400 font-semibold'
                              : 'text-rose-400 font-semibold'
                          }
                        >
                          {fmtRs(primaryVal)}
                        </div>
                        <div className="w-20 ml-auto h-1 bg-slate-800 rounded overflow-hidden mt-1">
                          <div
                            className={primaryVal >= 0 ? 'h-full bg-emerald-500' : 'h-full bg-rose-500'}
                            style={{ width: `${Math.max(4, barPct)}%` }}
                          />
                        </div>
                      </td>
                      <td
                        className={`py-2 px-2.5 text-right ${
                          b.netPnlRs >= 0 ? 'text-emerald-300/90' : 'text-rose-300/90'
                        }`}
                      >
                        {fmtRs(b.netPnlRs)}
                      </td>
                      <td className={`py-2 px-3 text-right text-[10.5px] ${verdictClass(b.verdict)}`}>
                        {b.verdict}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  };

  const hasCustomFilter = Object.values(query).some((v) => v !== 'ALL');

  return (
    <div className="space-y-4">
      {/* Analyzer Control Header */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-sky-400 shrink-0" />
            <h3 className="font-display font-semibold text-sm text-slate-100">
              Profit Conditions Analyzer — When Do W1–W4 Entries Yield Profit?
            </h3>
          </div>
          <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
            Analyzing {rows.length} sustained entries
            {scope === 'ALL_DAYS'
              ? ` across ${allDaysData?.availableDates.length ?? 1} recorded NSE sessions`
              : ` from ${selectedDate}`}
            {loadingAllDays && scope === 'ALL_DAYS' ? ' · Syncing multi-day history...' : ''}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono-num">
          {/* Scope: All Days vs Selected Day */}
          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setScope('ALL_DAYS')}
              className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap ${
                scope === 'ALL_DAYS'
                  ? 'bg-sky-700 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All Saved Days ({allDaysData?.availableDates.length ?? 1})
            </button>
            <button
              type="button"
              onClick={() => setScope('SELECTED_DAY')}
              className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap ${
                scope === 'SELECTED_DAY'
                  ? 'bg-sky-700 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Only {selectedDate}
            </button>
          </div>

          {/* Metric Basis: Live P&L vs Peak P&L */}
          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setMetricMode('LIVE_PNL')}
              className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap ${
                metricMode === 'LIVE_PNL'
                  ? 'bg-emerald-700 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Close / Live 1-Lot P&amp;L
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('PEAK_PNL')}
              className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap ${
                metricMode === 'PEAK_PNL'
                  ? 'bg-emerald-700 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Peak Potential P&amp;L
            </button>
          </div>

          {/* Flicker filter */}
          <button
            type="button"
            onClick={() => setExcludeFlickers((v) => !v)}
            className={`px-2.5 py-1 rounded border text-[11px] cursor-pointer whitespace-nowrap ${
              excludeFlickers
                ? 'border-emerald-700/70 bg-emerald-950/40 text-emerald-200 font-semibold'
                : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
            }`}
          >
            {excludeFlickers ? 'Sustained ≥0.5m Only' : 'Include <0.5m Flickers'}
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="bg-[#0F172A] border border-slate-800 rounded p-10 text-center text-xs text-slate-400">
          No recorded W1–W4 trades available to analyze yet.
        </div>
      ) : (
        <>
          {/* Automatic Key Edge Takeaways */}
          {analysis.keyTakeaways.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {analysis.keyTakeaways.map((t) => {
                const titleColor =
                  t.tone === 'emerald'
                    ? 'text-emerald-400'
                    : t.tone === 'sky'
                    ? 'text-sky-300'
                    : t.tone === 'amber'
                    ? 'text-amber-300'
                    : 'text-rose-400';
                return (
                  <div
                    key={t.title}
                    className="bg-[#0F172A] border border-slate-800 rounded p-3 space-y-1"
                  >
                    <div className={`text-xs font-semibold ${titleColor}`}>{t.title}</div>
                    <div className="text-[11px] font-mono-num text-slate-300">{t.detail}</div>
                  </div>
                );
              })}
            </div>
          )}

          {/* High-Edge Winning Playbooks & Leak Conditions */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
              <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                  <h4 className="font-display font-semibold text-xs text-emerald-300">
                    Highest-Profit Condition Playbooks (Min 3 Trades)
                  </h4>
                </div>
                <span className="text-[10px] font-mono-num text-slate-400">
                  Ranked by Win% × Expectancy
                </span>
              </div>
              {analysis.winningPlaybooks.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">
                  Need at least 3 matching trades in a condition group to qualify as a winning
                  playbook.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/70">
                  {analysis.winningPlaybooks.map((p, idx) => (
                    <div
                      key={p.id}
                      className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-[10.5px] text-emerald-400 font-bold">
                            #{idx + 1}
                          </span>
                          <span className="font-semibold text-slate-100">
                            {p.conditions.join(' · ')}
                          </span>
                        </div>
                        <div className="text-[10.5px] font-mono-num text-slate-400">
                          {p.stats.count} trades · {p.stats.winRatePct.toFixed(0)}% win rate · PF{' '}
                          {p.stats.profitFactor === null
                            ? '—'
                            : p.stats.profitFactor >= 99
                            ? '∞'
                            : `${p.stats.profitFactor.toFixed(2)}x`}{' '}
                          · Top: {p.sampleSymbols.join(', ')}
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <div className="text-emerald-400 font-semibold">
                          Avg{' '}
                          {fmtRs(
                            metricMode === 'PEAK_PNL' ? p.stats.avgPeakRs : p.stats.avgPnlRs
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Net {fmtRs(p.stats.netPnlRs)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
              <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  <h4 className="font-display font-semibold text-xs text-rose-300">
                    Conditions to Avoid / Profit Leaks (Min 3 Trades)
                  </h4>
                </div>
                <span className="text-[10px] font-mono-num text-slate-400">
                  Lowest expectancy setups
                </span>
              </div>
              {analysis.avoidConditions.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">
                  No losing multi-factor leak clusters found in this dataset.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/70">
                  {analysis.avoidConditions.map((p) => (
                    <div
                      key={p.id}
                      className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="font-semibold text-slate-100">
                          {p.conditions.join(' · ')}
                        </div>
                        <div className="text-[10.5px] font-mono-num text-slate-400">
                          {p.stats.count} trades · {p.stats.winRatePct.toFixed(0)}% win rate · Avg
                          hold {p.stats.avgHoldMin.toFixed(1)}m · Peak Avg +₹
                          {p.stats.avgPeakRs.toLocaleString('en-IN')}
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <div className="text-rose-400 font-semibold">
                          Avg {fmtRs(p.stats.avgPnlRs)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Net {fmtRs(p.stats.netPnlRs)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Interactive Entry Condition Checker ("Should I Take This Entry?") */}
          <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                <h4 className="font-display font-semibold text-xs text-slate-100">
                  Entry Timing &amp; Condition Checker — Test Whether to Take an Entry
                </h4>
              </div>
              {hasCustomFilter && (
                <button
                  type="button"
                  onClick={() =>
                    setQuery({
                      timeSlot: 'ALL',
                      firstWindow: 'ALL',
                      side: 'ALL',
                      rvolBand: 'ALL',
                      levelGuy: 'ALL',
                      tier: 'ALL',
                    })
                  }
                  className="text-[11px] font-mono-num text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  Reset Conditions
                </button>
              )}
            </div>

            <div className="p-3.5 space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Entry Time (IST)</span>
                  <select
                    value={query.timeSlot}
                    onChange={(e) =>
                      setQuery((q) => ({ ...q, timeSlot: e.target.value as 'ALL' | TimeSlotId }))
                    }
                    className="w-full h-8 px-2 rounded border border-slate-800 bg-[#0B1120] text-slate-100 font-mono-num text-xs focus:outline-none focus:border-sky-600"
                  >
                    <option value="ALL">Any Time</option>
                    {TIME_SLOT_ORDER.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">First Window</span>
                  <select
                    value={query.firstWindow}
                    onChange={(e) =>
                      setQuery((q) => ({
                        ...q,
                        firstWindow: e.target.value as 'ALL' | W1W4WindowId,
                      }))
                    }
                    className="w-full h-8 px-2 rounded border border-slate-800 bg-[#0B1120] text-slate-100 font-mono-num text-xs focus:outline-none focus:border-sky-600"
                  >
                    <option value="ALL">Any (W1–W4)</option>
                    <option value="W1">W1</option>
                    <option value="W2">W2</option>
                    <option value="W3">W3</option>
                    <option value="W4">W4</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Side</span>
                  <select
                    value={query.side}
                    onChange={(e) =>
                      setQuery((q) => ({ ...q, side: e.target.value as 'ALL' | Side }))
                    }
                    className="w-full h-8 px-2 rounded border border-slate-800 bg-[#0B1120] text-slate-100 font-mono-num text-xs focus:outline-none focus:border-sky-600"
                  >
                    <option value="ALL">CE + PE</option>
                    <option value="CE">CE Only</option>
                    <option value="PE">PE Only</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Entry RVOL</span>
                  <select
                    value={query.rvolBand}
                    onChange={(e) =>
                      setQuery((q) => ({
                        ...q,
                        rvolBand: e.target.value as CustomSetupQuery['rvolBand'],
                      }))
                    }
                    className="w-full h-8 px-2 rounded border border-slate-800 bg-[#0B1120] text-slate-100 font-mono-num text-xs focus:outline-none focus:border-sky-600"
                  >
                    <option value="ALL">Any RVOL</option>
                    <option value="GE_2_5">High (≥ 2.5x)</option>
                    <option value="1_5_TO_2_5">Medium (1.5–2.5x)</option>
                    <option value="LT_1_5">Low (&lt; 1.5x)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Level Guy Room</span>
                  <select
                    value={query.levelGuy}
                    onChange={(e) =>
                      setQuery((q) => ({
                        ...q,
                        levelGuy: e.target.value as CustomSetupQuery['levelGuy'],
                      }))
                    }
                    className="w-full h-8 px-2 rounded border border-slate-800 bg-[#0B1120] text-slate-100 font-mono-num text-xs focus:outline-none focus:border-sky-600"
                  >
                    <option value="ALL">Any Room</option>
                    <option value="VALID">Valid Room Only</option>
                    <option value="THIN">No / Thin Room</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-400 block">Cap Tier</span>
                  <select
                    value={query.tier}
                    onChange={(e) =>
                      setQuery((q) => ({ ...q, tier: e.target.value as 'ALL' | CapTier }))
                    }
                    className="w-full h-8 px-2 rounded border border-slate-800 bg-[#0B1120] text-slate-100 font-mono-num text-xs focus:outline-none focus:border-sky-600"
                  >
                    <option value="ALL">All Tiers</option>
                    <option value="LARGE">LARGE</option>
                    <option value="MID">MID</option>
                    <option value="SMALL">SMALL</option>
                  </select>
                </label>
              </div>

              {/* Result Bar for Tested Conditions */}
              <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4 font-mono-num text-xs">
                <div className="flex flex-wrap items-center gap-5">
                  <div>
                    <div className="text-[10px] font-sans text-slate-400">Historical Verdict</div>
                    <div
                      className={`text-sm font-bold flex items-center gap-1.5 ${verdictClass(
                        customEval.stats.verdict
                      )}`}
                    >
                      {customEval.stats.verdict === 'STRONG EDGE' && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                      <span>
                        {customEval.stats.count < 3
                          ? `LOW SAMPLE (${customEval.stats.count})`
                          : customEval.stats.verdict}
                      </span>
                    </div>
                  </div>
                  <div className="border-l border-slate-800 pl-4">
                    <div className="text-[10px] font-sans text-slate-400">Matches</div>
                    <div className="text-sm font-semibold text-slate-100">
                      {customEval.stats.count} trades
                    </div>
                  </div>
                  <div className="border-l border-slate-800 pl-4">
                    <div className="text-[10px] font-sans text-slate-400">Win Rate</div>
                    <div className="text-sm font-semibold text-slate-100">
                      {customEval.stats.winRatePct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="border-l border-slate-800 pl-4">
                    <div className="text-[10px] font-sans text-slate-400">Avg 1-Lot Opt P&amp;L</div>
                    <div
                      className={`text-sm font-semibold ${
                        customEval.stats.avgPnlRs >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {fmtRs(customEval.stats.avgPnlRs)}
                    </div>
                  </div>
                  <div className="border-l border-slate-800 pl-4">
                    <div className="text-[10px] font-sans text-slate-400">Avg Peak Potential</div>
                    <div className="text-sm font-semibold text-emerald-300">
                      +₹{customEval.stats.avgPeakRs.toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>

                {customEval.matches.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-sans text-slate-400 mr-1">Top matches:</span>
                    {customEval.matches.slice(0, 5).map((m) => (
                      <button
                        key={`${m.date}-${m.symbol}-${m.side}`}
                        type="button"
                        {...getHoverProps(m.symbol)}
                        onClick={() => {
                          dismissHover();
                          onSelectStock(m.symbol);
                        }}
                        className="px-2 py-0.5 rounded border border-slate-800 bg-[#0B1120] hover:border-sky-600 text-[10.5px] text-slate-200 cursor-pointer"
                      >
                        {m.symbol} {m.side}{' '}
                        <span
                          className={
                            (m.estLotPnlRs ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {fmtRs(m.estLotPnlRs ?? 0)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 8 Quantitative Factor Breakdown Tables in Clean 2-Column Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {renderFactorTable(
              '1. By Entry Time Slot (IST)',
              'Exact clock hours that produce profitable vs fading option entries',
              analysis.byTimeSlot
            )}
            {renderFactorTable(
              '2. By First Window Entered (W1–W4)',
              'Comparing initial entry seat when stock first enters the wall',
              analysis.byFirstWindow
            )}
            {renderFactorTable(
              '3. By Dwell / Hold Duration in Wall',
              'Quick exits (<5m) vs sustained momentum stays (15m–45m+)',
              analysis.byHoldDuration
            )}
            {renderFactorTable(
              '4. By Entry RVOL Strength',
              'Relative volume at the moment the stock arrived in W1–W4',
              analysis.byRvol
            )}
            {renderFactorTable(
              '5. By Level Guy Room at Entry',
              'DARK vs LIGHT valid room vs NO/THIN room entries',
              analysis.byLevelGuy
            )}
            {renderFactorTable(
              '6. By Window Progression Path',
              'Stocks climbing into W1 or crossing 2+ windows vs single-window stays',
              analysis.byProgression
            )}
            {renderFactorTable(
              '7. By Side (CE / PE) & Cap Tier',
              'Comparing directional side and Large / Mid / Small cap performance',
              [...analysis.bySide, ...analysis.byTier]
            )}
            {renderFactorTable(
              '8. By Sector',
              'Sectors generating highest option P&L (e.g. REALTY, IT, METAL, AUTO)',
              analysis.bySector.slice(0, 12)
            )}
          </div>
        </>
      )}
    </div>
  );
};
