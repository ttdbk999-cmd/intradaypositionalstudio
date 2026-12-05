import { Loader2, Pin, X, Zap } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import type { AngelResolvedAtmContract } from '../types/angelOne.js';
import type { StockAnalyticsRow, StockDetailResponse, Timeframe } from '../types/market.js';
import { useAngelOneOrder } from './AngelOneOrderContext.js';
import {
  InteractiveCandlestickChart,
  type ChartTimeframe,
} from './InteractiveCandlestickChart.js';
import { LevelGuyZoneProgress } from './LevelGuyZoneProgress.js';
import { getStockFlashSignal } from '../utils/stockFlashSignal.js';

interface StockDetailDrawerProps {
  symbol: string | null;
  liveStock: StockAnalyticsRow | null;
  isLiveRunning: boolean;
  snapshotTimestampIst: string;
  isPinned: boolean;
  onTogglePin: (symbol: string) => void;
  onClose: () => void;
}

const ALL_TFS: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W'];
const CHART_TF_STORAGE_KEY = 'fno_chart_tf_v1';

export const StockDetailDrawer: React.FC<StockDetailDrawerProps> = ({
  symbol,
  liveStock,
  isLiveRunning,
  snapshotTimestampIst,
  isPinned,
  onTogglePin,
  onClose,
}) => {
  const [detail, setDetail] = useState<StockDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [angelContract, setAngelContract] = useState<AngelResolvedAtmContract | null>(null);
  const [resolvingAngel, setResolvingAngel] = useState(false);
  const {
    status: angelStatus,
    settings: angelSettings,
    placingKey: angelPlacingKey,
    updateSettings: updateAngelSettings,
    resolveAtmContract,
    triggerOneClickAtmOrder,
    openDrawer: openAngelDrawer,
  } = useAngelOneOrder();
  const [chartTf, setChartTf] = useState<ChartTimeframe>(() => {
    try {
      const saved = localStorage.getItem(CHART_TF_STORAGE_KEY);
      if (
        saved === '1m' ||
        saved === '5m' ||
        saved === '15m' ||
        saved === '1h' ||
        saved === '4h' ||
        saved === '1D'
      ) {
        return saved;
      }
    } catch {
      // Ignore storage read error
    }
    return '15m';
  });

  const handleChangeTf = useCallback((tf: ChartTimeframe) => {
    setChartTf(tf);
    try {
      localStorage.setItem(CHART_TF_STORAGE_KEY, tf);
    } catch {
      // Ignore storage write error
    }
  }, []);

  const fetchDetail = useCallback(
    async (targetSymbol: string, liveRefresh: boolean, showSpinner: boolean) => {
      if (showSpinner) setLoading(true);
      if (liveRefresh) setIsRefreshingLive(true);
      try {
        const url = `/api/market/stock/${encodeURIComponent(targetSymbol)}${
          liveRefresh ? '?live=1' : ''
        }`;
        const r = await fetch(url);
        if (!r.ok) return null;
        const data: StockDetailResponse = await r.json();
        return data;
      } catch {
        return null;
      } finally {
        if (showSpinner) setLoading(false);
        if (liveRefresh) setIsRefreshingLive(false);
      }
    },
    []
  );

  // Initial fast fetch + immediate live candle sync when symbol opens
  useEffect(() => {
    if (!symbol) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    void fetchDetail(symbol, false, true).then((initial) => {
      if (!cancelled && initial) {
        setDetail(initial);
      }
      // Immediately follow up with fresh live 1m/5m/15m/1h/4h/1D bars from NSE
      if (!cancelled && isLiveRunning) {
        void fetchDetail(symbol, true, false).then((fresh) => {
          if (!cancelled && fresh) {
            setDetail(fresh);
          }
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [symbol, fetchDetail, isLiveRunning]);

  // Keep candles streaming live every 5 seconds while user keeps browser on the chart
  useEffect(() => {
    if (!symbol || !isLiveRunning) return;
    let cancelled = false;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void fetchDetail(symbol, true, false).then((fresh) => {
        if (!cancelled && fresh) {
          setDetail(fresh);
        }
      });
    }, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [symbol, isLiveRunning, fetchDetail]);

  // Close drawer with Escape key
  useEffect(() => {
    if (!symbol) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [symbol, onClose]);

  const handleManualRefreshLive = useCallback(() => {
    if (!symbol) return;
    void fetchDetail(symbol, true, false).then((fresh) => {
      if (fresh) setDetail(fresh);
    });
  }, [symbol, fetchDetail]);

  // Prefer freshest SSE stock row so header, option & live candle stay synced every 3s
  const activeStock = liveStock ?? detail?.stock ?? null;

  // Resolve exact Angel One NFO nearest-expiry ATM strike contract whenever drawer symbol/side changes
  const activeOptionSide = activeStock?.option.side ?? activeStock?.side ?? null;
  useEffect(() => {
    if (!symbol || !activeOptionSide) {
      setAngelContract(null);
      setResolvingAngel(false);
      return;
    }
    let cancelled = false;
    setResolvingAngel(true);
    void resolveAtmContract(symbol, activeOptionSide).then((c) => {
      if (!cancelled) {
        setAngelContract(c);
        setResolvingAngel(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [symbol, activeOptionSide, resolveAtmContract]);

  if (!symbol) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[1px]">
      <div
        className={`w-full ${
          expanded ? 'max-w-5xl' : 'max-w-3xl'
        } bg-[#0F172A] border-l border-slate-800 h-full overflow-y-auto flex flex-col transition-[max-width] duration-200`}
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between bg-[#131C2E] sticky top-0 z-30">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display font-bold text-base text-white">{symbol}</h2>
              {activeStock && (
                <>
                  <span className="text-xs font-mono-num text-slate-400">
                    {activeStock.tier} · {activeStock.sector} · Lot {activeStock.lotSize}
                  </span>
                  {activeStock.lateStartSurge && (
                    <span className="text-[10.5px] font-mono-num font-semibold text-amber-300">
                      · LATE-START RVOL SURGE ↑{activeStock.rvolAcceleration.toFixed(1)}x
                    </span>
                  )}
                  {(() => {
                    const flash = getStockFlashSignal(activeStock);
                    if (flash.tier === 'NONE') return null;
                    return (
                      <span
                        title={flash.tooltip}
                        className={`inline-flex items-center gap-1.5 text-[10.5px] font-mono-num font-semibold whitespace-nowrap ${flash.tagClass}`}
                      >
                        <span className="relative flex h-2 w-2 shrink-0">
                          <span
                            className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-85 ${flash.pingClass}`}
                          />
                          <span
                            className={`relative inline-flex rounded-full h-2 w-2 ${flash.dotClass}`}
                          />
                        </span>
                        <span>{flash.shortLabel}</span>
                        {flash.secondaryRsiLabel && (
                          <span className="text-amber-300">· {flash.secondaryRsiLabel}</span>
                        )}
                      </span>
                    );
                  })()}
                </>
              )}
            </div>
            {activeStock && (
              <div className="space-y-0.5 mt-0.5">
                <div className="text-xs font-mono-num text-slate-300">
                  Cash ₹{activeStock.ltp.toFixed(2)} (
                  <span
                    className={
                      activeStock.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }
                  >
                    {activeStock.liveChangePct >= 0 ? '+' : ''}
                    {activeStock.liveChangePct.toFixed(2)}%
                  </span>
                  ) · Open ₹{activeStock.openPrice.toFixed(2)} · H ₹{activeStock.dayHigh.toFixed(2)} ·
                  L ₹{activeStock.dayLow.toFixed(2)} · {activeStock.side} {activeStock.pinchHold}
                </div>
                <div className="text-xs font-mono-num text-slate-300">
                  <span className="text-sky-300 font-semibold">
                    ATM ₹{activeStock.option.strike.toLocaleString('en-IN')} {activeStock.option.side}
                  </span>{' '}
                  · Opt Price{' '}
                  <span className="text-amber-300 font-semibold">
                    ₹{activeStock.option.ltp.toFixed(2)}
                  </span>{' '}
                  · 1-Lot Value{' '}
                  <span className="text-white font-semibold">
                    ₹{(activeStock.option.lotValue ?? Math.round(activeStock.option.ltp * activeStock.lotSize)).toLocaleString('en-IN')}
                  </span>{' '}
                  <span className="text-slate-400">
                    ({activeStock.lotSize} qty · Bid ₹{activeStock.option.bid.toFixed(2)} / Ask ₹{activeStock.option.ask.toFixed(2)})
                  </span>
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onTogglePin(symbol)}
              className={`px-2.5 py-1.5 rounded border text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                isPinned
                  ? 'border-amber-600/70 bg-amber-950/40 text-amber-300'
                  : 'border-slate-700 text-slate-300 hover:border-amber-500/60 hover:text-amber-200'
              }`}
            >
              <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-400/25' : ''}`} />
              <span>{isPinned ? 'Pinned' : 'Pin Watchlist'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close Chart (Esc)"
              className="p-1.5 rounded border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {loading || !detail || !activeStock ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Loading live chart &amp; level study...
          </div>
        ) : (
          <div className="p-5 space-y-5 text-xs">
            {/* Angel One 1-Click ATM Strike Execution Bar */}
            <div className="rounded border border-[#2a2e39] bg-[#131722] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 font-mono-num min-w-0">
                <div className="flex items-center gap-1.5 text-amber-300 font-semibold">
                  <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Angel One ATM</span>
                </div>
                <span className="text-[#2a2e39]">|</span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-white">
                    {angelContract?.tradingsymbol ?? activeStock.option.optionSymbol}
                  </span>
                  <span className="text-[11px] text-[#9598a1]">
                    {resolvingAngel
                      ? 'Resolving NFO token...'
                      : angelContract?.source === 'ANGEL_SCRIP_MASTER'
                      ? `Exp ${angelContract.expiry} · Lot ${angelContract.lotsize}`
                      : `Lot ${activeStock.lotSize}`}
                  </span>
                  {angelContract?.liveOptionLtp && (
                    <span className="text-[11px] text-[#26a69a] font-semibold">
                      Live ₹{angelContract.liveOptionLtp.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono-num">
                {/* Lots Quick Picker */}
                <div className="inline-flex items-center rounded border border-[#2a2e39] bg-[#0d111a] p-0.5 text-[10.5px]">
                  {[1, 2, 5, 10].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => updateAngelSettings({ lots: n })}
                      className={`px-1.5 py-0.5 rounded cursor-pointer ${
                        angelSettings.lots === n
                          ? 'bg-[#2a2e39] text-white font-semibold'
                          : 'text-[#787b86] hover:text-[#d1d4dc]'
                      }`}
                    >
                      {n}L
                    </button>
                  ))}
                </div>

                {/* MIS / NRML Toggle */}
                <button
                  type="button"
                  onClick={() =>
                    updateAngelSettings({
                      productType:
                        angelSettings.productType === 'INTRADAY' ? 'CARRYFORWARD' : 'INTRADAY',
                    })
                  }
                  className="h-7 px-2 rounded border border-[#2a2e39] bg-[#0d111a] text-[10.5px] text-sky-300 hover:border-sky-500/70 cursor-pointer"
                  title="Toggle Intraday (MIS) vs Carryforward (NRML)"
                >
                  {angelSettings.productType === 'INTRADAY' ? 'MIS' : 'NRML'}
                </button>

                {/* MARKET / LIMIT Toggle */}
                <button
                  type="button"
                  onClick={() =>
                    updateAngelSettings({
                      orderType: angelSettings.orderType === 'MARKET' ? 'LIMIT' : 'MARKET',
                    })
                  }
                  className="h-7 px-2 rounded border border-[#2a2e39] bg-[#0d111a] text-[10.5px] text-[#d1d4dc] hover:border-sky-500/70 cursor-pointer"
                  title="Toggle MARKET vs LIMIT order type"
                >
                  {angelSettings.orderType === 'MARKET' ? 'MKT' : 'LMT'}
                </button>

                {/* 1-Click BUY ATM */}
                <button
                  type="button"
                  disabled={angelPlacingKey === `${activeStock.symbol}:${activeStock.option.side}:BUY`}
                  onClick={() =>
                    void triggerOneClickAtmOrder(activeStock, {
                      side: activeStock.option.side,
                      transactionType: 'BUY',
                      strikeOverride: angelContract?.strike,
                    })
                  }
                  className="h-7 px-3 rounded bg-[#26a69a] hover:bg-[#2bbbad] text-white font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {angelPlacingKey === `${activeStock.symbol}:${activeStock.option.side}:BUY` ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Zap className="w-3 h-3" />
                  )}
                  <span>
                    BUY {angelSettings.lots}L {activeStock.option.side}
                  </span>
                </button>

                {/* 1-Click SELL ATM */}
                <button
                  type="button"
                  disabled={angelPlacingKey === `${activeStock.symbol}:${activeStock.option.side}:SELL`}
                  onClick={() =>
                    void triggerOneClickAtmOrder(activeStock, {
                      side: activeStock.option.side,
                      transactionType: 'SELL',
                      strikeOverride: angelContract?.strike,
                    })
                  }
                  className="h-7 px-2.5 rounded border border-[#ef5350]/80 bg-[#ef5350]/15 hover:bg-[#ef5350] text-[#ef5350] hover:text-white font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {angelPlacingKey === `${activeStock.symbol}:${activeStock.option.side}:SELL` ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : null}
                  <span>SELL</span>
                </button>

                <button
                  type="button"
                  onClick={openAngelDrawer}
                  className="h-7 px-2 rounded border border-[#2a2e39] text-[10.5px] text-[#9598a1] hover:text-white cursor-pointer"
                  title="Open Angel One Connection, Settings & Order Book"
                >
                  {angelStatus?.connected
                    ? 'Connected'
                    : angelSettings.dryRun
                    ? 'Dry-Run'
                    : 'Broker'}
                </button>
              </div>
            </div>

            {/* Interactive Live ATM Option-Only Candlestick + Date/Time + ZGL Option Levels Chart */}
            <div
              className={`space-y-2 ${
                activeStock.positionalPriority?.isGoldHighlight
                  ? 'imp-gold-flash border-2 rounded p-2 bg-amber-950/10'
                  : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-display font-semibold text-amber-300">
                    ATM Option Price Chart · ₹{activeStock.option.strike.toLocaleString('en-IN')}{' '}
                    {activeStock.option.side} (ZGL Option Levels Only)
                  </span>
                  {activeStock.positionalPriority?.isGoldHighlight && (
                    <span className="px-2 py-0.5 rounded border border-amber-400/80 bg-amber-500/20 text-amber-200 text-[10px] font-mono-num font-bold">
                      IMP POSITIONAL #{activeStock.positionalPriority.rank} ·{' '}
                      {activeStock.positionalPriority.tierLabel} (
                      {activeStock.positionalPriority.totalScore}/100)
                    </span>
                  )}
                  {(activeStock.firstDetectedAtIst ?? activeStock.positionalPriority?.detectedAtIst) && (
                    <span className="px-2 py-0.5 rounded border border-amber-500/50 bg-amber-950/50 text-amber-200 text-[10px] font-mono-num">
                      DET {activeStock.firstDetectedAtIst ?? activeStock.positionalPriority?.detectedAtIst} IST
                      {activeStock.positionalPriority?.detectedOptionLtp != null && (
                        <>
                          {' '}
                          · Opt ₹{activeStock.positionalPriority.detectedOptionLtp.toFixed(1)}→₹
                          {activeStock.option.ltp.toFixed(1)}
                          {activeStock.positionalPriority.optMoveSinceDetectPct != null && (
                            <span
                              className={
                                activeStock.positionalPriority.optMoveSinceDetectPct >= 0
                                  ? ' text-emerald-300 font-semibold'
                                  : ' text-rose-300 font-semibold'
                              }
                            >
                              {' '}
                              ({activeStock.positionalPriority.optMoveSinceDetectPct >= 0 ? '+' : ''}
                              {activeStock.positionalPriority.optMoveSinceDetectPct.toFixed(1)}%)
                            </span>
                          )}
                        </>
                      )}
                    </span>
                  )}
                  <span className="text-[11px] font-mono-num text-slate-400">
                    {detail.sessionInfo.exchange} {detail.sessionInfo.tfSummaries[chartTf].label} ·{' '}
                    {detail.sessionInfo.activeSessionDateLabel}
                  </span>
                </div>
                <span className="text-[11px] font-mono-num text-slate-400">
                  <span className="text-amber-400">EMA9</span> ·{' '}
                  <span className="text-violet-400">EMA21</span> ·{' '}
                  <span className="text-cyan-300">VWAP</span> ·{' '}
                  <span className="text-[#E6FF00]">ZGL Opt</span>
                </span>
              </div>

              <InteractiveCandlestickChart
                symbol={symbol}
                bars={detail.candlesByTf[chartTf] ?? detail.candlesByTf['15m']}
                optionBars={detail.optionCandlesByTf?.[chartTf] ?? detail.optionCandlesByTf?.['15m'] ?? []}
                optionContract={activeStock.option}
                lotSize={activeStock.lotSize}
                timeframe={chartTf}
                onChangeTimeframe={handleChangeTf}
                sessionInfo={detail.sessionInfo}
                levels={detail.allLevels}
                cashTarget={activeStock.cashTarget}
                targetSource={activeStock.targetSource}
                nextCashTarget={activeStock.nextCashTarget}
                nextTargetSource={activeStock.nextTargetSource}
                liveLtp={activeStock.ltp}
                liveDayHigh={activeStock.dayHigh}
                liveDayLow={activeStock.dayLow}
                liveChangePct={activeStock.liveChangePct}
                isLiveRunning={isLiveRunning}
                lastSyncedIst={activeStock.lastTickIst || snapshotTimestampIst}
                isRefreshingLive={isRefreshingLive}
                onManualRefreshLive={handleManualRefreshLive}
                expanded={expanded}
                onToggleExpanded={() => setExpanded((v) => !v)}
                positionalDetectedAtMs={activeStock.positionalPriority?.detectedAtMs ?? null}
                positionalDetectedAtIst={
                  activeStock.firstDetectedAtIst ?? activeStock.positionalPriority?.detectedAtIst ?? null
                }
                positionalDetectedOptionLtp={
                  activeStock.positionalPriority?.detectedOptionLtp ?? null
                }
              />
            </div>

            {/* Increasing RVOL & Late-Start Surge Telemetry Strip */}
            <div className="bg-[#0B1120] border border-slate-800 rounded px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 font-mono-num">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase tracking-wide">RVOL Trend</div>
                  <div
                    className={`text-xs font-semibold ${
                      activeStock.lateStartSurge
                        ? 'text-amber-300'
                        : activeStock.rvolTrend === 'SURGING'
                        ? 'text-emerald-400'
                        : activeStock.rvolTrend === 'RISING'
                        ? 'text-sky-300'
                        : activeStock.rvolTrend === 'FADING'
                        ? 'text-rose-400'
                        : 'text-slate-300'
                    }`}
                  >
                    {activeStock.lateStartSurge ? 'LATE-START SURGE' : activeStock.rvolTrend}
                  </div>
                </div>
                <div className="border-l border-slate-800 pl-3.5">
                  <div className="text-[10px] text-slate-400 uppercase tracking-wide">5m Vol Accel</div>
                  <div className="text-xs font-semibold text-slate-100">
                    {activeStock.rvolAcceleration.toFixed(2)}x{' '}
                    <span className="text-[10.5px] font-normal text-slate-400">
                      ({activeStock.rvolRisingBars} rising bars)
                    </span>
                  </div>
                </div>
                <div className="border-l border-slate-800 pl-3.5">
                  <div className="text-[10px] text-slate-400 uppercase tracking-wide">TM-RVOL20 / Δ</div>
                  <div className="text-xs text-slate-200">
                    {activeStock.rvolTm20 !== null ? `${activeStock.rvolTm20.toFixed(2)}x` : 'N/A'}{' '}
                    <span
                      className={
                        activeStock.rvolDelta > 0
                          ? 'text-emerald-400'
                          : activeStock.rvolDelta < 0
                          ? 'text-rose-400'
                          : 'text-slate-400'
                      }
                    >
                      ({activeStock.rvolDelta >= 0 ? '+' : ''}
                      {activeStock.rvolDelta.toFixed(2)}x)
                    </span>
                  </div>
                </div>
                <div className="border-l border-slate-800 pl-3.5">
                  <div className="text-[10px] text-slate-400 uppercase tracking-wide">Gap → Live</div>
                  <div className="text-xs text-slate-200">
                    {activeStock.gapPct >= 0 ? '+' : ''}
                    {activeStock.gapPct.toFixed(2)}% →{' '}
                    <span
                      className={
                        activeStock.liveChangePct >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'
                      }
                    >
                      {activeStock.liveChangePct >= 0 ? '+' : ''}
                      {activeStock.liveChangePct.toFixed(2)}%
                    </span>
                  </div>
                </div>
              </div>
              <div className="text-[11px] font-mono-num text-slate-400">
                {activeStock.rvolSurgeNote}
              </div>
            </div>

            {/* Level Guy Cash Room + Frozen Option Study */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-semibold text-slate-100">
                    Dynamic Level Guy Cash Room
                  </span>
                  <span
                    className={`font-mono-num text-[10.5px] font-semibold ${
                      activeStock.roomAlertStage === 'NEXT_LEVEL_ROLLOVER'
                        ? 'text-cyan-300'
                        : activeStock.roomAlertStage === 'EARLY_ENTRY'
                        ? 'text-emerald-400'
                        : activeStock.roomAlertStage === 'APPROACHING_TARGET' ||
                          activeStock.roomAlertStage === 'PULLBACK_RETEST'
                        ? 'text-amber-300'
                        : 'text-slate-400'
                    }`}
                  >
                    {activeStock.roomAlertStage === 'NEXT_LEVEL_ROLLOVER'
                      ? 'ROLLED → NEXT'
                      : activeStock.roomAlertStage === 'EARLY_ENTRY'
                      ? 'EARLY ROOM'
                      : activeStock.roomAlertStage === 'APPROACHING_TARGET'
                      ? 'APPROACHING'
                      : activeStock.roomAlertStage === 'PULLBACK_RETEST'
                      ? 'RETRACE / WAIT'
                      : activeStock.roomAlertStage === 'FINAL_TARGET_TOUCHED'
                      ? 'FINAL CLEARED'
                      : 'THIN / NONE'}
                  </span>
                </div>
                <LevelGuyZoneProgress
                  stock={activeStock}
                  bars5m={detail.candlesByTf['5m'] ?? []}
                  bars1m={detail.candlesByTf['1m'] ?? []}
                  isLiveRunning={isLiveRunning}
                />
                <div className="space-y-1 font-mono-num">
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      Active Target ({activeStock.targetSource ?? 'NONE'})
                    </span>
                    <span className="text-slate-100 font-semibold">
                      {activeStock.cashTarget ? `₹${activeStock.cashTarget.toFixed(2)}` : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Remaining Room</span>
                    <span
                      className={
                        activeStock.roomStatus === 'ROOM_AVAILABLE'
                          ? 'text-emerald-400 font-semibold'
                          : 'text-slate-400'
                      }
                    >
                      {activeStock.liveRoomPoints !== null && activeStock.roomStatus === 'ROOM_AVAILABLE'
                        ? `+${activeStock.liveRoomPoints.toFixed(2)} pts (${activeStock.liveRoomPct?.toFixed(2)}%) · ${Math.max(
                            0,
                            100 - (activeStock.roomConsumedPct ?? 0)
                          )}% left`
                        : activeStock.roomStatus === 'TARGET_TOUCHED'
                        ? 'Final level cleared'
                        : '—'}
                    </span>
                  </div>
                  {activeStock.clearedLevelPrice !== null && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Cleared Level</span>
                      <span className="text-cyan-300">
                        {activeStock.clearedLevelSource} ₹{activeStock.clearedLevelPrice.toFixed(2)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-400">Next Level Beyond</span>
                    <span className="text-sky-300">
                      {activeStock.nextCashTarget !== null
                        ? `${activeStock.nextTargetSource} ₹${activeStock.nextCashTarget.toFixed(
                            2
                          )} (+${activeStock.nextRoomPoints?.toFixed(1)}pt)`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Leg Span / Min Rule</span>
                    <span className="text-slate-300">
                      {activeStock.initialRoomPoints !== null
                        ? `${activeStock.initialRoomPoints.toFixed(1)} pts`
                        : '—'}{' '}
                      / min {activeStock.minRoomRequired} pts
                    </span>
                  </div>
                  <div className="pt-1 text-[10.5px] text-slate-400 border-t border-slate-800/80">
                    {activeStock.roomNote}
                  </div>
                </div>
              </div>

              <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2">
                <div className="font-display font-semibold text-slate-100">
                  Frozen ATM Option Study
                </div>
                <div className="space-y-1 font-mono-num">
                  <div className="flex justify-between">
                    <span className="text-slate-400">ATM Strike</span>
                    <span className="text-sky-300 font-semibold">
                      ₹{activeStock.option.strike.toLocaleString('en-IN')} {activeStock.option.side}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">ATM Option Price (LTP)</span>
                    <span className="text-amber-300 font-semibold">
                      ₹{activeStock.option.ltp.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      1-Lot Option Value ({activeStock.lotSize} qty)
                    </span>
                    <span className="text-white font-semibold">
                      ₹{(activeStock.option.lotValue ?? Math.round(activeStock.option.ltp * activeStock.lotSize)).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Contract</span>
                    <span className="text-slate-100">{activeStock.option.optionSymbol}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">First → Live LTP</span>
                    <span className="text-slate-200">
                      ₹{activeStock.option.firstLtp.toFixed(2)} → ₹{activeStock.option.ltp.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Bid / Ask</span>
                    <span className="text-slate-200">
                      ₹{activeStock.option.bid.toFixed(2)} / ₹{activeStock.option.ask.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Spread · IV%</span>
                    <span className="text-slate-300">
                      {activeStock.option.spreadBps} bps · {activeStock.option.ivPct}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Hyp. 1-Lot P&amp;L (LTP)</span>
                    <span
                      className={
                        activeStock.option.hypotheticalPnlLtp >= 0
                          ? 'text-emerald-400 font-semibold'
                          : 'text-rose-400 font-semibold'
                      }
                    >
                      {activeStock.option.hypotheticalPnlLtp >= 0 ? '+' : ''}₹
                      {activeStock.option.hypotheticalPnlLtp.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Hypothetical +Rs 2,000 / 3,000 / 4,000 Milestones */}
            <div className="bg-[#0B1120] border border-slate-800 rounded p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="font-display font-semibold text-slate-100">
                  Hypothetical Per-Lot Milestones (Lot {activeStock.lotSize})
                </span>
                <span className="text-[10px] text-slate-400">
                  Research figures · excludes fees &amp; slippage
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono-num text-center">
                {[
                  {
                    label: '+₹2,000',
                    ltpReq: activeStock.option.milestone2kLtp,
                    bidReq: activeStock.option.milestone2kBid,
                    hitLtp: activeStock.option.reached2kLtp,
                    hitBid: activeStock.option.reached2kBid,
                  },
                  {
                    label: '+₹3,000',
                    ltpReq: activeStock.option.milestone3kLtp,
                    bidReq: activeStock.option.milestone3kBid,
                    hitLtp: activeStock.option.reached3kLtp,
                    hitBid: activeStock.option.reached3kBid,
                  },
                  {
                    label: '+₹4,000',
                    ltpReq: activeStock.option.milestone4kLtp,
                    bidReq: activeStock.option.milestone4kBid,
                    hitLtp: activeStock.option.reached4kLtp,
                    hitBid: activeStock.option.reached4kBid,
                  },
                ].map((m) => (
                  <div
                    key={m.label}
                    className={`p-2 rounded border ${
                      m.hitLtp
                        ? 'border-emerald-700/60 bg-emerald-950/30'
                        : 'border-slate-800 bg-[#0F172A]'
                    }`}
                  >
                    <div className="font-semibold text-slate-100">{m.label}</div>
                    <div className="text-[11px] text-slate-300 mt-1">
                      LTP ₹{m.ltpReq.toFixed(1)} {m.hitLtp ? '✓' : ''}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      BID ₹{m.bidReq.toFixed(1)} {m.hitBid ? '✓' : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* MTF RSI & Moving Average Crossovers */}
            <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-display font-semibold text-slate-100">
                  MTF RSI Matrix &amp; Moving Averages
                </span>
                <span className="font-mono-num text-slate-400">
                  5s RSI(25): {activeStock.rsi25_5s}
                </span>
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 text-center font-mono-num">
                {ALL_TFS.map((tf) => {
                  const item = activeStock.mtfRsi[tf];
                  return (
                    <div
                      key={tf}
                      className="p-2 rounded border border-slate-800 bg-[#0F172A]"
                    >
                      <div className="text-[10px] text-slate-400">{tf}</div>
                      <div
                        className={`text-sm font-semibold mt-0.5 ${
                          item.rsi14 >= 60
                            ? 'text-emerald-400'
                            : item.rsi14 <= 40
                            ? 'text-rose-400'
                            : 'text-slate-200'
                        }`}
                      >
                        {item.rsi14.toFixed(0)}
                      </div>
                      <div className="text-[9px] text-slate-500">
                        SMA {item.rsiSma.toFixed(0)}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono-num">
                {activeStock.maCrossovers.map((m) => (
                  <div
                    key={m.pair}
                    className="p-2 rounded border border-slate-800 bg-[#0F172A] flex items-center justify-between"
                  >
                    <div>
                      <div className="text-slate-200 font-medium">{m.pair}</div>
                      <div className="text-[10px] text-slate-500">{m.timeframe}</div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold ${
                        m.type.includes('BULL')
                          ? 'text-emerald-400'
                          : m.type.includes('BEAR')
                          ? 'text-rose-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {m.type.replace('_', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 10-Candle MTF RSI > 70 & Positional Breakout */}
            <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-display font-semibold text-slate-100">
                  Positional Breakout &amp; 10-Candle RSI &gt; 70
                </span>
                <span
                  className={`font-mono-num text-[11px] font-semibold ${
                    activeStock.positionalBreakoutConfirmed
                      ? 'text-emerald-400'
                      : activeStock.positionalBreakoutType !== 'NONE'
                      ? 'text-sky-300'
                      : 'text-slate-400'
                  }`}
                >
                  {activeStock.positionalBreakoutConfirmed ? 'CONFIRMED' : activeStock.positionalBreakoutType}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num text-slate-300">
                <span>Signal: {activeStock.positionalBreakoutLabel}</span>
                <span className="text-slate-400">
                  20D Range: ₹{activeStock.low20d.toFixed(1)}–₹{activeStock.high20d.toFixed(1)}
                </span>
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 text-center font-mono-num">
                {(['1m', '5m', '15m', '1h', '4h', '1D', '1W'] as const).map((tf) => {
                  const cnt = activeStock.mtfRsi[tf].candlesGt70Last10;
                  return (
                    <div
                      key={tf}
                      className={`p-2 rounded border ${
                        cnt === 10
                          ? 'border-emerald-700/60 bg-emerald-950/30 text-emerald-300'
                          : cnt >= 5
                          ? 'border-sky-800/60 bg-sky-950/30 text-sky-300'
                          : 'border-slate-800 bg-[#0F172A] text-slate-300'
                      }`}
                    >
                      <div className="text-[10px] text-slate-400">{tf} RSI&gt;70</div>
                      <div className="text-sm font-semibold mt-0.5">{cnt}/10</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 5-Day NSE Institutional History (OI Δ% & Delivery %) */}
            <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display font-semibold text-slate-100">
                  5-Day NSE OI &amp; Delivery % History
                </span>
                <span className="font-mono-num text-[11px] text-slate-300">
                  5D OI Δ:{' '}
                  <span
                    className={
                      (activeStock.oiChange5dPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }
                  >
                    {activeStock.oiChange5dPct !== null
                      ? `${activeStock.oiChange5dPct >= 0 ? '+' : ''}${activeStock.oiChange5dPct.toFixed(1)}%`
                      : '—'}
                  </span>
                  {' · '}5D Avg Deliv:{' '}
                  <span className="text-amber-300">
                    {activeStock.delivery5dAvgPct !== null
                      ? `${activeStock.delivery5dAvgPct.toFixed(1)}%`
                      : '—'}
                  </span>
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono-num text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-1.5 pr-2">Date</th>
                      <th className="py-1.5 px-2 text-right">Close</th>
                      <th className="py-1.5 px-2 text-right">% Chg</th>
                      <th className="py-1.5 px-2 text-right">RVOL</th>
                      <th className="py-1.5 px-2 text-right">Combined OI</th>
                      <th className="py-1.5 px-2 text-right">OI Δ%</th>
                      <th className="py-1.5 pl-2 text-right">Deliv %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {activeStock.fiveDayHistory.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-4 text-center text-slate-500">
                          Waiting for 5-day NSE archive sync...
                        </td>
                      </tr>
                    ) : (
                      activeStock.fiveDayHistory.map((day) => (
                        <tr key={day.date}>
                          <td className="py-1.5 pr-2 text-slate-200">{day.date}</td>
                          <td className="py-1.5 px-2 text-right text-slate-200">
                            ₹{day.close.toFixed(2)}
                          </td>
                          <td
                            className={`py-1.5 px-2 text-right ${
                              day.changePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {day.changePct >= 0 ? '+' : ''}
                            {day.changePct.toFixed(2)}%
                          </td>
                          <td className="py-1.5 px-2 text-right text-slate-300">
                            {day.rvol.toFixed(2)}x
                          </td>
                          <td className="py-1.5 px-2 text-right text-slate-300">
                            {day.oi !== null ? day.oi.toLocaleString('en-IN') : '—'}
                          </td>
                          <td
                            className={`py-1.5 px-2 text-right ${
                              (day.oiChangePct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {day.oiChangePct !== null
                              ? `${day.oiChangePct >= 0 ? '+' : ''}${day.oiChangePct.toFixed(2)}%`
                              : '—'}
                          </td>
                          <td className="py-1.5 pl-2 text-right text-amber-300">
                            {day.deliveryPct !== null ? `${day.deliveryPct.toFixed(1)}%` : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
