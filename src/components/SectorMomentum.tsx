import React, { useMemo, useState } from 'react';
import type { SectorIndexSummary, SectorVolatilityRegime } from '../types/market.js';

interface SectorMomentumProps {
  sectors: SectorIndexSummary[];
  selectedSector: string;
  onSelectSector: (sector: string) => void;
}

type MomentumFilter = 'ALL' | 'EARLY' | 'EXPANDING';

const REGIME_LABELS: Record<SectorVolatilityRegime, string> = {
  BREAKOUT_EXPANSION: 'Breakout Vol',
  EARLY_EXPANSION: 'Early Move',
  NORMAL: 'Normal',
  COMPRESSED: 'Coiled',
};

export const SectorMomentum: React.FC<SectorMomentumProps> = ({
  sectors,
  selectedSector,
  onSelectSector,
}) => {
  const [filter, setFilter] = useState<MomentumFilter>('ALL');

  const { sortedSectors, maxScalePct, earlyCount, expandingCount } = useMemo(() => {
    const safeSectors = sectors.map((s) => ({
      ...s,
      currentVolatilityPct: s.currentVolatilityPct ?? 0,
      historicalAvgVolatilityPct: s.historicalAvgVolatilityPct ?? 1.5,
      volatilityRatio: s.volatilityRatio ?? 0,
      volatilitySpreadPct: s.volatilitySpreadPct ?? 0,
      expandingStockCount: s.expandingStockCount ?? 0,
      volatilityRegime: s.volatilityRegime ?? 'NORMAL',
    }));

    const earlyCnt = safeSectors.filter(
      (s) => s.volatilityRegime === 'EARLY_EXPANSION' || s.ignitionStage === 'EARLY_IGNITION'
    ).length;
    const expCnt = safeSectors.filter(
      (s) =>
        s.volatilityRegime === 'BREAKOUT_EXPANSION' ||
        s.volatilityRegime === 'EARLY_EXPANSION'
    ).length;

    const maxVal = safeSectors.reduce(
      (mx, s) => Math.max(mx, s.currentVolatilityPct, s.historicalAvgVolatilityPct),
      3.0
    );

    const regimeWeight = (s: SectorIndexSummary): number => {
      if (s.volatilityRegime === 'EARLY_EXPANSION') return 3;
      if (s.volatilityRegime === 'BREAKOUT_EXPANSION') return 2;
      if (s.volatilityRegime === 'NORMAL') return 1;
      return 0;
    };

    const filtered = safeSectors.filter((s) => {
      if (filter === 'EARLY') {
        return s.volatilityRegime === 'EARLY_EXPANSION' || s.ignitionStage === 'EARLY_IGNITION';
      }
      if (filter === 'EXPANDING') {
        return (
          s.volatilityRegime === 'BREAKOUT_EXPANSION' ||
          s.volatilityRegime === 'EARLY_EXPANSION'
        );
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      const rw = regimeWeight(b) - regimeWeight(a);
      if (rw !== 0) return rw;
      return b.volatilityRatio - a.volatilityRatio;
    });

    return {
      sortedSectors: sorted,
      maxScalePct: Math.max(3.2, Number((maxVal * 1.12).toFixed(2))),
      earlyCount: earlyCnt,
      expandingCount: expCnt,
    };
  }, [sectors, filter]);

  return (
    <section
      aria-label="Sector Momentum Volatility Comparison"
      className="border-t border-slate-800/90 bg-[#0B1120]/95 px-4 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 text-xs min-w-0">
          <h2 className="font-semibold text-slate-100 whitespace-nowrap shrink-0">
            Sector Momentum
          </h2>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-400 truncate">
            Session Range vs. 14D Avg Volatility (ATR%)
          </span>
          <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="font-mono-num text-amber-300 whitespace-nowrap shrink-0 hidden sm:inline">
            {earlyCount} Early
          </span>
          <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="font-mono-num text-emerald-300 whitespace-nowrap shrink-0 hidden sm:inline">
            {expandingCount} Expanding
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden md:flex items-center gap-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-2.5 h-1.5 bg-amber-400 rounded-[1px]" />
              Early Move
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-2.5 h-1.5 bg-emerald-400 rounded-[1px]" />
              Current Vol
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block w-[2px] h-3 bg-slate-200" />
              14D Hist Avg
            </span>
          </div>

          <div className="flex items-center gap-0.5 p-0.5 bg-[#0F172A] border border-slate-800 rounded">
            {(
              [
                { id: 'ALL', label: `All (${sectors.length})` },
                { id: 'EARLY', label: `Early (${earlyCount})` },
                { id: 'EXPANDING', label: `Expanding (${expandingCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === tab.id
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {sortedSectors.length === 0 ? (
        <div className="flex items-center justify-between gap-3 py-2 px-3 rounded border border-slate-800/80 bg-[#0F172A]/60 text-xs text-slate-400">
          <span>
            No sectors currently match the selected volatility filter. Early-stage movements appear
            as session range approaches or pierces the 14D average.
          </span>
          <button
            type="button"
            onClick={() => setFilter('ALL')}
            className="px-2.5 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Show All Sectors
          </button>
        </div>
      ) : (
        <div className="flex items-stretch gap-2 overflow-x-auto pb-0.5">
          {sortedSectors.map((sec) => {
            const active = selectedSector === sec.indexName || selectedSector === sec.sector;
            const pos = sec.pctChange >= 0;
            const isEarly = sec.volatilityRegime === 'EARLY_EXPANSION';
            const isBreakout = sec.volatilityRegime === 'BREAKOUT_EXPANSION';
            const isAboveAvg = sec.currentVolatilityPct >= sec.historicalAvgVolatilityPct;

            const currSvgWidth = Math.min(
              100,
              Math.max(2, (sec.currentVolatilityPct / maxScalePct) * 100)
            );
            const avgSvgX = Math.min(
              97,
              Math.max(3, (sec.historicalAvgVolatilityPct / maxScalePct) * 100)
            );

            const barFillHex = isEarly
              ? '#fbbf24'
              : isBreakout
              ? pos
                ? '#34d399'
                : '#fb7185'
              : sec.volatilityRegime === 'COMPRESSED'
              ? '#64748b'
              : '#38bdf8';

            const regimeTextClass = isEarly
              ? 'text-amber-300'
              : isBreakout
              ? pos
                ? 'text-emerald-300'
                : 'text-rose-300'
              : sec.volatilityRegime === 'COMPRESSED'
              ? 'text-slate-500'
              : 'text-slate-400';

            const borderClass = active
              ? 'border-sky-500/80 bg-slate-900/95'
              : isEarly
              ? 'border-amber-600/55 bg-amber-950/15 hover:border-amber-500/80'
              : isBreakout
              ? pos
                ? 'border-emerald-700/55 bg-emerald-950/15 hover:border-emerald-500/80'
                : 'border-rose-700/55 bg-rose-950/15 hover:border-rose-500/80'
              : 'border-slate-800/90 bg-[#0F172A]/75 hover:border-slate-700';

            const spreadSign = sec.volatilitySpreadPct >= 0 ? '+' : '';
            const shortName = sec.indexName.replace('NIFTY ', '');

            return (
              <button
                key={sec.indexName}
                type="button"
                onClick={() => onSelectSector(active ? 'ALL' : sec.indexName)}
                className={`min-w-[224px] max-w-[248px] shrink-0 text-left px-3 py-2 rounded border transition-colors cursor-pointer ${borderClass}`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-slate-100 truncate">
                      {shortName}
                    </span>
                    <span
                      className={`text-[11px] font-mono-num font-semibold shrink-0 ${
                        pos ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {pos ? '+' : ''}
                      {sec.pctChange.toFixed(2)}%
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-medium whitespace-nowrap shrink-0 ${regimeTextClass}`}
                  >
                    {REGIME_LABELS[sec.volatilityRegime]}
                  </span>
                </div>

                {/* Comparative Volatility SVG Meter: Current Session Range vs 14D Historical Avg */}
                <div
                  className="mb-1.5"
                  title={`Current Vol ${sec.currentVolatilityPct.toFixed(2)}% vs 14D Avg ${sec.historicalAvgVolatilityPct.toFixed(2)}% (${sec.volatilityRatio.toFixed(2)}x)`}
                >
                  <svg
                    viewBox="0 0 100 12"
                    preserveAspectRatio="none"
                    className="w-full h-3 block"
                    aria-hidden="true"
                  >
                    {/* Track */}
                    <rect
                      x={0}
                      y={2}
                      width={100}
                      height={8}
                      rx={1.5}
                      fill="#0f172a"
                      stroke="#1e293b"
                      strokeWidth={0.6}
                    />
                    {/* 14D Historical Average Baseline Band */}
                    <rect
                      x={0.5}
                      y={2.5}
                      width={Math.max(1, avgSvgX - 0.5)}
                      height={7}
                      rx={1}
                      fill="#475569"
                      fillOpacity={0.38}
                    />
                    {/* Current Index Session Volatility Bar */}
                    <rect
                      x={0.5}
                      y={3.5}
                      width={Math.max(1.5, currSvgWidth - 0.5)}
                      height={5}
                      rx={0.8}
                      fill={barFillHex}
                    />
                    {/* 14D Historical Avg Reference Tick */}
                    <rect
                      x={avgSvgX - 0.6}
                      y={0.5}
                      width={1.2}
                      height={11}
                      rx={0.4}
                      fill="#e2e8f0"
                    />
                  </svg>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num">
                  <span className="text-slate-300 whitespace-nowrap">
                    {sec.currentVolatilityPct.toFixed(2)}%
                    <span className="text-slate-500">
                      {' '}
                      / {sec.historicalAvgVolatilityPct.toFixed(2)}% avg
                    </span>
                  </span>
                  <span
                    className={`font-semibold whitespace-nowrap ${
                      isAboveAvg
                        ? isEarly
                          ? 'text-amber-300'
                          : pos
                          ? 'text-emerald-300'
                          : 'text-rose-300'
                        : 'text-slate-400'
                    }`}
                  >
                    {sec.volatilityRatio.toFixed(2)}x ({spreadSign}
                    {sec.volatilitySpreadPct.toFixed(2)}%)
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 mt-1 text-[10px] text-slate-400 truncate">
                  <span className="font-mono-num whitespace-nowrap shrink-0">
                    {sec.expandingStockCount}/{sec.stockCount} vol exp · {sec.breadthPct}% brd
                  </span>
                  {sec.leaderSymbols.length > 0 && (
                    <span className="text-slate-500 truncate">
                      {sec.leaderSymbols.slice(0, 2).join(', ')}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
