import { BellRing, CalendarRange, RotateCcw } from 'lucide-react';
import React from 'react';
import type {
  MonthlyRsiCrossRule,
  MonthlyRsiFilterConfig,
  MonthlyRsiPeriod,
  MonthlyRsiPeriodPoint,
  Side,
  StockAnalyticsRow,
} from '../types/market.js';

export const MONTHLY_RSI_PERIODS: MonthlyRsiPeriod[] = [
  2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
];

export function createDefaultMonthlyRsiFilter(side?: Side): MonthlyRsiFilterConfig {
  return {
    enabled: false,
    period: 2,
    min: side === 'PE' ? 0 : 50,
    max: side === 'PE' ? 50 : 100,
    crossRule: 'NONE',
  };
}

export function getMonthlyRsiPoint(
  stock: StockAnalyticsRow,
  period: number
): MonthlyRsiPeriodPoint | null {
  const m = stock.monthlyRsi;
  if (!m) return null;
  return m.byPeriod?.[period] ?? (period === 2 ? m.rsi2 : m.rsi14) ?? null;
}

export function matchesMonthlyRsiFilter(
  stock: StockAnalyticsRow,
  cfg?: MonthlyRsiFilterConfig,
  sideHint?: Side
): boolean {
  if (!cfg || !cfg.enabled) return true;
  const pt = getMonthlyRsiPoint(stock, cfg.period);
  if (!pt) return true;

  const lo = Math.min(cfg.min, cfg.max);
  const hi = Math.max(cfg.min, cfg.max);
  if (pt.current < lo || pt.current > hi) return false;

  const effSide = sideHint ?? stock.side;
  if (cfg.crossRule === 'CROSS_50') {
    return effSide === 'CE' ? pt.crossedAbove50 : pt.crossedBelow50;
  }
  if (cfg.crossRule === 'CROSS_70_30') {
    return effSide === 'CE' ? pt.crossedAbove70 : pt.crossedBelow30;
  }
  if (cfg.crossRule === 'CROSS_ANY') {
    return effSide === 'CE'
      ? pt.crossedAbove50 || pt.crossedAbove70
      : pt.crossedBelow50 || pt.crossedBelow30;
  }
  return true;
}

export function formatMonthlyRsiCrossBadge(
  stock: StockAnalyticsRow,
  period: number
): { label: string; toneClass: string } | null {
  const pt = getMonthlyRsiPoint(stock, period);
  if (!pt) return null;
  if (pt.crossedAbove70) {
    return { label: `1M(${period})↑70`, toneClass: 'text-emerald-300 font-semibold' };
  }
  if (pt.crossedBelow30) {
    return { label: `1M(${period})↓30`, toneClass: 'text-rose-300 font-semibold' };
  }
  if (pt.crossedAbove50) {
    return { label: `1M(${period})↑50`, toneClass: 'text-sky-300 font-semibold' };
  }
  if (pt.crossedBelow50) {
    return { label: `1M(${period})↓50`, toneClass: 'text-amber-300 font-semibold' };
  }
  return null;
}

interface MonthlyRsiFilterCardProps {
  value: MonthlyRsiFilterConfig;
  onChange: (next: MonthlyRsiFilterConfig) => void;
  side?: Side;
  stocks?: StockAnalyticsRow[];
  title?: string;
}

export const MonthlyRsiFilterCard: React.FC<MonthlyRsiFilterCardProps> = ({
  value,
  onChange,
  side,
  stocks,
  title,
}) => {
  const isCe = side === 'CE';
  const isPe = side === 'PE';

  const crossedCounts = React.useMemo(() => {
    if (!stocks || stocks.length === 0) return { c50: 0, c7030: 0, matched: 0 };
    let c50 = 0;
    let c7030 = 0;
    let matched = 0;
    for (const s of stocks) {
      if (side && s.side !== side) continue;
      const pt = getMonthlyRsiPoint(s, value.period);
      if (!pt) continue;
      const effSide = side ?? s.side;
      if (effSide === 'CE' ? pt.crossedAbove50 : pt.crossedBelow50) c50++;
      if (effSide === 'CE' ? pt.crossedAbove70 : pt.crossedBelow30) c7030++;
      if (matchesMonthlyRsiFilter(s, value, side)) matched++;
    }
    return { c50, c7030, matched };
  }, [stocks, side, value]);

  const applyPreset = (min: number, max: number, crossRule: MonthlyRsiCrossRule) => {
    onChange({
      ...value,
      enabled: true,
      min,
      max,
      crossRule,
    });
  };

  return (
    <div className="bg-[#0B1120] border border-slate-800 rounded p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarRange className="w-3.5 h-3.5 text-purple-400 shrink-0" />
          <span className="font-semibold text-slate-200">
            {title ??
              (side
                ? `${side} Monthly RSI Adjustment (2–14 Candles)`
                : 'Monthly RSI Adjustment (2–14 Candles · CE 50–100 / PE 50–0 / 70 & 30)')}
          </span>
          <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer select-none ml-1">
            <input
              type="checkbox"
              checked={value.enabled}
              onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
              className="accent-purple-500"
            />
            <span className={value.enabled ? 'text-purple-300 font-semibold' : 'text-slate-400'}>
              {value.enabled ? 'Active' : 'Off'}
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num">
          {stocks && (
            <span className="text-slate-400 inline-flex items-center gap-1">
              <BellRing className="w-3 h-3 text-purple-400" />
              <span>
                1M({value.period}) Cross 50:{' '}
                <strong className="text-sky-300">{crossedCounts.c50}</strong> · 70/30:{' '}
                <strong className="text-amber-300">{crossedCounts.c7030}</strong>
              </span>
            </span>
          )}
          {value.enabled && (
            <button
              type="button"
              onClick={() => onChange(createDefaultMonthlyRsiFilter(side))}
              className="text-slate-400 hover:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Off</span>
            </button>
          )}
        </div>
      </div>

      {/* Period Selector: 2, 3, 4, 5 ... 14 Monthly Candles */}
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[10.5px] text-slate-400 mr-1">Monthly Candles:</span>
        {MONTHLY_RSI_PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onChange({ ...value, period: p })}
            className={`w-6 h-6 rounded text-[10.5px] font-mono-num border cursor-pointer transition-colors ${
              value.period === p
                ? 'border-purple-500 bg-purple-950/60 text-purple-100 font-semibold'
                : p === 2
                ? 'border-sky-800/70 bg-[#0F172A] text-sky-300 hover:border-sky-600'
                : 'border-slate-800 bg-[#0F172A] text-slate-400 hover:text-slate-200'
            }`}
            title={`Use Monthly RSI(${p}) (${p} monthly candles)`}
          >
            {p}
          </button>
        ))}
      </div>

      {/* Quick Presets + Custom Min/Max + Cross Rule */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
        <div className="flex flex-wrap items-center gap-1 text-[10.5px] font-mono-num">
          {!isPe && (
            <>
              <button
                type="button"
                onClick={() => applyPreset(50, 100, 'NONE')}
                className={`px-2 py-1 rounded border cursor-pointer ${
                  value.enabled && value.min === 50 && value.max === 100 && value.crossRule === 'NONE'
                    ? 'border-emerald-600/80 bg-emerald-950/50 text-emerald-200 font-semibold'
                    : 'border-slate-800 bg-[#0F172A] text-slate-300 hover:border-slate-700'
                }`}
              >
                CE 50–100
              </button>
              <button
                type="button"
                onClick={() => applyPreset(70, 100, 'NONE')}
                className={`px-2 py-1 rounded border cursor-pointer ${
                  value.enabled && value.min === 70 && value.max === 100 && value.crossRule === 'NONE'
                    ? 'border-emerald-600/80 bg-emerald-950/50 text-emerald-200 font-semibold'
                    : 'border-slate-800 bg-[#0F172A] text-slate-300 hover:border-slate-700'
                }`}
              >
                CE &gt;70
              </button>
            </>
          )}
          {!isCe && (
            <>
              <button
                type="button"
                onClick={() => applyPreset(0, 50, 'NONE')}
                className={`px-2 py-1 rounded border cursor-pointer ${
                  value.enabled && value.min === 0 && value.max === 50 && value.crossRule === 'NONE'
                    ? 'border-rose-600/80 bg-rose-950/50 text-rose-200 font-semibold'
                    : 'border-slate-800 bg-[#0F172A] text-slate-300 hover:border-slate-700'
                }`}
              >
                PE 50–0
              </button>
              <button
                type="button"
                onClick={() => applyPreset(0, 30, 'NONE')}
                className={`px-2 py-1 rounded border cursor-pointer ${
                  value.enabled && value.min === 0 && value.max === 30 && value.crossRule === 'NONE'
                    ? 'border-rose-600/80 bg-rose-950/50 text-rose-200 font-semibold'
                    : 'border-slate-800 bg-[#0F172A] text-slate-300 hover:border-slate-700'
                }`}
              >
                PE &lt;30
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() =>
              applyPreset(isPe ? 0 : isCe ? 50 : 0, isPe ? 50 : 100, 'CROSS_50')
            }
            className={`px-2 py-1 rounded border cursor-pointer ${
              value.enabled && value.crossRule === 'CROSS_50'
                ? 'border-sky-500 bg-sky-950/60 text-sky-200 font-semibold'
                : 'border-slate-800 bg-[#0F172A] text-sky-300 hover:border-sky-700'
            }`}
          >
            {isCe ? 'Cross >50' : isPe ? 'Cross <50' : 'Cross 50'}
          </button>

          <button
            type="button"
            onClick={() =>
              applyPreset(isPe ? 0 : isCe ? 70 : 0, isPe ? 30 : 100, 'CROSS_70_30')
            }
            className={`px-2 py-1 rounded border cursor-pointer ${
              value.enabled && value.crossRule === 'CROSS_70_30'
                ? 'border-amber-500 bg-amber-950/50 text-amber-200 font-semibold'
                : 'border-slate-800 bg-[#0F172A] text-amber-300 hover:border-amber-700'
            }`}
          >
            {isCe ? 'Cross >70' : isPe ? 'Cross <30' : 'Cross 70/30'}
          </button>

          <button
            type="button"
            onClick={() =>
              applyPreset(isPe ? 0 : isCe ? 50 : 0, isPe ? 50 : 100, 'CROSS_ANY')
            }
            className={`px-2 py-1 rounded border cursor-pointer ${
              value.enabled && value.crossRule === 'CROSS_ANY'
                ? 'border-purple-500 bg-purple-950/60 text-purple-200 font-semibold'
                : 'border-slate-800 bg-[#0F172A] text-purple-300 hover:border-purple-700'
            }`}
          >
            Any Cross
          </button>
        </div>

        <div className="flex items-center gap-2 font-mono-num">
          <label className="inline-flex items-center gap-1">
            <span className="text-[10.5px] text-slate-400">Min</span>
            <input
              type="number"
              min="0"
              max="100"
              value={value.min}
              onFocus={(e) => e.target.select()}
              onChange={(e) =>
                onChange({
                  ...value,
                  enabled: true,
                  min: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                })
              }
              className="w-14 h-6 px-1.5 bg-[#0F172A] border border-slate-800 rounded text-slate-100 text-right"
            />
          </label>
          <span className="text-slate-600">–</span>
          <label className="inline-flex items-center gap-1">
            <span className="text-[10.5px] text-slate-400">Max</span>
            <input
              type="number"
              min="0"
              max="100"
              value={value.max}
              onFocus={(e) => e.target.select()}
              onChange={(e) =>
                onChange({
                  ...value,
                  enabled: true,
                  max: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                })
              }
              className="w-14 h-6 px-1.5 bg-[#0F172A] border border-slate-800 rounded text-slate-100 text-right"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
