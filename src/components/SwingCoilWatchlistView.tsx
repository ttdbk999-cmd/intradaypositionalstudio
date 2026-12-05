import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock,
  Crosshair,
  Crown,
  Download,
  Flame,
  Pin,
  RefreshCw,
  Search,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  Side,
  SwingCoilFunnelRow,
  SwingCoilHistoryDay,
  SwingCoilLiveStatus,
  SwingCoilSignal,
  SwingCoilTier,
  SwingCoilWatchlistResponse,
} from '../types/market.js';
import { useStockHover } from './StockHoverChart.js';

interface SwingCoilWatchlistViewProps {
  pinnedSymbols: Set<string>;
  onTogglePinSymbol: (symbol: string) => void;
  onSelectStock: (symbol: string) => void;
}

type SubTab = 'TODAY_ACTIVE' | 'NEXT_SESSION' | 'PROOF_120D';
type StatusFilter = 'ALL' | SwingCoilLiveStatus;
type TierFilter = 'ALL' | SwingCoilTier;

const STATUS_STYLE: Record<SwingCoilLiveStatus, { label: string; cls: string }> = {
  TRIGGERED: {
    label: 'TRIGGERED',
    cls: 'border-emerald-400/90 bg-emerald-500/20 text-emerald-200 font-bold',
  },
  TESTING: {
    label: 'TESTING',
    cls: 'border-amber-400/90 bg-amber-500/20 text-amber-200 font-semibold',
  },
  ARMED: {
    label: 'ARMED',
    cls: 'border-sky-500/70 bg-sky-950/50 text-sky-200 font-medium',
  },
  FAILED: {
    label: 'FAILED',
    cls: 'border-slate-700 bg-slate-900/70 text-slate-500',
  },
};

export const SwingCoilWatchlistView: React.FC<SwingCoilWatchlistViewProps> = ({
  pinnedSymbols,
  onTogglePinSymbol,
  onSelectStock,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [data, setData] = useState<SwingCoilWatchlistResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [subTab, setSubTab] = useState<SubTab>('TODAY_ACTIVE');
  const [sideFilter, setSideFilter] = useState<'ALL' | Side>('ALL');
  const [tierFilter, setTierFilter] = useState<TierFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [proofSide, setProofSide] = useState<Side>('CE');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/market/swing-coil');
      if (!resp.ok) return;
      const json: SwingCoilWatchlistResponse = await resp.json();
      setData(json);
    } catch {
      // Ignore transient load error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadData();
    }, 8000);
    return () => window.clearInterval(id);
  }, [loadData]);

  const handleDownloadCsv = (scope: 'today' | 'tomorrow') => {
    const a = document.createElement('a');
    a.href = `/api/market/swing-coil/export?scope=${scope}`;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setDownloadMsg(
      scope === 'tomorrow'
        ? 'Downloading Next Session Swing Coil Watchlist CSV...'
        : 'Downloading Today Active Swing Coils CSV...'
    );
    window.setTimeout(() => setDownloadMsg(null), 2400);
  };

  const activeList = useMemo(() => {
    if (!data) return [];
    const base =
      subTab === 'NEXT_SESSION' ? data.nextSessionCoils : data.todayActiveCoils;
    const q = searchQuery.trim().toUpperCase();
    return base.filter((item) => {
      if (sideFilter !== 'ALL' && item.side !== sideFilter) return false;
      if (tierFilter !== 'ALL' && item.tier !== tierFilter) return false;
      if (subTab === 'TODAY_ACTIVE' && statusFilter !== 'ALL' && item.liveStatus !== statusFilter) {
        return false;
      }
      if (
        q &&
        !item.symbol.includes(q) &&
        !item.sector.toUpperCase().includes(q) &&
        !item.optionSymbol.toUpperCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, subTab, sideFilter, tierFilter, statusFilter, searchQuery]);

  const summaryStats = useMemo(() => {
    const list = data?.todayActiveCoils ?? [];
    return {
      totalToday: list.length,
      triggered: list.filter((x) => x.liveStatus === 'TRIGGERED').length,
      testing: list.filter((x) => x.liveStatus === 'TESTING').length,
      ready4: list.filter((x) => x.tier === 'READY_4_OF_4').length,
      coil3: list.filter((x) => x.tier === 'COIL_3_OF_4').length,
      goldConfirmed: list.filter((x) => x.isGoldNow).length,
      nextTotal: data?.nextSessionCoils.length ?? 0,
      nextReady4: (data?.nextSessionCoils ?? []).filter((x) => x.tier === 'READY_4_OF_4').length,
    };
  }, [data]);

  const renderConditionChecks = (s: SwingCoilSignal) => {
    const structLbl = s.side === 'CE' ? 'HL' : 'LH';
    const closeLbl = s.side === 'CE' ? 'STR' : 'WK';
    const items = [
      { lbl: 'NEAR', ok: s.conditions.near, tip: `0–4.5% from unbroken ${s.side === 'CE' ? 'Swing High' : 'Swing Low'}` },
      { lbl: 'QUIET', ok: s.conditions.quiet, tip: `3d avg vol < prior 20d avg (${s.vol3ToVol20.toFixed(2)}x)` },
      { lbl: closeLbl, ok: s.conditions.strongClose, tip: `Close position ${(s.closePos * 100).toFixed(0)}% of day range` },
      { lbl: structLbl, ok: s.conditions.structureAligned, tip: s.side === 'CE' ? 'Higher Swing Low (2% ZigZag)' : 'Lower Swing High (2% ZigZag)' },
    ];
    return (
      <div className="flex items-center gap-1 font-mono-num text-[9.5px]">
        {items.map((it) => (
          <span
            key={it.lbl}
            title={it.tip}
            className={`px-1 py-0.5 rounded border ${
              it.ok
                ? 'border-emerald-600/70 bg-emerald-950/50 text-emerald-300 font-semibold'
                : 'border-slate-800 bg-[#0B1120] text-slate-600'
            }`}
          >
            {it.lbl}
          </span>
        ))}
      </div>
    );
  };

  const renderFunnelTable = (
    title: string,
    rows: SwingCoilFunnelRow[],
    medianVolX: number | null,
    side: Side
  ) => (
    <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {side === 'CE' ? (
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          ) : (
            <TrendingDown className="w-4 h-4 text-rose-400" />
          )}
          <span className="font-display font-semibold text-xs text-slate-100">{title}</span>
        </div>
        {medianVolX !== null && (
          <span className="text-[11px] font-mono-num text-amber-300">
            Break-day median vol: <strong>{medianVolX.toFixed(1)}x</strong> 20d avg
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs font-mono-num">
          <thead>
            <tr className="border-b border-slate-800 bg-[#0B1120] text-[10.5px] uppercase text-slate-400">
              <th className="py-2 px-3 font-sans">Filter Stage (Next 3 Sessions)</th>
              <th className="py-2 px-2.5 text-right">Stocks/Day</th>
              <th className="py-2 px-2.5 text-right">Broke %</th>
              <th className="py-2 px-2.5 text-right">Gain ≥3%</th>
              <th className="py-2 px-2.5 text-right">Median 3D</th>
              <th className="py-2 px-2.5 text-right">Win %</th>
              <th className="py-2 px-2.5 text-right">Samples</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((r) => {
              const isHighlight = r.label.includes('ALL 4') || r.label.includes('PULLBACK COIL');
              return (
                <tr
                  key={r.label}
                  className={isHighlight ? 'bg-amber-950/20 text-slate-100' : 'text-slate-300'}
                >
                  <td className="py-2 px-3 font-sans text-xs font-medium">{r.label}</td>
                  <td className="py-2 px-2.5 text-right text-sky-300">{r.perDay.toFixed(1)}</td>
                  <td className="py-2 px-2.5 text-right font-semibold text-emerald-300">
                    {r.brokePct.toFixed(1)}%
                  </td>
                  <td className="py-2 px-2.5 text-right font-semibold text-amber-300">
                    {r.gainGe3Pct.toFixed(1)}%
                  </td>
                  <td
                    className={`py-2 px-2.5 text-right font-semibold ${
                      r.median3dRetPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {r.median3dRetPct >= 0 ? '+' : ''}
                    {r.median3dRetPct.toFixed(2)}%
                  </td>
                  <td className="py-2 px-2.5 text-right">{r.upRatePct}%</td>
                  <td className="py-2 px-2.5 text-right text-slate-500">{r.sampleCount}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  const renderHistoryDays = (days: SwingCoilHistoryDay[]) => (
    <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#131C2E] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-sky-400" />
          <span className="font-display font-semibold text-xs text-slate-100">
            Last 10 Completed Sessions — {proofSide === 'CE' ? 'Bullish CE' : 'Bearish PE'} Coils &amp; 3-Day Outcomes
          </span>
        </div>
        <span className="text-[11px] font-mono-num text-slate-400">
          Zero look-ahead · Confirmed 2% ZigZag swings
        </span>
      </div>
      <div className="divide-y divide-slate-800/80">
        {days.map((d) => (
          <div key={d.dateIso} className="p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono-num">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-100">{d.dateIso}</span>
                <span className="text-[10.5px] px-1.5 py-0.5 rounded border border-amber-500/60 bg-amber-950/40 text-amber-200">
                  {d.ready4Count} Ready (4/4)
                </span>
                <span className="text-[10.5px] px-1.5 py-0.5 rounded border border-sky-700/60 bg-sky-950/35 text-sky-300">
                  {d.coil3Count} Pullback (3/4)
                </span>
              </div>
              <span className="text-[10.5px] text-slate-500">{d.totalPicks} total coiled</span>
            </div>
            {d.picks.length === 0 ? (
              <div className="text-[11px] text-slate-500">No stocks met 4/4 or 3/4 coil criteria on this close.</div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {d.picks.slice(0, 24).map((p) => (
                  <button
                    key={`${d.dateIso}-${p.symbol}-${p.side}`}
                    type="button"
                    {...getHoverProps(p.symbol)}
                    onClick={() => {
                      dismissHover();
                      onSelectStock(p.symbol);
                    }}
                    className={`px-2 py-1 rounded border text-[11px] font-mono-num inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      p.tier === 'READY_4_OF_4'
                        ? p.done && p.broke
                          ? 'border-emerald-500/80 bg-emerald-950/45 text-emerald-100 hover:border-emerald-300'
                          : 'border-amber-500/70 bg-amber-950/35 text-amber-100 hover:border-amber-300'
                        : p.done && p.broke
                        ? 'border-sky-600/70 bg-sky-950/35 text-sky-100 hover:border-sky-400'
                        : 'border-slate-800 bg-[#0B1120] text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span className="font-sans font-semibold">{p.symbol}</span>
                    <span className="text-[9.5px] opacity-80">
                      {p.tier === 'READY_4_OF_4' ? '4/4' : '3/4'}
                    </span>
                    <span className="text-slate-400">{p.distPct.toFixed(1)}%</span>
                    {p.done && p.maxGainPct !== null && (
                      <span
                        className={`font-semibold ${
                          p.broke
                            ? 'text-emerald-400'
                            : p.maxGainPct >= 2
                            ? 'text-sky-300'
                            : 'text-slate-500'
                        }`}
                      >
                        {p.broke ? 'BROKE' : 'no'} {p.maxGainPct >= 0 ? '+' : ''}
                        {p.maxGainPct.toFixed(1)}%
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="p-4 space-y-4">
      {/* Header Banner */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Crosshair className="w-4 h-4 text-amber-400 shrink-0" />
              <h2 className="font-display font-bold text-base text-slate-100 tracking-tight">
                Pre-Breakout Swing Coil Watchlist (VCP · Zero Look-Ahead)
              </h2>
              {data?.todayBasisDateIso && (
                <span className="px-2 py-0.5 rounded border border-sky-700/70 bg-sky-950/50 text-[11px] font-mono-num text-sky-200">
                  Basis Close: {data.todayBasisDateIso}
                </span>
              )}
              <span className="px-2 py-0.5 rounded border border-amber-500/60 bg-amber-950/40 text-[11px] font-mono-num text-amber-200">
                Auto-Linked to IMP Positional ★ GOLD
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Identifies stocks coiled <strong className="text-slate-200">0–4.5%</strong> from an
              unbroken 2% ZigZag Swing High (CE) or Swing Low (PE) on{' '}
              <strong className="text-slate-200">quiet drying volume</strong> (Vol3 &lt; Vol20) with{' '}
              <strong className="text-slate-200">Higher Low / Lower High</strong> structure.{' '}
              <span className="text-amber-300">4/4 READY</span> adds top/bottom-20% close (catches
              UNOMINDA/BIOCON); <span className="text-sky-300">3/4 COIL</span> catches quiet
              pullback coils (MCX/FORTIS).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleDownloadCsv(subTab === 'NEXT_SESSION' ? 'tomorrow' : 'today')}
              className="h-8 px-3 rounded border border-emerald-600/80 bg-emerald-950/45 hover:bg-emerald-950/80 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-300" />
              <span>
                {subTab === 'NEXT_SESSION' ? 'Download Tomorrow CSV' : 'Download Active Coils CSV'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="h-8 px-2.5 rounded border border-slate-800 bg-[#0B1120] hover:border-slate-700 text-xs text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {downloadMsg && (
          <div className="text-xs font-mono-num text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{downloadMsg}</span>
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono-num">
          <div className="rounded border border-emerald-700/60 bg-emerald-950/25 px-3 py-2">
            <div className="text-[10px] uppercase text-emerald-300/90">Triggered Live</div>
            <div className="text-lg font-bold text-emerald-300">{summaryStats.triggered}</div>
            <div className="text-[10px] text-slate-400">Broke SH/SL today</div>
          </div>
          <div className="rounded border border-amber-600/60 bg-amber-950/25 px-3 py-2">
            <div className="text-[10px] uppercase text-amber-300/90">4/4 READY Today</div>
            <div className="text-lg font-bold text-amber-300">{summaryStats.ready4}</div>
            <div className="text-[10px] text-slate-400">Tightest VCP pop</div>
          </div>
          <div className="rounded border border-sky-700/60 bg-sky-950/25 px-3 py-2">
            <div className="text-[10px] uppercase text-sky-300/90">3/4 Pullback Coil</div>
            <div className="text-lg font-bold text-sky-300">{summaryStats.coil3}</div>
            <div className="text-[10px] text-slate-400">NEAR + QUIET + HL/LH</div>
          </div>
          <div className="rounded border border-slate-800 bg-[#0B1120] px-3 py-2">
            <div className="text-[10px] uppercase text-slate-400">Testing (&le;0.6%)</div>
            <div className="text-lg font-bold text-slate-100">{summaryStats.testing}</div>
            <div className="text-[10px] text-slate-400">At breakout trigger</div>
          </div>
          <div className="rounded border border-amber-500/50 bg-[#0B1120] px-3 py-2">
            <div className="text-[10px] uppercase text-amber-300 flex items-center gap-1">
              <Crown className="w-3 h-3" /> In GOLD Now
            </div>
            <div className="text-lg font-bold text-amber-300">{summaryStats.goldConfirmed}</div>
            <div className="text-[10px] text-slate-400">Top-12 IMP Positional</div>
          </div>
          <div className="rounded border border-slate-800 bg-[#0B1120] px-3 py-2">
            <div className="text-[10px] uppercase text-slate-400">Next Session Coils</div>
            <div className="text-lg font-bold text-slate-100">
              {summaryStats.nextReady4}
              <span className="text-xs font-normal text-slate-400"> / {summaryStats.nextTotal}</span>
            </div>
            <div className="text-[10px] text-slate-400">4/4 Ready / Total</div>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSubTab('TODAY_ACTIVE')}
              className={`px-3 py-1.5 rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subTab === 'TODAY_ACTIVE'
                  ? 'bg-emerald-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Today&apos;s Active Coils ({summaryStats.totalToday})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('NEXT_SESSION')}
              className={`px-3 py-1.5 rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subTab === 'NEXT_SESSION'
                  ? 'bg-sky-600 text-white font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              <span>Next Session Watchlist ({summaryStats.nextTotal})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('PROOF_120D')}
              className={`px-3 py-1.5 rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subTab === 'PROOF_120D'
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>
                {data?.backtestSessions ?? 120}-Session Proof &amp; Last 10 Days
              </span>
            </button>
          </div>

          {subTab !== 'PROOF_120D' && (
            <div className="flex flex-wrap items-center gap-2">
              {/* Side Filter */}
              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
                {(['ALL', 'CE', 'PE'] as const).map((sd) => (
                  <button
                    key={sd}
                    type="button"
                    onClick={() => setSideFilter(sd)}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      sideFilter === sd
                        ? sd === 'CE'
                          ? 'bg-emerald-600 text-white font-semibold'
                          : sd === 'PE'
                          ? 'bg-rose-600 text-white font-semibold'
                          : 'bg-slate-700 text-white font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sd}
                  </button>
                ))}
              </div>

              {/* Tier Filter */}
              <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
                {(
                  [
                    ['ALL', 'All Tiers'],
                    ['READY_4_OF_4', '4/4 READY'],
                    ['COIL_3_OF_4', '3/4 COIL'],
                  ] as const
                ).map(([t, lbl]) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTierFilter(t)}
                    className={`px-2 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                      tierFilter === t
                        ? 'bg-amber-500 text-slate-950 font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {/* Live Status Filter (Today tab only) */}
              {subTab === 'TODAY_ACTIVE' && (
                <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
                  {(
                    [
                      ['ALL', 'All Status'],
                      ['TRIGGERED', 'Triggered'],
                      ['TESTING', 'Testing'],
                      ['ARMED', 'Armed'],
                    ] as const
                  ).map(([st, lbl]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                        statusFilter === st
                          ? 'bg-sky-700 text-white font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}

              <label className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search MCX, UNOMINDA..."
                  className="h-7 pl-7 pr-2.5 rounded border border-slate-800 bg-[#0B1120] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/70 w-44"
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      {subTab === 'PROOF_120D' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0F172A] border border-slate-800 rounded px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <Activity className="w-4 h-4 text-amber-400" />
              <span>
                Tested <strong className="text-white">{data?.universeEvaluated ?? 0}</strong> F&amp;O
                stocks across{' '}
                <strong className="text-white">{data?.backtestSessions ?? 0}</strong> completed
                sessions
                {data?.backtestDateFrom && data?.backtestDateTo
                  ? ` (${data.backtestDateFrom} to ${data.backtestDateTo})`
                  : ''}
                . Evaluated strictly over the next 3 sessions after each close.
              </span>
            </div>
            <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-[11px] font-mono-num">
              <button
                type="button"
                onClick={() => setProofSide('CE')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  proofSide === 'CE'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                CE Breakouts
              </button>
              <button
                type="button"
                onClick={() => setProofSide('PE')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  proofSide === 'PE'
                    ? 'bg-rose-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                PE Breakdowns
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {renderFunnelTable(
              'CE Bullish Coil Funnel (Near Swing High + Quiet + Strong + HL)',
              data?.funnelCe ?? [],
              data?.breakoutMedianVolXCe ?? null,
              'CE'
            )}
            {renderFunnelTable(
              'PE Bearish Coil Funnel (Near Swing Low + Quiet + Weak + LH)',
              data?.funnelPe ?? [],
              data?.breakoutMedianVolXPe ?? null,
              'PE'
            )}
          </div>

          {renderHistoryDays(
            proofSide === 'CE' ? data?.recentHistoryCe ?? [] : data?.recentHistoryPe ?? []
          )}
        </div>
      ) : (
        <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#131C2E] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-display font-semibold text-slate-100">
                {subTab === 'NEXT_SESSION'
                  ? `Next Session Watchlist (Latest Close ${data?.nextBasisDateIso ?? ''})`
                  : `Today's Active Coils (Basis Close ${data?.todayBasisDateIso ?? ''})`}
              </span>
              <span className="font-mono-num text-[11px] text-slate-400">
                Showing {activeList.length} coiled setups
              </span>
            </div>
            <span className="font-mono-num text-[11px] text-slate-400">
              Click any stock row to open live Option Chart · Pin to track in Watchlist
            </span>
          </div>

          {activeList.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              {loading
                ? 'Scanning 212 F&O daily candles for Swing Coils...'
                : 'No stocks match the selected Swing Coil filters.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-[#0B1120] text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                    <th className="py-2.5 px-3">Stock · Side</th>
                    <th className="py-2.5 px-2.5">Coil Tier &amp; 4 Checks</th>
                    <th className="py-2.5 px-2.5">Live Status</th>
                    <th className="py-2.5 px-2.5 text-right">Trigger (SH / SL)</th>
                    <th className="py-2.5 px-2.5 text-right">Live LTP · Chg%</th>
                    <th className="py-2.5 px-2.5 text-right">Vol Dry-Up</th>
                    <th className="py-2.5 px-2.5 text-right">Live RVOL</th>
                    <th className="py-2.5 px-2.5 text-right">ATM Option</th>
                    <th className="py-2.5 px-2.5 text-right">GOLD / Score</th>
                    <th className="py-2.5 px-2 text-center">Pin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono-num">
                  {activeList.map((s) => {
                    const stMeta = STATUS_STYLE[s.liveStatus];
                    const isPinned = pinnedSymbols.has(s.symbol);
                    return (
                      <tr
                        key={`${subTab}-${s.symbol}-${s.side}`}
                        {...getHoverProps(s.symbol)}
                        onClick={() => {
                          dismissHover();
                          onSelectStock(s.symbol);
                        }}
                        className={`transition-colors cursor-pointer ${
                          s.liveStatus === 'TRIGGERED'
                            ? 'bg-emerald-950/15 hover:bg-emerald-950/30'
                            : s.isGoldNow
                            ? 'bg-amber-950/10 hover:bg-slate-800/50'
                            : 'hover:bg-slate-800/45'
                        }`}
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-sans font-bold text-slate-100">{s.symbol}</span>
                            <span
                              className={`text-[10.5px] font-bold ${
                                s.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {s.side}
                            </span>
                          </div>
                          <div className="font-sans text-[10px] text-slate-400">{s.sector}</div>
                        </td>

                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 mb-1">
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                                s.tier === 'READY_4_OF_4'
                                  ? 'border-amber-400/80 bg-amber-500/20 text-amber-200'
                                  : 'border-sky-600/70 bg-sky-950/50 text-sky-200'
                              }`}
                            >
                              {s.tier === 'READY_4_OF_4' ? '4/4 READY' : '3/4 COIL'}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              Close {(s.closePos * 100).toFixed(0)}%
                            </span>
                          </div>
                          {renderConditionChecks(s)}
                        </td>

                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] ${stMeta.cls}`}
                          >
                            {stMeta.label}
                          </span>
                          {s.triggeredLive ? (
                            <div className="text-[10px] text-emerald-300 mt-0.5">
                              +{s.moveBeyondTriggerPct.toFixed(1)}% past{' '}
                              {s.side === 'CE' ? 'SH' : 'SL'}
                              {s.triggeredAtIst ? ` · ${s.triggeredAtIst.slice(0, 5)}` : ''}
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {s.distToTriggerLivePct > 0
                                ? `${s.distToTriggerLivePct.toFixed(2)}% to ${
                                    s.side === 'CE' ? 'SH' : 'SL'
                                  }`
                                : `At ${s.side === 'CE' ? 'SH' : 'SL'}`}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div className="text-slate-100 font-semibold">
                            {s.side === 'CE' ? '>' : '<'} ₹{s.triggerPrice.toFixed(1)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Pivot {s.triggerPivotDateIso.slice(5)}
                            {s.invalidationPrice !== null
                              ? ` · SL ₹${s.invalidationPrice.toFixed(0)}`
                              : ''}
                          </div>
                        </td>

                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div className="text-slate-100 font-semibold">₹{s.liveLtp.toFixed(1)}</div>
                          <div
                            className={`text-[10.5px] font-semibold ${
                              s.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {s.liveChangePct >= 0 ? '+' : ''}
                            {s.liveChangePct.toFixed(2)}%
                          </div>
                        </td>

                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div
                            className={`font-semibold ${
                              s.vol3ToVol20 <= 0.65 ? 'text-emerald-300' : 'text-sky-300'
                            }`}
                          >
                            {s.vol3ToVol20.toFixed(2)}x
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Close {s.distToTriggerAtClosePct.toFixed(1)}%
                          </div>
                        </td>

                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          {s.liveRvol !== null ? (
                            <span
                              className={`font-semibold ${
                                s.liveRvol >= 2.0
                                  ? 'text-amber-300'
                                  : s.liveRvol >= 1.2
                                  ? 'text-emerald-300'
                                  : 'text-slate-400'
                              }`}
                            >
                              {s.liveRvol.toFixed(2)}x
                            </span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div className="text-sky-300 font-semibold">₹{s.optionLtp.toFixed(2)}</div>
                          <div className="text-[10px] text-slate-400">
                            ₹{s.optionStrike} {s.side}
                            {s.optionAboveR1 ? (
                              <span className="text-emerald-400 ml-1">&gt;R1</span>
                            ) : null}
                          </div>
                        </td>

                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          {s.isGoldNow ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-400/80 bg-amber-500/20 text-amber-200 text-[10px] font-bold">
                              <Crown className="w-2.5 h-2.5" />
                              GOLD #{s.goldRank}
                            </span>
                          ) : s.positionalScore !== null ? (
                            <span className="text-slate-300">S:{s.positionalScore}</span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePinSymbol(s.symbol);
                            }}
                            title={
                              isPinned ? 'Remove from Breakout Watchlist' : 'Pin to Breakout Watchlist'
                            }
                            className={`p-1 rounded border cursor-pointer transition-colors ${
                              isPinned
                                ? 'border-amber-500/80 bg-amber-500/20 text-amber-300'
                                : 'border-slate-800 bg-[#0B1120] text-slate-500 hover:text-amber-300 hover:border-amber-600/60'
                            }`}
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
