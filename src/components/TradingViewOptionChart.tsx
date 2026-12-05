import { RotateCcw } from 'lucide-react';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { OptionMiniChartItem, StockAnalyticsRow } from '../types/market.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_OFFSET_MS = 19800 * 1000;

function formatIstAxis(tsMs: number, tf: string): string {
  const d = new Date(tsMs + IST_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTHS[d.getUTCMonth()];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (tf === '1D') return `${dd} ${mon}`;
  return `${hh}:${mm}`;
}

function formatIstHover(tsMs: number, tf: string): string {
  const d = new Date(tsMs + IST_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTHS[d.getUTCMonth()];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (tf === '1D') return `${dd} ${mon}`;
  return `${dd} ${mon} ${hh}:${mm}`;
}

function formatOptPrice(p: number): string {
  if (!Number.isFinite(p)) return '—';
  if (p >= 1000) return p.toFixed(0);
  if (p >= 100) return p.toFixed(1);
  return p.toFixed(2);
}

interface TradingViewOptionChartProps {
  chart: OptionMiniChartItem | undefined;
  stock: StockAnalyticsRow;
  height?: number;
  compact?: boolean;
}

type DragMode = 'NONE' | 'PAN_2D' | 'SCALE_Y' | 'SCALE_X';

/**
 * TradingView-Style Interactive ATM Option-Only Candlestick Chart.
 * - Free 2D Drag Pan: drag left/right (back & forth + future whitespace) AND up/down (vertical price view)
 * - Right Price Axis Drag (ns-resize): stretch/compress vertical Y scale (double-click to Auto-fit)
 * - Bottom Time Axis Drag (ew-resize): stretch/compress horizontal candle width (double-click to reset)
 * - Non-passive Mouse Wheel: zoom anchored at cursor (Shift+wheel / trackpad X to pan, Alt+wheel / axis wheel to zoom Y)
 * - Strictly renders ATM Option candlesticks & projected ZGL Option Levels (NEVER stock/cash bars).
 */
export const TradingViewOptionChart: React.FC<TradingViewOptionChartProps> = ({
  chart,
  stock,
  height = 148,
  compact = false,
}) => {
  const clipId = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(compact ? 260 : 480);

  const defaultVisible = compact ? 34 : 52;
  const [visibleCount, setVisibleCount] = useState<number>(defaultVisible);
  // rightOffset: 0 = latest bar on right edge, >0 = panned back in history, <0 = whitespace on right
  const [rightOffset, setRightOffset] = useState<number>(compact ? -2 : -4);
  const [yAutoScale, setYAutoScale] = useState<boolean>(true);
  const [yManualRange, setYManualRange] = useState<{ min: number; max: number } | null>(null);

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const [dragMode, setDragMode] = useState<DragMode>('NONE');

  // Reset view when symbol or timeframe changes
  const tfKey = chart?.timeframe ?? '1h';
  useEffect(() => {
    setVisibleCount(defaultVisible);
    setRightOffset(compact ? -2 : -4);
    setYAutoScale(true);
    setYManualRange(null);
    setHoverIdx(null);
    setHoverY(null);
  }, [stock.symbol, tfKey, defaultVisible, compact]);

  // Crisp responsive container measurement
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 120) setWidth(Math.round(w));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rawBars = chart?.optionBars ?? [];
  const levels = chart?.optionLevels ?? [];
  const liveOpt = stock.option.ltp;

  // Sync live option LTP onto the final candle without mutating props
  const allBars = useMemo(() => {
    if (rawBars.length === 0) return [];
    const copy = rawBars.map((b) => ({ ...b }));
    const last = copy[copy.length - 1];
    if (last && Number.isFinite(liveOpt) && liveOpt > 0) {
      last.close = Number(liveOpt.toFixed(2));
      last.high = Number(Math.max(last.high, liveOpt).toFixed(2));
      last.low = Number(Math.min(last.low, liveOpt).toFixed(2));
    }
    return copy;
  }, [rawBars, liveOpt]);

  // Precompute EMA9 across full option series so panning back stays accurate
  const ema9Full = useMemo(() => {
    const out: number[] = [];
    const k = 2 / 10;
    for (let i = 0; i < allBars.length; i++) {
      const c = allBars[i].close;
      out.push(i === 0 ? c : c * k + out[i - 1] * (1 - k));
    }
    return out;
  }, [allBars]);

  // Geometry
  const padL = 4;
  const padR = compact ? 46 : 54;
  const padT = 8;
  const padB = compact ? 16 : 20;
  const plotW = Math.max(80, width - padL - padR);
  const plotH = Math.max(50, height - padT - padB);

  const totalBars = allBars.length;
  const minVisible = Math.min(10, Math.max(4, totalBars));
  const maxVisible = Math.max(minVisible, totalBars + 20);
  const clampedVisible = Math.max(minVisible, Math.min(maxVisible, visibleCount));

  // Allow negative rightOffset (future whitespace up to 40% of viewport) & positive up to history start
  const minRightOffset = -Math.max(4, Math.round(clampedVisible * 0.4));
  const maxRightOffset = Math.max(0, totalBars - Math.min(6, clampedVisible));
  const clampedOffset = Math.max(minRightOffset, Math.min(maxRightOffset, rightOffset));

  // Virtual window [winStart, winEnd) in bar-index space (can extend past totalBars for right whitespace)
  const winEnd = totalBars - clampedOffset;
  const winStart = winEnd - clampedVisible;

  const firstVisibleBarIdx = Math.max(0, Math.floor(winStart));
  const lastVisibleBarIdx = Math.min(totalBars - 1, Math.ceil(winEnd) - 1);

  const stepX = plotW / Math.max(1, clampedVisible);
  const bodyW = Math.max(1.5, Math.min(compact ? 8 : 11, stepX * 0.64));
  const xOfBarIdx = (barIdx: number) => padL + (barIdx - winStart + 0.5) * stepX;

  // Auto-fitted Y bounds from currently visible candles
  const autoYBounds = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = firstVisibleBarIdx; i <= lastVisibleBarIdx; i++) {
      const b = allBars[i];
      if (!b) continue;
      if (b.low < lo) lo = b.low;
      if (b.high > hi) hi = b.high;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = Math.max(0.1, liveOpt * 0.92);
      hi = Math.max(1, liveOpt * 1.08);
    }
    // Include active target level if reasonably close
    for (const lv of levels) {
      if (lv.isTarget && Math.abs(lv.price - liveOpt) <= Math.max(4, (hi - lo) * 2.2)) {
        lo = Math.min(lo, lv.price);
        hi = Math.max(hi, lv.price);
      }
    }
    const span = Math.max(0.5, hi - lo);
    return {
      min: Math.max(0.05, lo - span * 0.1),
      max: hi + span * 0.12,
    };
  }, [allBars, firstVisibleBarIdx, lastVisibleBarIdx, levels, liveOpt]);

  const yMin = !yAutoScale && yManualRange ? yManualRange.min : autoYBounds.min;
  const yMax = !yAutoScale && yManualRange ? yManualRange.max : autoYBounds.max;
  const ySpan = Math.max(0.05, yMax - yMin);

  const toY = (p: number) => padT + ((yMax - p) / ySpan) * plotH;
  const priceOfY = (y: number) => yMax - ((y - padT) / Math.max(1, plotH)) * ySpan;

  // Keep latest state in ref for smooth native non-passive wheel & pointer capture handlers
  const stateRef = useRef({
    clampedVisible,
    clampedOffset,
    minVisible,
    maxVisible,
    minRightOffset,
    maxRightOffset,
    yMin,
    yMax,
    ySpan,
    yAutoScale,
    plotW,
    plotH,
    padL,
    padT,
    padR,
    stepX,
    winStart,
  });
  stateRef.current = {
    clampedVisible,
    clampedOffset,
    minVisible,
    maxVisible,
    minRightOffset,
    maxRightOffset,
    yMin,
    yMax,
    ySpan,
    yAutoScale,
    plotW,
    plotH,
    padL,
    padT,
    padR,
    stepX,
    winStart,
  };

  // Drag gesture ref
  const dragRef = useRef<{
    mode: DragMode;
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
    startVisible: defaultVisible,
    startYMin: 0,
    startYMax: 100,
    movedVertically: false,
  });

  // Native non-passive wheel listener so mouse wheel / trackpad zooms cleanly without scrolling the page
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const s = stateRef.current;
      const rect = el.getBoundingClientRect();
      const rx = e.clientX - rect.left;
      const overPriceAxis = rx >= s.padL + s.plotW;

      // 1) Alt + wheel OR wheel directly on right price axis => vertical Y zoom
      if (overPriceAxis || e.altKey) {
        const factor = Math.exp(e.deltaY * 0.0022);
        const mid = (s.yMin + s.yMax) / 2;
        const half = Math.max(0.15, ((s.yMax - s.yMin) / 2) * factor);
        setYAutoScale(false);
        setYManualRange({
          min: Math.max(0.01, mid - half),
          max: mid + half,
        });
        return;
      }

      // 2) Horizontal trackpad swipe OR Shift + wheel => horizontal pan
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.15) {
        const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        const barShift = (rawDelta / Math.max(6, s.stepX)) * 1.4;
        setRightOffset((cur) =>
          Math.max(s.minRightOffset, Math.min(s.maxRightOffset, cur - barShift))
        );
        return;
      }

      // 3) Standard vertical wheel => TradingView cursor-anchored horizontal zoom
      const zoomFactor = e.deltaY > 0 ? 1.14 : 0.87;
      const nextVisible = Math.max(
        s.minVisible,
        Math.min(s.maxVisible, s.clampedVisible * zoomFactor)
      );
      const ratioFromLeft = Math.max(0, Math.min(1, (rx - s.padL) / Math.max(1, s.plotW)));
      const anchorBar = s.winStart + ratioFromLeft * s.clampedVisible;
      const nextWinStart = anchorBar - ratioFromLeft * nextVisible;
      const nextWinEnd = nextWinStart + nextVisible;
      const nextOffset = allBars.length - nextWinEnd;

      const nextMinOffset = -Math.max(4, Math.round(nextVisible * 0.4));
      const nextMaxOffset = Math.max(0, allBars.length - Math.min(6, nextVisible));

      setVisibleCount(nextVisible);
      setRightOffset(Math.max(nextMinOffset, Math.min(nextMaxOffset, nextOffset)));
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [allBars.length]);

  const handleResetAll = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setVisibleCount(defaultVisible);
    setRightOffset(compact ? -2 : -4);
    setYAutoScale(true);
    setYManualRange(null);
  };

  const handleToggleAutoY = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (yAutoScale) {
      setYAutoScale(false);
      setYManualRange({ min: autoYBounds.min, max: autoYBounds.max });
    } else {
      setYAutoScale(true);
      setYManualRange(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const svg = e.currentTarget;
    svg.setPointerCapture(e.pointerId);
    const rect = svg.getBoundingClientRect();
    const rx = e.clientX - rect.left;
    const ry = e.clientY - rect.top;

    let mode: DragMode = 'PAN_2D';
    if (rx >= padL + plotW && ry <= padT + plotH) {
      mode = 'SCALE_Y';
    } else if (ry > padT + plotH && rx < padL + plotW) {
      mode = 'SCALE_X';
    }

    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startOffset: clampedOffset,
      startVisible: clampedVisible,
      startYMin: yMin,
      startYMax: yMax,
      movedVertically: false,
    };
    setDragMode(mode);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const rx = e.clientX - rect.left;
    const ry = e.clientY - rect.top;

    const d = dragRef.current;
    if (d.mode !== 'NONE') {
      e.stopPropagation();
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;

      if (d.mode === 'PAN_2D') {
        // Smooth horizontal back/forth pan
        const barShift = dx / Math.max(1.5, plotW / Math.max(1, d.startVisible));
        const nextOffset = Math.max(
          minRightOffset,
          Math.min(maxRightOffset, d.startOffset + barShift)
        );
        setRightOffset(nextOffset);

        // Smooth vertical up/down pan once pointer moves vertically >= 4px (or already manual Y)
        if (!yAutoScale || d.movedVertically || Math.abs(dy) >= 4) {
          d.movedVertically = true;
          const span = Math.max(0.05, d.startYMax - d.startYMin);
          const priceShift = (dy / Math.max(1, plotH)) * span;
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
        // Drag right price scale up = zoom in vertically; down = zoom out vertically
        const factor = Math.exp(dy * 0.0085);
        const mid = (d.startYMin + d.startYMax) / 2;
        const half = Math.max(0.1, ((d.startYMax - d.startYMin) / 2) * factor);
        setYAutoScale(false);
        setYManualRange({
          min: Math.max(0.01, mid - half),
          max: mid + half,
        });
      } else if (d.mode === 'SCALE_X') {
        // Drag bottom time axis left/right = stretch/compress candle width
        const factor = Math.exp(-dx * 0.006);
        const nextVis = Math.max(minVisible, Math.min(maxVisible, d.startVisible * factor));
        setVisibleCount(nextVis);
      }
      return;
    }

    // Hover crosshair inside plot area
    if (rx >= padL && rx <= padL + plotW && ry >= padT && ry <= padT + plotH) {
      const barIdx = Math.floor(winStart + (rx - padL) / Math.max(0.1, stepX));
      if (barIdx >= 0 && barIdx < totalBars) {
        setHoverIdx(barIdx);
      } else {
        setHoverIdx(null);
      }
      setHoverY(ry);
    } else {
      setHoverIdx(null);
      setHoverY(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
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

  const handleDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = e.clientX - rect.left;
    const ry = e.clientY - rect.top;
    if (rx >= padL + plotW) {
      // Double-click price axis -> Auto Y-scale
      setYAutoScale(true);
      setYManualRange(null);
    } else if (ry > padT + plotH) {
      // Double-click time axis -> Reset horizontal zoom & jump live
      setVisibleCount(defaultVisible);
      setRightOffset(compact ? -2 : -4);
    } else {
      handleResetAll();
    }
  };

  if (allBars.length < 2) {
    return (
      <div
        ref={containerRef}
        style={{ height }}
        className="w-full rounded bg-[#080D18] border border-slate-800/80 flex items-center justify-center text-[10px] font-mono-num text-slate-500 animate-pulse"
      >
        Loading ATM Option chart…
      </div>
    );
  }

  // Price Y ticks (4 clean horizontal gridlines)
  const yTicks = [0.15, 0.4, 0.65, 0.88].map((f) => yMax - ySpan * f);

  // Time X ticks (3–5 evenly spaced visible bars)
  const xTickIndices: number[] = [];
  const visibleSpanBars = Math.max(1, lastVisibleBarIdx - firstVisibleBarIdx + 1);
  const desiredXTicks = compact ? 3 : 5;
  const xStride = Math.max(1, Math.floor(visibleSpanBars / desiredXTicks));
  for (let i = firstVisibleBarIdx; i <= lastVisibleBarIdx; i += xStride) {
    xTickIndices.push(i);
  }

  // Build visible EMA9 path
  const emaStart = Math.max(0, firstVisibleBarIdx - 1);
  const emaEnd = Math.min(allBars.length - 1, lastVisibleBarIdx + 1);
  let emaPath = '';
  for (let i = emaStart; i <= emaEnd; i++) {
    const cmd = i === emaStart ? 'M' : 'L';
    emaPath += `${cmd}${xOfBarIdx(i).toFixed(1)},${toY(ema9Full[i]).toFixed(1)} `;
  }

  const liveY = toY(liveOpt);
  const firstY = toY(stock.option.firstLtp);
  const hoveredBar = hoverIdx !== null ? allBars[hoverIdx] : null;

  // Locate exact candle matching positional detection timestamp (if present in chart bars)
  const detectedAtMs = stock.positionalPriority?.detectedAtMs ?? null;
  const detectedAtIst =
    stock.firstDetectedAtIst ?? stock.positionalPriority?.detectedAtIst ?? null;
  const detectedOptLtp = stock.positionalPriority?.detectedOptionLtp ?? null;
  let detectBarIdx: number | null = null;
  if (detectedAtMs !== null && allBars.length > 0) {
    const firstTs = allBars[0].ts;
    const lastTs = allBars[allBars.length - 1].ts;
    if (detectedAtMs >= firstTs - 3600_000 && detectedAtMs <= lastTs + 3600_000) {
      let bestIdx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < allBars.length; i++) {
        const diff = Math.abs(allBars[i].ts - detectedAtMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      detectBarIdx = bestIdx;
    }
  }
  const detectX = detectBarIdx !== null ? xOfBarIdx(detectBarIdx) : null;
  const detectY = detectedOptLtp !== null ? toY(detectedOptLtp) : null;

  const isModified =
    !yAutoScale ||
    Math.abs(clampedVisible - defaultVisible) > 2 ||
    Math.abs(clampedOffset - (compact ? -2 : -4)) > 1.5;

  const cursorClass =
    dragMode === 'PAN_2D'
      ? 'cursor-grabbing'
      : dragMode === 'SCALE_Y'
      ? 'cursor-ns-resize'
      : dragMode === 'SCALE_X'
      ? 'cursor-ew-resize'
      : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="relative w-full rounded bg-[#0B101D] border border-slate-800/90 overflow-hidden select-none touch-none"
      style={{ height }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={`block w-full h-full ${cursorClass}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          if (dragRef.current.mode === 'NONE') {
            setHoverIdx(null);
            setHoverY(null);
          }
        }}
        onDoubleClick={handleDoubleClick}
      >
        <defs>
          <clipPath id={`plot-clip-${clipId}`}>
            <rect x={padL} y={padT} width={plotW} height={plotH} />
          </clipPath>
          <clipPath id={`yaxis-clip-${clipId}`}>
            <rect x={padL + plotW} y={padT - 2} width={padR} height={plotH + 4} />
          </clipPath>
        </defs>

        {/* Subtle Horizontal Price Grid & Right Price Axis Labels */}
        {yTicks.map((price, idx) => {
          const gy = toY(price);
          return (
            <g key={`yt-${idx}`}>
              <line
                x1={padL}
                y1={gy}
                x2={padL + plotW}
                y2={gy}
                stroke="#182235"
                strokeWidth="0.9"
                shapeRendering="crispEdges"
              />
              <text
                x={padL + plotW + 4}
                y={gy + 3}
                fill="#787b86"
                fontSize={compact ? '8.5' : '9'}
                fontFamily="JetBrains Mono, monospace"
              >
                {formatOptPrice(price)}
              </text>
            </g>
          );
        })}

        {/* Vertical Time Grid & X-Axis Labels */}
        {xTickIndices.map((idx) => {
          const b = allBars[idx];
          if (!b) return null;
          const cx = xOfBarIdx(idx);
          if (cx < padL + 12 || cx > padL + plotW - 12) return null;
          return (
            <g key={`xt-${idx}`}>
              <line
                x1={cx}
                y1={padT}
                x2={cx}
                y2={padT + plotH}
                stroke="#161f30"
                strokeWidth="0.8"
                shapeRendering="crispEdges"
              />
              <text
                x={cx}
                y={padT + plotH + (compact ? 11 : 13)}
                textAnchor="middle"
                fill="#787b86"
                fontSize={compact ? '8' : '8.8'}
                fontFamily="JetBrains Mono, monospace"
              >
                {formatIstAxis(b.ts, tfKey)}
              </text>
            </g>
          );
        })}

        {/* Axis Borders */}
        <line
          x1={padL + plotW}
          y1={padT}
          x2={padL + plotW}
          y2={padT + plotH}
          stroke="#263248"
          strokeWidth="1"
        />
        <line
          x1={padL}
          y1={padT + plotH}
          x2={width}
          y2={padT + plotH}
          stroke="#263248"
          strokeWidth="1"
        />

        {/* CLIPPED MAIN OPTION PRICE PLOT */}
        <g clipPath={`url(#plot-clip-${clipId})`}>
          {/* Projected ZGL Option Levels (Electric Lemon Level Guy + MTF ZGL) */}
          {levels.map((lv, idx) => {
            const ly = toY(lv.price);
            if (ly < padT - 4 || ly > padT + plotH + 4) return null;
            const stroke = lv.zglColor ?? (lv.source === 'DARK' ? '#E6FF00' : '#F472B6');
            return (
              <g key={`lv-${idx}`}>
                <line
                  x1={padL}
                  y1={ly}
                  x2={padL + plotW}
                  y2={ly}
                  stroke={stroke}
                  strokeWidth={lv.isTarget ? 1.3 : 0.85}
                  strokeDasharray={lv.source === 'DARK' ? undefined : '3 2'}
                  opacity={lv.isTarget ? 0.95 : 0.62}
                />
                {!compact && (
                  <text
                    x={padL + plotW - 4}
                    y={ly - 2.5}
                    textAnchor="end"
                    fill={stroke}
                    fontSize="8"
                    fontFamily="JetBrains Mono, monospace"
                    opacity={0.9}
                  >
                    {lv.isTarget ? 'TGT ' : ''}
                    {lv.label ?? lv.source} ₹{lv.price.toFixed(1)}
                  </text>
                )}
              </g>
            );
          })}

          {/* First Recorded Option Premium reference line */}
          {firstY >= padT && firstY <= padT + plotH && (
            <line
              x1={padL}
              y1={firstY}
              x2={padL + plotW}
              y2={firstY}
              stroke="#38BDF8"
              strokeWidth="0.85"
              strokeDasharray="2 2"
              opacity="0.65"
            />
          )}

          {/* ATM Option Candlesticks ONLY */}
          {Array.from({ length: Math.max(0, lastVisibleBarIdx - firstVisibleBarIdx + 1) }).map(
            (_, k) => {
              const i = firstVisibleBarIdx + k;
              const b = allBars[i];
              if (!b) return null;
              const cx = xOfBarIdx(i);
              const up = b.close >= b.open;
              const color = up ? '#26a69a' : '#ef5350';
              const yHigh = toY(b.high);
              const yLow = toY(b.low);
              const yOpen = toY(b.open);
              const yClose = toY(b.close);
              const rectTop = Math.min(yOpen, yClose);
              const rectH = Math.max(1.2, Math.abs(yClose - yOpen));
              return (
                <g key={b.ts} shapeRendering="crispEdges">
                  <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth="1" />
                  <rect
                    x={cx - bodyW / 2}
                    y={rectTop}
                    width={bodyW}
                    height={rectH}
                    fill={color}
                  />
                </g>
              );
            }
          )}

          {/* Option EMA9 line */}
          {emaPath && (
            <path d={emaPath} fill="none" stroke="#FBBF24" strokeWidth="1.15" opacity="0.85" />
          )}

          {/* Exact Positional Detection Time Vertical Marker */}
          {detectX !== null && detectX >= padL && detectX <= padL + plotW && (
            <g pointerEvents="none">
              <line
                x1={detectX}
                y1={padT}
                x2={detectX}
                y2={padT + plotH}
                stroke="#F59E0B"
                strokeWidth={compact ? 1 : 1.25}
                strokeDasharray="3 2"
                opacity={0.85}
              />
              {detectY !== null && detectY >= padT && detectY <= padT + plotH && (
                <circle
                  cx={detectX}
                  cy={detectY}
                  r={compact ? 2.4 : 3.2}
                  fill="#FBBF24"
                  stroke="#0B1120"
                  strokeWidth="1"
                />
              )}
              {!compact && detectedAtIst && (
                <g>
                  <rect
                    x={Math.min(padL + plotW - 64, Math.max(padL + 2, detectX - 28))}
                    y={padT + 2}
                    width={62}
                    height={13}
                    rx={2}
                    fill="#78350F"
                    fillOpacity={0.92}
                  />
                  <text
                    x={Math.min(padL + plotW - 33, Math.max(padL + 33, detectX + 3))}
                    y={padT + 11}
                    textAnchor="middle"
                    fill="#FDE68A"
                    fontSize="8"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    DET {detectedAtIst.slice(0, 5)}
                  </text>
                </g>
              )}
            </g>
          )}

          {/* Live Option LTP dotted ray */}
          <line
            x1={padL}
            y1={liveY}
            x2={padL + plotW}
            y2={liveY}
            stroke="#FACC15"
            strokeWidth="0.95"
            strokeDasharray="2 2"
          />

          {/* Interactive Crosshair Lines */}
          {hoverIdx !== null && hoverY !== null && dragMode === 'NONE' && (
            <g pointerEvents="none">
              <line
                x1={xOfBarIdx(hoverIdx)}
                y1={padT}
                x2={xOfBarIdx(hoverIdx)}
                y2={padT + plotH}
                stroke="#787b86"
                strokeWidth="0.85"
                strokeDasharray="3 3"
              />
              <line
                x1={padL}
                y1={hoverY}
                x2={padL + plotW}
                y2={hoverY}
                stroke="#787b86"
                strokeWidth="0.85"
                strokeDasharray="3 3"
              />
            </g>
          )}
        </g>

        {/* Right Price Axis Live LTP Tag (clipped vertically to price axis) */}
        <g clipPath={`url(#yaxis-clip-${clipId})`}>
          <rect
            x={padL + plotW + 1}
            y={Math.max(padT, Math.min(padT + plotH - 13, liveY - 6.5))}
            width={padR - 2}
            height="13"
            rx="1.5"
            fill="#CA8A04"
          />
          <text
            x={padL + plotW + 4}
            y={Math.max(padT + 9, Math.min(padT + plotH - 4, liveY + 2.5))}
            fill="#0B1120"
            fontSize={compact ? '8.2' : '8.8'}
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            ₹{formatOptPrice(liveOpt)}
          </text>

          {/* Crosshair Hover Price Tag */}
          {hoverY !== null && dragMode === 'NONE' && (
            <g pointerEvents="none">
              <rect
                x={padL + plotW + 1}
                y={Math.max(padT, Math.min(padT + plotH - 13, hoverY - 6.5))}
                width={padR - 2}
                height="13"
                rx="1.5"
                fill="#363a45"
              />
              <text
                x={padL + plotW + 4}
                y={Math.max(padT + 9, Math.min(padT + plotH - 4, hoverY + 2.5))}
                fill="#ffffff"
                fontSize={compact ? '8.2' : '8.8'}
                fontFamily="JetBrains Mono, monospace"
              >
                {formatOptPrice(priceOfY(hoverY))}
              </text>
            </g>
          )}
        </g>

        {/* Interactive Cursor Hit-Zone Overlays for Right Price Axis (ns-resize) & Bottom Time Axis (ew-resize) */}
        <rect
          x={padL + plotW}
          y={padT}
          width={padR}
          height={plotH}
          fill="transparent"
          className="cursor-ns-resize"
        >
          <title>Drag up/down to scale price axis · Double-click for Auto</title>
        </rect>
        <rect
          x={padL}
          y={padT + plotH}
          width={plotW}
          height={padB}
          fill="transparent"
          className="cursor-ew-resize"
        >
          <title>Drag left/right to zoom time axis · Double-click to reset</title>
        </rect>
      </svg>

      {/* Top-Left Option Badge OR Live Crosshair OHLC Readout */}
      <div className="absolute top-1 left-1.5 pointer-events-none flex items-center gap-1 text-[9px] font-mono-num max-w-[calc(100%-64px)] truncate">
        {hoveredBar ? (
          <div className="px-1.5 py-0.5 rounded bg-[#0B1120]/90 border border-slate-700/80 text-slate-200 flex items-center gap-1.5">
            <span className="text-sky-300">{formatIstHover(hoveredBar.ts, tfKey)}</span>
            <span>O {formatOptPrice(hoveredBar.open)}</span>
            <span className="text-emerald-400">H {formatOptPrice(hoveredBar.high)}</span>
            <span className="text-rose-400">L {formatOptPrice(hoveredBar.low)}</span>
            <span className="text-white font-semibold">C {formatOptPrice(hoveredBar.close)}</span>
          </div>
        ) : (
          <>
            <span className="px-1 py-0.2 rounded bg-[#0B1120]/85 border border-slate-800 text-amber-300 font-semibold">
              OPT {tfKey}
            </span>
            <span className="px-1 py-0.2 rounded bg-[#0B1120]/85 border border-slate-800 text-sky-300">
              ₹{stock.option.strike} {stock.option.side}
            </span>
          </>
        )}
      </div>

      {/* Bottom-Right TradingView Corner Auto (A) & Reset Controls */}
      <div className="absolute bottom-0.5 right-0.5 z-10 flex items-center gap-0.5">
        {isModified && (
          <button
            type="button"
            onClick={handleResetAll}
            onPointerDown={(e) => e.stopPropagation()}
            title="Reset zoom, pan & jump to live candle (or double-click chart)"
            className="p-0.5 rounded bg-[#131C2E]/95 border border-slate-700 text-slate-300 hover:text-white hover:border-sky-500 cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
          </button>
        )}
        <button
          type="button"
          onClick={handleToggleAutoY}
          onPointerDown={(e) => e.stopPropagation()}
          title={
            yAutoScale
              ? 'Auto Y-Scale ON (drag chart up/down or drag price axis to adjust freely)'
              : 'Manual Y-Scale active — click to snap back to Auto'
          }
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
