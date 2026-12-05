import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Clock,
  Crown,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  SectorIndexSummary,
  SectorRankChangeEvent,
  SectorVolatilityRegime,
  Side,
  StockAnalyticsRow,
} from '../types/market.js';
import { getStockFlashSignal } from '../utils/stockFlashSignal.js';
import { useStockHover } from './StockHoverChart.js';

interface SectorMomentumProps {
  sectors: SectorIndexSummary[];
  sectorRotationLog?: SectorRankChangeEvent[];
  allStocks: StockAnalyticsRow[];
  selectedSector: string;
  onSelectSector: (sector: string) => void;
  onSelectStock: (symbol: string) => void;
}

type ViewLimit = 'TOP5' | 'ALL';

const REGIME_LABELS: Record<SectorVolatilityRegime, string> = {
  BREAKOUT_EXPANSION: 'Breakout Vol',
  EARLY_EXPANSION: 'Early Move',
  NORMAL: 'Normal',
  COMPRESSED: 'Coiled',
};

function formatHoldDuration(minutes: number | null | undefined): string | null {
  if (minutes == null || !Number.isFinite(minutes)) return null;
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export const SectorMomentum: React.FC<SectorMomentumProps> = ({
  sectors,
  sectorRotationLog = [],
  allStocks,
  selectedSector,
  onSelectSector,
  onSelectStock,
}) => {
  const [viewLimit, setViewLimit] = useState<ViewLimit>('TOP5');
  const { getHoverProps, dismissHover } = useStockHover();

  const { ceSectors, peSectors, maxScalePct, updatedAtIst, stocksByIdx } = useMemo(() => {
    const safeSectors = sectors.map((s) => ({
      ...s,
      currentVolatilityPct: s.currentVolatilityPct ?? 0,
      historicalAvgVolatilityPct: s.historicalAvgVolatilityPct ?? 1.5,
      volatilityRatio: s.volatilityRatio ?? 0,
      volatilitySpreadPct: s.volatilitySpreadPct ?? 0,
      expandingStockCount: s.expandingStockCount ?? 0,
      volatilityRegime: s.volatilityRegime ?? 'NORMAL',
      momentumSide: s.momentumSide ?? (s.pctChange >= 0 ? 'CE' : 'PE'),
      ceMomentumScore: s.ceMomentumScore ?? s.pctChange,
      peMomentumScore: s.peMomentumScore ?? -s.pctChange,
      recentMove15mPct: s.recentMove15mPct ?? 0,
      recentMove30mPct: s.recentMove30mPct ?? 0,
      rankDelta: s.rankDelta ?? 0,
      ceStockCount: s.ceStockCount ?? 0,
      peStockCount: s.peStockCount ?? 0,
      ceLeaderSymbols: s.ceLeaderSymbols ?? [],
      peLeaderSymbols: s.peLeaderSymbols ?? [],
      updatedAtIst: s.updatedAtIst ?? '--:--:--',
    }));

    // Strictly separate CE (bullish) and PE (bearish) sectors — NEVER clubbed together!
    const ce = safeSectors
      .filter((s) => s.momentumSide === 'CE')
      .sort((a, b) => {
        const ra = a.ceRank ?? 999;
        const rb = b.ceRank ?? 999;
        if (ra !== rb) return ra - rb;
        return b.ceMomentumScore - a.ceMomentumScore;
      });

    const pe = safeSectors
      .filter((s) => s.momentumSide === 'PE')
      .sort((a, b) => {
        const ra = a.peRank ?? 999;
        const rb = b.peRank ?? 999;
        if (ra !== rb) return ra - rb;
        return b.peMomentumScore - a.peMomentumScore;
      });

    const maxVal = safeSectors.reduce(
      (mx, s) => Math.max(mx, s.currentVolatilityPct, s.historicalAvgVolatilityPct),
      3.0
    );

    // Index ALL stocks by both sectorIndex and sector so every sector (including REALTY) always shows its full list
    const byIdx = new Map<string, StockAnalyticsRow[]>();
    for (const st of allStocks) {
      const keys = [st.sectorIndex, st.sector].filter(Boolean) as string[];
      for (const k of keys) {
        if (!byIdx.has(k)) byIdx.set(k, []);
        byIdx.get(k)!.push(st);
      }
    }

    return {
      ceSectors: ce,
      peSectors: pe,
      maxScalePct: Math.max(3.2, Number((maxVal * 1.12).toFixed(2))),
      updatedAtIst: safeSectors[0]?.updatedAtIst ?? '--:--:--',
      stocksByIdx: byIdx,
    };
  }, [sectors, allStocks]);

  const getSectorStocks = (sec: SectorIndexSummary): StockAnalyticsRow[] => {
    const raw = stocksByIdx.get(sec.indexName) ?? stocksByIdx.get(sec.sector) ?? [];
    const seen = new Set<string>();
    const unique: StockAnalyticsRow[] = [];
    for (const st of raw) {
      if (seen.has(st.symbol)) continue;
      seen.add(st.symbol);
      unique.push(st);
    }
    return unique;
  };

  const renderSectorGroup = (side: Side, list: SectorIndexSummary[]) => {
    const isCe = side === 'CE';
    const visible = viewLimit === 'TOP5' ? list.slice(0, 5) : list;
    const sideLog = sectorRotationLog.filter((ev) => ev.side === side);
    const leaderSector = list[0] ?? null;
    const selectedInGroup =
      selectedSector !== 'ALL'
        ? list.find((s) => s.indexName === selectedSector || s.sector === selectedSector) ?? null
        : null;

    // Build selected sector stocks separated strictly by CE vs PE (never clubbed!)
    const selectedAllStocks = selectedInGroup ? getSectorStocks(selectedInGroup) : [];
    const selectedCeStocks = selectedAllStocks
      .filter((st) => st.liveChangePct >= 0)
      .sort((a, b) => b.liveChangePct - a.liveChangePct || (b.rvolTm20 ?? 0) - (a.rvolTm20 ?? 0));
    const selectedPeStocks = selectedAllStocks
      .filter((st) => st.liveChangePct < 0)
      .sort((a, b) => a.liveChangePct - b.liveChangePct || (b.rvolTm20 ?? 0) - (a.rvolTm20 ?? 0));

    return (
      <div
        className={`rounded-lg border p-2.5 ${
          isCe
            ? 'border-emerald-800/55 bg-emerald-950/10'
            : 'border-rose-800/55 bg-rose-950/10'
        }`}
      >
        {/* Group Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold font-mono-num text-[11px] ${
                isCe
                  ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300'
                  : 'bg-rose-500/20 border border-rose-500/50 text-rose-300'
              }`}
            >
              {isCe ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
              <span>{isCe ? 'CE SECTOR MOMENTUM' : 'PE SECTOR MOMENTUM'}</span>
            </span>
            <span className="text-[11px] text-slate-400">
              {isCe
                ? `Bullish Ranking · Sector 1 → Sector ${Math.min(5, list.length)}${list.length > 5 ? ` (${list.length} total)` : ''}`
                : `Bearish Ranking · Sector 1 → Sector ${Math.min(5, list.length)}${list.length > 5 ? ` (${list.length} total)` : ''}`}
            </span>
          </div>

          <span className="text-[10.5px] font-mono-num text-slate-400">
            Click any sector card to expand all constituent stocks
          </span>
        </div>

        {/* Dedicated CE #1 or PE #1 Rank-1 Takeover Timeline (strictly separated per side!) */}
        {sideLog.length > 0 && (
          <div className="mb-2 px-2.5 py-1.5 rounded-md border border-slate-800/90 bg-[#0B1120]/80 flex items-center gap-1.5 overflow-x-auto">
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-mono-num font-bold uppercase whitespace-nowrap shrink-0 pr-1 ${
                isCe ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              <Clock className="w-3 h-3 shrink-0" />
              <span>{side} #1 Takeover Log:</span>
            </span>
            {sideLog.map((ev, evIdx) => {
              const isLatest = evIdx === sideLog.length - 1;
              const shortName = ev.toSector.replace('NIFTY ', '');
              const fromShort = ev.fromSector ? ev.fromSector.replace('NIFTY ', '') : null;
              const hhmm = ev.timeIst.slice(0, 5);
              const isFreshNow = isLatest && Boolean(leaderSector?.isFreshRank1);
              return (
                <React.Fragment key={ev.id}>
                  {evIdx > 0 && (
                    <ArrowRight className="w-3 h-3 text-slate-600 shrink-0" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectSector(ev.toSector)}
                    title={`${ev.timeIst} IST (${ev.source === 'LIVE' ? 'Live tick' : '5m intraday'}): ${ev.toSector} became ${side} Sector #1${fromShort ? ` (took over from ${fromShort})` : ' (opening leader)'} at ${ev.pctChange >= 0 ? '+' : ''}${ev.pctChange.toFixed(2)}%`}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isLatest
                        ? isFreshNow
                          ? 'bg-amber-500/20 border-amber-400/70 text-amber-100'
                          : isCe
                          ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-100'
                          : 'bg-rose-500/20 border-rose-500/60 text-rose-100'
                        : 'bg-[#0F172A] border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span className={isLatest ? 'text-amber-300 font-bold' : 'text-slate-400'}>
                      {hhmm}
                    </span>
                    <span className="font-bold">{shortName}</span>
                    <span
                      className={
                        ev.pctChange >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      {ev.pctChange >= 0 ? '+' : ''}
                      {ev.pctChange.toFixed(1)}%
                    </span>
                    {isLatest && (
                      <span
                        className={`px-1 rounded text-[9px] font-bold uppercase ${
                          isFreshNow
                            ? 'bg-amber-400 text-slate-950'
                            : isCe
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-rose-500 text-white'
                        }`}
                      >
                        {isFreshNow ? 'FRESH #1' : 'NOW #1'}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        )}

        {/* Ranked Cards: Sector 1, Sector 2, Sector 3, Sector 4, Sector 5... */}
        {visible.length === 0 ? (
          <div className="py-2 px-3 rounded border border-slate-800/80 bg-[#0F172A]/60 text-xs text-slate-400">
            {isCe
              ? 'No sectors currently in positive CE momentum.'
              : 'No sectors currently in negative PE momentum.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {visible.map((sec, idx) => {
              const rankNum = isCe ? sec.ceRank ?? idx + 1 : sec.peRank ?? idx + 1;
              const active = selectedSector === sec.indexName || selectedSector === sec.sector;
              const isEarly = sec.volatilityRegime === 'EARLY_EXPANSION';
              const isBreakout = sec.volatilityRegime === 'BREAKOUT_EXPANSION';
              const shortName = sec.indexName.replace('NIFTY ', '');
              const memberStocks = getSectorStocks(sec);
              const sideMembers = isCe
                ? memberStocks
                    .filter((m) => m.liveChangePct >= 0)
                    .sort((a, b) => b.liveChangePct - a.liveChangePct)
                : memberStocks
                    .filter((m) => m.liveChangePct < 0)
                    .sort((a, b) => a.liveChangePct - b.liveChangePct);
              const sectorGoldCount = memberStocks.filter(
                (m) =>
                  Boolean(
                    m.positionalPriority?.isGoldHighlight ||
                      m.positionalPriority?.tier === 'HIGH_PRIORITY'
                  )
              ).length;
              const topInline = (sideMembers.length > 0 ? sideMembers : memberStocks).slice(0, 3);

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
                ? isCe
                  ? '#34d399'
                  : '#fb7185'
                : isCe
                ? '#10b981'
                : '#f43f5e';

              const borderClass = active
                ? 'border-sky-400 bg-slate-900 ring-1 ring-sky-500/40'
                : rankNum === 1
                ? isCe
                  ? 'border-emerald-500/80 bg-emerald-950/30 hover:border-emerald-400'
                  : 'border-rose-500/80 bg-rose-950/30 hover:border-rose-400'
                : isCe
                ? 'border-emerald-900/70 bg-[#0F172A]/85 hover:border-emerald-600/70'
                : 'border-rose-900/70 bg-[#0F172A]/85 hover:border-rose-600/70';

              const m15 = sec.recentMove15mPct ?? 0;
              const rDelta = sec.rankDelta ?? 0;

              return (
                <div
                  key={`${side}-${sec.indexName}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectSector(active ? 'ALL' : sec.indexName)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectSector(active ? 'ALL' : sec.indexName);
                    }
                  }}
                  className={`text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${borderClass}`}
                >
                  {/* Row 1: Sector Rank Badge + Sector Name + Live % */}
                  <div className="flex items-center justify-between gap-1.5 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono-num text-[10px] font-bold whitespace-nowrap shrink-0 ${
                          rankNum === 1
                            ? isCe
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-rose-500 text-white'
                            : isCe
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60'
                            : 'bg-rose-950 text-rose-300 border border-rose-700/60'
                        }`}
                      >
                        Sector {rankNum}
                      </span>
                      <span className="text-xs font-bold text-slate-100 truncate">
                        {shortName}
                      </span>
                      {sectorGoldCount > 0 && (
                        <span
                          title={`${sectorGoldCount} IMP GOLD stock${sectorGoldCount > 1 ? 's' : ''} in ${shortName}`}
                          className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded border border-amber-400/80 bg-amber-500/20 text-[9px] font-mono-num font-bold text-amber-300 shrink-0"
                        >
                          <Crown className="w-2.5 h-2.5 text-amber-400" />
                          {sectorGoldCount}
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-xs font-mono-num font-bold shrink-0 ${
                        sec.pctChange >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {sec.pctChange >= 0 ? '+' : ''}
                      {sec.pctChange.toFixed(2)}%
                    </span>
                  </div>

                  {/* Rank-1 Takeover Timestamp Strip (shows exact IST time sector became #1 + who it dethroned) */}
                  {rankNum === 1 && sec.becameRank1AtIst && (() => {
                    const hhmm = sec.becameRank1AtIst.slice(0, 5);
                    const durText = formatHoldDuration(sec.rank1DurationMin);
                    const fromShort = sec.dethronedSector
                      ? sec.dethronedSector.replace('NIFTY ', '')
                      : null;
                    return (
                      <div
                        title={`Became ${side} Sector #1 at ${sec.becameRank1AtIst} IST${fromShort ? ` — took over from ${fromShort}` : ' — leading since open'}${durText ? ` (held ${durText})` : ''}`}
                        className={`mb-1.5 px-1.5 py-0.5 rounded border text-[10px] font-mono-num flex items-center justify-between gap-1 ${
                          sec.isFreshRank1
                            ? 'bg-amber-500/15 border-amber-400/60 text-amber-200'
                            : isCe
                            ? 'bg-emerald-950/60 border-emerald-700/50 text-emerald-200'
                            : 'bg-rose-950/60 border-rose-700/50 text-rose-200'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1 font-bold truncate">
                          <Clock className="w-2.5 h-2.5 shrink-0" />
                          <span>
                            {sec.isFreshRank1 ? `FRESH #1 · ${hhmm}` : `#1 since ${hhmm}`}
                          </span>
                        </span>
                        <span className="text-[9.5px] opacity-90 truncate shrink-0">
                          {fromShort ? `from ${fromShort}` : durText ? `held ${durText}` : 'open'}
                        </span>
                      </div>
                    );
                  })()}

                  {/* Row 2: Live 15m Rotation Pulse + Rank Shift + Regime */}
                  <div className="flex items-center justify-between gap-1.5 mb-1.5 text-[10px] font-mono-num">
                    <div className="flex items-center gap-1.5">
                      <span
                        title="Live last-15m intraday sector rotation move"
                        className={
                          m15 > 0.05
                            ? 'text-emerald-300'
                            : m15 < -0.05
                            ? 'text-rose-300'
                            : 'text-slate-400'
                        }
                      >
                        15m {m15 >= 0 ? '+' : ''}
                        {m15.toFixed(2)}%
                      </span>
                      {rDelta !== 0 && (
                        <span
                          title={
                            rDelta > 0
                              ? `Rotated UP ${rDelta} rank${rDelta > 1 ? 's' : ''} in last 15m`
                              : `Faded DOWN ${Math.abs(rDelta)} rank${Math.abs(rDelta) > 1 ? 's' : ''} in last 15m`
                          }
                          className={`inline-flex items-center font-bold ${
                            rDelta > 0 ? 'text-amber-300' : 'text-slate-500'
                          }`}
                        >
                          {rDelta > 0 ? (
                            <ArrowUpRight className="w-3 h-3" />
                          ) : (
                            <ArrowDownRight className="w-3 h-3" />
                          )}
                          {Math.abs(rDelta)}
                        </span>
                      )}
                    </div>
                    <span className="text-slate-400 truncate">
                      {REGIME_LABELS[sec.volatilityRegime]} · {sec.volatilityRatio.toFixed(1)}x
                    </span>
                  </div>

                  {/* Row 3: Volatility Comparison Meter */}
                  <div
                    className="mb-1.5"
                    title={`Session Vol ${sec.currentVolatilityPct.toFixed(2)}% vs 14D Avg ${sec.historicalAvgVolatilityPct.toFixed(2)}% (${sec.volatilityRatio.toFixed(2)}x)`}
                  >
                    <svg
                      viewBox="0 0 100 10"
                      preserveAspectRatio="none"
                      className="w-full h-2.5 block"
                      aria-hidden="true"
                    >
                      <rect
                        x={0}
                        y={2}
                        width={100}
                        height={6}
                        rx={1.5}
                        fill="#0b1120"
                        stroke="#1e293b"
                        strokeWidth={0.6}
                      />
                      <rect
                        x={0.5}
                        y={2.5}
                        width={Math.max(1, avgSvgX - 0.5)}
                        height={5}
                        rx={1}
                        fill="#475569"
                        fillOpacity={0.35}
                      />
                      <rect
                        x={0.5}
                        y={3}
                        width={Math.max(1.5, currSvgWidth - 0.5)}
                        height={4}
                        rx={0.8}
                        fill={barFillHex}
                      />
                      <rect
                        x={avgSvgX - 0.6}
                        y={0.5}
                        width={1.2}
                        height={9}
                        rx={0.4}
                        fill="#e2e8f0"
                      />
                    </svg>
                  </div>

                  {/* Row 4: Stock Breadth Count + Top3 Arrival Time + RVOL */}
                  <div className="flex items-center justify-between gap-1 text-[10px] font-mono-num text-slate-400 mb-1">
                    <span>
                      {isCe
                        ? `${sec.ceStockCount}/${sec.stockCount} CE`
                        : `${sec.peStockCount}/${sec.stockCount} PE`}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      {rankNum >= 2 && rankNum <= 3 && sec.enteredTop3AtIst && (
                        <span
                          title={`Entered ${side} Top 3 at ${sec.enteredTop3AtIst} IST`}
                          className="text-sky-300/90"
                        >
                          Top3 {sec.enteredTop3AtIst.slice(0, 5)}
                        </span>
                      )}
                      <span>RVOL {sec.avgRvolTm20.toFixed(1)}x</span>
                    </span>
                  </div>

                  {/* Inline clickable constituent stock pills (always visible even before clicking card!) */}
                  <div
                    className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-800/70"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {topInline.map((st) => {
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
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono-num flex items-center gap-1 cursor-pointer transition-colors ${
                            isGoldStock
                              ? 'imp-gold-flash bg-amber-950/35 border border-amber-400/90 hover:border-amber-300'
                              : 'bg-[#0B1120] border border-slate-800 hover:border-sky-500/70'
                          }`}
                        >
                          {isGoldStock && (
                            <Crown className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                          )}
                          <span
                            className={`font-semibold ${
                              isGoldStock ? 'text-amber-200' : 'text-slate-200 font-medium'
                            }`}
                          >
                            {st.symbol}
                          </span>
                          <span
                            className={
                              isGoldStock
                                ? 'text-amber-300 font-bold'
                                : st.liveChangePct >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }
                          >
                            {st.liveChangePct >= 0 ? '+' : ''}
                            {st.liveChangePct.toFixed(1)}%
                          </span>
                          {st.firstDetectedAtIst && (
                            <span
                              title={`Detected at ${st.firstDetectedAtIst} IST`}
                              className="text-[9px] text-sky-300/90"
                            >
                              {st.firstDetectedAtIst.slice(0, 5)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {memberStocks.length > 3 && (
                      <button
                        type="button"
                        onClick={() => onSelectSector(active ? 'ALL' : sec.indexName)}
                        className="px-1.5 py-0.5 rounded bg-slate-800/70 hover:bg-slate-700 text-[10px] font-mono-num text-sky-300 cursor-pointer"
                      >
                        +{memberStocks.length - 3} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Expanded Constituent Stocks Drawer for clicked Sector in this CE or PE Group */}
        {selectedInGroup && (
          <div className="mt-2.5 rounded-md border border-sky-700/60 bg-[#0B1120] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 pb-1.5 border-b border-slate-800">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`px-1.5 py-0.5 rounded font-mono-num font-bold text-[10.5px] ${
                    isCe
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-500/50'
                  }`}
                >
                  {isCe ? `CE Sector ${selectedInGroup.ceRank}` : `PE Sector ${selectedInGroup.peRank}`}
                </span>
                <span className="font-bold text-slate-100">
                  {selectedInGroup.indexName} — All {selectedAllStocks.length} F&amp;O Stocks
                </span>
                <span
                  className={`font-mono-num font-semibold ${
                    selectedInGroup.pctChange >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {selectedInGroup.pctChange >= 0 ? '+' : ''}
                  {selectedInGroup.pctChange.toFixed(2)}%
                </span>
                {selectedInGroup.becameRank1AtIst && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/50 text-amber-200 font-mono-num text-[10.5px]">
                    <Clock className="w-3 h-3 shrink-0" />
                    <span>
                      #1 since {selectedInGroup.becameRank1AtIst.slice(0, 5)} IST
                      {selectedInGroup.dethronedSector
                        ? ` (from ${selectedInGroup.dethronedSector.replace('NIFTY ', '')})`
                        : ''}
                    </span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onSelectSector('ALL')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 text-slate-300 hover:text-white text-[11px] cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>Close</span>
              </button>
            </div>

            {selectedAllStocks.length === 0 ? (
              <div className="text-xs text-slate-400 py-1">
                No F&amp;O stocks mapped under {selectedInGroup.indexName}.
              </div>
            ) : (
              <div className="space-y-2">
                {/* Primary Side Stocks first (CE stocks for CE sector, PE stocks for PE sector) */}
                {(() => {
                  const primaryList = isCe ? selectedCeStocks : selectedPeStocks;
                  const counterList = isCe ? selectedPeStocks : selectedCeStocks;
                  return (
                    <>
                      <div>
                        <div
                          className={`text-[10.5px] font-semibold font-mono-num mb-1 ${
                            isCe ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {isCe
                            ? `▲ CE Stocks (${primaryList.length})`
                            : `▼ PE Stocks (${primaryList.length})`}
                        </div>
                        {primaryList.length === 0 ? (
                          <div className="text-[11px] text-slate-500">
                            No {side} movers yet in {selectedInGroup.indexName}.
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {primaryList.map((st) => {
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
                                  className={`px-2.5 py-1 rounded text-xs font-mono-num flex items-center gap-1.5 cursor-pointer transition-colors ${
                                    isGoldStock
                                      ? 'imp-gold-flash border-2 border-amber-400/90 bg-amber-950/35 hover:border-amber-300'
                                      : flash.tier !== 'NONE'
                                      ? `border ${flash.borderClass} ${flash.rowClass}`
                                      : isCe
                                      ? 'border border-emerald-900/70 bg-emerald-950/20 hover:border-emerald-500/70'
                                      : 'border border-rose-900/70 bg-rose-950/20 hover:border-rose-500/70'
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
                                        : st.liveChangePct >= 0
                                        ? 'text-emerald-400 font-semibold'
                                        : 'text-rose-400 font-semibold'
                                    }
                                  >
                                    {st.liveChangePct >= 0 ? '+' : ''}
                                    {st.liveChangePct.toFixed(2)}%
                                  </span>
                                  {st.firstDetectedAtIst && (
                                    <span
                                      title={`Detected at ${st.firstDetectedAtIst} IST`}
                                      className="inline-flex items-center gap-0.5 text-[10px] text-sky-300/95"
                                    >
                                      <Clock className="w-2.5 h-2.5 shrink-0" />
                                      {st.firstDetectedAtIst.slice(0, 5)}
                                    </span>
                                  )}
                                  {st.rvolTm20 !== null && (
                                    <span className="text-[10px] text-slate-400">
                                      {st.rvolTm20.toFixed(1)}x
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {counterList.length > 0 && (
                        <div className="pt-1.5 border-t border-slate-800/80">
                          <div className="text-[10px] font-mono-num text-slate-400 mb-1">
                            {isCe
                              ? `Counter-Trend PE Stocks in ${selectedInGroup.indexName.replace('NIFTY ', '')} (${counterList.length})`
                              : `Counter-Trend CE Stocks in ${selectedInGroup.indexName.replace('NIFTY ', '')} (${counterList.length})`}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {counterList.map((st) => {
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
                                  className={`px-2 py-0.5 rounded text-[11px] font-mono-num flex items-center gap-1.5 cursor-pointer ${
                                    isGoldStock
                                      ? 'imp-gold-flash border-2 border-amber-400/90 bg-amber-950/35 hover:border-amber-300'
                                      : 'border border-slate-800 bg-[#0F172A] hover:border-slate-600'
                                  }`}
                                >
                                  <span
                                    className={
                                      isGoldStock
                                        ? 'text-amber-200 font-semibold'
                                        : 'text-slate-300 font-medium'
                                    }
                                  >
                                    {st.symbol}
                                  </span>
                                  {isGoldStock && (
                                    <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded border border-amber-400/80 bg-amber-500/20 text-[9px] font-bold text-amber-300">
                                      <Crown className="w-2.5 h-2.5 text-amber-400" />
                                      GOLD
                                    </span>
                                  )}
                                  <span className="text-slate-400">₹{st.ltp.toFixed(1)}</span>
                                  <span
                                    className={
                                      isGoldStock
                                        ? 'text-amber-300 font-bold'
                                        : st.liveChangePct >= 0
                                        ? 'text-emerald-400'
                                        : 'text-rose-400'
                                    }
                                  >
                                    {st.liveChangePct >= 0 ? '+' : ''}
                                    {st.liveChangePct.toFixed(2)}%
                                  </span>
                                  {st.firstDetectedAtIst && (
                                    <span
                                      title={`Detected at ${st.firstDetectedAtIst} IST`}
                                      className="inline-flex items-center gap-0.5 text-[10px] text-sky-300/90"
                                    >
                                      <Clock className="w-2.5 h-2.5 shrink-0" />
                                      {st.firstDetectedAtIst.slice(0, 5)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      aria-label="Live Sector Momentum CE and PE Rankings"
      className="border-t border-slate-800/90 bg-[#0B1120]/95 px-4 py-3 space-y-2.5"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <h2 className="font-bold text-slate-100">Live Sector Momentum &amp; Rotation</h2>
          <span className="text-slate-600">·</span>
          <span className="text-slate-400">
            Auto-ranks Sector 1–5 by live move + 15m/30m intraday rotation (CE &amp; PE strictly separate)
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-mono-num text-slate-400">
            Live {updatedAtIst} IST
          </span>
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#0F172A] border border-slate-800 rounded">
            <button
              type="button"
              onClick={() => setViewLimit('TOP5')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-sm cursor-pointer ${
                viewLimit === 'TOP5'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Top 5 Each
            </button>
            <button
              type="button"
              onClick={() => setViewLimit('ALL')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded-sm cursor-pointer ${
                viewLimit === 'ALL'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All ({sectors.length})
            </button>
          </div>
        </div>
      </div>

      {/* 1. CE Sectors on Top (Sector 1, Sector 2, Sector 3, Sector 4, Sector 5...) */}
      {renderSectorGroup('CE', ceSectors)}

      {/* 2. PE Sectors Directly Under CE (Sector 1, Sector 2, Sector 3, Sector 4, Sector 5...) */}
      {renderSectorGroup('PE', peSectors)}
    </section>
  );
};
