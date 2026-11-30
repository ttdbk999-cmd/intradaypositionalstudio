import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Check,
  History,
  LineChart,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  PositionalBacktestDetection,
  PositionalBacktestRequest,
  PositionalBacktestResponse,
  Side,
} from '../types/market.js';
import { useStockHover } from './StockHoverChart.js';

interface PositionalBacktestPanelProps {
  initialMinWeeklyRvol: number;
  initialMinWeeklyRturnover: number;
  initialMinWeek1Rvol?: number;
  initialMinWeek1Rturnover?: number;
  onSelectStock: (symbol: string) => void;
  onApplyWeeklyFiltersToLive: (
    minWeeklyRvol: number,
    minWeeklyRturnover: number,
    minWeek1Rvol: number,
    minWeek1Rturnover: number
  ) => void;
}

const DEFAULT_BT_PARAMS: PositionalBacktestRequest = {
  lookbackTradingDays: 22,
  side: 'BOTH',
  detectionMode: 'EARLY_IGNITION',
  minWeeklyRvol: 1.4,
  minWeeklyRturnover: 1.4,
  minWeek1Rvol: 0,
  minWeek1Rturnover: 0,
  minDailyRvol: 1.3,
  ceMinDailyRsi: 55,
  peMaxDailyRsi: 45,
  requireBreakout: true,
  firstDetectionOnly: true,
};

type BacktestSortKey =
  | 'DATE_DESC'
  | 'RETURN_DESC'
  | 'MFE_DESC'
  | 'W_RVOL_DESC'
  | 'W_RTURN_DESC'
  | 'W1_RVOL_DESC';
type OutcomeFilter = 'ALL' | 'RUNNER' | 'WIN' | 'LOSS' | 'OPEN';

const LOOKBACK_PRESETS = [
  { days: 10, label: '2W (10D)' },
  { days: 22, label: '1M (22D)' },
  { days: 44, label: '2M (44D)' },
  { days: 60, label: '3M (60D)' },
];

const WEEKLY_MULT_PRESETS = [0, 1.2, 1.5, 2, 3];

export const PositionalBacktestPanel: React.FC<PositionalBacktestPanelProps> = ({
  initialMinWeeklyRvol,
  initialMinWeeklyRturnover,
  initialMinWeek1Rvol = 0,
  initialMinWeek1Rturnover = 0,
  onSelectStock,
  onApplyWeeklyFiltersToLive,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [params, setParams] = useState<PositionalBacktestRequest>(() => ({
    ...DEFAULT_BT_PARAMS,
    minWeeklyRvol: initialMinWeeklyRvol > 0 ? initialMinWeeklyRvol : DEFAULT_BT_PARAMS.minWeeklyRvol,
    minWeeklyRturnover:
      initialMinWeeklyRturnover > 0
        ? initialMinWeeklyRturnover
        : DEFAULT_BT_PARAMS.minWeeklyRturnover,
    minWeek1Rvol: initialMinWeek1Rvol > 0 ? initialMinWeek1Rvol : 0,
    minWeek1Rturnover: initialMinWeek1Rturnover > 0 ? initialMinWeek1Rturnover : 0,
  }));
  const [result, setResult] = useState<PositionalBacktestResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState<string>('');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('ALL');
  const [sortBy, setSortBy] = useState<BacktestSortKey>('DATE_DESC');
  const [appliedToast, setAppliedToast] = useState<boolean>(false);

  const runBacktest = useCallback(async (reqParams: PositionalBacktestRequest) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/market/positional-backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqParams),
      });
      if (!resp.ok) {
        throw new Error(`Backtest request failed (${resp.status})`);
      }
      const data = (await resp.json()) as PositionalBacktestResponse;
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run positional backtest');
    } finally {
      setLoading(false);
    }
  }, []);

  // Auto-run once on mount so user immediately sees 1-month detections to cross-verify
  useEffect(() => {
    void runBacktest(params);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredDetections = useMemo<PositionalBacktestDetection[]>(() => {
    if (!result) return [];
    const q = search.trim().toUpperCase();
    return result.detections
      .filter((d) => {
        if (outcomeFilter !== 'ALL' && d.outcome !== outcomeFilter) return false;
        if (q && !d.symbol.includes(q) && !d.sector.toUpperCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'RETURN_DESC') return b.currentReturnPct - a.currentReturnPct;
        if (sortBy === 'MFE_DESC') return b.mfePct - a.mfePct;
        if (sortBy === 'W_RVOL_DESC') return b.weeklyRvolAtDetect - a.weeklyRvolAtDetect;
        if (sortBy === 'W_RTURN_DESC')
          return b.weeklyRturnoverAtDetect - a.weeklyRturnoverAtDetect;
        if (sortBy === 'W1_RVOL_DESC')
          return (b.week1RvolAtDetect ?? 0) - (a.week1RvolAtDetect ?? 0);
        if (b.detectedTs !== a.detectedTs) return b.detectedTs - a.detectedTs;
        return b.weeklyRturnoverAtDetect - a.weeklyRturnoverAtDetect;
      });
  }, [result, search, outcomeFilter, sortBy]);

  const handleApplyToLive = () => {
    onApplyWeeklyFiltersToLive(
      params.minWeeklyRvol,
      params.minWeeklyRturnover,
      params.minWeek1Rvol ?? 0,
      params.minWeek1Rturnover ?? 0
    );
    setAppliedToast(true);
    setTimeout(() => setAppliedToast(false), 2400);
  };

  const handleResetParams = () => {
    setParams(DEFAULT_BT_PARAMS);
    void runBacktest(DEFAULT_BT_PARAMS);
  };

  const summary = result?.summary;

  return (
    <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 py-3 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <History className="w-4 h-4 text-sky-400 shrink-0" />
          <div>
            <h3 className="font-display font-semibold text-sm text-slate-100">
              1-Month Positional Backtest &amp; Cross-Verify (Weekly RVOL · Weekly R-Turnover)
            </h3>
            <p className="text-[11px] text-slate-400">
              Zero-look-ahead scan over real NSE daily bars — verifies exact detection date, weekly
              pace-adjusted RVOL &amp; R-Turnover on trigger day, and subsequent peak move.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleApplyToLive}
            className="h-8 px-3 rounded border border-emerald-700/70 bg-emerald-950/40 hover:bg-emerald-950/70 text-xs font-medium text-emerald-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            title="Copy tested Min Weekly RVOL and Min Weekly R-Turnover into live CE & PE Positional filters"
          >
            {appliedToast ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Applied to Live CE &amp; PE</span>
              </>
            ) : (
              <>
                <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                <span>Apply Weekly Filters to Live Scanner</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleResetParams}
            disabled={loading}
            className="h-8 px-2.5 rounded border border-slate-700 bg-[#0B1120] hover:border-slate-600 text-xs text-slate-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={() => void runBacktest(params)}
            disabled={loading}
            className="h-8 px-3.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors"
          >
            <Play className={`w-3.5 h-3.5 ${loading ? 'animate-pulse' : ''}`} />
            <span>{loading ? 'Scanning 212+ Stocks...' : 'Run Backtest'}</span>
          </button>
        </div>
      </div>

      {/* Adjustable Backtest Parameters Grid */}
      <div className="p-3.5 border-b border-slate-800 bg-[#0F172A] grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
        {/* Card 1: Weekly RVOL & Weekly R-Turnover */}
        <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5">
          <div className="font-semibold text-slate-200">Weekly RVOL &amp; R-Turnover</div>

          <div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Min Weekly RVOL</span>
              <span className="font-mono-num text-sky-400 font-semibold">
                {params.minWeeklyRvol.toFixed(1)}x
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <input
                type="range"
                min="0"
                max="6"
                step="0.1"
                value={Math.min(6, params.minWeeklyRvol)}
                onChange={(e) =>
                  setParams((p) => ({ ...p, minWeeklyRvol: Number(e.target.value) }))
                }
                className="flex-1 accent-sky-500"
              />
              <input
                type="number"
                step="0.1"
                min="0"
                max="20"
                value={params.minWeeklyRvol}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    minWeeklyRvol: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-16 h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 text-right"
              />
            </div>
            <div className="flex gap-1 mt-1">
              {WEEKLY_MULT_PRESETS.map((v) => (
                <button
                  key={`wrv-${v}`}
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, minWeeklyRvol: v }))}
                  className={`flex-1 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                    params.minWeeklyRvol === v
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
              <span className="font-mono-num text-amber-300 font-semibold">
                {params.minWeeklyRturnover.toFixed(1)}x
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <input
                type="range"
                min="0"
                max="6"
                step="0.1"
                value={Math.min(6, params.minWeeklyRturnover)}
                onChange={(e) =>
                  setParams((p) => ({ ...p, minWeeklyRturnover: Number(e.target.value) }))
                }
                className="flex-1 accent-amber-500"
              />
              <input
                type="number"
                step="0.1"
                min="0"
                max="20"
                value={params.minWeeklyRturnover}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    minWeeklyRturnover: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-16 h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 text-right"
              />
            </div>
            <div className="flex gap-1 mt-1">
              {WEEKLY_MULT_PRESETS.map((v) => (
                <button
                  key={`wrt-${v}`}
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, minWeeklyRturnover: v }))}
                  className={`flex-1 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                    params.minWeeklyRturnover === v
                      ? 'border-amber-600/70 bg-amber-950/40 text-amber-200'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400'
                  }`}
                >
                  {v === 0 ? 'Off' : `${v}x`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Card 2: Lookback Window & Side */}
        <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5">
          <div className="font-semibold text-slate-200">Lookback Window &amp; Direction</div>

          <div>
            <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
              <span>Test Period (Trading Days)</span>
              <span className="font-mono-num text-slate-200">{params.lookbackTradingDays}d</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {LOOKBACK_PRESETS.map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, lookbackTradingDays: opt.days }))}
                  className={`py-1 rounded text-[10px] font-mono-num border cursor-pointer ${
                    params.lookbackTradingDays === opt.days
                      ? 'border-sky-600/70 bg-sky-950/50 text-sky-200 font-semibold'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-400 mb-1">Side Filter</div>
            <div className="grid grid-cols-3 gap-1">
              {(['BOTH', 'CE', 'PE'] as Array<'BOTH' | Side>).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, side: s }))}
                  className={`py-1 rounded text-[11px] font-mono-num border cursor-pointer ${
                    params.side === s
                      ? s === 'CE'
                        ? 'border-emerald-700/70 bg-emerald-950/50 text-emerald-200 font-semibold'
                        : s === 'PE'
                        ? 'border-rose-700/70 bg-rose-950/50 text-rose-200 font-semibold'
                        : 'border-sky-600/70 bg-sky-950/50 text-sky-200 font-semibold'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400'
                  }`}
                >
                  {s === 'BOTH' ? 'CE + PE' : `${s} Only`}
                </button>
              ))}
            </div>
          </div>

          <div className="text-[10.5px] text-slate-400 leading-relaxed">
            Rolling 5-day recency-weighted weekly pace vs prior 4 weeks eliminates quiet Mon–Wed
            calendar drag so Thu/Fri breakouts trigger on Day 1.
          </div>
        </div>

        {/* Card 3: Daily Confirmation Filters */}
        <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5">
          <div className="font-semibold text-slate-200">Trigger-Day Daily Filters</div>

          <div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Min Daily RVOL (vs 20D Avg)</span>
              <span className="font-mono-num text-sky-400">{params.minDailyRvol.toFixed(1)}x</span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <input
                type="range"
                min="0"
                max="5"
                step="0.1"
                value={Math.min(5, params.minDailyRvol)}
                onChange={(e) =>
                  setParams((p) => ({ ...p, minDailyRvol: Number(e.target.value) }))
                }
                className="flex-1 accent-sky-500"
              />
              <input
                type="number"
                step="0.1"
                min="0"
                max="20"
                value={params.minDailyRvol}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    minDailyRvol: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-16 h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 text-right"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[11px] text-emerald-400">CE Daily RSI &ge;</span>
              <input
                type="number"
                min="30"
                max="90"
                value={params.ceMinDailyRsi}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    ceMinDailyRsi: Math.max(30, Math.min(90, Number(e.target.value) || 60)),
                  }))
                }
                className="mt-1 w-full h-7 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-rose-400">PE Daily RSI &le;</span>
              <input
                type="number"
                min="10"
                max="70"
                value={params.peMaxDailyRsi}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    peMaxDailyRsi: Math.max(10, Math.min(70, Number(e.target.value) || 40)),
                  }))
                }
                className="mt-1 w-full h-7 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
              />
            </label>
          </div>
        </div>

        {/* Card 4: Detection Speed & Rules */}
        <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5">
          <div className="font-semibold text-slate-200">Detection Speed &amp; Rules</div>

          <div>
            <div className="text-[11px] text-slate-400 mb-1">Weekly Detection Speed</div>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  ['EARLY_IGNITION', 'Early Ignition (Day 1)'],
                  ['STRICT_WEEKLY', 'Strict 5D Avg'],
                ] as const
              ).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, detectionMode: mode }))}
                  className={`py-1 px-1.5 rounded text-[10.5px] font-medium border cursor-pointer ${
                    (params.detectionMode ?? 'EARLY_IGNITION') === mode
                      ? 'border-sky-600/70 bg-sky-950/50 text-sky-200 font-semibold'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-slate-300">Require 5D / 20D Breakout</span>
            <input
              type="checkbox"
              checked={params.requireBreakout}
              onChange={(e) =>
                setParams((p) => ({ ...p, requireBreakout: e.target.checked }))
              }
              className="accent-sky-500"
            />
          </label>

          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-slate-300">First Detection Date Only</span>
            <input
              type="checkbox"
              checked={params.firstDetectionOnly}
              onChange={(e) =>
                setParams((p) => ({ ...p, firstDetectionOnly: e.target.checked }))
              }
              className="accent-sky-500"
            />
          </label>
        </div>
      </div>

      {/* Extra Week1 Control Bar: Compare Current Week ONLY vs 1 Immediately Previous Week */}
      <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#0B1120]/80 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="font-semibold text-cyan-300">
              Week1 Filter (vs 1 Previous Week Only)
            </div>
            <div className="text-[10.5px] text-slate-400">
              Extra comparison against only the single immediately prior 5D week (leaves 4W average untouched)
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-num">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400">Min Week1 RVOL</span>
              <input
                type="number"
                step="0.1"
                min="0"
                max="20"
                value={params.minWeek1Rvol ?? 0}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    minWeek1Rvol: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-16 h-7 px-1.5 bg-[#0F172A] border border-cyan-900/60 rounded text-slate-100 text-right"
              />
            </label>

            <div className="flex gap-1">
              {WEEKLY_MULT_PRESETS.map((v) => (
                <button
                  key={`bt-w1-${v}`}
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, minWeek1Rvol: v }))}
                  className={`px-2 py-1 rounded text-[10px] border cursor-pointer ${
                    (params.minWeek1Rvol ?? 0) === v
                      ? 'border-cyan-500/80 bg-cyan-950/50 text-cyan-200 font-semibold'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400'
                  }`}
                >
                  {v === 0 ? 'Off' : `${v}x`}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 ml-1">
              <span className="text-[11px] text-slate-400">Min Week1 R-Turn</span>
              <input
                type="number"
                step="0.1"
                min="0"
                max="20"
                value={params.minWeek1Rturnover ?? 0}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    minWeek1Rturnover: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-16 h-7 px-1.5 bg-[#0F172A] border border-cyan-900/60 rounded text-slate-100 text-right"
              />
            </label>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => {
            const w1Only: PositionalBacktestRequest = {
              ...params,
              minWeeklyRvol: 0,
              minWeeklyRturnover: 0,
              minWeek1Rvol: (params.minWeek1Rvol ?? 0) > 0 ? params.minWeek1Rvol : 1.5,
              minWeek1Rturnover: (params.minWeek1Rturnover ?? 0) > 0 ? params.minWeek1Rturnover : 1.5,
            };
            setParams(w1Only);
            void runBacktest(w1Only);
          }}
          className="h-7 px-2.5 rounded border border-cyan-700/70 bg-cyan-950/40 hover:bg-cyan-950/70 text-[11px] font-medium text-cyan-200 whitespace-nowrap cursor-pointer disabled:opacity-50"
          title="Run backtest comparing current week strictly against 1 previous week only (sets 4W filters to Off)"
        >
          Run Week1 Only (vs 1 Prev Week)
        </button>
      </div>

      {/* Summary KPI Strip */}
      {summary && (
        <div className="px-4 py-3 border-b border-slate-800 bg-[#0B1120] flex flex-wrap items-center gap-6 text-xs">
          <div>
            <div className="text-[10.5px] uppercase tracking-wide text-slate-400">Backtest Window</div>
            <div className="font-mono-num text-xs font-semibold text-slate-200 mt-0.5 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-sky-400" />
              <span>
                {summary.dateFrom ?? '—'} → {summary.dateTo ?? '—'}
              </span>
            </div>
          </div>

          <div className="border-l border-slate-800 pl-5">
            <div className="text-[10.5px] uppercase tracking-wide text-slate-400">Stocks Detected</div>
            <div className="font-mono-num text-sm font-semibold text-slate-100 mt-0.5">
              {summary.uniqueStocksDetected}{' '}
              <span className="text-[11px] font-normal text-slate-400">
                ({summary.ceDetections} CE · {summary.peDetections} PE)
              </span>
            </div>
          </div>

          <div className="border-l border-slate-800 pl-5">
            <div className="text-[10.5px] uppercase tracking-wide text-slate-400">Win Rate</div>
            <div
              className={`font-mono-num text-sm font-semibold mt-0.5 ${
                summary.winRatePct >= 55 ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {summary.winRatePct.toFixed(1)}%{' '}
              <span className="text-[11px] font-normal text-slate-400">
                ({summary.winCount}W / {summary.lossCount}L)
              </span>
            </div>
          </div>

          <div className="border-l border-slate-800 pl-5">
            <div className="text-[10.5px] uppercase tracking-wide text-slate-400">Runners (&ge;+5%)</div>
            <div className="font-mono-num text-sm font-semibold text-sky-400 mt-0.5">
              {summary.runnerCount}
            </div>
          </div>

          <div className="border-l border-slate-800 pl-5">
            <div className="text-[10.5px] uppercase tracking-wide text-slate-400">Avg Return</div>
            <div
              className={`font-mono-num text-sm font-semibold mt-0.5 ${
                summary.avgReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {summary.avgReturnPct >= 0 ? '+' : ''}
              {summary.avgReturnPct.toFixed(2)}%
            </div>
          </div>

          <div className="border-l border-slate-800 pl-5">
            <div className="text-[10.5px] uppercase tracking-wide text-slate-400">Avg Peak MFE / DD</div>
            <div className="font-mono-num text-sm font-semibold mt-0.5">
              <span className="text-emerald-400">+{summary.avgMfePct.toFixed(2)}%</span>
              <span className="text-slate-600 mx-1">/</span>
              <span className="text-rose-400">{summary.avgMaePct.toFixed(2)}%</span>
            </div>
          </div>

          {summary.bestMfeSymbol && summary.bestMfePct !== null && (
            <div className="border-l border-slate-800 pl-5">
              <div className="text-[10.5px] uppercase tracking-wide text-slate-400">Top Peak Move</div>
              <button
                type="button"
                onClick={() => onSelectStock(summary.bestMfeSymbol!)}
                className="font-mono-num text-sm font-semibold text-amber-300 hover:text-sky-300 mt-0.5 cursor-pointer"
              >
                {summary.bestMfeSymbol} +{summary.bestMfePct.toFixed(1)}%
              </button>
            </div>
          )}
        </div>
      )}

      {/* Table Filter & Sort Toolbar */}
      <div className="px-4 py-2.5 border-b border-slate-800 bg-[#0F172A] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter symbol or sector..."
              className="h-7 pl-8 pr-2.5 w-48 bg-[#0B1120] border border-slate-800 rounded text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-600"
            />
          </div>

          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px]">
            {(
              [
                ['ALL', 'All'],
                ['RUNNER', 'Runners'],
                ['WIN', 'Wins'],
                ['LOSS', 'Losses'],
                ['OPEN', 'Today'],
              ] as Array<[OutcomeFilter, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setOutcomeFilter(k)}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  outcomeFilter === k
                    ? 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-400">Sort:</span>
          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
            {(
              [
                ['DATE_DESC', 'Detect Date'],
                ['MFE_DESC', 'Peak MFE %'],
                ['RETURN_DESC', 'Return %'],
                ['W_RVOL_DESC', 'W-RVOL'],
                ['W_RTURN_DESC', 'W-RTurn'],
                ['W1_RVOL_DESC', 'Week1'],
              ] as Array<[BacktestSortKey, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSortBy(k)}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  sortBy === k
                    ? k === 'W1_RVOL_DESC'
                      ? 'bg-cyan-950/70 text-cyan-200 font-semibold'
                      : 'bg-sky-950/70 text-sky-200 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {result && (
            <span className="font-mono-num text-[11px] text-slate-500">
              {filteredDetections.length} / {result.detections.length} shown · {result.runAtIst} IST
            </span>
          )}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="p-4 text-xs text-rose-300 bg-rose-950/30 border-b border-rose-900/50">
          {error}
        </div>
      )}

      {/* Cross-Verification Detections Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
              <th className="py-2.5 px-3">Stock · Side</th>
              <th className="py-2.5 px-3">Detected Date &amp; Trigger</th>
              <th className="py-2.5 px-3 text-right">Weekly RVOL · R-Turn · Week1</th>
              <th className="py-2.5 px-3 text-right">Daily RVOL · RSI(14)</th>
              <th className="py-2.5 px-3 text-right">Detect Close → Live LTP</th>
              <th className="py-2.5 px-3 text-right">Return %</th>
              <th className="py-2.5 px-3 text-right">Peak MFE % (Peak Date)</th>
              <th className="py-2.5 px-3 text-right">Max DD % · +5D %</th>
              <th className="py-2.5 px-3 text-right">Cross-Verify</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {loading && !result ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-slate-400">
                  Scanning real NSE daily history across 212+ F&amp;O stocks...
                </td>
              </tr>
            ) : filteredDetections.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-slate-400 space-y-2">
                  <div>
                    No F&amp;O stocks triggered these exact Weekly RVOL / R-Turnover &amp; Breakout
                    thresholds in the last {params.lookbackTradingDays} trading days.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const relaxed: PositionalBacktestRequest = {
                        ...params,
                        minWeeklyRvol: 1.2,
                        minWeeklyRturnover: 1.2,
                        minWeek1Rvol: 0,
                        minWeek1Rturnover: 0,
                        minDailyRvol: 1.0,
                        requireBreakout: false,
                      };
                      setParams(relaxed);
                      void runBacktest(relaxed);
                    }}
                    className="px-3 py-1 rounded border border-sky-600/60 bg-sky-950/40 text-sky-200 text-xs cursor-pointer"
                  >
                    Relax Weekly Thresholds to 1.2x &amp; Re-Run
                  </button>
                </td>
              </tr>
            ) : (
              filteredDetections.map((d) => {
                const isCe = d.side === 'CE';
                return (
                  <tr
                    key={`${d.symbol}-${d.detectedDate}-${d.side}`}
                    {...getHoverProps(d.symbol)}
                    className="hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-1.5">
                        {isCe ? (
                          <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            dismissHover();
                            onSelectStock(d.symbol);
                          }}
                          className="font-semibold text-slate-100 hover:text-sky-300 cursor-pointer"
                        >
                          {d.symbol}
                        </button>
                        <span
                          className={`font-mono-num text-[10px] font-semibold ${
                            isCe ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {d.side}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-400 pl-5">
                        {d.tier} · {d.sector}
                      </div>
                    </td>

                    <td className="py-2 px-3">
                      <div className="font-mono-num font-semibold text-slate-100 flex items-center gap-1.5">
                        <span>{d.detectedDate}</span>
                        <span className="text-[10.5px] font-normal text-slate-400">
                          {d.daysAgo === 0 ? '· Today' : `· ${d.daysAgo}d ago`}
                        </span>
                      </div>
                      <div
                        className={`text-[11px] ${
                          d.earlyIgnition ? 'text-amber-300 font-medium' : 'text-sky-300'
                        }`}
                      >
                        {d.triggerLabel}
                      </div>
                    </td>

                    <td
                      className="py-2 px-3 text-right font-mono-num"
                      title={`On Detect: 4W Avg W-RV ${d.weeklyRvolAtDetect.toFixed(2)}x / W-RT ${d.weeklyRturnoverAtDetect.toFixed(2)}x | Week1 (vs 1 Prev Week Only): ${(d.week1RvolAtDetect ?? 1).toFixed(2)}x / ${(d.week1RturnoverAtDetect ?? 1).toFixed(2)}x | Live Now: 4W ${d.liveWeeklyRvol.toFixed(1)}x / W1 ${(d.liveWeek1Rvol ?? 1).toFixed(1)}x`}
                    >
                      <div className="flex items-center justify-end gap-2">
                        <span
                          className={
                            d.weeklyRvolAtDetect >= 2
                              ? 'text-emerald-300 font-semibold'
                              : 'text-sky-300 font-medium'
                          }
                        >
                          W-RV {d.weeklyRvolAtDetect.toFixed(2)}x
                        </span>
                        <span className="text-slate-600">·</span>
                        <span
                          className={
                            d.weeklyRturnoverAtDetect >= 2
                              ? 'text-amber-300 font-semibold'
                              : 'text-amber-200 font-medium'
                          }
                        >
                          W-RT {d.weeklyRturnoverAtDetect.toFixed(2)}x
                        </span>
                      </div>
                      <div className="text-[10.5px] flex items-center justify-end gap-1.5">
                        <span
                          className={
                            (d.week1RvolAtDetect ?? 0) >= 1.5
                              ? 'text-cyan-300 font-semibold'
                              : 'text-cyan-400/80'
                          }
                        >
                          W1 {(d.week1RvolAtDetect ?? 1).toFixed(2)}x/{(d.week1RturnoverAtDetect ?? 1).toFixed(2)}x
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400">
                          5D ₹{d.weeklyTurnoverCrAtDetect.toLocaleString('en-IN')}Cr
                        </span>
                      </div>
                    </td>

                    <td className="py-2 px-3 text-right font-mono-num">
                      <div className="text-slate-200">
                        D-RV {d.dailyRvolAtDetect.toFixed(2)}x{' '}
                        <span className="text-slate-600">·</span>{' '}
                        <span className="text-amber-200">
                          D-RT {(d.dailyRturnoverAtDetect ?? d.dailyRvolAtDetect).toFixed(2)}x
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        1D RSI {d.dailyRsiAtDetect.toFixed(0)} · 1W RSI {d.weeklyRsiAtDetect.toFixed(0)}
                      </div>
                    </td>

                    <td className="py-2 px-3 text-right font-mono-num">
                      <div className="text-slate-200">
                        ₹{d.entryPrice.toFixed(2)}{' '}
                        <span className="text-slate-500">→</span>{' '}
                        <span className="text-white font-semibold">₹{d.currentLtp.toFixed(2)}</span>
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        Raw {d.rawMovePct >= 0 ? '+' : ''}
                        {d.rawMovePct.toFixed(2)}%
                      </div>
                    </td>

                    <td className="py-2 px-3 text-right font-mono-num">
                      <span
                        className={`font-semibold text-sm ${
                          d.daysAgo === 0
                            ? 'text-slate-400'
                            : d.currentReturnPct >= 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {d.daysAgo === 0
                          ? 'LIVE'
                          : `${d.currentReturnPct >= 0 ? '+' : ''}${d.currentReturnPct.toFixed(2)}%`}
                      </span>
                    </td>

                    <td className="py-2 px-3 text-right font-mono-num">
                      <div
                        className={
                          d.mfePct >= 5
                            ? 'text-emerald-300 font-semibold'
                            : d.mfePct > 0
                            ? 'text-emerald-400/90'
                            : 'text-slate-400'
                        }
                      >
                        +{d.mfePct.toFixed(2)}%
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        ₹{d.mfePrice.toFixed(1)} · {d.mfeDate}
                      </div>
                    </td>

                    <td className="py-2 px-3 text-right font-mono-num">
                      <div className="text-rose-400">{d.maePct.toFixed(2)}%</div>
                      <div className="text-[10.5px] text-slate-400">
                        +5D:{' '}
                        {d.return5dPct !== null ? (
                          <span
                            className={
                              d.return5dPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }
                          >
                            {d.return5dPct >= 0 ? '+' : ''}
                            {d.return5dPct.toFixed(1)}%
                          </span>
                        ) : (
                          '—'
                        )}
                      </div>
                    </td>

                    <td className="py-2 px-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <span
                          className={`font-mono-num text-[10.5px] font-semibold tracking-wide ${
                            d.outcome === 'RUNNER'
                              ? 'text-emerald-300'
                              : d.outcome === 'WIN'
                              ? 'text-sky-300'
                              : d.outcome === 'LOSS'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {d.outcome === 'OPEN' ? 'TODAY' : d.outcome}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            dismissHover();
                            onSelectStock(d.symbol);
                          }}
                          title={`Open ${d.symbol} chart to verify ${d.detectedDate} detection`}
                          className="px-2 py-1 rounded border border-slate-700 bg-[#0B1120] hover:border-sky-500 text-slate-200 hover:text-sky-300 inline-flex items-center gap-1 text-[11px] cursor-pointer"
                        >
                          <LineChart className="w-3 h-3" />
                          <span>Chart</span>
                        </button>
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
  );
};
