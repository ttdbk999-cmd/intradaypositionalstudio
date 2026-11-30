import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  CandleBar,
  LevelSource,
  OptionContractSnapshot,
  PremarkedLevel,
  SessionTimeframeInfo,
} from '../types/market.js';
import {
  formatShortRupees,
  projectOptionLevelsForStrike,
  synthesizeOptionBarsForStrike,
  type ProjectedOptionLevel,
  type StrikeQuoteOption,
} from '../utils/atmOptionProjector.js';

export type ChartTimeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1D';
export type ChartDisplayMode = 'CASH' | 'OPTION' | 'SPLIT';

interface InteractiveCandlestickChartProps {
  symbol: string;
  bars: CandleBar[];
  optionBars?: CandleBar[];
  optionContract?: OptionContractSnapshot;
  lotSize?: number;
  timeframe: ChartTimeframe;
  onChangeTimeframe: (tf: ChartTimeframe) => void;
  sessionInfo: SessionTimeframeInfo;
  levels: PremarkedLevel[];
  cashTarget: number | null;
  targetSource?: LevelSource | null;
  nextCashTarget?: number | null;
  nextTargetSource?: LevelSource | null;
  liveLtp: number;
  liveDayHigh: number;
  liveDayLow: number;
  liveChangePct: number;
  isLiveRunning: boolean;
  lastSyncedIst: string;
  isRefreshingLive: boolean;
  onManualRefreshLive: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;
  positionalDetectedAtMs?: number | null;
  positionalDetectedAtIst?: string | null;
  positionalDetectedOptionLtp?: number | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const IST_OFFSET_MS = 19800 * 1000;

const TF_SECONDS: Record<ChartTimeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1D': 86400,
};

function formatIstParts(tsMs: number) {
  const d = new Date(tsMs + IST_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTHS[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  const yy = String(yyyy).slice(-2);
  const dow = DAYS[d.getUTCDay()];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return {
    dateKey: `${yyyy}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${dd}`,
    dateShort: `${dd} ${mon}`,
    dateShortYear: `${dd} ${mon} ${yy}`,
    dateFull: `${dow}, ${dd} ${mon} ${yyyy}`,
    timeHm: `${hh}:${mm}`,
    timeHms: `${hh}:${mm}:${ss}`,
    year: String(yyyy),
    dayOfWeek: d.getUTCDay(),
    minsFromMidnight: d.getUTCHours() * 60 + d.getUTCMinutes(),
    secsFromMidnight: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds(),
  };
}

function formatPrice(val: number): string {
  if (!Number.isFinite(val)) return '—';
  if (val >= 1000) {
    return val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return val.toFixed(2);
}

function formatVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '0';
  if (vol >= 1e7) return `${(vol / 1e7).toFixed(2)}Cr`;
  if (vol >= 1e5) return `${(vol / 1e5).toFixed(2)}L`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
  return String(Math.round(vol));
}

function computeClientEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function computeClientWilderRsi(closes: number[], period = 10): number[] {
  if (closes.length === 0) return [];
  const out: number[] = new Array(closes.length).fill(50);
  if (closes.length <= period) {
    let gains = 0;
    let losses = 0;
    for (let i = 1; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses -= diff;
      const avgG = gains / i;
      const avgL = losses / i;
      out[i] = avgL === 0 ? (avgG > 0 ? 100 : 50) : Number((100 - 100 / (1 + avgG / avgL)).toFixed(2));
    }
    return out;
  }

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
    const avgG = gainSum / i;
    const avgL = lossSum / i;
    out[i] = avgL === 0 ? (avgG > 0 ? 100 : 50) : Number((100 - 100 / (1 + avgG / avgL)).toFixed(2));
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] =
    avgLoss === 0 ? (avgGain > 0 ? 100 : 50) : Number((100 - 100 / (1 + avgGain / avgLoss)).toFixed(2));

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] =
      avgLoss === 0 ? (avgGain > 0 ? 100 : 50) : Number((100 - 100 / (1 + avgGain / avgLoss)).toFixed(2));
  }
  return out;
}

function computeClientSessionVwap(bars: CandleBar[]): number[] {
  const out: number[] = [];
  let currentDate = '';
  let cumPv = 0;
  let cumVol = 0;
  for (const b of bars) {
    const dk = formatIstParts(b.ts).dateKey;
    if (dk !== currentDate) {
      currentDate = dk;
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

function computeCandleCountdown(tf: ChartTimeframe, nowMs: number): {
  isMarketOpen: boolean;
  clockText: string;
  countdownText: string | null;
} {
  const p = formatIstParts(nowMs);
  const isWeekday = p.dayOfWeek >= 1 && p.dayOfWeek <= 5;
  const marketStartSec = 9 * 3600 + 15 * 60;
  const marketEndSec = 15 * 3600 + 30 * 60;
  const isMarketOpen =
    isWeekday && p.secsFromMidnight >= marketStartSec && p.secsFromMidnight < marketEndSec;

  const clockText = `${p.dateShort} ${p.year} · ${p.timeHms} IST`;

  if (!isMarketOpen) {
    return { isMarketOpen: false, clockText, countdownText: null };
  }

  let remSec = 0;
  if (tf === '1D') {
    remSec = Math.max(0, marketEndSec - p.secsFromMidnight);
  } else if (tf === '4h') {
    const splitSec = 13 * 3600 + 15 * 60;
    remSec =
      p.secsFromMidnight < splitSec
        ? splitSec - p.secsFromMidnight
        : marketEndSec - p.secsFromMidnight;
  } else {
    const tfSec = TF_SECONDS[tf];
    const elapsedSinceOpen = Math.max(0, p.secsFromMidnight - marketStartSec);
    remSec = tfSec - (elapsedSinceOpen % tfSec);
    const remToClose = marketEndSec - p.secsFromMidnight;
    remSec = Math.min(remSec, remToClose);
  }

  const hh = Math.floor(remSec / 3600);
  const mm = Math.floor((remSec % 3600) / 60);
  const ss = remSec % 60;
  const countdownText =
    hh > 0
      ? `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
      : `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;

  return { isMarketOpen: true, clockText, countdownText };
}

function formatCandleWindow(tsMs: number, tf: ChartTimeframe): string {
  const start = formatIstParts(tsMs);
  if (tf === '1D') return start.dateFull;
  const stepMs = TF_SECONDS[tf] * 1000;
  const sessionCloseMs =
    tsMs +
    Math.max(0, 15 * 3600 + 30 * 60 - start.secsFromMidnight) * 1000;
  const endMs =
    start.secsFromMidnight < 15 * 3600 + 30 * 60
      ? Math.min(tsMs + stepMs, sessionCloseMs)
      : tsMs + stepMs;
  const end = formatIstParts(endMs);
  return `${start.timeHm}–${end.timeHm} IST`;
}

function getDefaultVisibleCount(tf: ChartTimeframe, sessionBarCount: number): number {
  if (tf === '1m') {
    // Show full current NSE session from 09:15 onward by default (up to 375 bars)
    return Math.max(120, Math.min(375, sessionBarCount > 10 ? sessionBarCount + 4 : 240));
  }
  if (tf === '5m') return 90; // > full 09:15–15:30 session (75 bars)
  if (tf === '15m') return 64; // ~2.5 sessions
  if (tf === '1h') return 50;
  if (tf === '4h') return 35;
  return 60;
}

export const InteractiveCandlestickChart: React.FC<InteractiveCandlestickChartProps> = ({
  symbol,
  bars,
  optionBars,
  optionContract,
  lotSize,
  timeframe,
  onChangeTimeframe,
  sessionInfo,
  levels,
  cashTarget,
  targetSource,
  nextCashTarget,
  nextTargetSource,
  liveLtp,
  liveDayHigh,
  liveDayLow,
  liveChangePct,
  isLiveRunning,
  lastSyncedIst,
  isRefreshingLive,
  onManualRefreshLive,
  expanded,
  onToggleExpanded,
  positionalDetectedAtMs = null,
  positionalDetectedAtIst = null,
  positionalDetectedOptionLtp = null,
}) => {
  const clipId = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState(660);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [sessionScope, setSessionScope] = useState<'ALL' | 'CURRENT_SESSION'>(() =>
    timeframe === '1D' ? 'ALL' : 'CURRENT_SESSION'
  );
  const userZoomedRef = useRef(false);

  const hasOptionSeries = Boolean(optionBars && optionBars.length > 0 && optionContract);

  // Strictly ATM Strike + ATM Option Price only for fast intraday option trading
  const activeOption: StrikeQuoteOption | null = useMemo(() => {
    if (!optionContract) return null;
    const changePct =
      optionContract.firstLtp > 0
        ? Number(
            (((optionContract.ltp - optionContract.firstLtp) / optionContract.firstLtp) * 100).toFixed(
              1
            )
          )
        : null;
    const lotValue =
      optionContract.lotValue ??
      (lotSize && lotSize > 0 ? Math.round(optionContract.ltp * lotSize) : null);
    return {
      strike: optionContract.strike,
      side: optionContract.side,
      ltp: Number(optionContract.ltp.toFixed(2)),
      firstLtp: Number(optionContract.firstLtp.toFixed(2)),
      changePct,
      lotValue,
      isAtm: true,
      moneynessTag: 'ATM',
      ivPct: optionContract.ivPct,
    };
  }, [optionContract, lotSize]);

  // Strictly ATM Option Price chart only (stock cash chart disabled per user preference)
  const effectiveMode: ChartDisplayMode = 'OPTION' as ChartDisplayMode;

  // Overlay toggles
  const [showEma, setShowEma] = useState(true);
  const [showVwap, setShowVwap] = useState(true);
  const [showLevels, setShowLevels] = useState(true);
  const [showZglMtf, setShowZglMtf] = useState(true);
  const [showVolume, setShowVolume] = useState(true);
  const [showRsi10, setShowRsi10] = useState(true);

  // Zoom & Pan state (X horizontal + Y vertical TradingView-style free movement)
  const [visibleCount, setVisibleCount] = useState(90);
  // rightOffset > 0 pans back into history; rightOffset < 0 adds future whitespace on the right
  const [rightOffset, setRightOffset] = useState(-4);
  const [yAutoScale, setYAutoScale] = useState(true);
  const [yManualRange, setYManualRange] = useState<{ min: number; max: number } | null>(null);

  // Crosshair hover state
  const [hoverLocalIdx, setHoverLocalIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);

  // Pointer drag state: free 2D pan, right price-axis vertical zoom, or bottom time-axis horizontal zoom
  type ChartDragMode = 'NONE' | 'PAN_2D' | 'SCALE_Y' | 'SCALE_X';
  const dragRef = useRef<{
    mode: ChartDragMode;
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
    startOffset: 0,
    startVisible: 90,
    startYMin: 0,
    startYMax: 100,
    movedVertically: false,
  });
  const [dragMode, setDragMode] = useState<ChartDragMode>('NONE');
  const isDragging = dragMode !== 'NONE';

  // 1-second live IST clock & candle countdown
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Measure chart width responsively for crisp 1:1 SVG rendering
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 220) setChartWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Merge live SSE quote seamlessly into the final forming cash candle
  const mergedFullCashBars = useMemo(() => {
    if (!bars || bars.length === 0) return [];
    const copy = bars.map((b) => ({ ...b }));
    const last = copy[copy.length - 1];
    if (liveLtp > 0) {
      last.close = Number(liveLtp.toFixed(2));
      last.high = Number(
        Math.max(last.high, liveLtp, timeframe === '1D' ? liveDayHigh : last.high).toFixed(2)
      );
      last.low = Number(
        Math.min(
          last.low,
          liveLtp,
          timeframe === '1D' && liveDayLow > 0 ? liveDayLow : last.low
        ).toFixed(2)
      );
    }
    return copy;
  }, [bars, liveLtp, liveDayHigh, liveDayLow, timeframe]);

  // Merge live ATM option LTP into the final forming option candle — NEVER fall back to cash candles
  const mergedFullOptionBars = useMemo(() => {
    let source: CandleBar[] = [];
    if (optionBars && optionBars.length > 0) {
      source = optionBars.map((b) => ({ ...b }));
    } else if (activeOption && optionContract && mergedFullCashBars.length > 0 && liveLtp > 0) {
      source = synthesizeOptionBarsForStrike(
        mergedFullCashBars,
        [],
        activeOption,
        optionContract,
        liveLtp
      );
    }
    if (source.length === 0) return [];
    const last = source[source.length - 1];
    if (last && activeOption && activeOption.ltp > 0) {
      last.close = Number(activeOption.ltp.toFixed(2));
      last.high = Number(Math.max(last.high, activeOption.ltp).toFixed(2));
      last.low = Number(Math.min(last.low, activeOption.ltp).toFixed(2));
    }
    return source;
  }, [optionBars, activeOption, optionContract, mergedFullCashBars, liveLtp]);

  // Primary series is strictly ATM Option price bars only
  const primaryFullBars = mergedFullOptionBars;

  // Identify indices belonging to the active trading session from sessionInfo
  const activeSessionDateIso = sessionInfo.activeSessionDateIso;
  const sessionFilterStartFullIdx = useMemo(() => {
    if (timeframe === '1D') return 0;
    const idx = primaryFullBars.findIndex(
      (b) => formatIstParts(b.ts).dateKey === activeSessionDateIso
    );
    return idx >= 0 ? idx : 0;
  }, [primaryFullBars, activeSessionDateIso, timeframe]);

  const currentSessionBarCount = useMemo(() => {
    if (timeframe === '1D') return 0;
    return primaryFullBars.filter((b) => formatIstParts(b.ts).dateKey === activeSessionDateIso)
      .length;
  }, [primaryFullBars, activeSessionDateIso, timeframe]);

  // Reset scope, zoom, pan & Y-auto-scale when symbol or timeframe changes
  useEffect(() => {
    userZoomedRef.current = false;
    setRightOffset(-4);
    setYAutoScale(true);
    setYManualRange(null);
    setHoverLocalIdx(null);
    setHoverY(null);
    if (timeframe === '1D') {
      setSessionScope('ALL');
      setVisibleCount(getDefaultVisibleCount('1D', 0));
    } else {
      setSessionScope('CURRENT_SESSION');
      setVisibleCount(
        Math.max(16, (currentSessionBarCount || getDefaultVisibleCount(timeframe, 0)) + 4)
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, timeframe]);

  // Keep full 09:15 -> Live session fitted as fresh bars load unless user manually zoomed/panned
  useEffect(() => {
    if (
      timeframe !== '1D' &&
      sessionScope === 'CURRENT_SESSION' &&
      currentSessionBarCount >= 2 &&
      !userZoomedRef.current
    ) {
      setVisibleCount(Math.max(16, currentSessionBarCount + 4));
      setRightOffset(-4);
    }
  }, [timeframe, sessionScope, currentSessionBarCount]);

  // Precompute indicators across the FULL series so EMA / VWAP / RSI(10) stay accurate at 09:15 and when zoomed
  const { ema9Full, ema21Full, vwapFull, rsi10Full, optEma9Full } = useMemo(() => {
    const closes = primaryFullBars.map((b) => b.close);
    const cashCloses = mergedFullCashBars.map((b) => b.close);
    const optCloses = mergedFullOptionBars.map((b) => b.close);
    return {
      ema9Full: computeClientEma(closes, 9),
      ema21Full: computeClientEma(closes, 21),
      vwapFull: timeframe === '1D' ? [] : computeClientSessionVwap(primaryFullBars),
      // Always compute RSI(10) on cash closes for reliable signal highlighting (and option closes if pure option view)
      rsi10Full: computeClientWilderRsi(
        effectiveMode === 'OPTION' ? closes : cashCloses,
        10
      ),
      optEma9Full: computeClientEma(optCloses, 9),
    };
  }, [primaryFullBars, mergedFullCashBars, mergedFullOptionBars, timeframe, effectiveMode]);

  const canFilterCurrentSession = timeframe !== '1D' && currentSessionBarCount >= 2;
  const effectiveSessionScope =
    sessionScope === 'CURRENT_SESSION' && canFilterCurrentSession ? 'CURRENT_SESSION' : 'ALL';

  const baseSliceOffset =
    effectiveSessionScope === 'CURRENT_SESSION' ? sessionFilterStartFullIdx : 0;

  const mergedBars = primaryFullBars.slice(baseSliceOffset);
  const mergedCashScoped = mergedFullCashBars.slice(baseSliceOffset);
  const mergedOptScoped =
    mergedFullOptionBars.length === primaryFullBars.length
      ? mergedFullOptionBars.slice(baseSliceOffset)
      : [];
  const ema9All = ema9Full.slice(baseSliceOffset);
  const ema21All = ema21Full.slice(baseSliceOffset);
  const vwapAll = vwapFull.slice(baseSliceOffset);
  const rsi10All = rsi10Full.slice(baseSliceOffset);
  const optEma9All =
    optEma9Full.length === primaryFullBars.length ? optEma9Full.slice(baseSliceOffset) : [];

  const totalBars = mergedBars.length;
  const minVisibleBars = Math.min(12, Math.max(6, totalBars || 12));
  const maxVisibleBars = Math.max(minVisibleBars, (totalBars || 12) + 24);
  const clampedVisible = Math.max(minVisibleBars, Math.min(maxVisibleBars, Math.round(visibleCount)));
  const minRightOffset = -Math.max(4, Math.round(clampedVisible * 0.38));
  const maxRightOffset = Math.max(0, totalBars - Math.min(8, clampedVisible));
  const clampedOffset = Math.max(minRightOffset, Math.min(maxRightOffset, rightOffset));
  const futureWhitespaceBars = clampedOffset < 0 ? Math.round(-clampedOffset) : 0;
  const endIdx = Math.min(totalBars, Math.round(totalBars - Math.max(0, clampedOffset)));
  const startIdx = Math.max(0, endIdx - Math.max(1, clampedVisible - futureWhitespaceBars));

  const visibleBars = mergedBars.slice(startIdx, endIdx);
  const visibleCashBars = mergedCashScoped.slice(startIdx, endIdx);
  const visibleOptBars = mergedOptScoped.slice(startIdx, endIdx);
  const visibleEma9 = ema9All.slice(startIdx, endIdx);
  const visibleEma21 = ema21All.slice(startIdx, endIdx);
  const visibleVwap = vwapAll.slice(startIdx, endIdx);
  const visibleRsi10 = rsi10All.slice(startIdx, endIdx);
  const visibleOptEma9 = optEma9All.slice(startIdx, endIdx);

  const rsiGt70VisibleCount = useMemo(
    () => visibleRsi10.filter((v) => v > 70).length,
    [visibleRsi10]
  );

  // Locate where the current NSE session starts inside visibleBars for canvas shading
  const currentSessionVisibleStartIdx = useMemo(() => {
    if (timeframe === '1D' || visibleBars.length === 0) return -1;
    return visibleBars.findIndex((b) => formatIstParts(b.ts).dateKey === activeSessionDateIso);
  }, [visibleBars, activeSessionDateIso, timeframe]);

  // Visible chart Date/Time span label
  const visibleSpanLabel = useMemo(() => {
    if (visibleBars.length === 0) return '—';
    const first = formatIstParts(visibleBars[0].ts);
    const last = formatIstParts(visibleBars[visibleBars.length - 1].ts);
    if (timeframe === '1D') {
      return `${first.dateShortYear} → ${last.dateShortYear}`;
    }
    if (first.dateKey === last.dateKey) {
      return `${first.dateShortYear} · ${first.timeHm}–${last.timeHm} IST`;
    }
    return `${first.dateShort} ${first.timeHm} → ${last.dateShort} ${last.timeHm} IST`;
  }, [visibleBars, timeframe]);

  // Multi-pane vertical layout geometry
  const showSplitOptionPane = effectiveMode === 'SPLIT' && visibleOptBars.length === visibleBars.length && visibleOptBars.length > 0;
  const padLeft = 10;
  const padRight = 76;
  const padTop = 16;
  const padBottom = 38;
  const plotW = Math.max(160, chartWidth - padLeft - padRight);

  const mainPriceH = expanded
    ? showSplitOptionPane
      ? 245
      : 325
    : showSplitOptionPane
    ? 190
    : 245;
  const volBandH = showVolume ? (showSplitOptionPane ? 38 : 50) : 0;
  const volGap = showVolume ? 8 : 0;
  const volTopY = padTop + mainPriceH + volGap;

  const optGap = showSplitOptionPane ? 14 : 0;
  const optPaneH = showSplitOptionPane ? (expanded ? 150 : 122) : 0;
  const optTopY = volTopY + volBandH + optGap;

  const rsiGap = showRsi10 ? 12 : 0;
  const rsiPaneH = showRsi10 ? 68 : 0;
  const rsiTopY = optTopY + optPaneH + rsiGap;

  const totalPlotBottomY = rsiTopY + rsiPaneH;
  const plotH = totalPlotBottomY - padTop;
  const chartHeight = totalPlotBottomY + padBottom;

  // Map exact Level Guy (Electric Lemon) + zgl MTF joined levels to option prices for the selected strike
  const optionLevels = useMemo<ProjectedOptionLevel[]>(() => {
    if (!showLevels || !optionContract || !activeOption || liveLtp <= 0) return [];
    const projected = projectOptionLevelsForStrike(
      levels,
      activeOption,
      optionContract,
      liveLtp,
      cashTarget,
      nextCashTarget
    );
    return showZglMtf ? projected : projected.filter((l) => !l.isDotted || l.isTarget || l.isNext);
  }, [
    showLevels,
    showZglMtf,
    levels,
    activeOption,
    optionContract,
    liveLtp,
    cashTarget,
    nextCashTarget,
  ]);

  const targetOptionLevel = useMemo(
    () => optionLevels.find((l) => l.isTarget) ?? null,
    [optionLevels]
  );

  const nextOptionLevel = useMemo(
    () => optionLevels.find((l) => l.isNext && !l.isTarget) ?? null,
    [optionLevels]
  );

  const nearestSupportOptionLevel = useMemo(() => {
    if (!activeOption) return null;
    const below = optionLevels
      .filter((l) => l.price < activeOption.ltp * 0.995)
      .sort((a, b) => b.price - a.price);
    return below[0] ?? null;
  }, [optionLevels, activeOption]);

  const nearestResistanceOptionLevel = useMemo(() => {
    if (!activeOption) return null;
    const above = optionLevels
      .filter((l) => !l.isTarget && l.price > activeOption.ltp * 1.005)
      .sort((a, b) => a.price - b.price);
    return above[0] ?? null;
  }, [optionLevels, activeOption]);

  // Main price Y-scale (auto-fitted by default, freely adjustable up/down or via right price axis)
  const { autoMinP, autoMaxP, maxVol } = useMemo(() => {
    if (visibleBars.length === 0) return { autoMinP: 0, autoMaxP: 100, maxVol: 1 };
    let lo = Infinity;
    let hi = -Infinity;
    let mv = 1;
    for (let i = 0; i < visibleBars.length; i++) {
      const b = visibleBars[i];
      if (b.low < lo) lo = b.low;
      if (b.high > hi) hi = b.high;
      if (b.volume > mv) mv = b.volume;
      if (showEma && visibleEma9[i] != null) {
        if (visibleEma9[i] < lo) lo = visibleEma9[i];
        if (visibleEma9[i] > hi) hi = visibleEma9[i];
      }
      if (showEma && visibleEma21[i] != null) {
        if (visibleEma21[i] < lo) lo = visibleEma21[i];
        if (visibleEma21[i] > hi) hi = visibleEma21[i];
      }
    }
    if (effectiveMode === 'OPTION' && activeOption) {
      if (activeOption.firstLtp > 0) {
        lo = Math.min(lo, activeOption.firstLtp);
        hi = Math.max(hi, activeOption.firstLtp);
      }
      if (showLevels) {
        const baseSpan = Math.max(2, hi - lo);
        const maxExpand = Math.max(baseSpan * 3.5, activeOption.ltp * 0.48);
        const tryFrame = (lvl: ProjectedOptionLevel | null) => {
          if (!lvl) return;
          if (Math.abs(lvl.price - activeOption.ltp) <= maxExpand) {
            lo = Math.min(lo, lvl.price);
            hi = Math.max(hi, lvl.price);
          }
        };
        tryFrame(targetOptionLevel);
        tryFrame(nearestSupportOptionLevel);
        tryFrame(nearestResistanceOptionLevel);
      }
    }
    const rawSpan = Math.max(0.05, hi - lo);
    return {
      autoMinP: effectiveMode === 'OPTION' ? Math.max(0.05, lo - rawSpan * 0.11) : lo - rawSpan * 0.11,
      autoMaxP: hi + rawSpan * 0.14, // extra top headroom for gold ◆ RSI(10)>70 symbols
      maxVol: mv,
    };
  }, [
    visibleBars,
    visibleEma9,
    visibleEma21,
    showEma,
    showLevels,
    effectiveMode,
    activeOption,
    targetOptionLevel,
    nearestSupportOptionLevel,
    nearestResistanceOptionLevel,
  ]);

  const minP = !yAutoScale && yManualRange ? yManualRange.min : autoMinP;
  const maxP = !yAutoScale && yManualRange ? yManualRange.max : autoMaxP;
  const spanP = Math.max(0.01, maxP - minP);
  const yOfPrice = (price: number) => padTop + ((maxP - price) / spanP) * mainPriceH;
  const priceOfY = (y: number) => maxP - ((y - padTop) / Math.max(1, mainPriceH)) * spanP;

  // Split Option Pane Y-scale (smartly frames active Target option level when nearby)
  const { optMinP, optMaxP } = useMemo(() => {
    if (!showSplitOptionPane || visibleOptBars.length === 0) {
      return { optMinP: 0, optMaxP: 100 };
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < visibleOptBars.length; i++) {
      const b = visibleOptBars[i];
      if (b.low < lo) lo = b.low;
      if (b.high > hi) hi = b.high;
    }
    if (activeOption) {
      if (activeOption.firstLtp > 0) {
        lo = Math.min(lo, activeOption.firstLtp);
        hi = Math.max(hi, activeOption.firstLtp);
      }
      if (showLevels && targetOptionLevel) {
        const baseSpan = Math.max(2, hi - lo);
        if (Math.abs(targetOptionLevel.price - activeOption.ltp) <= baseSpan * 1.5) {
          lo = Math.min(lo, targetOptionLevel.price);
          hi = Math.max(hi, targetOptionLevel.price);
        }
      }
    }
    const rawSpan = Math.max(0.1, hi - lo);
    return {
      optMinP: Math.max(0.05, lo - rawSpan * 0.1),
      optMaxP: hi + rawSpan * 0.14,
    };
  }, [showSplitOptionPane, visibleOptBars, activeOption, showLevels, targetOptionLevel]);

  const optSpanP = Math.max(0.05, optMaxP - optMinP);
  const yOfOpt = (price: number) => optTopY + ((optMaxP - price) / optSpanP) * optPaneH;
  const optPriceOfY = (y: number) => optMaxP - ((y - optTopY) / Math.max(1, optPaneH)) * optSpanP;

  // RSI(10) Sub-Pane Y-scale (0 to 100)
  const yOfRsi = (rsi: number) => {
    const clamped = Math.max(0, Math.min(100, rsi));
    return rsiTopY + ((100 - clamped) / 100) * rsiPaneH;
  };

  const totalSlots = Math.max(1, visibleBars.length + futureWhitespaceBars);
  const stepX = plotW / totalSlots;
  const bodyW = Math.max(1.4, Math.min(14, stepX * 0.62));
  const xOfIndex = (idx: number) => padLeft + idx * stepX + stepX / 2;

  // Build SVG polylines
  const buildPath = (series: number[], yFn: (v: number) => number) =>
    series
      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOfIndex(i).toFixed(1)} ${yFn(v).toFixed(1)}`)
      .join(' ');

  const ema9Path = showEma && visibleEma9.length > 1 ? buildPath(visibleEma9, yOfPrice) : '';
  const ema21Path = showEma && visibleEma21.length > 1 ? buildPath(visibleEma21, yOfPrice) : '';
  const vwapPath =
    showVwap && timeframe !== '1D' && visibleVwap.length > 1
      ? buildPath(visibleVwap, yOfPrice)
      : '';
  const optEma9Path =
    showSplitOptionPane && showEma && visibleOptEma9.length > 1
      ? buildPath(visibleOptEma9, yOfOpt)
      : '';
  const rsi10Path =
    showRsi10 && visibleRsi10.length > 1 ? buildPath(visibleRsi10, yOfRsi) : '';

  // Build shaded polygon segments where RSI(10) > 70
  const rsiGt70Areas = useMemo(() => {
    if (!showRsi10 || visibleRsi10.length < 2) return [];
    const y70 = yOfRsi(70);
    const polys: string[] = [];
    for (let i = 0; i < visibleRsi10.length - 1; i++) {
      const r1 = visibleRsi10[i];
      const r2 = visibleRsi10[i + 1];
      if (r1 <= 70 && r2 <= 70) continue;
      const x1 = xOfIndex(i);
      const x2 = xOfIndex(i + 1);
      if (r1 > 70 && r2 > 70) {
        polys.push(
          `${x1.toFixed(1)},${y70.toFixed(1)} ${x1.toFixed(1)},${yOfRsi(r1).toFixed(1)} ${x2.toFixed(1)},${yOfRsi(r2).toFixed(1)} ${x2.toFixed(1)},${y70.toFixed(1)}`
        );
      } else {
        const t = (70 - r1) / (r2 - r1);
        const xm = x1 + t * (x2 - x1);
        if (r1 > 70) {
          polys.push(
            `${x1.toFixed(1)},${y70.toFixed(1)} ${x1.toFixed(1)},${yOfRsi(r1).toFixed(1)} ${xm.toFixed(1)},${y70.toFixed(1)}`
          );
        } else {
          polys.push(
            `${xm.toFixed(1)},${y70.toFixed(1)} ${x2.toFixed(1)},${yOfRsi(r2).toFixed(1)} ${x2.toFixed(1)},${y70.toFixed(1)}`
          );
        }
      }
    }
    return polys;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRsi10, visibleRsi10, rsiTopY, rsiPaneH, plotW, stepX]);

  // Horizontal Y-axis price ticks (5 levels for main pane)
  const yTicks = useMemo(() => {
    const ticks: number[] = [];
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      ticks.push(maxP - (spanP * i) / steps);
    }
    return ticks;
  }, [maxP, spanP]);

  // Option Pane Y-axis ticks (3 levels)
  const optYTicks = useMemo(() => {
    if (!showSplitOptionPane) return [];
    const ticks: number[] = [];
    const steps = 3;
    for (let i = 0; i <= steps; i++) {
      ticks.push(optMaxP - (optSpanP * i) / steps);
    }
    return ticks;
  }, [showSplitOptionPane, optMaxP, optSpanP]);

  // X-axis time & date ticks
  const xTickIndices = useMemo(() => {
    if (visibleBars.length === 0) return [];
    const targetTicks = Math.max(4, Math.min(8, Math.floor(plotW / 86)));
    const stride = Math.max(1, Math.floor((visibleBars.length - 1) / Math.max(1, targetTicks - 1)));
    const idxs: number[] = [];
    for (let i = 0; i < visibleBars.length; i += stride) {
      idxs.push(i);
    }
    const lastIdx = visibleBars.length - 1;
    if (
      idxs[idxs.length - 1] !== lastIdx &&
      lastIdx - idxs[idxs.length - 1] >= Math.ceil(stride * 0.45)
    ) {
      idxs.push(lastIdx);
    }
    return idxs;
  }, [visibleBars.length, plotW]);

  // Day-separator vertical lines on intraday charts
  const dayBoundaryIndices = useMemo(() => {
    if (timeframe === '1D' || visibleBars.length < 2) return [];
    const out: { idx: number; dateShort: string }[] = [];
    let prevDate = formatIstParts(visibleBars[0].ts).dateKey;
    for (let i = 1; i < visibleBars.length; i++) {
      const p = formatIstParts(visibleBars[i].ts);
      if (p.dateKey !== prevDate) {
        out.push({ idx: i, dateShort: p.dateShort });
        prevDate = p.dateKey;
      }
    }
    return out;
  }, [visibleBars, timeframe]);

  // Locate exact positional detection bar inside visibleBars (vertical gold DET marker)
  const detectionMarker = useMemo(() => {
    if (!positionalDetectedAtMs || visibleBars.length === 0) return null;
    const stepMs = TF_SECONDS[timeframe] * 1000;
    const maxTolMs = Math.max(stepMs * 1.15, 15 * 60 * 1000);
    let bestIdx = -1;
    let bestDiff = Infinity;
    for (let i = 0; i < visibleBars.length; i++) {
      const b = visibleBars[i];
      const nextTs = i + 1 < visibleBars.length ? visibleBars[i + 1].ts : b.ts + stepMs;
      if (positionalDetectedAtMs >= b.ts && positionalDetectedAtMs < nextTs) {
        bestIdx = i;
        bestDiff = 0;
        break;
      }
      const diff = Math.abs(b.ts - positionalDetectedAtMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx < 0 || bestDiff > maxTolMs) return null;
    const bar = visibleBars[bestIdx];
    const price =
      positionalDetectedOptionLtp != null && positionalDetectedOptionLtp > 0
        ? positionalDetectedOptionLtp
        : bar.close;
    const label = positionalDetectedAtIst
      ? `DET ${positionalDetectedAtIst}`
      : `DET ${formatIstParts(positionalDetectedAtMs).timeHms}`;
    return { idx: bestIdx, price, label };
  }, [
    positionalDetectedAtMs,
    positionalDetectedAtIst,
    positionalDetectedOptionLtp,
    visibleBars,
    timeframe,
  ]);

  const relevantLevels = useMemo(
    () =>
      effectiveMode !== 'OPTION' && showLevels
        ? levels.filter(
            (lvl) => lvl.price >= minP && lvl.price <= maxP && (showZglMtf || !lvl.isDotted)
          )
        : [],
    [effectiveMode, levels, minP, maxP, showLevels, showZglMtf]
  );

  // Active candle (hovered candle or latest live forming candle)
  const activeLocalIdx =
    hoverLocalIdx !== null && hoverLocalIdx >= 0 && hoverLocalIdx < visibleBars.length
      ? hoverLocalIdx
      : visibleBars.length - 1;
  const activeBar = visibleBars[activeLocalIdx] ?? null;
  const activeCashBar = visibleCashBars[activeLocalIdx] ?? null;
  const activeOptBar = visibleOptBars[activeLocalIdx] ?? null;
  const activeRsi10 = visibleRsi10[activeLocalIdx] ?? null;
  const activeIsRsiGt70 = activeRsi10 !== null && activeRsi10 > 70;
  const isHovering = hoverLocalIdx !== null && activeBar !== null;
  const isActiveLiveBar =
    activeBar !== null && startIdx + activeLocalIdx === mergedBars.length - 1;
  const activePrevClose =
    activeLocalIdx > 0
      ? visibleBars[activeLocalIdx - 1].close
      : startIdx > 0
      ? mergedBars[startIdx - 1].close
      : activeBar?.open ?? 0;
  const activeBarPct =
    activeBar && activePrevClose > 0
      ? ((activeBar.close - activePrevClose) / activePrevClose) * 100
      : 0;
  const activeParts = activeBar ? formatIstParts(activeBar.ts) : null;

  const liveBar = mergedBars[mergedBars.length - 1] ?? null;
  const liveBarUp = liveBar ? liveBar.close >= liveBar.open : liveChangePct >= 0;
  const livePriceY = liveBar ? yOfPrice(liveBar.close) : null;
  const livePriceInView =
    livePriceY !== null && livePriceY >= padTop - 6 && livePriceY <= padTop + mainPriceH + 6;

  const liveOptBar = mergedOptScoped[mergedOptScoped.length - 1] ?? null;
  const liveOptY = liveOptBar && showSplitOptionPane ? yOfOpt(liveOptBar.close) : null;
  const liveOptInView =
    liveOptY !== null && liveOptY >= optTopY - 4 && liveOptY <= optTopY + optPaneH + 4;

  const latestRsi10 = rsi10All.length > 0 ? rsi10All[rsi10All.length - 1] : null;
  const latestRsiY = latestRsi10 !== null && showRsi10 ? yOfRsi(latestRsi10) : null;

  const { isMarketOpen, clockText, countdownText } = computeCandleCountdown(timeframe, nowMs);

  // Latest layout/scale ref for smooth non-passive wheel listener
  const wheelStateRef = useRef({
    clampedVisible,
    clampedOffset,
    minVisibleBars,
    maxVisibleBars,
    minRightOffset,
    maxRightOffset,
    minP,
    maxP,
    padLeft,
    plotW,
    stepX,
    totalBars,
    primaryTotal: primaryFullBars.length,
    effectiveSessionScope,
    startIdx,
  });
  wheelStateRef.current = {
    clampedVisible,
    clampedOffset,
    minVisibleBars,
    maxVisibleBars,
    minRightOffset,
    maxRightOffset,
    minP,
    maxP,
    padLeft,
    plotW,
    stepX,
    totalBars,
    primaryTotal: primaryFullBars.length,
    effectiveSessionScope,
    startIdx,
  };

  // True non-passive wheel listener: cursor-anchored X zoom, Shift/horizontal swipe pan, Alt/axis wheel Y zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const s = wheelStateRef.current;
      const rect = el.getBoundingClientRect();
      const rx = e.clientX - rect.left;
      const overPriceAxis = rx >= s.padLeft + s.plotW;

      // 1) Alt + wheel or wheel over right price axis => vertical price scale zoom
      if (overPriceAxis || e.altKey) {
        const factor = Math.exp(e.deltaY * 0.0022);
        const mid = (s.minP + s.maxP) / 2;
        const half = Math.max(0.15, ((s.maxP - s.minP) / 2) * factor);
        setYAutoScale(false);
        setYManualRange({ min: Math.max(0.01, mid - half), max: mid + half });
        return;
      }

      userZoomedRef.current = true;

      // 2) Horizontal trackpad swipe or Shift + wheel => horizontal pan
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.15) {
        const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        const barShift = (rawDelta / Math.max(5, s.stepX)) * 1.4;
        const desired = s.clampedOffset - barShift;
        if (
          s.effectiveSessionScope === 'CURRENT_SESSION' &&
          desired > s.maxRightOffset &&
          s.primaryTotal > s.totalBars
        ) {
          setSessionScope('ALL');
          const nextMax = Math.max(0, s.primaryTotal - Math.min(8, s.clampedVisible));
          setRightOffset(Math.min(nextMax, desired));
        } else {
          setRightOffset(Math.max(s.minRightOffset, Math.min(s.maxRightOffset, desired)));
        }
        return;
      }

      // 3) Standard vertical wheel => TradingView cursor-anchored horizontal zoom
      const zoomFactor = e.deltaY > 0 ? 1.14 : 0.87;
      // Auto-unlock full multi-day history when zooming out beyond current session bars
      let availTotal = s.totalBars;
      if (
        zoomFactor > 1 &&
        s.effectiveSessionScope === 'CURRENT_SESSION' &&
        s.clampedVisible * zoomFactor > s.totalBars &&
        s.primaryTotal > s.totalBars
      ) {
        setSessionScope('ALL');
        availTotal = s.primaryTotal;
      }
      const nextMaxVis = Math.max(s.minVisibleBars, availTotal + 24);
      const nextVis = Math.max(s.minVisibleBars, Math.min(nextMaxVis, s.clampedVisible * zoomFactor));
      const ratioFromLeft = Math.max(0, Math.min(1, (rx - s.padLeft) / Math.max(1, s.plotW)));
      const anchorSlot = ratioFromLeft * s.clampedVisible;
      const anchorBar = s.startIdx + anchorSlot;
      const nextStart = anchorBar - ratioFromLeft * nextVis;
      const nextEnd = nextStart + nextVis;
      const nextOffset = availTotal - nextEnd;
      const nextMinOff = -Math.max(4, Math.round(nextVis * 0.38));
      const nextMaxOff = Math.max(0, availTotal - Math.min(8, nextVis));

      setVisibleCount(nextVis);
      setRightOffset(Math.max(nextMinOff, Math.min(nextMaxOff, nextOffset)));
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Pointer interaction handlers (free 2D pan, draggable right price axis, draggable bottom time axis)
  const updateHoverFromClient = (clientX: number, clientY: number, svgEl: SVGSVGElement) => {
    const rect = svgEl.getBoundingClientRect();
    const rx = clientX - rect.left;
    const ry = clientY - rect.top;
    if (rx < padLeft || rx > padLeft + plotW || ry < padTop || ry > totalPlotBottomY) {
      setHoverLocalIdx(null);
      setHoverY(null);
      return;
    }
    const rawIdx = Math.floor((rx - padLeft) / Math.max(0.1, stepX));
    if (rawIdx < 0 || rawIdx >= visibleBars.length) {
      setHoverLocalIdx(null);
      setHoverY(Math.max(padTop, Math.min(totalPlotBottomY, ry)));
      return;
    }
    setHoverLocalIdx(rawIdx);
    setHoverY(Math.max(padTop, Math.min(totalPlotBottomY, ry)));
  };

  const canPanEarlier =
    clampedOffset < maxRightOffset ||
    (effectiveSessionScope === 'CURRENT_SESSION' && primaryFullBars.length > totalBars);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const svg = e.currentTarget;
    svg.setPointerCapture(e.pointerId);
    const rect = svg.getBoundingClientRect();
    const rx = e.clientX - rect.left;
    const ry = e.clientY - rect.top;

    let mode: ChartDragMode = 'PAN_2D';
    if (rx >= padLeft + plotW && ry >= padTop && ry <= padTop + mainPriceH) {
      mode = 'SCALE_Y';
    } else if (ry >= totalPlotBottomY && rx >= padLeft && rx <= padLeft + plotW) {
      mode = 'SCALE_X';
    }

    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startOffset: clampedOffset,
      startVisible: clampedVisible,
      startYMin: minP,
      startYMax: maxP,
      movedVertically: false,
    };
    setDragMode(mode);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (d.mode !== 'NONE') {
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;

      if (d.mode === 'PAN_2D') {
        userZoomedRef.current = true;
        // 1) Horizontal pan back & forth (auto-expands to Multi-Day history seamlessly + allows right whitespace)
        const barShift = dx / Math.max(1.8, plotW / Math.max(1, d.startVisible));
        const desiredOffset = d.startOffset + barShift;
        if (
          effectiveSessionScope === 'CURRENT_SESSION' &&
          desiredOffset > maxRightOffset &&
          primaryFullBars.length > totalBars
        ) {
          setSessionScope('ALL');
          const nextMax = Math.max(0, primaryFullBars.length - Math.min(8, clampedVisible));
          setRightOffset(Math.max(minRightOffset, Math.min(nextMax, desiredOffset)));
        } else {
          setRightOffset(Math.max(minRightOffset, Math.min(maxRightOffset, desiredOffset)));
        }

        // 2) Vertical pan up & down freely (unlocks auto-scale once dragged >= 5px vertically)
        if (!yAutoScale || d.movedVertically || Math.abs(dy) >= 5) {
          d.movedVertically = true;
          const span = Math.max(0.05, d.startYMax - d.startYMin);
          const priceShift = (dy / Math.max(1, mainPriceH)) * span;
          const nextMin = d.startYMin + priceShift;
          const nextMax = d.startYMax + priceShift;
          if (nextMax > 0.05) {
            setYAutoScale(false);
            setYManualRange({
              min: Math.max(0.01, nextMin),
              max: Math.max(0.1, nextMax),
            });
          }
        }
      } else if (d.mode === 'SCALE_Y') {
        // Dragging right price axis UP zooms in vertically; DOWN zooms out vertically
        const factor = Math.exp(dy * 0.008);
        const mid = (d.startYMin + d.startYMax) / 2;
        const half = Math.max(0.1, ((d.startYMax - d.startYMin) / 2) * factor);
        setYAutoScale(false);
        setYManualRange({
          min: Math.max(0.01, mid - half),
          max: mid + half,
        });
      } else if (d.mode === 'SCALE_X') {
        // Dragging bottom time axis left/right zooms candle width smoothly
        userZoomedRef.current = true;
        const factor = Math.exp(-dx * 0.0055);
        const nextVis = Math.max(minVisibleBars, Math.min(maxVisibleBars, d.startVisible * factor));
        setVisibleCount(nextVis);
      }
      return;
    }

    updateHoverFromClient(e.clientX, e.clientY, e.currentTarget);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current.mode !== 'NONE') {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      dragRef.current.mode = 'NONE';
      setDragMode('NONE');
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = e.clientX - rect.left;
    const ry = e.clientY - rect.top;
    if (rx >= padLeft + plotW) {
      // Double-click right price scale -> Auto Y-scale
      setYAutoScale(true);
      setYManualRange(null);
    } else if (ry >= totalPlotBottomY) {
      // Double-click bottom time axis -> Reset horizontal zoom & jump live
      handleResetView();
    } else {
      handleResetView();
    }
  };

  const handleZoomIn = () => {
    userZoomedRef.current = true;
    setVisibleCount((cur) => Math.max(minVisibleBars, Math.round(cur * 0.75)));
  };

  const handleZoomOut = () => {
    userZoomedRef.current = true;
    if (
      effectiveSessionScope === 'CURRENT_SESSION' &&
      clampedVisible * 1.35 > totalBars &&
      primaryFullBars.length > totalBars
    ) {
      setSessionScope('ALL');
    }
    setVisibleCount((cur) =>
      Math.min(Math.max(24, primaryFullBars.length + 20), Math.round(cur * 1.35))
    );
  };

  const handlePanLeft = () => {
    userZoomedRef.current = true;
    const step = Math.max(8, Math.round(clampedVisible * 0.3));
    if (
      clampedOffset >= maxRightOffset &&
      effectiveSessionScope === 'CURRENT_SESSION' &&
      primaryFullBars.length > totalBars
    ) {
      setSessionScope('ALL');
      const nextMax = Math.max(0, primaryFullBars.length - Math.min(8, clampedVisible));
      setRightOffset(Math.min(nextMax, step));
      return;
    }
    setRightOffset((cur) => Math.min(maxRightOffset, cur + step));
  };

  const handlePanRight = () => {
    userZoomedRef.current = true;
    const step = Math.max(8, Math.round(clampedVisible * 0.3));
    setRightOffset((cur) => Math.max(minRightOffset, cur - step));
  };

  const handleToggleAutoY = () => {
    if (yAutoScale) {
      setYAutoScale(false);
      setYManualRange({ min: autoMinP, max: autoMaxP });
    } else {
      setYAutoScale(true);
      setYManualRange(null);
    }
  };

  const handleJumpFrom0915 = () => {
    if (!canFilterCurrentSession) return;
    userZoomedRef.current = false;
    setSessionScope('CURRENT_SESSION');
    setVisibleCount(Math.max(16, currentSessionBarCount + 4));
    setRightOffset(-4);
    setYAutoScale(true);
    setYManualRange(null);
  };

  const handleResetView = () => {
    userZoomedRef.current = false;
    setYAutoScale(true);
    setYManualRange(null);
    if (timeframe !== '1D' && canFilterCurrentSession) {
      setSessionScope('CURRENT_SESSION');
      setVisibleCount(Math.max(16, currentSessionBarCount + 4));
    } else {
      setSessionScope('ALL');
      setVisibleCount(getDefaultVisibleCount(timeframe, currentSessionBarCount));
    }
    setRightOffset(-4);
  };

  const hoverCx = isHovering ? xOfIndex(activeLocalIdx) : null;
  const hoverInMainPane =
    hoverY !== null && hoverY >= padTop && hoverY <= padTop + mainPriceH;
  const hoverInOptPane =
    showSplitOptionPane && hoverY !== null && hoverY >= optTopY && hoverY <= optTopY + optPaneH;
  const hoverInRsiPane =
    showRsi10 && hoverY !== null && hoverY >= rsiTopY && hoverY <= rsiTopY + rsiPaneH;

  const hoverRightAxisLabel =
    hoverY === null
      ? null
      : hoverInMainPane
      ? `₹${formatPrice(priceOfY(hoverY))}`
      : hoverInOptPane
      ? `₹${formatPrice(optPriceOfY(hoverY))}`
      : hoverInRsiPane
      ? `R ${Math.max(0, Math.min(100, 100 - ((hoverY - rsiTopY) / Math.max(1, rsiPaneH)) * 100)).toFixed(1)}`
      : null;

  const tooltipOnLeft = hoverCx !== null && hoverCx > padLeft + plotW * 0.54;

  const activeCandleWindow = activeBar ? formatCandleWindow(activeBar.ts, timeframe) : null;
  const tfMeta = sessionInfo.tfSummaries[timeframe];
  const sessionPhaseLabel = isMarketOpen
    ? 'NSE LIVE SESSION'
    : sessionInfo.sessionPhase === 'PRE_OPEN'
    ? 'NSE PRE-OPEN'
    : 'NSE POST-CLOSE';

  // Clean 09:15 Open reference line for the selected Strike Option chart
  const optionMilestones = useMemo(() => {
    if (!activeOption || activeOption.firstLtp <= 0) return [];
    return [
      {
        key: 'open-0915',
        label: `09:15 Opt ₹${activeOption.firstLtp.toFixed(1)}`,
        price: activeOption.firstLtp,
        color: '#94A3B8',
        dash: '3 3',
        bold: false,
      },
    ];
  }, [activeOption]);

  return (
    <div className="rounded border border-slate-800 bg-[#0B1120] overflow-hidden">
      {/* Dedicated Chart Time/Date & Current Session Timeframe Banner */}
      <div className="px-3 py-1.5 border-b border-slate-800/80 bg-[#131C2E]/80 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 font-mono-num text-[11px]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-200">
          <span className="inline-flex items-center gap-1 text-sky-300 font-semibold">
            <Calendar className="w-3 h-3 text-sky-400" />
            <span>{sessionInfo.activeSessionDateLabel}</span>
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-300">
            {sessionInfo.exchange} {sessionInfo.sessionHours}
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span
            className={
              isMarketOpen
                ? 'text-emerald-400 font-semibold'
                : sessionInfo.sessionPhase === 'PRE_OPEN'
                ? 'text-amber-300 font-semibold'
                : 'text-slate-400 font-medium'
            }
          >
            {sessionPhaseLabel}
          </span>
          {latestRsi10 !== null && latestRsi10 > 70 && (
            <>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 font-semibold rsi10-stock-flash">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-85" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-400" />
                </span>
                <span>
                  ◆ {timeframe} RSI(10) {latestRsi10.toFixed(1)} (&gt;70 FOCUS)
                </span>
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-300">
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3 h-3 text-slate-400" />
            {isLiveRunning && (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isMarketOpen ? 'bg-emerald-400 animate-pulse' : 'bg-sky-400'
                }`}
              />
            )}
            <span className="text-slate-100 font-medium">{clockText}</span>
          </span>
          {countdownText && (
            <>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-emerald-400 font-semibold">
                {timeframe} close {countdownText}
              </span>
            </>
          )}
        </div>
      </div>

      {/* TradingView-Style Top Toolbar: Timeframes + ATM Option Ticker + Scope + Overlays */}
      <div className="px-3 py-1.5 border-b border-[#2a2e39] bg-[#131722] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Timeframe Selector */}
          <div className="inline-flex items-center gap-0.5 border-r border-[#2a2e39] pr-2 shrink-0">
            {(['1m', '5m', '15m', '1h', '4h', '1D'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onChangeTimeframe(tf)}
                className={`px-2 py-1 rounded text-[11px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  timeframe === tf
                    ? 'bg-[#2962ff]/20 text-[#5b9cf6] font-semibold'
                    : 'text-[#9598a1] hover:text-[#d1d4dc] hover:bg-[#1e222d]'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* ATM Option Only Inline Ticker */}
          {activeOption && (
            <span className="text-[11px] font-mono-num text-[#d1d4dc] whitespace-nowrap shrink-0">
              <span className="font-semibold text-[#f7931a]">ATM</span>{' '}
              <span className="font-semibold text-[#d1d4dc]">
                ₹{activeOption.strike.toLocaleString('en-IN')} {activeOption.side}
              </span>{' '}
              <span className="text-[#787b86]">· Est. Δ0.52</span>
            </span>
          )}

          {/* Full Today (From 09:15 IST) vs Multi-Day History Scope */}
          {canFilterCurrentSession && (
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 shrink-0">
              <button
                type="button"
                onClick={handleJumpFrom0915}
                title="Show today's complete NSE session from 09:15 IST onward"
                className={`px-2 py-0.5 rounded text-[10.5px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  effectiveSessionScope === 'CURRENT_SESSION'
                    ? 'bg-emerald-900/75 text-emerald-200 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                From 09:15 ({currentSessionBarCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  userZoomedRef.current = true;
                  setSessionScope('ALL');
                  setVisibleCount(getDefaultVisibleCount(timeframe, currentSessionBarCount));
                  setRightOffset(0);
                }}
                title="Show multi-day back history across prior NSE sessions"
                className={`px-2 py-0.5 rounded text-[10.5px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  effectiveSessionScope === 'ALL'
                    ? 'bg-slate-800 text-slate-100 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Multi-Day ({primaryFullBars.length})
              </button>
            </div>
          )}

          <span className="text-[10.5px] font-mono-num text-slate-400 whitespace-nowrap">
            {tfMeta.label} · {visibleSpanLabel}
          </span>
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => setShowRsi10((v) => !v)}
            title="Show RSI(10) oscillator sub-pane with 70 threshold & ◆ markers (keeps natural green/red candle colors)"
            className={`px-2 py-0.5 rounded border text-[10px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer ${
              showRsi10
                ? 'border-amber-500/70 bg-amber-950/50 text-amber-300 font-semibold'
                : 'border-slate-800 bg-[#0B1120] text-slate-500'
            }`}
          >
            RSI(10) Pane{showRsi10 && rsiGt70VisibleCount > 0 ? ` (${rsiGt70VisibleCount}>70)` : ''}
          </button>
          <button
            type="button"
            onClick={() => setShowEma((v) => !v)}
            className={`px-2 py-0.5 rounded border text-[10px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer ${
              showEma
                ? 'border-amber-500/50 bg-amber-950/30 text-amber-300'
                : 'border-slate-800 bg-[#0B1120] text-slate-500'
            }`}
          >
            EMA 9/21
          </button>
          {timeframe !== '1D' && (
            <button
              type="button"
              onClick={() => setShowVwap((v) => !v)}
              className={`px-2 py-0.5 rounded border text-[10px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer ${
                showVwap
                  ? 'border-cyan-500/50 bg-cyan-950/30 text-cyan-300'
                  : 'border-slate-800 bg-[#0B1120] text-slate-500'
              }`}
            >
              VWAP
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowLevels((v) => !v)}
            title="Toggle Level Guy Electric Lemon (#E6FF00) & Option Price Levels"
            className={`px-2 py-0.5 rounded border text-[10px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer ${
              showLevels
                ? 'border-lime-400/50 bg-lime-950/30 text-[#E6FF00]'
                : 'border-slate-800 bg-[#0B1120] text-slate-500'
            }`}
          >
            Opt Levels
          </button>
          {showLevels && (
            <button
              type="button"
              onClick={() => setShowZglMtf((v) => !v)}
              title="Toggle zgl Multi-Timeframe Confluence Levels (D, W, AVWAP-PDL, PD, Piv, 1h, 30m)"
              className={`px-2 py-0.5 rounded border text-[10px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer ${
                showZglMtf
                  ? 'border-cyan-400/50 bg-cyan-950/30 text-cyan-300'
                  : 'border-slate-800 bg-[#0B1120] text-slate-500'
              }`}
            >
              ✦ ZGL MTF
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowVolume((v) => !v)}
            className={`px-2 py-0.5 rounded border text-[10px] font-mono-num whitespace-nowrap shrink-0 cursor-pointer ${
              showVolume
                ? 'border-slate-600 bg-slate-800/80 text-slate-200'
                : 'border-slate-800 bg-[#0B1120] text-slate-500'
            }`}
          >
            Vol
          </button>

          <span className="w-px h-3.5 bg-slate-800 mx-0.5" aria-hidden="true" />

          {/* Pan Earlier / Pan Newer Buttons */}
          <button
            type="button"
            onClick={handlePanLeft}
            disabled={!canPanEarlier}
            title="Pull chart back to earlier candles (towards 09:15 / prior days)"
            className="p-1 rounded border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handlePanRight}
            disabled={clampedOffset <= minRightOffset}
            title="Pan forward towards latest candle / future whitespace"
            className="p-1 rounded border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleZoomIn}
            title="Zoom In (or mouse wheel up)"
            className="p-1 rounded border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            title="Zoom Out (or mouse wheel down)"
            className="p-1 rounded border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleAutoY}
            title={
              yAutoScale
                ? 'Auto Y-Scale ON — drag chart up/down or drag right price scale to adjust freely'
                : 'Manual Y-Scale active — click to snap vertical price scale back to Auto'
            }
            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono-num font-semibold cursor-pointer ${
              yAutoScale
                ? 'border-sky-500/50 bg-sky-950/40 text-sky-300'
                : 'border-amber-400 bg-amber-500 text-slate-950'
            }`}
          >
            {yAutoScale ? 'Auto Y' : 'Free Y · Auto'}
          </button>
          <button
            type="button"
            onClick={handleResetView}
            title="Reset Zoom, Pan & Auto-Fit to Latest Live Candle (or double-click chart)"
            className="p-1 rounded border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onManualRefreshLive}
            title="Refresh Live NSE Candles Now"
            className="p-1 rounded border border-slate-800 bg-[#0B1120] text-sky-300 hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingLive ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onToggleExpanded}
            title={expanded ? 'Compact Chart View' : 'Expand Full Chart View'}
            className="p-1 rounded border border-slate-800 bg-[#0B1120] text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* TradingView-Style Single-Line OHLCV + Indicator Status Bar */}
      <div className="px-3 py-1.5 border-b border-[#2a2e39] bg-[#131722] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 font-mono-num text-[11px]">
        {activeBar && activeParts ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="font-semibold text-[#d1d4dc]">
              {symbol}
              {activeOption ? ` ₹${activeOption.strike.toLocaleString('en-IN')} ${activeOption.side}` : ''}
            </span>
            <span className="text-[#787b86]">
              {timeframe === '1D'
                ? activeParts.dateFull
                : `${activeParts.dateShortYear} · ${activeCandleWindow}`}
            </span>
            {isActiveLiveBar && (
              <span className="text-[10px] font-semibold text-[#26a69a]">
                {isMarketOpen ? 'LIVE' : 'LATEST'}
              </span>
            )}
            <span className="text-[#787b86]">
              O <span className={activeBar.close >= activeBar.open ? 'text-[#26a69a]' : 'text-[#ef5350]'}>{formatPrice(activeBar.open)}</span>
            </span>
            <span className="text-[#787b86]">
              H <span className={activeBar.close >= activeBar.open ? 'text-[#26a69a]' : 'text-[#ef5350]'}>{formatPrice(activeBar.high)}</span>
            </span>
            <span className="text-[#787b86]">
              L <span className={activeBar.close >= activeBar.open ? 'text-[#26a69a]' : 'text-[#ef5350]'}>{formatPrice(activeBar.low)}</span>
            </span>
            <span className="text-[#787b86]">
              C{' '}
              <span
                className={
                  activeBar.close >= activeBar.open
                    ? 'text-[#26a69a] font-semibold'
                    : 'text-[#ef5350] font-semibold'
                }
              >
                {formatPrice(activeBar.close)}
              </span>
            </span>
            <span className={activeBarPct >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'}>
              {activeBarPct >= 0 ? '+' : ''}
              {activeBarPct.toFixed(2)}%
            </span>
            {activeRsi10 !== null && (
              <span
                className={
                  activeIsRsiGt70
                    ? 'text-amber-300 font-semibold'
                    : activeRsi10 < 30
                    ? 'text-[#ef5350] font-semibold'
                    : 'text-[#b2b5be]'
                }
              >
                · RSI(10) {activeRsi10.toFixed(1)}
              </span>
            )}
          </div>
        ) : (
          <span className="text-[#787b86]">Waiting for candle data...</span>
        )}

        <div className="flex items-center gap-2.5 text-[10.5px] text-[#787b86]">
          {showEma && visibleEma9[activeLocalIdx] != null && (
            <span className="text-[#f7931a]">EMA9 {visibleEma9[activeLocalIdx].toFixed(2)}</span>
          )}
          {showEma && visibleEma21[activeLocalIdx] != null && (
            <span className="text-[#ab47bc]">EMA21 {visibleEma21[activeLocalIdx].toFixed(2)}</span>
          )}
          {showVwap && timeframe !== '1D' && visibleVwap[activeLocalIdx] != null && (
            <span className="text-[#26c6da]">VWAP {visibleVwap[activeLocalIdx].toFixed(2)}</span>
          )}
          <span className="text-[#787b86]">Sync {lastSyncedIst}</span>
        </div>
      </div>

      {/* Dedicated ATM Option Price Levels Strip (Support · 09:15 Open · Live · Active Target · Next Target) */}
      {activeOption && showLevels && (
        <div className="px-3 py-1.5 border-b border-[#2a2e39] bg-[#0f131d] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[10.5px] font-mono-num">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[#787b86] uppercase tracking-wide text-[9.5px] font-semibold">
              Option Levels
            </span>
            {nearestSupportOptionLevel && (
              <span className="text-[#f472b6]">
                S1 ({nearestSupportOptionLevel.source}) ₹{nearestSupportOptionLevel.price.toFixed(1)}
              </span>
            )}
            {activeOption.firstLtp > 0 && (
              <span className="text-amber-300/90">
                09:15 Open ₹{activeOption.firstLtp.toFixed(1)}
              </span>
            )}
            <span className="text-white font-semibold">
              Live ₹{activeOption.ltp.toFixed(2)}
            </span>
            {targetOptionLevel && (
              <span className="text-[#c084fc] font-semibold">
                T1 ({targetOptionLevel.source}) ₹{targetOptionLevel.price.toFixed(1)}
                {lotSize && lotSize > 0
                  ? ` (${formatShortRupees((targetOptionLevel.price - activeOption.ltp) * lotSize)}/1L)`
                  : ''}
              </span>
            )}
            {nextOptionLevel && (
              <span className="text-[#38bdf8]">
                T2 ({nextOptionLevel.source}) ₹{nextOptionLevel.price.toFixed(1)}
              </span>
            )}
          </div>
          <span className="text-[10px] text-[#787b86]">
            {optionLevels.filter((l) => l.price >= minP && l.price <= maxP).length} levels on chart
          </span>
        </div>
      )}

      {/* Main Interactive Multi-Pane TradingView-Grade Candlestick SVG Canvas */}
      <div ref={containerRef} className="relative w-full select-none touch-none bg-[#131722]">
        {/* Clean Unboxed TradingView Top-Left Ticker & Option Summary Legend (zero overlapping heavy boxes) */}
        {activeOption && visibleBars.length > 0 && (
          <div className="absolute top-2 left-3 z-20 pointer-events-none font-mono-num">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#d1d4dc]">
                {symbol} · ₹{activeOption.strike.toLocaleString('en-IN')} {activeOption.side}
              </span>
              <span className="text-xs font-bold text-[#f7931a]">
                ₹{activeOption.ltp.toFixed(2)}
              </span>
              {activeOption.changePct !== null && (
                <span
                  className={`text-[11px] font-semibold ${
                    activeOption.changePct >= 0 ? 'text-[#26a69a]' : 'text-[#ef5350]'
                  }`}
                >
                  {activeOption.changePct >= 0 ? '+' : ''}
                  {activeOption.changePct.toFixed(1)}%
                </span>
              )}
              {lotSize && activeOption.lotValue !== null && (
                <span className="text-[10.5px] text-[#787b86]">
                  · 1L ₹{activeOption.lotValue.toLocaleString('en-IN')} ({lotSize})
                </span>
              )}
              {isHovering && activeOptBar && (
                <span className="text-[10.5px] text-[#d1d4dc]">
                  · Bar ₹{activeOptBar.close.toFixed(2)}
                </span>
              )}
            </div>
          </div>
        )}
        {visibleBars.length === 0 ? (
          <div className="h-72 flex items-center justify-center text-xs text-[#787b86]">
            Loading {symbol} {timeframe} option candles...
          </div>
        ) : (
          <svg
            width={chartWidth}
            height={chartHeight}
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            className={`block w-full bg-[#131722] ${
              dragMode === 'PAN_2D'
                ? 'cursor-grabbing'
                : dragMode === 'SCALE_Y'
                ? 'cursor-ns-resize'
                : dragMode === 'SCALE_X'
                ? 'cursor-ew-resize'
                : 'cursor-crosshair'
            }`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
              if (dragRef.current.mode === 'NONE') {
                setHoverLocalIdx(null);
                setHoverY(null);
              }
            }}
            onDoubleClick={handleDoubleClick}
          >
            <defs>
              <clipPath id={`main-price-clip-${clipId}`}>
                <rect x={padLeft} y={padTop} width={plotW + padRight} height={mainPriceH} />
              </clipPath>
            </defs>
            {/* Dynamic Current NSE Session Region Shading behind all panes */}
            {currentSessionVisibleStartIdx >= 0 && (
              <g pointerEvents="none">
                {(() => {
                  const sx = padLeft + currentSessionVisibleStartIdx * stepX;
                  const sw = Math.max(0, padLeft + plotW - sx);
                  return (
                    <>
                      <rect
                        x={sx}
                        y={padTop}
                        width={sw}
                        height={plotH}
                        fill="#38BDF8"
                        opacity={0.04}
                      />
                      {sw >= 130 && (
                        <text
                          x={sx + 6}
                          y={padTop + 10}
                          fill="#38BDF8"
                          opacity={0.78}
                          fontSize="9"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          Session · {formatIstParts(sessionInfo.sessionStartTs).dateShort} (09:15–15:30)
                        </text>
                      )}
                    </>
                  );
                })()}
              </g>
            )}

            {/* Subtle TradingView Horizontal Gridlines + Clean Right Y-Axis Labels */}
            {yTicks.map((price, idx) => {
              const y = yOfPrice(price);
              return (
                <g key={`yt-${idx}`}>
                  <line
                    x1={padLeft}
                    x2={padLeft + plotW}
                    y1={y}
                    y2={y}
                    stroke="#1e222d"
                    strokeWidth={1}
                    shapeRendering="crispEdges"
                  />
                  <text
                    x={padLeft + plotW + 7}
                    y={y + 3.5}
                    fill="#787b86"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {formatPrice(price)}
                  </text>
                </g>
              );
            })}

            {/* Right Y-Axis Divider Line */}
            <line
              x1={padLeft + plotW}
              x2={padLeft + plotW}
              y1={padTop}
              y2={totalPlotBottomY}
              stroke="#2a2e39"
              strokeWidth={1}
              shapeRendering="crispEdges"
            />

            {/* Bottom X-Axis Divider Line */}
            <line
              x1={padLeft}
              x2={padLeft + plotW + padRight}
              y1={totalPlotBottomY}
              y2={totalPlotBottomY}
              stroke="#2a2e39"
              strokeWidth={1}
              shapeRendering="crispEdges"
            />

            {/* Intraday Session Day Boundary Dividers */}
            {dayBoundaryIndices.map(({ idx, dateShort }) => {
              const x = padLeft + idx * stepX;
              const isCurrentSessionBoundary = idx === currentSessionVisibleStartIdx;
              return (
                <g key={`day-${idx}`}>
                  <line
                    x1={x}
                    x2={x}
                    y1={padTop}
                    y2={totalPlotBottomY}
                    stroke={isCurrentSessionBoundary ? '#2962ff' : '#2a2e39'}
                    strokeWidth={1}
                    strokeDasharray="3 4"
                    opacity={isCurrentSessionBoundary ? 0.5 : 0.7}
                  />
                  {!isCurrentSessionBoundary && (
                    <text
                      x={x + 4}
                      y={padTop + 10}
                      fill="#787b86"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {dateShort}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Vertical Gridlines & X-Axis Date + Time Labels */}
            {xTickIndices.map((idx) => {
              const b = visibleBars[idx];
              if (!b) return null;
              const cx = xOfIndex(idx);
              const p = formatIstParts(b.ts);
              const line1 = timeframe === '1D' ? p.dateShort : p.timeHm;
              const line2 = timeframe === '1D' ? p.year : p.dateShort;
              return (
                <g key={`xt-${idx}`}>
                  <line
                    x1={cx}
                    x2={cx}
                    y1={padTop}
                    y2={totalPlotBottomY}
                    stroke="#1e222d"
                    strokeWidth={1}
                    shapeRendering="crispEdges"
                  />
                  <line
                    x1={cx}
                    x2={cx}
                    y1={totalPlotBottomY}
                    y2={totalPlotBottomY + 4}
                    stroke="#363a45"
                    strokeWidth={1}
                  />
                  <text
                    x={cx}
                    y={totalPlotBottomY + 15}
                    textAnchor="middle"
                    fill="#9598a1"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {line1}
                  </text>
                  <text
                    x={cx}
                    y={totalPlotBottomY + 27}
                    textAnchor="middle"
                    fill="#626671"
                    fontSize="8.8"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {line2}
                  </text>
                </g>
              );
            })}

            {/* Axis Timezone Tag */}
            <text
              x={padLeft + plotW + 6}
              y={totalPlotBottomY + 16}
              fill="#64748B"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              IST (UTC+5:30)
            </text>

            {/* Clipped Main Price Pane (prevents candles/levels from bleeding when panned up/down) */}
            <g clipPath={`url(#main-price-clip-${clipId})`}>
            {/* Selected Strike Price + Live Option Price Line on Cash Chart */}
            {effectiveMode !== 'OPTION' &&
              activeOption &&
              activeOption.strike >= minP &&
              activeOption.strike <= maxP && (
                <g pointerEvents="none">
                  <line
                    x1={padLeft}
                    x2={padLeft + plotW}
                    y1={yOfPrice(activeOption.strike)}
                    y2={yOfPrice(activeOption.strike)}
                    stroke="#F59E0B"
                    strokeWidth={1.1}
                    strokeDasharray="4 4"
                    opacity={0.75}
                  />
                  <text
                    x={padLeft + 6}
                    y={yOfPrice(activeOption.strike) - 3}
                    fill="#FBBF24"
                    fontSize="9.2"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                    opacity={0.95}
                  >
                    {activeOption.moneynessTag} ₹{activeOption.strike.toLocaleString('en-IN')}{' '}
                    {activeOption.side} · Opt ₹{activeOption.ltp.toFixed(2)}
                  </text>
                </g>
              )}

            {/* Clean Premarked zgl MTF + Level Guy Electric Lemon Stock Price Levels */}
            {relevantLevels.map((lvl, idx) => {
              const y = yOfPrice(lvl.price);
              const isDotted = Boolean(lvl.isDotted);
              const isTarget =
                !isDotted && cashTarget !== null && Math.abs(lvl.price - cashTarget) < 0.05;
              const isNext =
                !isDotted && nextCashTarget != null && Math.abs(lvl.price - nextCashTarget) < 0.05;
              const cnt = lvl.confluenceCount ?? 1;
              const strokeColor = isTarget
                ? '#C084FC'
                : lvl.zglColor ?? (isDotted ? '#008CFF' : '#E6FF00');
              return (
                <g key={`lvl-${lvl.zglKind ?? lvl.source}-${idx}`}>
                  <line
                    x1={padLeft}
                    x2={padLeft + plotW}
                    y1={y}
                    y2={y}
                    stroke={strokeColor}
                    strokeWidth={
                      isTarget ? 1.6 : !isDotted ? 1.2 : cnt >= 2 ? 1.1 : 0.9
                    }
                    strokeDasharray={isTarget ? '6 3' : isDotted ? '2 3' : undefined}
                    opacity={
                      isTarget ? 0.96 : !isDotted ? 0.92 : cnt >= 2 ? 0.88 : 0.65
                    }
                  />
                  <text
                    x={padLeft + plotW - 4}
                    y={y - 3}
                    textAnchor="end"
                    fill={strokeColor}
                    fontSize={isTarget ? '9.5' : !isDotted ? '8.9' : '8.4'}
                    fontWeight={isTarget || !isDotted || cnt >= 2 ? '600' : '400'}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {isTarget ? 'TARGET · ' : isNext ? 'NEXT · ' : isDotted ? '✦ ' : ''}
                    {lvl.label || lvl.source} ₹{lvl.price.toFixed(1)}
                  </text>
                </g>
              );
            })}

            {/* 09:15 Open Reference Line (when Main Pane is Option) */}
            {effectiveMode === 'OPTION' &&
              optionMilestones.map((m) => {
                if (m.price < minP || m.price > maxP) return null;
                const y = yOfPrice(m.price);
                return (
                  <g key={`optm-${m.key}`}>
                    <line
                      x1={padLeft}
                      x2={padLeft + plotW}
                      y1={y}
                      y2={y}
                      stroke={m.color}
                      strokeWidth={1}
                      strokeDasharray={m.dash}
                      opacity={0.7}
                    />
                    <text
                      x={padLeft + 6}
                      y={y - 3}
                      textAnchor="start"
                      fill={m.color}
                      fontSize="8.8"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {m.label}
                    </text>
                  </g>
                );
              })}

            {/* 09:15 Option Open Reference Line */}
            {effectiveMode === 'OPTION' &&
              showLevels &&
              activeOption &&
              activeOption.firstLtp >= minP &&
              activeOption.firstLtp <= maxP && (
                <g>
                  <line
                    x1={padLeft}
                    x2={padLeft + plotW}
                    y1={yOfPrice(activeOption.firstLtp)}
                    y2={yOfPrice(activeOption.firstLtp)}
                    stroke="#F59E0B"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                    opacity={0.65}
                  />
                  <text
                    x={padLeft + 6}
                    y={yOfPrice(activeOption.firstLtp) - 3}
                    fill="#FBBF24"
                    fontSize="8.8"
                    fontFamily="JetBrains Mono, monospace"
                    opacity={0.9}
                  >
                    09:15 OPT OPEN ₹{activeOption.firstLtp.toFixed(1)}
                  </text>
                </g>
              )}

            {/* Exact zgl Pine Script MTF Confluence Levels (dotted + ✦ stars underneath) + Level Guy Electric Lemon Solid Levels (LAST on top) */}
            {effectiveMode === 'OPTION' &&
              showLevels &&
              optionLevels
                .filter((lvl) => lvl.price >= minP && lvl.price <= maxP)
                .map((lvl, idx) => {
                  const y = yOfPrice(lvl.price);
                  const isDotted = Boolean(lvl.isDotted);
                  const cnt = lvl.confluenceCount ?? 1;
                  const strokeColor = lvl.isTarget
                    ? '#C084FC'
                    : lvl.zglColor ?? (isDotted ? '#008CFF' : '#E6FF00');
                  const starPositions = isDotted
                    ? [0.18, 0.48, 0.78]
                    : [];
                  return (
                    <g key={`opt-lvl-${lvl.zglKind ?? lvl.source}-${idx}`}>
                      <line
                        x1={padLeft}
                        x2={padLeft + plotW}
                        y1={y}
                        y2={y}
                        stroke={strokeColor}
                        strokeWidth={
                          lvl.isTarget
                            ? 1.8
                            : lvl.isNext
                            ? 1.35
                            : !isDotted
                            ? lvl.source === 'DARK'
                              ? 1.25
                              : 1.05
                            : cnt >= 2
                            ? 1.15
                            : 0.9
                        }
                        strokeDasharray={
                          lvl.isTarget ? '6 3' : isDotted ? '2 3' : undefined
                        }
                        opacity={
                          lvl.isTarget
                            ? 0.97
                            : lvl.isNext
                            ? 0.92
                            : !isDotted
                            ? 0.93
                            : cnt >= 2
                            ? 0.88
                            : 0.65
                        }
                      />
                      {starPositions.map((frac, sIdx) => (
                        <text
                          key={`st-${idx}-${sIdx}`}
                          x={padLeft + plotW * frac}
                          y={y + 3}
                          textAnchor="middle"
                          fill={strokeColor}
                          fontSize={cnt >= 2 ? '8.5' : '7.5'}
                          opacity={cnt >= 2 ? 0.92 : 0.7}
                          pointerEvents="none"
                        >
                          ✦
                        </text>
                      ))}
                      <text
                        x={padLeft + plotW - 4}
                        y={y - 3}
                        textAnchor="end"
                        fill={strokeColor}
                        fontSize={lvl.isTarget ? '9.8' : !isDotted ? '8.9' : '8.4'}
                        fontWeight={
                          lvl.isTarget || !isDotted || cnt >= 2 ? '700' : '500'
                        }
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {lvl.isTarget ? 'TARGET · ' : lvl.isNext ? 'NEXT · ' : isDotted ? '✦ ' : ''}
                        {lvl.label || lvl.source} ₹{lvl.price.toFixed(1)}
                      </text>
                      {(lvl.isTarget || lvl.isNext) && (
                        <g>
                          <rect
                            x={padLeft + plotW + 1}
                            y={y - 8}
                            width={padRight - 3}
                            height={16}
                            rx={2}
                            fill={lvl.isTarget ? '#7E22CE' : '#0369A1'}
                          />
                          <text
                            x={padLeft + plotW + 5}
                            y={y + 3}
                            fill="#FFFFFF"
                            fontSize="9"
                            fontWeight="600"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {lvl.price.toFixed(1)}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

            {/* Hovered Candle Column Highlight across all panes */}
            {isHovering && hoverCx !== null && (
              <rect
                x={hoverCx - stepX / 2}
                y={padTop}
                width={stepX}
                height={plotH}
                fill="#38BDF8"
                opacity={0.075}
                pointerEvents="none"
              />
            )}

            {/* TradingView Crisp Candlesticks (#26a69a Bull / #ef5350 Bear) */}
            {visibleBars.map((b, i) => {
              const cx = xOfIndex(i);
              const up = b.close >= b.open;
              const color = up ? '#26a69a' : '#ef5350';
              const yHigh = yOfPrice(b.high);
              const yLow = yOfPrice(b.low);
              const yOpen = yOfPrice(b.open);
              const yClose = yOfPrice(b.close);
              const yTop = Math.min(yOpen, yClose);
              const bodyH = Math.max(1.2, Math.abs(yClose - yOpen));
              const isLatestBar = startIdx + i === mergedBars.length - 1;

              return (
                <g key={`c-${b.ts}-${i}`} shapeRendering="crispEdges">
                  <line
                    x1={cx}
                    x2={cx}
                    y1={yHigh}
                    y2={yLow}
                    stroke={color}
                    strokeWidth={1}
                  />
                  <rect
                    x={cx - bodyW / 2}
                    y={yTop}
                    width={bodyW}
                    height={bodyH}
                    fill={color}
                    stroke={isLatestBar ? '#d1d4dc' : 'none'}
                    strokeOpacity={isLatestBar ? 0.55 : 0}
                    strokeWidth={isLatestBar ? 0.7 : 0}
                  />
                </g>
              );
            })}

            {/* Indicator Overlays: EMA 9, EMA 21, VWAP */}
            {vwapPath && (
              <path
                d={vwapPath}
                fill="none"
                stroke="#26c6da"
                strokeWidth={1.2}
                strokeDasharray="3 2"
                opacity={0.85}
              />
            )}
            {ema9Path && (
              <path d={ema9Path} fill="none" stroke="#f7931a" strokeWidth={1.3} opacity={0.92} />
            )}
            {ema21Path && (
              <path d={ema21Path} fill="none" stroke="#ab47bc" strokeWidth={1.3} opacity={0.88} />
            )}

            {/* TradingView Live LTP Dotted Ray + Right-Axis Solid Price Tag & Countdown */}
            {liveBar && livePriceY !== null && livePriceInView && (
              <g>
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={livePriceY}
                  y2={livePriceY}
                  stroke={liveBarUp ? '#26a69a' : '#ef5350'}
                  strokeWidth={1}
                  strokeDasharray="2 2"
                  opacity={0.9}
                />
                <rect
                  x={padLeft + plotW}
                  y={livePriceY - 9}
                  width={padRight}
                  height={countdownText ? 28 : 18}
                  fill={liveBarUp ? '#26a69a' : '#ef5350'}
                />
                <text
                  x={padLeft + plotW + 6}
                  y={livePriceY + 3.5}
                  fill="#ffffff"
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatPrice(liveBar.close)}
                </text>
                {countdownText && (
                  <text
                    x={padLeft + plotW + 6}
                    y={livePriceY + 14.5}
                    fill="#f1f5f9"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {countdownText}
                  </text>
                )}
              </g>
            )}

            {/* Exact Positional Detection Time Vertical Gold Marker */}
            {detectionMarker && (() => {
              const detX = xOfIndex(detectionMarker.idx);
              const detY = yOfPrice(detectionMarker.price);
              const badgeW = Math.max(66, detectionMarker.label.length * 5.7 + 10);
              const badgeX = Math.max(
                padLeft + 2,
                Math.min(padLeft + plotW - badgeW - 2, detX - badgeW / 2)
              );
              const dotInRange = detY >= padTop && detY <= padTop + mainPriceH;
              return (
                <g pointerEvents="none">
                  <line
                    x1={detX}
                    x2={detX}
                    y1={padTop}
                    y2={padTop + mainPriceH}
                    stroke="#F59E0B"
                    strokeWidth={1.3}
                    strokeDasharray="4 3"
                    opacity={0.92}
                  />
                  {dotInRange && (
                    <>
                      <circle
                        cx={detX}
                        cy={detY}
                        r={5}
                        fill="#F59E0B"
                        opacity={0.25}
                      />
                      <circle
                        cx={detX}
                        cy={detY}
                        r={3}
                        fill="#FBBF24"
                        stroke="#0B1120"
                        strokeWidth={1.2}
                      />
                    </>
                  )}
                  <rect
                    x={badgeX}
                    y={padTop + 3}
                    width={badgeW}
                    height={15}
                    rx={3}
                    fill="#451A03"
                    stroke="#F59E0B"
                    strokeWidth={0.9}
                    opacity={0.95}
                  />
                  <text
                    x={badgeX + badgeW / 2}
                    y={padTop + 13}
                    textAnchor="middle"
                    fill="#FDE68A"
                    fontSize="8.8"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {detectionMarker.label}
                  </text>
                </g>
              );
            })()}
            </g>

            {/* TradingView-Style Volume Sub-Pane Divider & Semi-Transparent Bars */}
            {showVolume && (
              <g>
                <line
                  x1={padLeft}
                  x2={padLeft + plotW + padRight}
                  y1={volTopY - 4}
                  y2={volTopY - 4}
                  stroke="#2a2e39"
                  strokeWidth={1}
                  shapeRendering="crispEdges"
                />
                {visibleBars.map((b, i) => {
                  const cx = xOfIndex(i);
                  const up = b.close >= b.open;
                  const h = Math.max(1.5, (b.volume / Math.max(1, maxVol)) * volBandH);
                  return (
                    <rect
                      key={`vol-${i}`}
                      x={cx - bodyW / 2}
                      y={volTopY + volBandH - h}
                      width={bodyW}
                      height={h}
                      fill={up ? '#26a69a' : '#ef5350'}
                      opacity={isHovering && i === activeLocalIdx ? 0.85 : 0.36}
                      shapeRendering="crispEdges"
                    />
                  );
                })}
                <text
                  x={padLeft + plotW + 7}
                  y={volTopY + 10}
                  fill="#787b86"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  Vol {formatVolume(maxVol)}
                </text>
              </g>
            )}

            {/* Synchronized Selected-Strike Option Candlestick Sub-Pane (in Cash + Option SPLIT mode) */}
            {showSplitOptionPane && activeOption && (
              <g>
                <line
                  x1={padLeft}
                  x2={padLeft + plotW + padRight}
                  y1={optTopY - 6}
                  y2={optTopY - 6}
                  stroke="#334155"
                  strokeWidth={1}
                />
                <text
                  x={padLeft + 4}
                  y={optTopY + 10}
                  fill="#FBBF24"
                  fontSize="9.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {activeOption.moneynessTag} OPTION · ₹{activeOption.strike.toLocaleString('en-IN')}{' '}
                  {activeOption.side} · ₹{activeOption.ltp.toFixed(2)} (Lot {lotSize ?? '—'})
                </text>

                {/* Option Pane Horizontal Grid & Right Y-Axis */}
                {optYTicks.map((p, idx) => {
                  const y = yOfOpt(p);
                  return (
                    <g key={`oyt-${idx}`}>
                      <line
                        x1={padLeft}
                        x2={padLeft + plotW}
                        y1={y}
                        y2={y}
                        stroke="#1E293B"
                        strokeWidth={1}
                        strokeDasharray="2 3"
                      />
                      <text
                        x={padLeft + plotW + 6}
                        y={y + 3}
                        fill="#94A3B8"
                        fontSize="9.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        ₹{formatPrice(p)}
                      </text>
                    </g>
                  );
                })}

                {/* 09:15 Open Reference Line in Split Option Pane */}
                {optionMilestones.map((m) => {
                  if (m.price < optMinP || m.price > optMaxP) return null;
                  const y = yOfOpt(m.price);
                  return (
                    <g key={`soptm-${m.key}`}>
                      <line
                        x1={padLeft}
                        x2={padLeft + plotW}
                        y1={y}
                        y2={y}
                        stroke={m.color}
                        strokeWidth={0.95}
                        strokeDasharray={m.dash}
                        opacity={0.7}
                      />
                      <text
                        x={padLeft + 6}
                        y={y - 2.5}
                        textAnchor="start"
                        fill={m.color}
                        fontSize="8.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {m.label}
                      </text>
                    </g>
                  );
                })}

                {/* Same zgl MTF + Level Guy Electric Lemon Levels Mapped to Selected Strike Option Price (Split Option Pane) */}
                {showLevels &&
                  optionLevels
                    .filter((lvl) => lvl.price >= optMinP && lvl.price <= optMaxP)
                    .map((lvl, idx) => {
                      const y = yOfOpt(lvl.price);
                      const isDotted = Boolean(lvl.isDotted);
                      const cnt = lvl.confluenceCount ?? 1;
                      const strokeColor = lvl.isTarget
                        ? '#C084FC'
                        : lvl.zglColor ?? (isDotted ? '#008CFF' : '#E6FF00');
                      return (
                        <g key={`sopt-lvl-${lvl.zglKind ?? lvl.source}-${idx}`}>
                          <line
                            x1={padLeft}
                            x2={padLeft + plotW}
                            y1={y}
                            y2={y}
                            stroke={strokeColor}
                            strokeWidth={
                              lvl.isTarget ? 1.5 : !isDotted ? 1.15 : cnt >= 2 ? 1.05 : 0.85
                            }
                            strokeDasharray={
                              lvl.isTarget ? '6 3' : isDotted ? '2 3' : undefined
                            }
                            opacity={
                              lvl.isTarget ? 0.96 : !isDotted ? 0.9 : cnt >= 2 ? 0.85 : 0.62
                            }
                          />
                          <text
                            x={padLeft + plotW - 4}
                            y={y - 2.5}
                            textAnchor="end"
                            fill={strokeColor}
                            fontSize={lvl.isTarget ? '9' : '8.3'}
                            fontWeight={lvl.isTarget || !isDotted || cnt >= 2 ? '600' : '400'}
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {lvl.isTarget ? 'TARGET · ' : lvl.isNext ? 'NEXT · ' : isDotted ? '✦ ' : ''}
                            {lvl.label || lvl.source} ₹{lvl.price.toFixed(1)} (Stk ₹{lvl.stockPrice.toFixed(0)})
                          </text>
                        </g>
                      );
                    })}

                {/* Option Candlesticks (Natural Green/Red for Option Price Action) */}
                {visibleOptBars.map((ob, i) => {
                  const cx = xOfIndex(i);
                  const up = ob.close >= ob.open;
                  const color = up ? '#10B981' : '#F43F5E';
                  const yHigh = yOfOpt(ob.high);
                  const yLow = yOfOpt(ob.low);
                  const yOpen = yOfOpt(ob.open);
                  const yClose = yOfOpt(ob.close);
                  const yTop = Math.min(yOpen, yClose);
                  const bodyH = Math.max(1.3, Math.abs(yClose - yOpen));
                  return (
                    <g key={`oc-${ob.ts}-${i}`}>
                      <line
                        x1={cx}
                        x2={cx}
                        y1={yHigh}
                        y2={yLow}
                        stroke={color}
                        strokeWidth={1.1}
                      />
                      <rect
                        x={cx - bodyW / 2}
                        y={yTop}
                        width={bodyW}
                        height={bodyH}
                        fill={color}
                      />
                    </g>
                  );
                })}

                {optEma9Path && (
                  <path
                    d={optEma9Path}
                    fill="none"
                    stroke="#FDE68A"
                    strokeWidth={1.1}
                    opacity={0.75}
                  />
                )}

                {/* Live Option LTP Tag on Right Axis */}
                {liveOptBar && liveOptY !== null && liveOptInView && (
                  <g>
                    <line
                      x1={padLeft}
                      x2={padLeft + plotW}
                      y1={liveOptY}
                      y2={liveOptY}
                      stroke="#F59E0B"
                      strokeWidth={0.9}
                      strokeDasharray="3 3"
                      opacity={0.85}
                    />
                    <rect
                      x={padLeft + plotW + 1}
                      y={liveOptY - 8.5}
                      width={padRight - 3}
                      height={17}
                      rx={2}
                      fill="#D97706"
                    />
                    <text
                      x={padLeft + plotW + 6}
                      y={liveOptY + 3.5}
                      fill="#FFFFFF"
                      fontSize="9.5"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      ₹{formatPrice(liveOptBar.close)}
                    </text>
                  </g>
                )}
              </g>
            )}

            {/* TradingView-Style RSI(10) Sub-Pane (#7e57c2 curve + shaded 30-70 band + >70 gold focus) */}
            {showRsi10 && (
              <g>
                <line
                  x1={padLeft}
                  x2={padLeft + plotW + padRight}
                  y1={rsiTopY - 5}
                  y2={rsiTopY - 5}
                  stroke="#2a2e39"
                  strokeWidth={1}
                  shapeRendering="crispEdges"
                />
                {/* Shaded 30-70 Neutral Channel Band */}
                <rect
                  x={padLeft}
                  y={yOfRsi(70)}
                  width={plotW}
                  height={Math.max(1, yOfRsi(30) - yOfRsi(70))}
                  fill="#7e57c2"
                  opacity={0.09}
                />
                <text
                  x={padLeft + 6}
                  y={rsiTopY + 10}
                  fill="#9598a1"
                  fontSize="9.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  RSI (10) · {timeframe}
                </text>

                {/* 70 / 50 / 30 Reference Lines */}
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={yOfRsi(70)}
                  y2={yOfRsi(70)}
                  stroke="#787b86"
                  strokeWidth={0.9}
                  strokeDasharray="3 3"
                  opacity={0.75}
                />
                <text
                  x={padLeft + plotW + 7}
                  y={yOfRsi(70) + 3}
                  fill="#9598a1"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  70
                </text>
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={yOfRsi(50)}
                  y2={yOfRsi(50)}
                  stroke="#363a45"
                  strokeWidth={0.8}
                  strokeDasharray="2 4"
                  opacity={0.7}
                />
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={yOfRsi(30)}
                  y2={yOfRsi(30)}
                  stroke="#787b86"
                  strokeWidth={0.9}
                  strokeDasharray="3 3"
                  opacity={0.75}
                />
                <text
                  x={padLeft + plotW + 7}
                  y={yOfRsi(30) + 3}
                  fill="#787b86"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  30
                </text>

                {/* Gold Shaded Fill above 70 */}
                {rsiGt70Areas.map((pts, idx) => (
                  <polygon
                    key={`rarea-${idx}`}
                    points={pts}
                    fill="#f7931a"
                    opacity={0.25}
                  />
                ))}

                {/* TradingView Purple RSI(10) Curve */}
                {rsi10Path && (
                  <path
                    d={rsi10Path}
                    fill="none"
                    stroke="#7e57c2"
                    strokeWidth={1.5}
                    opacity={0.95}
                  />
                )}

                {/* Highlight >70 Points */}
                {visibleRsi10.map((val, i) => {
                  if (val <= 70) return null;
                  const cx = xOfIndex(i);
                  const cy = yOfRsi(val);
                  return (
                    <circle
                      key={`rp-${i}`}
                      cx={cx}
                      cy={cy}
                      r={stepX >= 5 ? 2 : 1.3}
                      fill="#f7931a"
                    />
                  );
                })}

                {/* Latest RSI(10) Right Axis Badge */}
                {latestRsi10 !== null && latestRsiY !== null && (
                  <g>
                    <rect
                      x={padLeft + plotW}
                      y={Math.max(rsiTopY, Math.min(rsiTopY + rsiPaneH - 16, latestRsiY - 8))}
                      width={padRight}
                      height={16}
                      fill={latestRsi10 > 70 ? '#f7931a' : '#7e57c2'}
                    />
                    <text
                      x={padLeft + plotW + 6}
                      y={Math.max(rsiTopY + 11, Math.min(rsiTopY + rsiPaneH - 5, latestRsiY + 3))}
                      fill="#ffffff"
                      fontSize="9.5"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {latestRsi10.toFixed(1)}
                    </text>
                  </g>
                )}
              </g>
            )}

            {/* TradingView Interactive Crosshair Lines + Solid #363a45 Axis Tags */}
            {isHovering && hoverCx !== null && hoverY !== null && activeParts && (
              <g pointerEvents="none">
                <line
                  x1={hoverCx}
                  x2={hoverCx}
                  y1={padTop}
                  y2={totalPlotBottomY}
                  stroke="#787b86"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.85}
                />
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={hoverY}
                  y2={hoverY}
                  stroke="#787b86"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                  opacity={0.85}
                />

                {/* Crosshair Right Y-Axis Price / RSI Tag */}
                {hoverRightAxisLabel && (
                  <g>
                    <rect
                      x={padLeft + plotW}
                      y={hoverY - 9}
                      width={padRight}
                      height={18}
                      fill="#363a45"
                    />
                    <text
                      x={padLeft + plotW + 6}
                      y={hoverY + 3.5}
                      fill="#ffffff"
                      fontSize="9.5"
                      fontWeight="500"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {hoverRightAxisLabel}
                    </text>
                  </g>
                )}

                {/* Crosshair Bottom X-Axis Exact IST Date & Time Tag */}
                {(() => {
                  const boxW = timeframe === '1D' ? 96 : 124;
                  const bx = Math.max(
                    padLeft + 2,
                    Math.min(padLeft + plotW - boxW - 2, hoverCx - boxW / 2)
                  );
                  const labelText =
                    timeframe === '1D'
                      ? activeParts.dateShortYear
                      : `${activeParts.dateShort} ${activeParts.timeHm} IST`;
                  return (
                    <g>
                      <rect
                        x={bx}
                        y={totalPlotBottomY + 2}
                        width={boxW}
                        height={21}
                        rx={2}
                        fill="#363a45"
                      />
                      <text
                        x={bx + boxW / 2}
                        y={totalPlotBottomY + 16}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="9.5"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })()}
              </g>
            )}

            {/* Interactive TradingView Axis Drag Hit-Zones: Right Price Scale (ns-resize) & Bottom Time Scale (ew-resize) */}
            <rect
              x={padLeft + plotW}
              y={padTop}
              width={padRight}
              height={mainPriceH}
              fill="transparent"
              className="cursor-ns-resize"
            >
              <title>Drag up/down to scale price axis · Double-click for Auto Y-scale</title>
            </rect>
            <rect
              x={padLeft}
              y={totalPlotBottomY}
              width={plotW}
              height={padBottom}
              fill="transparent"
              className="cursor-ew-resize"
            >
              <title>Drag left/right to zoom candle width · Double-click to reset view</title>
            </rect>
          </svg>
        )}

        {/* Floating In-Chart OHLCV + Selected Option + RSI(10) Tooltip when Hovering */}
        {isHovering && activeBar && activeParts && (
          <div
            className={`pointer-events-none absolute z-20 rounded border border-slate-700/90 bg-[#0F172A]/95 px-2.5 py-2 shadow-lg font-mono-num text-[11px] min-w-[196px] ${
              tooltipOnLeft
                ? activeOption
                  ? 'left-3 top-[86px]'
                  : 'left-3 top-2'
                : 'right-[84px] top-2'
            }`}
          >
            <div className="text-sky-300 font-semibold border-b border-slate-800 pb-1 mb-1">
              <div>{activeParts.dateFull}</div>
              {timeframe !== '1D' && activeCandleWindow && (
                <div className="text-[10px] text-slate-300 font-normal">
                  {timeframe} Bar · {activeCandleWindow}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10.5px]">
              <span className="text-slate-400">
                {effectiveMode === 'OPTION' ? 'Opt Open' : 'Cash Open'}
              </span>
              <span className="text-right text-slate-100">₹{formatPrice(activeBar.open)}</span>
              <span className="text-slate-400">High / Low</span>
              <span className="text-right text-slate-200">
                <span className="text-emerald-300">{formatPrice(activeBar.high)}</span> /{' '}
                <span className="text-rose-300">{formatPrice(activeBar.low)}</span>
              </span>
              <span className="text-slate-400">Close</span>
              <span
                className={`text-right font-semibold ${
                  activeBar.close >= activeBar.open ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                ₹{formatPrice(activeBar.close)} ({activeBarPct >= 0 ? '+' : ''}
                {activeBarPct.toFixed(2)}%)
              </span>

              {effectiveMode !== 'OPTION' && activeOptBar && activeOption && (
                <>
                  <span className="text-amber-300 pt-1 border-t border-slate-800">
                    ₹{activeOption.strike} {activeOption.side}
                  </span>
                  <span className="text-right text-amber-300 font-semibold pt-1 border-t border-slate-800">
                    ₹{formatPrice(activeOptBar.close)}
                  </span>
                  <span className="text-slate-400">Opt O/H/L</span>
                  <span className="text-right text-slate-300 text-[10px]">
                    {activeOptBar.open.toFixed(1)}/{activeOptBar.high.toFixed(1)}/
                    {activeOptBar.low.toFixed(1)}
                  </span>
                </>
              )}

              {effectiveMode === 'OPTION' && activeCashBar && (
                <>
                  <span className="text-sky-300 pt-1 border-t border-slate-800">Cash Close</span>
                  <span className="text-right text-sky-300 font-semibold pt-1 border-t border-slate-800">
                    ₹{formatPrice(activeCashBar.close)}
                  </span>
                </>
              )}

              {activeRsi10 !== null && (
                <>
                  <span className="text-slate-400 pt-1 border-t border-slate-800">RSI(10)</span>
                  <span
                    className={`text-right font-semibold pt-1 border-t border-slate-800 ${
                      activeIsRsiGt70 ? 'text-amber-300' : 'text-sky-300'
                    }`}
                  >
                    {activeIsRsiGt70 ? '◆ ' : ''}
                    {activeRsi10.toFixed(1)}
                    {activeIsRsiGt70 ? ' >70' : ''}
                  </span>
                </>
              )}

              <span className="text-slate-400">Volume</span>
              <span className="text-right text-slate-200">{formatVolume(activeBar.volume)}</span>
            </div>
          </div>
        )}

        {/* Jump back to live candle / Auto-Fit buttons when panned or manually scaled */}
        {(clampedOffset > 1 || !yAutoScale) && (
          <div className="absolute bottom-11 right-[84px] z-20 flex items-center gap-1.5">
            {!yAutoScale && (
              <button
                type="button"
                onClick={() => {
                  setYAutoScale(true);
                  setYManualRange(null);
                }}
                className="px-2 py-1 rounded border border-amber-400/80 bg-[#0F172A]/95 text-amber-300 hover:bg-amber-950/60 text-[11px] font-mono-num font-semibold cursor-pointer shadow"
              >
                Auto Y
              </button>
            )}
            {clampedOffset > 1 && (
              <button
                type="button"
                onClick={() => setRightOffset(-4)}
                className="px-2.5 py-1 rounded border border-sky-500/60 bg-[#0F172A]/95 text-sky-300 hover:bg-sky-950/60 text-[11px] font-medium cursor-pointer shadow"
              >
                Jump to Live →
              </button>
            )}
          </div>
        )}
      </div>

      {/* Subtle interaction footer */}
      <div className="px-3 py-1 border-t border-slate-800/70 bg-[#0F172A]/60 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 font-mono-num">
        <span>
          TradingView Controls: Drag anywhere up/down &amp; left/right · Drag price/time axis to
          scale · Scroll wheel to zoom · Double-click to Auto-fit ({visibleBars.length}/{totalBars}{' '}
          bars)
        </span>
        <span>
          {effectiveMode !== 'CASH'
            ? 'Option candles: BS Est synced to live Cash OHLC'
            : isMarketOpen
            ? 'Live NSE Candles Updating Every 5s'
            : 'NSE Session Candles · Live Polling Active'}
        </span>
      </div>
    </div>
  );
};
