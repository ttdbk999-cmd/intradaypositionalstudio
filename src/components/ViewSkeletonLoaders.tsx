import React from 'react';
import type { Side } from '../types/market.js';

interface SkeletonBarProps {
  className?: string;
}

/**
 * Subtle institutional dark-slate pulse block matching the terminal surface hierarchy.
 */
export const SkeletonBar: React.FC<SkeletonBarProps> = ({ className = 'h-3 w-16' }) => (
  <span
    aria-hidden="true"
    className={`inline-block rounded bg-slate-800/80 animate-pulse motion-reduce:animate-none align-middle ${className}`}
  />
);

/**
 * Reserves exact vertical height of SectorHeatmapBar + BG Holding Alert Strip
 * during initial snapshot load so neither Gap Board nor Volatility shifts downward.
 */
export const TopChromeSkeleton: React.FC = () => (
  <div role="status" aria-busy="true" aria-label="Loading market sector and alert bars" className="shrink-0">
    {/* Mirrors SectorHeatmapBar: border-b border-slate-800 bg-[#0F172A]/70, px-4 py-2 */}
    <div className="border-b border-slate-800 bg-[#0F172A]/70 shrink-0">
      <div className="px-4 py-2 flex items-center gap-2 overflow-hidden">
        <div className="h-[26px] w-[78px] rounded border border-slate-800 bg-[#0B1120] px-2.5 py-1 flex items-center shrink-0">
          <SkeletonBar className="h-3 w-full" />
        </div>
        <div className="h-[26px] w-[134px] rounded border border-slate-800 bg-[#0B1120] px-2.5 py-1 flex items-center shrink-0">
          <SkeletonBar className="h-3 w-full" />
        </div>
        {Array.from({ length: 9 }).map((_, idx) => (
          <div
            key={idx}
            className="h-[26px] w-[124px] rounded border border-slate-800/90 bg-[#0B1120] px-2.5 py-1 flex items-center justify-between gap-2 shrink-0"
          >
            <SkeletonBar className="h-3 w-14" />
            <SkeletonBar className="h-3 w-10 bg-slate-800/60" />
          </div>
        ))}
      </div>
    </div>

    {/* Mirrors BG Holding Alert Strip: px-3.5 py-1.5 border-b border-slate-800 bg-[#0D1326] */}
    <div className="px-3.5 py-1.5 border-b border-slate-800 bg-[#0D1326] flex items-center gap-2.5 overflow-hidden text-[11px]">
      <div className="h-[20px] flex items-center gap-1.5 shrink-0">
        <SkeletonBar className="h-3.5 w-3.5 rounded-sm" />
        <SkeletonBar className="h-3 w-48" />
      </div>
      <span className="text-slate-700 shrink-0">|</span>
      <div className="flex items-center gap-2 flex-1 overflow-hidden">
        <SkeletonBar className="h-3 w-72 bg-slate-800/60" />
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <SkeletonBar className="h-[20px] w-10 rounded border border-slate-800 bg-[#0B1120]" />
        <SkeletonBar className="h-[20px] w-[68px] rounded border border-slate-800 bg-[#0B1120]" />
      </div>
    </div>
  </div>
);

interface GapBoardWallCardsSkeletonProps {
  isW4?: boolean;
  count?: number;
}

/**
 * Exact-height W1–W4 window allocation card skeletons for both initial load
 * and in-place refresh inside GapBoardView.
 */
export const GapBoardWallCardsSkeleton: React.FC<GapBoardWallCardsSkeletonProps> = ({
  isW4 = false,
  count,
}) => {
  const cardCount = count ?? (isW4 ? 8 : 4);
  return (
    <>
      {Array.from({ length: cardCount }).map((_, idx) => (
        <div
          key={idx}
          aria-hidden="true"
          className="text-left p-2 rounded border bg-[#0F172A] border-slate-800"
        >
          {/* Line 1: Pin + Symbol + Side + % Move */}
          <div className="flex items-center justify-between gap-1 text-xs h-[18px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <SkeletonBar className="h-3 w-3 rounded-sm shrink-0" />
              <SkeletonBar className={isW4 ? 'h-3 w-16' : 'h-3 w-24'} />
            </div>
            <SkeletonBar className="h-3 w-10 shrink-0" />
          </div>
          {/* Line 2: ATM Strike @ Price + 1L Value */}
          <div className="mt-1 flex items-center justify-between text-[10px] h-[15px]">
            <SkeletonBar className={isW4 ? 'h-2.5 w-20 bg-slate-800/60' : 'h-2.5 w-28 bg-slate-800/60'} />
            <SkeletonBar className="h-2.5 w-12 bg-slate-800/60" />
          </div>
          {/* Line 3: Room + LG? */}
          <div className="mt-0.5 flex items-center justify-between text-[10px] h-[15px]">
            <SkeletonBar className="h-2.5 w-20 bg-slate-800/50" />
            <SkeletonBar className="h-2.5 w-8 bg-slate-800/50" />
          </div>
          {/* Line 4: Timing footer */}
          <div className="mt-1 pt-1 border-t border-slate-800/80 flex items-center justify-between gap-1 h-[19px]">
            <SkeletonBar className="h-2.5 w-20 bg-slate-800/50" />
            <SkeletonBar className="h-2.5 w-12 bg-slate-800/60" />
          </div>
        </div>
      ))}
    </>
  );
};

interface GapBoardTableRowsSkeletonProps {
  rowCount?: number;
  side?: Side;
}

/**
 * Exact 8-column table row skeletons matching GapBoardView's renderSideTable rows
 * so column widths and vertical row heights stay locked during NSE refreshes.
 */
export const GapBoardTableRowsSkeleton: React.FC<GapBoardTableRowsSkeletonProps> = ({
  rowCount = 10,
  side = 'CE',
}) => {
  const accentBorder =
    side === 'CE' ? 'border-[#26a69a]/25 bg-[#26a69a]/5' : 'border-[#ef5350]/25 bg-[#ef5350]/5';

  return (
    <>
      {Array.from({ length: rowCount }).map((_, idx) => (
        <tr key={idx} aria-hidden="true" className="border-b border-slate-800/70">
          {/* Col 1: # + Tier */}
          <td className="py-2 px-2.5 w-10">
            <div className="h-4 flex items-center">
              <SkeletonBar className="h-3 w-4" />
            </div>
            <div className="h-[15px] flex items-center mt-0.5">
              <SkeletonBar className="h-2.5 w-7 bg-slate-800/50" />
            </div>
          </td>

          {/* Col 2: Stock · Tier */}
          <td className="py-2 px-2.5">
            <div className="flex items-center gap-1.5 h-4">
              <SkeletonBar className="h-3 w-3 rounded-sm" />
              <SkeletonBar className={idx % 2 === 0 ? 'h-3.5 w-20' : 'h-3.5 w-24'} />
              <SkeletonBar className="h-3 w-8 bg-slate-800/50" />
            </div>
            <div className="flex items-center gap-1.5 h-[15px] mt-1">
              <SkeletonBar className="h-2.5 w-28 bg-slate-800/50" />
            </div>
            <div className="flex items-center gap-1.5 h-[14px] mt-0.5">
              <SkeletonBar className="h-2 w-24 bg-slate-800/40" />
            </div>
          </td>

          {/* Col 3: Cash / Move */}
          <td className="py-2 px-2.5 text-right">
            <div className="h-4 flex items-center justify-end">
              <SkeletonBar className="h-3.5 w-16" />
            </div>
            <div className="h-[15px] flex items-center justify-end mt-1">
              <SkeletonBar className="h-3 w-12 bg-slate-800/60" />
            </div>
            <div className="h-[14px] flex items-center justify-end mt-0.5">
              <SkeletonBar className="h-2 w-14 bg-slate-800/40" />
            </div>
          </td>

          {/* Col 4: Shares · RVOL */}
          <td className="py-2 px-2.5 text-right">
            <div className="h-4 flex items-center justify-end">
              <SkeletonBar className="h-3.5 w-14" />
            </div>
            <div className="h-[15px] flex items-center justify-end mt-1">
              <SkeletonBar className="h-2.5 w-16 bg-slate-800/60" />
            </div>
            <div className="h-[14px] flex items-center justify-end mt-0.5">
              <SkeletonBar className="h-2 w-12 bg-slate-800/40" />
            </div>
          </td>

          {/* Col 5: OI Δ% · Deliv% */}
          <td className="py-2 px-2.5 text-right">
            <div className="h-4 flex items-center justify-end">
              <SkeletonBar className="h-3 w-12" />
            </div>
            <div className="h-[15px] flex items-center justify-end mt-1">
              <SkeletonBar className="h-2.5 w-14 bg-slate-800/50" />
            </div>
          </td>

          {/* Col 6: Level Guy Room (min-w-[185px]) */}
          <td className="py-2 px-2.5">
            <div className="min-w-[185px]">
              <div className="flex items-center justify-between gap-2 h-[15px]">
                <SkeletonBar className="h-2.5 w-24" />
                <SkeletonBar className="h-2.5 w-16 bg-slate-800/60" />
              </div>
              <div className="mt-1 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-slate-700/80 animate-pulse motion-reduce:animate-none"
                  style={{ width: `${38 + ((idx * 17) % 45)}%` }}
                />
              </div>
              <div className="mt-0.5 flex items-center justify-between h-[14px]">
                <SkeletonBar className="h-2 w-20 bg-slate-800/50" />
                <SkeletonBar className="h-2 w-16 bg-slate-800/40" />
              </div>
            </div>
          </td>

          {/* Col 7: ATM Strike · Opt Price & Val + 1-Click BUY button */}
          <td className="py-2 px-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 h-4">
                  <SkeletonBar className="h-3.5 w-16" />
                  <SkeletonBar className="h-3.5 w-12 bg-slate-800/60" />
                </div>
                <div className="h-[16px] flex items-center mt-0.5">
                  <SkeletonBar className="h-2.5 w-28 bg-slate-800/50" />
                </div>
              </div>
              <div
                className={`h-7 w-[68px] rounded border ${accentBorder} shrink-0 animate-pulse motion-reduce:animate-none`}
              />
            </div>
          </td>

          {/* Col 8: 1-Lot Hyp. P&L */}
          <td className="py-2 px-2.5 text-right">
            <div className="h-4 flex items-center justify-end">
              <SkeletonBar className="h-3.5 w-14" />
            </div>
            <div className="h-[15px] flex items-center justify-end mt-1">
              <SkeletonBar className="h-2.5 w-16 bg-slate-800/50" />
            </div>
          </td>
        </tr>
      ))}
    </>
  );
};

interface GapBoardSkeletonProps {
  sideView?: 'SPLIT' | Side;
  showWallWindows?: boolean;
  rowsPerSide?: number;
}

/**
 * Full-page zero-CLS skeleton mirroring GapBoardView 1:1:
 *  1) Top KPI & Control Strip
 *  2) Collapsible Filter Bar
 *  3) W1–W4 Separate Window Allocation (4-col grid on lg)
 *  4) Split CE & PE Gapboard 8-column tables
 */
export const GapBoardSkeleton: React.FC<GapBoardSkeletonProps> = ({
  sideView = 'SPLIT',
  showWallWindows = true,
  rowsPerSide = 10,
}) => {
  const wallCols = [
    { id: 'W1', label: 'Window 1 (W1) · Seats 1–4', accent: 'border-t-sky-500/60', isW4: false },
    { id: 'W2', label: 'Window 2 (W2) · Seats 5–8', accent: 'border-t-emerald-500/60', isW4: false },
    { id: 'W3', label: 'Window 3 (W3) · Seats 9–12', accent: 'border-t-amber-500/60', isW4: false },
    { id: 'W4', label: 'Window 4 (W4) · Room Study (8)', accent: 'border-t-violet-500/60', isW4: true },
  ];

  const renderSkeletonTable = (title: string, side: Side) => (
    <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SkeletonBar
            className={`h-4 w-4 rounded-sm ${
              side === 'CE' ? 'bg-emerald-500/30' : 'bg-rose-500/30'
            }`}
          />
          <span className="font-display font-semibold text-sm text-slate-300/80">{title}</span>
          <SkeletonBar className="h-3.5 w-16 bg-slate-800/70" />
        </div>
        <div className="flex items-center gap-3">
          <SkeletonBar className="h-3 w-28 bg-slate-800/50" />
          <SkeletonBar className="h-3 w-24 bg-slate-800/50" />
          <SkeletonBar className="h-3 w-20 bg-slate-800/50" />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 bg-[#0B1120]/60">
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
            <GapBoardTableRowsSkeleton rowCount={rowsPerSide} side={side} />
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading Gap Board view"
      className="p-4 space-y-4"
    >
      {/* 1) Top KPI & Control Strip */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          {[
            { label: 'CORE Shortlist', valW: 'w-20' },
            { label: 'Valid Cash Room', valW: 'w-10' },
            { label: 'Early / Rolled Room', valW: 'w-24' },
            { label: 'Hyp. +₹2k/Lot Hit', valW: 'w-10' },
            { label: 'Rising RVOL / Late Surges', valW: 'w-20' },
          ].map((kpi, idx) => (
            <div key={kpi.label} className={idx > 0 ? 'border-l border-slate-800 pl-5' : ''}>
              <div className="text-[11px] text-slate-400">{kpi.label}</div>
              <div className="h-6 flex items-center">
                <SkeletonBar className={`h-4 ${kpi.valW}`} />
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="h-[30px] w-[264px] rounded border border-slate-800 bg-[#0B1120] p-1 flex items-center gap-1">
            <SkeletonBar className="h-4 w-full bg-slate-800/60" />
          </div>
          <div className="h-[30px] w-[210px] rounded border border-slate-800 bg-[#0B1120] p-1 flex items-center gap-1">
            <SkeletonBar className="h-4 w-full bg-slate-800/60" />
          </div>
          <div className="h-[30px] w-[148px] rounded border border-slate-800 bg-[#0B1120] p-1 flex items-center gap-1">
            <SkeletonBar className="h-4 w-full bg-slate-800/60" />
          </div>
          <div className="h-[30px] w-[112px] rounded border border-slate-800 bg-[#0B1120] p-1 flex items-center gap-1">
            <SkeletonBar className="h-4 w-full bg-slate-800/60" />
          </div>
          <div className="h-[30px] w-[98px] rounded border border-slate-800 bg-[#0B1120] p-1 flex items-center">
            <SkeletonBar className="h-4 w-full bg-slate-800/60" />
          </div>
        </div>
      </div>

      {/* 2) Collapsed Filter Bar */}
      <div className="bg-[#0F172A] border border-slate-800 rounded px-3 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SkeletonBar className="h-3.5 w-3.5 rounded-sm" />
          <SkeletonBar className="h-3.5 w-64" />
        </div>
        <SkeletonBar className="h-3.5 w-24 bg-slate-800/60" />
      </div>

      {/* 3) W1–W4 Separate Window Allocation */}
      {showWallWindows && (
        <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SkeletonBar className="h-4 w-4 rounded-sm" />
              <span className="font-display font-semibold text-sm text-slate-300/80">
                W1 · W2 · W3 · W4 Separate Window Allocation
              </span>
              <SkeletonBar className="h-3 w-56 bg-slate-800/50 hidden sm:inline-block" />
            </div>
            <div className="h-[26px] w-[212px] rounded border border-slate-800 bg-[#0B1120] p-1 flex items-center">
              <SkeletonBar className="h-3.5 w-full bg-slate-800/60" />
            </div>
          </div>

          <div className="grid gap-3 grid-cols-1 lg:grid-cols-4">
            {wallCols.map((win) => (
              <div
                key={win.id}
                className={`bg-[#0B1120] border border-slate-800 border-t-2 ${win.accent} rounded p-2.5 space-y-2`}
              >
                <div className="flex items-center justify-between gap-2 h-4">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {win.label}
                  </span>
                  <SkeletonBar className="h-2.5 w-12 bg-slate-800/50" />
                </div>
                <div className={`grid gap-1.5 ${win.isW4 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <GapBoardWallCardsSkeleton isW4={win.isW4} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4) Split CE & PE Gap Boards */}
      <div
        className={`grid gap-4 ${
          sideView === 'SPLIT' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {(sideView === 'SPLIT' || sideView === 'CE') &&
          renderSkeletonTable('Top CE Gapboard (Bullish Leaders)', 'CE')}
        {(sideView === 'SPLIT' || sideView === 'PE') &&
          renderSkeletonTable('Top PE Gapboard (Bearish Leaders)', 'PE')}
      </div>
    </div>
  );
};

interface VolatilityTableRowsSkeletonProps {
  rowCount?: number;
}

/**
 * Exact 14-column table row skeletons matching VolatilityWorkbenchView's results table
 * so column widths and vertical table height never collapse during refreshes.
 */
export const VolatilityTableRowsSkeleton: React.FC<VolatilityTableRowsSkeletonProps> = ({
  rowCount = 12,
}) => (
  <>
    {Array.from({ length: rowCount }).map((_, idx) => (
      <tr key={idx} aria-hidden="true" className="border-b border-slate-800/70">
        {/* 1: Stock · Sector */}
        <td className="py-2 px-3">
          <div className="h-4 flex items-center">
            <SkeletonBar className={idx % 2 === 0 ? 'h-3.5 w-20' : 'h-3.5 w-24'} />
          </div>
          <div className="h-[16px] flex items-center mt-0.5">
            <SkeletonBar className="h-2.5 w-28 bg-slate-800/50" />
          </div>
        </td>

        {/* 2: Side · Flow */}
        <td className="py-2 px-3">
          <div className="h-4 flex items-center gap-1.5">
            <SkeletonBar className="h-3 w-6" />
            <SkeletonBar className="h-3 w-14 bg-slate-800/60" />
          </div>
        </td>

        {/* 3: Move % */}
        <td className="py-2 px-3 text-right">
          <SkeletonBar className="h-3.5 w-12" />
        </td>

        {/* 4: ATM Strike · Opt Price */}
        <td className="py-2 px-3 text-right">
          <div className="h-4 flex items-center justify-end gap-1.5">
            <SkeletonBar className="h-3.5 w-16" />
            <SkeletonBar className="h-3.5 w-12 bg-slate-800/60" />
          </div>
          <div className="h-[15px] flex items-center justify-end mt-0.5">
            <SkeletonBar className="h-2.5 w-20 bg-slate-800/50" />
          </div>
        </td>

        {/* 5: Cash Shares */}
        <td className="py-2 px-3 text-right">
          <SkeletonBar className="h-3.5 w-16" />
        </td>

        {/* 6: RVOL · W-RV · 5m */}
        <td className="py-2 px-3 text-right">
          <div className="h-4 flex items-center justify-end gap-1">
            <SkeletonBar className="h-3.5 w-10" />
            <SkeletonBar className="h-3 w-10 bg-slate-800/60" />
          </div>
          <div className="h-[15px] flex items-center justify-end mt-0.5">
            <SkeletonBar className="h-2.5 w-16 bg-slate-800/50" />
          </div>
        </td>

        {/* 7: RSI (1D/4h/1h/15m/5m/1m · 1M) */}
        <td className="py-2 px-2 text-center">
          <div className="h-[15px] flex items-center justify-center">
            <SkeletonBar className="h-2.5 w-28" />
          </div>
          <div className="h-[14px] flex items-center justify-center mt-0.5">
            <SkeletonBar className="h-2.5 w-16 bg-slate-800/50" />
          </div>
        </td>

        {/* 8: OI Δ% (1D/5D) */}
        <td className="py-2 px-3 text-right">
          <div className="h-4 flex items-center justify-end">
            <SkeletonBar className="h-3 w-11" />
          </div>
          <div className="h-[15px] flex items-center justify-end mt-0.5">
            <SkeletonBar className="h-2.5 w-12 bg-slate-800/50" />
          </div>
        </td>

        {/* 9: Deliv % */}
        <td className="py-2 px-3 text-right">
          <SkeletonBar className="h-3.5 w-10" />
        </td>

        {/* 10: ATR % */}
        <td className="py-2 px-3 text-right">
          <SkeletonBar className="h-3.5 w-10 bg-slate-800/70" />
        </td>

        {/* 11: Opt IV % */}
        <td className="py-2 px-3 text-right">
          <SkeletonBar className="h-3.5 w-10 bg-slate-800/70" />
        </td>

        {/* 12: Spr bps */}
        <td className="py-2 px-3 text-right">
          <SkeletonBar className="h-3.5 w-8 bg-slate-800/70" />
        </td>

        {/* 13: Room */}
        <td className="py-2 px-3 text-right">
          <SkeletonBar className="h-3.5 w-20 bg-slate-800/70" />
        </td>

        {/* 14: Score */}
        <td className="py-2 px-3 text-right">
          <SkeletonBar className="h-3.5 w-8" />
        </td>
      </tr>
    ))}
  </>
);

interface VolatilitySkeletonProps {
  rowCount?: number;
}

/**
 * Full-page zero-CLS skeleton mirroring VolatilityWorkbenchView 1:1:
 *  1) 5-column Signal Funnel Strip
 *  2) 4-column Refinement Parameters Workbench + MTF RSI + Monthly RSI + Action Bar
 *  3) 14-column Refined Volatility Candidates Table
 */
export const VolatilitySkeleton: React.FC<VolatilitySkeletonProps> = ({ rowCount = 12 }) => {
  const funnelSteps = [
    { label: 'F&O Universe', pct: 100 },
    { label: 'Gap Watch (>=0.5%)', pct: 68 },
    { label: 'Volatility Passed', pct: 46 },
    { label: 'Valid DARK/LIGHT Room', pct: 32 },
    { label: 'High-Prob Breakouts', pct: 18 },
  ];

  const filterCardTitles = [
    'Gap Band & Side',
    'Liquidity, Cash Shares & RVOL',
    'Volatility & Option Cost',
    'Cap Tier, OI & Level Room',
  ];

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading Volatility Workbench view"
      className="p-4 space-y-4"
    >
      {/* 1) Signal Funnel Strip */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display font-semibold text-sm text-slate-300/80">
            Intraday Volatility, RVOL, Cash Shares &amp; MTF RSI Funnel
          </h2>
          <SkeletonBar className="h-4 w-24 bg-slate-800/60" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {funnelSteps.map((step) => (
            <div key={step.label} className="bg-[#0B1120] border border-slate-800 rounded p-2.5">
              <div className="text-[11px] text-slate-400">{step.label}</div>
              <div className="h-7 flex items-center mt-0.5">
                <SkeletonBar className="h-5 w-12" />
              </div>
              <div className="mt-1.5 h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-slate-700 animate-pulse motion-reduce:animate-none"
                  style={{ width: `${step.pct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2) Filter Workbench Grid */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-4 space-y-4">
        <div className="flex items-center gap-2 text-sm font-display font-semibold text-slate-300/80">
          <SkeletonBar className="h-4 w-4 rounded-sm" />
          <span>Refinement Parameters</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
          {filterCardTitles.map((title) => (
            <div
              key={title}
              className="space-y-2.5 bg-[#0B1120] border border-slate-800 rounded p-3"
            >
              <div className="font-semibold text-slate-400">{title}</div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <SkeletonBar className="h-3 w-16 bg-slate-800/60" />
                  <SkeletonBar className="h-7 w-full rounded bg-slate-900 border border-slate-800" />
                </div>
                <div className="space-y-1">
                  <SkeletonBar className="h-3 w-16 bg-slate-800/60" />
                  <SkeletonBar className="h-7 w-full rounded bg-slate-900 border border-slate-800" />
                </div>
              </div>
              <div className="space-y-1">
                <SkeletonBar className="h-3 w-24 bg-slate-800/60" />
                <SkeletonBar className="h-7 w-full rounded bg-slate-900 border border-slate-800" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <SkeletonBar className="h-3 w-20 bg-slate-800/60" />
                  <SkeletonBar className="h-7 w-full rounded bg-slate-900 border border-slate-800" />
                </div>
                <div className="space-y-1">
                  <SkeletonBar className="h-3 w-20 bg-slate-800/60" />
                  <SkeletonBar className="h-7 w-full rounded bg-slate-900 border border-slate-800" />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* RsiMultiTfGrid skeleton strip */}
        <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBar className="h-3.5 w-52" />
            <SkeletonBar className="h-5 w-36 bg-slate-800/60" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {['1D', '4h', '1h', '15m', '5m', '1m'].map((tf) => (
              <div key={tf} className="rounded border border-slate-800 bg-[#0F172A] p-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-mono-num text-slate-500">{tf}</span>
                  <SkeletonBar className="h-3 w-10 bg-slate-800/60" />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <SkeletonBar className="h-6 w-full rounded bg-slate-900 border border-slate-800" />
                  <SkeletonBar className="h-6 w-full rounded bg-slate-900 border border-slate-800" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* MonthlyRsiFilterCard skeleton strip */}
        <div className="bg-[#0B1120] border border-slate-800 rounded p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SkeletonBar className="h-4 w-4 rounded-sm" />
            <SkeletonBar className="h-3.5 w-60" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBar className="h-7 w-24 rounded bg-slate-900 border border-slate-800" />
            <SkeletonBar className="h-7 w-28 rounded bg-slate-900 border border-slate-800" />
          </div>
        </div>

        {/* FilterScanActionBar skeleton strip */}
        <div className="border-t border-slate-800/80 pt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SkeletonBar className="h-7 w-32 rounded bg-slate-800/70" />
            <SkeletonBar className="h-3.5 w-40 bg-slate-800/50" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBar className="h-8 w-20 rounded bg-slate-900 border border-slate-800" />
            <SkeletonBar className="h-8 w-36 rounded bg-sky-900/40 border border-sky-800/50" />
          </div>
        </div>
      </div>

      {/* 3) Filtered Volatility Results Table */}
      <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#131C2E] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="font-display font-semibold text-sm text-slate-300/80">
              Refined Volatility Candidates
            </h3>
            <SkeletonBar className="h-3.5 w-10 bg-slate-800/70" />
          </div>
          <span className="text-[11px] text-slate-500">
            Click any row to inspect 1m–1D levels &amp; frozen option milestones
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 bg-[#0B1120]">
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
              <VolatilityTableRowsSkeleton rowCount={rowCount} />
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/**
 * Full-page zero-CLS skeleton mirroring ImpPositionalView 1:1:
 *  1) Header + 5 Priority Tier KPI cards
 *  2) Top 2 High-Priority Positional Option Chart Spotlight cards
 *  3) 4-Window 26-Seat ATM Option Chart Wall (6+6+6+8)
 */
export const ImpPositionalSkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading IMP Positional view"
    className="p-4 space-y-4"
  >
    {/* Header & 5 Tier Cards */}
    <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <SkeletonBar className="h-4 w-72" />
          <SkeletonBar className="h-3 w-96 bg-slate-800/50" />
        </div>
        <div className="flex items-center gap-2">
          <SkeletonBar className="h-7 w-56 rounded bg-slate-900 border border-slate-800" />
          <SkeletonBar className="h-7 w-32 rounded bg-slate-900 border border-slate-800" />
          <SkeletonBar className="h-7 w-24 rounded bg-slate-900 border border-slate-800" />
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div key={idx} className="bg-[#0B1120] border border-slate-800 rounded p-2.5 space-y-2">
            <SkeletonBar className="h-3 w-24" />
            <SkeletonBar className="h-5 w-10" />
          </div>
        ))}
      </div>
    </div>

    {/* Top 2 Spotlight Option Cards */}
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {[0, 1].map((idx) => (
        <div
          key={idx}
          className="rounded border-2 border-amber-500/35 bg-[#0F172A] p-3.5 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1.5">
              <SkeletonBar className="h-5 w-48" />
              <SkeletonBar className="h-3 w-64 bg-slate-800/60" />
            </div>
            <SkeletonBar className="h-7 w-16" />
          </div>
          <div className="h-[152px] rounded bg-[#080D18] border border-slate-800/80 animate-pulse" />
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
            {Array.from({ length: 7 }).map((__, b) => (
              <div key={b} className="h-[46px] rounded bg-[#0B1120] border border-slate-800/80 p-1.5">
                <SkeletonBar className="h-2.5 w-full bg-slate-800/60" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>

    {/* 26-Seat Option Chart Wall Skeleton */}
    <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-3">
      <div className="flex items-center justify-between">
        <SkeletonBar className="h-4 w-72" />
        <SkeletonBar className="h-6 w-52 bg-slate-800/60" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={idx} className="rounded border border-slate-800 bg-[#0B1120] p-2 space-y-1.5">
            <SkeletonBar className="h-3.5 w-full" />
            <div className="h-[96px] rounded bg-[#080D18] animate-pulse" />
            <SkeletonBar className="h-3 w-full bg-slate-800/60" />
          </div>
        ))}
      </div>
    </div>
  </div>
);

