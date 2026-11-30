import {
  BellRing,
  CheckCheck,
  CheckCircle2,
  Clock,
  Download,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  BreakoutAlert,
  Side,
  StockAnalyticsRow,
  StrictAlertEngineConfig,
  StrictTriggerMode,
} from '../types/market.js';
import { useStockHover } from './StockHoverChart.js';
import { describeStrictAlertWindow, speakAlertCallout } from '../utils/sound.js';

interface StrictConfluencePanelProps {
  stocks: StockAnalyticsRow[];
  alerts: BreakoutAlert[];
  strictAlertConfig: StrictAlertEngineConfig;
  onUpdateStrictAlertConfig: (next: Partial<StrictAlertEngineConfig>) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onMarkAllRead: () => void;
  onExportAlerts: () => void;
  onSelectStock: (symbol: string) => void;
}

function CheckCell({
  ok,
  value,
  sub,
}: {
  ok: boolean;
  value: string;
  sub?: string;
}) {
  return (
    <td className="py-2 px-2 text-right font-mono-num">
      <div
        className={`inline-flex items-center justify-end gap-1 ${
          ok ? 'text-emerald-400 font-semibold' : 'text-slate-500'
        }`}
      >
        {ok ? (
          <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
        ) : (
          <XCircle className="w-3 h-3 text-slate-600 shrink-0" />
        )}
        <span>{value}</span>
      </div>
      {sub && <div className="text-[9.5px] text-slate-500">{sub}</div>}
    </td>
  );
}

const TRIGGER_MODE_OPTIONS: Array<{ id: StrictTriggerMode; label: string; tip: string }> = [
  {
    id: 'EITHER_OR_BOTH',
    label: '5m OR 1m OR Both',
    tip: 'Alert on 5m (8/8c), 1m (10/10c), AND upgraded alert when BOTH align',
  },
  {
    id: 'BOTH_ONLY',
    label: '5m + 1m Both Only',
    tip: 'Alert only when BOTH 5m (8/8c) and 1m (10/10c) align together',
  },
  {
    id: 'M5_ONLY',
    label: '5m (8c) Only',
    tip: 'Alert when 5m hits 8/8 sustained candles',
  },
  {
    id: 'M1_ONLY',
    label: '1m (10c) Only',
    tip: 'Alert when 1m hits 10/10 sustained candles',
  },
];

export const StrictConfluencePanel: React.FC<StrictConfluencePanelProps> = ({
  stocks,
  alerts,
  strictAlertConfig,
  onUpdateStrictAlertConfig,
  soundEnabled,
  onToggleSound,
  onMarkAllRead,
  onExportAlerts,
  onSelectStock,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [sideFilter, setSideFilter] = useState<'ALL' | Side>('ALL');

  const strictAlerts = useMemo(
    () =>
      alerts.filter(
        (a) =>
          a.category === 'STRICT_CONFLUENCE' &&
          (sideFilter === 'ALL' || a.side === sideFilter)
      ),
    [alerts, sideFilter]
  );

  // 1. Live Triggered (Held in background + 5m 8/8c, 1m 10/10c, or Both aligned)
  const liveTriggered = useMemo(() => {
    return stocks
      .filter((s) => {
        const sc = s.strictConfluence;
        if (!sc?.alignedSide) return false;
        return sideFilter === 'ALL' || sc.alignedSide === sideFilter;
      })
      .sort((a, b) => {
        const ba = a.strictConfluence?.activeTriggerState === 'BOTH_5M_1M' ? 2 : 1;
        const bb = b.strictConfluence?.activeTriggerState === 'BOTH_5M_1M' ? 2 : 1;
        if (bb !== ba) return bb - ba;
        return (b.rvolTm20 ?? 0) - (a.rvolTm20 ?? 0);
      });
  }, [stocks, sideFilter]);

  // 2. Background Held Pool (All 6 Positional Core checks + Adjustable RVOL/Shares met, silently watching 5m 8c & 1m 10c)
  const backgroundHeldPool = useMemo(() => {
    return stocks
      .filter((s) => {
        const sc = s.strictConfluence;
        if (!sc?.heldSide || sc.alignedSide) return false;
        return sideFilter === 'ALL' || sc.heldSide === sideFilter;
      })
      .sort((a, b) => {
        const sa = a.strictConfluence!;
        const sb = b.strictConfluence!;
        const progA =
          sa.heldSide === 'CE'
            ? sa.m5CandlesGt70Of8 / 8 + sa.m1CandlesGt70Of10 / 10
            : sa.m5CandlesLt30Of8 / 8 + sa.m1CandlesLt30Of10 / 10;
        const progB =
          sb.heldSide === 'CE'
            ? sb.m5CandlesGt70Of8 / 8 + sb.m1CandlesGt70Of10 / 10
            : sb.m5CandlesLt30Of8 / 8 + sb.m1CandlesLt30Of10 / 10;
        if (progB !== progA) return progB - progA;
        return (b.rvolTm20 ?? 0) - (a.rvolTm20 ?? 0);
      });
  }, [stocks, sideFilter]);

  // 3. Near-Hold Positional Watchlist (Daily 4/4 Core + Participation met, or 5/6 Core, 1 check away from Background Held Pool)
  const nearHoldWatchlist = useMemo(() => {
    return stocks
      .filter((s) => {
        const sc = s.strictConfluence;
        if (!sc || sc.heldSide || !sc.participationOk) return false;
        const bestSide: Side | null = sc.ceDailyCoreOk
          ? 'CE'
          : sc.peDailyCoreOk
          ? 'PE'
          : sc.ceCoreScore >= 5
          ? 'CE'
          : sc.peCoreScore >= 5
          ? 'PE'
          : null;
        if (!bestSide) return false;
        return sideFilter === 'ALL' || bestSide === sideFilter;
      })
      .sort((a, b) => {
        const sa = a.strictConfluence!;
        const sb = b.strictConfluence!;
        const maxA = Math.max(sa.ceCoreScore, sa.peCoreScore);
        const maxB = Math.max(sb.ceCoreScore, sb.peCoreScore);
        if (maxB !== maxA) return maxB - maxA;
        return (b.rvolTm20 ?? 0) - (a.rvolTm20 ?? 0);
      })
      .slice(0, 20);
  }, [stocks, sideFilter]);

  const unreadCount = strictAlerts.filter((a) => !a.read).length;

  const renderTable = (
    rows: StockAnalyticsRow[],
    mode: 'TRIGGERED' | 'HELD' | 'NEAR'
  ) => {
    if (rows.length === 0) {
      return (
        <div className="px-4 py-6 text-center text-xs text-slate-400">
          {mode === 'TRIGGERED'
            ? 'No background-held stocks have hit 5m (8/8c) or 1m (10/10c) right now. The engine is monitoring in the background and will alert automatically.'
            : mode === 'HELD'
            ? 'No stocks currently pass all 6 Positional Core checks (SMA20, SMA200, ST(7,3), Daily RSI(6), 1H RSI(5), 1H Opt RSI(10)) with your RVOL & Shares filter.'
            : 'No stocks currently at 4/6–5/6 Positional Core with active RVOL & Shares participation.'}
        </div>
      );
    }

    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
              <th className="py-2 px-3">Stock · Side</th>
              <th className="py-2 px-2 text-right">LTP · RVOL/Sh</th>
              <th className="py-2 px-2 text-right">SMA 20</th>
              <th className="py-2 px-2 text-right">SMA 200</th>
              <th className="py-2 px-2 text-right">ST (7,3)</th>
              <th className="py-2 px-2 text-right">1D RSI(6)</th>
              <th className="py-2 px-2 text-right">1H RSI(5)</th>
              <th className="py-2 px-2 text-right">1H Opt R(10)</th>
              <th className="py-2 px-2 text-right">5m (8c)</th>
              <th className="py-2 px-2 text-right">1m (10c)</th>
              <th className="py-2 px-3 text-right">ATM Option · Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((s) => {
              const sc = s.strictConfluence!;
              const evalSide: Side =
                sc.alignedSide ??
                sc.heldSide ??
                (sc.ceCoreScore >= sc.peCoreScore ? 'CE' : 'PE');
              const isCe = evalSide === 'CE';
              const coreScore = isCe ? sc.ceCoreScore : sc.peCoreScore;
              const optRsi = isCe ? sc.rsi10_1hOptCe : sc.rsi10_1hOptPe;
              const m5Count = isCe ? sc.m5CandlesGt70Of8 : sc.m5CandlesLt30Of8;
              const m1Count = isCe ? sc.m1CandlesGt70Of10 : sc.m1CandlesLt30Of10;
              const trig = isCe ? sc.ceTriggerState : sc.peTriggerState;
              const checks = isCe
                ? {
                    sma20: sc.ceChecks.aboveSma20,
                    sma200: sc.ceChecks.aboveSma200,
                    st: sc.ceChecks.aboveSupertrend,
                    d1: sc.ceChecks.dailyRsi6Gt70,
                    h1: sc.ceChecks.h1Rsi5Gt70,
                    h1Opt: sc.ceChecks.h1OptRsi10Gt70,
                    m5: sc.ceChecks.m5_8CandlesGt70,
                    m1: sc.ceChecks.m1_10CandlesGt70,
                  }
                : {
                    sma20: sc.peChecks.belowSma20,
                    sma200: sc.peChecks.belowSma200,
                    st: sc.peChecks.belowSupertrend,
                    d1: sc.peChecks.dailyRsi6Lt30,
                    h1: sc.peChecks.h1Rsi5Lt30,
                    h1Opt: sc.peChecks.h1OptRsi10Gt70,
                    m5: sc.peChecks.m5_8CandlesLt30,
                    m1: sc.peChecks.m1_10CandlesLt30,
                  };

              return (
                <tr
                  key={`${s.symbol}-${evalSide}`}
                  {...getHoverProps(s.symbol)}
                  onClick={() => {
                    dismissHover();
                    onSelectStock(s.symbol);
                  }}
                  className="hover:bg-slate-800/45 transition-colors cursor-pointer"
                >
                  <td className="py-2 px-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-slate-100">{s.symbol}</span>
                      <span
                        className={`font-mono-num text-[10.5px] font-semibold ${
                          isCe ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {evalSide}
                      </span>
                      {trig === 'BOTH_5M_1M' && sc.heldSide ? (
                        <span className="font-mono-num text-[10px] text-emerald-300 font-semibold">
                          · 5m+1m BOTH
                        </span>
                      ) : trig === 'M5_8C' && sc.heldSide ? (
                        <span className="font-mono-num text-[10px] text-sky-300 font-semibold">
                          · 5m 8/8c
                        </span>
                      ) : trig === 'M1_10C' && sc.heldSide ? (
                        <span className="font-mono-num text-[10px] text-amber-300 font-semibold">
                          · 1m 10/10c
                        </span>
                      ) : sc.heldSide ? (
                        <span className="font-mono-num text-[10px] text-cyan-300 font-semibold">
                          · HELD
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono-num">
                      {s.tier} · {s.sector}
                      {sc.heldSinceIst ? ` · Held ${sc.heldSinceIst}` : ''}
                    </div>
                  </td>

                  <td className="py-2 px-2 text-right font-mono-num">
                    <div className="text-slate-100 font-semibold">₹{s.ltp.toFixed(1)}</div>
                    <div
                      className={`text-[10px] ${
                        s.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {s.liveChangePct >= 0 ? '+' : ''}
                      {s.liveChangePct.toFixed(2)}%
                    </div>
                    <div
                      className={`text-[9.5px] ${
                        sc.participationOk ? 'text-sky-300' : 'text-slate-500'
                      }`}
                    >
                      {(s.rvolTm20 ?? s.vol60Burst).toFixed(1)}x · {Math.round(s.cashShares / 1000)}k
                    </div>
                  </td>

                  <CheckCell ok={checks.sma20} value={`₹${sc.sma20Daily.toFixed(0)}`} />
                  <CheckCell ok={checks.sma200} value={`₹${sc.sma200Daily.toFixed(0)}`} />
                  <CheckCell
                    ok={checks.st}
                    value={`₹${sc.supertrend73.toFixed(0)}`}
                    sub={sc.supertrendDir}
                  />
                  <CheckCell ok={checks.d1} value={sc.rsi6Daily.toFixed(1)} />
                  <CheckCell ok={checks.h1} value={sc.rsi5_1h.toFixed(1)} />
                  <CheckCell ok={checks.h1Opt} value={optRsi.toFixed(1)} sub={`${evalSide} Opt`} />
                  <CheckCell
                    ok={checks.m5}
                    value={`${m5Count}/8c`}
                    sub={`R9 ${sc.rsi9_5m.toFixed(0)}`}
                  />
                  <CheckCell
                    ok={checks.m1}
                    value={`${m1Count}/10c`}
                    sub={`R14 ${sc.rsi14_1m.toFixed(0)}`}
                  />

                  <td className="py-2 px-3 text-right font-mono-num">
                    <div className="text-sky-300 font-semibold">
                      ₹{s.option.strike} {s.option.side} @ ₹{s.option.ltp.toFixed(1)}
                    </div>
                    <div
                      className={`text-[10px] font-semibold ${
                        sc.alignedSide
                          ? 'text-emerald-400'
                          : sc.heldSide
                          ? 'text-cyan-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {sc.alignedSide
                        ? trig === 'BOTH_5M_1M'
                          ? 'ALERT · 5m & 1m'
                          : trig === 'M5_8C'
                          ? 'ALERT · 5m (8c)'
                          : 'ALERT · 1m (10c)'
                        : sc.heldSide
                        ? '6/6 Core · Watching'
                        : `${coreScore}/6 Core`}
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
    <div className="space-y-4">
      {/* Rule Header + Adjustable Participation & Trigger Controls */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3.5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-emerald-400 shrink-0" />
              <h2 className="font-display font-semibold text-sm text-slate-100">
                Background Positional Holding &amp; 5m (8c) / 1m (10c) Alert Engine
              </h2>
            </div>
            <div className="text-[11px] font-mono-num text-slate-300 space-y-0.5">
              <div>
                <span className="text-emerald-400 font-semibold">CE Core (6/6 Held):</span> Price
                &gt; SMA20, SMA200, ST(7,3) BULL ·{' '}
                <span className="text-slate-100">Daily RSI(6) &gt; 70</span> ·{' '}
                <span className="text-slate-100">1H RSI(5) &gt; 70</span> ·{' '}
                <span className="text-sky-300">1H CE Option RSI(10) &gt; 70</span>
              </div>
              <div>
                <span className="text-rose-400 font-semibold">PE Reflection (6/6 Held):</span> Price
                &lt; SMA20, SMA200, ST(7,3) BEAR ·{' '}
                <span className="text-slate-100">Daily RSI(6) &lt; 30</span> ·{' '}
                <span className="text-slate-100">1H RSI(5) &lt; 30</span> ·{' '}
                <span className="text-sky-300">1H PE Option RSI(10) &gt; 70</span>
              </div>
              <div className="text-amber-300">
                <span className="font-semibold">Live Trigger on Held Stocks:</span> 5m (8/8 candles)
                OR 1m (10/10 candles) OR 5m + 1m Both Aligned · All other noisy alerts stopped
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 font-mono-num text-[11px]">
              {(['ALL', 'CE', 'PE'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSideFilter(s)}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    sideFilter === s
                      ? s === 'CE'
                        ? 'bg-emerald-800 text-emerald-100 font-semibold'
                        : s === 'PE'
                        ? 'bg-rose-800 text-rose-100 font-semibold'
                        : 'bg-sky-700 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s === 'ALL' ? 'CE + PE' : s}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onToggleSound}
              title="Speaks Window, Stock, CE/PE side, and IST Time (no buzzer)"
              className={`h-8 px-2.5 rounded border text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                soundEnabled
                  ? 'border-emerald-700/70 bg-emerald-950/40 text-emerald-200 font-medium'
                  : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{soundEnabled ? 'Voice Alerts ON' : 'Voice Alerts OFF'}</span>
            </button>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="h-8 px-2.5 rounded border border-slate-700 bg-[#0B1120] hover:border-slate-600 text-xs text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                <span>Mark {unreadCount} Read</span>
              </button>
            )}

            <button
              type="button"
              onClick={onExportAlerts}
              className="h-8 px-2.5 rounded border border-slate-700 bg-[#0B1120] hover:border-slate-600 text-xs text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Adjustable RVOL, Cash Shares, and 5m/1m Trigger Mode Bar (Live Server-Side) */}
        <div className="pt-2.5 border-t border-slate-800/80 grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
          {/* Adjustable RVOL */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-3 h-3 text-sky-400" />
                <span>Min RVOL Filter</span>
              </span>
              <span className="font-mono-num text-sky-300 font-semibold">
                {strictAlertConfig.minRvol.toFixed(1)}x
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {[0, 0.8, 1.0, 1.2, 1.5, 2.0].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => onUpdateStrictAlertConfig({ minRvol: v })}
                  className={`flex-1 py-1 rounded text-[10.5px] font-mono-num border cursor-pointer ${
                    Math.abs(strictAlertConfig.minRvol - v) < 0.05
                      ? 'border-sky-600 bg-sky-950/60 text-sky-200 font-semibold'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {v === 0 ? 'Any' : `${v}x`}
                </button>
              ))}
              <input
                type="number"
                step="0.1"
                min="0"
                max="20"
                value={strictAlertConfig.minRvol}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  onUpdateStrictAlertConfig({
                    minRvol: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-14 h-7 px-1.5 bg-[#0F172A] border border-slate-700 rounded font-mono-num text-slate-100 text-right text-[11px]"
              />
            </div>
          </div>

          {/* Adjustable Cash Shares */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">Min Cash Shares Filter</span>
              <span className="font-mono-num text-sky-300 font-semibold">
                {strictAlertConfig.minCashShares.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {[0, 25000, 50000, 100000, 250000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => onUpdateStrictAlertConfig({ minCashShares: v })}
                  className={`flex-1 py-1 rounded text-[10.5px] font-mono-num border cursor-pointer ${
                    strictAlertConfig.minCashShares === v
                      ? 'border-sky-600 bg-sky-950/60 text-sky-200 font-semibold'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {v === 0 ? 'Any' : `${v / 1000}k`}
                </button>
              ))}
              <input
                type="number"
                step="10000"
                min="0"
                value={strictAlertConfig.minCashShares}
                onFocus={(e) => e.target.select()}
                onChange={(e) =>
                  onUpdateStrictAlertConfig({
                    minCashShares: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-20 h-7 px-1.5 bg-[#0F172A] border border-slate-700 rounded font-mono-num text-slate-100 text-right text-[11px]"
              />
            </div>
          </div>

          {/* 5m / 1m Alert Trigger Mode */}
          <div className="bg-[#0B1120] border border-slate-800 rounded p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-medium">Alert Trigger Mode (on Held Stocks)</span>
              <span className="font-mono-num text-emerald-400 text-[10px]">Background Active</span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {TRIGGER_MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.tip}
                  onClick={() => onUpdateStrictAlertConfig({ triggerMode: opt.id })}
                  className={`py-1 px-2 rounded text-[10.5px] font-mono-num border cursor-pointer truncate ${
                    strictAlertConfig.triggerMode === opt.id
                      ? 'border-emerald-600 bg-emerald-950/60 text-emerald-200 font-semibold'
                      : 'border-slate-800 bg-[#0F172A] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Section 1: LIVE TRIGGERED ALERTS */}
      <section className="bg-[#0F172A] border border-slate-800 border-t-2 border-t-emerald-500 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display font-semibold text-xs text-emerald-300">
              LIVE TRIGGERED — Held Positional + 5m (8c) / 1m (10c) Alert
            </h3>
            <span className="font-mono-num text-[11px] text-slate-300">
              {liveTriggered.length} live now
            </span>
          </div>
          <span className="text-[10.5px] font-mono-num text-slate-400">
            Click any row to open ATM Option Price Chart with Levels
          </span>
        </div>
        {renderTable(liveTriggered, 'TRIGGERED')}
      </section>

      {/* Section 2: BACKGROUND HELD POSITIONAL POOL (6/6 Core + Participation Met) */}
      <section className="bg-[#0F172A] border border-slate-800 border-t-2 border-t-cyan-500 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display font-semibold text-xs text-cyan-300">
              BACKGROUND HELD POOL (6/6 Core: SMA20/200 · ST(7,3) · 1D R6 · 1H R5 · 1H Opt R10)
            </h3>
            <span className="font-mono-num text-[11px] text-slate-300">
              {backgroundHeldPool.length} held · watching 5m (8c) &amp; 1m (10c)
            </span>
          </div>
          <span className="text-[10.5px] font-mono-num text-slate-400">
            Runs continuously in background — alerts automatically when 5m or 1m completes
          </span>
        </div>
        {renderTable(backgroundHeldPool, 'HELD')}
      </section>

      {/* Section 3: Fired Strict Alert Log */}
      {strictAlerts.length > 0 && (
        <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
          <div className="px-3.5 py-2 bg-[#131C2E] border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-sky-400" />
              <h3 className="font-display font-semibold text-xs text-slate-200">
                Triggered Alert History ({strictAlerts.length})
              </h3>
            </div>
            <span className="text-[10.5px] text-slate-400 font-mono-num">
              Edge-triggered per stage (5m 8c / 1m 10c / Both) · No tick spam
            </span>
          </div>
          <div className="divide-y divide-slate-800/70 max-h-64 overflow-y-auto">
            {strictAlerts.map((a) => (
              <div
                key={a.id}
                {...getHoverProps(a.symbol)}
                onClick={() => {
                  dismissHover();
                  onSelectStock(a.symbol);
                }}
                className={`w-full text-left px-3.5 py-2 hover:bg-slate-800/45 transition-colors cursor-pointer flex flex-wrap items-center justify-between gap-2 ${
                  !a.read ? 'bg-emerald-950/15' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-semibold text-xs ${
                        a.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {a.symbol} {a.side}
                    </span>
                    <span className="text-xs text-slate-200 font-medium truncate">
                      {a.headline}
                    </span>
                  </div>
                  <div className="text-[10.5px] font-mono-num text-slate-400 mt-0.5">
                    {a.reasonSummary}
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    title="Speak alert (Window · Stock · Time)"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      speakAlertCallout({
                        windowLabel: describeStrictAlertWindow(a.headline, null),
                        symbol: a.symbol,
                        side: a.side,
                        timeIst: a.timestampIst,
                        force: true,
                      });
                    }}
                    className="p-1.5 rounded border border-slate-700 bg-[#0B1120] text-cyan-300 hover:border-cyan-500/60 hover:text-cyan-200 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                  <div className="text-right font-mono-num text-[11px]">
                    <div className="text-sky-300">
                      {a.optionSymbol} @ ₹{a.optionLtp.toFixed(1)}
                    </div>
                    <div className="text-slate-400">{a.timestampIst} IST</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Section 4: Near-Hold Positional Watchlist (Daily 4/4 Core + Participation, 1 check from Held Pool) */}
      <section className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 bg-[#131C2E] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display font-semibold text-xs text-amber-300">
              DAILY CORE WATCHLIST (Daily RSI(6) + SMA20/200 + ST(7,3) + RVOL/Shares · Waiting 1H R5 &amp; 1H Opt R10)
            </h3>
            <span className="font-mono-num text-[11px] text-slate-400">
              {nearHoldWatchlist.length} setups
            </span>
          </div>
          <span className="text-[10.5px] text-slate-500">
            Auto-promoted to Background Held Pool once 1H RSI(5) &amp; 1H Option RSI(10) align
          </span>
        </div>
        {renderTable(nearHoldWatchlist, 'NEAR')}
      </section>
    </div>
  );
};
