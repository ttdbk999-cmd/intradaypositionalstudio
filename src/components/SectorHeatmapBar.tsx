import React, { useMemo, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, Clock, Crown, X } from 'lucide-react';
import type {
  SectorIndexSummary,
  SectorRankChangeEvent,
  StockAnalyticsRow,
} from '../types/market.js';
import { SectorMomentum } from './SectorMomentum.js';
import { useStockHover } from './StockHoverChart.js';
import { getStockFlashSignal } from '../utils/stockFlashSignal.js';

interface SectorHeatmapBarProps {
  sectors: SectorIndexSummary[];
  sectorRotationLog?: SectorRankChangeEvent[];
  allStocks: StockAnalyticsRow[];
  selectedSector: string;
  selectedSectorStocks: StockAnalyticsRow[];
  onSelectSector: (sector: string) => void;
  onSelectStock: (symbol: string) => void;
}

const SECTOR_MOMENTUM_OPEN_KEY = 'fno_sector_momentum_open_v2';

export const SectorHeatmapBar: React.FC<SectorHeatmapBarProps> = ({
  sectors,
  sectorRotationLog = [],
  allStocks,
  selectedSector,
  selectedSectorStocks,
  onSelectSector,
  onSelectStock,
}) => {
  const [showMomentum, setShowMomentumState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SECTOR_MOMENTUM_OPEN_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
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

  const { ceSectors, peSectors } = useMemo(() => {
    const ce = sectors
      .filter((s) => (s.momentumSide ?? (s.pctChange >= 0 ? 'CE' : 'PE')) === 'CE')
      .sort((a, b) => (a.ceRank ?? 999) - (b.ceRank ?? 999));
    const pe = sectors
      .filter((s) => (s.momentumSide ?? (s.pctChange >= 0 ? 'CE' : 'PE')) === 'PE')
      .sort((a, b) => (a.peRank ?? 999) - (b.peRank ?? 999));
    return { ceSectors: ce, peSectors: pe };
  }, [sectors]);

  const activeSectorSummary =
    selectedSector === 'ALL'
      ? null
      : sectors.find((s) => s.indexName === selectedSector || s.sector === selectedSector) ?? null;

  const selectedCeStocks = useMemo(
    () =>
      selectedSectorStocks
        .filter((st) => st.liveChangePct >= 0)
        .sort((a, b) => b.liveChangePct - a.liveChangePct),
    [selectedSectorStocks]
  );
  const selectedPeStocks = useMemo(
    () =>
      selectedSectorStocks
        .filter((st) => st.liveChangePct < 0)
        .sort((a, b) => a.liveChangePct - b.liveChangePct),
    [selectedSectorStocks]
  );

  const renderTopChip = (sec: SectorIndexSummary, side: 'CE' | 'PE', rankNum: number) => {
    const active = selectedSector === sec.indexName || selectedSector === sec.sector;
    const isCe = side === 'CE';
    const rDelta = sec.rankDelta ?? 0;
    const rank1TimeShort = sec.becameRank1AtIst ? sec.becameRank1AtIst.slice(0, 5) : null;
    const dethronedShort = sec.dethronedSector ? sec.dethronedSector.replace('NIFTY ', '') : null;

    const tooltipParts = [
      `${side} Sector ${rankNum}: ${sec.indexName} (${sec.stockCount} F&O stocks)`,
      `Day ${sec.pctChange >= 0 ? '+' : ''}${sec.pctChange.toFixed(2)}% · 15m ${(sec.recentMove15mPct ?? 0) >= 0 ? '+' : ''}${(sec.recentMove15mPct ?? 0).toFixed(2)}%`,
      `CE ${sec.ceStockCount ?? 0} / PE ${sec.peStockCount ?? 0} · Avg RVOL ${sec.avgRvolTm20.toFixed(1)}x`,
    ];
    if (rankNum === 1 && sec.becameRank1AtIst) {
      tooltipParts.push(
        `${sec.isFreshRank1 ? 'FRESH #1' : '#1'} since ${sec.becameRank1AtIst} IST${dethronedShort ? ` (took over from ${dethronedShort})` : ' (from open)'}`
      );
    }
    const tooltip = tooltipParts.join(' | ');

    return (
      <button
        key={`${side}-${sec.indexName}`}
        type="button"
        title={tooltip}
        onClick={() => onSelectSector(active ? 'ALL' : sec.indexName)}
        className={`px-2.5 py-1 rounded text-xs whitespace-nowrap shrink-0 border transition-colors flex items-center gap-1.5 cursor-pointer ${
          active
            ? 'bg-slate-800 border-sky-400 text-white'
            : isCe
            ? 'bg-emerald-950/25 border-emerald-800/60 text-slate-100 hover:border-emerald-500/80'
            : 'bg-rose-950/25 border-rose-800/60 text-slate-100 hover:border-rose-500/80'
        }`}
      >
        <span
          className={`font-mono-num text-[10px] font-bold ${
            isCe ? 'text-emerald-300' : 'text-rose-300'
          }`}
        >
          S{rankNum}
        </span>
        <span className="font-medium text-slate-200">
          {sec.indexName.replace('NIFTY ', '')}
        </span>
        <span
          className={`font-mono-num font-semibold ${
            sec.pctChange >= 0 ? 'text-emerald-400' : 'text-rose-400'
          }`}
        >
          {sec.pctChange >= 0 ? '+' : ''}
          {sec.pctChange.toFixed(2)}%
        </span>
        {rankNum === 1 && rank1TimeShort && (
          <span
            className={`inline-flex items-center gap-0.5 px-1 py-0.2 rounded font-mono-num text-[9.5px] font-semibold border ${
              sec.isFreshRank1
                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                : 'bg-slate-900/80 border-slate-700 text-slate-300'
            }`}
          >
            <Clock className="w-2.5 h-2.5 shrink-0" />
            <span>{sec.isFreshRank1 ? `FRESH ${rank1TimeShort}` : rank1TimeShort}</span>
          </span>
        )}
        {rDelta > 0 && (
          <span className="text-[10px] font-mono-num text-amber-300 font-bold">
            ↑{rDelta}
          </span>
        )}
      </button>
    );
  };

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
          <span className="font-mono-num text-[10.5px] text-emerald-300 border-l border-slate-700 pl-1.5">
            {ceSectors.length} CE
          </span>
          <span className="font-mono-num text-[10.5px] text-rose-300">
            / {peSectors.length} PE
          </span>
          {showMomentum ? (
            <ChevronUp className="w-3 h-3 shrink-0 opacity-75" />
          ) : (
            <ChevronDown className="w-3 h-3 shrink-0 opacity-75" />
          )}
        </button>

        {/* CE Sectors Group */}
        <span className="text-[10px] font-mono-num font-bold text-emerald-400 uppercase px-1.5 py-0.5 rounded bg-emerald-950/50 border border-emerald-800/60 whitespace-nowrap shrink-0">
          ▲ CE
        </span>
        {ceSectors.map((sec, idx) => renderTopChip(sec, 'CE', sec.ceRank ?? idx + 1))}

        {/* Strict Divider Between CE and PE */}
        <span className="h-4 w-px bg-slate-700 shrink-0 mx-0.5" aria-hidden="true" />

        {/* PE Sectors Group */}
        <span className="text-[10px] font-mono-num font-bold text-rose-400 uppercase px-1.5 py-0.5 rounded bg-rose-950/50 border border-rose-800/60 whitespace-nowrap shrink-0">
          ▼ PE
        </span>
        {peSectors.map((sec, idx) => renderTopChip(sec, 'PE', sec.peRank ?? idx + 1))}
      </div>

      {/* Selected Sector Constituent Stocks Strip (when Sector Momentum panel is collapsed, shows all sector stocks separated by CE & PE) */}
      {selectedSector !== 'ALL' && !showMomentum && (
        <div className="px-4 py-2 border-t border-slate-800/90 bg-[#0B1120] space-y-1.5">
          <div className="flex items-center gap-2 text-xs">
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
              · {selectedSectorStocks.length} stocks ({selectedCeStocks.length} CE / {selectedPeStocks.length} PE)
            </span>
            <button
              type="button"
              onClick={() => onSelectSector('ALL')}
              title="Clear sector filter"
              className="ml-auto p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {selectedCeStocks.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <span className="text-[10px] font-mono-num font-bold text-emerald-400 shrink-0 pr-1">
                ▲ CE:
              </span>
              {selectedCeStocks.map((st) => {
                const flash = getStockFlashSignal(st);
                const isGoldStock = Boolean(
                  st.positionalPriority?.isGoldHighlight ||
                    st.positionalPriority?.tier === 'HIGH_PRIORITY'
                );
                return (
                  <button
                    key={st.symbol}
                    type="button"
                    {...getHoverProps(st.symbol)}
                    onClick={() => {
                      dismissHover();
                      onSelectStock(st.symbol);
                    }}
                    className={`px-2 py-0.5 rounded text-xs font-mono-num whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                      isGoldStock
                        ? 'imp-gold-flash border-2 border-amber-400/90 bg-amber-950/35 hover:border-amber-300'
                        : flash.tier !== 'NONE'
                        ? `border ${flash.borderClass} ${flash.rowClass}`
                        : 'border border-emerald-900/60 bg-emerald-950/20 hover:border-emerald-500/70'
                    }`}
                  >
                    <span
                      className={`font-semibold ${
                        isGoldStock ? 'text-amber-200' : 'text-slate-100'
                      }`}
                    >
                      {st.symbol}
                    </span>
                    {isGoldStock && (
                      <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded border border-amber-400/80 bg-amber-500/20 text-[9px] font-bold text-amber-300">
                        <Crown className="w-2.5 h-2.5 text-amber-400" />
                        GOLD
                      </span>
                    )}
                    <span className={isGoldStock ? 'text-amber-100' : 'text-slate-300'}>
                      ₹{st.ltp.toFixed(1)}
                    </span>
                    <span
                      className={
                        isGoldStock
                          ? 'text-amber-300 font-bold'
                          : 'text-emerald-400 font-semibold'
                      }
                    >
                      +{st.liveChangePct.toFixed(2)}%
                    </span>
                    {st.firstDetectedAtIst && (
                      <span
                        title={`Detected at ${st.firstDetectedAtIst} IST`}
                        className="text-[10px] text-sky-300/90"
                      >
                        {st.firstDetectedAtIst.slice(0, 5)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {selectedPeStocks.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <span className="text-[10px] font-mono-num font-bold text-rose-400 shrink-0 pr-1">
                ▼ PE:
              </span>
              {selectedPeStocks.map((st) => {
                const flash = getStockFlashSignal(st);
                const isGoldStock = Boolean(
                  st.positionalPriority?.isGoldHighlight ||
                    st.positionalPriority?.tier === 'HIGH_PRIORITY'
                );
                return (
                  <button
                    key={st.symbol}
                    type="button"
                    {...getHoverProps(st.symbol)}
                    onClick={() => {
                      dismissHover();
                      onSelectStock(st.symbol);
                    }}
                    className={`px-2 py-0.5 rounded text-xs font-mono-num whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                      isGoldStock
                        ? 'imp-gold-flash border-2 border-amber-400/90 bg-amber-950/35 hover:border-amber-300'
                        : flash.tier !== 'NONE'
                        ? `border ${flash.borderClass} ${flash.rowClass}`
                        : 'border border-rose-900/60 bg-rose-950/20 hover:border-rose-500/70'
                    }`}
                  >
                    <span
                      className={`font-semibold ${
                        isGoldStock ? 'text-amber-200' : 'text-slate-100'
                      }`}
                    >
                      {st.symbol}
                    </span>
                    {isGoldStock && (
                      <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded border border-amber-400/80 bg-amber-500/20 text-[9px] font-bold text-amber-300">
                        <Crown className="w-2.5 h-2.5 text-amber-400" />
                        GOLD
                      </span>
                    )}
                    <span className={isGoldStock ? 'text-amber-100' : 'text-slate-300'}>
                      ₹{st.ltp.toFixed(1)}
                    </span>
                    <span
                      className={
                        isGoldStock
                          ? 'text-amber-300 font-bold'
                          : 'text-rose-400 font-semibold'
                      }
                    >
                      {st.liveChangePct.toFixed(2)}%
                    </span>
                    {st.firstDetectedAtIst && (
                      <span
                        title={`Detected at ${st.firstDetectedAtIst} IST`}
                        className="text-[10px] text-sky-300/90"
                      >
                        {st.firstDetectedAtIst.slice(0, 5)}
                      </span>
                    )}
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
          sectorRotationLog={sectorRotationLog}
          allStocks={allStocks}
          selectedSector={selectedSector}
          onSelectSector={onSelectSector}
          onSelectStock={onSelectStock}
        />
      )}
    </div>
  );
};
