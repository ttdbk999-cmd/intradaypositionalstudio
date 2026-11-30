import { Bell, CheckCheck, Download, TrendingUp, Volume2, VolumeX } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AdjustableRsiTimeframe,
  BreakoutAlert,
  RsiMaFilterConfig,
  StockAnalyticsRow,
  StrictAlertEngineConfig,
  Timeframe,
} from '../types/market.js';
import { FilterScanActionBar } from './FilterScanActionBar.js';
import {
  createDefaultMonthlyRsiFilter,
  formatMonthlyRsiCrossBadge,
  getMonthlyRsiPoint,
  matchesMonthlyRsiFilter,
  MonthlyRsiFilterCard,
} from './MonthlyRsiFilterCard.js';
import {
  ADJUSTABLE_RSI_TFS,
  matchesRsiBounds,
  RsiMultiTfGrid,
} from './RsiMultiTfGrid.js';
import {
  getRvolSurgeStage,
  isRapidRvolStock,
  RvolVelocityIndicator,
} from './RvolVelocityIndicator.js';
import { useStockHover } from './StockHoverChart.js';
import { StrictConfluencePanel } from './StrictConfluencePanel.js';

interface MtfRsiMaAlertsViewProps {
  stocks: StockAnalyticsRow[];
  alerts: BreakoutAlert[];
  strictAlertConfig: StrictAlertEngineConfig;
  onUpdateStrictAlertConfig: (next: Partial<StrictAlertEngineConfig>) => void;
  config: RsiMaFilterConfig;
  specialSessionNaRvol: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onChangeConfig: (next: RsiMaFilterConfig) => void;
  onMarkAllRead: () => void;
  onExportAlerts: () => void;
  onSelectStock: (symbol: string) => void;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W'];

export const MtfRsiMaAlertsView: React.FC<MtfRsiMaAlertsViewProps> = ({
  stocks,
  alerts,
  strictAlertConfig,
  onUpdateStrictAlertConfig,
  config,
  specialSessionNaRvol,
  soundEnabled,
  onToggleSound,
  onChangeConfig,
  onMarkAllRead,
  onExportAlerts,
  onSelectStock,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [alertCategory, setAlertCategory] = useState<'ALL' | BreakoutAlert['category']>('ALL');
  const [radarMode, setRadarMode] = useState<'ALL_RAPID' | 'LATE_START' | 'EARLY_IGNITION'>(
    'ALL_RAPID'
  );
  const [matrixRvolFilter, setMatrixRvolFilter] = useState<'ALL' | 'RAPID' | 'LATE_START'>('ALL');
  const [draftMatrixRvolFilter, setDraftMatrixRvolFilter] = useState<
    'ALL' | 'RAPID' | 'LATE_START'
  >('ALL');
  const [matrixSortBy, setMatrixSortBy] = useState<'SCORE' | 'RVOL_SURGE'>('SCORE');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [draftConfig, setDraftConfig] = useState<RsiMaFilterConfig>(config);
  const [lastScannedIst, setLastScannedIst] = useState<string | null>(null);
  const [scanPulse, setScanPulse] = useState<boolean>(false);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftConfig(config);
  }, [config]);

  const updateConfig = (next: RsiMaFilterConfig) => {
    setDraftConfig(next);
    if (autoRefresh) onChangeConfig(next);
  };

  const updateMatrixRvolFilter = (next: 'ALL' | 'RAPID' | 'LATE_START') => {
    setDraftMatrixRvolFilter(next);
    if (autoRefresh) {
      setMatrixRvolFilter(next);
      if (next !== 'ALL') setMatrixSortBy('RVOL_SURGE');
    }
  };

  const hasPendingChanges =
    !autoRefresh &&
    (JSON.stringify(draftConfig) !== JSON.stringify(config) ||
      draftMatrixRvolFilter !== matrixRvolFilter);

  const handleSearchNow = () => {
    onChangeConfig(draftConfig);
    setMatrixRvolFilter(draftMatrixRvolFilter);
    if (draftMatrixRvolFilter !== 'ALL') setMatrixSortBy('RVOL_SURGE');
    const ist = new Date(Date.now() + 19800 * 1000).toISOString().slice(11, 19);
    setLastScannedIst(ist);
    setScanPulse(true);
    setTimeout(() => setScanPulse(false), 700);
    resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const stockBySymbol = useMemo(() => {
    const map = new Map<string, StockAnalyticsRow>();
    for (const s of stocks) map.set(s.symbol, s);
    return map;
  }, [stocks]);

  const rapidRvolSummary = useMemo(() => {
    const allRapid = stocks
      .filter((s) => isRapidRvolStock(s))
      .sort((a, b) => {
        const stageWeight = (st: StockAnalyticsRow) => {
          const g = getRvolSurgeStage(st);
          if (g === 'LATE_START') return 4;
          if (g === 'EARLY_IGNITION') return 3;
          if (g === 'SURGING') return 2;
          return 1;
        };
        const wa = stageWeight(a);
        const wb = stageWeight(b);
        if (wb !== wa) return wb - wa;
        if (b.rvolAcceleration !== a.rvolAcceleration) {
          return b.rvolAcceleration - a.rvolAcceleration;
        }
        return Math.abs(b.liveChangePct) - Math.abs(a.liveChangePct);
      });

    const lateStart = allRapid.filter((s) => s.lateStartSurge);
    const earlyIgnition = allRapid.filter((s) => getRvolSurgeStage(s) === 'EARLY_IGNITION');
    return { allRapid, lateStart, earlyIgnition };
  }, [stocks]);

  const radarCandidates = useMemo(() => {
    if (radarMode === 'LATE_START') return rapidRvolSummary.lateStart.slice(0, 8);
    if (radarMode === 'EARLY_IGNITION') return rapidRvolSummary.earlyIgnition.slice(0, 8);
    return rapidRvolSummary.allRapid.slice(0, 8);
  }, [rapidRvolSummary, radarMode]);

  const qualifiedStocks = useMemo(() => {
    return stocks
      .filter((s) => {
        if (s.cashShares < config.minCashShares) return false;
        if (config.minRvol > 0) {
          const rvolVal = specialSessionNaRvol ? s.vol60Burst : (s.rvolTm20 ?? 0);
          if (rvolVal < config.minRvol) return false;
        }
        const minWeeklyRvol = config.minWeeklyRvol ?? 0;
        if (minWeeklyRvol > 0 && (s.weeklyRvol ?? 0) < minWeeklyRvol) return false;
        const minWeeklyRturn = config.minWeeklyRturnover ?? 0;
        if (minWeeklyRturn > 0 && (s.weeklyRturnover ?? 0) < minWeeklyRturn) return false;

        if (matrixRvolFilter === 'RAPID' && !isRapidRvolStock(s)) return false;
        if (matrixRvolFilter === 'LATE_START' && !s.lateStartSurge) return false;

        const aligned = s.side === 'CE' ? s.mtfBullishCount : s.mtfBearishCount;
        if (aligned < config.minMtfAlignedCount) return false;

        if (!matchesRsiBounds(s, config.rsiBounds)) return false;
        if (!matchesMonthlyRsiFilter(s, config.monthlyRsi)) return false;

        if (config.minCandlesAboveThreshold > 0) {
          if (config.streakTf === 'ANY_MTF') {
            const best = Math.max(
              ...ADJUSTABLE_RSI_TFS.map(({ tf }) =>
                (s.mtfRsi[tf]?.last10Rsi ?? []).filter((v) => v > config.rsiThreshold).length
              )
            );
            if (best < config.minCandlesAboveThreshold) return false;
          } else {
            const arr = s.mtfRsi[config.streakTf]?.last10Rsi ?? [];
            const cnt = arr.filter((v) => v > config.rsiThreshold).length;
            if (cnt < config.minCandlesAboveThreshold) return false;
          }
        }

        if (config.require15mAboveDailySma && !s.rsi15mAboveDailySma) return false;
        if (config.requireDailyWeeklyRising && !s.dailyWeeklyRsiRising) return false;
        if (config.requireRsi25Cross70 && !s.rsi25Cross70 && s.rsi25_5s < 70) return false;
        if (s.breakoutScore < config.minBreakoutScore) return false;

        if (config.selectedMaPair !== 'ALL') {
          const match = s.maCrossovers.find((m) => m.pair === config.selectedMaPair);
          if (!match) return false;
          if (
            config.onlyFreshCrossovers &&
            match.type !== 'BULLISH_CROSS' &&
            match.type !== 'BEARISH_CROSS'
          ) {
            return false;
          }
        } else if (config.onlyFreshCrossovers) {
          const anyFresh = s.maCrossovers.some(
            (m) => m.type === 'BULLISH_CROSS' || m.type === 'BEARISH_CROSS'
          );
          if (!anyFresh) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (matrixSortBy === 'RVOL_SURGE') {
          const la = a.lateStartSurge ? 1 : 0;
          const lb = b.lateStartSurge ? 1 : 0;
          if (lb !== la) return lb - la;
          if (b.rvolAcceleration !== a.rvolAcceleration) {
            return b.rvolAcceleration - a.rvolAcceleration;
          }
        }
        return b.breakoutScore - a.breakoutScore;
      });
  }, [stocks, config, specialSessionNaRvol, matrixRvolFilter, matrixSortBy]);

  const strictAlertCount = useMemo(
    () => alerts.filter((a) => a.category === 'STRICT_CONFLUENCE').length,
    [alerts]
  );

  const visibleAlerts = useMemo(() => {
    if (alertCategory === 'ALL') return alerts;
    return alerts.filter((a) => a.category === alertCategory);
  }, [alerts, alertCategory]);

  const rsiCellTone = (val: number) => {
    if (val >= 68) return 'text-emerald-300 bg-emerald-950/50';
    if (val >= 58) return 'text-emerald-400 bg-emerald-950/25';
    if (val <= 32) return 'text-rose-300 bg-rose-950/50';
    if (val <= 42) return 'text-rose-400 bg-rose-950/25';
    return 'text-slate-300 bg-transparent';
  };

  return (
    <div className="p-4 space-y-4">
      {/* Primary Background Positional Holding & 5m(8c)/1m(10c) Alert Engine */}
      <StrictConfluencePanel
        stocks={stocks}
        alerts={alerts}
        strictAlertConfig={strictAlertConfig}
        onUpdateStrictAlertConfig={onUpdateStrictAlertConfig}
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        onMarkAllRead={onMarkAllRead}
        onExportAlerts={onExportAlerts}
        onSelectStock={onSelectStock}
      />

      {/* Configuration Controls (Reference MTF RSI & MA Matrix) */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-sm text-slate-100">
              Intraday MTF RSI (All Timeframes Visible) &amp; MA Crossover Scanner
            </h2>
            <p className="text-xs text-slate-400">
              Adjust Min/Max RSI for Day, 4h, 1h, 15m, 5m, 1m, 1W simultaneously alongside RVOL, Cash Shares, and MA crossovers.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono-num text-sky-400 font-semibold">
              {qualifiedStocks.length} Confluent Setups
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
          {/* Confluence & Score */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2">
            <div className="flex justify-between text-slate-300">
              <span>Min Aligned TFs (of 8)</span>
              <span className="font-mono-num font-semibold text-sky-400">
                {draftConfig.minMtfAlignedCount}/8
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="8"
              value={draftConfig.minMtfAlignedCount}
              onChange={(e) =>
                updateConfig({ ...draftConfig, minMtfAlignedCount: Number(e.target.value) })
              }
              className="w-full accent-sky-500"
            />
            <div className="flex justify-between text-slate-300 pt-1">
              <span>Min Breakout Score</span>
              <span className="font-mono-num font-semibold text-emerald-400">
                {draftConfig.minBreakoutScore}
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="90"
              step="5"
              value={draftConfig.minBreakoutScore}
              onChange={(e) =>
                updateConfig({ ...draftConfig, minBreakoutScore: Number(e.target.value) })
              }
              className="w-full accent-emerald-500"
            />
          </div>

          {/* Self-Adjustable Intraday RVOL & Cash Shares */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5">
            <div className="font-semibold text-slate-200">RVOL &amp; Cash Shares</div>
            <div>
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>Min RVOL</span>
                <span className="font-mono-num text-sky-400">{draftConfig.minRvol.toFixed(1)}x</span>
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <input
                  type="range"
                  min="0"
                  max="10"
                  step="0.1"
                  value={Math.min(10, draftConfig.minRvol)}
                  onChange={(e) =>
                    updateConfig({ ...draftConfig, minRvol: Number(e.target.value) })
                  }
                  className="flex-1 accent-sky-500"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={draftConfig.minRvol}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...draftConfig,
                      minRvol: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-16 h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100 text-right"
                />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>Min Cash Shares</span>
                <span className="font-mono-num text-slate-200">
                  {draftConfig.minCashShares.toLocaleString('en-IN')}
                </span>
              </div>
              <input
                type="number"
                step="5000"
                min="0"
                value={draftConfig.minCashShares}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  updateConfig({
                    ...draftConfig,
                    minCashShares: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="mt-1 w-full h-7 px-2 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
              />
              <div className="flex gap-1 mt-1.5">
                {[0, 50000, 100000, 250000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => updateConfig({ ...draftConfig, minCashShares: v })}
                    className={`flex-1 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                      draftConfig.minCashShares === v
                        ? 'border-sky-600/70 bg-sky-950/50 text-sky-200'
                        : 'border-slate-800 bg-[#0F172A] text-slate-400'
                    }`}
                  >
                    {v === 0 ? 'All' : `${v / 1000}k`}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-800/80">
              <label className="block">
                <span className="text-[10px] text-slate-400">Min W-RVOL</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="20"
                  value={draftConfig.minWeeklyRvol ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...draftConfig,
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
                  value={draftConfig.minWeeklyRturnover ?? 0}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...draftConfig,
                      minWeeklyRturnover: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-0.5 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>
            <label className="flex items-center justify-between gap-2 pt-0.5 cursor-pointer">
              <span className="text-amber-300 font-medium">Rapid RVOL / Late-Start Only</span>
              <input
                type="checkbox"
                checked={draftMatrixRvolFilter !== 'ALL'}
                onChange={(e) =>
                  updateMatrixRvolFilter(e.target.checked ? 'RAPID' : 'ALL')
                }
                className="accent-amber-500"
              />
            </label>
          </div>

          {/* 10-Candle Streak Gate + MTF RSI Rules */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2">
            <div className="font-semibold text-slate-200">10-Candle RSI Streak Gate</div>
            <div className="flex flex-wrap gap-1">
              {(['ANY_MTF', '1D', '4h', '1h', '15m', '5m', '1m', '1W'] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() =>
                    updateConfig({
                      ...draftConfig,
                      streakTf: tf as 'ANY_MTF' | AdjustableRsiTimeframe,
                    })
                  }
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num border cursor-pointer ${
                    draftConfig.streakTf === tf
                      ? 'border-sky-500 bg-sky-950/50 text-sky-200 font-semibold'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400'
                  }`}
                >
                  {tf === 'ANY_MTF' ? 'Any' : tf}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-400">Streak &gt; RSI</span>
                <input
                  type="number"
                  min="20"
                  max="95"
                  value={draftConfig.rsiThreshold}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...draftConfig,
                      rsiThreshold: Math.max(10, Math.min(95, Number(e.target.value) || 70)),
                    })
                  }
                  className="mt-0.5 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Min Candles/10</span>
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={draftConfig.minCandlesAboveThreshold}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    updateConfig({
                      ...draftConfig,
                      minCandlesAboveThreshold: Math.max(
                        0,
                        Math.min(10, Number(e.target.value) || 0)
                      ),
                    })
                  }
                  className="mt-0.5 w-full h-7 px-1.5 bg-[#0F172A] border border-slate-800 rounded font-mono-num text-slate-100"
                />
              </label>
            </div>
          </div>

          {/* MTF Rules & MA Crossovers */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2">
            <div className="font-semibold text-slate-200">MA Crossovers &amp; Rules</div>
            <select
              value={draftConfig.selectedMaPair}
              onChange={(e) =>
                updateConfig({
                  ...draftConfig,
                  selectedMaPair: e.target.value as RsiMaFilterConfig['selectedMaPair'],
                })
              }
              className="w-full h-7 px-2 bg-[#0F172A] border border-slate-800 rounded text-slate-100"
            >
              <option value="ALL">All MA Pairs</option>
              <option value="EMA 9/21">EMA 9 / EMA 21 (15m)</option>
              <option value="SMA 20/50">SMA 20 / SMA 50 (1h)</option>
              <option value="EMA 20/VWAP">EMA 20 / VWAP (15m)</option>
              <option value="SMA 50/200">SMA 20 / SMA 200 (Daily)</option>
            </select>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-slate-300">Fresh Crossovers Only</span>
              <input
                type="checkbox"
                checked={draftConfig.onlyFreshCrossovers}
                onChange={(e) =>
                  updateConfig({ ...draftConfig, onlyFreshCrossovers: e.target.checked })
                }
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-slate-300">15m RSI &gt; Daily SMA</span>
              <input
                type="checkbox"
                checked={draftConfig.require15mAboveDailySma}
                onChange={(e) =>
                  updateConfig({ ...draftConfig, require15mAboveDailySma: e.target.checked })
                }
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-slate-300">Daily &amp; Weekly Rising</span>
              <input
                type="checkbox"
                checked={draftConfig.requireDailyWeeklyRising}
                onChange={(e) =>
                  updateConfig({ ...draftConfig, requireDailyWeeklyRising: e.target.checked })
                }
                className="accent-sky-500"
              />
            </label>
          </div>
        </div>

        {/* Always-Visible Multi-Timeframe RSI Controls */}
        <RsiMultiTfGrid
          bounds={draftConfig.rsiBounds}
          onChange={(next) => updateConfig({ ...draftConfig, rsiBounds: next })}
          title="Intraday RSI Filters — All Timeframes Visible (1D · 4h · 1h · 15m · 5m · 1m · 1W)"
        />

        {/* Adjustable Monthly RSI (2–14 Candles) Filter */}
        <MonthlyRsiFilterCard
          value={draftConfig.monthlyRsi ?? createDefaultMonthlyRsiFilter()}
          onChange={(next) => updateConfig({ ...draftConfig, monthlyRsi: next })}
          stocks={stocks}
          title="Intraday Monthly RSI Filter (2–14 Candles · CE 50–100 / PE 50–0 / 70 & 30)"
        />

        <FilterScanActionBar
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={() => {
            const next = !autoRefresh;
            setAutoRefresh(next);
            if (next) {
              onChangeConfig(draftConfig);
              setMatrixRvolFilter(draftMatrixRvolFilter);
            }
          }}
          hasPendingChanges={hasPendingChanges}
          onSearchNow={handleSearchNow}
          matchCount={qualifiedStocks.length}
          totalCount={stocks.length}
          lastScannedIst={lastScannedIst}
          searchLabel="Search MTF Matrix"
        />
      </div>

      {/* Early Late-Start & Rapid RVOL Ignition Radar (Universe-Wide Live Visual Monitor) */}
      <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <TrendingUp className="w-4 h-4 text-amber-400 shrink-0" />
            <h3 className="font-display font-semibold text-sm text-slate-100">
              Early Late-Start &amp; Rapid RVOL Ignition Radar
            </h3>
            <span className="text-xs font-mono-num text-slate-400">
              {rapidRvolSummary.lateStart.length} late-start · {rapidRvolSummary.earlyIgnition.length}{' '}
              early ignition · {rapidRvolSummary.allRapid.length} accelerating
            </span>
          </div>

          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px]">
            {(
              [
                ['ALL_RAPID', `All Rapid (${rapidRvolSummary.allRapid.length})`],
                ['LATE_START', `Late-Start (${rapidRvolSummary.lateStart.length})`],
                ['EARLY_IGNITION', `Early Ignition (${rapidRvolSummary.earlyIgnition.length})`],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setRadarMode(mode)}
                className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  radarMode === mode
                    ? mode === 'LATE_START'
                      ? 'bg-amber-600/80 text-white font-medium'
                      : mode === 'EARLY_IGNITION'
                      ? 'bg-cyan-700 text-white font-medium'
                      : 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {radarCandidates.length === 0 ? (
          <div className="px-4 py-5 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>
              No F&amp;O stocks currently match this RVOL ignition filter. Volume surges will appear
              here automatically as 5m candles accelerate.
            </span>
            {radarMode !== 'ALL_RAPID' && (
              <button
                type="button"
                onClick={() => setRadarMode('ALL_RAPID')}
                className="px-2.5 py-1 rounded border border-slate-700 bg-[#0B1120] text-slate-200 hover:border-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Show All Rapid RVOL
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:gap-px bg-slate-800/70">
            {radarCandidates.map((s) => {
              const stage = getRvolSurgeStage(s);
              return (
                <button
                  key={s.symbol}
                  type="button"
                  {...getHoverProps(s.symbol)}
                  onClick={() => {
                    dismissHover();
                    onSelectStock(s.symbol);
                  }}
                  title={s.rvolSurgeNote}
                  className={`text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                    stage === 'LATE_START'
                      ? 'bg-[#12192A] hover:bg-amber-950/25'
                      : stage === 'EARLY_IGNITION'
                      ? 'bg-[#0F172A] hover:bg-cyan-950/25'
                      : 'bg-[#0F172A] hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {s.symbol}
                      </span>
                      <span
                        className={`text-[10.5px] font-mono-num font-semibold ${
                          s.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {s.side}
                      </span>
                    </div>
                    <RvolVelocityIndicator stock={s} compact />
                  </div>

                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono-num">
                    <span className="text-slate-400 truncate">
                      Gap {s.gapPct >= 0 ? '+' : ''}
                      {s.gapPct.toFixed(1)}% →{' '}
                      <span
                        className={
                          s.liveChangePct >= 0
                            ? 'text-emerald-400 font-semibold'
                            : 'text-rose-400 font-semibold'
                        }
                      >
                        {s.liveChangePct >= 0 ? '+' : ''}
                        {s.liveChangePct.toFixed(2)}%
                      </span>
                    </span>
                    <span className="text-slate-300 shrink-0">
                      {s.rvolTm20 !== null ? `TM ${s.rvolTm20.toFixed(1)}x` : `60s ${s.vol60Burst.toFixed(1)}x`}
                    </span>
                  </div>

                  <div className="mt-1 flex items-center justify-between gap-2 text-[10px] font-mono-num text-slate-400">
                    <span className="truncate">
                      <span className="text-sky-300">
                        ₹{s.option.strike.toLocaleString('en-IN')} {s.option.side}
                      </span>{' '}
                      <span className="text-amber-300 font-semibold">
                        @ ₹{s.option.ltp.toFixed(1)}
                      </span>
                    </span>
                    <span className="shrink-0">
                      {s.rvolRisingBars >= 2
                        ? `${s.rvolRisingBars} rising 5m`
                        : `15m RSI ${s.mtfRsi['15m'].rsi14.toFixed(0)}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Split Workspace: MTF RSI Matrix (Left) + Live Breakout Alerts Feed (Right) */}
      <div ref={resultsRef} className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* MTF RSI & MA Matrix */}
        <div
          className={`xl:col-span-7 bg-[#0F172A] border border-slate-800 rounded overflow-hidden flex flex-col transition-shadow ${
            scanPulse ? 'ring-1 ring-sky-500/70' : ''
          }`}
        >
          <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="font-display font-semibold text-sm text-slate-100">
                Multi-Timeframe RSI Matrix (1m–1W) &amp; MA Signals
              </h3>
              <span className="text-[11px] font-mono-num text-slate-400">
                {qualifiedStocks.length} matching
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5">
                {(
                  [
                    ['ALL', 'All'],
                    ['RAPID', 'Rapid RVOL ↑'],
                    ['LATE_START', 'Late-Start'],
                  ] as const
                ).map(([m, lbl]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateMatrixRvolFilter(m)}
                    className={`px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      matrixRvolFilter === m
                        ? m === 'LATE_START'
                          ? 'bg-amber-600/80 text-white font-medium'
                          : m === 'RAPID'
                          ? 'bg-emerald-700 text-white font-medium'
                          : 'bg-slate-800 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5">
                {(
                  [
                    ['SCORE', 'Score ↓'],
                    ['RVOL_SURGE', 'RVOL Surge ↓'],
                  ] as const
                ).map(([s, lbl]) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setMatrixSortBy(s)}
                    className={`px-2 py-0.5 rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      matrixSortBy === s
                        ? s === 'RVOL_SURGE'
                          ? 'bg-amber-600/80 text-white font-medium'
                          : 'bg-slate-800 text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
                  <th className="py-2 px-2.5">Stock</th>
                  <th className="py-2 px-2">RVOL Surge</th>
                  {TIMEFRAMES.map((tf) => (
                    <th key={tf} className="py-2 px-1 text-center font-mono-num">
                      {tf}
                    </th>
                  ))}
                  <th
                    className="py-2 px-1 text-center font-mono-num text-purple-300"
                    title="Live Monthly RSI for the selected candle period (2–14) with 50 and 70/30 crossing markers"
                  >
                    1M({config.monthlyRsi?.period ?? 2})
                  </th>
                  <th className="py-2 px-1.5 text-right font-mono-num">OI Δ%</th>
                  <th className="py-2 px-1.5 text-right font-mono-num">Deliv%</th>
                  <th className="py-2 px-2">MA Signal</th>
                  <th className="py-2 px-2 text-right">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {qualifiedStocks.slice(0, 40).map((r) => {
                  const stage = getRvolSurgeStage(r);
                  const rowHighlight =
                    stage === 'LATE_START'
                      ? 'bg-amber-950/15 hover:bg-amber-950/25'
                      : stage === 'EARLY_IGNITION'
                      ? 'bg-cyan-950/10 hover:bg-cyan-950/20'
                      : stage === 'SURGING'
                      ? 'bg-emerald-950/10 hover:bg-emerald-950/20'
                      : 'hover:bg-slate-800/40';
                  return (
                    <tr
                      key={r.symbol}
                      {...getHoverProps(r.symbol)}
                      onClick={() => {
                        dismissHover();
                        onSelectStock(r.symbol);
                      }}
                      className={`${rowHighlight} transition-colors cursor-pointer`}
                    >
                      <td className="py-2 px-2.5" title={r.rvolSurgeNote}>
                        <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                          <span>{r.symbol}</span>
                          <span className={r.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'}>
                            {r.side}
                          </span>
                          {r.lateStartSurge && (
                            <span className="text-[9.5px] font-mono-num text-amber-300/90 font-medium">
                              Gap {r.gapPct >= 0 ? '+' : ''}
                              {r.gapPct.toFixed(1)}%
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono-num">
                          {r.liveChangePct >= 0 ? '+' : ''}
                          {r.liveChangePct.toFixed(2)}% ·{' '}
                          <span className="text-sky-300">
                            ATM ₹{r.option.strike.toLocaleString('en-IN')} {r.option.side}
                          </span>{' '}
                          <span className="text-amber-300 font-semibold">
                            @ ₹{r.option.ltp.toFixed(2)}
                          </span>{' '}
                          <span className="text-slate-400">
                            (1L ₹
                            {(
                              r.option.lotValue ?? Math.round(r.option.ltp * r.lotSize)
                            ).toLocaleString('en-IN')}
                            )
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-2">
                        <RvolVelocityIndicator stock={r} />
                      </td>
                    {TIMEFRAMES.map((tf) => {
                      const v = r.mtfRsi[tf]?.rsi14 ?? 50;
                      return (
                        <td key={tf} className="py-1.5 px-0.5 text-center font-mono-num">
                          <span className={`inline-block w-9 py-0.5 rounded text-[11px] ${rsiCellTone(v)}`}>
                            {v.toFixed(0)}
                          </span>
                        </td>
                      );
                    })}
                    {(() => {
                      const mp = config.monthlyRsi?.period ?? 2;
                      const pt = getMonthlyRsiPoint(r, mp);
                      const cross = formatMonthlyRsiCrossBadge(r, mp);
                      const val = pt?.current ?? 50;
                      return (
                        <td
                          className="py-1.5 px-1 text-center font-mono-num"
                          title={
                            pt
                              ? `Monthly RSI(${mp}): Prev ${pt.prev.toFixed(1)} → Live ${pt.current.toFixed(1)}${
                                  cross ? ` · ${cross.label}` : ''
                                }`
                              : `Monthly RSI(${mp})`
                          }
                        >
                          <span
                            className={`inline-block min-w-[38px] px-1 py-0.5 rounded text-[11px] ${
                              cross
                                ? 'bg-purple-950/70 text-purple-200 font-semibold border border-purple-600/60'
                                : rsiCellTone(val)
                            }`}
                          >
                            {val.toFixed(0)}
                            {pt?.crossedAbove70
                              ? '↑70'
                              : pt?.crossedBelow30
                              ? '↓30'
                              : pt?.crossedAbove50
                              ? '↑50'
                              : pt?.crossedBelow50
                              ? '↓50'
                              : ''}
                          </span>
                        </td>
                      );
                    })()}
                    <td
                      className={`py-2 px-1.5 text-right font-mono-num ${
                        (r.oiChange1dPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {r.oiChange1dPct !== null
                        ? `${r.oiChange1dPct >= 0 ? '+' : ''}${r.oiChange1dPct.toFixed(1)}%`
                        : '—'}
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono-num text-amber-300">
                      {r.deliveryPct !== null ? `${r.deliveryPct.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2 px-2 text-[11px] font-mono-num">
                      <span
                        className={
                          r.primaryMaSignal.type.includes('BULL')
                            ? 'text-emerald-400'
                            : r.primaryMaSignal.type.includes('BEAR')
                            ? 'text-rose-400'
                            : 'text-slate-400'
                        }
                      >
                        {r.primaryMaSignal.pair}{' '}
                        {r.primaryMaSignal.type === 'BULLISH_CROSS'
                          ? 'CROSS ↑'
                          : r.primaryMaSignal.type === 'BEARISH_CROSS'
                          ? 'CROSS ↓'
                          : r.primaryMaSignal.type === 'ALIGNED_BULL'
                          ? 'BULL'
                          : r.primaryMaSignal.type === 'ALIGNED_BEAR'
                          ? 'BEAR'
                          : 'FLAT'}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right font-mono-num font-semibold text-sky-400">
                      {r.breakoutScore}
                    </td>
                  </tr>
                  );
                })}
                {qualifiedStocks.length === 0 && (
                  <tr>
                    <td colSpan={15} className="py-10 text-center text-slate-400">
                      No F&amp;O stocks match the current MTF RSI, Monthly RSI, Weekly RVOL &amp; Cash Shares filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Live High-Probability Breakout Alerts Feed */}
        <div className="xl:col-span-5 bg-[#0F172A] border border-slate-800 rounded overflow-hidden flex flex-col">
          <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-400" />
              <h3 className="font-display font-semibold text-sm text-slate-100">
                Breakout Alerts ({visibleAlerts.length})
              </h3>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleSound}
                title="Toggle spoken voice callouts (Window · Stock · Time)"
                className={`p-1.5 rounded border text-xs cursor-pointer ${
                  soundEnabled
                    ? 'border-emerald-600/60 bg-emerald-950/40 text-emerald-300'
                    : 'border-slate-800 bg-[#0B1120] text-slate-400'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onMarkAllRead}
                title="Mark all alerts read"
                className="p-1.5 rounded border border-slate-800 bg-[#0B1120] text-slate-300 hover:border-slate-700 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onExportAlerts}
                title="Export alerts CSV"
                className="p-1.5 rounded border border-slate-800 bg-[#0B1120] text-slate-300 hover:border-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="px-3 py-2 border-b border-slate-800 bg-[#0B1120] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['ALL', `All Strict (${visibleAlerts.length})`],
                  ['STRICT_CONFLUENCE', `7/7 Confluence (${strictAlertCount})`],
                ] as const
              ).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setAlertCategory(cat)}
                  className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap shrink-0 cursor-pointer ${
                    alertCategory === cat
                      ? 'bg-sky-700 text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[10px] text-slate-500">
              Other noisy alerts disabled
            </span>
          </div>

          <div className="divide-y divide-slate-800/70 max-h-[560px] overflow-y-auto">
            {visibleAlerts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No 7/7 Strict Confluence alerts triggered yet. Waiting for 5m RSI(9) + 1m RSI(14) alignment with SMA20/200, ST(7,3), 1D &amp; 15m RSI(9).
              </div>
            ) : (
              visibleAlerts.map((a) => {
                const liveRow = stockBySymbol.get(a.symbol);
                const showVelocity =
                  liveRow &&
                  (a.category === 'RVOL_ACCELERATION' || isRapidRvolStock(liveRow));
                const isStrictAlert = a.category === 'STRICT_CONFLUENCE';
                const isEarlyRoomAlert = a.category === 'LEVEL_ROOM_BREAK';
                const isSectorAlert = a.category === 'SECTOR_IGNITION';
                const isMonthlyRsiAlert = a.category === 'MONTHLY_RSI_CROSS';
                const roomStage = a.roomAlertStage ?? liveRow?.roomAlertStage;
                return (
                  <button
                    key={a.id}
                    type="button"
                    {...getHoverProps(a.symbol)}
                    onClick={() => {
                      dismissHover();
                      onSelectStock(a.symbol);
                    }}
                    className={`w-full text-left p-3 hover:bg-slate-800/40 transition-colors cursor-pointer ${
                      isStrictAlert
                        ? a.side === 'CE'
                          ? 'bg-emerald-950/20'
                          : 'bg-rose-950/20'
                        : isMonthlyRsiAlert
                        ? 'bg-purple-950/20'
                        : isSectorAlert
                        ? 'bg-emerald-950/20'
                        : a.category === 'RVOL_ACCELERATION'
                        ? 'bg-amber-950/15'
                        : isEarlyRoomAlert
                        ? 'bg-cyan-950/15'
                        : !a.read
                        ? 'bg-sky-950/15'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-xs font-semibold whitespace-nowrap ${
                            a.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {isSectorAlert ? `${a.sector} ${a.side}` : `${a.symbol} ${a.side}`}
                        </span>
                        {isStrictAlert ? (
                          <span
                            className={`text-[10px] font-mono-num font-semibold whitespace-nowrap ${
                              a.side === 'CE' ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            7/7 STRICT
                          </span>
                        ) : isMonthlyRsiAlert ? (
                          <span className="text-[10px] font-mono-num font-semibold text-purple-300 whitespace-nowrap">
                            MONTHLY RSI
                          </span>
                        ) : isSectorAlert ? (
                          <span className="text-[10px] font-mono-num font-semibold text-emerald-300 whitespace-nowrap">
                            SECTOR IGNITION
                          </span>
                        ) : isEarlyRoomAlert ? (
                          <span
                            className={`text-[10px] font-mono-num font-semibold whitespace-nowrap ${
                              roomStage === 'NEXT_LEVEL_ROLLOVER'
                                ? 'text-cyan-300'
                                : roomStage === 'APPROACHING_TARGET'
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                            }`}
                          >
                            {roomStage === 'NEXT_LEVEL_ROLLOVER'
                              ? 'ROLLED → NEXT'
                              : roomStage === 'APPROACHING_TARGET'
                              ? 'NEAR LEVEL'
                              : 'EARLY ROOM'}
                            {a.roomPoints !== null && a.roomPoints > 0
                              ? ` · +${a.roomPoints.toFixed(1)}pt`
                              : ''}
                          </span>
                        ) : showVelocity && liveRow ? (
                          <RvolVelocityIndicator stock={liveRow} compact />
                        ) : a.category === 'RVOL_ACCELERATION' ? (
                          <span className="text-[10px] font-mono-num font-semibold text-amber-300">
                            RVOL SURGE
                          </span>
                        ) : null}
                        <span className="text-[10px] font-mono-num text-slate-400 truncate">
                          {a.priority} · {a.tier}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono-num text-slate-400 whitespace-nowrap shrink-0">
                        {a.timestampIst} IST · Score {a.score}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-slate-100 mt-1">{a.headline}</div>
                    <div className="text-[11px] text-slate-400 mt-1 font-mono-num">
                      {a.mtfRsiConfluence} · {a.maCrossLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                      {a.optionSymbol} ₹{a.optionLtp.toFixed(1)} · OI{' '}
                      {a.oiChange1dPct !== null
                        ? `${a.oiChange1dPct >= 0 ? '+' : ''}${a.oiChange1dPct.toFixed(1)}%`
                        : '—'}{' '}
                      · Deliv {a.deliveryPct !== null ? `${a.deliveryPct.toFixed(1)}%` : '—'}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
