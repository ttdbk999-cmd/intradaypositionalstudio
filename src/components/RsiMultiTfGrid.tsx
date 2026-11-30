import { RotateCcw } from 'lucide-react';
import React from 'react';
import type {
  AdjustableRsiTimeframe,
  PerTfRsiBounds,
  Side,
  StockAnalyticsRow,
} from '../types/market.js';

export const ADJUSTABLE_RSI_TFS: Array<{
  tf: AdjustableRsiTimeframe;
  label: string;
}> = [
  { tf: '1D', label: 'Day' },
  { tf: '4h', label: '4 Hr' },
  { tf: '1h', label: '1 Hr' },
  { tf: '15m', label: '15 Min' },
  { tf: '5m', label: '5 Min' },
  { tf: '1m', label: '1 Min' },
  { tf: '1W', label: 'Week' },
];

export function createRsiBounds(min: number, max: number): PerTfRsiBounds {
  return {
    '1D': { min, max },
    '4h': { min, max },
    '1h': { min, max },
    '15m': { min, max },
    '5m': { min, max },
    '1m': { min, max },
    '1W': { min, max },
  };
}

export function createDefaultRsiBounds(): PerTfRsiBounds {
  return createRsiBounds(0, 100);
}

export function createCeDefaultRsiBounds(): PerTfRsiBounds {
  return createRsiBounds(40, 100);
}

export function createPeDefaultRsiBounds(): PerTfRsiBounds {
  return createRsiBounds(0, 60);
}

export function hasActiveRsiBounds(
  bounds: PerTfRsiBounds,
  baseline: PerTfRsiBounds = createDefaultRsiBounds()
): boolean {
  return ADJUSTABLE_RSI_TFS.some(
    ({ tf }) => bounds[tf].min !== baseline[tf].min || bounds[tf].max !== baseline[tf].max
  );
}

export function matchesRsiBounds(stock: StockAnalyticsRow, bounds: PerTfRsiBounds): boolean {
  for (const { tf } of ADJUSTABLE_RSI_TFS) {
    const b = bounds[tf];
    const low = Math.min(b.min, b.max);
    const high = Math.max(b.min, b.max);
    if (low <= 0 && high >= 100) continue;
    const val = stock.mtfRsi[tf]?.rsi14 ?? 50;
    if (val < low || val > high) return false;
  }
  return true;
}

function isUniformBounds(bounds: PerTfRsiBounds, min: number, max: number): boolean {
  return ADJUSTABLE_RSI_TFS.every(({ tf }) => bounds[tf].min === min && bounds[tf].max === max);
}

interface RsiMultiTfGridProps {
  bounds: PerTfRsiBounds;
  onChange: (next: PerTfRsiBounds) => void;
  title?: string;
  side?: Side;
  defaultBounds?: PerTfRsiBounds;
}

export const RsiMultiTfGrid: React.FC<RsiMultiTfGridProps> = ({
  bounds,
  onChange,
  title = 'RSI Multi-Timeframe Controls (All Visible)',
  side,
  defaultBounds,
}) => {
  const baseline =
    defaultBounds ??
    (side === 'CE'
      ? createCeDefaultRsiBounds()
      : side === 'PE'
      ? createPeDefaultRsiBounds()
      : createDefaultRsiBounds());

  const anyCustom = hasActiveRsiBounds(bounds, baseline);
  const isPe = side === 'PE';

  const updateTf = (tf: AdjustableRsiTimeframe, field: 'min' | 'max', raw: string) => {
    const fallback = field === 'min' ? baseline[tf].min : baseline[tf].max;
    const num = Math.max(0, Math.min(100, raw === '' ? fallback : Number(raw)));
    onChange({
      ...bounds,
      [tf]: {
        ...bounds[tf],
        [field]: Number.isNaN(num) ? fallback : num,
      },
    });
  };

  const presets: Array<{ label: string; min: number; max: number; tone: 'ce' | 'pe' | 'neutral' }> =
    side === 'CE'
      ? [
          { label: 'CE 40–100', min: 40, max: 100, tone: 'ce' },
          { label: 'CE 60–100', min: 60, max: 100, tone: 'ce' },
          { label: 'All 0–100', min: 0, max: 100, tone: 'neutral' },
        ]
      : side === 'PE'
      ? [
          { label: 'PE 60–0', min: 0, max: 60, tone: 'pe' },
          { label: 'PE 40–0', min: 0, max: 40, tone: 'pe' },
          { label: 'All 0–100', min: 0, max: 100, tone: 'neutral' },
        ]
      : [
          { label: 'CE 40–100', min: 40, max: 100, tone: 'ce' },
          { label: 'PE 60–0', min: 0, max: 60, tone: 'pe' },
          { label: 'All 0–100', min: 0, max: 100, tone: 'neutral' },
        ];

  return (
    <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-slate-200">{title}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map((p) => {
            const active = isUniformBounds(bounds, p.min, p.max);
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => onChange(createRsiBounds(p.min, p.max))}
                className={`px-2 py-0.5 rounded border text-[11px] font-mono-num transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? p.tone === 'ce'
                      ? 'border-emerald-600/70 bg-emerald-950/50 text-emerald-200 font-medium'
                      : p.tone === 'pe'
                      ? 'border-rose-600/70 bg-rose-950/50 text-rose-200 font-medium'
                      : 'border-sky-600/70 bg-sky-950/50 text-sky-200 font-medium'
                    : 'border-slate-800 bg-[#0F172A] text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            );
          })}
          {anyCustom && (
            <button
              type="button"
              onClick={() => onChange(baseline)}
              className="px-2 py-0.5 rounded border border-slate-700 bg-[#0F172A] text-slate-300 hover:text-white flex items-center gap-1 text-[11px] whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset RSI</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {ADJUSTABLE_RSI_TFS.map(({ tf, label }) => {
          const b = bounds[tf];
          const isRestricted = Math.min(b.min, b.max) > 0 || Math.max(b.min, b.max) < 100;
          const cardClass = isRestricted
            ? side === 'CE'
              ? 'border-emerald-600/60 bg-emerald-950/20'
              : side === 'PE'
              ? 'border-rose-600/60 bg-rose-950/20'
              : 'border-sky-500/70 bg-sky-950/25'
            : 'border-slate-800 bg-[#0F172A]';

          return (
            <div key={tf} className={`rounded border p-2 space-y-1.5 ${cardClass}`}>
              <div className="flex items-center justify-between">
                <span className="font-mono-num font-semibold text-slate-100">{tf}</span>
                <span className="text-[10px] text-slate-400">{label}</span>
              </div>
              {isPe ? (
                <div className="grid grid-cols-2 gap-1">
                  <label className="block">
                    <span className="text-[9px] text-slate-400">From</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={b.max}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => updateTf(tf, 'max', e.target.value)}
                      className="w-full h-6 px-1 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-[11px] text-slate-100 text-center focus:outline-none focus:border-rose-500"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[9px] text-slate-400">To</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={b.min}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => updateTf(tf, 'min', e.target.value)}
                      className="w-full h-6 px-1 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-[11px] text-slate-100 text-center focus:outline-none focus:border-rose-500"
                    />
                  </label>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1">
                  <label className="block">
                    <span className="text-[9px] text-slate-400">From</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={b.min}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => updateTf(tf, 'min', e.target.value)}
                      className="w-full h-6 px-1 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-[11px] text-slate-100 text-center focus:outline-none focus:border-emerald-500"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[9px] text-slate-400">To</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={b.max}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => updateTf(tf, 'max', e.target.value)}
                      className="w-full h-6 px-1 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-[11px] text-slate-100 text-center focus:outline-none focus:border-emerald-500"
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
