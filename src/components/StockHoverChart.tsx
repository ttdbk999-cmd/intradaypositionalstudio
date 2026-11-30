import { EyeOff, Maximize2, Pin, RotateCcw, X } from 'lucide-react';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  CandleBar,
  OptionContractSnapshot,
  PremarkedLevel,
  StockAnalyticsRow,
  StockDetailResponse,
} from '../types/market.js';
import {
  computeClientWilderRsi,
  type ChartTimeframe,
} from './InteractiveCandlestickChart.js';
import { getStockFlashSignal } from '../utils/stockFlashSignal.js';
import {
  projectOptionLevelsForStrike,
  synthesizeOptionBarsForStrike,
  type StrikeQuoteOption,
} from '../utils/atmOptionProjector.js';

const HOVER_ENABLED_KEY = 'fno_hover_chart_enabled_v1';
const HOVER_TF_KEY = 'fno_hover_chart_tf_v1';
const HOVER_SCOPE_KEY = 'fno_hover_chart_scope_v1';
const CACHE_TTL_MS = 20_000;
const CARD_WIDTH = 508;
const CARD_HEIGHT = 382;
const VIEWPORT_MARGIN = 14;
const CURSOR_GAP = 22;

const CHART_TFS: ChartTimeframe[] = ['1m', '5m', '15m', '1h', '4h', '1D'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_OFFSET_MS = 19800 * 1000;

interface HoverAnchor {
  cursorX: number;
  cursorY: number;
  rectLeft: number;
  rectRight: number;
  rectTop: number;
  rectBottom: number;
}

export interface StockHoverBindProps {
  onMouseEnter: (e: React.MouseEvent<HTMLElement>) => void;
  onMouseLeave: () => void;
}

interface StockHoverContextValue {
  enabled: boolean;
  setEnabled: (next: boolean) => void;
  toggleEnabled: () => void;
  hoveredSymbol: string | null;
  dismissHover: () => void;
  getHoverProps: (symbol: string) => StockHoverBindProps;
}

const StockHoverContext = createContext<StockHoverContextValue | null>(null);

export function useStockHover(): StockHoverContextValue {
  const ctx = useContext(StockHoverContext);
  if (!ctx) {
    return {
      enabled: false,
      setEnabled: () => {},
      toggleEnabled: () => {},
      hoveredSymbol: null,
      dismissHover: () => {},
      getHoverProps: () => ({
        onMouseEnter: () => {},
        onMouseLeave: () => {},
      }),
    };
  }
  return ctx;
}

function formatIstShort(tsMs: number, tf: ChartTimeframe): string {
  const d = new Date(tsMs + IST_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTHS[d.getUTCMonth()];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (tf === '1D') return `${dd} ${mon}`;
  return `${hh}:${mm}`;
}

function formatIstFull(tsMs: number, tf: ChartTimeframe): string {
  const d = new Date(tsMs + IST_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTHS[d.getUTCMonth()];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (tf === '1D') return `${dd} ${mon}`;
  return `${dd} ${mon} ${hh}:${mm}`;
}

function formatPrice(val: number): string {
  if (!Number.isFinite(val)) return '—';
  if (val >= 1000) {
    return val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return val.toFixed(2);
}

function computeEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function computeSessionVwap(bars: CandleBar[]): number[] {
  const out: number[] = [];
  let currentDay = '';
  let cumPv = 0;
  let cumVol = 0;
  for (const b of bars) {
    const d = new Date(b.ts + IST_OFFSET_MS);
    const dk = `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
    if (dk !== currentDay) {
      currentDay = dk;
      cumPv = 0;
      cumVol = 0;
    }
    const typical = (b.high + b.low + b.close) / 3;
    const vol = Math.max(1, b.volume);
    cumPv += typical * vol;
    cumVol += vol;
    out.push(cumPv / cumVol);
  }
  return out;
}

interface MiniCandlestickSvgProps {
  bars: CandleBar[];
  cashBarsForRsi?: CandleBar[];
  optionBars?: CandleBar[];
  timeframe: ChartTimeframe;
  activeSessionDateIso?: string;
  sessionOnly?: boolean;
  levels: PremarkedLevel[];
  cashTarget: number | null;
  liveLtp: number;
  cashLiveLtp: number;
  liveDayHigh: number;
  liveDayLow: number;
  atmOptionContract?: OptionContractSnapshot;
  activeOption?: StrikeQuoteOption | null;
  lotSize?: number;
  isOptionMode?: boolean;
}

const MiniCandlestickSvg: React.FC<MiniCandlestickSvgProps> = ({
  bars,
  cashBarsForRsi,
  optionBars,
  timeframe,
  activeSessionDateIso,
  sessionOnly = true,
  levels,
  cashTarget,
  liveLtp,
  cashLiveLtp,
  liveDayHigh,
  liveDayLow,
  atmOptionContract,
  activeOption,
  lotSize,
  isOptionMode = false,
}) => {
  const clipId = useId().replace(/:/g, '');
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(64);
  const [rightOffset, setRightOffset] = useState<number>(-3);
  const [yAutoScale, setYAutoScale] = useState<boolean>(true);
  const [yManualRange, setYManualRange] = useState<{ min: number; max: number } | null>(null);
  type HoverDragMode = 'NONE' | 'PAN_2D' | 'SCALE_Y' | 'SCALE_X';
  const [dragMode, setDragMode] = useState<HoverDragMode>('NONE');
  const dragRef = useRef<{
    mode: HoverDragMode;
    startX: number;
    startY: number;
    startOffset: number;
    startVisible: number;
    startYMin: number;
    startYMax: number;
    movedVertically: boolean;
  }>({
    mode: 'NONE',
    startX: 0,
    startY: 0,
    startOffset: -3,
    startVisible: 64,
    startYMin: 0,
    startYMax: 100,
    movedVertically: false,
  });

  const { fullSeriesBars, fullRsi10Series, fullOptSeries, defaultVisibleBars } = useMemo(() => {
    if (bars.length === 0) {
      return {
        fullSeriesBars: [],
        fullRsi10Series: [],
        fullOptSeries: [],
        defaultVisibleBars: 64,
      };
    }
    const fullCopy = bars.map((b) => ({ ...b }));
    const lastFull = fullCopy[fullCopy.length - 1];
    if (lastFull && Number.isFinite(liveLtp) && liveLtp > 0) {
      lastFull.close = liveLtp;
      lastFull.high = Math.max(
        lastFull.high,
        liveLtp,
        !isOptionMode && timeframe === '1D' ? liveDayHigh : liveLtp
      );
      lastFull.low = Math.min(
        lastFull.low,
        liveLtp,
        !isOptionMode && timeframe === '1D' && liveDayLow > 0 ? liveDayLow : liveLtp
      );
    }

    const optFull =
      optionBars && optionBars.length === fullCopy.length
        ? optionBars.map((b) => ({ ...b }))
        : [];
    if (optFull.length > 0 && activeOption && activeOption.ltp > 0) {
      const lastOpt = optFull[optFull.length - 1];
      lastOpt.close = activeOption.ltp;
      lastOpt.high = Math.max(lastOpt.high, activeOption.ltp);
      lastOpt.low = Math.min(lastOpt.low, activeOption.ltp);
    }

    const rsiSource =
      cashBarsForRsi && cashBarsForRsi.length === fullCopy.length ? cashBarsForRsi : fullCopy;
    const fullRsi10 = computeClientWilderRsi(
      rsiSource.map((b) => b.close),
      10
    );

    let defaultVis = timeframe === '1m' ? 120 : timeframe === '5m' ? 75 : 56;
    if (sessionOnly && timeframe !== '1D' && activeSessionDateIso) {
      const startTodayIdx = fullCopy.findIndex(
        (b) => new Date(b.ts + IST_OFFSET_MS).toISOString().slice(0, 10) === activeSessionDateIso
      );
      if (startTodayIdx >= 0 && fullCopy.length - startTodayIdx >= 2) {
        defaultVis = Math.max(18, fullCopy.length - startTodayIdx + 3);
      }
    }

    return {
      fullSeriesBars: fullCopy,
      fullRsi10Series: fullRsi10,
      fullOptSeries: optFull,
      defaultVisibleBars: Math.min(fullCopy.length + 6, defaultVis),
    };
  }, [
    bars,
    cashBarsForRsi,
    optionBars,
    activeOption,
    liveLtp,
    liveDayHigh,
    liveDayLow,
    timeframe,
    isOptionMode,
    sessionOnly,
    activeSessionDateIso,
  ]);

  // Reset hover chart zoom/pan when timeframe, scope, or strike changes
  const resetKey = `${timeframe}-${sessionOnly}-${activeOption?.strike ?? 0}-${activeOption?.side ?? ''}`;
  useEffect(() => {
    setVisibleCount(defaultVisibleBars);
    setRightOffset(-3);
    setYAutoScale(true);
    setYManualRange(null);
    setHoverIdx(null);
    setHoverY(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const totalHoverBars = fullSeriesBars.length;
  const minVisHover = Math.min(12, Math.max(6, totalHoverBars || 12));
  const maxVisHover = Math.max(minVisHover, totalHoverBars + 16);
  const clampedVisHover = Math.max(minVisHover, Math.min(maxVisHover, Math.round(visibleCount)));
  const minRightOffHover = -Math.max(3, Math.round(clampedVisHover * 0.35));
  const maxRightOffHover = Math.max(0, totalHoverBars - Math.min(8, clampedVisHover));
  const clampedOffHover = Math.max(minRightOffHover, Math.min(maxRightOffHover, rightOffset));
  const futureSlotsHover = clampedOffHover < 0 ? Math.round(-clampedOffHover) : 0;
  const sliceEndHover = Math.min(totalHoverBars, Math.round(totalHoverBars - Math.max(0, clampedOffHover)));
  const sliceStartHover = Math.max(0, sliceEndHover - Math.max(1, clampedVisHover - futureSlotsHover));

  const fullIndicators = useMemo(() => {
    const closes = fullSeriesBars.map((b) => b.close);
    return {
      ema9: computeEma(closes, 9),
      ema21: computeEma(closes, 21),
      vwap: timeframe === '1D' ? [] : computeSessionVwap(fullSeriesBars),
    };
  }, [fullSeriesBars, timeframe]);

  const syncedBars = fullSeriesBars.slice(sliceStartHover, sliceEndHover);
  const visibleRsi10 = fullRsi10Series.slice(sliceStartHover, sliceEndHover);
  const visibleOptBars = fullOptSeries.length > 0 ? fullOptSeries.slice(sliceStartHover, sliceEndHover) : [];
  const indicators = {
    ema9: fullIndicators.ema9.slice(sliceStartHover, sliceEndHover),
    ema21: fullIndicators.ema21.slice(sliceStartHover, sliceEndHover),
    vwap: fullIndicators.vwap.length > 0 ? fullIndicators.vwap.slice(sliceStartHover, sliceEndHover) : [],
  };

  const width = 446;
  const height = 196;
  const padTop = 10;
  const padBottom = 22;
  const padLeft = 6;
  const padRight = 56;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const projectedOptionLevels = useMemo(() => {
    if (!isOptionMode || !activeOption || !atmOptionContract || cashLiveLtp <= 0) return [];
    return projectOptionLevelsForStrike(
      levels,
      activeOption,
      atmOptionContract,
      cashLiveLtp,
      cashTarget
    );
  }, [isOptionMode, levels, activeOption, atmOptionContract, cashLiveLtp, cashTarget]);

  const targetOptLevel = useMemo(
    () => projectedOptionLevels.find((l) => l.isTarget) ?? null,
    [projectedOptionLevels]
  );

  const autoScale = useMemo(() => {
    if (syncedBars.length === 0) {
      return { minP: 0, maxP: 1, maxVol: 1 };
    }
    let minP = Infinity;
    let maxP = -Infinity;
    let maxVol = 1;
    for (const b of syncedBars) {
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
      if (b.volume > maxVol) maxVol = b.volume;
    }
    if (Number.isFinite(liveLtp) && liveLtp > 0) {
      minP = Math.min(minP, liveLtp);
      maxP = Math.max(maxP, liveLtp);
    }
    if (!isOptionMode && cashTarget !== null && Number.isFinite(cashTarget)) {
      const span = Math.max(1, maxP - minP);
      if (Math.abs(cashTarget - liveLtp) <= span * 1.15) {
        minP = Math.min(minP, cashTarget);
        maxP = Math.max(maxP, cashTarget);
      }
    }
    if (isOptionMode && targetOptLevel) {
      const span = Math.max(2, maxP - minP);
      if (Math.abs(targetOptLevel.price - liveLtp) <= Math.max(span * 2.5, liveLtp * 0.4)) {
        minP = Math.min(minP, targetOptLevel.price);
        maxP = Math.max(maxP, targetOptLevel.price);
      }
    }
    const rawSpan = Math.max(0.05, maxP - minP);
    const margin = rawSpan * 0.1;
    return {
      minP: isOptionMode ? Math.max(0.05, minP - margin) : minP - margin,
      maxP: maxP + margin,
      maxVol,
    };
  }, [syncedBars, liveLtp, cashTarget, isOptionMode, targetOptLevel]);

  const scale = useMemo(
    () => ({
      minP: !yAutoScale && yManualRange ? yManualRange.min : autoScale.minP,
      maxP: !yAutoScale && yManualRange ? yManualRange.max : autoScale.maxP,
      maxVol: autoScale.maxVol,
    }),
    [yAutoScale, yManualRange, autoScale]
  );

  const yOf = useCallback(
    (price: number) => {
      const ratio = (price - scale.minP) / Math.max(1e-6, scale.maxP - scale.minP);
      return padTop + plotH - ratio * plotH;
    },
    [scale.minP, scale.maxP, plotH]
  );
  const priceOfHoverY = (y: number) =>
    scale.maxP - ((y - padTop) / Math.max(1, plotH)) * Math.max(1e-6, scale.maxP - scale.minP);

  const visibleLevels = useMemo(() => {
    const score = (
      isTarget: boolean,
      isDotted: boolean,
      confluenceCount: number,
      price: number
    ) => {
      const dist = Math.abs(price - liveLtp) / Math.max(1, liveLtp);
      if (isTarget) return -1000 + dist;
      if (!isDotted) return -200 + dist; // Primary Level Guy Electric Lemon always prioritized
      if (confluenceCount >= 2) return -100 + dist; // Confluent x2+ MTF sets next
      return dist;
    };

    if (isOptionMode) {
      return projectedOptionLevels
        .filter((lv) => lv.price >= scale.minP && lv.price <= scale.maxP)
        .sort(
          (a, b) =>
            score(a.isTarget, Boolean(a.isDotted), a.confluenceCount ?? 1, a.price) -
            score(b.isTarget, Boolean(b.isDotted), b.confluenceCount ?? 1, b.price)
        )
        .slice(0, 7)
        // Draw dotted MTF underneath and solid Electric Lemon Level Guy LAST on top
        .sort((a, b) => Number(Boolean(b.isDotted)) - Number(Boolean(a.isDotted)))
        .map((lv) => ({
          source: lv.source,
          label: lv.label || lv.source,
          price: lv.price,
          stockPrice: lv.stockPrice,
          isTarget: lv.isTarget,
          zglColor: lv.zglColor,
          confluenceCount: lv.confluenceCount ?? 1,
          isDotted: Boolean(lv.isDotted),
        }));
    }
    return levels
      .filter((lv) => lv.price >= scale.minP && lv.price <= scale.maxP)
      .sort(
        (a, b) =>
          score(
            !a.isDotted && cashTarget !== null && Math.abs(a.price - cashTarget) < 0.05,
            Boolean(a.isDotted),
            a.confluenceCount ?? 1,
            a.price
          ) -
          score(
            !b.isDotted && cashTarget !== null && Math.abs(b.price - cashTarget) < 0.05,
            Boolean(b.isDotted),
            b.confluenceCount ?? 1,
            b.price
          )
      )
      .slice(0, 6)
      .sort((a, b) => Number(Boolean(b.isDotted)) - Number(Boolean(a.isDotted)))
      .map((lv) => ({
        source: lv.source,
        label: lv.label || lv.source,
        price: lv.price,
        stockPrice: lv.price,
        isTarget: !lv.isDotted && cashTarget !== null && Math.abs(lv.price - cashTarget) < 0.05,
        zglColor: lv.zglColor,
        confluenceCount: lv.confluenceCount ?? 1,
        isDotted: Boolean(lv.isDotted),
      }));
  }, [isOptionMode, projectedOptionLevels, levels, scale.minP, scale.maxP, liveLtp, cashTarget]);

  if (syncedBars.length === 0) {
    return (
      <div className="h-[196px] flex items-center justify-center text-xs text-slate-500 bg-[#0B1120] border border-slate-800/80 rounded">
        No candle bars available for {timeframe}
      </div>
    );
  }

  const totalSlotsHover = Math.max(1, syncedBars.length + futureSlotsHover);
  const stepX = plotW / totalSlotsHover;
  const candleW = Math.max(1.2, Math.min(7.5, stepX * 0.64));

  const hoverWheelRef = useRef({
    clampedVisHover,
    clampedOffHover,
    minVisHover,
    maxVisHover,
    minRightOffHover,
    maxRightOffHover,
    minP: scale.minP,
    maxP: scale.maxP,
    stepX,
    sliceStartHover,
    totalHoverBars,
  });
  hoverWheelRef.current = {
    clampedVisHover,
    clampedOffHover,
    minVisHover,
    maxVisHover,
    minRightOffHover,
    maxRightOffHover,
    minP: scale.minP,
    maxP: scale.maxP,
    stepX,
    sliceStartHover,
    totalHoverBars,
  };

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const s = hoverWheelRef.current;
      const rect = el.getBoundingClientRect();
      const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
      const overPriceAxis = relX >= padLeft + plotW;
      if (overPriceAxis || e.altKey) {
        const factor = Math.exp(e.deltaY * 0.0022);
        const mid = (s.minP + s.maxP) / 2;
        const half = Math.max(0.15, ((s.maxP - s.minP) / 2) * factor);
        setYAutoScale(false);
        setYManualRange({ min: Math.max(0.01, mid - half), max: mid + half });
        return;
      }
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.15) {
        const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        const shift = (rawDelta / Math.max(5, s.stepX)) * 1.3;
        setRightOffset((cur) =>
          Math.max(s.minRightOffHover, Math.min(s.maxRightOffHover, cur - shift))
        );
        return;
      }
      const zoomFactor = e.deltaY > 0 ? 1.14 : 0.87;
      const nextVis = Math.max(s.minVisHover, Math.min(s.maxVisHover, s.clampedVisHover * zoomFactor));
      const ratio = Math.max(0, Math.min(1, (relX - padLeft) / Math.max(1, plotW)));
      const anchorBar = s.sliceStartHover + ratio * s.clampedVisHover;
      const nextStart = anchorBar - ratio * nextVis;
      const nextEnd = nextStart + nextVis;
      const nextOff = s.totalHoverBars - nextEnd;
      const nextMinOff = -Math.max(3, Math.round(nextVis * 0.35));
      const nextMaxOff = Math.max(0, s.totalHoverBars - Math.min(8, nextVis));
      setVisibleCount(nextVis);
      setRightOffset(Math.max(nextMinOff, Math.min(nextMaxOff, nextOff)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [plotW]);

  const buildPath = (series: number[]) => {
    if (series.length < 2) return '';
    return series
      .map((val, i) => {
        const x = padLeft + (i + 0.5) * stepX;
        const y = yOf(val);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const ema9Path = buildPath(indicators.ema9);
  const ema21Path = buildPath(indicators.ema21);
  const vwapPath = indicators.vwap.length >= 2 ? buildPath(indicators.vwap) : '';

  const gridPrices = [0.2, 0.5, 0.8].map(
    (t) => scale.minP + (scale.maxP - scale.minP) * t
  );

  const labelStep = Math.max(1, Math.floor(syncedBars.length / 4));
  const timeTicks: number[] = [];
  for (let i = 0; i < syncedBars.length; i += labelStep) {
    timeTicks.push(i);
  }
  if (timeTicks[timeTicks.length - 1] !== syncedBars.length - 1) {
    timeTicks.push(syncedBars.length - 1);
  }

  const ltpY = yOf(liveLtp);
  const hoveredBar = hoverIdx !== null ? syncedBars[hoverIdx] ?? null : null;
  const hoveredRsi10 = hoverIdx !== null ? visibleRsi10[hoverIdx] ?? null : null;
  const hoveredOptBar = hoverIdx !== null ? visibleOptBars[hoverIdx] ?? null : null;

  const handleHoverPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const svg = e.currentTarget;
    svg.setPointerCapture(e.pointerId);
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
    const relY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * height;

    let mode: HoverDragMode = 'PAN_2D';
    if (relX >= padLeft + plotW && relY <= padTop + plotH) mode = 'SCALE_Y';
    else if (relY > padTop + plotH && relX < padLeft + plotW) mode = 'SCALE_X';

    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startOffset: clampedOffHover,
      startVisible: clampedVisHover,
      startYMin: scale.minP,
      startYMax: scale.maxP,
      movedVertically: false,
    };
    setDragMode(mode);
  };

  const handleHoverPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const d = dragRef.current;
    if (d.mode !== 'NONE') {
      e.stopPropagation();
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      const scaleXRatio = width / Math.max(1, rect.width);
      const scaleYRatio = height / Math.max(1, rect.height);
      const dxSvg = dx * scaleXRatio;
      const dySvg = dy * scaleYRatio;

      if (d.mode === 'PAN_2D') {
        const barShift = dxSvg / Math.max(1.5, plotW / Math.max(1, d.startVisible));
        setRightOffset(
          Math.max(minRightOffHover, Math.min(maxRightOffHover, d.startOffset + barShift))
        );
        if (!yAutoScale || d.movedVertically || Math.abs(dy) >= 4) {
          d.movedVertically = true;
          const span = Math.max(0.05, d.startYMax - d.startYMin);
          const priceShift = (dySvg / Math.max(1, plotH)) * span;
          const nextMin = d.startYMin + priceShift;
          const nextMax = d.startYMax + priceShift;
          if (nextMax > 0.05) {
            setYAutoScale(false);
            setYManualRange({ min: Math.max(0.01, nextMin), max: Math.max(0.1, nextMax) });
          }
        }
      } else if (d.mode === 'SCALE_Y') {
        const factor = Math.exp(dy * 0.0085);
        const mid = (d.startYMin + d.startYMax) / 2;
        const half = Math.max(0.1, ((d.startYMax - d.startYMin) / 2) * factor);
        setYAutoScale(false);
        setYManualRange({ min: Math.max(0.01, mid - half), max: mid + half });
      } else if (d.mode === 'SCALE_X') {
        const factor = Math.exp(-dx * 0.006);
        setVisibleCount(Math.max(minVisHover, Math.min(maxVisHover, d.startVisible * factor)));
      }
      return;
    }

    const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
    const relY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * height;
    if (relX < padLeft || relX > padLeft + plotW || relY < padTop || relY > padTop + plotH) {
      setHoverIdx(null);
      setHoverY(null);
      return;
    }
    const rawIdx = Math.floor((relX - padLeft) / Math.max(0.1, stepX));
    setHoverIdx(rawIdx >= 0 && rawIdx < syncedBars.length ? rawIdx : null);
    setHoverY(relY);
  };

  const handleHoverPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current.mode !== 'NONE') {
      e.stopPropagation();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      dragRef.current.mode = 'NONE';
      setDragMode('NONE');
    }
  };

  const handleHoverReset = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setVisibleCount(defaultVisibleBars);
    setRightOffset(-3);
    setYAutoScale(true);
    setYManualRange(null);
  };

  const isHoverModified =
    !yAutoScale ||
    Math.abs(clampedVisHover - defaultVisibleBars) > 2 ||
    Math.abs(clampedOffHover - -3) > 1.5;

  return (
    <div
      ref={boxRef}
      className="relative bg-[#131722] border border-[#2a2e39] rounded overflow-hidden select-none touch-none"
    >
      {/* Clean Unboxed TradingView Top-Left ATM Option Legend */}
      {activeOption && !hoveredBar && (
        <div className="absolute top-1.5 left-2 z-20 pointer-events-none font-mono-num flex items-center gap-1.5">
          <span className="text-[10px] font-semibold text-[#f7931a]">ATM</span>
          <span className="text-[11px] font-semibold text-[#d1d4dc]">
            ₹{activeOption.strike.toLocaleString('en-IN')} {activeOption.side}
          </span>
          <span className="text-[11px] font-bold text-[#f7931a]">
            ₹{activeOption.ltp.toFixed(2)}
          </span>
          {activeOption.changePct !== null && (
            <span
              className={`text-[10px] font-semibold ${
                activeOption.changePct >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'
              }`}
            >
              {activeOption.changePct >= 0 ? '+' : ''}
              {activeOption.changePct.toFixed(1)}%
            </span>
          )}
        </div>
      )}

      {/* Compact OHLC + RSI(10) Readout on Crosshair Hover */}
      {hoveredBar && (
        <div className="absolute top-1.5 left-2 z-20 pointer-events-none bg-[#131722]/90 px-1.5 py-0.5 text-[10px] font-mono-num flex flex-wrap items-center gap-1.5 text-[#9598a1]">
          <span>{formatIstFull(hoveredBar.ts, timeframe)}</span>
          <span>O {formatPrice(hoveredBar.open)}</span>
          <span className="text-[#26a69a]">H {formatPrice(hoveredBar.high)}</span>
          <span className="text-[#ef5350]">L {formatPrice(hoveredBar.low)}</span>
          <span className="text-[#d1d4dc] font-semibold">C {formatPrice(hoveredBar.close)}</span>
          {hoveredRsi10 !== null && (
            <span className={hoveredRsi10 > 70 ? 'text-[#f7931a] font-semibold' : 'text-[#ab47bc]'}>
              R10 {hoveredRsi10.toFixed(0)}
            </span>
          )}
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={`w-full h-[196px] block bg-[#131722] ${
          dragMode === 'PAN_2D'
            ? 'cursor-grabbing'
            : dragMode === 'SCALE_Y'
            ? 'cursor-ns-resize'
            : dragMode === 'SCALE_X'
            ? 'cursor-ew-resize'
            : 'cursor-crosshair'
        }`}
        onPointerDown={handleHoverPointerDown}
        onPointerMove={handleHoverPointerMove}
        onPointerUp={handleHoverPointerUp}
        onPointerCancel={handleHoverPointerUp}
        onPointerLeave={() => {
          if (dragRef.current.mode === 'NONE') {
            setHoverIdx(null);
            setHoverY(null);
          }
        }}
        onDoubleClick={() => handleHoverReset()}
      >
        <defs>
          <clipPath id={`hover-clip-${clipId}`}>
            <rect x={padLeft} y={padTop} width={plotW + padRight} height={plotH} />
          </clipPath>
        </defs>
        {/* Subtle TradingView Solid Horizontal Grid */}
        {gridPrices.map((p, i) => {
          const y = yOf(p);
          return (
            <g key={i}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="#1e222d"
                strokeWidth="1"
                shapeRendering="crispEdges"
              />
              <text
                x={width - padRight + 5}
                y={y + 3}
                fill="#787b86"
                fontSize="9"
                className="font-mono-num"
              >
                {formatPrice(p)}
              </text>
            </g>
          );
        })}

        {/* Right Y-Axis Divider */}
        <line
          x1={width - padRight}
          x2={width - padRight}
          y1={padTop}
          y2={padTop + plotH}
          stroke="#2a2e39"
          strokeWidth="1"
          shapeRendering="crispEdges"
        />

        <g clipPath={`url(#hover-clip-${clipId})`}>
        {/* Volume Histogram (Bottom 18%) */}
        {syncedBars.map((b, i) => {
          const x = padLeft + (i + 0.5) * stepX;
          const volH = Math.max(1, (b.volume / scale.maxVol) * (plotH * 0.18));
          const isUp = b.close >= b.open;
          return (
            <rect
              key={`v-${i}`}
              x={x - candleW / 2}
              y={padTop + plotH - volH}
              width={candleW}
              height={volH}
              fill={isUp ? 'rgba(38,166,154,0.28)' : 'rgba(239,83,80,0.28)'}
              shapeRendering="crispEdges"
            />
          );
        })}

        {/* Selected Strike Reference Line on Cash Hover Chart */}
        {!isOptionMode &&
          activeOption &&
          activeOption.strike >= scale.minP &&
          activeOption.strike <= scale.maxP && (
            <g>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={yOf(activeOption.strike)}
                y2={yOf(activeOption.strike)}
                stroke="#F59E0B"
                strokeWidth="1"
                strokeDasharray="4 4"
                opacity="0.7"
              />
              <text
                x={padLeft + 3}
                y={Math.max(padTop + 9, yOf(activeOption.strike) - 3)}
                fill="#FBBF24"
                fontSize="8.5"
                fontWeight="600"
                className="font-mono-num"
              >
                {activeOption.moneynessTag} ₹{activeOption.strike} {activeOption.side} · Opt ₹
                {activeOption.ltp.toFixed(2)}
              </text>
            </g>
          )}

        {/* Exact zgl MTF Dotted Confluence Levels + Level Guy Electric Lemon Solid Levels */}
        {visibleLevels.map((lv, i) => {
          const y = yOf(lv.price);
          const isTarget = lv.isTarget;
          const color = isTarget
            ? '#C084FC'
            : lv.zglColor ?? (lv.isDotted ? '#008CFF' : '#E6FF00');
          return (
            <g key={`lv-${i}`}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke={color}
                strokeWidth={
                  isTarget ? 1.45 : !lv.isDotted ? 1.15 : lv.confluenceCount >= 2 ? 1.05 : 0.85
                }
                strokeDasharray={isTarget ? '5 3' : lv.isDotted ? '2 3' : undefined}
                opacity={
                  isTarget ? 0.96 : !lv.isDotted ? 0.9 : lv.confluenceCount >= 2 ? 0.85 : 0.65
                }
              />
              <text
                x={width - padRight - 4}
                y={Math.max(padTop + 9, y - 3)}
                textAnchor="end"
                fill={color}
                fontSize="8.3"
                fontWeight={isTarget || !lv.isDotted || lv.confluenceCount >= 2 ? '600' : '400'}
                className="font-mono-num"
              >
                {isTarget ? 'TARGET · ' : lv.isDotted ? '✦ ' : ''}
                {lv.label} ₹{lv.price.toFixed(1)}
                {isOptionMode ? ` (Stk ₹${lv.stockPrice.toFixed(0)})` : ''}
              </text>
            </g>
          );
        })}

        {/* 09:15 Open Reference Line in Option Mode (left-anchored so it never overlaps levels on the right) */}
        {isOptionMode &&
          activeOption &&
          activeOption.firstLtp >= scale.minP &&
          activeOption.firstLtp <= scale.maxP && (
            <g>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={yOf(activeOption.firstLtp)}
                y2={yOf(activeOption.firstLtp)}
                stroke="#94A3B8"
                strokeWidth="0.9"
                strokeDasharray="3 3"
                opacity="0.7"
              />
              <text
                x={padLeft + 3}
                y={Math.max(padTop + 9, yOf(activeOption.firstLtp) - 3)}
                textAnchor="start"
                fill="#94A3B8"
                fontSize="8.5"
                className="font-mono-num"
              >
                09:15 Opt ₹{activeOption.firstLtp.toFixed(1)}
              </text>
            </g>
          )}

        {/* EMA9, EMA21, Session VWAP */}
        {ema21Path && (
          <path d={ema21Path} fill="none" stroke="#A78BFA" strokeWidth="1.1" opacity="0.85" />
        )}
        {ema9Path && (
          <path d={ema9Path} fill="none" stroke="#F59E0B" strokeWidth="1.15" opacity="0.9" />
        )}
        {vwapPath && (
          <path
            d={vwapPath}
            fill="none"
            stroke="#22D3EE"
            strokeWidth="1.1"
            strokeDasharray="3 2"
            opacity="0.85"
          />
        )}

        {/* TradingView Crisp Candlesticks (#26a69a / #ef5350) */}
        {syncedBars.map((b, i) => {
          const x = padLeft + (i + 0.5) * stepX;
          const openY = yOf(b.open);
          const closeY = yOf(b.close);
          const highY = yOf(b.high);
          const lowY = yOf(b.low);
          const isUp = b.close >= b.open;
          const color = isUp ? '#26a69a' : '#ef5350';
          const bodyTop = Math.min(openY, closeY);
          const bodyH = Math.max(1.2, Math.abs(closeY - openY));
          return (
            <g key={`c-${i}`} shapeRendering="crispEdges">
              <line x1={x} x2={x} y1={highY} y2={lowY} stroke={color} strokeWidth="1" />
              <rect
                x={x - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyH}
                fill={color}
              />
            </g>
          );
        })}

        {/* Live LTP Line + TradingView Solid Right-Axis Tag */}
        {(() => {
          const lastBar = syncedBars[syncedBars.length - 1];
          const liveUp = !lastBar || lastBar.close >= lastBar.open;
          const liveClr = liveUp ? '#26a69a' : '#ef5350';
          return (
            <g>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={ltpY}
                y2={ltpY}
                stroke={liveClr}
                strokeWidth="1"
                strokeDasharray="2 2"
                opacity="0.85"
              />
              <rect
                x={width - padRight}
                y={Math.max(padTop, Math.min(padTop + plotH - 14, ltpY - 7))}
                width={padRight}
                height={14}
                fill={liveClr}
              />
              <text
                x={width - padRight + 5}
                y={Math.max(padTop + 10, Math.min(padTop + plotH - 4, ltpY + 3))}
                fill="#FFFFFF"
                fontSize="8.5"
                fontWeight="600"
                className="font-mono-num"
              >
                {formatPrice(liveLtp)}
              </text>
            </g>
          );
        })()}

        {/* TradingView Crosshair Line + Right-Axis Hover Price Tag */}
        {hoverIdx !== null && syncedBars[hoverIdx] && (
          <g>
            <line
              x1={padLeft + (hoverIdx + 0.5) * stepX}
              x2={padLeft + (hoverIdx + 0.5) * stepX}
              y1={padTop}
              y2={padTop + plotH}
              stroke="#787b86"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.85"
            />
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={hoverY ?? yOf(syncedBars[hoverIdx].close)}
              y2={hoverY ?? yOf(syncedBars[hoverIdx].close)}
              stroke="#787b86"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.7"
            />
            <rect
              x={width - padRight}
              y={Math.max(padTop, Math.min(padTop + plotH - 14, (hoverY ?? yOf(syncedBars[hoverIdx].close)) - 7))}
              width={padRight}
              height={14}
              fill="#363a45"
            />
            <text
              x={width - padRight + 5}
              y={Math.max(padTop + 10, Math.min(padTop + plotH - 4, (hoverY ?? yOf(syncedBars[hoverIdx].close)) + 3))}
              fill="#ffffff"
              fontSize="8.5"
              fontWeight="600"
              className="font-mono-num"
            >
              {formatPrice(hoverY !== null ? priceOfHoverY(hoverY) : syncedBars[hoverIdx].close)}
            </text>
          </g>
        )}
        </g>

        {/* Bottom Time Axis */}
        <line
          x1={padLeft}
          x2={width - padRight}
          y1={padTop + plotH}
          y2={padTop + plotH}
          stroke="#2a2e39"
          strokeWidth="1"
          shapeRendering="crispEdges"
        />
        {timeTicks.map((idx) => {
          const b = syncedBars[idx];
          if (!b) return null;
          const x = padLeft + (idx + 0.5) * stepX;
          return (
            <text
              key={`t-${idx}`}
              x={Math.min(width - padRight - 14, Math.max(padLeft + 14, x))}
              y={height - 6}
              textAnchor="middle"
              fill="#787b86"
              fontSize="8.5"
              className="font-mono-num"
            >
              {formatIstShort(b.ts, timeframe)}
            </text>
          );
        })}

        {/* Interactive Axis Drag Hit-Zones */}
        <rect
          x={padLeft + plotW}
          y={padTop}
          width={padRight}
          height={plotH}
          fill="transparent"
          className="cursor-ns-resize"
        >
          <title>Drag up/down to scale price axis · Double-click for Auto</title>
        </rect>
        <rect
          x={padLeft}
          y={padTop + plotH}
          width={plotW}
          height={padBottom}
          fill="transparent"
          className="cursor-ew-resize"
        >
          <title>Drag left/right to zoom time axis · Double-click to reset</title>
        </rect>
      </svg>

      {/* Bottom-Right Corner Auto (A) & Reset Controls */}
      <div className="absolute bottom-1 right-1 z-20 flex items-center gap-1">
        {isHoverModified && (
          <button
            type="button"
            onClick={handleHoverReset}
            onPointerDown={(e) => e.stopPropagation()}
            title="Reset hover chart view"
            className="p-0.5 rounded bg-[#131C2E]/95 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (yAutoScale) {
              setYAutoScale(false);
              setYManualRange({ min: autoScale.minP, max: autoScale.maxP });
            } else {
              setYAutoScale(true);
              setYManualRange(null);
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          title="Toggle Auto Y-Scale"
          className={`px-1 py-0 rounded text-[8.5px] font-mono-num font-bold border cursor-pointer leading-tight ${
            yAutoScale
              ? 'bg-sky-950/90 border-sky-500/60 text-sky-300'
              : 'bg-amber-500/90 border-amber-300 text-slate-950'
          }`}
        >
          A
        </button>
      </div>
    </div>
  );
};

interface StockHoverProviderProps {
  stocks: StockAnalyticsRow[];
  pinnedSymbols: Set<string>;
  suppressed: boolean;
  onSelectStock: (symbol: string) => void;
  onTogglePinSymbol: (symbol: string) => void;
  children: React.ReactNode;
}

export const StockHoverProvider: React.FC<StockHoverProviderProps> = ({
  stocks,
  pinnedSymbols,
  suppressed,
  onSelectStock,
  onTogglePinSymbol,
  children,
}) => {
  const [enabled, setEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(HOVER_ENABLED_KEY);
      if (saved === '0') return false;
    } catch {
      // Ignore storage error
    }
    return true;
  });

  const [timeframe, setTimeframeState] = useState<ChartTimeframe>(() => {
    try {
      const saved = localStorage.getItem(HOVER_TF_KEY);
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
      // Ignore storage error
    }
    return '15m';
  });

  // Strictly ATM Option Price Chart ONLY on hover (no stock cash price chart)
  const chartMode: 'OPTION' = 'OPTION';

  const [hoverScope, setHoverScopeState] = useState<'TODAY' | 'ALL'>(() => {
    try {
      const saved = localStorage.getItem(HOVER_SCOPE_KEY);
      if (saved === 'ALL') return 'ALL';
    } catch {
      // Ignore storage error
    }
    return 'TODAY';
  });

  const setHoverScope = useCallback((scope: 'TODAY' | 'ALL') => {
    setHoverScopeState(scope);
    try {
      localStorage.setItem(HOVER_SCOPE_KEY, scope);
    } catch {
      // Ignore storage error
    }
  }, []);

  const [hoveredSymbol, setHoveredSymbol] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<HoverAnchor | null>(null);
  const [detail, setDetail] = useState<StockDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const cacheRef = useRef<Map<string, { data: StockDetailResponse; fetchedAt: number }>>(new Map());
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const hoveredSymbolRef = useRef<string | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  hoveredSymbolRef.current = hoveredSymbol;

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    if (!next) {
      setHoveredSymbol(null);
      setAnchor(null);
    }
    try {
      localStorage.setItem(HOVER_ENABLED_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage error
    }
  }, []);

  const toggleEnabled = useCallback(() => {
    setEnabledState((prev) => {
      const next = !prev;
      if (!next) {
        setHoveredSymbol(null);
        setAnchor(null);
      }
      try {
        localStorage.setItem(HOVER_ENABLED_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const setTimeframe = useCallback((tf: ChartTimeframe) => {
    setTimeframeState(tf);
    try {
      localStorage.setItem(HOVER_TF_KEY, tf);
    } catch {
      // Ignore storage error
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const dismissHover = useCallback(() => {
    clearTimers();
    activeAbortRef.current?.abort();
    setHoveredSymbol(null);
    setAnchor(null);
  }, [clearTimers]);

  // Dismiss whenever full StockDetailDrawer or modal opens
  useEffect(() => {
    if (suppressed) {
      dismissHover();
    }
  }, [suppressed, dismissHover]);

  // Escape key dismisses hover preview
  useEffect(() => {
    if (!hoveredSymbol) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissHover();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hoveredSymbol, dismissHover]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      activeAbortRef.current?.abort();
    };
  }, [clearTimers]);

  // Load detail candles for hoveredSymbol (with instant LRU memory cache)
  useEffect(() => {
    if (!hoveredSymbol || suppressed || !enabled) {
      return;
    }

    const cached = cacheRef.current.get(hoveredSymbol);
    const now = Date.now();
    if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
      setDetail(cached.data);
      setLoading(false);
      setFetchError(null);
      return;
    }

    // Keep previous detail blurred or show clean skeleton while fetching
    if (cached) {
      setDetail(cached.data);
      setLoading(false);
    } else {
      setDetail(null);
      setLoading(true);
    }
    setFetchError(null);

    activeAbortRef.current?.abort();
    const ctrl = new AbortController();
    activeAbortRef.current = ctrl;

    fetch(`/api/market/stock/${encodeURIComponent(hoveredSymbol)}`, {
      signal: ctrl.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<StockDetailResponse>;
      })
      .then((data) => {
        if (ctrl.signal.aborted) return;
        cacheRef.current.set(hoveredSymbol, { data, fetchedAt: Date.now() });
        // Cap cache at 80 symbols
        if (cacheRef.current.size > 80) {
          const oldestKey = cacheRef.current.keys().next().value;
          if (oldestKey) cacheRef.current.delete(oldestKey);
        }
        setDetail(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        setLoading(false);
        setFetchError(err instanceof Error ? err.message : 'Unable to load chart');
      });

    return () => {
      ctrl.abort();
    };
  }, [hoveredSymbol, suppressed, enabled]);

  const stockMap = useMemo(() => {
    const map = new Map<string, StockAnalyticsRow>();
    for (const s of stocks) map.set(s.symbol, s);
    return map;
  }, [stocks]);

  const handleTriggerEnter = useCallback(
    (symbol: string, e: React.MouseEvent<HTMLElement>) => {
      if (!enabled || suppressed) return;
      if (typeof window !== 'undefined' && window.innerWidth < 768) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const nextAnchor: HoverAnchor = {
        cursorX: e.clientX,
        cursorY: e.clientY,
        rectLeft: rect.left,
        rectRight: rect.right,
        rectTop: rect.top,
        rectBottom: rect.bottom,
      };

      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }

      // If already showing this symbol, just keep open
      if (hoveredSymbolRef.current === symbol) {
        return;
      }

      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
      }

      // Faster switch when already scanning stocks, gentle debounce on first entry
      const delayMs = hoveredSymbolRef.current ? 55 : 130;
      openTimerRef.current = window.setTimeout(() => {
        openTimerRef.current = null;
        setAnchor(nextAnchor);
        setHoveredSymbol(symbol);
      }, delayMs);
    },
    [enabled, suppressed]
  );

  const handleTriggerLeave = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setHoveredSymbol(null);
      setAnchor(null);
    }, 185);
  }, []);

  const handleCardEnter = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const handleCardLeave = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setHoveredSymbol(null);
      setAnchor(null);
    }, 130);
  }, []);

  const getHoverProps = useCallback(
    (symbol: string): StockHoverBindProps => ({
      onMouseEnter: (e) => handleTriggerEnter(symbol, e),
      onMouseLeave: handleTriggerLeave,
    }),
    [handleTriggerEnter, handleTriggerLeave]
  );

  const ctxValue = useMemo<StockHoverContextValue>(
    () => ({
      enabled,
      setEnabled,
      toggleEnabled,
      hoveredSymbol,
      dismissHover,
      getHoverProps,
    }),
    [enabled, setEnabled, toggleEnabled, hoveredSymbol, dismissHover, getHoverProps]
  );

  // Compute non-clipping viewport coordinates opposite the cursor half so adjacent rows remain unobstructed
  const position = useMemo(() => {
    if (!anchor || typeof window === 'undefined') return null;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardW = Math.min(CARD_WIDTH, vw - VIEWPORT_MARGIN * 2);

    const placeRight = anchor.cursorX < vw * 0.52;
    let left = placeRight
      ? Math.max(anchor.cursorX + CURSOR_GAP, Math.min(anchor.rectRight + 10, vw - cardW - VIEWPORT_MARGIN))
      : Math.min(anchor.cursorX - cardW - CURSOR_GAP, Math.max(VIEWPORT_MARGIN, anchor.rectLeft - cardW - 10));

    // If element spans full width (e.g. wide table row), anchor cleanly near cursor X instead of far edge
    const elementWidth = anchor.rectRight - anchor.rectLeft;
    if (elementWidth > vw * 0.45) {
      left = placeRight ? anchor.cursorX + CURSOR_GAP : anchor.cursorX - cardW - CURSOR_GAP;
    }

    left = Math.max(VIEWPORT_MARGIN, Math.min(vw - cardW - VIEWPORT_MARGIN, left));

    let top = anchor.cursorY - CARD_HEIGHT * 0.42;
    top = Math.max(VIEWPORT_MARGIN, Math.min(vh - CARD_HEIGHT - VIEWPORT_MARGIN, top));

    return { left: Math.round(left), top: Math.round(top), width: Math.round(cardW) };
  }, [anchor]);

  const activeStock =
    hoveredSymbol ? stockMap.get(hoveredSymbol) ?? detail?.stock ?? null : null;
  const isPinned = hoveredSymbol ? pinnedSymbols.has(hoveredSymbol) : false;

  const activeHoverOption = useMemo<StrikeQuoteOption | null>(() => {
    if (!activeStock) return null;
    const opt = activeStock.option;
    const changePct =
      opt.firstLtp > 0
        ? Number((((opt.ltp - opt.firstLtp) / opt.firstLtp) * 100).toFixed(1))
        : null;
    return {
      strike: opt.strike,
      side: opt.side,
      ltp: Number(opt.ltp.toFixed(2)),
      firstLtp: Number(opt.firstLtp.toFixed(2)),
      changePct,
      lotValue: opt.lotValue ?? Math.round(opt.ltp * activeStock.lotSize),
      isAtm: true,
      moneynessTag: 'ATM',
      ivPct: opt.ivPct,
    };
  }, [activeStock]);

  return (
    <StockHoverContext.Provider value={ctxValue}>
      {children}

      {enabled && !suppressed && hoveredSymbol && position && (
        <div
          onMouseEnter={handleCardEnter}
          onMouseLeave={handleCardLeave}
          style={{
            transform: `translate3d(${position.left}px, ${position.top}px, 0)`,
            width: `${position.width}px`,
          }}
          className={`fixed top-0 left-0 z-40 rounded bg-[#0F172A] shadow-2xl shadow-black/70 overflow-hidden transition-opacity duration-150 ${
            activeStock?.positionalPriority?.isGoldHighlight
              ? 'imp-gold-flash border-2'
              : 'border border-slate-700/90'
          }`}
        >
          {/* Compact Header */}
          <div className="px-3 py-2 bg-[#131C2E] border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display font-bold text-sm text-white truncate">
                  {hoveredSymbol}
                </span>
                {activeStock && (
                  <>
                    <span
                      className={`text-[11px] font-mono-num font-semibold ${
                        activeStock.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {activeStock.side}
                    </span>
                    {activeStock.positionalPriority?.isGoldHighlight && (
                      <span className="px-1.5 py-0.2 rounded border border-amber-400/80 bg-amber-500/20 text-amber-200 text-[9.5px] font-mono-num font-bold whitespace-nowrap shrink-0">
                        IMP #{activeStock.positionalPriority.rank} · {activeStock.positionalPriority.totalScore}
                      </span>
                    )}
                    <span className="text-[11px] font-mono-num text-slate-400 truncate">
                      {activeStock.tier} · {activeStock.sector}
                    </span>
                    {(() => {
                      const flash = getStockFlashSignal(activeStock);
                      if (flash.tier === 'NONE') return null;
                      return (
                        <span
                          title={flash.tooltip}
                          className={`inline-flex items-center gap-1 text-[10.5px] font-mono-num font-semibold whitespace-nowrap shrink-0 ${flash.tagClass}`}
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
                <div className="text-[11px] font-mono-num text-slate-300 flex items-center gap-1.5 mt-0.5">
                  <span className="text-white font-semibold">₹{formatPrice(activeStock.ltp)}</span>
                  <span
                    className={
                      activeStock.liveChangePct >= 0
                        ? 'text-emerald-400 font-semibold'
                        : 'text-rose-400 font-semibold'
                    }
                  >
                    {activeStock.liveChangePct >= 0 ? '+' : ''}
                    {activeStock.liveChangePct.toFixed(2)}%
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-400">
                    H ₹{formatPrice(activeStock.dayHigh)} / L ₹{formatPrice(activeStock.dayLow)}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onTogglePinSymbol(hoveredSymbol)}
                title={isPinned ? 'Unpin from Watchlist' : 'Pin to Breakout Watchlist'}
                className={`p-1.5 rounded border transition-colors cursor-pointer ${
                  isPinned
                    ? 'border-amber-600/70 bg-amber-950/40 text-amber-300'
                    : 'border-slate-700 bg-[#0B1120] text-slate-400 hover:text-amber-300'
                }`}
              >
                <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-400/25' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  const sym = hoveredSymbol;
                  dismissHover();
                  onSelectStock(sym);
                }}
                title="Open Full Interactive Chart"
                className="px-2 py-1 rounded border border-sky-600/60 bg-sky-950/50 text-sky-200 hover:bg-sky-900/60 text-[11px] font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Full Chart</span>
              </button>
              <button
                type="button"
                onClick={() => setEnabled(false)}
                title="Turn off hover chart previews (re-enable anytime from Sidebar)"
                className="p-1.5 rounded border border-slate-700 bg-[#0B1120] text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={dismissHover}
                title="Close preview (Esc)"
                className="p-1.5 rounded border border-slate-700 bg-[#0B1120] text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Timeframe Bar + 09:15 Scope + Cash/Option Switcher */}
          <div className="px-3 py-1.5 border-b border-slate-800/80 bg-[#0F172A] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[10.5px] font-mono-num">
                {CHART_TFS.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                      timeframe === tf
                        ? 'bg-sky-700 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
              {timeframe !== '1D' && (
                <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[10px] font-mono-num">
                  <button
                    type="button"
                    onClick={() => setHoverScope('TODAY')}
                    className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                      hoverScope === 'TODAY'
                        ? 'bg-emerald-900/75 text-emerald-200 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    09:15+
                  </button>
                  <button
                    type="button"
                    onClick={() => setHoverScope('ALL')}
                    className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                      hoverScope === 'ALL'
                        ? 'bg-slate-700 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Multi
                  </button>
                </div>
              )}
              <span className="px-2 py-0.5 rounded border border-amber-600/60 bg-amber-950/40 text-amber-200 text-[10px] font-mono-num font-semibold whitespace-nowrap">
                ATM Option Chart (Est.)
              </span>
            </div>
            <div className="text-[10px] font-mono-num text-slate-400 whitespace-nowrap">
              <span className="text-amber-400">E9</span> ·{' '}
              <span className="text-cyan-300">VWAP</span>
            </div>
          </div>

          {/* Candlestick Chart Viewport */}
          <div className="p-2.5">
            {loading && !detail ? (
              <div className="h-[196px] bg-[#0B1120] border border-slate-800/80 rounded p-3 flex flex-col justify-between animate-pulse">
                <div className="flex justify-between">
                  <div className="h-2.5 w-24 bg-slate-800 rounded" />
                  <div className="h-2.5 w-14 bg-slate-800 rounded" />
                </div>
                <div className="flex items-end gap-1.5 h-28 px-2">
                  {Array.from({ length: 24 }).map((_, i) => (
                    <div
                      key={i}
                      className="flex-1 bg-slate-800/80 rounded-sm"
                      style={{ height: `${25 + ((i * 37) % 68)}%` }}
                    />
                  ))}
                </div>
                <div className="flex justify-between">
                  <div className="h-2 w-10 bg-slate-800 rounded" />
                  <div className="h-2 w-10 bg-slate-800 rounded" />
                  <div className="h-2 w-10 bg-slate-800 rounded" />
                  <div className="h-2 w-10 bg-slate-800 rounded" />
                </div>
              </div>
            ) : fetchError && !detail ? (
              <div className="h-[196px] bg-[#0B1120] border border-slate-800/80 rounded flex items-center justify-center text-xs text-rose-400">
                Could not load chart ({fetchError})
              </div>
            ) : detail && activeStock ? (
              (() => {
                const cashBars = detail.candlesByTf[timeframe] ?? detail.candlesByTf['15m'] ?? [];
                const rawOptBars =
                  detail.optionCandlesByTf?.[timeframe] ??
                  detail.optionCandlesByTf?.['15m'] ??
                  [];
                const optBars =
                  rawOptBars.length > 0
                    ? rawOptBars
                    : activeHoverOption && cashBars.length > 0 && activeStock.ltp > 0
                    ? synthesizeOptionBarsForStrike(
                        cashBars,
                        [],
                        activeHoverOption,
                        activeStock.option,
                        activeStock.ltp
                      )
                    : [];
                const liveOptLtp = activeStock.option.ltp;
                return (
                  <MiniCandlestickSvg
                    bars={optBars}
                    cashBarsForRsi={cashBars}
                    optionBars={optBars}
                    timeframe={timeframe}
                    activeSessionDateIso={detail.sessionInfo.activeSessionDateIso}
                    sessionOnly={hoverScope === 'TODAY'}
                    levels={detail.allLevels}
                    cashTarget={activeStock.cashTarget}
                    liveLtp={liveOptLtp}
                    cashLiveLtp={activeStock.ltp}
                    liveDayHigh={liveOptLtp}
                    liveDayLow={liveOptLtp}
                    atmOptionContract={activeStock.option}
                    activeOption={activeHoverOption}
                    lotSize={activeStock.lotSize}
                    isOptionMode={true}
                  />
                );
              })()
            ) : null}
          </div>

          {/* Bottom Selected Strike + Live Option Price & Stock Target Strip */}
          {activeStock && (
            <div className="px-3 py-2 border-t border-slate-800 bg-[#0B1120] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10.5px] font-mono-num">
              <div className="flex items-center gap-1.5 text-slate-300">
                <span className="text-slate-500">
                  {activeHoverOption?.moneynessTag ?? 'ATM'}
                </span>
                <span className="text-sky-300 font-bold">
                  ₹{(activeHoverOption?.strike ?? activeStock.option.strike).toLocaleString('en-IN')}{' '}
                  {activeHoverOption?.side ?? activeStock.option.side}
                </span>
                <span className="text-amber-300 font-bold">
                  @ ₹{(activeHoverOption?.ltp ?? activeStock.option.ltp).toFixed(2)}
                </span>
                <span className="text-slate-500">·</span>
                <span className="text-slate-400">
                  1L ₹
                  {(
                    activeHoverOption?.lotValue ??
                    activeStock.option.lotValue ??
                    Math.round(activeStock.option.ltp * activeStock.lotSize)
                  ).toLocaleString('en-IN')}
                </span>
              </div>

              <div className="flex items-center gap-2 text-slate-400">
                {activeStock.cashTarget !== null && activeStock.roomStatus === 'ROOM_AVAILABLE' ? (
                  <span className="text-purple-200 font-medium">
                    Target ₹{activeStock.cashTarget.toFixed(1)}
                    {activeStock.liveRoomPoints !== null && (
                      <span className="text-emerald-400">
                        {' '}
                        (+{activeStock.liveRoomPoints.toFixed(1)} pts)
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-slate-400">
                    {activeStock.roomStatus === 'TARGET_TOUCHED' ? 'Target Hit' : 'No Level'}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </StockHoverContext.Provider>
  );
};
