import {
  CalendarRange,
  CheckCircle2,
  Crown,
  Flame,
  Pause,
  Play,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { Side, StockAnalyticsRow } from '../types/market.js';
import { ContinuousTickerTrack } from './ContinuousTickerTrack.js';
import { useStockHover } from './StockHoverChart.js';
import type { WorkspaceTab } from './TopBar.js';

interface LiveConfluenceTickerBarProps {
  stocks: StockAnalyticsRow[];
  onSelectStock: (symbol: string) => void;
  onSelectTab: (tab: WorkspaceTab) => void;
}

interface EnrichedSignalStock {
  stock: StockAnalyticsRow;
  isImpGold: boolean;
  goldRank: number | null;
  goldScore: number | null;
  breakoutDays: number;
  breakoutLabel: string;
  hasBreakoutSignal: boolean; // >=20D BO or 52W Break or Near 52W
  is52wBreak: boolean;
  isNear52w: boolean;
  candleStreak: number; // active 5m RSI(9) count (or peak if >=7)
  candleIsLive: boolean;
  candleSide: Side;
  hasCandle78: boolean; // 7/8 or 8/8 aligned
  alignedCount: number; // 0..3 across IMP GOLD, Breakout Days, Candles 7/8-8/8
}

function padForWideTrack<T>(items: T[], minItems = 8): T[] {
  if (items.length === 0) return [];
  const repeatTimes = Math.max(1, Math.ceil(minItems / items.length));
  const out: T[] = [];
  for (let i = 0; i < repeatTimes; i++) {
    for (const item of items) out.push(item);
  }
  return out;
}

export const LiveConfluenceTickerBar: React.FC<LiveConfluenceTickerBarProps> = ({
  stocks,
  onSelectStock,
  onSelectTab,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [paused, setPaused] = useState(false);
  const [fastMode, setFastMode] = useState(false);

  const {
    multiAlignedStocks,
    topImpGold,
    breakoutRibbonStocks,
    candle78Stocks,
    candleLabelSuffix,
  } = useMemo(() => {
    const enriched: EnrichedSignalStock[] = stocks.map((s) => {
      const pp = s.positionalPriority;
      const isImpGold = pp?.tier === 'HIGH_PRIORITY';
      const bh = s.breakoutHorizon;
      const breakoutDays = bh?.breakoutDays ?? 0;
      const is52wBreak = Boolean(bh?.isNew52wHigh || bh?.isNew52wLow || breakoutDays >= 252);
      const isNear52w = Boolean(bh?.isNear52wHigh || bh?.isNear52wLow);
      const hasBreakoutSignal = breakoutDays >= 20 || is52wBreak || isNear52w;
      const breakoutLabel = bh?.spanLabel ?? (breakoutDays > 0 ? `${breakoutDays}D` : 'Range');

      const sc = s.strictConfluence;
      const liveCe = sc?.m5CandlesGt70Of8 ?? 0;
      const livePe = sc?.m5CandlesLt30Of8 ?? 0;
      const liveMax = Math.max(liveCe, livePe);
      const peakCnt = sc?.m5StreakPeakCount ?? 0;
      const candleIsLive = liveMax >= 6;
      const candleStreak = candleIsLive ? liveMax : peakCnt;
      const candleSide: Side = candleIsLive
        ? livePe > liveCe
          ? 'PE'
          : 'CE'
        : sc?.m5StreakSide ?? s.side;
      const hasCandle78 = candleStreak >= 7;

      const alignedCount =
        (isImpGold ? 1 : 0) + (hasBreakoutSignal ? 1 : 0) + (hasCandle78 ? 1 : 0);

      return {
        stock: s,
        isImpGold,
        goldRank: isImpGold ? pp?.rank ?? 99 : null,
        goldScore: isImpGold ? pp?.totalScore ?? null : null,
        breakoutDays,
        breakoutLabel,
        hasBreakoutSignal,
        is52wBreak,
        isNear52w,
        candleStreak,
        candleIsLive,
        candleSide,
        hasCandle78,
        alignedCount,
      };
    });

    // 1. Top 4 IMP Positional GOLD stocks (master universe for ALL 3 ticker lanes — zero non-GOLD noise)
    const goldList = enriched
      .filter((e) => e.isImpGold)
      .sort((a, b) => {
        if (b.alignedCount !== a.alignedCount) return b.alignedCount - a.alignedCount;
        return (a.goldRank ?? 99) - (b.goldRank ?? 99);
      })
      .slice(0, 4);

    // 2. Direct Trade Matches: ONLY from Top 4 IMP GOLD that also match BO Days (20D+/52W) and/or Candles (7/8–8/8)
    const multiAligned = goldList
      .filter((e) => e.alignedCount >= 2)
      .sort((a, b) => {
        if (b.alignedCount !== a.alignedCount) return b.alignedCount - a.alignedCount;
        if (b.breakoutDays !== a.breakoutDays) return b.breakoutDays - a.breakoutDays;
        return b.candleStreak - a.candleStreak;
      });

    // 3. GOLD BO DAYS & 52W: Strict subset of Top 4 IMP GOLD that are at 20D+/2M/3M/6M/52W breakout or Near 52W (<=3%)
    const boList = goldList
      .filter((e) => e.hasBreakoutSignal)
      .sort((a, b) => {
        if (b.breakoutDays !== a.breakoutDays) return b.breakoutDays - a.breakoutDays;
        return (a.goldRank ?? 99) - (b.goldRank ?? 99);
      });

    // 4. GOLD CANDLES 7/8 · 8/8: Strict subset of Top 4 IMP GOLD that matched 7/8 or 8/8 candles ONLY
    const candleList = goldList
      .filter((e) => e.hasCandle78)
      .sort((a, b) => {
        if (b.candleStreak !== a.candleStreak) return b.candleStreak - a.candleStreak;
        if (Number(b.candleIsLive) !== Number(a.candleIsLive)) {
          return Number(b.candleIsLive) - Number(a.candleIsLive);
        }
        return (a.goldRank ?? 99) - (b.goldRank ?? 99);
      });

    const candleLabelSuffix = '7/8 · 8/8';

    return {
      multiAlignedStocks: multiAligned,
      topImpGold: goldList,
      breakoutRibbonStocks: boList,
      candle78Stocks: candleList,
      candleLabelSuffix,
    };
  }, [stocks]);

  const goldTrackItems = useMemo(() => padForWideTrack(topImpGold, 8), [topImpGold]);
  const boTrackItems = useMemo(
    () => padForWideTrack(breakoutRibbonStocks, 8),
    [breakoutRibbonStocks]
  );
  const candleTrackItems = useMemo(
    () => padForWideTrack(candle78Stocks, 8),
    [candle78Stocks]
  );

  const openStock = (sym: string) => {
    dismissHover();
    onSelectStock(sym);
  };

  if (stocks.length === 0) return null;

  const baseSpeed = fastMode ? 88 : 54;

  const getMatchStyles = (alignedCount: number, isNegative = false) => {
    if (alignedCount >= 3) {
      return {
        btn: 'bg-emerald-950/55 hover:bg-emerald-900/60 border-emerald-500/45 text-emerald-200',
        sym: 'font-bold text-emerald-200',
        accent: 'text-emerald-300 font-bold',
        muted: 'text-emerald-300/85',
        sep: 'text-emerald-700',
      };
    }
    if (alignedCount === 2) {
      return {
        btn: 'bg-purple-950/55 hover:bg-purple-900/60 border-purple-500/45 text-purple-200',
        sym: 'font-bold text-purple-200',
        accent: 'text-purple-300 font-bold',
        muted: 'text-purple-300/85',
        sep: 'text-purple-700',
      };
    }
    return {
      btn: 'hover:bg-slate-800/55 border-slate-800/60 text-white',
      sym: isNegative ? 'font-semibold text-rose-400' : 'font-semibold text-white',
      accent: isNegative ? 'text-rose-400 font-semibold' : 'text-white font-semibold',
      muted: isNegative ? 'text-rose-300/90' : 'text-white/85',
      sep: 'text-slate-600',
    };
  };

  return (
    <div className="border-b border-slate-800 bg-[#0B1120] select-none shrink-0">
      {/* ROW 1: Matched Trade Confirmation + Scrolling Top 4 IMP Positional GOLD */}
      <div className="flex items-center border-b border-slate-800/80 h-9 overflow-hidden">
        {/* Left Pinned Label: IMP GOLD (Always Gold!) */}
        <button
          type="button"
          onClick={() => onSelectTab('imp_positional')}
          title="Open IMP Positional workspace (Top GOLD movers)"
          className="h-full px-3 bg-[#111A2E] border-r border-slate-800 flex items-center gap-1.5 text-[11px] font-semibold text-amber-400 hover:bg-slate-800/80 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>IMP GOLD</span>
          <span className="font-mono-num text-amber-300/85">({topImpGold.length})</span>
        </button>

        {/* Direct Trade Confirmation Pinned Strip (3/3 = Green, 2/3 = Purple, GOLD tag stays Gold!) */}
        {multiAlignedStocks.length > 0 && (
          <div className="h-full px-2.5 bg-[#0F172A] border-r border-slate-800 flex items-center gap-2 overflow-x-auto shrink-0 max-w-[46%]">
            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-300 whitespace-nowrap shrink-0">
              <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>MATCHED</span>
            </span>
            {multiAlignedStocks.slice(0, 4).map((e) => {
              const s = e.stock;
              const is3 = e.alignedCount >= 3;
              return (
                <button
                  key={`align-${s.symbol}`}
                  type="button"
                  {...getHoverProps(s.symbol)}
                  onClick={() => openStock(s.symbol)}
                  title={`Click to open ${s.symbol} Option Chart · Matched in ${e.alignedCount}/3 workspaces`}
                  className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded text-[11px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer ${
                    is3
                      ? 'bg-emerald-950/60 text-emerald-200 hover:bg-emerald-900/60'
                      : 'bg-purple-950/60 text-purple-200 hover:bg-purple-900/60'
                  }`}
                >
                  <span className={is3 ? 'font-bold text-emerald-300' : 'font-bold text-purple-300'}>
                    {e.alignedCount}/3
                  </span>
                  <span className="text-amber-400 font-bold">GOLD#{e.goldRank}</span>
                  <span className={is3 ? 'font-bold text-emerald-200' : 'font-bold text-purple-200'}>
                    {s.symbol}
                  </span>
                  <span className={is3 ? 'text-emerald-300 font-semibold' : 'text-purple-300 font-semibold'}>
                    {s.side}
                  </span>
                  <span className={is3 ? 'text-emerald-300/85 text-[10.5px]' : 'text-purple-300/85 text-[10.5px]'}>
                    {[
                      e.hasBreakoutSignal
                        ? e.breakoutDays > 0
                          ? `${e.breakoutDays}D`
                          : 'Near52W'
                        : null,
                      e.hasCandle78 ? `${e.candleStreak}/8` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Smooth rAF Scrolling Top 4 IMP GOLD Tape (GOLD=Gold, 3/3=Green, 2/3=Purple, Unmatched=White/Red) */}
        {goldTrackItems.length === 0 ? (
          <div className="flex-1 px-3 text-[11px] text-slate-500 font-mono-num truncate">
            Waiting for institutional IMP GOLD qualifiers (Top RVOL + Turnover + ZGL Option R1/R2)
          </div>
        ) : (
          <ContinuousTickerTrack speedPxPerSec={baseSpeed} paused={paused}>
            {goldTrackItems.map((e, idx) => {
              const s = e.stock;
              const st = getMatchStyles(e.alignedCount, s.side === 'PE');
              return (
                <button
                  key={`gold-${s.symbol}-${idx}`}
                  type="button"
                  {...getHoverProps(s.symbol)}
                  onClick={() => openStock(s.symbol)}
                  className={`inline-flex items-center gap-1.5 px-4 h-9 text-[11.5px] font-mono-num whitespace-nowrap transition-colors cursor-pointer border-r ${st.btn}`}
                >
                  <span className="text-amber-400 font-bold">GOLD#{e.goldRank}</span>
                  <span className={st.sym}>{s.symbol}</span>
                  <span className={st.accent}>{s.side}</span>
                  <span className={st.muted}>
                    {s.liveChangePct >= 0 ? '+' : ''}
                    {s.liveChangePct.toFixed(2)}%
                  </span>
                  {e.hasBreakoutSignal && (
                    <>
                      <span className={st.sep}>·</span>
                      <span className={st.accent}>
                        {e.breakoutDays > 0 ? `${e.breakoutDays}D BO` : 'Near 52W'}
                      </span>
                    </>
                  )}
                  {e.candleStreak >= 6 && (
                    <>
                      <span className={st.sep}>·</span>
                      <span className={st.accent}>{e.candleStreak}/8</span>
                    </>
                  )}
                  <span className={st.sep}>·</span>
                  <span className={st.muted}>
                    {s.option.strike}
                    {s.option.side} <span className={st.sym}>₹{s.option.ltp.toFixed(1)}</span>
                  </span>
                </button>
              );
            })}
          </ContinuousTickerTrack>
        )}

        {/* Speed + Pause Controls */}
        <button
          type="button"
          onClick={() => setFastMode((v) => !v)}
          title="Toggle scroll speed (1x / 1.6x)"
          className="h-full px-2 bg-[#0F172A] border-l border-slate-800 text-[10.5px] font-mono-num text-slate-400 hover:text-sky-300 shrink-0 cursor-pointer"
        >
          {fastMode ? '1.6x' : '1x'}
        </button>
        <button
          type="button"
          onClick={() => setPaused((v) => !v)}
          title={paused ? 'Resume live ticker scrolling' : 'Pause live ticker scrolling'}
          className="h-full px-2.5 bg-[#0F172A] border-l border-slate-800 text-slate-400 hover:text-white flex items-center gap-1 text-[10.5px] shrink-0 cursor-pointer"
        >
          {paused ? <Play className="w-3 h-3 text-emerald-400" /> : <Pause className="w-3 h-3" />}
          <span className="hidden xl:inline">{paused ? 'Paused' : 'Scroll'}</span>
        </button>
      </div>

      {/* ROW 2: Strict Subsets of Top 4 IMP GOLD — Left: GOLD BO Days & 52W · Right: GOLD Candles 7/8 · 8/8 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
        {/* Left Tape: GOLD Breakout Days & 52W (GOLD stays Gold; 3/3 = Green, 2/3 = Purple) */}
        <div className="flex items-center h-8 overflow-hidden">
          <button
            type="button"
            onClick={() => onSelectTab('breakout_days')}
            title="Open Breakout Days & 52W workspace (Strict subset of Top 4 IMP GOLD)"
            className="h-full px-3 bg-[#0F172A] border-r border-slate-800 flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-200 hover:bg-slate-800/80 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CalendarRange className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="text-amber-400">GOLD</span>
            <span>BO &amp; 52W</span>
            <span className="font-mono-num text-slate-400">
              ({breakoutRibbonStocks.length}/{topImpGold.length})
            </span>
          </button>

          {boTrackItems.length === 0 ? (
            <div className="flex-1 px-3 text-[10.5px] text-slate-500 font-mono-num truncate">
              0 of {topImpGold.length} IMP GOLD at 20D+/52W breakout yet
            </div>
          ) : (
            <ContinuousTickerTrack speedPxPerSec={baseSpeed} paused={paused}>
              {boTrackItems.map((e, idx) => {
                const s = e.stock;
                const isCe = (s.breakoutHorizon?.side ?? s.side) === 'CE';
                const st = getMatchStyles(e.alignedCount, !isCe);
                return (
                  <button
                    key={`bo-${s.symbol}-${idx}`}
                    type="button"
                    {...getHoverProps(s.symbol)}
                    onClick={() => openStock(s.symbol)}
                    className={`inline-flex items-center gap-1.5 px-3.5 h-8 text-[11px] font-mono-num whitespace-nowrap transition-colors cursor-pointer border-r ${st.btn}`}
                  >
                    <span className="text-amber-400 font-bold">GOLD#{e.goldRank}</span>
                    <span className={st.sym}>{s.symbol}</span>
                    <span className={st.accent}>{isCe ? 'CE' : 'PE'}</span>
                    <span className={st.accent}>
                      {e.breakoutDays > 0 ? `${e.breakoutDays}D BO` : 'Near 52W'}
                    </span>
                    {e.is52wBreak && <span className={st.sym}>52W</span>}
                    {e.hasCandle78 && <span className={st.accent}>· {e.candleStreak}/8</span>}
                    <span className={st.muted}>
                      {s.rvolTm20 !== null ? `${s.rvolTm20.toFixed(1)}x` : ''}
                    </span>
                  </button>
                );
              })}
            </ContinuousTickerTrack>
          )}
        </div>

        {/* Right Tape: GOLD Candles 7/8 · 8/8 (GOLD stays Gold; 3/3 = Green, 2/3 = Purple) */}
        <div className="flex items-center h-8 overflow-hidden">
          <button
            type="button"
            onClick={() => onSelectTab('candles_678')}
            title="Open Candles 6/8 · 7/8 · 8/8 workspace (Strict subset of Top 4 IMP GOLD)"
            className="h-full px-3 bg-[#0F172A] border-r border-slate-800 flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-200 hover:bg-slate-800/80 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Flame className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="text-amber-400">GOLD</span>
            <span>CANDLES {candleLabelSuffix}</span>
            <span className="font-mono-num text-slate-400">
              ({candle78Stocks.length}/{topImpGold.length})
            </span>
          </button>

          {candleTrackItems.length === 0 ? (
            <div className="flex-1 px-3 text-[10.5px] text-slate-500 font-mono-num truncate">
              0 of {topImpGold.length} IMP GOLD matched 7/8 or 8/8 yet
            </div>
          ) : (
            <ContinuousTickerTrack speedPxPerSec={baseSpeed} paused={paused}>
              {candleTrackItems.map((e, idx) => {
                const s = e.stock;
                const st = getMatchStyles(e.alignedCount, e.candleSide === 'PE');
                return (
                  <button
                    key={`cnd-${s.symbol}-${idx}`}
                    type="button"
                    {...getHoverProps(s.symbol)}
                    onClick={() => openStock(s.symbol)}
                    className={`inline-flex items-center gap-1.5 px-3.5 h-8 text-[11px] font-mono-num whitespace-nowrap transition-colors cursor-pointer border-r ${st.btn}`}
                  >
                    <span className="text-amber-400 font-bold">GOLD#{e.goldRank}</span>
                    <span className={st.sym}>{s.symbol}</span>
                    <span className={st.accent}>{e.candleSide}</span>
                    <span className={st.sym}>
                      {e.candleStreak}/8{e.candleIsLive ? '' : ' peak'}
                    </span>
                    {e.hasBreakoutSignal && (
                      <span className={st.accent}>
                        · {e.breakoutDays > 0 ? `${e.breakoutDays}D BO` : 'Near 52W'}
                      </span>
                    )}
                    <span className={st.muted}>₹{s.option.ltp.toFixed(1)}</span>
                  </button>
                );
              })}
            </ContinuousTickerTrack>
          )}
        </div>
      </div>
    </div>
  );
};
