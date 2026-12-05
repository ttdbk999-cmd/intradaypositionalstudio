import {
  Activity,
  BarChart2,
  Download,
  ExternalLink,
  Flame,
  Pin,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  ThreeVolBarPoint,
  ThreeVolScannerResponse,
  ThreeVolSeriesResponse,
  ThreeVolStockRow,
  ThreeVolTimeframe,
  ThreeVolTimeMode,
} from '../types/market.js';
import { useStockHover } from './StockHoverChart.js';

interface ThreeVolViewProps {
  pinnedSymbols: Set<string>;
  onTogglePinSymbol: (symbol: string) => void;
  onSelectStock: (symbol: string) => void;
}

type QuickFilter =
  | 'ALL'
  | 'FRESH_BREAK'
  | 'ANOMALY'
  | 'KDE_HIGH'
  | 'TIME_RVOL'
  | 'CLASSIC_RVOL'
  | 'LSMA_ENTRY';

type DirFilter = 'ALL' | 'BULL' | 'BEAR';
type SortKey = 'DEFAULT' | 'TIME_RVOL' | 'CLASSIC_RVOL' | 'KDE' | 'CHG' | 'VOL';
type PaneMode = 'RVOL_RATIOS' | 'RAW_VOLUME';

function formatCompactVol(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2).replace(/\.00$/, '')}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2).replace(/\.00$/, '')}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(v));
}

function formatRatio(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  return `${v.toFixed(2)}x`;
}

function formatPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  return `${v.toFixed(1)}%`;
}

interface DualPaneChartProps {
  series: ThreeVolSeriesResponse | null;
  loading: boolean;
  paneMode: PaneMode;
  showAvgInTable: boolean;
  onOpenDrawer: (symbol: string) => void;
}

const ThreeVolDualPaneChart: React.FC<DualPaneChartProps> = ({
  series,
  loading,
  paneMode,
  showAvgInTable,
  onOpenDrawer,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const bars = useMemo<ThreeVolBarPoint[]>(() => {
    if (!series?.bars?.length) return [];
    return series.bars.slice(-110);
  }, [series]);

  const width = 1040;
  const priceTop = 18;
  const priceH = 225;
  const gapY = 18;
  const volTop = priceTop + priceH + gapY;
  const volH = 142;
  const totalH = volTop + volH + 22;
  const padL = 14;
  const padR = 64;
  const plotW = width - padL - padR;

  const activeBar =
    hoverIdx !== null && bars[hoverIdx]
      ? bars[hoverIdx]
      : bars.length > 0
        ? bars[bars.length - 1]
        : null;

  const layout = useMemo(() => {
    if (bars.length === 0) return null;
    let pMin = Infinity;
    let pMax = -Infinity;
    for (const b of bars) {
      if (b.low < pMin) pMin = b.low;
      if (b.high > pMax) pMax = b.high;
      if (b.stValue !== null) {
        if (b.stValue < pMin) pMin = b.stValue;
        if (b.stValue > pMax) pMax = b.stValue;
      }
    }
    if (!Number.isFinite(pMin) || !Number.isFinite(pMax) || pMax <= pMin) {
      pMin = 0;
      pMax = 100;
    }
    const pPad = (pMax - pMin) * 0.08;
    pMin -= pPad;
    pMax += pPad;

    const xStep = plotW / Math.max(1, bars.length);
    const barW = Math.max(2, Math.min(8, xStep * 0.68));
    const xAt = (i: number) => padL + i * xStep + xStep * 0.5;
    const yPrice = (p: number) => priceTop + ((pMax - p) / Math.max(1e-6, pMax - pMin)) * priceH;

    // Lower pane scaling
    let vMin = 0;
    let vMax = 2.5;
    if (paneMode === 'RVOL_RATIOS') {
      let maxRatio = 2.2;
      for (const b of bars) {
        if (b.timeRvol !== null && b.timeRvol > maxRatio) maxRatio = b.timeRvol;
        if (b.classicRvol !== null && b.classicRvol > maxRatio) maxRatio = b.classicRvol;
      }
      vMin = 0;
      vMax = Math.min(8, Math.max(2.2, maxRatio * 1.1));
    } else {
      let maxVol = 1;
      for (const b of bars) {
        if (b.volume > maxVol) maxVol = b.volume;
        if (b.lsma50 !== null && b.lsma50 > maxVol) maxVol = b.lsma50;
        if (b.sma20 !== null && b.sma20 > maxVol) maxVol = b.sma20;
      }
      vMin = 0;
      vMax = maxVol * 1.12;
    }
    const yVol = (v: number) => {
      const clamped = Math.max(vMin, Math.min(vMax, v));
      return volTop + ((vMax - clamped) / Math.max(1e-6, vMax - vMin)) * volH;
    };

    return { pMin, pMax, vMin, vMax, xStep, barW, xAt, yPrice, yVol };
  }, [bars, paneMode, plotW]);

  if (!series || bars.length === 0 || !layout) {
    return (
      <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-6 text-center text-xs text-slate-400">
        {loading ? 'Loading 3VOL dual-pane chart...' : 'Select any F&O stock below to inspect its 3VOL chart.'}
      </div>
    );
  }

  const { pMin, pMax, vMax, xAt, yPrice, yVol, barW } = layout;

  // Build polyline segments for SuperTrend (split on direction flip matching plot.style_linebr)
  const stBullSegments: string[] = [];
  const stBearSegments: string[] = [];
  let curSeg: string[] = [];
  let curDir: 'BULL' | 'BEAR' | null = null;

  const flushSeg = () => {
    if (curSeg.length >= 2 && curDir) {
      if (curDir === 'BULL') stBullSegments.push(curSeg.join(' '));
      else stBearSegments.push(curSeg.join(' '));
    }
    curSeg = [];
  };

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (b.stValue === null) {
      flushSeg();
      curDir = null;
      continue;
    }
    if (curDir !== null && curDir !== b.stDirection) {
      flushSeg();
    }
    curDir = b.stDirection;
    curSeg.push(`${xAt(i).toFixed(1)},${yPrice(b.stValue).toFixed(1)}`);
  }
  flushSeg();

  // Build lower pane line paths
  const buildLinePath = (getter: (b: ThreeVolBarPoint) => number | null) => {
    let d = '';
    let started = false;
    for (let i = 0; i < bars.length; i++) {
      const v = getter(bars[i]);
      if (v === null || !Number.isFinite(v)) {
        started = false;
        continue;
      }
      const cmd = started ? 'L' : 'M';
      d += `${cmd}${xAt(i).toFixed(1)},${yVol(v).toFixed(1)} `;
      started = true;
    }
    return d;
  };

  const classicRvolPath = paneMode === 'RVOL_RATIOS' ? buildLinePath((b) => b.classicRvol) : '';
  const lsma50Path = paneMode === 'RAW_VOLUME' ? buildLinePath((b) => b.lsma50) : '';
  const sma20Path = paneMode === 'RAW_VOLUME' ? buildLinePath((b) => b.sma20) : '';
  const hullPath = paneMode === 'RAW_VOLUME' ? buildLinePath((b) => b.hullMa) : '';
  const almaPath = paneMode === 'RAW_VOLUME' ? buildLinePath((b) => b.almaVol) : '';

  const priceTicks = [pMax, pMin + (pMax - pMin) * 0.66, pMin + (pMax - pMin) * 0.33, pMin];
  const baseOneY = paneMode === 'RVOL_RATIOS' ? yVol(1) : yVol(0);

  return (
    <div className="rounded-lg border border-slate-800 bg-[#090F1E] overflow-hidden">
      {/* Compact Header Strip */}
      <div className="px-3 py-2 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 bg-[#0D1528]">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-slate-100 text-sm tracking-tight">{series.symbol}</span>
          <span className="text-[11px] font-mono-num text-slate-400">
            {series.timeframe} · {series.timeMode}
          </span>
          {activeBar && (
            <>
              <span className="text-slate-700">|</span>
              <span className="font-mono-num text-slate-300">
                C <strong className="text-slate-100">₹{activeBar.close.toFixed(2)}</strong>
              </span>
              <span className="font-mono-num text-emerald-300">
                Time RVOL <strong>{formatRatio(activeBar.timeRvol)}</strong>
              </span>
              <span className="font-mono-num text-amber-300">
                Classic <strong>{formatRatio(activeBar.classicRvol)}</strong>
              </span>
              <span className="font-mono-num text-sky-300">
                KDE <strong>{formatPct(activeBar.fluxKdePct)}</strong>
              </span>
              <span
                className={`font-mono-num font-semibold ${
                  activeBar.stDirection === 'BULL' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                ST(10,3) {activeBar.stDirection}{' '}
                {activeBar.stValue !== null ? `₹${activeBar.stValue.toFixed(1)}` : '—'}
              </span>
              {activeBar.isAnomaly && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-200 text-[10px] font-mono-num font-bold">
                  ANOMALY
                </span>
              )}
              {activeBar.entrySignal && (
                <span className="px-1.5 py-0.5 rounded bg-yellow-500/20 border border-yellow-400/60 text-yellow-200 text-[10px] font-mono-num font-bold">
                  LSMA ENTRY
                </span>
              )}
            </>
          )}
        </div>

        {/* Original veryfid-style compact numeric table (top-right, values only) + Drawer link */}
        <div className="flex items-center gap-3">
          {activeBar && (
            <div className="flex items-center gap-2.5 px-2.5 py-0.5 rounded bg-[#070C18] border border-slate-800 font-mono-num text-xs">
              <span title="Classic RVOL (30-bar previous SMA)" className="text-yellow-300 font-semibold">
                {formatRatio(activeBar.classicRvol)}
              </span>
              {showAvgInTable && (
                <span title="Classic 30-bar Avg Volume" className="text-sky-400">
                  {formatCompactVol(activeBar.classicAvg)}
                </span>
              )}
              <span
                title="Current Bar Volume"
                className={activeBar.close >= activeBar.open ? 'text-[#26a69a] font-semibold' : 'text-[#f05350] font-semibold'}
              >
                {formatCompactVol(activeBar.volume)}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => onOpenDrawer(series.symbol)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-sky-500/50 bg-sky-950/40 hover:bg-sky-900/50 text-sky-200 text-[11px] font-medium cursor-pointer"
          >
            <span>Option Chart</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Dual-Pane SVG */}
      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${totalH}`}
          className="w-full h-auto block select-none"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * width;
            const idx = Math.floor((relX - padL) / layout.xStep);
            if (idx >= 0 && idx < bars.length) setHoverIdx(idx);
          }}
        >
          {/* Upper Price Grid */}
          {priceTicks.map((pt, k) => {
            const y = yPrice(pt);
            return (
              <g key={`pg-${k}`}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="#1e293b"
                  strokeDasharray="2 3"
                  strokeWidth={1}
                />
                <text
                  x={width - padR + 5}
                  y={y + 3}
                  fill="#64748b"
                  fontSize="10"
                  fontFamily="ui-monospace, monospace"
                >
                  {pt.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Flux Volume-KDE Opacity Gradient Fill between Body Midpoint and SuperTrend */}
          {bars.map((b, i) => {
            if (i === 0 || b.stValue === null || bars[i - 1].stValue === null) return null;
            if (b.stDirection !== bars[i - 1].stDirection) return null;
            const prob = b.fluxKdePct !== null ? b.fluxKdePct / 100 : null;
            // Pine: transparency = maxOpacity - prob * (maxOpacity - minOpacity) => alpha = 1 - transparency/100
            const alpha =
              prob !== null ? Math.max(0.04, Math.min(0.47, 1 - (99 - prob * (99 - 53)) / 100)) : 0.05;
            const x0 = xAt(i - 1);
            const x1 = xAt(i);
            const mid0 = yPrice((bars[i - 1].open + bars[i - 1].close) / 2);
            const mid1 = yPrice((b.open + b.close) / 2);
            const st0 = yPrice(bars[i - 1].stValue as number);
            const st1 = yPrice(b.stValue);
            const fillColor = b.stDirection === 'BULL' ? '#09d142' : '#f23646';
            return (
              <polygon
                key={`grad-${i}`}
                points={`${x0},${mid0} ${x1},${mid1} ${x1},${st1} ${x0},${st0}`}
                fill={fillColor}
                fillOpacity={alpha}
              />
            );
          })}

          {/* Candlesticks */}
          {bars.map((b, i) => {
            const x = xAt(i);
            const yO = yPrice(b.open);
            const yC = yPrice(b.close);
            const yH = yPrice(b.high);
            const yL = yPrice(b.low);
            const isUp = b.close >= b.open;
            const color = isUp ? '#26a69a' : '#f05350';
            const bodyTop = Math.min(yO, yC);
            const bodyH = Math.max(1.2, Math.abs(yC - yO));
            return (
              <g key={`c-${i}`}>
                <line x1={x} x2={x} y1={yH} y2={yL} stroke={color} strokeWidth={1} />
                <rect
                  x={x - barW / 2}
                  y={bodyTop}
                  width={barW}
                  height={bodyH}
                  fill={color}
                  rx={0.5}
                />
              </g>
            );
          })}

          {/* Flux SuperTrend(10,3) Lines */}
          {stBullSegments.map((pts, i) => (
            <polyline
              key={`stb-${i}`}
              points={pts}
              fill="none"
              stroke="#09d142"
              strokeWidth={1.8}
            />
          ))}
          {stBearSegments.map((pts, i) => (
            <polyline
              key={`str-${i}`}
              points={pts}
              fill="none"
              stroke="#f23646"
              strokeWidth={1.8}
            />
          ))}

          {/* Bull/Bear Flux Breakout Arrows + KDE % Labels */}
          {bars.map((b, i) => {
            if ((!b.bullSignal && !b.bearSignal) || b.stValue === null) return null;
            const x = xAt(i);
            const y = yPrice(b.stValue);
            const label = `Vol: ${formatPct(b.fluxKdePct)}`;
            if (b.bullSignal) {
              return (
                <g key={`sig-${i}`}>
                  <polygon
                    points={`${x},${y + 3} ${x - 4},${y + 11} ${x + 4},${y + 11}`}
                    fill="#09d142"
                  />
                  <text
                    x={x}
                    y={y + 21}
                    textAnchor="middle"
                    fill="#e2e8f0"
                    fontSize="9"
                    fontFamily="ui-monospace, monospace"
                    fontWeight="600"
                  >
                    {label}
                  </text>
                </g>
              );
            }
            return (
              <g key={`sig-${i}`}>
                <polygon
                  points={`${x},${y - 3} ${x - 4},${y - 11} ${x + 4},${y - 11}`}
                  fill="#f23646"
                />
                <text
                  x={x}
                  y={y - 14}
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize="9"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="600"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Pane Separator */}
          <line
            x1={padL}
            x2={width - padR}
            y1={volTop - 8}
            y2={volTop - 8}
            stroke="#1e293b"
            strokeWidth={1}
          />
          <text
            x={padL + 4}
            y={volTop + 4}
            fill="#94a3b8"
            fontSize="9.5"
            fontFamily="ui-monospace, monospace"
          >
            {paneMode === 'RVOL_RATIOS'
              ? '1 | Time RVOL (histbase = 1.0x)  ·  2 | Classic RVOL (yellow line)'
              : '2 | Raw Volume · LSMA(50) cyan · SMA(20) / Hull / ALMA · Yellow Dots = LSMA Entry · Bright = Anomaly'}
          </text>

          {/* Lower Volume Pane */}
          {paneMode === 'RVOL_RATIOS' ? (
            <>
              {/* 1.0x Normal Volume Reference Line */}
              <line
                x1={padL}
                x2={width - padR}
                y1={baseOneY}
                y2={baseOneY}
                stroke="#64748b"
                strokeDasharray="3 3"
                strokeWidth={1}
              />
              <text
                x={width - padR + 5}
                y={baseOneY + 3}
                fill="#94a3b8"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                1.00x
              </text>
              <text
                x={width - padR + 5}
                y={volTop + 10}
                fill="#64748b"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                {vMax.toFixed(1)}x
              </text>

              {/* Time RVOL Histogram anchored at 1.0 (histbase=1) */}
              {bars.map((b, i) => {
                if (b.timeRvol === null) return null;
                const x = xAt(i);
                const yVal = yVol(b.timeRvol);
                const yTop = Math.min(yVal, baseOneY);
                const h = Math.max(1, Math.abs(yVal - baseOneY));
                const above = b.timeRvol > 1;
                return (
                  <rect
                    key={`tr-${i}`}
                    x={x - barW / 2}
                    y={yTop}
                    width={barW}
                    height={h}
                    fill={above ? '#22c55e' : '#ef4444'}
                    fillOpacity={0.55}
                  />
                );
              })}

              {/* Classic RVOL Line (yellow) */}
              {classicRvolPath && (
                <path d={classicRvolPath} fill="none" stroke="#facc15" strokeWidth={1.6} />
              )}
            </>
          ) : (
            <>
              <text
                x={width - padR + 5}
                y={volTop + 10}
                fill="#64748b"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                {formatCompactVol(vMax)}
              </text>
              <text
                x={width - padR + 5}
                y={volTop + volH}
                fill="#64748b"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                0
              </text>

              {/* Raw Volume Columns + Anomaly Highlights */}
              {bars.map((b, i) => {
                const x = xAt(i);
                const yVal = yVol(b.volume);
                const yZero = yVol(0);
                const h = Math.max(1, yZero - yVal);
                const isUp = b.close >= b.open;
                const baseCol = isUp ? '#00ffaa' : '#ef4444';
                return (
                  <g key={`rv-${i}`}>
                    <rect
                      x={x - barW / 2}
                      y={yVal}
                      width={barW}
                      height={h}
                      fill={baseCol}
                      fillOpacity={b.isAnomaly ? 0.92 : 0.38}
                      stroke={b.isAnomaly ? '#fde047' : 'none'}
                      strokeWidth={b.isAnomaly ? 0.8 : 0}
                    />
                    {b.entrySignal && (
                      <circle cx={x} cy={volTop + 12} r={2.8} fill="#facc15" />
                    )}
                  </g>
                );
              })}

              {/* Overlay Volume MAs (SMA20, Hull, ALMA, LSMA50) */}
              {sma20Path && (
                <path d={sma20Path} fill="none" stroke="#3b82f6" strokeOpacity={0.55} strokeWidth={1.1} />
              )}
              {hullPath && (
                <path d={hullPath} fill="none" stroke="#60a5fa" strokeOpacity={0.45} strokeWidth={1} />
              )}
              {almaPath && (
                <path d={almaPath} fill="none" stroke="#38bdf8" strokeOpacity={0.65} strokeWidth={1.1} />
              )}
              {lsma50Path && (
                <path d={lsma50Path} fill="none" stroke="#b2ebf2" strokeWidth={1.6} />
              )}
            </>
          )}

          {/* Hover Vertical Crosshair */}
          {hoverIdx !== null && bars[hoverIdx] && (
            <g>
              <line
                x1={xAt(hoverIdx)}
                x2={xAt(hoverIdx)}
                y1={priceTop}
                y2={volTop + volH}
                stroke="#94a3b8"
                strokeDasharray="2 2"
                strokeWidth={1}
              />
              <text
                x={Math.max(40, Math.min(width - padR - 40, xAt(hoverIdx)))}
                y={totalH - 5}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="9.5"
                fontFamily="ui-monospace, monospace"
              >
                {bars[hoverIdx].time}
              </text>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};

export const ThreeVolView: React.FC<ThreeVolViewProps> = ({
  pinnedSymbols,
  onTogglePinSymbol,
  onSelectStock,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [timeframe, setTimeframe] = useState<ThreeVolTimeframe>('15m');
  const [timeMode, setTimeMode] = useState<ThreeVolTimeMode>('Cumulative');
  const [paneMode, setPaneMode] = useState<PaneMode>('RVOL_RATIOS');
  const [thresholdEnabled, setThresholdEnabled] = useState<boolean>(false);
  const [kdeThreshold, setKdeThreshold] = useState<number>(70);
  const [showAvgInTable, setShowAvgInTable] = useState<boolean>(true);

  const [quickFilter, setQuickFilter] = useState<QuickFilter>('ALL');
  const [dirFilter, setDirFilter] = useState<DirFilter>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('DEFAULT');
  const [search, setSearch] = useState<string>('');

  const [scanData, setScanData] = useState<ThreeVolScannerResponse | null>(null);
  const [scanLoading, setScanLoading] = useState<boolean>(true);
  const [selectedChartSymbol, setSelectedChartSymbol] = useState<string | null>(null);
  const [chartSeries, setChartSeries] = useState<ThreeVolSeriesResponse | null>(null);
  const [chartLoading, setChartLoading] = useState<boolean>(false);

  const fetchScan = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        tf: timeframe,
        timeMode,
        kdeThreshold: String(kdeThreshold),
        thresholdEnabled: thresholdEnabled ? '1' : '0',
      });
      const r = await fetch(`/api/market/three-vol?${qs.toString()}`);
      if (!r.ok) return;
      const data: ThreeVolScannerResponse = await r.json();
      setScanData(data);
      setSelectedChartSymbol((prev) => {
        if (prev && data.rows.some((row) => row.symbol === prev)) return prev;
        return data.rows[0]?.symbol ?? null;
      });
    } finally {
      setScanLoading(false);
    }
  }, [timeframe, timeMode, kdeThreshold, thresholdEnabled]);

  useEffect(() => {
    setScanLoading(true);
    void fetchScan();
    const timer = setInterval(() => void fetchScan(), 12_000);
    return () => clearInterval(timer);
  }, [fetchScan]);

  useEffect(() => {
    if (!selectedChartSymbol) return;
    let cancelled = false;
    setChartLoading(true);
    const qs = new URLSearchParams({
      tf: timeframe,
      timeMode,
      kdeThreshold: String(kdeThreshold),
      thresholdEnabled: thresholdEnabled ? '1' : '0',
    });
    fetch(`/api/market/three-vol/series/${encodeURIComponent(selectedChartSymbol)}?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ThreeVolSeriesResponse | null) => {
        if (!cancelled && d) setChartSeries(d);
      })
      .finally(() => {
        if (!cancelled) setChartLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedChartSymbol, timeframe, timeMode, kdeThreshold, thresholdEnabled, scanData?.generatedAtIst]);

  const filteredRows = useMemo<ThreeVolStockRow[]>(() => {
    const base = scanData?.rows ?? [];
    const q = search.trim().toUpperCase();
    const list = base.filter((r) => {
      if (q && !r.symbol.includes(q) && !r.sector.toUpperCase().includes(q)) return false;
      if (dirFilter !== 'ALL' && r.stDirection !== dirFilter) return false;
      if (quickFilter === 'FRESH_BREAK' && !r.freshBullSignal && !r.freshBearSignal) return false;
      if (quickFilter === 'ANOMALY' && !r.isAnomaly) return false;
      if (quickFilter === 'KDE_HIGH' && (r.fluxKdePct ?? -1) < kdeThreshold) return false;
      if (quickFilter === 'TIME_RVOL' && (r.timeRvol ?? 0) < 1.5) return false;
      if (quickFilter === 'CLASSIC_RVOL' && (r.classicRvol ?? 0) < 1.5) return false;
      if (quickFilter === 'LSMA_ENTRY' && !r.entrySignal) return false;
      return true;
    });

    if (sortKey === 'DEFAULT') return list;
    return [...list].sort((a, b) => {
      if (sortKey === 'TIME_RVOL') return (b.timeRvol ?? -1) - (a.timeRvol ?? -1);
      if (sortKey === 'CLASSIC_RVOL') return (b.classicRvol ?? -1) - (a.classicRvol ?? -1);
      if (sortKey === 'KDE') return (b.fluxKdePct ?? -1) - (a.fluxKdePct ?? -1);
      if (sortKey === 'CHG') return Math.abs(b.liveChangePct) - Math.abs(a.liveChangePct);
      if (sortKey === 'VOL') return b.barVolume - a.barVolume;
      return 0;
    });
  }, [scanData, search, dirFilter, quickFilter, kdeThreshold, sortKey]);

  const handleDownloadCsv = () => {
    const qs = new URLSearchParams({
      tf: timeframe,
      timeMode,
      kdeThreshold: String(kdeThreshold),
      thresholdEnabled: thresholdEnabled ? '1' : '0',
    });
    const a = document.createElement('a');
    a.href = `/api/market/three-vol/export?${qs.toString()}`;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const sum = scanData?.summary;

  return (
    <div className="p-4 space-y-4">
      {/* Header & Controls */}
      <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart2 className="w-5 h-5 text-cyan-400" />
              <h2 className="text-base font-bold text-slate-100">
                Three Volume Indicators | Clean (3VOL)
              </h2>
              <span className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-700/60 text-cyan-200 text-[10px] font-mono-num">
                Standalone · Exact Pine v6 Math
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              1) Official 10D Time-of-Day RVOL · 2) Classic veryfid RVOL (30-bar prev SMA + LSMA50/21/6 + Hull + ALMA + StdDev Anomalies) · 3) Flux SuperTrend(10,3) + Close-Location Directional RV + Gaussian KDE %.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Timeframe */}
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5">
              {(['5m', '15m', '1h', '1D'] as ThreeVolTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2.5 py-1 rounded text-xs font-mono-num cursor-pointer ${
                    timeframe === tf
                      ? 'bg-sky-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            {/* Time Mode */}
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5">
              {(['Cumulative', 'Regular'] as ThreeVolTimeMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTimeMode(m)}
                  className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                    timeMode === m
                      ? 'bg-emerald-600/80 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            {/* Lower Pane Display Mode */}
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5">
              <button
                type="button"
                onClick={() => setPaneMode('RVOL_RATIOS')}
                className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                  paneMode === 'RVOL_RATIOS'
                    ? 'bg-cyan-600/80 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                RVOL Ratios
              </button>
              <button
                type="button"
                onClick={() => setPaneMode('RAW_VOLUME')}
                className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                  paneMode === 'RAW_VOLUME'
                    ? 'bg-cyan-600/80 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Raw Volume
              </button>
            </div>

            <button
              type="button"
              onClick={() => void fetchScan()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-700 bg-[#0B1120] hover:bg-slate-800 text-slate-200 text-xs cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-emerald-600/60 bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-200 text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Pine Settings Strip */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-800/80 text-xs text-slate-300">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={thresholdEnabled}
              onChange={(e) => setThresholdEnabled(e.target.checked)}
              className="rounded border-slate-700 bg-[#0B1120] text-sky-500"
            />
            <span>Flux KDE Activation Threshold</span>
          </label>
          <div className="inline-flex items-center gap-1.5 font-mono-num">
            <span className="text-slate-400">KDE %:</span>
            <input
              type="number"
              min={0}
              max={100}
              step={2.5}
              value={kdeThreshold}
              onChange={(e) =>
                setKdeThreshold(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
              }
              className="w-16 px-2 py-0.5 rounded bg-[#0B1120] border border-slate-700 text-slate-100 text-xs"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showAvgInTable}
              onChange={(e) => setShowAvgInTable(e.target.checked)}
              className="rounded border-slate-700 bg-[#0B1120] text-sky-500"
            />
            <span>Show Avg30 in Corner Table</span>
          </label>
          <span className="ml-auto text-[11px] font-mono-num text-slate-500">
            Universe: {scanData?.universeEvaluated ?? 0} stocks · Updated {scanData?.generatedAtIst ?? '--:--:--'} IST
          </span>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {[
          {
            label: 'Time RVOL ≥ 1.5x',
            val: sum?.timeRvolGt15Count ?? 0,
            cls: 'text-emerald-300',
            fk: 'TIME_RVOL' as QuickFilter,
          },
          {
            label: 'Classic RVOL ≥ 1.5x',
            val: sum?.classicRvolGt15Count ?? 0,
            cls: 'text-yellow-300',
            fk: 'CLASSIC_RVOL' as QuickFilter,
          },
          {
            label: 'Volume Anomalies',
            val: sum?.anomalyCount ?? 0,
            cls: 'text-amber-300',
            fk: 'ANOMALY' as QuickFilter,
          },
          {
            label: 'LSMA Entry Dots',
            val: sum?.entrySignalCount ?? 0,
            cls: 'text-cyan-300',
            fk: 'LSMA_ENTRY' as QuickFilter,
          },
          {
            label: 'Flux Fresh Bull',
            val: sum?.freshBullCount ?? 0,
            cls: 'text-emerald-400',
            fk: 'FRESH_BREAK' as QuickFilter,
          },
          {
            label: 'Flux Fresh Bear',
            val: sum?.freshBearCount ?? 0,
            cls: 'text-rose-400',
            fk: 'FRESH_BREAK' as QuickFilter,
          },
          {
            label: `Flux KDE ≥ ${kdeThreshold}%`,
            val: sum?.highKdeCount ?? 0,
            cls: 'text-sky-300',
            fk: 'KDE_HIGH' as QuickFilter,
          },
        ].map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => setQuickFilter((prev) => (prev === k.fk ? 'ALL' : k.fk))}
            className={`text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
              quickFilter === k.fk
                ? 'border-sky-500/80 bg-sky-950/35'
                : 'border-slate-800 bg-[#0F172A] hover:border-slate-700'
            }`}
          >
            <div className="text-[10.5px] text-slate-400">{k.label}</div>
            <div className={`text-lg font-bold font-mono-num mt-0.5 ${k.cls}`}>{k.val}</div>
          </button>
        ))}
      </div>

      {/* Dual-Pane Clean 3VOL Chart */}
      <ThreeVolDualPaneChart
        series={chartSeries}
        loading={chartLoading}
        paneMode={paneMode}
        showAvgInTable={showAvgInTable}
        onOpenDrawer={onSelectStock}
      />

      {/* Scanner Controls */}
      <div className="rounded-xl border border-slate-800 bg-[#0F172A] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-800 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', 'All'],
                ['FRESH_BREAK', 'Fresh ST Breaks'],
                ['ANOMALY', 'Anomalies'],
                ['KDE_HIGH', `KDE ≥ ${kdeThreshold}%`],
                ['TIME_RVOL', 'Time RVOL ≥ 1.5x'],
                ['CLASSIC_RVOL', 'Classic ≥ 1.5x'],
                ['LSMA_ENTRY', 'LSMA Entry'],
              ] as Array<[QuickFilter, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setQuickFilter(id)}
                className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  quickFilter === id
                    ? 'bg-sky-600 text-white'
                    : 'bg-[#0B1120] border border-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            {(['ALL', 'BULL', 'BEAR'] as DirFilter[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirFilter(d)}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  dirFilter === d
                    ? d === 'BULL'
                      ? 'bg-emerald-600 text-white font-semibold'
                      : d === 'BEAR'
                        ? 'bg-rose-600 text-white font-semibold'
                        : 'bg-slate-700 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-xs ml-auto">
            <span className="text-slate-400">Sort:</span>
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="bg-[#0B1120] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
            >
              <option value="DEFAULT">Signal + Time RVOL</option>
              <option value="TIME_RVOL">Time RVOL ↓</option>
              <option value="CLASSIC_RVOL">Classic RVOL ↓</option>
              <option value="KDE">Flux KDE % ↓</option>
              <option value="CHG">|Change %| ↓</option>
              <option value="VOL">Bar Volume ↓</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter symbol..."
                className="pl-7 pr-2.5 py-1 rounded bg-[#0B1120] border border-slate-700 text-xs text-slate-100 placeholder-slate-500 w-36 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0B1120] text-[10.5px] uppercase tracking-wider text-slate-400">
                <th className="py-2 px-3">Symbol</th>
                <th className="py-2 px-2.5 text-right">LTP / Chg</th>
                <th className="py-2 px-2.5 text-right">1 · Time RVOL</th>
                <th className="py-2 px-2.5 text-right">2 · Classic RVOL</th>
                <th className="py-2 px-2.5 text-right">Bar Vol / Avg30</th>
                <th className="py-2 px-2.5">Classic Flags</th>
                <th className="py-2 px-2.5">3 · Flux ST(10,3)</th>
                <th className="py-2 px-2.5 text-right">Buy / Sell RV</th>
                <th className="py-2 px-2.5 text-right">Flux KDE %</th>
                <th className="py-2 px-2.5">Last ST Break</th>
                <th className="py-2 px-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-500">
                    {scanLoading
                      ? 'Computing 3VOL indicators across F&O universe...'
                      : 'No stocks match the current 3VOL filter.'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => {
                  const isSelected = selectedChartSymbol === r.symbol;
                  const isPinned = pinnedSymbols.has(r.symbol);
                  return (
                    <tr
                      key={r.symbol}
                      onClick={() => setSelectedChartSymbol(r.symbol)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-sky-950/40' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            {...getHoverProps(r.symbol)}
                            onClick={(e) => {
                              e.stopPropagation();
                              dismissHover();
                              setSelectedChartSymbol(r.symbol);
                            }}
                            className="font-semibold text-slate-100 hover:text-sky-300"
                          >
                            {r.symbol}
                          </span>
                          {(r.freshBullSignal || r.freshBearSignal) && (
                            <span
                              className={`px-1 py-0 rounded text-[9.5px] font-mono-num font-bold ${
                                r.freshBullSignal
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                                  : 'bg-rose-500/20 text-rose-300 border border-rose-500/50'
                              }`}
                            >
                              {r.freshBullSignal ? 'FRESH BULL' : 'FRESH BEAR'}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {r.sector} · {r.tier}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-slate-100 font-medium">₹{r.ltp.toFixed(2)}</div>
                        <div
                          className={
                            r.liveChangePct >= 0 ? 'text-emerald-400 text-[10.5px]' : 'text-rose-400 text-[10.5px]'
                          }
                        >
                          {r.liveChangePct >= 0 ? '+' : ''}
                          {r.liveChangePct.toFixed(2)}%
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div
                          className={`font-bold ${
                            r.timeRvol === null
                              ? 'text-slate-500'
                              : r.timeRvol >= 1.5
                                ? 'text-emerald-300'
                                : r.timeRvol >= 1.0
                                  ? 'text-emerald-400/90'
                                  : 'text-rose-400/90'
                          }`}
                        >
                          {formatRatio(r.timeRvol)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {formatCompactVol(r.currentTimeVol)} / {formatCompactVol(r.pastTimeVol)}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div
                          className={`font-bold ${
                            r.classicRvol === null
                              ? 'text-slate-500'
                              : r.classicRvol >= 1.5
                                ? 'text-yellow-300'
                                : r.classicRvol >= 1.0
                                  ? 'text-slate-200'
                                  : 'text-slate-400'
                          }`}
                        >
                          {formatRatio(r.classicRvol)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {r.increasedVolume ? 'Vol > LSMA50' : 'Vol ≤ LSMA50'}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className={r.isGreenBar ? 'text-[#26a69a] font-medium' : 'text-[#f05350] font-medium'}>
                          {formatCompactVol(r.barVolume)}
                        </div>
                        <div className="text-[10px] text-sky-400/80">
                          avg {formatCompactVol(r.classicAvg)}
                        </div>
                      </td>

                      <td className="py-2 px-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {r.isAnomaly && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/60 text-amber-200 text-[10px] font-mono-num font-semibold">
                              <Flame className="w-2.5 h-2.5" />
                              Anomaly
                            </span>
                          )}
                          {r.entrySignal && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-yellow-500/20 border border-yellow-500/60 text-yellow-200 text-[10px] font-mono-num font-semibold">
                              <Sparkles className="w-2.5 h-2.5" />
                              {r.entrySources.join('+')}
                            </span>
                          )}
                          {!r.isAnomaly && !r.entrySignal && (
                            <span className="text-[10.5px] text-slate-600">—</span>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 font-mono-num">
                        <div
                          className={`inline-flex items-center gap-1 font-semibold ${
                            r.stDirection === 'BULL' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {r.stDirection === 'BULL' ? (
                            <TrendingUp className="w-3.5 h-3.5" />
                          ) : (
                            <TrendingDown className="w-3.5 h-3.5" />
                          )}
                          <span>{r.stDirection}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {r.stValue !== null ? `₹${r.stValue.toFixed(1)}` : '—'}
                          {r.distToStPct !== null && (
                            <span className="text-slate-500">
                              {' '}
                              ({r.distToStPct >= 0 ? '+' : ''}
                              {r.distToStPct.toFixed(1)}%)
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div className="text-emerald-300 text-[11px]">B {formatRatio(r.buyRv)}</div>
                        <div className="text-rose-300 text-[11px]">S {formatRatio(r.sellRv)}</div>
                      </td>

                      <td className="py-2 px-2.5 text-right font-mono-num">
                        <div
                          className={`font-bold ${
                            r.fluxKdePct === null
                              ? 'text-slate-500'
                              : r.fluxKdePct >= kdeThreshold
                                ? 'text-sky-300'
                                : 'text-slate-300'
                          }`}
                        >
                          {formatPct(r.fluxKdePct)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          n={r.stDirection === 'BULL' ? r.kdeBullSamples : r.kdeBearSamples}
                        </div>
                      </td>

                      <td className="py-2 px-2.5 font-mono-num">
                        {r.lastSignalSide ? (
                          <div>
                            <span
                              className={`font-semibold ${
                                r.lastSignalSide === 'BULL' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {r.lastSignalSide}
                            </span>{' '}
                            <span className="text-slate-400">{r.lastSignalTimeIst}</span>
                            <div className="text-[10px] text-slate-500">
                              {r.lastSignalBarsAgo === 0
                                ? 'current bar'
                                : `${r.lastSignalBarsAgo}b ago`}{' '}
                              · Vol {formatPct(r.lastSignalKdePct)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>

                      <td className="py-2 px-2.5 text-right">
                        <div
                          className="inline-flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onTogglePinSymbol(r.symbol)}
                            title={isPinned ? 'Unpin from Watchlist' : 'Pin to Watchlist'}
                            className={`p-1 rounded border cursor-pointer ${
                              isPinned
                                ? 'border-amber-500/70 bg-amber-950/50 text-amber-300'
                                : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectStock(r.symbol)}
                            title="Open Full Stock & Option Chart Drawer"
                            className="p-1 rounded border border-slate-800 bg-[#0B1120] text-sky-300 hover:border-sky-500/60 cursor-pointer"
                          >
                            <Activity className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
