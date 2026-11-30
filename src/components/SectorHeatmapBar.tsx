import React, { useState } from 'react';
import { Activity, ChevronDown, ChevronUp, X } from 'lucide-react';
import type { SectorIndexSummary, StockAnalyticsRow } from '../types/market.js';
import { SectorMomentum } from './SectorMomentum.js';
import { useStockHover } from './StockHoverChart.js';
import { getStockFlashSignal } from '../utils/stockFlashSignal.js';

interface SectorHeatmapBarProps {
  sectors: SectorIndexSummary[];
  selectedSector: string;
  selectedSectorStocks: StockAnalyticsRow[];
  onSelectSector: (sector: string) => void;
  onSelectStock: (symbol: string) => void;
}

const SECTOR_MOMENTUM_OPEN_KEY = 'fno_sector_momentum_open_v1';

export const SectorHeatmapBar: React.FC<SectorHeatmapBarProps> = ({
  sectors,
  selectedSector,
  selectedSectorStocks,
  onSelectSector,
  onSelectStock,
}) => {
  const [showMomentum, setShowMomentumState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SECTOR_MOMENTUM_OPEN_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const setShowMomentum = (updater: (v: boolean) => boolean) => {
    setShowMomentumState((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(SECTOR_MOMENTUM_OPEN_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };
  const { getHoverProps, dismissHover } = useStockHover();

  const activeVolCount = sectors.filter(
    (s) =>
      s.volatilityRegime === 'EARLY_EXPANSION' ||
      s.volatilityRegime === 'BREAKOUT_EXPANSION'
  ).length;

  const activeSectorSummary =
    selectedSector === 'ALL'
      ? null
      : sectors.find((s) => s.indexName === selectedSector || s.sector === selectedSector) ?? null;

  return (
    <div className="border-b border-slate-800 bg-[#0F172A]/70 shrink-0">
      <div className="px-4 py-2 flex items-center gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => onSelectSector('ALL')}
          className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
            selectedSector === 'ALL'
              ? 'bg-sky-600/20 border-sky-500/60 text-sky-200'
              : 'bg-[#0B1120] border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          All Sectors
        </button>

        <button
          type="button"
          onClick={() => setShowMomentum((v) => !v)}
          aria-expanded={showMomentum}
          className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 border transition-colors flex items-center gap-1.5 cursor-pointer ${
            showMomentum
              ? 'bg-amber-950/35 border-amber-600/60 text-amber-200'
              : 'bg-[#0B1120] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100'
          }`}
        >
          <Activity className="w-3.5 h-3.5 shrink-0" />
          <span>Sector Momentum</span>
          {activeVolCount > 0 && (
            <span className="font-mono-num text-[11px] text-amber-300 border-l border-slate-700 pl-1.5">
              {activeVolCount}
            </span>
          )}
          {showMomentum ? (
            <ChevronUp className="w-3 h-3 shrink-0 opacity-75" />
          ) : (
            <ChevronDown className="w-3 h-3 shrink-0 opacity-75" />
          )}
        </button>

        {sectors.map((sec) => {
          const active = selectedSector === sec.indexName || selectedSector === sec.sector;
          const pos = sec.pctChange >= 0;
          const isRotation = sec.ignitionStage === 'ROTATION_SURGE';
          const isEarlyIgnition = sec.ignitionStage === 'EARLY_IGNITION';
          const isHot = isRotation || isEarlyIgnition;
          const volRatio = sec.volatilityRatio ?? 0;
          const isVolExpanding =
            sec.volatilityRegime === 'EARLY_EXPANSION' ||
            sec.volatilityRegime === 'BREAKOUT_EXPANSION';

          const tooltip = [
            `${sec.indexName} (${sec.stockCount} F&O stocks) · Gap ${sec.avgGapPct >= 0 ? '+' : ''}${sec.avgGapPct.toFixed(1)}% → ${pos ? '+' : ''}${sec.pctChange.toFixed(2)}% (Intraday ${sec.postOpenMovePct >= 0 ? '+' : ''}${sec.postOpenMovePct.toFixed(2)}%)`,
            `Vol ${(sec.currentVolatilityPct ?? 0).toFixed(2)}% vs ${(sec.historicalAvgVolatilityPct ?? 0).toFixed(2)}% 14D Avg (${volRatio.toFixed(2)}x)`,
            `Breadth ${sec.breadthPct}% · Avg RVOL ${sec.avgRvolTm20.toFixed(1)}x · ${sec.rvolSurgeCount} surging`,
            sec.leaderSymbols.length > 0 ? `Leaders: ${sec.leaderSymbols.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join(' | ');

          return (
            <button
              key={sec.indexName}
              type="button"
              title={tooltip}
              onClick={() => onSelectSector(active ? 'ALL' : sec.indexName)}
              className={`px-2.5 py-1 rounded text-xs whitespace-nowrap shrink-0 border transition-colors flex items-center gap-2 cursor-pointer ${
                active
                  ? 'bg-slate-800 border-sky-500/70 text-white'
                  : isRotation
                  ? pos
                    ? 'bg-emerald-950/30 border-emerald-700/70 text-slate-100 hover:border-emerald-500/80'
                    : 'bg-rose-950/30 border-rose-700/70 text-slate-100 hover:border-rose-500/80'
                  : isEarlyIgnition
                  ? 'bg-amber-950/25 border-amber-600/60 text-slate-100 hover:border-amber-500/80'
                  : 'bg-[#0B1120] border-slate-800/90 text-slate-300 hover:border-slate-700'
              }`}
            >
              <span className="font-medium text-slate-200">
                #{sec.risingRank} {sec.indexName.replace('NIFTY ', '')}
              </span>
              <span
                className={`font-mono-num font-semibold ${
                  pos ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {pos ? '+' : ''}
                {sec.pctChange.toFixed(2)}%
              </span>
              {isVolExpanding && (
                <span
                  className={`text-[10px] font-mono-num border-l border-slate-700 pl-1.5 ${
                    sec.volatilityRegime === 'EARLY_EXPANSION'
                      ? 'text-amber-300'
                      : pos
                      ? 'text-emerald-300'
                      : 'text-rose-300'
                  }`}
                >
                  {volRatio.toFixed(1)}x Vol
                </span>
              )}
              {isHot && (
                <span
                  className={`text-[10px] font-mono-num font-semibold border-l border-slate-700 pl-1.5 ${
                    isRotation
                      ? pos
                        ? 'text-emerald-300'
                        : 'text-rose-300'
                      : 'text-amber-300'
                  }`}
                >
                  {isRotation ? 'ROTATE' : 'IGNITE'} {sec.breadthPct}%
                </span>
              )}
              {sec.confirmedDirection && (
                <span className="text-[10px] font-mono-num text-amber-300 border-l border-slate-700 pl-1.5">
                  {sec.confirmedDirection}×
                  {sec.confirmedDirection === 'CE' ? sec.ceWatchCount : sec.peWatchCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Selected Sector Constituent Stocks Strip (always shows every member stock on sector click) */}
      {selectedSector !== 'ALL' && (
        <div className="px-4 py-2 border-t border-slate-800/90 bg-[#0B1120] flex items-center gap-2.5 overflow-x-auto">
          <div className="flex items-center gap-2 text-xs whitespace-nowrap shrink-0 pr-2 border-r border-slate-800">
            <span className="font-semibold text-sky-300">
              {activeSectorSummary?.indexName ?? selectedSector}
            </span>
            {activeSectorSummary && (
              <span
                className={`font-mono-num font-semibold ${
                  activeSectorSummary.pctChange >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {activeSectorSummary.pctChange >= 0 ? '+' : ''}
                {activeSectorSummary.pctChange.toFixed(2)}%
              </span>
            )}
            <span className="font-mono-num text-[11px] text-slate-400">
              · {selectedSectorStocks.length} stocks
            </span>
            <button
              type="button"
              onClick={() => onSelectSector('ALL')}
              title="Clear sector filter"
              className="ml-1 p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {selectedSectorStocks.length === 0 ? (
            <span className="text-xs text-slate-400">
              No F&amp;O constituents found in this sector.
            </span>
          ) : (
            <div className="flex items-center gap-1.5">
              {selectedSectorStocks.map((st) => {
                const up = st.liveChangePct >= 0;
                const flash = getStockFlashSignal(st);
                return (
                  <button
                    key={st.symbol}
                    type="button"
                    title={flash.tooltip || undefined}
                    {...getHoverProps(st.symbol)}
                    onClick={() => {
                      dismissHover();
                      onSelectStock(st.symbol);
                    }}
                    className={`px-2.5 py-1 rounded border transition-colors text-xs font-mono-num whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                      flash.tier !== 'NONE'
                        ? `${flash.borderClass} ${flash.rowClass}`
                        : 'border-slate-800 bg-[#0F172A] hover:border-sky-500/70 hover:bg-[#131C2E]'
                    }`}
                  >
                    {flash.tier !== 'NONE' && (
                      <span className="relative flex h-2 w-2 shrink-0">
                        <span
                          className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-85 ${flash.pingClass}`}
                        />
                        <span
                          className={`relative inline-flex rounded-full h-2 w-2 ${flash.dotClass}`}
                        />
                      </span>
                    )}
                    <span className={`font-semibold ${flash.symbolClass}`}>
                      {st.symbol}
                    </span>
                    <span className={st.side === 'CE' ? 'text-emerald-400 text-[10px]' : 'text-rose-400 text-[10px]'}>
                      {st.side}
                    </span>
                    <span className="text-slate-300">₹{st.ltp.toFixed(1)}</span>
                    <span className={up ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                      {up ? '+' : ''}
                      {st.liveChangePct.toFixed(2)}%
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {showMomentum && sectors.length > 0 && (
        <SectorMomentum
          sectors={sectors}
          selectedSector={selectedSector}
          onSelectSector={onSelectSector}
        />
      )}
    </div>
  );
};

