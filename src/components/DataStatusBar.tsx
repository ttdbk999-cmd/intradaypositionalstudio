import { AlertTriangle, CheckCircle2, Clock, ShieldAlert } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { MarketSnapshotResponse } from '../types/market.js';

interface DataStatusBarProps {
  snapshot: MarketSnapshotResponse | null;
}

const STALL_SECONDS = 90;

export const DataStatusBar: React.FC<DataStatusBarProps> = ({ snapshot }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!snapshot) {
    return (
      <div className="px-4 py-1.5 border-b border-slate-800 bg-[#0D1426] text-[11px] font-mono-num text-slate-400 flex items-center gap-3 shrink-0">
        <span>Connecting to NSE F&amp;O market feed...</span>
      </div>
    );
  }

  const realCount = snapshot.realPriceCount ?? snapshot.stocks.filter((s) => s.isLiveSynced).length;
  const totalCount = snapshot.universeCount || snapshot.stocks.length;
  const hiddenSimCount = Math.max(0, totalCount - realCount);
  const lastRealMs = snapshot.lastRealUpdateMs;
  const ageSec =
    lastRealMs !== null && Number.isFinite(lastRealMs)
      ? Math.max(0, Math.floor((nowMs - lastRealMs) / 1000))
      : null;

  const isSimulatedOnly = realCount === 0;
  const isStalled = !isSimulatedOnly && (snapshot.feedStalled || (ageSec !== null && ageSec > STALL_SECONDS));

  const formatAge = (sec: number): string => {
    if (sec < 60) return `${sec}s ago`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s ago`;
  };

  const barBg = isSimulatedOnly
    ? 'bg-rose-950/65 border-rose-700/80 text-rose-100'
    : isStalled
    ? 'bg-amber-950/60 border-amber-700/80 text-amber-100'
    : 'bg-[#0B1722] border-emerald-900/70 text-slate-200';

  return (
    <div
      className={`px-4 py-1.5 border-b text-[11px] font-mono-num flex flex-wrap items-center justify-between gap-x-4 gap-y-1 shrink-0 ${barBg}`}
    >
      {/* Left: Real Price Integrity + Freshness */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
        {isSimulatedOnly ? (
          <span className="inline-flex items-center gap-1.5 font-semibold text-rose-200">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span>SIMULATED DATA · Real prices 0/{totalCount}</span>
          </span>
        ) : isStalled ? (
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              FEED STALLED · Real prices {realCount}/{totalCount}
            </span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              Real prices {realCount}/{totalCount}
            </span>
          </span>
        )}

        <span className="text-slate-600" aria-hidden="true">·</span>

        {ageSec !== null ? (
          <span
            className={`inline-flex items-center gap-1 ${
              isStalled ? 'text-amber-300 font-semibold' : 'text-slate-300'
            }`}
          >
            <Clock className="w-3 h-3 shrink-0" />
            <span>
              updated {formatAge(ageSec)}
              {isStalled ? ' (feed has stalled >90s)' : ''}
            </span>
          </span>
        ) : (
          <span className="text-rose-300">awaiting live NSE quotes</span>
        )}

        {!isSimulatedOnly && hiddenSimCount > 0 && (
          <>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-400">
              {hiddenSimCount} simulated hidden
            </span>
          </>
        )}
      </div>

      {/* Right: Honest Option Estimate + OI & Delivery % Source Status */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px]">
        <span className="text-amber-300/95">
          Options: Est. (cash × 0.52 · needs Kite/Angel for live quotes)
        </span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span className={snapshot.oiIsReal ? 'text-emerald-300' : 'text-amber-300'}>
          OI: {snapshot.oiIsReal ? `Real (${snapshot.oiDaysLoaded}d NSE)` : 'not loaded (simulated)'}
        </span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span className={snapshot.deliveryIsReal ? 'text-emerald-300' : 'text-amber-300'}>
          Delivery %:{' '}
          {snapshot.deliveryIsReal
            ? `Real (${snapshot.deliveryDaysLoaded}d NSE)`
            : 'not loaded (simulated)'}
        </span>
      </div>
    </div>
  );
};
