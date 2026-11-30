import { Activity, Clock, Gauge, TrendingDown, TrendingUp } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type { CandleBar, StockAnalyticsRow } from '../types/market.js';

interface LevelGuyZoneProgressProps {
  stock: StockAnalyticsRow;
  bars5m: CandleBar[];
  bars1m: CandleBar[];
  isLiveRunning: boolean;
}

type VolTrendLabel = 'EXPANDING' | 'STEADY' | 'COOLING';

interface BreachEstimate {
  estimatedSec: number | null;
  exceedsSession: boolean;
  effectivePtsPerMin: number;
  realized5mRange: number;
  volTrend: VolTrendLabel;
  volRatio: number;
  expectedIstTime: string | null;
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

function computeIstEtaClock(secondsAhead: number): string {
  const targetMs = Date.now() + secondsAhead * 1000 + 19800 * 1000;
  const d = new Date(targetMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

function computeVolatilityBreachEstimate(
  stock: StockAnalyticsRow,
  bars5m: CandleBar[],
  bars1m: CandleBar[]
): BreachEstimate {
  // 1. Measure realized intraday range volatility & short-term expansion trend from 5m/1m bars
  const recent5m = bars5m.slice(-15);
  const ranges5m = recent5m.map((b) => Math.max(0.01, b.high - b.low));
  const avg5mRange =
    ranges5m.length > 0
      ? ranges5m.reduce((a, b) => a + b, 0) / ranges5m.length
      : stock.atr14 / 12;

  const latest3Ranges = ranges5m.slice(-3);
  const priorRanges = ranges5m.slice(0, Math.max(1, ranges5m.length - 3));
  const recent3Avg =
    latest3Ranges.length > 0
      ? latest3Ranges.reduce((a, b) => a + b, 0) / latest3Ranges.length
      : avg5mRange;
  const priorAvg =
    priorRanges.length > 0
      ? priorRanges.reduce((a, b) => a + b, 0) / priorRanges.length
      : avg5mRange;

  const rawVolRatio = priorAvg > 0 ? recent3Avg / priorAvg : 1.0;

  // Blend 1m realized volatility when available for ultra-responsive pace
  const recent1m = bars1m.slice(-10);
  const avg1mRange =
    recent1m.length >= 3
      ? recent1m.reduce((sum, b) => sum + Math.max(0.01, b.high - b.low), 0) / recent1m.length
      : 0;

  // Combine 5m bar pace (pts/min) and 1m bar pace with daily ATR/375 baseline scaled by RVOL acceleration
  const realized5mPtsPerMin = (recent3Avg * 0.6 + avg5mRange * 0.4) / 5;
  const realizedPtsPerMin =
    avg1mRange > 0 ? realized5mPtsPerMin * 0.65 + avg1mRange * 0.35 : realized5mPtsPerMin;

  const rvolScale = Math.min(2.6, Math.max(0.65, Math.sqrt(Math.max(0.4, stock.rvolAcceleration))));
  const atrPacePerMin = (Math.max(0.2, stock.atr14) / 375) * rvolScale * 2.1;

  // Blend realized intraday pace with ATR-implied pace
  const blendedRangePerMin =
    realizedPtsPerMin > 0
      ? realizedPtsPerMin * 0.62 + atrPacePerMin * 0.38
      : atrPacePerMin;

  // Classify current volatility trend combining candle range expansion + RVOL velocity
  const combinedTrendMetric =
    rawVolRatio * 0.65 + Math.min(2.2, Math.max(0.5, stock.rvolAcceleration / 1.4)) * 0.35;
  let volTrend: VolTrendLabel = 'STEADY';
  if (combinedTrendMetric >= 1.22 || stock.rvolTrend === 'SURGING' || stock.lateStartSurge) {
    volTrend = 'EXPANDING';
  } else if (combinedTrendMetric <= 0.82 || stock.rvolTrend === 'FADING') {
    volTrend = 'COOLING';
  }

  // Directional efficiency factor: accounts for two-way candle chop vs net progress toward target
  const trendMult =
    volTrend === 'EXPANDING' ? 1.28 : volTrend === 'COOLING' ? 0.76 : 1.0;
  const inDirection =
    stock.side === 'CE' ? stock.ltp >= stock.openPrice : stock.ltp <= stock.openPrice;
  const directionMult = inDirection ? 1.08 : 0.82;
  const effectivePtsPerMin = Math.max(
    0.01,
    Number((blendedRangePerMin * 0.58 * trendMult * directionMult).toFixed(3))
  );

  if (
    stock.roomStatus !== 'ROOM_AVAILABLE' ||
    stock.roomAlertStage === 'PULLBACK_RETEST' ||
    stock.cashTarget === null ||
    stock.liveRoomPoints === null ||
    stock.liveRoomPoints <= 0
  ) {
    return {
      estimatedSec: null,
      exceedsSession: false,
      effectivePtsPerMin,
      realized5mRange: Number(avg5mRange.toFixed(2)),
      volTrend,
      volRatio: Number(rawVolRatio.toFixed(2)),
      expectedIstTime: null,
    };
  }

  const rawSec = Math.round((stock.liveRoomPoints / effectivePtsPerMin) * 60);
  const maxSessionSec = 375 * 60; // 6h 15m NSE session
  const exceedsSession = rawSec > maxSessionSec;
  const clampedSec = Math.max(15, Math.min(maxSessionSec, rawSec));

  return {
    estimatedSec: clampedSec,
    exceedsSession,
    effectivePtsPerMin,
    realized5mRange: Number(avg5mRange.toFixed(2)),
    volTrend,
    volRatio: Number(rawVolRatio.toFixed(2)),
    expectedIstTime: exceedsSession ? null : computeIstEtaClock(clampedSec),
  };
}

export const LevelGuyZoneProgress: React.FC<LevelGuyZoneProgressProps> = ({
  stock,
  bars5m,
  bars1m,
  isLiveRunning,
}) => {
  const estimate = useMemo(
    () => computeVolatilityBreachEstimate(stock, bars5m, bars1m),
    [
      stock.symbol,
      stock.ltp,
      stock.openPrice,
      stock.side,
      stock.cashTarget,
      stock.liveRoomPoints,
      stock.roomStatus,
      stock.roomAlertStage,
      stock.atr14,
      stock.rvolAcceleration,
      stock.rvolTrend,
      stock.lateStartSurge,
      bars5m,
      bars1m,
    ]
  );

  const [remainingSec, setRemainingSec] = useState<number | null>(estimate.estimatedSec);

  // Re-anchor countdown whenever volatility/price estimate recalculates
  useEffect(() => {
    setRemainingSec(estimate.estimatedSec);
  }, [estimate.estimatedSec, stock.symbol, stock.ltp, stock.cashTarget]);

  const hasActiveCountdown = remainingSec !== null && remainingSec > 0;

  // Smooth 1-second live countdown tick between market data polls
  useEffect(() => {
    if (!isLiveRunning || !hasActiveCountdown) return;
    const id = window.setInterval(() => {
      setRemainingSec((prev) => (prev !== null && prev > 1 ? prev - 1 : prev));
    }, 1000);
    return () => window.clearInterval(id);
  }, [isLiveRunning, hasActiveCountdown]);

  const consumedPct = Math.max(0, Math.min(100, stock.roomConsumedPct ?? 0));
  const leftPct = Math.max(0, 100 - consumedPct);
  const stage = stock.roomAlertStage;

  const anchorLabel =
    stock.clearedLevelPrice !== null
      ? `Cleared ₹${stock.clearedLevelPrice.toFixed(1)}`
      : `Open ₹${stock.openPrice.toFixed(1)}`;

  const barFillClass =
    stage === 'NEXT_LEVEL_ROLLOVER'
      ? 'bg-gradient-to-r from-sky-500 to-cyan-400'
      : stage === 'EARLY_ENTRY'
      ? 'bg-gradient-to-r from-emerald-600 to-emerald-400'
      : stage === 'APPROACHING_TARGET'
      ? 'bg-gradient-to-r from-amber-500 to-amber-300'
      : stage === 'PULLBACK_RETEST'
      ? 'bg-amber-600/70'
      : stage === 'FINAL_TARGET_TOUCHED'
      ? 'bg-emerald-500'
      : 'bg-slate-600';

  const pctTextClass =
    stage === 'NEXT_LEVEL_ROLLOVER'
      ? 'text-cyan-300'
      : stage === 'EARLY_ENTRY'
      ? 'text-emerald-400'
      : stage === 'APPROACHING_TARGET' || stage === 'PULLBACK_RETEST'
      ? 'text-amber-300'
      : 'text-slate-300';

  const retestTriggerPrice =
    stock.clearedLevelPrice !== null ? stock.clearedLevelPrice : stock.openPrice;
  const retestTriggerDir = stock.side === 'CE' ? '>' : '<';

  const volToneClass =
    estimate.volTrend === 'EXPANDING'
      ? 'text-amber-300'
      : estimate.volTrend === 'COOLING'
      ? 'text-slate-400'
      : 'text-sky-300';

  return (
    <div className="pt-1.5 pb-1 space-y-2.5 border-b border-slate-800/80">
      {/* Zone Completion Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2 font-mono-num">
          <span className="text-[10.5px] uppercase tracking-wide text-slate-400">
            Level Guy Zone Completion
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className={`text-sm font-bold ${pctTextClass}`}>{consumedPct}%</span>
            <span className="text-[10px] text-slate-400">
              {stock.roomStatus === 'TARGET_TOUCHED'
                ? 'zone cleared'
                : stock.cashTarget !== null
                ? `(${leftPct}% open)`
                : 'no level'}
            </span>
          </div>
        </div>

        {/* Track with 25% / 50% / 75% zone markers */}
        <div className="relative h-2.5 w-full bg-slate-900 border border-slate-800 rounded-sm overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${barFillClass}`}
            style={{ width: `${stock.cashTarget !== null ? consumedPct : 0}%` }}
          />
          <div className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-slate-950/70" />
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-slate-950/70" />
          <div className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-slate-950/70" />
        </div>

        {/* Zone Anchor → Live LTP → Active Target Coordinates */}
        <div className="flex items-center justify-between gap-2 text-[10px] font-mono-num text-slate-400">
          <span className="truncate">{anchorLabel}</span>
          <span className="text-slate-200 font-medium shrink-0">
            LTP ₹{stock.ltp.toFixed(1)}
          </span>
          <span className="truncate text-right text-sky-300">
            {stock.cashTarget !== null
              ? `${stock.targetSource ?? 'LVL'} ₹${stock.cashTarget.toFixed(1)}`
              : 'No Target'}
          </span>
        </div>
      </div>

      {/* Volatility-Based Breach Countdown Strip */}
      <div className="bg-[#0F172A] border border-slate-800/90 rounded px-2.5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Clock
            className={`w-3.5 h-3.5 shrink-0 ${
              stock.roomStatus === 'ROOM_AVAILABLE'
                ? stage === 'APPROACHING_TARGET'
                  ? 'text-amber-300'
                  : 'text-cyan-300'
                : 'text-slate-500'
            }`}
          />
          <div className="min-w-0">
            <div className="text-[9.5px] uppercase tracking-wide text-slate-400 leading-tight">
              Est. Breach Countdown
            </div>
            <div className="font-mono-num text-xs font-semibold text-slate-100 leading-tight mt-0.5 flex items-center gap-1.5">
              {stock.roomStatus === 'TARGET_TOUCHED' ? (
                <span className="text-emerald-400">LEVEL BREACHED</span>
              ) : stage === 'PULLBACK_RETEST' ? (
                <span className="text-amber-300">
                  RETRACE · Trigger {retestTriggerDir} ₹{retestTriggerPrice.toFixed(1)}
                </span>
              ) : stock.cashTarget === null || remainingSec === null ? (
                <span className="text-slate-400">Awaiting pre-marked level</span>
              ) : estimate.exceedsSession ? (
                <span className="text-slate-300">&gt; 1 Session ({formatCountdown(remainingSec)}+)</span>
              ) : (
                <>
                  <span
                    className={
                      stage === 'APPROACHING_TARGET'
                        ? 'text-amber-300'
                        : stage === 'NEXT_LEVEL_ROLLOVER'
                        ? 'text-cyan-300'
                        : 'text-emerald-300'
                    }
                  >
                    {formatCountdown(remainingSec)}
                  </span>
                  {estimate.expectedIstTime && (
                    <span className="text-[10px] font-normal text-slate-400">
                      (~{estimate.expectedIstTime})
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="text-right font-mono-num">
          <div
            className={`inline-flex items-center justify-end gap-1 text-[10px] font-semibold ${volToneClass}`}
            title={`Recent 3x 5m candle range is ${estimate.volRatio}x prior 5m average · 5m Volume Accel ${stock.rvolAcceleration.toFixed(1)}x`}
          >
            {estimate.volTrend === 'EXPANDING' ? (
              <TrendingUp className="w-3 h-3" />
            ) : estimate.volTrend === 'COOLING' ? (
              <TrendingDown className="w-3 h-3" />
            ) : (
              <Activity className="w-3 h-3" />
            )}
            <span>VOL {estimate.volTrend}</span>
          </div>
          <div className="text-[10px] text-slate-400 flex items-center justify-end gap-1 mt-0.5">
            <Gauge className="w-2.5 h-2.5 text-slate-500" />
            <span>
              ₹{estimate.effectivePtsPerMin.toFixed(2)}/m · 5m Rng ₹{estimate.realized5mRange.toFixed(1)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
