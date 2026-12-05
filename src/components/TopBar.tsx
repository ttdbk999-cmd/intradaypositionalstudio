import { Archive, Download, Pause, Play, Plus, RefreshCw, Search, Zap } from 'lucide-react';
import React from 'react';
import { useAngelOneOrder } from './AngelOneOrderContext.js';

export type WorkspaceTab =
  | 'gapboard'
  | 'imp_positional'
  | 'breakout_days'
  | 'swing_coil'
  | 'three_vol'
  | 'candles_678'
  | 'w1w4_record'
  | 'sessions_5d'
  | 'positional'
  | 'suggestions'
  | 'universe'
  | 'volatility'
  | 'mtf_alerts'
  | 'drive';

interface TopBarProps {
  activeTab: WorkspaceTab;
  universeCount: number;
  realPriceCount?: number;
  gapWatchCount: number;
  timestampIst: string;
  isLiveRunning: boolean;
  specialSessionNaRvol: boolean;
  dataSourceMode: 'SIMULATED_NSE_FEED' | 'LIVE_HYBRID_NSE';
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onToggleLive: () => void;
  onToggleSpecialSession: () => void;
  onSyncLiveNse: () => void;
  isSyncingNse: boolean;
  onOpenAddModal: () => void;
  onExportCsv: () => void;
  onDownloadArchiveCsv?: () => void;
}

const TAB_LABELS: Record<WorkspaceTab, string> = {
  gapboard: 'Gap Board & Level Guy',
  imp_positional: 'IMP Positional — ZGL Priority (Option Charts Only)',
  breakout_days: 'Breakout Days & 52W High / Low Scanner (2Y History)',
  swing_coil: 'Pre-Breakout Swing Coils (4/4 READY & 3/4 VCP)',
  three_vol: 'Three Volume Indicators | Clean (3VOL)',
  candles_678: 'Candles 6/8 · 7/8 · 8/8 Momentum (Option Charts Only)',
  w1w4_record: 'W1–W4 Daily Record',
  sessions_5d: 'Last 5 Sessions — Each Day Separate Archive',
  positional: 'Positional Breakouts (5D OI & Deliv%)',
  suggestions: 'Best Results & Strategy Suggestions',
  universe: '210+ F&O Stock Universe',
  volatility: 'Volatility & Flow Filters',
  mtf_alerts: 'Strict 7/7 Confluence Alerts (CE & PE)',
  drive: 'Google Drive Cloud Backup',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  universeCount,
  realPriceCount = 0,
  gapWatchCount,
  timestampIst,
  isLiveRunning,
  specialSessionNaRvol,
  dataSourceMode,
  searchQuery,
  onSearchChange,
  onToggleLive,
  onToggleSpecialSession,
  onSyncLiveNse,
  isSyncingNse,
  onOpenAddModal,
  onExportCsv,
  onDownloadArchiveCsv,
}) => {
  const { status: angelStatus, settings: angelSettings, openDrawer: openAngelDrawer } =
    useAngelOneOrder();
  const hasReal = realPriceCount > 0 && dataSourceMode === 'LIVE_HYBRID_NSE';
  return (
    <header className="h-14 border-b border-slate-800 bg-[#0F172A] px-4 flex items-center justify-between gap-4 shrink-0">
      {/* Zone 1: Left Breadcrumb & Context */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-slate-400 font-medium hidden sm:inline">NSE F&O</span>
          <span className="text-slate-600 hidden sm:inline">/</span>
          <h1 className="font-display font-semibold text-slate-100 truncate">
            {TAB_LABELS[activeTab]}
          </h1>
        </div>
        <div className="hidden lg:flex items-center gap-2 text-xs text-slate-400 font-mono-num border-l border-slate-800 pl-3">
          <span className={hasReal ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
            {hasReal ? `Real ${realPriceCount}/${universeCount}` : 'Simulated'}
          </span>
          <span className="text-slate-600">·</span>
          <span>{gapWatchCount} Gap Watch</span>
          <span className="text-slate-600">·</span>
          <span className="text-slate-300">{timestampIst} IST</span>
        </div>
      </div>

      {/* Zone 2: Center Search & Feed Controls */}
      <div className="flex items-center gap-2 flex-1 max-w-xl justify-end md:justify-center">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter symbol, sector, option..."
            className="w-full h-8 pl-8 pr-3 text-xs bg-[#0B1120] border border-slate-800 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
          />
        </div>

        <button
          type="button"
          onClick={onToggleLive}
          title={isLiveRunning ? 'Pause live tick updates' : 'Resume live tick updates'}
          className={`h-8 px-2.5 rounded border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            isLiveRunning
              ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-950/70'
              : 'border-amber-700/60 bg-amber-950/40 text-amber-300 hover:bg-amber-950/70'
          }`}
        >
          {isLiveRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span>{isLiveRunning ? 'Live' : 'Paused'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleSpecialSession}
          title="Architecture v1.1: Mark incomparable RVOL as N/A while keeping high-share leaders visible"
          className={`h-8 px-2.5 rounded border text-xs font-medium hidden xl:flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            specialSessionNaRvol
              ? 'border-amber-600/70 bg-amber-950/50 text-amber-200'
              : 'border-slate-800 bg-[#0B1120] text-slate-300 hover:border-slate-700'
          }`}
        >
          <span>RVOL: {specialSessionNaRvol ? 'N/A Mode' : 'Standard'}</span>
        </button>

        <button
          type="button"
          onClick={onSyncLiveNse}
          disabled={isSyncingNse}
          title="Refresh all live NSE prices, 15m MTF candles, 5-day OI & Delivery %"
          className="h-8 px-2.5 rounded border border-slate-800 bg-[#0B1120] hover:border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncingNse ? 'animate-spin text-sky-400' : 'text-sky-400'}`} />
          <span>{isSyncingNse ? 'Refreshing...' : 'Refresh All'}</span>
        </button>
      </div>

      {/* Zone 3: Right Primary Actions */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={openAngelDrawer}
          title="Configure Angel One SmartAPI 1-Click ATM Strike Orders & Order Book"
          className={`h-8 px-2.5 rounded border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            angelStatus?.connected
              ? 'border-[#26a69a]/70 bg-[#26a69a]/15 text-[#26a69a] hover:bg-[#26a69a]/25'
              : angelSettings.dryRun
              ? 'border-amber-600/70 bg-amber-950/40 text-amber-300 hover:bg-amber-950/65'
              : 'border-slate-700 bg-[#0B1120] text-slate-200 hover:border-amber-500/70'
          }`}
        >
          <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-semibold">Angel One</span>
          <span className="hidden xl:inline font-mono-num text-[10.5px] opacity-85">
            · {angelSettings.lots}L {angelSettings.productType === 'INTRADAY' ? 'MIS' : 'NRML'}
            {angelSettings.dryRun ? ' DRY' : ''}
          </span>
        </button>
        {onDownloadArchiveCsv && (
          <button
            type="button"
            onClick={onDownloadArchiveCsv}
            title="Download all recorded 5-day weekly data (W1–W4, IMP GOLD, Positional, Candles 6/7/8 & Alerts with exact IST times)"
            className="h-8 px-2.5 rounded border border-emerald-700/70 bg-emerald-950/40 hover:bg-emerald-950/70 text-xs font-medium text-emerald-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5 text-emerald-300" />
            <span className="hidden lg:inline">5D Archive</span>
          </button>
        )}
        <button
          type="button"
          onClick={onExportCsv}
          className="h-8 px-3 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Export CSV</span>
        </button>
        <button
          type="button"
          onClick={onOpenAddModal}
          className="h-8 px-3 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Stock</span>
        </button>
      </div>
    </header>
  );
};
