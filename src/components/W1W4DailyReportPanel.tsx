import { Clock, Download, FileText, Search } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { W1W4RecordEntry, W1W4WindowId } from '../types/market.js';
import {
  computeBucketStats,
  computeOverallSummary,
  getEntryTimingCue,
  getPrimaryWindow,
  getTimeSlot,
  TIME_SLOT_META,
  TIME_SLOT_ORDER,
} from '../utils/w1w4Analyzer.js';
import { useStockHover } from './StockHoverChart.js';

interface W1W4DailyReportPanelProps {
  date: string;
  records: W1W4RecordEntry[];
  hideShortFlickers: boolean;
  onSelectStock: (symbol: string) => void;
  onDownloadHtmlReport: () => void;
  onDownloadCsv: () => void;
}

function fmtRs(val: number): string {
  const abs = Math.abs(Math.round(val)).toLocaleString('en-IN');
  return `${val >= 0 ? '+' : '-'}₹${abs}`;
}

export const W1W4DailyReportPanel: React.FC<W1W4DailyReportPanelProps> = ({
  date,
  records,
  hideShortFlickers,
  onSelectStock,
  onDownloadHtmlReport,
  onDownloadCsv,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [windowBasis, setWindowBasis] = useState<'FIRST' | 'PRIMARY'>('PRIMARY');
  const [timelineOrder, setTimelineOrder] = useState<'LATEST' | 'CHRONO'>('LATEST');
  const [timelineSearch, setTimelineSearch] = useState('');

  const rows = useMemo(
    () =>
      hideShortFlickers
        ? records.filter((r) => r.active || r.totalMinutes >= 0.5)
        : records,
    [records, hideShortFlickers]
  );

  const summary = useMemo(() => computeOverallSummary(rows, 'LIVE_PNL'), [rows]);

  const windowStats = useMemo(() => {
    const wins: W1W4WindowId[] = ['W1', 'W2', 'W3', 'W4'];
    return wins.map((w) => {
      const list = rows.filter((r) =>
        windowBasis === 'FIRST' ? r.firstWindow === w : getPrimaryWindow(r) === w
      );
      return computeBucketStats(w, w, list, 'LIVE_PNL');
    });
  }, [rows, windowBasis]);

  const timeSlotStats = useMemo(() => {
    return TIME_SLOT_ORDER.map((slot) => {
      const list = rows.filter((r) => getTimeSlot(r.entryMinutesOfDay) === slot);
      return computeBucketStats(slot, slot, list, 'LIVE_PNL', TIME_SLOT_META[slot].phase);
    }).filter((b) => b.count > 0);
  }, [rows]);

  const maxSlotAbsPnl = useMemo(
    () => Math.max(1000, ...timeSlotStats.map((s) => Math.abs(s.netPnlRs))),
    [timeSlotStats]
  );

  const topWinners = useMemo(
    () =>
      [...rows]
        .filter((r) => (r.estLotPnlRs ?? 0) > 0)
        .sort((a, b) => (b.estLotPnlRs ?? 0) - (a.estLotPnlRs ?? 0))
        .slice(0, 6),
    [rows]
  );

  const topLosers = useMemo(
    () =>
      [...rows]
        .filter((r) => (r.estLotPnlRs ?? 0) < 0)
        .sort((a, b) => (a.estLotPnlRs ?? 0) - (b.estLotPnlRs ?? 0))
        .slice(0, 6),
    [rows]
  );

  const timelineRows = useMemo(() => {
    const q = timelineSearch.trim().toUpperCase();
    const filtered = q
      ? rows.filter(
          (r) =>
            r.symbol.includes(q) ||
            r.sector.toUpperCase().includes(q) ||
            r.firstWindow.includes(q) ||
            (r.currentWindow ?? '').includes(q)
        )
      : rows;
    return [...filtered].sort((a, b) =>
      timelineOrder === 'LATEST'
        ? b.entryTimeIst.localeCompare(a.entryTimeIst)
        : a.entryTimeIst.localeCompare(b.entryTimeIst)
    );
  }, [rows, timelineOrder, timelineSearch]);

  if (rows.length === 0) {
    return (
      <div className="bg-[#0F172A] border border-slate-800 rounded p-10 text-center space-y-2 text-xs text-slate-400">
        <div className="text-slate-200 font-semibold">
          No sustained W1–W4 trades recorded for {date || 'this date'} yet.
        </div>
        <div>
          Once real NSE F&amp;O stocks enter W1–W4, the full Daily Report with arrival timestamps,
          window P&amp;L, and entry time-slot breakdown builds here automatically.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Report Header & Export Bar */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display font-semibold text-sm text-slate-100">
            Daily W1–W4 Session Report · {date}
          </h3>
          <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
            {summary.total} sustained entries ({summary.activeCount} live ·{' '}
            {summary.total - summary.activeCount} exited) · 1-Lot Locked ATM Option P&amp;L
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onDownloadHtmlReport}
            className="h-8 px-3 rounded border border-sky-700/70 bg-sky-950/40 hover:bg-sky-950/70 text-xs font-medium text-sky-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Download Daily Report (HTML / Print)</span>
          </button>
          <button
            type="button"
            onClick={onDownloadCsv}
            className="h-8 px-3 rounded border border-emerald-700/70 bg-emerald-950/40 hover:bg-emerald-950/70 text-xs font-medium text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Day CSV</span>
          </button>
        </div>
      </div>

      {/* Executive Daily KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 font-mono-num">
        <div className="bg-[#0F172A] border border-slate-800 rounded p-3">
          <div className="text-[11px] text-slate-400 font-sans">Win Rate</div>
          <div className="text-lg font-bold text-slate-100 mt-1">
            {summary.winRatePct.toFixed(1)}%
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5">
            <span className="text-emerald-400">{summary.winners}W</span> ·{' '}
            <span className="text-rose-400">{summary.losers}L</span> · {summary.flat}F
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800 rounded p-3">
          <div className="text-[11px] text-slate-400 font-sans">Net 1-Lot Opt P&amp;L</div>
          <div
            className={`text-lg font-bold mt-1 ${
              summary.netPnlRs >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {fmtRs(summary.netPnlRs)}
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5">
            Avg {fmtRs(summary.avgPnlRs)} / trade
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800 rounded p-3">
          <div className="text-[11px] text-slate-400 font-sans">Peak Potential P&amp;L</div>
          <div className="text-lg font-bold text-emerald-300 mt-1">
            +₹{Math.max(0, Math.round(summary.peakTotalRs)).toLocaleString('en-IN')}
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5">
            Captured {summary.capturePct.toFixed(0)}% · Avg +₹
            {Math.max(0, summary.avgPeakRs).toLocaleString('en-IN')}
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800 rounded p-3">
          <div className="text-[11px] text-slate-400 font-sans">Profit Factor</div>
          <div
            className={`text-lg font-bold mt-1 ${
              (summary.profitFactor ?? 0) >= 1.5
                ? 'text-emerald-400'
                : (summary.profitFactor ?? 0) >= 1
                ? 'text-sky-300'
                : 'text-rose-400'
            }`}
          >
            {summary.profitFactor === null
              ? '—'
              : summary.profitFactor >= 99
              ? '∞'
              : `${summary.profitFactor.toFixed(2)}x`}
          </div>
          <div className="text-[10.5px] text-slate-400 mt-0.5">
            Avg hold {summary.avgHoldMin.toFixed(1)}m
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800 rounded p-3">
          <div className="text-[11px] text-slate-400 font-sans">Avg Winner / Loser</div>
          <div className="text-sm font-bold text-emerald-400 mt-1.5">
            {fmtRs(summary.avgWinnerRs)}
          </div>
          <div className="text-xs font-semibold text-rose-400 mt-0.5">
            {fmtRs(summary.avgLoserRs)}
          </div>
        </div>

        <div className="bg-[#0F172A] border border-slate-800 rounded p-3">
          <div className="text-[11px] text-slate-400 font-sans">Best Trade Today</div>
          {summary.bestTrade ? (
            <button
              type="button"
              onClick={() => onSelectStock(summary.bestTrade!.symbol)}
              className="text-left mt-1 cursor-pointer group"
            >
              <div className="text-sm font-bold text-sky-300 group-hover:underline">
                {summary.bestTrade.symbol} {summary.bestTrade.side}
              </div>
              <div className="text-[10.5px] text-emerald-400">
                {fmtRs(summary.bestTrade.estLotPnlRs ?? 0)} · @ {summary.bestTrade.entryTimeIst}
              </div>
            </button>
          ) : (
            <div className="text-sm text-slate-500 mt-1">—</div>
          )}
        </div>
      </div>

      {/* 2-Column Breakdown: Window Performance + Entry Time Slot Performance */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Window Performance Matrix */}
        <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
          <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex items-center justify-between gap-2">
            <h4 className="font-display font-semibold text-xs text-slate-100">
              Performance by Window (W1–W4)
            </h4>
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[10.5px] font-mono-num">
              <button
                type="button"
                onClick={() => setWindowBasis('PRIMARY')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  windowBasis === 'PRIMARY'
                    ? 'bg-sky-700 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Active / Primary
              </button>
              <button
                type="button"
                onClick={() => setWindowBasis('FIRST')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  windowBasis === 'FIRST'
                    ? 'bg-sky-700 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                First Entered
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[10.5px] font-semibold text-slate-400 bg-[#0B1120]">
                  <th className="py-2 px-3">Window</th>
                  <th className="py-2 px-2.5 text-right">Trades</th>
                  <th className="py-2 px-2.5 text-right">Win %</th>
                  <th className="py-2 px-2.5 text-right">Net 1-Lot P&amp;L</th>
                  <th className="py-2 px-2.5 text-right">Peak P&amp;L</th>
                  <th className="py-2 px-3 text-right">Avg Hold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono-num">
                {windowStats.map((w) => (
                  <tr key={w.key} className="hover:bg-slate-800/35">
                    <td className="py-2 px-3 font-sans font-semibold text-slate-100">
                      {w.label}
                      {w.bestSymbol && (
                        <span className="ml-2 text-[10px] font-mono-num font-normal text-slate-400">
                          Top: {w.bestSymbol}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-300">{w.count}</td>
                    <td className="py-2 px-2.5 text-right">
                      <span
                        className={
                          w.winRatePct >= 55
                            ? 'text-emerald-400 font-semibold'
                            : w.winRatePct >= 40
                            ? 'text-slate-200'
                            : 'text-rose-400'
                        }
                      >
                        {w.winRatePct.toFixed(0)}%
                      </span>
                    </td>
                    <td
                      className={`py-2 px-2.5 text-right font-semibold ${
                        w.netPnlRs >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {fmtRs(w.netPnlRs)}
                    </td>
                    <td className="py-2 px-2.5 text-right text-emerald-300/90">
                      +₹{Math.max(0, Math.round(w.peakTotalRs)).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-400">
                      {w.avgHoldMin.toFixed(1)}m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Entry Time-Slot Profit Table */}
        <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
          <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-sky-400" />
              <h4 className="font-display font-semibold text-xs text-slate-100">
                Profit by Entry Time Slot (IST)
              </h4>
            </div>
            <span className="text-[10.5px] font-mono-num text-slate-400">
              When did entries actually pay?
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[10.5px] font-semibold text-slate-400 bg-[#0B1120]">
                  <th className="py-2 px-3">Time Window (IST)</th>
                  <th className="py-2 px-2 text-right">Trades</th>
                  <th className="py-2 px-2 text-right">Win %</th>
                  <th className="py-2 px-2.5 text-right">Net 1-Lot P&amp;L</th>
                  <th className="py-2 px-3 text-right">Avg / Trade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono-num">
                {timeSlotStats.map((s) => {
                  const barPct = Math.min(100, (Math.abs(s.netPnlRs) / maxSlotAbsPnl) * 100);
                  return (
                    <tr key={s.key} className="hover:bg-slate-800/35">
                      <td className="py-2 px-3">
                        <div className="text-slate-100 font-semibold">{s.label}</div>
                        <div className="text-[10px] font-sans text-slate-400">{s.sublabel}</div>
                      </td>
                      <td className="py-2 px-2 text-right text-slate-300">{s.count}</td>
                      <td className="py-2 px-2 text-right">
                        <span
                          className={
                            s.winRatePct >= 55
                              ? 'text-emerald-400 font-semibold'
                              : s.winRatePct >= 40
                              ? 'text-slate-200'
                              : 'text-rose-400'
                          }
                        >
                          {s.winRatePct.toFixed(0)}%
                        </span>
                      </td>
                      <td className="py-2 px-2.5 text-right">
                        <div
                          className={`font-semibold ${
                            s.netPnlRs >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {fmtRs(s.netPnlRs)}
                        </div>
                        <div className="w-24 ml-auto h-1 bg-slate-800 rounded overflow-hidden mt-1">
                          <div
                            className={s.netPnlRs >= 0 ? 'h-full bg-emerald-500' : 'h-full bg-rose-500'}
                            style={{ width: `${Math.max(4, barPct)}%` }}
                          />
                        </div>
                      </td>
                      <td
                        className={`py-2 px-3 text-right ${
                          s.avgPnlRs >= 0 ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {fmtRs(s.avgPnlRs)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Top Winners & Top Losers */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
          <div className="px-3.5 py-2 bg-[#131C2E] border-b border-slate-800 flex items-center justify-between">
            <h4 className="font-display font-semibold text-xs text-emerald-300">
              Top Winners of the Day
            </h4>
            <span className="text-[10.5px] font-mono-num text-slate-400">
              Click any stock for ATM Option Chart
            </span>
          </div>
          <div className="divide-y divide-slate-800/70">
            {topWinners.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">No positive trades recorded yet.</div>
            ) : (
              topWinners.map((r) => (
                <div
                  key={`${r.symbol}-${r.side}`}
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
                  className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-slate-800/40 cursor-pointer text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-100">{r.symbol}</span>
                      <span
                        className={`font-mono-num text-[10.5px] font-semibold ${
                          r.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {r.side}
                      </span>
                      <span className="text-[10.5px] text-slate-400 truncate">
                        {r.sector} · {r.firstWindow} @ {r.entryTimeIst} IST
                      </span>
                    </div>
                    <div className="text-[10.5px] font-mono-num text-slate-400">
                      ₹{r.atmStrike} {r.side}: ₹{r.atmOptionEntryEst.toFixed(1)} → ₹
                      {r.atmOptionCurrentEst.toFixed(1)} · Hold {r.totalMinutes.toFixed(1)}m · RVOL{' '}
                      {r.entryRvol !== null ? `${r.entryRvol.toFixed(1)}x` : 'N/A'}
                    </div>
                  </div>
                  <div className="text-right font-mono-num shrink-0">
                    <div className="text-emerald-400 font-semibold">
                      {fmtRs(r.estLotPnlRs ?? 0)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Peak +₹{Math.max(0, r.bestEstLotPnlRs ?? 0).toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
          <div className="px-3.5 py-2 bg-[#131C2E] border-b border-slate-800 flex items-center justify-between">
            <h4 className="font-display font-semibold text-xs text-rose-300">
              Top Drawdowns / Losers of the Day
            </h4>
            <span className="text-[10.5px] font-mono-num text-slate-400">
              Review entry time &amp; room
            </span>
          </div>
          <div className="divide-y divide-slate-800/70">
            {topLosers.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">No losing trades recorded today.</div>
            ) : (
              topLosers.map((r) => (
                <div
                  key={`${r.symbol}-${r.side}`}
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
                  className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-slate-800/40 cursor-pointer text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-100">{r.symbol}</span>
                      <span
                        className={`font-mono-num text-[10.5px] font-semibold ${
                          r.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {r.side}
                      </span>
                      <span className="text-[10.5px] text-slate-400 truncate">
                        {r.sector} · {r.firstWindow} @ {r.entryTimeIst} IST
                      </span>
                    </div>
                    <div className="text-[10.5px] font-mono-num text-slate-400">
                      ₹{r.atmStrike} {r.side}: ₹{r.atmOptionEntryEst.toFixed(1)} → ₹
                      {r.atmOptionCurrentEst.toFixed(1)} · Hold {r.totalMinutes.toFixed(1)}m ·{' '}
                      {r.levelGuyValid ? 'Valid Room' : 'Thin/No Room'}
                    </div>
                  </div>
                  <div className="text-right font-mono-num shrink-0">
                    <div className="text-rose-400 font-semibold">{fmtRs(r.estLotPnlRs ?? 0)}</div>
                    <div className="text-[10px] text-slate-400">
                      Peak +₹{Math.max(0, r.bestEstLotPnlRs ?? 0).toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Chronological Window Arrival Tape */}
      <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-display font-semibold text-xs text-slate-100">
              Chronological Window Arrival Log ({timelineRows.length} entries)
            </h4>
            <div className="text-[10.5px] text-slate-400">
              Exact clock time every stock entered W1–W4 so you can inspect morning vs afternoon arrivals
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={timelineSearch}
                onChange={(e) => setTimelineSearch(e.target.value)}
                placeholder="Find LODHA, PRESTIGE, REALTY..."
                className="h-7 pl-7 pr-2.5 rounded border border-slate-800 bg-[#0B1120] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-600 w-52"
              />
            </label>
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[10.5px] font-mono-num">
              <button
                type="button"
                onClick={() => setTimelineOrder('LATEST')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  timelineOrder === 'LATEST'
                    ? 'bg-sky-700 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Newest First
              </button>
              <button
                type="button"
                onClick={() => setTimelineOrder('CHRONO')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  timelineOrder === 'CHRONO'
                    ? 'bg-sky-700 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                09:15 → Close
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-slate-800 text-[10.5px] font-semibold text-slate-400 bg-[#0B1120]">
                <th className="py-2 px-3">Arrived (IST)</th>
                <th className="py-2 px-2.5">Stock · Sector</th>
                <th className="py-2 px-2.5">Window Path &amp; Clock</th>
                <th className="py-2 px-2.5">Timing Phase</th>
                <th className="py-2 px-2.5 text-right">Hold</th>
                <th className="py-2 px-2.5 text-right">Entry RVOL</th>
                <th className="py-2 px-2.5 text-right">ATM Option</th>
                <th className="py-2 px-3 text-right">1-Lot P&amp;L · Peak</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono-num">
              {timelineRows.map((r) => {
                const cue = getEntryTimingCue(r.entryMinutesOfDay, r.totalMinutes, r.active);
                const pnl = r.estLotPnlRs ?? 0;
                const peak = Math.max(0, r.bestEstLotPnlRs ?? 0);
                const cueColor =
                  cue.tone === 'emerald'
                    ? 'text-emerald-400'
                    : cue.tone === 'sky'
                    ? 'text-sky-300'
                    : cue.tone === 'amber'
                    ? 'text-amber-300'
                    : 'text-rose-300';
                return (
                  <tr
                    key={`${r.date}-${r.symbol}-${r.side}`}
                    {...getHoverProps(r.symbol)}
                    onClick={() => {
                      dismissHover();
                      onSelectStock(r.symbol);
                    }}
                    className="hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="py-2 px-3">
                      <div className="text-slate-100 font-semibold">{r.entryTimeIst}</div>
                      <div className="text-[10px] text-slate-400">
                        {getTimeSlot(r.entryMinutesOfDay)}
                      </div>
                    </td>
                    <td className="py-2 px-2.5">
                      <div className="font-sans font-semibold text-slate-100">
                        {r.symbol}{' '}
                        <span
                          className={`font-mono-num text-[10.5px] ${
                            r.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {r.side}
                        </span>
                      </div>
                      <div className="font-sans text-[10px] text-slate-400">
                        {r.tier} · {r.sector}
                      </div>
                    </td>
                    <td className="py-2 px-2.5">
                      <div className="text-slate-200">
                        {r.windowsVisited.join(' → ')}
                        {r.active && r.currentWindow ? (
                          <span className="text-emerald-400 ml-1.5 font-semibold">
                            (NOW {r.currentWindow})
                          </span>
                        ) : (
                          <span className="text-slate-500 ml-1.5">
                            (Exit {r.exitTimeIst ?? '—'})
                          </span>
                        )}
                      </div>
                      {r.currentWindowSinceIst &&
                        r.currentWindowSinceIst !== r.entryTimeIst &&
                        r.currentWindow && (
                          <div className="text-[10px] text-sky-300">
                            In {r.currentWindow} since {r.currentWindowSinceIst}
                          </div>
                        )}
                    </td>
                    <td className={`py-2 px-2.5 text-[10.5px] font-semibold ${cueColor}`}>
                      {cue.label}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-200">
                      {r.totalMinutes.toFixed(1)}m
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-300">
                      {r.entryRvol !== null ? `${r.entryRvol.toFixed(1)}x` : 'N/A'}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-300">
                      ₹{r.atmOptionEntryEst.toFixed(1)} → ₹{r.atmOptionCurrentEst.toFixed(1)}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <div
                        className={
                          pnl >= 0
                            ? 'text-emerald-400 font-semibold'
                            : 'text-rose-400 font-semibold'
                        }
                      >
                        {fmtRs(pnl)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Peak +₹{peak.toLocaleString('en-IN')}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
