import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  Check,
  CheckCircle2,
  Compass,
  LineChart,
  Pin,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Star,
  TrendingUp,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  Side,
  StockAnalyticsRow,
  StrategyBenchmarkRow,
  StrategyPresetConfig,
  StrategyRsiDailyFrequency,
  StrategySuggestionsResponse,
} from '../types/market.js';
import { formatMonthlyRsiCrossBadge, getMonthlyRsiPoint } from './MonthlyRsiFilterCard.js';
import { useStockHover } from './StockHoverChart.js';

interface StrategyRsiMiniTrendCardProps {
  row: StrategyBenchmarkRow;
  isSelected: boolean;
  onSelect: () => void;
}

const StrategyRsiMiniTrendCard: React.FC<StrategyRsiMiniTrendCardProps> = ({
  row,
  isSelected,
  onSelect,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const series: StrategyRsiDailyFrequency[] = row.rsiFrequency30d ?? [];

  const stats = useMemo(() => {
    const total30 = series.reduce((acc, d) => acc + d.totalSignals, 0);
    const totalExtreme = series.reduce((acc, d) => acc + d.strongRsiCount, 0);
    const maxDay = series.reduce(
      (best, d) => (d.totalSignals > best.totalSignals ? d : best),
      { shortDate: '—', totalSignals: 0 } as { shortDate: string; totalSignals: number }
    );
    const last7 = series.slice(-7);
    const prev23 = series.slice(0, Math.max(1, series.length - 7));
    const avgLast7 = last7.length > 0 ? last7.reduce((s, d) => s + d.totalSignals, 0) / last7.length : 0;
    const avgPrev = prev23.length > 0 ? prev23.reduce((s, d) => s + d.totalSignals, 0) / prev23.length : 0;
    const trendDeltaPct = avgPrev > 0 ? ((avgLast7 - avgPrev) / avgPrev) * 100 : avgLast7 > 0 ? 100 : 0;
    return {
      total30,
      totalExtreme,
      peakDate: maxDay.shortDate,
      peakCount: maxDay.totalSignals,
      avgLast7,
      trendDeltaPct,
    };
  }, [series]);

  const width = 320;
  const height = 94;
  const padL = 6;
  const padR = 6;
  const padT = 10;
  const padB = 18;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(2, ...series.map((d) => d.totalSignals));
  const stepX = series.length > 0 ? plotW / series.length : plotW;
  const barW = Math.max(3, Math.min(8, stepX * 0.68));

  // 5-day rolling average sparkline path over the 30-day bars
  const maPath = useMemo(() => {
    if (series.length < 2) return '';
    return series
      .map((_, idx) => {
        const start = Math.max(0, idx - 4);
        const slice = series.slice(start, idx + 1);
        const avg = slice.reduce((s, d) => s + d.totalSignals, 0) / slice.length;
        const x = padL + (idx + 0.5) * stepX;
        const y = padT + plotH - (avg / maxVal) * plotH;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [series, stepX, plotH, maxVal]);

  const activePoint = hoverIdx !== null ? series[hoverIdx] ?? null : null;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`rounded border p-3 transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
        isSelected
          ? 'bg-[#131722] border-[#2962ff]/80'
          : 'bg-[#0B1120] border-slate-800 hover:border-slate-700'
      }`}
    >
      {/* Card Header */}
      <div className="space-y-0.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`font-mono-num font-bold shrink-0 ${
                row.rank === 1 ? 'text-[#26a69a]' : 'text-sky-300'
              }`}
            >
              #{row.rank}
            </span>
            <span className="font-semibold text-slate-100 truncate">{row.preset.name}</span>
          </div>
          <span className="font-mono-num text-[11px] font-semibold text-[#26a69a] shrink-0">
            {row.winRatePct.toFixed(0)}% W · {row.edgeScore.toFixed(0)}
          </span>
        </div>

        {/* Dynamic Hover Readout OR 30D Summary Strip */}
        <div className="font-mono-num text-[10.5px] text-slate-400 flex items-center justify-between gap-2 min-h-[16px]">
          {activePoint ? (
            <>
              <span className="text-slate-200 font-semibold">
                {activePoint.shortDate}: {activePoint.totalSignals} sig
              </span>
              <span className="flex items-center gap-1.5">
                <span className="text-[#26a69a]">{activePoint.ceSignals} CE</span>
                <span className="text-[#ef5350]">{activePoint.peSignals} PE</span>
                {activePoint.avgDailyRsi !== null && (
                  <span className="text-purple-300">RSI {activePoint.avgDailyRsi}</span>
                )}
              </span>
            </>
          ) : (
            <>
              <span>
                30D Total: <strong className="text-slate-200">{stats.total30}</strong> · Extreme RSI:{' '}
                <strong className="text-amber-300">{stats.totalExtreme}</strong>
              </span>
              <span
                className={
                  stats.trendDeltaPct >= 0 ? 'text-[#26a69a] font-semibold' : 'text-[#ef5350] font-semibold'
                }
              >
                7D {stats.trendDeltaPct >= 0 ? '↑' : '↓'}
                {Math.abs(stats.trendDeltaPct).toFixed(0)}%
              </span>
            </>
          )}
        </div>
      </div>

      {/* Interactive 30-Day Mini-Trend Bar + Rolling Avg Sparkline SVG */}
      <div className="bg-[#131722] border border-[#2a2e39] rounded overflow-hidden">
        {series.length === 0 ? (
          <div className="h-[94px] flex items-center justify-center text-[11px] text-slate-500">
            No 30-day history loaded yet
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-[94px] block"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Subtle horizontal reference lines */}
            {[0.5, 1].map((frac) => {
              const y = padT + plotH * (1 - frac);
              return (
                <line
                  key={frac}
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="#1e222d"
                  strokeWidth="1"
                  shapeRendering="crispEdges"
                />
              );
            })}

            {/* Stacked Daily CE (Teal) + PE (Coral) RSI Signal Frequency Bars */}
            {series.map((d, idx) => {
              const x = padL + idx * stepX;
              const cx = x + stepX / 2;
              const totalH = d.totalSignals > 0 ? Math.max(2, (d.totalSignals / maxVal) * plotH) : 0;
              const ceH = d.totalSignals > 0 ? (d.ceSignals / d.totalSignals) * totalH : 0;
              const peH = Math.max(0, totalH - ceH);
              const isHov = hoverIdx === idx;
              return (
                <g
                  key={d.date}
                  onMouseEnter={() => setHoverIdx(idx)}
                >
                  {/* Invisible full-column hit target for effortless scrubbing */}
                  <rect
                    x={x}
                    y={padT}
                    width={stepX}
                    height={plotH + padB}
                    fill={isHov ? 'rgba(41,98,255,0.12)' : 'transparent'}
                  />
                  {/* PE segment (bottom) */}
                  {peH > 0 && (
                    <rect
                      x={cx - barW / 2}
                      y={padT + plotH - peH}
                      width={barW}
                      height={peH}
                      fill="#ef5350"
                      opacity={isHov ? 1 : 0.72}
                      shapeRendering="crispEdges"
                    />
                  )}
                  {/* CE segment (stacked above PE) */}
                  {ceH > 0 && (
                    <rect
                      x={cx - barW / 2}
                      y={padT + plotH - peH - ceH}
                      width={barW}
                      height={ceH}
                      fill="#26a69a"
                      opacity={isHov ? 1 : 0.8}
                      shapeRendering="crispEdges"
                    />
                  )}
                  {/* Subtle baseline dot on zero days */}
                  {d.totalSignals === 0 && (
                    <rect
                      x={cx - 1}
                      y={padT + plotH - 1}
                      width={2}
                      height={1}
                      fill="#363a45"
                    />
                  )}
                </g>
              );
            })}

            {/* 5-Day Rolling Frequency Trendline */}
            {maPath && (
              <path
                d={maPath}
                fill="none"
                stroke="#ab47bc"
                strokeWidth="1.5"
                pointerEvents="none"
                opacity="0.92"
              />
            )}

            {/* Baseline & Date Axis Ticks (Start, Mid, End) */}
            <line
              x1={padL}
              x2={width - padR}
              y1={padT + plotH}
              y2={padT + plotH}
              stroke="#2a2e39"
              strokeWidth="1"
              shapeRendering="crispEdges"
            />
            {[0, Math.floor((series.length - 1) / 2), series.length - 1]
              .filter((idx, i, arr) => idx >= 0 && idx < series.length && arr.indexOf(idx) === i)
              .map((idx, pos) => {
                const x = padL + (idx + 0.5) * stepX;
                const anchor = pos === 0 ? 'start' : pos === 2 ? 'end' : 'middle';
                const tx = pos === 0 ? padL : pos === 2 ? width - padR : x;
                return (
                  <text
                    key={`dt-${idx}`}
                    x={tx}
                    y={height - 4}
                    textAnchor={anchor}
                    fill="#787b86"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono, monospace"
                    pointerEvents="none"
                  >
                    {series[idx].shortDate}
                  </text>
                );
              })}
          </svg>
        )}
      </div>

      {/* Footer Peak / Live Context */}
      <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-400">
        <span>
          Peak: <span className="text-slate-200">{stats.peakCount}</span> ({stats.peakDate})
        </span>
        <span>
          Avg/Day: <span className="text-slate-200">{(stats.total30 / Math.max(1, series.length)).toFixed(1)}</span> · Live{' '}
          <span className="text-sky-300 font-semibold">{row.liveMatchSymbols.length}</span>
        </span>
      </div>
    </div>
  );
};

interface SuggestionsViewProps {
  stocks: StockAnalyticsRow[];
  pinnedSymbols: Set<string>;
  onTogglePinSymbol: (symbol: string) => void;
  onSelectStock: (symbol: string) => void;
  onApplyStrategyToPositional: (preset: StrategyPresetConfig, openPositional?: boolean) => void;
}

interface ImprovementSuggestionItem {
  id: string;
  priority: 'HIGH' | 'MEDIUM';
  title: string;
  category: 'EXIT & OPTIONS' | 'AUTO-ALERTS' | 'EDGE FILTER' | 'JOURNAL';
  impact: string;
  details: string;
}

const IMPROVEMENT_SUGGESTIONS: ImprovementSuggestionItem[] = [
  {
    id: 'option_level_exit_tracker',
    priority: 'HIGH',
    title: 'ATM Option Level Hit & Auto-Exit Alert (DARK / LIGHT Targets)',
    category: 'EXIT & OPTIONS',
    impact: 'Protects intraday ATM option profits right at stock resistance/support',
    details:
      'Auto-alert + live sound chime the moment a watched stock enters 0.25% of its DARK or LIGHT target level, logging the exact ATM option price & per-lot gain so you never give back a winning scalp.',
  },
  {
    id: 'monthly_rsi2_week1_combo_alert',
    priority: 'HIGH',
    title: 'Dual Auto-Alert: Monthly RSI(2) Cross + Week1 >= 1.5x Surge',
    category: 'AUTO-ALERTS',
    impact: 'Filters noisy alerts down to highest-conviction institutional turns',
    details:
      'Adds a dedicated high-priority sniper alert that fires automatically only when BOTH Monthly RSI(2) crosses 50 / 70 / 30 AND Week1 volume/turnover exceeds 1.5x the immediately previous week.',
  },
  {
    id: 'sector_week1_cluster_filter',
    priority: 'HIGH',
    title: 'Sector Leader + Week1 Peer Cluster Confirmation',
    category: 'EDGE FILTER',
    impact: 'Cuts false individual breakouts when the broader sector is weak',
    details:
      'Scores every stock higher when its NSE sector index is in the Top 3 movers AND at least 3 peer stocks in the same sector simultaneously show Week1 RVOL >= 1.4x.',
  },
  {
    id: 'intraday_option_spread_iv_guard',
    priority: 'MEDIUM',
    title: 'ATM Option Liquidity, Spread & IV Spike Guard',
    category: 'EXIT & OPTIONS',
    impact: 'Prevents slippage losses on illiquid F&O option strikes',
    details:
      'Flags wide bid-ask spreads (> 350 bps) or sudden IV spikes directly on the chart HUD and Gapboard so intraday ATM buyers stick to tight, fast-moving option contracts.',
  },
  {
    id: 'signal_journal_crossverify',
    priority: 'MEDIUM',
    title: 'Daily Signal Journal & Real Outcome Tracker (CSV + Drive Sync)',
    category: 'JOURNAL',
    impact: 'Builds your own live forward-test audit trail alongside the 1M backtest',
    details:
      'Logs every stock you pin or confirm with entry stock price, ATM strike, ATM option LTP, Week1 RVOL, and Monthly RSI — then tracks live EOD and +5D performance automatically.',
  },
];

const QUEUE_STORAGE_KEY = 'nse_fno_imp_suggestions_queue_v1';

const LOOKBACK_OPTIONS = [
  { days: 10, label: '2W (10D)' },
  { days: 22, label: '1M (22D)' },
  { days: 44, label: '2M (44D)' },
  { days: 60, label: '3M (60D)' },
];

export const SuggestionsView: React.FC<SuggestionsViewProps> = ({
  stocks,
  pinnedSymbols,
  onTogglePinSymbol,
  onSelectStock,
  onApplyStrategyToPositional,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [lookbackDays, setLookbackDays] = useState<number>(22);
  const [side, setSide] = useState<'BOTH' | Side>('BOTH');
  const [data, setData] = useState<StrategySuggestionsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedStrategyId, setSelectedStrategyId] = useState<string | null>(null);
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [queuedSuggestions, setQueuedSuggestions] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queuedSuggestions));
    } catch {
      // ignore
    }
  }, [queuedSuggestions]);

  const toggleQueueSuggestion = (id: string) => {
    setQueuedSuggestions((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const runBenchmark = useCallback(async (days: number, targetSide: 'BOTH' | Side) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/market/strategy-suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lookbackTradingDays: days, side: targetSide }),
      });
      if (!resp.ok) throw new Error(`Strategy benchmark failed (${resp.status})`);
      const json = (await resp.json()) as StrategySuggestionsResponse;
      setData(json);
      setSelectedStrategyId((prev) => {
        if (prev && json.strategies.some((s) => s.preset.id === prev)) return prev;
        return json.winnerStrategyId ?? json.strategies[0]?.preset.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to benchmark strategies');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runBenchmark(lookbackDays, side);
  }, [lookbackDays, side, runBenchmark]);

  const stockBySymbol = useMemo(() => {
    const map = new Map<string, StockAnalyticsRow>();
    for (const s of stocks) map.set(s.symbol, s);
    return map;
  }, [stocks]);

  const winnerRow: StrategyBenchmarkRow | null = useMemo(() => {
    if (!data || data.strategies.length === 0) return null;
    return (
      data.strategies.find((s) => s.preset.id === data.winnerStrategyId) ?? data.strategies[0]
    );
  }, [data]);

  const selectedRow: StrategyBenchmarkRow | null = useMemo(() => {
    if (!data || data.strategies.length === 0) return null;
    return (
      data.strategies.find((s) => s.preset.id === selectedStrategyId) ??
      winnerRow ??
      data.strategies[0]
    );
  }, [data, selectedStrategyId, winnerRow]);

  const liveMatchingStocks = useMemo(() => {
    if (!selectedRow) return [];
    return selectedRow.liveMatchSymbols
      .map((sym) => stockBySymbol.get(sym))
      .filter((s): s is StockAnalyticsRow => Boolean(s));
  }, [selectedRow, stockBySymbol]);

  const handleApplyPreset = (preset: StrategyPresetConfig, openPositional = false) => {
    onApplyStrategyToPositional(preset, openPositional);
    setAppliedId(preset.id);
    setTimeout(() => setAppliedId(null), 2200);
  };

  const categoryColor = (cat: StrategyPresetConfig['category']) => {
    if (cat === 'WEEK1') return 'text-cyan-300';
    if (cat === 'WEEKLY_4W') return 'text-sky-300';
    if (cat === 'MONTHLY_RSI') return 'text-purple-300';
    return 'text-emerald-300';
  };

  const categoryLabel = (cat: StrategyPresetConfig['category']) => {
    if (cat === 'WEEK1') return 'Week1 (1W)';
    if (cat === 'WEEKLY_4W') return 'Weekly (4W)';
    if (cat === 'MONTHLY_RSI') return 'Monthly RSI';
    return 'Confluence';
  };

  return (
    <div className="p-4 space-y-4">
      {/* Header & Controls */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Award className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display font-semibold text-base text-slate-100">
                Best Results Benchmark &amp; Strategy Suggestions
              </h2>
              <p className="text-xs text-slate-400">
                Zero-look-ahead test across all {data?.universeScanned ?? stocks.length} NSE F&amp;O
                stocks comparing Week1 (vs 1 Prev Week), Weekly 4W Avg, Early Ignition vs Strict 5D,
                and Monthly RSI(2 &amp; 14).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 font-mono-num">
              {LOOKBACK_OPTIONS.map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setLookbackDays(opt.days)}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    lookbackDays === opt.days
                      ? 'bg-sky-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 font-mono-num">
              {(['BOTH', 'CE', 'PE'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSide(s)}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    side === s
                      ? s === 'CE'
                        ? 'bg-emerald-700 text-white font-semibold'
                        : s === 'PE'
                        ? 'bg-rose-700 text-white font-semibold'
                        : 'bg-slate-800 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s === 'BOTH' ? 'CE + PE' : `${s} Only`}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void runBenchmark(lookbackDays, side)}
              className="h-8 px-3 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Benchmarking...' : 'Re-Run Test'}</span>
            </button>
          </div>
        </div>

        {/* #1 Winner Spotlight Strip */}
        {winnerRow && (
          <div className="bg-[#0B1120] border border-emerald-800/60 rounded p-3.5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono-num text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                  #1 Best Performing Strategy ({data?.dateFrom ?? '—'} → {data?.dateTo ?? '—'})
                </span>
                <span className="text-slate-600">·</span>
                <span className={`font-mono-num text-[11px] font-semibold ${categoryColor(winnerRow.preset.category)}`}>
                  {categoryLabel(winnerRow.preset.category)}
                </span>
              </div>
              <div className="font-display font-semibold text-sm text-white">
                {winnerRow.preset.name}
              </div>
              <div className="font-mono-num text-[11px] text-slate-400">
                {winnerRow.preset.shortFormula}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 font-mono-num text-xs">
              <div>
                <div className="text-[10px] uppercase text-slate-400">Edge Score</div>
                <div className="text-base font-bold text-emerald-400">
                  {winnerRow.edgeScore.toFixed(1)}/100
                </div>
              </div>
              <div className="border-l border-slate-800 pl-4">
                <div className="text-[10px] uppercase text-slate-400">Win Rate</div>
                <div className="text-base font-semibold text-slate-100">
                  {winnerRow.winRatePct.toFixed(1)}%
                  <span className="text-[10.5px] font-normal text-slate-400 ml-1">
                    ({winnerRow.winCount}W/{winnerRow.lossCount}L)
                  </span>
                </div>
              </div>
              <div className="border-l border-slate-800 pl-4">
                <div className="text-[10px] uppercase text-slate-400">Avg Peak MFE / DD</div>
                <div className="text-base font-semibold">
                  <span className="text-emerald-400">+{winnerRow.avgMfePct.toFixed(2)}%</span>
                  <span className="text-slate-600 mx-1">/</span>
                  <span className="text-rose-400">{winnerRow.avgMaePct.toFixed(2)}%</span>
                </div>
              </div>
              <div className="border-l border-slate-800 pl-4">
                <div className="text-[10px] uppercase text-slate-400">Reward/Risk</div>
                <div className="text-base font-semibold text-cyan-300">
                  {winnerRow.rewardRiskRatio.toFixed(2)}x
                </div>
              </div>
              <div className="border-l border-slate-800 pl-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleApplyPreset(winnerRow.preset, true)}
                  className="h-8 px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {appliedId === winnerRow.preset.id ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Applied to Positional</span>
                    </>
                  ) : (
                    <>
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Apply #1 to Live Positional</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 4 Data-Driven Comparison Insights */}
        {data && data.insights.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {data.insights.map((ins) => {
              const accent =
                ins.tone === 'emerald'
                  ? 'border-emerald-800/60 text-emerald-300'
                  : ins.tone === 'cyan'
                  ? 'border-cyan-800/60 text-cyan-300'
                  : ins.tone === 'purple'
                  ? 'border-purple-800/60 text-purple-300'
                  : 'border-amber-800/60 text-amber-300';
              return (
                <div
                  key={ins.id}
                  className={`bg-[#0B1120] border rounded p-3 space-y-1.5 ${accent.split(' ')[0]}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{ins.title}</span>
                  </div>
                  <div className={`font-mono-num text-[11px] font-semibold ${accent.split(' ')[1]}`}>
                    {ins.metricHighlight}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">{ins.verdict}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded border border-rose-900/60 bg-rose-950/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* 30-Day Historical RSI Signal Frequency Mini-Trend Panel for Best-Performing Strategies */}
      {data && data.strategies.length > 0 && (
        <div className="bg-[#0F172A] border border-slate-800 rounded p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#ab47bc]" />
              <div>
                <h3 className="font-display font-semibold text-sm text-slate-100">
                  Historical RSI Signal Frequency — Top Performing Strategies (Last 30 Trading Days)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Hover any day bar to inspect exact CE/PE RSI signal frequency and average daily RSI · Purple line shows 5-day rolling trend.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-[10.5px] font-mono-num text-slate-400">
              <span className="text-[#26a69a]">■ CE RSI Signals</span>
              <span className="text-[#ef5350]">■ PE RSI Signals</span>
              <span className="text-[#ab47bc]">— 5D Trend</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {(() => {
              const top3 = data.strategies.slice(0, 3);
              const cards =
                selectedRow && !top3.some((s) => s.preset.id === selectedRow.preset.id)
                  ? [...top3.slice(0, 2), selectedRow]
                  : top3;
              return cards.map((row) => (
                <StrategyRsiMiniTrendCard
                  key={row.preset.id}
                  row={row}
                  isSelected={selectedRow?.preset.id === row.preset.id}
                  onSelect={() => setSelectedStrategyId(row.preset.id)}
                />
              ));
            })()}
          </div>
        </div>
      )}

      {/* Full Ranked Strategy Leaderboard Table */}
      <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-sky-400" />
            <h3 className="font-display font-semibold text-sm text-slate-100">
              All 9 Strategies Ranked by Real NSE Performance ({lookbackDays} Trading Days)
            </h3>
          </div>
          <span className="text-[11px] font-mono-num text-slate-400">
            Click any strategy row to inspect its live F&amp;O stock candidates below · Run at{' '}
            {data?.runAtIst ?? '—'} IST
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
                <th className="py-2.5 px-3">Rank · Strategy</th>
                <th className="py-2.5 px-2.5 text-right">Edge</th>
                <th className="py-2.5 px-2.5 text-right">Signals</th>
                <th className="py-2.5 px-2.5 text-right">Win Rate</th>
                <th className="py-2.5 px-2.5 text-right">Avg Peak MFE</th>
                <th className="py-2.5 px-2.5 text-right">Avg Max DD</th>
                <th className="py-2.5 px-2.5 text-right">MFE / DD</th>
                <th className="py-2.5 px-2.5 text-right">Runners &ge;5%</th>
                <th className="py-2.5 px-3">Top Verified Winners</th>
                <th className="py-2.5 px-2.5 text-right">Live Now</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading && !data ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-slate-400">
                    Running zero-look-ahead backtest across all 9 strategy combinations on 212+ NSE
                    F&amp;O stocks...
                  </td>
                </tr>
              ) : (
                (data?.strategies ?? []).map((row) => {
                  const isSelected = selectedRow?.preset.id === row.preset.id;
                  const isWinner = data?.winnerStrategyId === row.preset.id;
                  const isBestWin = data?.bestWinRateId === row.preset.id;
                  const isBestMfe = data?.bestMfeId === row.preset.id;
                  const isBestRR = data?.bestRewardRiskId === row.preset.id;
                  return (
                    <tr
                      key={row.preset.id}
                      onClick={() => setSelectedStrategyId(row.preset.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-sky-950/35'
                          : isWinner
                          ? 'bg-emerald-950/15 hover:bg-emerald-950/25'
                          : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`font-mono-num text-xs font-bold ${
                              row.rank === 1
                                ? 'text-emerald-400'
                                : row.rank <= 3
                                ? 'text-sky-300'
                                : 'text-slate-400'
                            }`}
                          >
                            #{row.rank}
                          </span>
                          <span className="font-semibold text-slate-100">{row.preset.name}</span>
                          <span
                            className={`text-[10px] font-mono-num font-semibold ${categoryColor(
                              row.preset.category
                            )}`}
                          >
                            · {categoryLabel(row.preset.category)}
                          </span>
                          {isBestWin && (
                            <span className="text-[10px] font-mono-num text-emerald-300 font-semibold">
                              · HIGHEST WIN%
                            </span>
                          )}
                          {isBestMfe && (
                            <span className="text-[10px] font-mono-num text-amber-300 font-semibold">
                              · TOP MFE%
                            </span>
                          )}
                          {isBestRR && (
                            <span className="text-[10px] font-mono-num text-cyan-300 font-semibold">
                              · BEST R/R
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] font-mono-num text-slate-400 mt-0.5 pl-6">
                          {row.preset.shortFormula}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num">
                        <div
                          className={`font-bold ${
                            row.edgeScore >= 60
                              ? 'text-emerald-400'
                              : row.edgeScore >= 48
                              ? 'text-sky-300'
                              : 'text-slate-300'
                          }`}
                        >
                          {row.edgeScore.toFixed(1)}
                        </div>
                        <div className="mt-1 h-1 w-14 ml-auto bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${
                              row.rank === 1
                                ? 'bg-emerald-500'
                                : row.rank <= 3
                                ? 'bg-sky-500'
                                : 'bg-slate-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(4, row.edgeScore))}%` }}
                          />
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-medium">{row.totalDetections}</div>
                        <div className="text-[10px] text-slate-400">
                          {row.ceCount}CE · {row.peCount}PE
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num">
                        <div
                          className={`font-semibold ${
                            row.winRatePct >= 60
                              ? 'text-emerald-400'
                              : row.winRatePct >= 50
                              ? 'text-sky-300'
                              : 'text-amber-300'
                          }`}
                        >
                          {row.winRatePct.toFixed(1)}%
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {row.winCount}W / {row.lossCount}L
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num">
                        <div className="text-emerald-400 font-semibold">
                          +{row.avgMfePct.toFixed(2)}%
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Ret {row.avgReturnPct >= 0 ? '+' : ''}
                          {row.avgReturnPct.toFixed(2)}%
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num text-rose-400">
                        {row.avgMaePct.toFixed(2)}%
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num font-semibold text-cyan-300">
                        {row.rewardRiskRatio.toFixed(2)}x
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100">{row.runnerCount}</div>
                        <div className="text-[10px] text-slate-400">
                          {row.runnerRatePct.toFixed(0)}%
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap gap-1.5 font-mono-num text-[10.5px]">
                          {row.topWinners.length === 0 ? (
                            <span className="text-slate-500">—</span>
                          ) : (
                            row.topWinners.map((w) => (
                              <button
                                key={`${row.preset.id}-${w.symbol}-${w.detectedDate}`}
                                type="button"
                                {...getHoverProps(w.symbol)}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  dismissHover();
                                  onSelectStock(w.symbol);
                                }}
                                title={`Detected ${w.detectedDate} (${w.side}) · Peak MFE +${w.mfePct.toFixed(1)}% · Current ${w.currentReturnPct >= 0 ? '+' : ''}${w.currentReturnPct.toFixed(1)}%`}
                                className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#0B1120] hover:border-sky-500 text-slate-200 cursor-pointer"
                              >
                                <span className="font-semibold">{w.symbol}</span>{' '}
                                <span className="text-emerald-400">+{w.mfePct.toFixed(1)}%</span>
                              </button>
                            ))
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-right font-mono-num">
                        <span
                          className={`font-semibold ${
                            row.liveMatchSymbols.length > 0 ? 'text-sky-300' : 'text-slate-500'
                          }`}
                        >
                          {row.liveMatchSymbols.length}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleApplyPreset(row.preset, false);
                          }}
                          className="px-2.5 py-1 rounded border border-slate-700 bg-[#0B1120] hover:border-emerald-500 text-[11px] font-medium text-slate-200 hover:text-emerald-300 whitespace-nowrap cursor-pointer"
                        >
                          {appliedId === row.preset.id ? 'Applied ✓' : 'Apply Preset'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live F&O Candidates Matching Selected Strategy Today */}
      {selectedRow && (
        <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Compass className="w-4 h-4 text-cyan-400" />
              <h3 className="font-display font-semibold text-sm text-slate-100">
                Live Today Matching #{selectedRow.rank}: {selectedRow.preset.name} (
                {liveMatchingStocks.length})
              </h3>
              <span className="font-mono-num text-[11px] text-slate-400">
                · {selectedRow.preset.shortFormula}
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleApplyPreset(selectedRow.preset, true)}
              className="px-2.5 py-1 rounded border border-sky-600/70 bg-sky-950/40 hover:bg-sky-950/70 text-xs font-medium text-sky-200 cursor-pointer"
            >
              Open in Positional Scanner →
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
                  <th className="py-2 px-3">Stock · Side</th>
                  <th className="py-2 px-3 text-right">Cash LTP · Move %</th>
                  <th className="py-2 px-3 text-right">ATM Strike · Option Price</th>
                  <th className="py-2 px-3 text-right">Weekly 4W (RV/RT)</th>
                  <th className="py-2 px-3 text-right">Week1 (vs 1 Prev Wk)</th>
                  <th className="py-2 px-3 text-center">Monthly RSI (1M2 / 1M14)</th>
                  <th className="py-2 px-3 text-right">DARK/LIGHT Room</th>
                  <th className="py-2 px-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {liveMatchingStocks.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-7 text-center text-slate-400">
                      No live F&amp;O stocks meet every strict gate of this preset right now. Click
                      another ranked strategy above to inspect its live matches.
                    </td>
                  </tr>
                ) : (
                  liveMatchingStocks.slice(0, 25).map((r) => {
                    const isCe = r.side === 'CE';
                    const pt2 = getMonthlyRsiPoint(r, 2);
                    const pt14 = getMonthlyRsiPoint(r, 14);
                    const cross2 = formatMonthlyRsiCrossBadge(r, 2);
                    return (
                      <tr
                        key={r.symbol}
                        {...getHoverProps(r.symbol)}
                        className="hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onTogglePinSymbol(r.symbol)}
                              className={`p-0.5 cursor-pointer ${
                                pinnedSymbols.has(r.symbol)
                                  ? 'text-amber-400'
                                  : 'text-slate-600 hover:text-amber-300'
                              }`}
                              title="Pin to Breakout Watchlist"
                            >
                              <Pin
                                className={`w-3.5 h-3.5 ${
                                  pinnedSymbols.has(r.symbol) ? 'fill-amber-400/25' : ''
                                }`}
                              />
                            </button>
                            {isCe ? (
                              <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5 text-rose-400" />
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                dismissHover();
                                onSelectStock(r.symbol);
                              }}
                              className="font-semibold text-slate-100 hover:text-sky-300 cursor-pointer"
                            >
                              {r.symbol}
                            </button>
                            <span
                              className={`font-mono-num text-[10px] font-semibold ${
                                isCe ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {r.side}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-slate-400 pl-6">
                            {r.tier} · {r.sector} · {r.positionalBreakoutLabel}
                          </div>
                        </td>

                        <td className="py-2 px-3 text-right font-mono-num">
                          <div className="text-slate-100">₹{r.ltp.toFixed(2)}</div>
                          <div className={r.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            {r.liveChangePct >= 0 ? '+' : ''}
                            {r.liveChangePct.toFixed(2)}%
                          </div>
                        </td>

                        <td className="py-2 px-3 text-right font-mono-num">
                          <div>
                            <span className="font-semibold text-sky-300">
                              ₹{r.option.strike.toLocaleString('en-IN')} {r.option.side}
                            </span>{' '}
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

                        <td className="py-2 px-3 text-right font-mono-num">
                          <span className="text-sky-300">{(r.weeklyRvol ?? 1).toFixed(2)}x</span>
                          <span className="text-slate-600 mx-1">/</span>
                          <span className="text-amber-300">
                            {(r.weeklyRturnover ?? 1).toFixed(2)}x
                          </span>
                        </td>

                        <td className="py-2 px-3 text-right font-mono-num">
                          <span className="text-cyan-300 font-semibold">
                            {(r.week1Rvol ?? 1).toFixed(2)}x
                          </span>
                          <span className="text-slate-600 mx-1">/</span>
                          <span className="text-cyan-200">
                            {(r.week1Rturnover ?? 1).toFixed(2)}x
                          </span>
                        </td>

                        <td className="py-2 px-3 text-center font-mono-num text-[11px]">
                          <span className={cross2 ? cross2.toneClass : 'text-purple-300'}>
                            2c: {pt2 ? pt2.current.toFixed(0) : '—'}
                            {cross2 ? ` (${cross2.label.replace('1M(2)', '')})` : ''}
                          </span>
                          <span className="text-slate-600 mx-1.5">·</span>
                          <span className="text-slate-300">
                            14c: {pt14 ? pt14.current.toFixed(0) : '—'}
                          </span>
                        </td>

                        <td className="py-2 px-3 text-right font-mono-num">
                          {r.liveRoomPoints !== null ? (
                            <span
                              className={
                                r.roomStatus === 'ROOM_AVAILABLE'
                                  ? 'text-emerald-300 font-medium'
                                  : 'text-slate-400'
                              }
                            >
                              {r.liveRoomPoints.toFixed(1)}pt ({r.targetSource})
                            </span>
                          ) : (
                            <span className="text-slate-500">NO_LVL</span>
                          )}
                        </td>

                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              dismissHover();
                              onSelectStock(r.symbol);
                            }}
                            className="px-2 py-1 rounded border border-slate-700 bg-[#0B1120] hover:border-sky-500 text-slate-200 hover:text-sky-300 inline-flex items-center gap-1 text-[11px] cursor-pointer"
                          >
                            <LineChart className="w-3 h-3" />
                            <span>Chart</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Important System Suggestions & Next Improvements Builder Queue */}
      <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-100">
                Important Suggestions — High-Impact Upgrades to Build Next
              </h3>
              <p className="text-[11px] text-slate-400">
                Star the suggestions you want us to build next so we step through high-edge upgrades
                one by one without disturbing existing screens.
              </p>
            </div>
          </div>
          <span className="font-mono-num text-xs text-amber-300 font-semibold">
            {queuedSuggestions.length} Queued to Build Next
          </span>
        </div>

        <div className="divide-y divide-slate-800/70">
          {IMPROVEMENT_SUGGESTIONS.map((item, idx) => {
            const isQueued = queuedSuggestions.includes(item.id);
            return (
              <div
                key={item.id}
                className={`p-3.5 flex flex-wrap items-start justify-between gap-4 transition-colors ${
                  isQueued ? 'bg-amber-950/15' : 'hover:bg-slate-800/30'
                }`}
              >
                <div className="space-y-1 flex-1 min-w-[260px]">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono-num text-slate-500 font-semibold">
                      #{idx + 1}
                    </span>
                    <span className="font-semibold text-slate-100">{item.title}</span>
                    <span
                      className={`font-mono-num text-[10px] font-semibold ${
                        item.priority === 'HIGH' ? 'text-emerald-400' : 'text-sky-300'
                      }`}
                    >
                      · {item.priority} IMPACT
                    </span>
                    <span className="font-mono-num text-[10px] text-slate-400">
                      · {item.category}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-sky-300/90 font-medium pl-5">
                    Edge: {item.impact}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed pl-5">{item.details}</p>
                </div>

                <button
                  type="button"
                  onClick={() => toggleQueueSuggestion(item.id)}
                  className={`px-3 py-1.5 rounded border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isQueued
                      ? 'border-amber-600/80 bg-amber-950/50 text-amber-200'
                      : 'border-slate-700 bg-[#0B1120] text-slate-300 hover:border-amber-500/70 hover:text-amber-200'
                  }`}
                >
                  {isQueued ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                      <span>Queued Next</span>
                    </>
                  ) : (
                    <>
                      <Star className="w-3.5 h-3.5" />
                      <span>Queue to Build</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
