import {
  Activity,
  Award,
  BarChart2,
  Bell,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  Compass,
  Crosshair,
  Crown,
  Eye,
  EyeOff,
  Flame,
  HardDrive,
  Layers,
  Pin,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import React from 'react';
import type { StockAnalyticsRow } from '../types/market.js';
import { useStockHover } from './StockHoverChart.js';
import type { WorkspaceTab } from './TopBar.js';

interface SidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  universeCount: number;
  coreCount: number;
  impPositionalCount: number;
  breakoutDaysCount: number;
  swingCoilCount: number;
  candles678Count: number;
  positionalCount: number;
  unreadAlertCount: number;
  breakoutGradeCount: number;
  activePreset: string | null;
  onApplyPreset: (presetId: string) => void;
  watchlistStocks: StockAnalyticsRow[];
  onSelectStock: (symbol: string) => void;
  onUnpinStock: (symbol: string) => void;
  onClearWatchlist: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  universeCount,
  coreCount,
  impPositionalCount,
  breakoutDaysCount,
  swingCoilCount,
  candles678Count,
  positionalCount,
  unreadAlertCount,
  breakoutGradeCount,
  activePreset,
  onApplyPreset,
  watchlistStocks,
  onSelectStock,
  onUnpinStock,
  onClearWatchlist,
}) => {
  const { enabled: hoverChartEnabled, toggleEnabled: toggleHoverChart, getHoverProps, dismissHover } =
    useStockHover();

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    count: number;
  }> = [
    {
      id: 'gapboard',
      label: 'Gap Board & Level Guy',
      subtitle: '10 CE + 10 PE · DARK/LIGHT',
      icon: <TrendingUp className="w-4 h-4" />,
      count: coreCount,
    },
    {
      id: 'imp_positional',
      label: 'IMP Positional',
      subtitle: '7/7 Top · R2/R3 · Opt>R1 Charts',
      icon: <Crown className="w-4 h-4 text-amber-400" />,
      count: impPositionalCount,
    },
    {
      id: 'breakout_days',
      label: 'Breakout Days & 52W',
      subtitle: 'Exact Days · 2M · 3M · 6M · 52W',
      icon: <CalendarRange className="w-4 h-4 text-sky-400" />,
      count: breakoutDaysCount,
    },
    {
      id: 'swing_coil',
      label: 'Pre-Breakout Coils',
      subtitle: '4/4 VCP · Trigger → GOLD',
      icon: <Crosshair className="w-4 h-4 text-emerald-400" />,
      count: swingCoilCount,
    },
    {
      id: 'three_vol',
      label: '3VOL Volume Suite',
      subtitle: 'Time RVOL · Classic · Flux KDE',
      icon: <BarChart2 className="w-4 h-4 text-cyan-400" />,
      count: universeCount,
    },
    {
      id: 'candles_678',
      label: 'Candles 6/8 · 7/8 · 8/8',
      subtitle: '5m RSI(9) Streak · Opt Charts',
      icon: <Flame className="w-4 h-4 text-amber-400" />,
      count: candles678Count,
    },
    {
      id: 'w1w4_record',
      label: 'W1–W4 Daily Record',
      subtitle: 'W1–W4 · Report · Profit Analyzer',
      icon: <ClipboardList className="w-4 h-4" />,
      count: 20,
    },
    {
      id: 'sessions_5d',
      label: '5-Day Sessions',
      subtitle: 'Last 5 Days · Each Day Separate',
      icon: <CalendarDays className="w-4 h-4 text-emerald-400" />,
      count: 5,
    },
    {
      id: 'positional',
      label: 'Positional Breakouts',
      subtitle: 'Weekly · Week1 · 5D OI/Deliv',
      icon: <Compass className="w-4 h-4" />,
      count: positionalCount,
    },
    {
      id: 'suggestions',
      label: 'Best Results & Ideas',
      subtitle: '9-Strategy Rank · Week1 vs 4W',
      icon: <Award className="w-4 h-4" />,
      count: 9,
    },
    {
      id: 'universe',
      label: 'F&O Stock Universe',
      subtitle: 'Dynamic L/M/S Scanner',
      icon: <Layers className="w-4 h-4" />,
      count: universeCount,
    },
    {
      id: 'mtf_alerts',
      label: 'Strict 7/7 Alerts',
      subtitle: 'SMA20/200 · ST(7,3) · 5m+1m RSI',
      icon: <Bell className="w-4 h-4" />,
      count: unreadAlertCount > 0 ? unreadAlertCount : breakoutGradeCount,
    },
    {
      id: 'drive',
      label: 'Google Drive Backup',
      subtitle: 'Source · CSVs · Watchlist Sync',
      icon: <HardDrive className="w-4 h-4" />,
      count: watchlistStocks.length,
    },
  ];

  const presets = [
    { id: 'core_top20', label: 'CORE Top 10 CE + 10 PE' },
    { id: 'imp_gold_top', label: 'IMP Positional GOLD' },
    { id: 'breakout_days_52w', label: 'Breakout Days & 52W High/Low' },
    { id: 'candles_78_streak', label: 'Candles 7/8 · 8/8 Momentum' },
    { id: 'mtf_ma_breakout', label: 'Strict 7/7 Confluence Alerts' },
  ];

  return (
    <aside className="w-60 border-r border-slate-800 bg-[#0F172A] flex flex-col justify-between shrink-0 hidden md:flex">
      <div className="p-3 space-y-5 overflow-y-auto">
        {/* Brand Identity */}
        <div className="px-2 pt-1 pb-2 border-b border-slate-800/80">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="font-display font-bold text-sm tracking-tight text-slate-100">
              LEVEL GUY v1.1
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            ATM Option Only · Real NSE Feed
          </p>
        </div>

        {/* Workspace Navigation */}
        <div>
          <div className="px-2 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Workspaces
          </div>
          <nav className="space-y-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`w-full text-left px-2.5 py-2 rounded border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    active
                      ? 'bg-slate-800/90 border-slate-700 text-white'
                      : 'bg-transparent border-transparent text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className={`mt-0.5 ${active ? 'text-sky-400' : 'text-slate-500'}`}>
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{item.label}</div>
                      <div className="text-[10px] text-slate-500 truncate">{item.subtitle}</div>
                    </div>
                  </div>
                  <span className="font-mono-num text-[11px] text-slate-300 shrink-0">
                    {item.count}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Breakout Watchlist (Pinned from Gap Board or Positional) */}
        <div>
          <div className="px-2 mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              <Pin className="w-3 h-3 text-amber-400" />
              <span>Breakout Watchlist</span>
              <span className="font-mono-num text-[10px] text-slate-400">
                ({watchlistStocks.length})
              </span>
            </div>
            {watchlistStocks.length > 0 && (
              <button
                type="button"
                onClick={onClearWatchlist}
                className="text-[10px] text-slate-500 hover:text-rose-400 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {watchlistStocks.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 bg-[#0B1120]/70 px-2.5 py-2.5 text-[11px] text-slate-500 leading-relaxed">
              Pin stocks from Gap Board or Positional Breakouts for instant live tracking all day.
            </div>
          ) : (
            <div className="space-y-1 max-h-60 overflow-y-auto pr-0.5">
              {watchlistStocks.map((s) => (
                <div
                  key={s.symbol}
                  role="button"
                  tabIndex={0}
                  {...getHoverProps(s.symbol)}
                  onClick={() => {
                    dismissHover();
                    onSelectStock(s.symbol);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      dismissHover();
                      onSelectStock(s.symbol);
                    }
                  }}
                  className="group px-2.5 py-1.5 rounded border border-slate-800 bg-[#0B1120] hover:border-sky-600/60 hover:bg-[#131C2E] transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {s.symbol}
                      </span>
                      <span
                        className={`text-[10px] font-mono-num font-semibold ${
                          s.side === 'CE' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {s.side}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`font-mono-num text-[11px] font-medium ${
                          s.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {s.liveChangePct >= 0 ? '+' : ''}
                        {s.liveChangePct.toFixed(2)}%
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUnpinStock(s.symbol);
                        }}
                        title={`Remove ${s.symbol} from watchlist`}
                        className="text-slate-600 hover:text-rose-400 p-0.5 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono-num text-slate-400">
                    <span>₹{s.ltp.toFixed(1)}</span>
                    <span className="text-sky-300">
                      ₹{s.option.strike} {s.option.side}{' '}
                      <span className="text-amber-300 font-semibold">
                        @ ₹{s.option.ltp.toFixed(2)}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[9.5px] font-mono-num text-slate-500">
                    <span>
                      1-Lot ₹
                      {(
                        s.option.lotValue ?? Math.round(s.option.ltp * s.lotSize)
                      ).toLocaleString('en-IN')}
                    </span>
                    <span className="flex items-center gap-1">
                      {(s.lateStartSurge || s.rvolTrend === 'SURGING') && (
                        <span className="text-amber-300 font-semibold">
                          ↑{s.rvolAcceleration.toFixed(1)}x
                        </span>
                      )}
                      <span>S:{s.breakoutScore}</span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Signal Presets */}
        <div>
          <div className="px-2 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Signal Presets
          </div>
          <div className="space-y-1">
            {presets.map((p) => {
              const isSelected = activePreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onApplyPreset(p.id)}
                  className={`w-full text-left px-2.5 py-1.5 rounded text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-950/60 text-sky-300 border border-sky-800/60'
                      : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Hover Chart Toggle & Observation-Only Safety Posture */}
      <div className="p-3 border-t border-slate-800 space-y-2">
        <button
          type="button"
          onClick={toggleHoverChart}
          className={`w-full px-2.5 py-1.5 rounded border text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
            hoverChartEnabled
              ? 'border-sky-700/60 bg-sky-950/35 text-sky-200 hover:bg-sky-950/55'
              : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
          }`}
        >
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            {hoverChartEnabled ? (
              <Eye className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
            <span className="font-medium">Hover Charts</span>
          </span>
          <span
            className={`font-mono-num text-[10.5px] font-semibold ${
              hoverChartEnabled ? 'text-emerald-400' : 'text-slate-500'
            }`}
          >
            {hoverChartEnabled ? 'ON' : 'OFF'}
          </span>
        </button>

        <div className="rounded border border-slate-800 bg-[#0B1120] p-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Observe-Only Posture</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
            No auto-orders or broker execution. Option P&amp;L milestones are hypothetical per-lot studies.
          </p>
        </div>
      </div>
    </aside>
  );
};
