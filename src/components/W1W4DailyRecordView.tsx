import {
  Archive,
  BarChart3,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Crown,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  PauseCircle,
  RefreshCw,
  Search,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  Side,
  W1W4AllDaysResponse,
  W1W4DayResponse,
  W1W4RecordEntry,
  W1W4WindowId,
} from '../types/market.js';
import {
  getEntryTimingCue,
  getPrimaryWindow,
  getTimeSlot,
} from '../utils/w1w4Analyzer.js';
import { useStockHover } from './StockHoverChart.js';
import { W1W4DailyReportPanel } from './W1W4DailyReportPanel.js';
import { W1W4ProfitAnalyzerPanel } from './W1W4ProfitAnalyzerPanel.js';
import { WeeklyArchivePanel } from './WeeklyArchivePanel.js';

interface W1W4DailyRecordViewProps {
  onSelectStock: (symbol: string) => void;
}

type W1W4SubView = 'WINDOWS' | 'WEEKLY_ARCHIVE' | 'DAILY_REPORT' | 'ANALYZER';
type TimeBandFilter = 'FULL_DAY' | 'OPEN_945' | 'MORN_1030' | 'MIDDAY' | 'AFTERNOON';

const TIME_BAND_OPTIONS: Array<{
  id: TimeBandFilter;
  label: string;
  minStart: number;
  minEnd: number;
}> = [
  { id: 'FULL_DAY', label: 'Full Day 09:08–15:30', minStart: 0, minEnd: 1440 },
  { id: 'OPEN_945', label: '09:08–09:45', minStart: 9 * 60 + 8, minEnd: 9 * 60 + 45 },
  { id: 'MORN_1030', label: '09:45–10:30', minStart: 9 * 60 + 45, minEnd: 10 * 60 + 30 },
  { id: 'MIDDAY', label: '10:30–13:30', minStart: 10 * 60 + 30, minEnd: 13 * 60 + 30 },
  { id: 'AFTERNOON', label: '13:30–15:30', minStart: 13 * 60 + 30, minEnd: 15 * 60 + 35 },
];

const WINDOW_META: Array<{
  id: W1W4WindowId;
  title: string;
  subtitle: string;
  accentBorder: string;
  accentText: string;
  activeCardClass: string;
}> = [
  {
    id: 'W1',
    title: 'Window 1 (W1)',
    subtitle: 'Seats 1–4 · Top Activity Leaders',
    accentBorder: 'border-t-sky-500',
    accentText: 'text-sky-300',
    activeCardClass: 'border-sky-500/80 bg-sky-950/35',
  },
  {
    id: 'W2',
    title: 'Window 2 (W2)',
    subtitle: 'Seats 5–8 · High Activity Core',
    accentBorder: 'border-t-emerald-500',
    accentText: 'text-emerald-300',
    activeCardClass: 'border-emerald-500/80 bg-emerald-950/35',
  },
  {
    id: 'W3',
    title: 'Window 3 (W3)',
    subtitle: 'Seats 9–12 · Momentum Core',
    accentBorder: 'border-t-amber-500',
    accentText: 'text-amber-300',
    activeCardClass: 'border-amber-500/80 bg-amber-950/35',
  },
  {
    id: 'W4',
    title: 'Window 4 (W4)',
    subtitle: '8 Room Study · Level Guy Valid',
    accentBorder: 'border-t-violet-500',
    accentText: 'text-violet-300',
    activeCardClass: 'border-violet-500/80 bg-violet-950/35',
  },
];

export const W1W4DailyRecordView: React.FC<W1W4DailyRecordViewProps> = ({ onSelectStock }) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [subView, setSubView] = useState<W1W4SubView>('WINDOWS');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [data, setData] = useState<W1W4DayResponse | null>(null);
  const [allDaysData, setAllDaysData] = useState<W1W4AllDaysResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingAllDays, setLoadingAllDays] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [timeBand, setTimeBand] = useState<TimeBandFilter>('FULL_DAY');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [activeOnly, setActiveOnly] = useState<boolean>(false);
  const [hideShortFlickers, setHideShortFlickers] = useState<boolean>(true);
  const [sortMode, setSortMode] = useState<'ACTIVE_FIRST' | 'LATEST_ARRIVAL' | 'TIME' | 'PNL'>(
    'ACTIVE_FIRST'
  );
  const [windowFilter, setWindowFilter] = useState<'ALL' | W1W4WindowId>('ALL');
  const [sideFilter, setSideFilter] = useState<'ALL' | Side>('ALL');
  const [exportedSummaryNotice, setExportedSummaryNotice] = useState<boolean>(false);

  const loadDay = useCallback(async (dateOverride?: string, showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const q = dateOverride ? `?date=${encodeURIComponent(dateOverride)}` : '';
      const resp = await fetch(`/api/w1w4-records${q}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json: W1W4DayResponse = await resp.json();
      setData(json);
      if (!dateOverride) {
        setSelectedDate((cur) => cur || json.date);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load W1–W4 daily record');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAllDays = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoadingAllDays(true);
    try {
      const resp = await fetch('/api/w1w4-records/all');
      if (!resp.ok) return;
      const json: W1W4AllDaysResponse = await resp.json();
      setAllDaysData(json);
    } catch {
      // Ignore background analyzer fetch error
    } finally {
      setLoadingAllDays(false);
    }
  }, []);

  useEffect(() => {
    void loadDay(selectedDate || undefined, true);
  }, [selectedDate, loadDay]);

  useEffect(() => {
    if (subView === 'ANALYZER' && !allDaysData) {
      void loadAllDays(true);
    }
  }, [subView, allDaysData, loadAllDays]);

  // Poll every 5 seconds while viewing the tab so live entries/arrival times update automatically
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadDay(selectedDate || undefined, false);
      if (subView === 'ANALYZER') {
        void loadAllDays(false);
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [selectedDate, subView, loadDay, loadAllDays]);

  const { baseFiltered, hiddenFlickerCount } = useMemo<{
    baseFiltered: W1W4RecordEntry[];
    hiddenFlickerCount: number;
  }>(() => {
    const rows = data?.records ?? [];
    const band = TIME_BAND_OPTIONS.find((b) => b.id === timeBand) ?? TIME_BAND_OPTIONS[0];
    const q = searchTerm.trim().toUpperCase();
    let hidden = 0;

    const list = rows.filter((r) => {
      if (timeBand !== 'FULL_DAY') {
        if (r.entryMinutesOfDay < band.minStart || r.entryMinutesOfDay >= band.minEnd) {
          return false;
        }
      }
      if (sideFilter !== 'ALL' && r.side !== sideFilter) {
        return false;
      }
      if (activeOnly && !r.active) {
        return false;
      }
      if (q && !r.symbol.includes(q) && !r.sector.toUpperCase().includes(q)) {
        return false;
      }
      const isShortFlicker = !r.active && r.totalMinutes < 0.5;
      if (isShortFlicker) {
        hidden++;
        if (hideShortFlickers) return false;
      }
      return true;
    });
    return { baseFiltered: list, hiddenFlickerCount: hidden };
  }, [data, timeBand, searchTerm, activeOnly, hideShortFlickers, sideFilter]);

  const sortRows = useCallback(
    (rows: W1W4RecordEntry[]) =>
      [...rows].sort((a, b) => {
        if (sortMode === 'PNL') {
          return (b.bestEstLotPnlRs ?? b.estLotPnlRs ?? 0) - (a.bestEstLotPnlRs ?? a.estLotPnlRs ?? 0);
        }
        if (sortMode === 'LATEST_ARRIVAL') {
          return b.entryTimeIst.localeCompare(a.entryTimeIst);
        }
        if (sortMode === 'ACTIVE_FIRST') {
          if (a.active !== b.active) return a.active ? -1 : 1;
          if (a.active && b.active) {
            return (b.bestEstLotPnlRs ?? b.estLotPnlRs ?? 0) - (a.bestEstLotPnlRs ?? a.estLotPnlRs ?? 0);
          }
          return b.totalMinutes - a.totalMinutes;
        }
        return a.entryTimeIst.localeCompare(b.entryTimeIst);
      }),
    [sortMode]
  );

  // Separate W1, W2, W3, W4 buckets
  const groupedByWindow = useMemo<Record<W1W4WindowId, W1W4RecordEntry[]>>(() => {
    const buckets: Record<W1W4WindowId, W1W4RecordEntry[]> = {
      W1: [],
      W2: [],
      W3: [],
      W4: [],
    };
    for (const r of baseFiltered) {
      buckets[getPrimaryWindow(r)].push(r);
    }
    return {
      W1: sortRows(buckets.W1),
      W2: sortRows(buckets.W2),
      W3: sortRows(buckets.W3),
      W4: sortRows(buckets.W4),
    };
  }, [baseFiltered, sortRows]);

  const visibleWindows = useMemo(
    () =>
      windowFilter === 'ALL'
        ? WINDOW_META
        : WINDOW_META.filter((m) => m.id === windowFilter),
    [windowFilter]
  );

  const visibleRecords = useMemo(() => {
    if (windowFilter === 'ALL') return baseFiltered;
    return groupedByWindow[windowFilter];
  }, [windowFilter, baseFiltered, groupedByWindow]);

  const summary = useMemo(() => {
    const all = visibleRecords;
    const activeCount = all.filter((r) => r.active).length;
    const lgValid = all.filter((r) => r.levelGuyValid).length;
    const totalEstLotPnl = all.reduce((acc, r) => acc + (r.estLotPnlRs ?? 0), 0);
    const totalBestLotPnl = all.reduce((acc, r) => acc + (r.bestEstLotPnlRs ?? 0), 0);
    return {
      total: all.length,
      activeCount,
      lgValid,
      totalEstLotPnl,
      totalBestLotPnl,
    };
  }, [visibleRecords]);

  const triggerDownload = (url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const activeDate = selectedDate || data?.date || '';

  const handleExportDailySummary = () => {
    const q = activeDate ? `?date=${encodeURIComponent(activeDate)}` : '';
    triggerDownload(`/api/w1w4-records/daily-summary${q}`);
    setExportedSummaryNotice(true);
    window.setTimeout(() => setExportedSummaryNotice(false), 2200);
  };
  const status = data?.status;
  const isRecording = status?.state === 'RECORDING';

  const renderWindowTable = (rows: W1W4RecordEntry[], winId: W1W4WindowId) => {
    if (rows.length === 0) {
      return (
        <div className="px-4 py-5 text-center text-xs text-slate-500">
          No {winId} rows match the current filter.
        </div>
      );
    }

    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
              <th className="py-2 px-2.5">Stock · Side</th>
              <th className="py-2 px-2.5">Arrived (IST) · Entry Timing</th>
              <th className="py-2 px-2.5">Window Path &amp; Clock</th>
              <th className="py-2 px-2.5 text-right">Hold (W1/W2/W3/W4)</th>
              <th className="py-2 px-2.5 text-right">Entry → Peak Spot</th>
              <th className="py-2 px-2.5 text-right">Peak Move / Peak Time</th>
              <th className="py-2 px-2.5 text-right">RVOL</th>
              <th className="py-2 px-2.5">Level Guy</th>
              <th className="py-2 px-2.5 text-right">Locked ATM Opt · Peak 1-Lot Profit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 font-mono-num">
            {rows.map((r) => {
              const peakOpt = r.atmOptionBestEst ?? r.atmOptionCurrentEst;
              const peakOptDiff = Math.max(0, Number((peakOpt - r.atmOptionEntryEst).toFixed(2)));
              const peakOptPct =
                r.peakOptionPnlPct ??
                (r.atmOptionEntryEst > 0
                  ? Number(((peakOptDiff / r.atmOptionEntryEst) * 100).toFixed(1))
                  : 0);
              const bestLotPnl = Math.max(0, r.bestEstLotPnlRs ?? r.estLotPnlRs ?? 0);
              const cue = getEntryTimingCue(r.entryMinutesOfDay, r.totalMinutes, r.active);
              const cueColor =
                cue.tone === 'emerald'
                  ? 'text-emerald-400'
                  : cue.tone === 'sky'
                  ? 'text-sky-300'
                  : cue.tone === 'amber'
                  ? 'text-amber-300'
                  : 'text-rose-300';
              // Always keep the immutable first window entry time (never overwrite with re-entry timestamps)
              const winEnteredAt = r.windowEntryTimes?.[winId] || r.entryTimeIst;
              const isGoldStock = r.positionalTier === 'HIGH_PRIORITY';

              return (
                <tr
                  key={`${r.date}-${r.symbol}-${r.side}`}
                  {...getHoverProps(r.symbol)}
                  onClick={() => {
                    dismissHover();
                    onSelectStock(r.symbol);
                  }}
                  className={`transition-colors cursor-pointer ${
                    isGoldStock
                      ? 'bg-amber-950/20 hover:bg-amber-950/35 border-l-2 border-l-amber-400'
                      : 'hover:bg-slate-800/45'
                  }`}
                >
                  <td className="py-2 px-2.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-sans font-semibold ${
                          isGoldStock ? 'text-amber-200' : 'text-slate-100'
                        }`}
                      >
                        {r.symbol}
                      </span>
                      <span
                        className={`text-[10.5px] font-semibold ${
                          r.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {r.side}
                      </span>
                      {isGoldStock && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded border border-amber-400/80 bg-amber-500/20 text-[9.5px] font-mono-num font-bold text-amber-300">
                          <Crown className="w-2.5 h-2.5 text-amber-400" />
                          GOLD
                        </span>
                      )}
                      {r.liveSide && r.liveSide !== r.side && (
                        <span className="text-[10px] font-mono-num text-amber-300">
                          (Now {r.liveSide})
                        </span>
                      )}
                    </div>
                    <div className="font-sans text-[10.5px] text-slate-400">
                      {r.tier} · {r.sector}
                    </div>
                  </td>

                  <td className="py-2 px-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-100 font-semibold">{r.entryTimeIst}</span>
                      <span className="text-[10px] text-slate-500">IST</span>
                    </div>
                    <div className="text-[10px] flex items-center gap-1.5">
                      <span className={`font-semibold ${cueColor}`}>{cue.label}</span>
                      <span className="text-slate-500">·</span>
                      <span className="text-slate-400">{getTimeSlot(r.entryMinutesOfDay)}</span>
                    </div>
                    <div
                      className={`text-[10px] ${
                        r.active ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {r.active ? 'ACTIVE LIVE' : `Exited ${r.exitTimeIst ?? '—'}`}
                    </div>
                  </td>

                  <td className="py-2 px-2.5">
                    <div
                      className={
                        r.active ? 'text-sky-300 font-semibold' : 'text-slate-400 font-medium'
                      }
                    >
                      {r.active && r.currentWindow ? `NOW ${r.currentWindow}` : `FIRST ${r.firstWindow}`}
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      {r.windowsVisited.join(' → ')}
                    </div>
                    {winEnteredAt && winEnteredAt !== r.entryTimeIst && (
                      <div className="text-[10px] text-sky-300/90">
                        {winId} @ {winEnteredAt}
                      </div>
                    )}
                  </td>

                  <td className="py-2 px-2.5 text-right">
                    <div className="text-slate-200 font-semibold">
                      {r.totalMinutes.toFixed(1)}m
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      {r.minutesInW1.toFixed(1)} / {r.minutesInW2.toFixed(1)} /{' '}
                      {r.minutesInW3.toFixed(1)} / {r.minutesInW4.toFixed(1)}
                    </div>
                  </td>

                  <td className="py-2 px-2.5 text-right">
                    <div className="text-slate-300">
                      ₹{r.entryPrice.toFixed(2)} →{' '}
                      <span className="text-emerald-300 font-semibold">
                        ₹{r.bestPrice.toFixed(2)}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {r.side === 'CE' ? 'Low' : 'High'} ₹{r.worstPrice.toFixed(2)}
                      {r.worstMovePct < 0 ? ` (${r.worstMovePct.toFixed(1)}%)` : ''}
                    </div>
                  </td>

                  <td className="py-2 px-2.5 text-right">
                    <div className="text-emerald-400 font-semibold">
                      +{r.bestMovePct.toFixed(2)}%
                    </div>
                    <div className="text-sky-300 text-[10.5px]">
                      @ {r.peakPriceTimeIst ?? r.entryTimeIst}
                    </div>
                  </td>

                  <td className="py-2 px-2.5 text-right">
                    <div className="text-slate-200">
                      {r.entryRvol !== null ? `${r.entryRvol.toFixed(1)}x` : 'N/A'}
                    </div>
                    <div className="text-[10.5px] text-sky-300">
                      Pk {r.peakRvol !== null ? `${r.peakRvol.toFixed(1)}x` : 'N/A'}
                    </div>
                  </td>

                  <td className="py-2 px-2.5">
                    <div
                      className={
                        r.levelGuyValid
                          ? 'text-emerald-400 font-semibold'
                          : 'text-slate-400'
                      }
                    >
                      {r.levelGuyValid ? 'VALID ROOM' : 'NO / THIN'}
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      {r.levelGuyTargetSource ?? '—'}{' '}
                      {r.levelGuyRoomPts !== null
                        ? `${r.levelGuyRoomPts >= 0 ? '+' : ''}${r.levelGuyRoomPts.toFixed(1)}pt`
                        : ''}
                    </div>
                  </td>

                  <td className="py-2 px-2.5 text-right">
                    <div className="text-sky-300 font-semibold">
                      ₹{r.atmStrike.toLocaleString('en-IN')} {r.side}
                      {r.lotSize ? (
                        <span className="text-[10px] font-normal text-slate-400 ml-1">
                          · {r.lotSize.toLocaleString('en-IN')}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[10.5px] text-slate-300">
                      <span className="text-rose-300">₹{r.atmOptionEntryEst.toFixed(2)}</span> →{' '}
                      <span className="text-emerald-300 font-semibold">
                        ₹{peakOpt.toFixed(2)}
                      </span>{' '}
                      <span className="text-emerald-400">
                        (+{peakOptPct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="text-[10.5px]">
                      <span className="text-emerald-400 font-semibold">
                        Peak +₹{bestLotPnl.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="p-4 space-y-4">
      {/* Header, Workspace Mode Switcher & Exports */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display font-semibold text-sm text-slate-100">
                W1 / W2 / W3 / W4 Windows · Daily Report · Profit Analyzer
              </h2>
              {status && (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-mono-num font-semibold ${
                    isRecording
                      ? 'text-emerald-400'
                      : status.state === 'PAUSED_FEED_STALLED'
                      ? 'text-amber-300'
                      : 'text-slate-300'
                  }`}
                >
                  {isRecording ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>{status.reason}</span>
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-400 font-mono-num">
              Full-day IST arrival tracking (09:08–15:30) · Auto-saves 5-day trading weeks (W1–W4,
              IMP GOLD, Candles 6/7/8 &amp; Alerts)
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Date Selector */}
            <label className="inline-flex items-center gap-1.5 h-8 bg-[#0B1120] border border-slate-800 rounded px-2.5">
              <Calendar className="w-3.5 h-3.5 text-sky-400" />
              <select
                value={activeDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-xs font-mono-num text-slate-100 focus:outline-none cursor-pointer"
              >
                {(data?.availableDates ?? [activeDate]).filter(Boolean).map((d) => (
                  <option key={d} value={d} className="bg-[#0F172A] text-slate-100">
                    {d}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => {
                void loadDay(activeDate || undefined, true);
                if (subView === 'ANALYZER') void loadAllDays(true);
              }}
              className="h-8 px-2.5 rounded border border-slate-800 bg-[#0B1120] hover:border-slate-700 text-xs text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  loading || loadingAllDays ? 'animate-spin text-sky-400' : 'text-sky-400'
                }`}
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleExportDailySummary}
              title="Download JSON archive of today's detected high-priority stocks and peak activity scores"
              className="h-8 px-3 rounded border border-amber-600/70 bg-amber-950/40 hover:bg-amber-950/70 text-xs font-medium text-amber-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <FileJson className="w-3.5 h-3.5 text-amber-300" />
              <span>{exportedSummaryNotice ? 'Exported Summary JSON' : 'Export Daily Summary'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  `/api/w1w4-records/daily-report${
                    activeDate ? `?date=${encodeURIComponent(activeDate)}` : ''
                  }`
                )
              }
              className="h-8 px-3 rounded border border-sky-700/70 bg-sky-950/40 hover:bg-sky-950/70 text-xs font-medium text-sky-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Daily Report HTML</span>
            </button>

            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  `/api/w1w4-records/export${
                    activeDate ? `?date=${encodeURIComponent(activeDate)}` : ''
                  }`
                )
              }
              className="h-8 px-3 rounded border border-emerald-700/70 bg-emerald-950/40 hover:bg-emerald-950/70 text-xs font-medium text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Day CSV</span>
            </button>

            <button
              type="button"
              onClick={() => triggerDownload('/api/archives/download-csv?mode=all')}
              title="Download EVERYTHING recorded across all 5-day weeks (W1-W4, IMP GOLD, Positional, Candles 6/7/8 & Alerts with exact IST times)"
              className="h-8 px-3 rounded border border-emerald-500/80 bg-emerald-600/20 hover:bg-emerald-600/35 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300" />
              <span>Download Everything (All Weeks)</span>
            </button>
          </div>
        </div>

        {/* Sub-View Mode Tabs */}
        <div className="pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded border border-slate-800 bg-[#0B1120] p-1 gap-1 text-xs">
            <button
              type="button"
              onClick={() => setSubView('WINDOWS')}
              className={`px-3 py-1.5 rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                subView === 'WINDOWS'
                  ? 'bg-sky-700 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>W1 / W2 / W3 / W4 Windows</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('WEEKLY_ARCHIVE')}
              className={`px-3 py-1.5 rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                subView === 'WEEKLY_ARCHIVE'
                  ? 'bg-amber-600 text-slate-950 font-semibold'
                  : 'text-amber-300 hover:text-amber-100'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>5-Day Weekly Archive &amp; Full Log</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('DAILY_REPORT')}
              className={`px-3 py-1.5 rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                subView === 'DAILY_REPORT'
                  ? 'bg-sky-700 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Daily Report</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('ANALYZER')}
              className={`px-3 py-1.5 rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                subView === 'ANALYZER'
                  ? 'bg-emerald-700 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Profit Conditions Analyzer</span>
            </button>
          </div>

          <div className="text-[11px] font-mono-num text-slate-400">
            Session {activeDate || 'Today'} · {data?.records.length ?? 0} logged entries ·{' '}
            {(data?.availableDates ?? []).length} saved day(s)
          </div>
        </div>
      </div>

      {/* Sub-View 1B: 5-Day Weekly Rolling Archive & Full Recorded Log */}
      {subView === 'WEEKLY_ARCHIVE' && (
        <WeeklyArchivePanel
          selectedDate={activeDate}
          onSelectDate={(d) => setSelectedDate(d)}
          onSelectStock={onSelectStock}
        />
      )}

      {/* Sub-View 2: Daily Report */}
      {subView === 'DAILY_REPORT' && (
        <W1W4DailyReportPanel
          date={activeDate}
          records={data?.records ?? []}
          hideShortFlickers={hideShortFlickers}
          onSelectStock={onSelectStock}
          onDownloadHtmlReport={() =>
            triggerDownload(
              `/api/w1w4-records/daily-report${
                activeDate ? `?date=${encodeURIComponent(activeDate)}` : ''
              }`
            )
          }
          onDownloadCsv={() =>
            triggerDownload(
              `/api/w1w4-records/export${
                activeDate ? `?date=${encodeURIComponent(activeDate)}` : ''
              }`
            )
          }
        />
      )}

      {/* Sub-View 3: Profit Conditions Analyzer */}
      {subView === 'ANALYZER' && (
        <W1W4ProfitAnalyzerPanel
          selectedDate={activeDate}
          dayRecords={data?.records ?? []}
          allDaysData={allDaysData}
          loadingAllDays={loadingAllDays}
          onSelectStock={onSelectStock}
        />
      )}

      {/* Sub-View 1: Separate W1, W2, W3, W4 Windows */}
      {subView === 'WINDOWS' && (
        <>
          {/* Separate Clickable W1, W2, W3, W4 Window Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {WINDOW_META.map((meta) => {
              const wRows = groupedByWindow[meta.id];
              const wActive = wRows.filter((r) => r.active).length;
              const wGoldCount = wRows.filter((r) => r.positionalTier === 'HIGH_PRIORITY').length;
              const wPeakPnl = wRows.reduce((acc, r) => acc + Math.max(0, r.bestEstLotPnlRs ?? r.estLotPnlRs ?? 0), 0);
              const isSelected = windowFilter === meta.id;

              return (
                <button
                  key={meta.id}
                  type="button"
                  onClick={() => setWindowFilter((cur) => (cur === meta.id ? 'ALL' : meta.id))}
                  className={`text-left rounded border border-t-2 ${meta.accentBorder} p-3 transition-colors cursor-pointer ${
                    isSelected
                      ? meta.activeCardClass
                      : 'bg-[#0F172A] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className={`font-display font-bold text-sm ${meta.accentText}`}>
                        {meta.id}
                      </span>
                      {wGoldCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded border border-amber-400/70 bg-amber-500/20 text-[9.5px] font-mono-num font-bold text-amber-300">
                          <Crown className="w-2.5 h-2.5 text-amber-400" />
                          {wGoldCount} GOLD
                        </span>
                      )}
                    </div>
                    <span className="font-mono-num text-[11px] text-slate-300">
                      <span className="text-emerald-400 font-semibold">{wActive} live</span>
                      <span className="text-slate-500"> · {wRows.length} total</span>
                    </span>
                  </div>
                  <div className="text-[10.5px] text-slate-400 mt-0.5 truncate">
                    {meta.subtitle}
                  </div>
                  <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-baseline justify-between font-mono-num">
                    <span className="text-sm font-semibold text-emerald-400">
                      +₹{Math.max(0, wPeakPnl).toLocaleString('en-IN')}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      Peak Profit
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* KPI Strip + Time Slot / Search / Window Filters */}
          <div className="bg-[#0F172A] border border-slate-800 rounded p-3 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-5 font-mono-num">
                <div>
                  <div className="text-[10.5px] text-slate-400">
                    {windowFilter === 'ALL' ? 'Logged Stocks (W1–W4)' : `${windowFilter} Stocks`}
                  </div>
                  <div className="text-base font-semibold text-slate-100">
                    {summary.total}{' '}
                    <span className="text-[11px] font-normal text-slate-400">
                      / {data?.records.length ?? 0} day total
                    </span>
                  </div>
                </div>
                <div className="border-l border-slate-800 pl-4">
                  <div className="text-[10.5px] text-slate-400">Active Live</div>
                  <div className="text-base font-semibold text-emerald-400">
                    {summary.activeCount}
                  </div>
                </div>
                <div className="border-l border-slate-800 pl-4">
                  <div className="text-[10.5px] text-slate-400">Level Guy Valid</div>
                  <div className="text-base font-semibold text-sky-400">{summary.lgValid}</div>
                </div>
                <div className="border-l border-slate-800 pl-4">
                  <div className="text-[10.5px] text-slate-400">Peak 1-Lot Opt Profit (Recorded)</div>
                  <div className="text-sm font-semibold text-emerald-400">
                    +₹{Math.max(0, summary.totalBestLotPnl).toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {/* Quick Symbol/Sector Search */}
              <label className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search LODHA, PRESTIGE, REALTY..."
                  className="h-8 pl-7 pr-2.5 rounded border border-slate-800 bg-[#0B1120] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-600 w-60"
                />
              </label>
            </div>

            <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
              {/* Entry Time-Slot Filter Bar (Full Day default so afternoon arrivals like GODREJPROP are never hidden) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 mr-1">
                  <Clock className="w-3 h-3 text-sky-400" />
                  <span>Entry Time:</span>
                </span>
                <div className="inline-flex flex-wrap rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
                  {TIME_BAND_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTimeBand(opt.id)}
                      className={`px-2 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                        timeBand === opt.id
                          ? 'bg-sky-700 text-white font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Active W1-W4 Only Toggle */}
                <button
                  type="button"
                  onClick={() => setActiveOnly((v) => !v)}
                  className={`px-2.5 py-1 rounded border text-[11px] font-mono-num cursor-pointer whitespace-nowrap ${
                    activeOnly
                      ? 'border-sky-600/70 bg-sky-950/50 text-sky-200 font-semibold'
                      : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {activeOnly ? `Active Only (${summary.activeCount})` : 'Active + Exited'}
                </button>

                {/* Hide <0.5m Flicker Ghosts Toggle */}
                <button
                  type="button"
                  onClick={() => setHideShortFlickers((v) => !v)}
                  title="Hides exited <30s opening flickers so only real sustained W1–W4 moves appear"
                  className={`px-2.5 py-1 rounded border text-[11px] font-mono-num cursor-pointer whitespace-nowrap ${
                    hideShortFlickers
                      ? 'border-emerald-700/70 bg-emerald-950/40 text-emerald-200 font-semibold'
                      : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {hideShortFlickers
                    ? `Hide <0.5m (${hiddenFlickerCount})`
                    : `Showing <0.5m (${hiddenFlickerCount})`}
                </button>

                {/* Sort Mode */}
                <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
                  {(
                    [
                      ['ACTIVE_FIRST', 'Active'],
                      ['LATEST_ARRIVAL', 'Latest'],
                      ['TIME', '09:15↑'],
                      ['PNL', 'P&L'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setSortMode(k)}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        sortMode === k
                          ? 'bg-sky-700 text-white font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {/* Window Switcher */}
                <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
                  {(['ALL', 'W1', 'W2', 'W3', 'W4'] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setWindowFilter(w)}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        windowFilter === w
                          ? 'bg-sky-700 text-white font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {w === 'ALL' ? 'All 4 Split' : w}
                    </button>
                  ))}
                </div>

                {/* Side Filter */}
                <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
                  {(['ALL', 'CE', 'PE'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSideFilter(s)}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        sideFilter === s
                          ? s === 'CE'
                            ? 'bg-emerald-800 text-emerald-100 font-semibold'
                            : s === 'PE'
                            ? 'bg-rose-800 text-rose-100 font-semibold'
                            : 'bg-slate-800 text-white font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Separate W1, W2, W3, W4 Window Sections */}
          {error ? (
            <div className="bg-[#0F172A] border border-slate-800 rounded p-8 text-center text-xs text-rose-400">
              Unable to load daily record ({error}).
            </div>
          ) : visibleRecords.length === 0 ? (
            <div className="bg-[#0F172A] border border-slate-800 rounded p-10 text-center space-y-2 text-xs text-slate-400">
              <div className="text-slate-200 font-medium">
                No W1–W4 rows match the current filter for {activeDate || 'today'}.
              </div>
              <div>
                {status?.state === 'RECORDING'
                  ? 'Recorder is live — rows appear automatically as real NSE F&O stocks enter W1–W4.'
                  : status?.reason ??
                    'Start the app during market hours on a weekday. Rows populate automatically using real NSE prices only.'}
              </div>
              {(timeBand !== 'FULL_DAY' || searchTerm) && (
                <button
                  type="button"
                  onClick={() => {
                    setTimeBand('FULL_DAY');
                    setSearchTerm('');
                  }}
                  className="mt-2 px-3 py-1 rounded border border-sky-600/60 bg-sky-950/40 text-sky-200 hover:bg-sky-950/60 text-xs cursor-pointer"
                >
                  Show All {data?.records.length ?? 0} Full-Day Rows (09:15–15:30)
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleWindows.map((meta) => {
                const wRows = groupedByWindow[meta.id];
                const wActive = wRows.filter((r) => r.active).length;
                const wGoldCount = wRows.filter((r) => r.positionalTier === 'HIGH_PRIORITY').length;
                const wPeakPnl = wRows.reduce((acc, r) => acc + Math.max(0, r.bestEstLotPnlRs ?? r.estLotPnlRs ?? 0), 0);

                return (
                  <section
                    key={meta.id}
                    className={`bg-[#0F172A] border border-slate-800 border-t-2 ${meta.accentBorder} rounded overflow-hidden`}
                  >
                    <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className={`font-display font-bold text-sm ${meta.accentText}`}>
                          {meta.title}
                        </h3>
                        <span className="text-[11px] text-slate-400">{meta.subtitle}</span>
                        <span className="font-mono-num text-[11px] text-slate-300 border-l border-slate-700 pl-2.5">
                          <span className="text-emerald-400 font-semibold">{wActive} live</span>
                          <span className="text-slate-500"> · {wRows.length} rows</span>
                        </span>
                        {wGoldCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-400/70 bg-amber-500/20 text-[10px] font-mono-num font-bold text-amber-300">
                            <Crown className="w-3 h-3 text-amber-400" />
                            {wGoldCount} GOLD
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 font-mono-num text-xs">
                        <div>
                          <span className="text-slate-400 mr-1.5">Window Peak Profit:</span>
                          <span className="text-emerald-400 font-semibold">
                            +₹{Math.max(0, wPeakPnl).toLocaleString('en-IN')}
                          </span>
                        </div>
                        {windowFilter === 'ALL' ? (
                          <button
                            type="button"
                            onClick={() => setWindowFilter(meta.id)}
                            className="px-2 py-0.5 rounded border border-slate-700 bg-[#0B1120] hover:border-sky-500/70 text-[10.5px] text-slate-200 cursor-pointer"
                          >
                            Only {meta.id}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setWindowFilter('ALL')}
                            className="px-2 py-0.5 rounded border border-sky-600/70 bg-sky-950/40 text-[10.5px] text-sky-200 cursor-pointer"
                          >
                            Show All 4 (W1–W4)
                          </button>
                        )}
                      </div>
                    </div>

                    {renderWindowTable(wRows, meta.id)}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
