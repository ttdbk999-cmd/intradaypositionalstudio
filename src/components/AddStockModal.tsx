import { Plus, X } from 'lucide-react';
import React, { useState } from 'react';
import { EXTRA_FNO_PRESETS } from '../data/fnoUniverse.js';
import type { CapTier } from '../types/market.js';

interface AddStockModalProps {
  open: boolean;
  existingSymbols: Set<string>;
  onClose: () => void;
  onSubmit: (payload: {
    symbol: string;
    lotSize: number;
    tier: CapTier;
    sector: string;
    basePrice: number;
  }) => Promise<void>;
}

const SECTORS = [
  'IT', 'BANK', 'PHARMA', 'AUTO', 'FMCG', 'ENERGY', 'POWER', 'METAL',
  'REALTY', 'INFRA', 'FINANCE', 'INSURE', 'TELECOM', 'CONSUMER',
  'CEMENT', 'DEFENSE', 'EXCHANGE', 'RETAIL', 'CHEM', 'ELECTRONICS',
];

export const AddStockModal: React.FC<AddStockModalProps> = ({
  open,
  existingSymbols,
  onClose,
  onSubmit,
}) => {
  const [symbol, setSymbol] = useState('');
  const [lotSize, setLotSize] = useState('500');
  const [tier, setTier] = useState<CapTier>('MID');
  const [sector, setSector] = useState('INFRA');
  const [basePrice, setBasePrice] = useState('950');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const availablePresets = EXTRA_FNO_PRESETS.filter(
    (p) => !existingSymbols.has(p.symbol)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!symbol.trim()) return;
    setSubmitting(true);
    try {
      await onSubmit({
        symbol: symbol.trim().toUpperCase(),
        lotSize: Math.max(1, Number(lotSize) || 500),
        tier,
        sector,
        basePrice: Math.max(5, Number(basePrice) || 950),
      });
      setSymbol('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md bg-[#0F172A] border border-slate-800 rounded overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 bg-[#131C2E] flex items-center justify-between">
          <h2 className="font-display font-semibold text-sm text-slate-100">
            Add F&amp;O Stock to Live Universe
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4 text-xs">
          {availablePresets.length > 0 && (
            <div>
              <div className="text-[11px] text-slate-400 mb-1.5">
                Quick-Add NSE F&amp;O / R80 Candidates
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availablePresets.map((p) => (
                  <button
                    key={p.symbol}
                    type="button"
                    onClick={() => {
                      setSymbol(p.symbol);
                      setLotSize(String(p.lotSize));
                      setTier(p.tier);
                      setSector(p.sector);
                      setBasePrice(String(p.basePrice));
                    }}
                    className="px-2 py-1 rounded border border-slate-700 bg-[#0B1120] hover:border-sky-500 text-slate-200 font-mono-num cursor-pointer"
                  >
                    + {p.symbol}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-slate-400">NSE Symbol</span>
              <input
                type="text"
                required
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                placeholder="e.g. COROMANDEL"
                className="mt-1 w-full h-9 px-2.5 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </label>

            <label className="block">
              <span className="text-slate-400">Official Lot Size</span>
              <input
                type="number"
                required
                min="1"
                value={lotSize}
                onChange={(e) => setLotSize(e.target.value)}
                className="mt-1 w-full h-9 px-2.5 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-slate-100"
              />
            </label>

            <label className="block">
              <span className="text-slate-400">Cap Tier</span>
              <select
                value={tier}
                onChange={(e) => setTier(e.target.value as CapTier)}
                className="mt-1 w-full h-9 px-2 bg-[#0B1120] border border-slate-800 rounded text-slate-100"
              >
                <option value="LARGE">LARGE</option>
                <option value="MID">MID</option>
                <option value="SMALL">SMALL</option>
              </select>
            </label>

            <label className="block">
              <span className="text-slate-400">Sector</span>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="mt-1 w-full h-9 px-2 bg-[#0B1120] border border-slate-800 rounded text-slate-100"
              >
                {SECTORS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-slate-400">Reference Cash Price (₹)</span>
            <input
              type="number"
              step="0.05"
              min="5"
              required
              value={basePrice}
              onChange={(e) => setBasePrice(e.target.value)}
              className="mt-1 w-full h-9 px-2.5 bg-[#0B1120] border border-slate-800 rounded font-mono-num text-slate-100"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !symbol.trim()}
              className="px-3.5 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{submitting ? 'Adding...' : 'Add to Universe'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
