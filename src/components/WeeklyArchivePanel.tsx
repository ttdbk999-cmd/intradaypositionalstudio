import {
  Archive,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Download,
  FileJson,
  FileSpreadsheet,
  Flame,
  RefreshCw,
  Search,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  ArchiveEventCategory,
  ArchiveTimelineResponse,
  TradingWeekBucket,
  WeeklyCatalogResponse,
  WeeklyDaySlot,
} from '../types/market.js';
import { useStockHover } from './StockHoverChart.js';

interface WeeklyArchivePanelProps {
  selectedDate?: string;
  onSelectDate?: (dateIso: string) => void;
  onSelectStock: (symbol: string) => void;
  standalone?: boolean;
}

type ScopeMode = 'day' | 'last5' | 'week' | 'all';

const CATEGORY_META: Record<
  ArchiveEventCategory,
  { label: string; cls: string }
> = {
  IMP_GOLD: {
    label: 'IMP GOLD',
    cls: 'border-amber-400/80 bg-amber-500/20 text-amber-200',
  },
  W1_W4_WINDOW: {
    label: 'W1–W4',
    cls: 'border-sky-500/70 bg-sky-950/50 text-sky-200',
  },
  CANDLE_STREAK: {
    label: 'CANDLE 6/7/8',
    cls: 'border-orange-500/70 bg-orange-950/50 text-orange-200',
  },
  IMP_POSITIONAL: {
    label: 'POSITIONAL',
    cls: 'border-emerald-500/60 bg-emerald-950/40 text-emerald-200',
  },
  ALERT: {
    label: 'ALERT',
    cls: 'border-violet-500/70 bg-violet-950/50 text-violet-200',
  },
};

export const WeeklyArchivePanel: React.FC<WeeklyArchivePanelProps> = ({
  selectedDate: externalSelectedDate,
  onSelectDate: externalOnSelectDate,
  onSelectStock,
  standalone = false,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [catalog, setCatalog] = useState<WeeklyCatalogResponse | null>(null);
  const [timeline, setTimeline] = useState<ArchiveTimelineResponse | null>(null);
  const [internalDate, setInternalDate] = useState<string>(externalSelectedDate ?? '');
  const [scopeMode, setScopeMode] = useState<ScopeMode>('day');
  const [selectedWeekStart, setSelectedWeekStart] = useState<string>('');
  const [showAllWeeksHistory, setShowAllWeeksHistory] = useState<boolean>(false);
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ArchiveEventCategory>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);

  const activeDate = externalSelectedDate || internalDate;

  const setActiveDate = useCallback(
    (dateIso: string) => {
      setInternalDate(dateIso);
      externalOnSelectDate?.(dateIso);
    },
    [externalOnSelectDate]
  );

  const triggerDownload = (url: string, label: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setDownloadFeedback(`Downloading ${label}...`);
    window.setTimeout(() => setDownloadFeedback(null), 2600);
  };

  const loadCatalog = useCallback(async () => {
    try {
      const resp = await fetch('/api/archives/weekly-catalog');
      if (!resp.ok) return;
      const json: WeeklyCatalogResponse = await resp.json();
      setCatalog(json);
      setSelectedWeekStart((cur) => cur || json.weeks[0]?.weekStart || '');
      const latestSessionDate =
        json.last5Sessions[json.last5Sessions.length - 1]?.dateIso ||
        json.savedDates[0] ||
        json.todayIso;
      if (!externalSelectedDate) {
        setInternalDate((cur) => cur || latestSessionDate);
      }
    } catch {
      // Ignore transient load errors
    }
  }, [externalSelectedDate]);

  const buildQueryParams = useCallback(
    (mode: ScopeMode, weekStartOverride?: string, dateOverride?: string) => {
      const qs = new URLSearchParams();
      qs.set('mode', mode);
      if (mode === 'day') {
        const latestSessionDate =
          catalog?.last5Sessions[catalog.last5Sessions.length - 1]?.dateIso ||
          catalog?.savedDates[0] ||
          catalog?.todayIso;
        const d = dateOverride || activeDate || latestSessionDate;
        if (d) qs.set('date', d);
      } else if (mode === 'week') {
        const w = weekStartOverride || selectedWeekStart || catalog?.weeks[0]?.weekStart;
        if (w) qs.set('weekStart', w);
      }
      return qs.toString();
    },
    [activeDate, selectedWeekStart, catalog]
  );

  const loadTimeline = useCallback(async () => {
    setLoading(true);
    try {
      const q = buildQueryParams(scopeMode);
      const resp = await fetch(`/api/archives/timeline?${q}`);
      if (!resp.ok) return;
      const json: ArchiveTimelineResponse = await resp.json();
      setTimeline(json);
    } catch {
      // Ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams, scopeMode]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (!catalog) return;
    void loadTimeline();
  }, [catalog, scopeMode, selectedWeekStart, activeDate, loadTimeline]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadCatalog();
      void loadTimeline();
    }, 10_000);
    return () => window.clearInterval(id);
  }, [loadCatalog, loadTimeline]);

  const last5Sessions: WeeklyDaySlot[] = useMemo(() => {
    return catalog?.last5Sessions ?? [];
  }, [catalog]);

  const selectedSessionSlot = useMemo(() => {
    return (
      last5Sessions.find((s) => s.dateIso === activeDate) ??
      last5Sessions[last5Sessions.length - 1] ??
      null
    );
  }, [last5Sessions, activeDate]);

  const filteredRows = useMemo(() => {
    const all = timeline?.rows ?? [];
    const q = searchTerm.trim().toUpperCase();
    return all.filter((r) => {
      if (categoryFilter !== 'ALL' && r.category !== categoryFilter) return false;
      if (
        q &&
        !r.symbol.includes(q) &&
        !r.sector.toUpperCase().includes(q) &&
        !r.details.toUpperCase().includes(q) &&
        !r.stageOrWindow.toUpperCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [timeline, categoryFilter, searchTerm]);

  const handleSelectSessionDay = (dateIso: string) => {
    setActiveDate(dateIso);
    setScopeMode('day');
  };

  const handleSelectWeek = (w: TradingWeekBucket) => {
    setSelectedWeekStart(w.weekStart);
    setScopeMode('week');
  };

  const handleSelectHistoryDaySlot = (dateIso: string, weekStart: string) => {
    setSelectedWeekStart(weekStart);
    setActiveDate(dateIso);
    setScopeMode('day');
  };

  return (
    <div className={standalone ? 'p-4 space-y-4' : 'space-y-4'}>
      {/* Workspace Header: Last 5 Sessions (Each Day Separate) + 1-Click Downloads */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CalendarDays className="w-4 h-4 text-emerald-400" />
              <h2 className="font-display font-semibold text-sm text-slate-100">
                Last 5 Sessions — Each Day Separate
              </h2>
              {catalog && (
                <span
                  className={`text-[11px] font-mono-num font-semibold px-2 py-0.5 rounded border ${
                    catalog.isRecordingNow
                      ? 'border-emerald-600/70 bg-emerald-950/50 text-emerald-300'
                      : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}
                >
                  {catalog.isRecordingNow ? 'RECORDING LIVE' : 'AUTO-SAVED'} ·{' '}
                  {catalog.recordingWindowLabel}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              Full 57-column Analytics CSV: separate W1/W2/W3/W4 entry times, Sector Rank &amp; Rank-1
              takeover time, Swing Coil, Gap % vs Post-Open %, Daily/15m/1H Opt RSI, RVOL &amp; Turnover
              percentiles, Spot MFE/MAE (Max Drawdown), and 1-Lot Option P&amp;L across all 4 alert types.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedSessionSlot && (
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    `/api/archives/download-csv?mode=day&date=${encodeURIComponent(
                      selectedSessionSlot.dateIso
                    )}`,
                    `${selectedSessionSlot.dayNum} ${selectedSessionSlot.monthShort} (${selectedSessionSlot.dateIso}) CSV`
                  )
                }
                className="h-8 px-3 rounded border border-sky-600/80 bg-sky-950/50 hover:bg-sky-900/60 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-sky-300" />
                <span>
                  Download {selectedSessionSlot.dayNum} {selectedSessionSlot.monthShort} CSV
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  '/api/archives/download-csv?mode=last5',
                  'Last 5 Sessions Complete Excel CSV'
                )
              }
              className="h-8 px-3 rounded border border-emerald-500/80 bg-emerald-600/20 hover:bg-emerald-600/35 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-300" />
              <span>Download Last 5 Sessions CSV</span>
            </button>

            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  '/api/archives/download-json?mode=last5',
                  'Last 5 Sessions Full JSON'
                )
              }
              className="h-8 px-3 rounded border border-amber-600/70 bg-amber-950/40 hover:bg-amber-950/70 text-xs font-medium text-amber-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileJson className="w-3.5 h-3.5 text-amber-300" />
              <span>Last 5 JSON</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void loadCatalog();
                void loadTimeline();
              }}
              className="h-8 px-2.5 rounded border border-slate-800 bg-[#0B1120] hover:border-slate-700 text-xs text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-sky-400 ${loading ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {downloadFeedback && (
          <div className="text-xs font-mono-num text-emerald-300 flex items-center gap-1.5 pt-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{downloadFeedback}</span>
          </div>
        )}
      </div>

      {/* LAST 5 SESSIONS — EACH DAY SEPARATE (5 Separate Day Cards) */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-0.5">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-display font-semibold text-slate-200 uppercase tracking-wide text-[11px]">
              Last {last5Sessions.length} Trading Sessions (Separate Days)
            </span>
            {last5Sessions.length > 0 && (
              <span className="font-mono-num text-[11px] text-slate-400">
                {last5Sessions.map((d) => `${d.dayNum} ${d.monthShort}`).join('  ·  ')}
              </span>
            )}
          </div>

          {(catalog?.weeks.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => setShowAllWeeksHistory((v) => !v)}
              className="text-[11px] font-mono-num text-slate-400 hover:text-sky-300 inline-flex items-center gap-1 cursor-pointer"
            >
              <Archive className="w-3 h-3" />
              <span>
                {showAllWeeksHistory ? 'Hide' : 'Show'} All Past Weeks ({catalog?.totalSavedDays ?? 0}{' '}
                saved days)
              </span>
              {showAllWeeksHistory ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>

        {last5Sessions.length === 0 ? (
          <div className="bg-[#0F172A] border border-slate-800 rounded p-6 text-center text-xs text-slate-400">
            No trading sessions saved yet. Recording runs automatically Mon–Fri 09:08–15:30 IST.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {last5Sessions.map((day, idx) => {
              const isSelected = scopeMode === 'day' && activeDate === day.dateIso;
              const isLatest = idx === last5Sessions.length - 1;
              return (
                <div
                  key={day.dateIso}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectSessionDay(day.dateIso)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectSessionDay(day.dateIso);
                    }
                  }}
                  className={`rounded border p-3 transition-colors cursor-pointer flex flex-col justify-between gap-2.5 ${
                    isSelected
                      ? 'border-sky-400 bg-[#11203B] shadow-lg shadow-sky-950/40'
                      : 'border-slate-800 bg-[#0F172A] hover:border-slate-600'
                  }`}
                >
                  {/* Card Top: Day number + date + badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono-num text-xl font-bold text-slate-100 leading-none">
                          {day.dayNum}
                        </span>
                        <span className="text-xs font-semibold text-sky-300">
                          {day.monthShort}
                        </span>
                        <span className="text-[11px] text-slate-400">{day.dayShort}</span>
                      </div>
                      <div className="font-mono-num text-[10px] text-slate-500 mt-1">
                        {day.dateIso}
                      </div>
                    </div>

                    <span
                      className={`text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded border ${
                        day.isToday
                          ? 'border-emerald-500/80 bg-emerald-950/60 text-emerald-300'
                          : isLatest
                          ? 'border-amber-500/70 bg-amber-950/50 text-amber-300'
                          : 'border-slate-700 bg-[#0B1120] text-slate-400'
                      }`}
                    >
                      {day.isToday ? 'TODAY' : isLatest ? 'LATEST' : `DAY ${idx + 1}`}
                    </span>
                  </div>

                  {/* Per-Day Recorded Breakdown */}
                  <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono-num bg-[#0B1120]/80 rounded border border-slate-800/80 p-2">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Total</span>
                      <span className="text-slate-100 font-bold">{day.totalRecorded}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-amber-300/90">GOLD</span>
                      <span className="text-amber-300 font-semibold">{day.goldCount}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sky-300/90">W1–W4</span>
                      <span className="text-sky-300 font-semibold">{day.w1w4Count}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-orange-300/90">6/7/8c</span>
                      <span className="text-orange-300 font-semibold">{day.candleStreakCount}</span>
                    </div>
                  </div>

                  {/* Separate 1-Click Day Download Buttons */}
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectSessionDay(day.dateIso);
                        triggerDownload(
                          `/api/archives/download-csv?mode=day&date=${encodeURIComponent(
                            day.dateIso
                          )}`,
                          `${day.dayNum} ${day.monthShort} (${day.dateIso}) CSV`
                        );
                      }}
                      className="flex-1 h-7 px-2 rounded border border-emerald-700/70 bg-emerald-950/40 hover:bg-emerald-950/75 text-[11px] font-medium text-emerald-200 inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Day CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectSessionDay(day.dateIso);
                        triggerDownload(
                          `/api/archives/download-json?mode=day&date=${encodeURIComponent(
                            day.dateIso
                          )}`,
                          `${day.dayNum} ${day.monthShort} (${day.dateIso}) JSON`
                        );
                      }}
                      className="h-7 px-2 rounded border border-slate-700 bg-[#0B1120] hover:border-amber-500/70 text-[11px] text-amber-200 inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <FileJson className="w-3 h-3" />
                      <span>JSON</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Optional Expandable Older 5-Day Weeks Archive (Never Overwrites Prior Weeks) */}
      {showAllWeeksHistory && (catalog?.weeks.length ?? 0) > 0 && (
        <div className="bg-[#0F172A] border border-slate-800 rounded p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Calendar className="w-3.5 h-3.5 text-sky-400" />
              <span>All Recorded 5-Day Weeks (Mon–Fri History)</span>
            </div>
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  '/api/archives/download-csv?mode=all',
                  'All Recorded Weeks Master CSV'
                )
              }
              className="h-7 px-2.5 rounded border border-emerald-700/70 bg-emerald-950/40 hover:bg-emerald-950/70 text-[11px] font-medium text-emerald-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>Download All Weeks CSV ({catalog?.totalSavedDays} Days)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {(catalog?.weeks ?? []).map((week) => {
              const isSelectedWeek = scopeMode === 'week' && selectedWeekStart === week.weekStart;
              return (
                <div
                  key={week.weekStart}
                  className={`rounded border p-2.5 space-y-2 transition-colors ${
                    isSelectedWeek
                      ? 'border-sky-500/80 bg-[#111C33]'
                      : 'border-slate-800 bg-[#0B1120]/70 hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectWeek(week)}
                      className="text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-display font-semibold text-xs text-slate-100 group-hover:text-sky-300">
                          Week · {week.weekLabel}
                        </span>
                        {week.isCurrentWeek && (
                          <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/70 text-emerald-300">
                            THIS WEEK
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono-num text-slate-400 mt-0.5">
                        {week.dayRangeShort} · {week.savedDaysCount}/5 days · {week.totalRecorded} rec
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        triggerDownload(
                          `/api/archives/download-csv?mode=week&weekStart=${encodeURIComponent(
                            week.weekStart
                          )}`,
                          `Week (${week.weekLabel}) CSV`
                        )
                      }
                      className="h-6 px-2 rounded border border-emerald-700/60 bg-emerald-950/40 hover:bg-emerald-950/70 text-[10.5px] text-emerald-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Week CSV</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-5 gap-1.5">
                    {week.days.map((d) => {
                      const isDaySelected = scopeMode === 'day' && activeDate === d.dateIso;
                      return (
                        <button
                          key={d.dateIso}
                          type="button"
                          onClick={() => handleSelectHistoryDaySlot(d.dateIso, week.weekStart)}
                          className={`rounded border p-1.5 text-left transition-colors cursor-pointer ${
                            isDaySelected
                              ? 'border-sky-400 bg-sky-950/60'
                              : d.hasData
                              ? 'border-emerald-800/70 bg-[#0F172A] hover:border-emerald-500/70'
                              : 'border-slate-800/70 bg-[#0B1120]/40 opacity-60 hover:opacity-100'
                          }`}
                        >
                          <div className="flex items-center justify-between font-mono-num">
                            <span className="text-[9.5px] text-slate-400">{d.dayShort}</span>
                            <span className="text-[11px] font-bold text-slate-100">{d.dayNum}</span>
                          </div>
                          <div className="mt-0.5 font-mono-num text-[9.5px]">
                            {d.hasData ? (
                              <span className="text-emerald-400 font-semibold">
                                {d.totalRecorded} rec
                              </span>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected Session Separate Recorded Timeline Table (What was recorded & Exact IST Time) */}
      <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="p-3 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Clock className="w-4 h-4 text-sky-400" />
            <span className="font-display font-semibold text-xs text-slate-100">
              {timeline?.label ?? 'Session Recorded Timeline'}
            </span>
            <span className="text-[11px] font-mono-num text-slate-400">
              ({filteredRows.length} of {timeline?.totalCount ?? 0} rows)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Scope Quick Switcher */}
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
              {(
                [
                  ['day', 'Selected Day'],
                  ['last5', 'All Last 5 Combined'],
                  ['all', 'All Weeks'],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setScopeMode(m)}
                  className={`px-2 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                    scopeMode === m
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
              onClick={() =>
                triggerDownload(
                  `/api/archives/download-csv?${buildQueryParams(scopeMode)}`,
                  `${timeline?.label ?? 'Selected View'} CSV`
                )
              }
              className="h-7 px-2.5 rounded border border-emerald-700/70 bg-emerald-950/40 hover:bg-emerald-950/70 text-[11px] font-medium text-emerald-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3 h-3" />
              <span>Download View CSV</span>
            </button>
          </div>
        </div>

        {/* Category Filter Bar + Search */}
        <div className="px-3 py-2 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 bg-[#0B1120]/50">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-num">
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`px-2 py-0.5 rounded border cursor-pointer ${
                categoryFilter === 'ALL'
                  ? 'border-sky-500 bg-sky-950/60 text-sky-200 font-semibold'
                  : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
              }`}
            >
              ALL ({timeline?.totalCount ?? 0})
            </button>
            {(
              [
                'IMP_GOLD',
                'W1_W4_WINDOW',
                'CANDLE_STREAK',
                'IMP_POSITIONAL',
                'ALERT',
              ] as const
            ).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2 py-0.5 rounded border cursor-pointer ${
                  categoryFilter === cat
                    ? CATEGORY_META[cat].cls + ' font-semibold'
                    : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
                }`}
              >
                {CATEGORY_META[cat].label} ({timeline?.categoryCounts[cat] ?? 0})
              </button>
            ))}
          </div>

          <label className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter symbol, GOLD, W1, 8/8..."
              className="h-7 pl-7 pr-2.5 rounded border border-slate-800 bg-[#0B1120] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-600 w-56"
            />
          </label>
        </div>

        {/* Recorded Rows Table */}
        {filteredRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No recorded events match this session/filter yet. Live events are saved automatically
            Mon–Fri (09:08–15:30 IST).
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-[#0B1120]">
                <tr className="border-b border-slate-800 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                  <th className="py-2 px-2.5">Date · Exact Time (IST)</th>
                  <th className="py-2 px-2.5">Category</th>
                  <th className="py-2 px-2.5">Stock · Side</th>
                  <th className="py-2 px-2.5">Stage / Window</th>
                  <th className="py-2 px-2.5 text-right">Spot</th>
                  <th className="py-2 px-2.5 text-right">ATM Option</th>
                  <th className="py-2 px-2.5 text-right">Score / P&amp;L</th>
                  <th className="py-2 px-2.5">Recorded Timeline Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono-num">
                {filteredRows.slice(0, 500).map((r, idx) => {
                  const catMeta = CATEGORY_META[r.category];
                  return (
                    <tr
                      key={`${r.date}-${r.timeIst}-${r.category}-${r.symbol}-${r.side}-${idx}`}
                      {...getHoverProps(r.symbol)}
                      onClick={() => {
                        dismissHover();
                        onSelectStock(r.symbol);
                      }}
                      className="hover:bg-slate-800/45 transition-colors cursor-pointer"
                    >
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <div className="text-slate-100 font-semibold">{r.timeIst} IST</div>
                        <div className="text-[10px] text-slate-400">
                          {r.date} ({r.dayShort})
                        </div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${catMeta.cls}`}
                        >
                          {r.category === 'IMP_GOLD' && <Crown className="w-2.5 h-2.5" />}
                          {r.category === 'CANDLE_STREAK' && <Flame className="w-2.5 h-2.5" />}
                          <span>{catMeta.label}</span>
                        </span>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-sans font-semibold text-slate-100">{r.symbol}</span>
                          <span
                            className={`text-[10.5px] font-semibold ${
                              r.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {r.side}
                          </span>
                        </div>
                        {r.sector && (
                          <div className="font-sans text-[10px] text-slate-400">{r.sector}</div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-slate-200">
                        <div>{r.stageOrWindow}</div>
                        {r.pivotSummary && (
                          <div className="text-[10px] text-slate-400">{r.pivotSummary}</div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-right whitespace-nowrap text-slate-300">
                        {r.spotAtDetect !== null ? `₹${r.spotAtDetect.toFixed(1)}` : '—'}
                        {r.spotLatestOrBest !== null &&
                        r.spotAtDetect !== null &&
                        Math.abs(r.spotLatestOrBest - r.spotAtDetect) > 0.05 ? (
                          <div className="text-[10px] text-slate-400">
                            → ₹{r.spotLatestOrBest.toFixed(1)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2 px-2.5 text-right whitespace-nowrap text-sky-300">
                        {r.optAtDetect !== null ? `₹${r.optAtDetect.toFixed(1)}` : '—'}
                        {r.optLatestOrBest !== null &&
                        r.optAtDetect !== null &&
                        Math.abs(r.optLatestOrBest - r.optAtDetect) > 0.05 ? (
                          <div className="text-[10px] text-emerald-300">
                            → ₹{r.optLatestOrBest.toFixed(1)}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {r.score !== null && (
                          <div className="text-amber-300 font-semibold">{r.score}</div>
                        )}
                        {(r.bestLotPnlRs !== undefined && r.bestLotPnlRs !== null) ||
                        r.estLotPnlRs !== null ? (
                          <div className="text-[10.5px] font-semibold text-emerald-400">
                            Pk +₹
                            {Math.max(0, r.bestLotPnlRs ?? r.estLotPnlRs ?? 0).toLocaleString(
                              'en-IN'
                            )}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2 px-2.5 font-sans text-[11px] text-slate-300 max-w-md">
                        {r.details}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredRows.length > 500 && (
              <div className="px-3 py-2 text-center text-[11px] text-slate-400 border-t border-slate-800 bg-[#0B1120]">
                Showing first 500 of {filteredRows.length} rows in preview — click{' '}
                <strong className="text-emerald-300">Download View CSV</strong> to export all rows.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
