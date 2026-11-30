import { RefreshCw, RotateCcw, Search } from 'lucide-react';
import React from 'react';

interface FilterScanActionBarProps {
  autoRefresh: boolean;
  onToggleAutoRefresh: () => void;
  hasPendingChanges: boolean;
  onSearchNow: () => void;
  onReset?: () => void;
  matchCount: number;
  totalCount: number;
  lastScannedIst: string | null;
  searchLabel?: string;
}

export const FilterScanActionBar: React.FC<FilterScanActionBarProps> = ({
  autoRefresh,
  onToggleAutoRefresh,
  hasPendingChanges,
  onSearchNow,
  onReset,
  matchCount,
  totalCount,
  lastScannedIst,
  searchLabel = 'Search Stocks',
}) => {
  return (
    <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2 font-mono-num">
        <span className="text-[11px] text-slate-300">
          Matches:{' '}
          <strong className="text-sky-300">{matchCount}</strong>
          <span className="text-slate-500"> / {totalCount}</span>
        </span>
        <span className="text-slate-700">·</span>
        <span className="text-[11px] text-slate-400">
          {hasPendingChanges
            ? 'Pending filter edits — click Search to apply'
            : lastScannedIst
            ? `Scanned at ${lastScannedIst} IST`
            : autoRefresh
            ? 'Auto-refreshing live with active RVOL, Shares & RSI'
            : 'Manual scan mode'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleAutoRefresh}
          title="When ON, results auto-refresh immediately as you adjust RSI, Shares, or RVOL and on every live tick"
          className={`h-7 px-2.5 rounded border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
            autoRefresh
              ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
              : 'border-slate-700 bg-[#0B1120] text-slate-400 hover:text-slate-200'
          }`}
        >
          <RefreshCw className="w-3 h-3" />
          <span>Auto-Refresh: {autoRefresh ? 'ON' : 'OFF'}</span>
        </button>

        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="h-7 px-2.5 rounded border border-slate-700 bg-[#0B1120] text-slate-300 hover:text-white flex items-center gap-1 text-[11px] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        )}

        <button
          type="button"
          onClick={onSearchNow}
          className={`h-7 px-3 rounded text-[11px] font-semibold text-white flex items-center gap-1.5 cursor-pointer transition-colors ${
            hasPendingChanges
              ? 'bg-amber-600 hover:bg-amber-500'
              : 'bg-sky-600 hover:bg-sky-500'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span>
            {hasPendingChanges ? `Apply & Search (${matchCount})` : `${searchLabel} (${matchCount})`}
          </span>
        </button>
      </div>
    </div>
  );
};
