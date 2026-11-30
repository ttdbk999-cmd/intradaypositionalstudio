import React from 'react';
import type { StockAnalyticsRow } from '../types/market.js';

export type RvolSurgeStage =
  | 'LATE_START'
  | 'EARLY_IGNITION'
  | 'SURGING'
  | 'RISING'
  | 'FADING'
  | 'STEADY';

export function getRvolSurgeStage(stock: StockAnalyticsRow): RvolSurgeStage {
  if (stock.lateStartSurge) return 'LATE_START';
  const quietOpen = Math.abs(stock.gapPct) <= 1.25;
  const earlyRamp =
    quietOpen &&
    ((stock.rvolTrend === 'RISING' &&
      (stock.rvolRisingBars >= 2 || stock.rvolDelta >= 0.2 || stock.rvolAcceleration >= 1.75)) ||
      (stock.rvolTrend === 'SURGING' && Math.abs(stock.liveChangePct) < 1.5));
  if (earlyRamp) return 'EARLY_IGNITION';
  if (stock.rvolTrend === 'SURGING') return 'SURGING';
  if (stock.rvolTrend === 'RISING') return 'RISING';
  if (stock.rvolTrend === 'FADING') return 'FADING';
  return 'STEADY';
}

export function isRapidRvolStock(stock: StockAnalyticsRow): boolean {
  const stage = getRvolSurgeStage(stock);
  return (
    stage === 'LATE_START' ||
    stage === 'EARLY_IGNITION' ||
    stage === 'SURGING' ||
    (stage === 'RISING' && (stock.rvolAcceleration >= 1.8 || stock.rvolRisingBars >= 2))
  );
}

const STAGE_META: Record<
  RvolSurgeStage,
  { label: string; shortLabel: string; barClass: string; textClass: string }
> = {
  LATE_START: {
    label: 'LATE START',
    shortLabel: 'LATE',
    barClass: 'bg-amber-400',
    textClass: 'text-amber-300 font-semibold',
  },
  EARLY_IGNITION: {
    label: 'IGNITING',
    shortLabel: 'IGNITE',
    barClass: 'bg-cyan-400',
    textClass: 'text-cyan-300 font-semibold',
  },
  SURGING: {
    label: 'SURGING',
    shortLabel: 'SURGE',
    barClass: 'bg-emerald-400',
    textClass: 'text-emerald-300 font-semibold',
  },
  RISING: {
    label: 'RISING',
    shortLabel: 'RISE',
    barClass: 'bg-sky-400',
    textClass: 'text-sky-300 font-medium',
  },
  FADING: {
    label: 'FADING',
    shortLabel: 'FADE',
    barClass: 'bg-rose-400/70',
    textClass: 'text-rose-400/80',
  },
  STEADY: {
    label: 'STEADY',
    shortLabel: 'FLAT',
    barClass: 'bg-slate-600',
    textClass: 'text-slate-500',
  },
};

const BAR_HEIGHTS = [4, 6, 8, 11, 14] as const;

function countLitBars(stock: StockAnalyticsRow, stage: RvolSurgeStage): number {
  if (stage === 'FADING') return 1;
  let lit = 0;
  if (stock.rvolAcceleration >= 1.15 || stock.rvolDelta >= 0.1) lit = 1;
  if (stock.rvolAcceleration >= 1.55 || stock.rvolRisingBars >= 2) lit = 2;
  if (
    stock.rvolAcceleration >= 2.2 ||
    stage === 'RISING' ||
    stage === 'EARLY_IGNITION' ||
    stage === 'SURGING' ||
    stage === 'LATE_START'
  ) {
    lit = Math.max(lit, 3);
  }
  if (stock.rvolAcceleration >= 3.5 || stage === 'SURGING' || stage === 'LATE_START') {
    lit = Math.max(lit, 4);
  }
  if (stock.rvolAcceleration >= 6.0 || (stage === 'LATE_START' && stock.rvolAcceleration >= 3.0)) {
    lit = 5;
  }
  return lit;
}

interface RvolVelocityIndicatorProps {
  stock: StockAnalyticsRow;
  compact?: boolean;
}

export const RvolVelocityIndicator: React.FC<RvolVelocityIndicatorProps> = ({
  stock,
  compact = false,
}) => {
  const stage = getRvolSurgeStage(stock);
  const meta = STAGE_META[stage];
  const litCount = countLitBars(stock, stage);
  const isAccelerating =
    stage === 'LATE_START' ||
    stage === 'EARLY_IGNITION' ||
    stage === 'SURGING' ||
    stage === 'RISING';

  return (
    <div
      className={`inline-flex items-center ${compact ? 'gap-1.5' : 'gap-2'}`}
      title={stock.rvolSurgeNote}
      aria-label={`${meta.label}: 5m volume ${stock.rvolAcceleration.toFixed(1)}x average`}
    >
      {/* 5-step ascending velocity histogram bars */}
      <div
        className="inline-flex items-end gap-[2px] h-3.5 shrink-0"
        aria-hidden="true"
      >
        {BAR_HEIGHTS.map((h, idx) => {
          const active = idx < litCount;
          return (
            <span
              key={h}
              style={{ height: `${h}px` }}
              className={`w-[3px] rounded-[1px] transition-opacity ${
                active ? meta.barClass : 'bg-slate-800'
              }`}
            />
          );
        })}
      </div>

      {/* Explicit tabular status & acceleration readout (never hue-only) */}
      <div className="font-mono-num leading-tight text-left">
        <div className="flex items-center gap-1">
          <span className={`text-[10px] tracking-tight whitespace-nowrap ${meta.textClass}`}>
            {isAccelerating ? '↑' : ''}
            {compact ? meta.shortLabel : meta.label}
          </span>
          <span
            className={`text-[10.5px] whitespace-nowrap ${
              isAccelerating ? 'text-slate-100 font-semibold' : 'text-slate-400'
            }`}
          >
            {stock.rvolAcceleration.toFixed(1)}x
          </span>
        </div>
        {!compact && (
          <div className="text-[9.5px] text-slate-400 whitespace-nowrap">
            {stock.rvolRisingBars >= 2
              ? `${stock.rvolRisingBars}b ramp`
              : stock.rvolDelta > 0
              ? `Δ +${stock.rvolDelta.toFixed(1)}x`
              : stock.rvolTm20 !== null
              ? `TM ${stock.rvolTm20.toFixed(1)}x`
              : `60s ${stock.vol60Burst.toFixed(1)}x`}
          </div>
        )}
      </div>
    </div>
  );
};
