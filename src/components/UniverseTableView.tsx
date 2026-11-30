import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { CapTier, Side, StockAnalyticsRow } from '../types/market.js';
import { useStockHover } from './StockHoverChart.js';
import { getStockFlashSignal } from '../utils/stockFlashSignal.js';

interface UniverseTableViewProps {
  stocks: StockAnalyticsRow[];
  specialSessionNaRvol: boolean;
  onSelectStock: (symbol: string) => void;
  onRemoveCustomStock: (symbol: string) => void;
}

type SortKey =
  | 'activityScore'
  | 'symbol'
  | 'liveChangePct'
  | 'cashShares'
  | 'rvolTm20'
  | 'oiChange1dPct'
  | 'deliveryPct'
  | 'atrPct'
  | 'rsi15m'
  | 'atmStrike'
  | 'breakoutScore'
  | 'liveRoomPct';

export const UniverseTableView: React.FC<UniverseTableViewProps> = ({
  stocks,
  specialSessionNaRvol,
  onSelectStock,
  onRemoveCustomStock,
}) => {
  const { getHoverProps, dismissHover } = useStockHover();
  const [tierFilter, setTierFilter] = useState<'ALL' | CapTier>('ALL');
  const [sideFilter, setSideFilter] = useState<'ALL' | Side>('ALL');
  const [boardOnly, setBoardOnly] = useState<boolean>(false);
  const [sortKey, setSortKey] = useState<SortKey>('activityScore');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const pageSize = 50;

  const filtered = useMemo(() => {
    const list = stocks.filter((s) => {
      if (tierFilter !== 'ALL' && s.tier !== tierFilter) return false;
      if (sideFilter !== 'ALL' && s.side !== sideFilter) return false;
      if (boardOnly && s.priority === 'OFF_BOARD') return false;
      return true;
    });

    list.sort((a, b) => {
      let va = 0;
      let vb = 0;
      switch (sortKey) {
        case 'symbol':
          return sortAsc
            ? a.symbol.localeCompare(b.symbol)
            : b.symbol.localeCompare(a.symbol);
        case 'liveChangePct':
          va = Math.abs(a.liveChangePct);
          vb = Math.abs(b.liveChangePct);
          break;
        case 'cashShares':
          va = a.cashShares;
          vb = b.cashShares;
          break;
        case 'rvolTm20':
          va = a.rvolTm20 ?? -1;
          vb = b.rvolTm20 ?? -1;
          break;
        case 'oiChange1dPct':
          va = a.oiChange1dPct ?? -999;
          vb = b.oiChange1dPct ?? -999;
          break;
        case 'deliveryPct':
          va = a.deliveryPct ?? -1;
          vb = b.deliveryPct ?? -1;
          break;
        case 'atrPct':
          va = a.atrPct;
          vb = b.atrPct;
          break;
        case 'rsi15m':
          va = a.mtfRsi['15m'].rsi14;
          vb = b.mtfRsi['15m'].rsi14;
          break;
        case 'atmStrike':
          va = a.option.strike;
          vb = b.option.strike;
          break;
        case 'breakoutScore':
          va = a.breakoutScore;
          vb = b.breakoutScore;
          break;
        case 'liveRoomPct':
          va = a.liveRoomPct ?? -999;
          vb = b.liveRoomPct ?? -999;
          break;
        default:
          va = a.activityScore;
          vb = b.activityScore;
      }
      return sortAsc ? va - vb : vb - va;
    });
    return list;
  }, [stocks, tierFilter, sideFilter, boardOnly, sortKey, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(key === 'symbol');
    }
  };

  const tierCounts = useMemo(() => {
    return {
      ALL: stocks.length,
      LARGE: stocks.filter((s) => s.tier === 'LARGE').length,
      MID: stocks.filter((s) => s.tier === 'MID').length,
      SMALL: stocks.filter((s) => s.tier === 'SMALL').length,
    };
  }, [stocks]);

  const renderSortHeader = (label: string, key: SortKey, alignRight = true) => (
    <th
      onClick={() => toggleSort(key)}
      className={`py-2.5 px-2.5 cursor-pointer select-none hover:text-slate-200 ${
        alignRight ? 'text-right' : 'text-left'
      }`}
    >
      <span className="inline-flex items-center gap-1">
        <span>{label}</span>
        {sortKey === key &&
          (sortAsc ? <ArrowUp className="w-3 h-3 text-sky-400" /> : <ArrowDown className="w-3 h-3 text-sky-400" />)}
      </span>
    </th>
  );

  return (
    <div className="p-4 space-y-3">
      {/* Filter Toolbar */}
      <div className="bg-[#0F172A] border border-slate-800 rounded p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            {(['ALL', 'LARGE', 'MID', 'SMALL'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTierFilter(t);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                  tierFilter === t ? 'bg-slate-800 text-white font-medium' : 'text-slate-400'
                }`}
              >
                {t} ({tierCounts[t]})
              </button>
            ))}
          </div>

          <div className="inline-flex rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
            {(['ALL', 'CE', 'PE'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSideFilter(s);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                  sideFilter === s ? 'bg-slate-800 text-white font-medium' : 'text-slate-400'
                }`}
              >
                {s === 'ALL' ? 'Both Sides' : s}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setBoardOnly((v) => !v);
              setPage(1);
            }}
            className={`px-2.5 py-1.5 rounded border text-xs cursor-pointer ${
              boardOnly
                ? 'border-sky-600/60 bg-sky-950/40 text-sky-200'
                : 'border-slate-800 bg-[#0B1120] text-slate-400'
            }`}
          >
            Gap Board Only (&ge; 0.5%)
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-400 font-mono-num">
          <span>
            Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of{' '}
            {filtered.length}
          </span>
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2 py-1 rounded border border-slate-800 bg-[#0B1120] text-slate-300 disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2 py-1 rounded border border-slate-800 bg-[#0B1120] text-slate-300 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Main 212+ F&O Data Table */}
      <div className="bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-400 bg-[#0B1120]">
                {renderSortHeader('Symbol · Sector', 'symbol', false)}
                <th className="py-2.5 px-2.5">Board · Side</th>
                {renderSortHeader('Cash LTP', 'activityScore', true)}
                {renderSortHeader('ATM Strike · Opt', 'atmStrike', true)}
                {renderSortHeader('Change %', 'liveChangePct', true)}
                {renderSortHeader('Cash Shares', 'cashShares', true)}
                {renderSortHeader('TM-RVOL20', 'rvolTm20', true)}
                {renderSortHeader('OI Δ% (1D/5D)', 'oiChange1dPct', true)}
                {renderSortHeader('Deliv %', 'deliveryPct', true)}
                {renderSortHeader('ATR %', 'atrPct', true)}
                <th className="py-2.5 px-2.5 text-right">Spr bps</th>
                {renderSortHeader('15m RSI', 'rsi15m', true)}
                <th className="py-2.5 px-2.5">MA Cross</th>
                {renderSortHeader('Room %', 'liveRoomPct', true)}
                {renderSortHeader('Score', 'breakoutScore', true)}
                <th className="py-2.5 px-2.5 text-right">Lot</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={16} className="py-10 text-center text-slate-400">
                    No F&amp;O stocks match the active filter criteria.
                  </td>
                </tr>
              ) : (
                visibleRows.map((r) => {
                  const flash = getStockFlashSignal(r);
                  return (
                  <tr
                    key={r.symbol}
                    {...getHoverProps(r.symbol)}
                    onClick={() => {
                      dismissHover();
                      onSelectStock(r.symbol);
                    }}
                    className={`hover:bg-slate-800/40 transition-colors cursor-pointer ${flash.rowClass}`}
                  >
                    <td className="py-2 px-2.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`font-semibold ${flash.symbolClass}`}>
                          {r.symbol}
                        </span>
                        {flash.tier !== 'NONE' && (
                          <span
                            title={flash.tooltip}
                            className={`inline-flex items-center gap-1 text-[10px] font-mono-num font-semibold whitespace-nowrap ${flash.tagClass}`}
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
                        )}
                        {r.isCustom && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveCustomStock(r.symbol);
                            }}
                            title="Remove custom stock"
                            className="text-slate-500 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {r.tier} · {r.sector}
                      </div>
                    </td>

                    <td className="py-2 px-2.5 font-mono-num">
                      <div className="flex items-center gap-1.5">
                        <span className={r.side === 'CE' ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                          {r.side}
                        </span>
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-300">
                          {r.priority === 'OFF_BOARD' ? 'OFF' : `${r.priority} #${r.rankGlobal}`}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500">{r.pinchHold}</div>
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num text-slate-100">
                      ₹{r.ltp.toFixed(2)}
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num">
                      <div className="flex items-center justify-end gap-1">
                        <span className="font-semibold text-sky-300">
                          ₹{r.option.strike.toLocaleString('en-IN')} {r.option.side}
                        </span>
                        <span className="font-semibold text-amber-300">
                          @ ₹{r.option.ltp.toFixed(2)}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        1-Lot ₹
                        {(
                          r.option.lotValue ?? Math.round(r.option.ltp * r.lotSize)
                        ).toLocaleString('en-IN')}
                      </div>
                    </td>

                    <td
                      className={`py-2 px-2.5 text-right font-mono-num font-medium ${
                        r.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {r.liveChangePct >= 0 ? '+' : ''}
                      {r.liveChangePct.toFixed(2)}%
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num text-slate-200">
                      {r.cashShares.toLocaleString('en-IN')}
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num text-slate-300">
                      {specialSessionNaRvol || r.rvolTm20 === null ? 'N/A' : `${r.rvolTm20.toFixed(2)}x`}
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num">
                      <div className={(r.oiChange1dPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {r.oiChange1dPct !== null ? `${r.oiChange1dPct >= 0 ? '+' : ''}${r.oiChange1dPct.toFixed(1)}%` : '—'}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        5D {r.oiChange5dPct !== null ? `${r.oiChange5dPct >= 0 ? '+' : ''}${r.oiChange5dPct.toFixed(1)}%` : '—'}
                      </div>
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num text-amber-300">
                      <div>{r.deliveryPct !== null ? `${r.deliveryPct.toFixed(1)}%` : '—'}</div>
                      <div className="text-[10px] text-slate-500">
                        5D {r.delivery5dAvgPct !== null ? `${r.delivery5dAvgPct.toFixed(1)}%` : '—'}
                      </div>
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num text-slate-300">
                      {r.atrPct.toFixed(2)}%
                    </td>

                    <td
                      className={`py-2 px-2.5 text-right font-mono-num ${
                        r.option.spreadBps < 800 ? 'text-slate-300' : 'text-amber-400'
                      }`}
                    >
                      {r.option.spreadBps}
                    </td>

                    <td
                      className={`py-2 px-2.5 text-right font-mono-num font-medium ${
                        r.mtfRsi['15m'].rsi14 >= 65
                          ? 'text-emerald-400'
                          : r.mtfRsi['15m'].rsi14 <= 35
                          ? 'text-rose-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {r.mtfRsi['15m'].rsi14.toFixed(1)}
                    </td>

                    <td className="py-2 px-2.5 text-[11px] font-mono-num">
                      <span
                        className={
                          r.primaryMaSignal.type.includes('BULL')
                            ? 'text-emerald-400'
                            : r.primaryMaSignal.type.includes('BEAR')
                            ? 'text-rose-400'
                            : 'text-slate-400'
                        }
                      >
                        {r.primaryMaSignal.pair} {r.primaryMaSignal.type === 'BULLISH_CROSS' ? 'CROSS ↑' : r.primaryMaSignal.type === 'BEARISH_CROSS' ? 'CROSS ↓' : r.primaryMaSignal.type === 'ALIGNED_BULL' ? 'BULL' : r.primaryMaSignal.type === 'ALIGNED_BEAR' ? 'BEAR' : 'FLAT'}
                      </span>
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num text-slate-300">
                      {r.liveRoomPct !== null ? `${r.liveRoomPct.toFixed(2)}%` : '—'}
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num">
                      <span
                        className={`font-semibold ${
                          r.breakoutScore >= 75
                            ? 'text-emerald-400'
                            : r.breakoutScore >= 55
                            ? 'text-sky-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {r.breakoutScore}
                      </span>
                    </td>

                    <td className="py-2 px-2.5 text-right font-mono-num text-slate-400">
                      {r.lotSize}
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
