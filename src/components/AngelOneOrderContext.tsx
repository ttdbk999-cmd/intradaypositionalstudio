import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Laptop,
  Loader2,
  Plug,
  RefreshCw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Unplug,
  X,
  Zap,
} from 'lucide-react';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  AngelBrokerOrderBookItem,
  AngelBrokerStatus,
  AngelOneClickSettings,
  AngelOrderProductType,
  AngelOrderRecord,
  AngelOrderType,
  AngelResolvedAtmContract,
  AngelTransactionType,
} from '../types/angelOne.js';
import type { Side, StockAnalyticsRow } from '../types/market.js';

const SETTINGS_STORAGE_KEY = 'angel_one_1click_settings_v1';
const LOCAL_BRIDGE_BASE = 'http://127.0.0.1:3939';

const DEFAULT_SETTINGS: AngelOneClickSettings = {
  lots: 1,
  productType: 'INTRADAY',
  orderType: 'MARKET',
  instantOneClick: true,
  dryRun: false,
  executionRoute: 'LOCAL_BRIDGE',
};

interface LocalBridgeHealth {
  reachable: boolean;
  configured: boolean;
  connected: boolean;
  clientCodeMasked: string | null;
  clientName: string | null;
  publicIp: string | null;
  missingEnvVars: string[];
}

export interface TriggerAtmOrderOptions {
  side?: Side;
  transactionType?: AngelTransactionType;
  lots?: number;
  productType?: AngelOrderProductType;
  orderType?: AngelOrderType;
  limitPrice?: number;
  strikeOverride?: number;
  forceReview?: boolean;
}

interface PendingTicketState {
  stock: StockAnalyticsRow;
  side: Side;
  transactionType: AngelTransactionType;
  lots: number;
  productType: AngelOrderProductType;
  orderType: AngelOrderType;
  limitPrice: string;
  dryRun: boolean;
  contract: AngelResolvedAtmContract | null;
  resolving: boolean;
  submitting: boolean;
  error: string | null;
}

interface AngelOneOrderContextValue {
  status: AngelBrokerStatus | null;
  settings: AngelOneClickSettings;
  isConnecting: boolean;
  placingKey: string | null;
  updateSettings: (patch: Partial<AngelOneClickSettings>) => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  connectBroker: () => Promise<boolean>;
  disconnectBroker: () => Promise<void>;
  refreshStatus: () => Promise<void>;
  resolveAtmContract: (
    symbol: string,
    side: Side,
    strikeOverride?: number
  ) => Promise<AngelResolvedAtmContract | null>;
  triggerOneClickAtmOrder: (
    stock: StockAnalyticsRow,
    opts?: TriggerAtmOrderOptions
  ) => Promise<void>;
}

const AngelOneOrderContext = createContext<AngelOneOrderContextValue | null>(null);

export function useAngelOneOrder(): AngelOneOrderContextValue {
  const ctx = useContext(AngelOneOrderContext);
  if (!ctx) {
    throw new Error('useAngelOneOrder must be used inside AngelOneOrderProvider');
  }
  return ctx;
}

interface AngelOneOrderProviderProps {
  children: React.ReactNode;
  onNotify: (message: string) => void;
}

export const AngelOneOrderProvider: React.FC<AngelOneOrderProviderProps> = ({
  children,
  onNotify,
}) => {
  const [status, setStatus] = useState<AngelBrokerStatus | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'SESSION' | 'BROKER_BOOK'>('SESSION');
  const [isConnecting, setIsConnecting] = useState(false);
  const [placingKey, setPlacingKey] = useState<string | null>(null);
  const [brokerOrders, setBrokerOrders] = useState<AngelBrokerOrderBookItem[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [ticket, setTicket] = useState<PendingTicketState | null>(null);
  const [lastRejectionBanner, setLastRejectionBanner] = useState<{
    title: string;
    message: string;
    ipHint: string | null;
  } | null>(null);
  const [localBridge, setLocalBridge] = useState<LocalBridgeHealth>({
    reachable: false,
    configured: false,
    connected: false,
    clientCodeMasked: null,
    clientName: null,
    publicIp: null,
    missingEnvVars: [],
  });
  const [checkingBridge, setCheckingBridge] = useState(false);
  const [localOrders, setLocalOrders] = useState<AngelOrderRecord[]>([]);

  const [settings, setSettings] = useState<AngelOneClickSettings>(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AngelOneClickSettings>;
        return {
          lots: Math.max(1, Math.min(100, Math.floor(Number(parsed.lots) || 1))),
          productType: parsed.productType === 'CARRYFORWARD' ? 'CARRYFORWARD' : 'INTRADAY',
          orderType: parsed.orderType === 'LIMIT' ? 'LIMIT' : 'MARKET',
          instantOneClick:
            typeof parsed.instantOneClick === 'boolean' ? parsed.instantOneClick : true,
          dryRun: typeof parsed.dryRun === 'boolean' ? parsed.dryRun : false,
          executionRoute: parsed.executionRoute === 'SERVER' ? 'SERVER' : 'LOCAL_BRIDGE',
        };
      }
    } catch {
      // Ignore storage read failure
    }
    return DEFAULT_SETTINGS;
  });

  const updateSettings = useCallback((patch: Partial<AngelOneClickSettings>) => {
    setSettings((prev) => {
      const next: AngelOneClickSettings = {
        ...prev,
        ...patch,
        lots: Math.max(1, Math.min(100, Math.floor(Number(patch.lots ?? prev.lots) || 1))),
      };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write failure
      }
      return next;
    });
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/angel/status');
      if (resp.ok) {
        const data: AngelBrokerStatus = await resp.json();
        setStatus(data);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const refreshOrderBook = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const resp = await fetch('/api/angel/orders');
      if (resp.ok) {
        const data = (await resp.json()) as {
          recentOrders?: AngelOrderRecord[];
          brokerOrderBook?: AngelBrokerOrderBookItem[];
        };
        if (Array.isArray(data.brokerOrderBook)) {
          setBrokerOrders(data.brokerOrderBook);
        }
        await refreshStatus();
      }
    } finally {
      setLoadingOrders(false);
    }
  }, [refreshStatus]);

  const checkLocalBridge = useCallback(async (): Promise<LocalBridgeHealth> => {
    setCheckingBridge(true);
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 2500);
      try {
        const resp = await fetch(`${LOCAL_BRIDGE_BASE}/health`, {
          method: 'GET',
          signal: controller.signal,
        });
        if (resp.ok) {
          const data = (await resp.json()) as Partial<LocalBridgeHealth>;
          const next: LocalBridgeHealth = {
            reachable: true,
            configured: Boolean(data.configured),
            connected: Boolean(data.connected),
            clientCodeMasked: data.clientCodeMasked ?? null,
            clientName: data.clientName ?? null,
            publicIp: data.publicIp ?? null,
            missingEnvVars: Array.isArray(data.missingEnvVars) ? data.missingEnvVars : [],
          };
          setLocalBridge(next);
          return next;
        }
      } finally {
        window.clearTimeout(timeout);
      }
    } catch {
      // Bridge not running locally yet
    } finally {
      setCheckingBridge(false);
    }
    const down: LocalBridgeHealth = {
      reachable: false,
      configured: false,
      connected: false,
      clientCodeMasked: null,
      clientName: null,
      publicIp: null,
      missingEnvVars: [],
    };
    setLocalBridge(down);
    return down;
  }, []);

  useEffect(() => {
    void refreshStatus();
    void checkLocalBridge();
  }, [refreshStatus, checkLocalBridge]);

  useEffect(() => {
    if (drawerOpen) {
      void refreshOrderBook();
      void checkLocalBridge();
    }
  }, [drawerOpen, refreshOrderBook, checkLocalBridge]);

  // Close ticket or drawer on Escape
  useEffect(() => {
    if (!drawerOpen && !ticket) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (ticket) setTicket(null);
        else if (drawerOpen) setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, ticket]);

  const connectBroker = useCallback(async (): Promise<boolean> => {
    setIsConnecting(true);
    try {
      const resp = await fetch('/api/angel/connect', { method: 'POST' });
      const data = (await resp.json()) as {
        ok?: boolean;
        message?: string;
        status?: AngelBrokerStatus;
      };
      if (data.status) setStatus(data.status);
      if (data.ok) {
        onNotify(data.message || 'Connected to Angel One SmartAPI');
        return true;
      }
      onNotify(data.message || 'Angel One connection failed');
      return false;
    } catch {
      onNotify('Unable to reach Angel One server route');
      return false;
    } finally {
      setIsConnecting(false);
    }
  }, [onNotify]);

  const disconnectBroker = useCallback(async () => {
    try {
      const resp = await fetch('/api/angel/disconnect', { method: 'POST' });
      const data = (await resp.json()) as { status?: AngelBrokerStatus };
      if (data.status) setStatus(data.status);
      setBrokerOrders([]);
      onNotify('Disconnected Angel One session');
    } catch {
      onNotify('Failed to disconnect Angel One session');
    }
  }, [onNotify]);

  const resolveAtmContract = useCallback(
    async (
      symbol: string,
      side: Side,
      strikeOverride?: number
    ): Promise<AngelResolvedAtmContract | null> => {
      try {
        const qs = new URLSearchParams({ symbol, side });
        if (strikeOverride && strikeOverride > 0) qs.set('strike', String(strikeOverride));
        const resp = await fetch(`/api/angel/resolve-atm?${qs.toString()}`);
        if (!resp.ok) return null;
        const data = (await resp.json()) as { contract?: AngelResolvedAtmContract };
        return data.contract ?? null;
      } catch {
        return null;
      }
    },
    []
  );

  const executeOrderRequest = useCallback(
    async (payload: {
      symbol: string;
      side: Side;
      transactionType: AngelTransactionType;
      lots: number;
      productType: AngelOrderProductType;
      orderType: AngelOrderType;
      limitPrice?: number;
      strikeOverride?: number;
      dryRun: boolean;
    }): Promise<{ ok: boolean; message: string; order?: AngelOrderRecord }> => {
      const key = `${payload.symbol}:${payload.side}:${payload.transactionType}`;
      setPlacingKey(key);
      try {
        // Route LIVE orders via trader's own laptop (127.0.0.1:3939) when Local Bridge mode is active
        if (!payload.dryRun && settings.executionRoute === 'LOCAL_BRIDGE') {
          const contract = await resolveAtmContract(
            payload.symbol,
            payload.side,
            payload.strikeOverride
          );
          if (!contract || !contract.symboltoken) {
            const msg = `Could not resolve official Angel One NFO symboltoken for ${payload.symbol} ${payload.side}.`;
            onNotify(msg);
            setLastRejectionBanner({
              title: `Contract Lookup Failed: ${payload.symbol}`,
              message: msg,
              ipHint: null,
            });
            return { ok: false, message: msg };
          }

          const quantity = payload.lots * contract.lotsize;
          try {
            const resp = await fetch(`${LOCAL_BRIDGE_BASE}/order`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'TradePulse-Angel-Bridge',
              },
              body: JSON.stringify({
                tradingsymbol: contract.tradingsymbol,
                symboltoken: contract.symboltoken,
                transactiontype: payload.transactionType,
                producttype: payload.productType,
                ordertype: payload.orderType,
                quantity,
                price: payload.orderType === 'LIMIT' ? payload.limitPrice ?? 0 : 0,
              }),
            });
            const data = (await resp.json().catch(() => null)) as {
              ok?: boolean;
              orderid?: string;
              uniqueorderid?: string | null;
              publicIp?: string | null;
              message?: string;
            } | null;

            const istNow = new Date(Date.now() + 19800 * 1000)
              .toISOString()
              .slice(11, 19);
            const rec: AngelOrderRecord = {
              id: `LB-${Date.now().toString(36).toUpperCase()}`,
              timestampIst: istNow,
              symbol: payload.symbol,
              tradingsymbol: contract.tradingsymbol,
              symboltoken: contract.symboltoken,
              exchange: 'NFO',
              side: payload.side,
              transactionType: payload.transactionType,
              lots: payload.lots,
              lotsize: contract.lotsize,
              quantity,
              productType: payload.productType,
              orderType: payload.orderType,
              price: payload.orderType === 'LIMIT'
                ? payload.limitPrice ?? contract.liveOptionLtp ?? 0
                : contract.liveOptionLtp ?? 0,
              spotLtp: contract.spotLtp,
              strike: contract.strike,
              expiry: contract.expiry,
              brokerOrderId: data?.orderid ?? null,
              uniqueOrderId: data?.uniqueorderid ?? null,
              status: data?.ok ? 'PLACED' : 'REJECTED',
              message:
                data?.message ||
                (data?.ok ? 'Order placed via Local IP Bridge' : 'Local bridge rejected order'),
              mode: 'LIVE',
            };
            setLocalOrders((prev) => [rec, ...prev].slice(0, 40));
            onNotify(rec.message);
            if (!data?.ok) {
              setLastRejectionBanner({
                title: `Angel One ${rec.status}: ${contract.tradingsymbol}`,
                message: rec.message,
                ipHint: data?.publicIp ?? localBridge.publicIp ?? null,
              });
            } else {
              setLastRejectionBanner(null);
            }
            void checkLocalBridge();
            return { ok: Boolean(data?.ok), message: rec.message, order: rec };
          } catch {
            const msg =
              'Local Laptop Bridge (127.0.0.1:3939) is not running on your PC yet. Open the Angel One panel → Download angel-local-bridge.mjs and run `node angel-local-bridge.mjs` on your laptop so orders go from your registered IP.';
            onNotify(msg);
            setLastRejectionBanner({
              title: 'Start Local Bridge on Your Laptop',
              message: msg,
              ipHint: null,
            });
            return { ok: false, message: msg };
          }
        }

        const resp = await fetch('/api/angel/order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          order?: AngelOrderRecord;
          status?: AngelBrokerStatus;
        };
        if (data.status) setStatus(data.status);
        const msg =
          data.order?.message ||
          data.error ||
          (data.ok ? 'Angel One ATM order submitted' : 'Angel One ATM order failed');
        onNotify(msg);
        if (!data.ok) {
          const ipMatch = msg.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
          setLastRejectionBanner({
            title: data.order
              ? `Angel One ${data.order.status}: ${data.order.tradingsymbol}`
              : 'Angel One Order Not Placed',
            message: msg,
            ipHint: ipMatch ? ipMatch[1] : data.status?.serverPublicIp ?? null,
          });
        } else {
          setLastRejectionBanner(null);
        }
        return { ok: Boolean(data.ok), message: msg, order: data.order };
      } catch {
        const msg = 'Network error sending Angel One order';
        onNotify(msg);
        return { ok: false, message: msg };
      } finally {
        setPlacingKey(null);
      }
    },
    [onNotify, settings.executionRoute, resolveAtmContract, localBridge.publicIp, checkLocalBridge]
  );

  const openOrderTicket = useCallback(
    (
      stock: StockAnalyticsRow,
      init: {
        side: Side;
        transactionType: AngelTransactionType;
        lots: number;
        productType: AngelOrderProductType;
        orderType: AngelOrderType;
        limitPrice?: number;
        dryRun: boolean;
        strikeOverride?: number;
      }
    ) => {
      setTicket({
        stock,
        side: init.side,
        transactionType: init.transactionType,
        lots: init.lots,
        productType: init.productType,
        orderType: init.orderType,
        limitPrice: String(
          Number((init.limitPrice ?? stock.option.ltp).toFixed(2))
        ),
        dryRun: init.dryRun,
        contract: null,
        resolving: true,
        submitting: false,
        error: null,
      });

      void resolveAtmContract(stock.symbol, init.side, init.strikeOverride).then((contract) => {
        setTicket((prev) => {
          if (!prev || prev.stock.symbol !== stock.symbol) return prev;
          return {
            ...prev,
            contract,
            resolving: false,
            limitPrice:
              contract?.liveOptionLtp && contract.liveOptionLtp > 0
                ? String(Number(contract.liveOptionLtp.toFixed(2)))
                : prev.limitPrice,
          };
        });
      });
    },
    [resolveAtmContract]
  );

  const triggerOneClickAtmOrder = useCallback(
    async (stock: StockAnalyticsRow, opts?: TriggerAtmOrderOptions) => {
      const side = opts?.side ?? stock.option.side ?? stock.side;
      const transactionType = opts?.transactionType ?? 'BUY';
      const lots = opts?.lots ?? settings.lots;
      const productType = opts?.productType ?? settings.productType;
      const orderType = opts?.orderType ?? settings.orderType;
      const dryRun = settings.dryRun;

      const canFireInstantly =
        settings.instantOneClick &&
        !opts?.forceReview &&
        (dryRun ||
          (settings.executionRoute === 'LOCAL_BRIDGE'
            ? localBridge.reachable && localBridge.configured
            : Boolean(status?.configured))) &&
        (orderType === 'MARKET' || (opts?.limitPrice !== undefined && opts.limitPrice > 0));

      if (canFireInstantly) {
        await executeOrderRequest({
          symbol: stock.symbol,
          side,
          transactionType,
          lots,
          productType,
          orderType,
          limitPrice: orderType === 'LIMIT' ? opts?.limitPrice ?? stock.option.ltp : undefined,
          strikeOverride: opts?.strikeOverride,
          dryRun,
        });
        return;
      }

      openOrderTicket(stock, {
        side,
        transactionType,
        lots,
        productType,
        orderType,
        limitPrice: opts?.limitPrice,
        dryRun: dryRun || !status?.configured,
        strikeOverride: opts?.strikeOverride,
      });
    },
    [settings, status?.configured, executeOrderRequest, openOrderTicket]
  );

  const handleTicketSideChange = (nextSide: Side) => {
    if (!ticket) return;
    setTicket({ ...ticket, side: nextSide, resolving: true, error: null });
    void resolveAtmContract(ticket.stock.symbol, nextSide).then((contract) => {
      setTicket((prev) => {
        if (!prev || prev.stock.symbol !== ticket.stock.symbol || prev.side !== nextSide) {
          return prev;
        }
        return {
          ...prev,
          contract,
          resolving: false,
          limitPrice:
            contract?.liveOptionLtp && contract.liveOptionLtp > 0
              ? String(Number(contract.liveOptionLtp.toFixed(2)))
              : prev.limitPrice,
        };
      });
    });
  };

  const handleSubmitTicket = async () => {
    if (!ticket || ticket.submitting) return;
    const parsedLimit = Number(ticket.limitPrice);
    if (ticket.orderType === 'LIMIT' && (!Number.isFinite(parsedLimit) || parsedLimit <= 0)) {
      setTicket({ ...ticket, error: 'Enter a valid positive limit price.' });
      return;
    }
    setTicket({ ...ticket, submitting: true, error: null });
    const res = await executeOrderRequest({
      symbol: ticket.stock.symbol,
      side: ticket.side,
      transactionType: ticket.transactionType,
      lots: ticket.lots,
      productType: ticket.productType,
      orderType: ticket.orderType,
      limitPrice: ticket.orderType === 'LIMIT' ? parsedLimit : undefined,
      dryRun: ticket.dryRun,
    });
    if (res.ok) {
      setTicket(null);
    } else {
      setTicket((prev) => (prev ? { ...prev, submitting: false, error: res.message } : null));
    }
  };

  return (
    <AngelOneOrderContext.Provider
      value={{
        status,
        settings,
        isConnecting,
        placingKey,
        updateSettings,
        openDrawer: () => setDrawerOpen(true),
        closeDrawer: () => setDrawerOpen(false),
        connectBroker,
        disconnectBroker,
        refreshStatus,
        resolveAtmContract,
        triggerOneClickAtmOrder,
      }}
    >
      {children}

      {/* Persistent Broker Rejection Banner so broker rejections (like unregistered Static IP) never silently disappear */}
      {lastRejectionBanner && (
        <div className="fixed bottom-4 left-4 right-4 md:left-auto md:right-5 md:max-w-lg z-[58] bg-[#131722] border border-[#ef5350] rounded-md shadow-2xl p-3.5 text-xs">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[#ef5350] shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <div className="font-semibold text-[#ef5350]">{lastRejectionBanner.title}</div>
                <div className="text-[#d1d4dc] break-words">{lastRejectionBanner.message}</div>
                {lastRejectionBanner.message.toLowerCase().includes('registered ip') &&
                  lastRejectionBanner.ipHint && (
                    <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] text-amber-200">
                      <span>
                        Whitelist IP{' '}
                        <strong className="font-mono-num text-white">
                          {lastRejectionBanner.ipHint}
                        </strong>{' '}
                        in Angel One SmartAPI → My Apps → Static IP, or run locally on your registered laptop IP.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(lastRejectionBanner.ipHint || '');
                          onNotify(`Copied IP ${lastRejectionBanner.ipHint}`);
                        }}
                        className="px-2 py-0.5 rounded border border-amber-500/70 bg-amber-950/50 text-amber-200 hover:bg-amber-950/80 inline-flex items-center gap-1 cursor-pointer font-mono-num"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy IP</span>
                      </button>
                    </div>
                  )}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(true);
                  setLastRejectionBanner(null);
                }}
                className="px-2 py-1 rounded border border-[#2a2e39] text-[11px] text-sky-300 hover:text-white cursor-pointer"
              >
                Open Log
              </button>
              <button
                type="button"
                onClick={() => setLastRejectionBanner(null)}
                className="p-1 rounded border border-[#2a2e39] text-[#9598a1] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick ATM Order Ticket Modal (shown when Review mode is enabled, Limit price needed, or credentials pending) */}
      {ticket && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setTicket(null)}
        >
          <div
            className="w-full max-w-md bg-[#131722] border border-[#2a2e39] rounded-md shadow-2xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Ticket Header */}
            <div className="px-4 py-3 border-b border-[#2a2e39] bg-[#1e222d] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-400" />
                <div>
                  <div className="font-display font-semibold text-sm text-[#d1d4dc]">
                    Angel One ATM Order · {ticket.stock.symbol}
                  </div>
                  <div className="text-[11px] font-mono-num text-[#787b86]">
                    Spot ₹{ticket.stock.ltp.toFixed(2)} · NFO Nearest Expiry ATM
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTicket(null)}
                className="p-1 rounded border border-[#2a2e39] text-[#787b86] hover:text-[#d1d4dc] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5">
              {/* Resolved Official Angel One NFO Contract */}
              <div className="p-3 rounded border border-[#2a2e39] bg-[#0d111a] space-y-1.5 font-mono-num">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] uppercase tracking-wider text-[#787b86]">
                    Angel One NFO Contract
                  </span>
                  {ticket.resolving ? (
                    <span className="inline-flex items-center gap-1 text-[10.5px] text-sky-400">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Resolving ATM...
                    </span>
                  ) : ticket.contract?.source === 'ANGEL_SCRIP_MASTER' ? (
                    <span className="text-[10.5px] text-[#26a69a] font-semibold">
                      Official Scrip Master ✓
                    </span>
                  ) : (
                    <span className="text-[10.5px] text-amber-400">Estimated Fallback</span>
                  )}
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-bold text-white">
                    {ticket.contract?.tradingsymbol ?? ticket.stock.option.optionSymbol}
                  </span>
                  <span className="text-sm font-bold text-amber-300">
                    ₹
                    {(
                      ticket.contract?.liveOptionLtp ?? ticket.stock.option.ltp
                    ).toFixed(2)}
                    <span className="text-[10px] font-normal text-[#787b86] ml-1">
                      {ticket.contract?.liveOptionLtp ? 'Angel Live' : 'Est.'}
                    </span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9598a1]">
                  <span>
                    ATM Strike:{' '}
                    <strong className="text-[#d1d4dc]">
                      ₹{(ticket.contract?.strike ?? ticket.stock.option.strike).toLocaleString('en-IN')}{' '}
                      {ticket.side}
                    </strong>
                  </span>
                  <span>
                    Expiry:{' '}
                    <strong className="text-[#d1d4dc]">{ticket.contract?.expiry ?? 'NEAREST'}</strong>
                  </span>
                  <span>
                    Lot:{' '}
                    <strong className="text-[#d1d4dc]">
                      {ticket.contract?.lotsize ?? ticket.stock.lotSize}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Direction & Side */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10.5px] text-[#787b86] mb-1">Action</div>
                  <div className="grid grid-cols-2 gap-1 font-mono-num">
                    {(['BUY', 'SELL'] as const).map((tx) => (
                      <button
                        key={tx}
                        type="button"
                        onClick={() => setTicket({ ...ticket, transactionType: tx })}
                        className={`h-8 rounded border font-semibold cursor-pointer ${
                          ticket.transactionType === tx
                            ? tx === 'BUY'
                              ? 'border-[#26a69a] bg-[#26a69a]/20 text-[#26a69a]'
                              : 'border-[#ef5350] bg-[#ef5350]/20 text-[#ef5350]'
                            : 'border-[#2a2e39] bg-[#1e222d] text-[#787b86] hover:text-[#d1d4dc]'
                        }`}
                      >
                        {tx}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[10.5px] text-[#787b86] mb-1">ATM Option Side</div>
                  <div className="grid grid-cols-2 gap-1 font-mono-num">
                    {(['CE', 'PE'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handleTicketSideChange(s)}
                        className={`h-8 rounded border font-semibold cursor-pointer ${
                          ticket.side === s
                            ? s === 'CE'
                              ? 'border-[#26a69a] bg-[#26a69a]/20 text-[#26a69a]'
                              : 'border-[#ef5350] bg-[#ef5350]/20 text-[#ef5350]'
                            : 'border-[#2a2e39] bg-[#1e222d] text-[#787b86] hover:text-[#d1d4dc]'
                        }`}
                      >
                        ATM {s}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Lots + Product + Order Type */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <div className="text-[10.5px] text-[#787b86] mb-1">
                    Lots ({ticket.lots * (ticket.contract?.lotsize ?? ticket.stock.lotSize)} qty)
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={ticket.lots}
                    onChange={(e) =>
                      setTicket({
                        ...ticket,
                        lots: Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1))),
                      })
                    }
                    className="w-full h-8 px-2 rounded border border-[#2a2e39] bg-[#0d111a] text-[#d1d4dc] font-mono-num"
                  />
                </div>

                <div>
                  <div className="text-[10.5px] text-[#787b86] mb-1">Product</div>
                  <div className="grid grid-cols-2 gap-1 font-mono-num">
                    {(
                      [
                        ['INTRADAY', 'MIS'],
                        ['CARRYFORWARD', 'NRML'],
                      ] as const
                    ).map(([prod, lbl]) => (
                      <button
                        key={prod}
                        type="button"
                        onClick={() => setTicket({ ...ticket, productType: prod })}
                        className={`h-8 rounded border text-[11px] font-medium cursor-pointer ${
                          ticket.productType === prod
                            ? 'border-sky-500 bg-sky-950/50 text-sky-200'
                            : 'border-[#2a2e39] bg-[#1e222d] text-[#787b86]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[10.5px] text-[#787b86] mb-1">Order Type</div>
                  <div className="grid grid-cols-2 gap-1 font-mono-num">
                    {(
                      [
                        ['MARKET', 'MKT'],
                        ['LIMIT', 'LMT'],
                      ] as const
                    ).map(([ot, lbl]) => (
                      <button
                        key={ot}
                        type="button"
                        onClick={() => setTicket({ ...ticket, orderType: ot })}
                        className={`h-8 rounded border text-[11px] font-medium cursor-pointer ${
                          ticket.orderType === ot
                            ? 'border-sky-500 bg-sky-950/50 text-sky-200'
                            : 'border-[#2a2e39] bg-[#1e222d] text-[#787b86]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {ticket.orderType === 'LIMIT' && (
                <div>
                  <div className="text-[10.5px] text-[#787b86] mb-1">Limit Price (₹)</div>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    value={ticket.limitPrice}
                    onChange={(e) => setTicket({ ...ticket, limitPrice: e.target.value })}
                    className="w-full h-8 px-2.5 rounded border border-[#2a2e39] bg-[#0d111a] text-[#d1d4dc] font-mono-num"
                  />
                </div>
              )}

              {/* Live vs Dry-Run Mode Toggle */}
              <div className="flex items-center justify-between p-2.5 rounded border border-[#2a2e39] bg-[#0d111a]">
                <div>
                  <div className="font-medium text-[#d1d4dc]">
                    {ticket.dryRun ? 'Dry-Run Verification Mode' : 'Live Angel One Order'}
                  </div>
                  <div className="text-[10.5px] text-[#787b86]">
                    {ticket.dryRun
                      ? 'Validates contract, token & quantity without sending to exchange'
                      : status?.configured
                      ? 'Sends directly to Angel One SmartAPI NFO'
                      : 'Server Secrets required (ANGEL_API_KEY, CLIENT_CODE, MPIN, TOTP)'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTicket({ ...ticket, dryRun: !ticket.dryRun, error: null })}
                  className={`px-2.5 py-1 rounded border text-[11px] font-mono-num font-semibold cursor-pointer ${
                    ticket.dryRun
                      ? 'border-amber-600/70 bg-amber-950/50 text-amber-300'
                      : 'border-[#26a69a] bg-[#26a69a]/20 text-[#26a69a]'
                  }`}
                >
                  {ticket.dryRun ? 'DRY RUN' : 'LIVE'}
                </button>
              </div>

              {ticket.error && (
                <div className="p-2.5 rounded border border-[#ef5350]/60 bg-[#ef5350]/10 text-[#ef5350] text-[11px]">
                  {ticket.error}
                </div>
              )}

              {/* Submit Row */}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setTicket(null)}
                  className="h-9 px-3.5 rounded border border-[#2a2e39] text-[#9598a1] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={ticket.submitting || ticket.resolving}
                  onClick={() => void handleSubmitTicket()}
                  className={`h-9 px-4 rounded font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                    ticket.transactionType === 'BUY'
                      ? 'bg-[#26a69a] hover:bg-[#2bbbad]'
                      : 'bg-[#ef5350] hover:bg-[#f44336]'
                  }`}
                >
                  {ticket.submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {ticket.dryRun ? 'Test Dry-Run' : `${ticket.transactionType} ATM on Angel One`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Angel One SmartAPI 1-Click Config & Order Book Slide-over Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[1px]"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-[#131722] border-l border-[#2a2e39] h-full overflow-y-auto flex flex-col text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-[#2a2e39] bg-[#1e222d] flex items-center justify-between sticky top-0 z-20">
              <div className="flex items-center gap-2.5">
                <Zap className="w-4 h-4 text-amber-400" />
                <div>
                  <h2 className="font-display font-semibold text-sm text-[#d1d4dc]">
                    Angel One SmartAPI · 1-Click ATM Strike Orders
                  </h2>
                  <div className="text-[11px] font-mono-num text-[#787b86]">
                    Official NFO Scrip Master ({status?.nfoOptionContractsCount?.toLocaleString('en-IN') ?? 0}{' '}
                    contracts) · Nearest Expiry ATM
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded border border-[#2a2e39] text-[#9598a1] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {/* Order IP Route Selector: Local Laptop Bridge (trader's registered IP) vs Cloud Server */}
              <div className="p-3.5 rounded border border-[#2a2e39] bg-[#0d111a] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-[#d1d4dc]">Order Sending IP Route</div>
                  <div className="inline-flex rounded border border-[#2a2e39] bg-[#131722] p-0.5 text-[10.5px] font-mono-num">
                    <button
                      type="button"
                      onClick={() => updateSettings({ executionRoute: 'LOCAL_BRIDGE' })}
                      className={`px-2 py-1 rounded inline-flex items-center gap-1 cursor-pointer ${
                        settings.executionRoute === 'LOCAL_BRIDGE'
                          ? 'bg-[#26a69a]/25 text-[#26a69a] font-semibold'
                          : 'text-[#787b86] hover:text-[#d1d4dc]'
                      }`}
                    >
                      <Laptop className="w-3 h-3" />
                      <span>My Laptop IP</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSettings({ executionRoute: 'SERVER' })}
                      className={`px-2 py-1 rounded inline-flex items-center gap-1 cursor-pointer ${
                        settings.executionRoute === 'SERVER'
                          ? 'bg-sky-950/70 text-sky-300 font-semibold'
                          : 'text-[#787b86] hover:text-[#d1d4dc]'
                      }`}
                    >
                      <Server className="w-3 h-3" />
                      <span>Cloud Server</span>
                    </button>
                  </div>
                </div>

                {settings.executionRoute === 'LOCAL_BRIDGE' ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded border border-[#2a2e39] bg-[#131722]">
                      <div className="flex items-center gap-2 min-w-0">
                        {localBridge.reachable && localBridge.configured ? (
                          <CheckCircle2 className="w-4 h-4 text-[#26a69a] shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-[#d1d4dc]">
                            {localBridge.reachable
                              ? localBridge.configured
                                ? `Local Bridge Active · IP ${localBridge.publicIp || 'detected'}`
                                : `Local Bridge Running (Missing local .env keys)`
                              : 'Local Laptop Bridge Not Running Yet'}
                          </div>
                          <div className="text-[10.5px] font-mono-num text-[#787b86]">
                            {localBridge.reachable
                              ? `${localBridge.clientName || localBridge.clientCodeMasked || 'Ready'} · Orders go directly from ${localBridge.publicIp || 'your laptop IP'}`
                              : 'Run the 1-file bridge on your laptop so Angel One receives orders from your registered IP (not 34.34.226.24)'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={checkingBridge}
                        onClick={() => void checkLocalBridge()}
                        className="h-7 px-2 rounded border border-[#2a2e39] bg-[#1e222d] text-[#d1d4dc] hover:border-sky-500 inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <RefreshCw className={`w-3 h-3 ${checkingBridge ? 'animate-spin' : ''}`} />
                        <span>Check</span>
                      </button>
                    </div>

                    {!localBridge.reachable && (
                      <div className="p-2.5 rounded border border-sky-800/50 bg-sky-950/20 text-[11px] text-slate-300 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-sky-200">
                            Windows 2-File Setup (Zero npm install · Uses Your Registered IP):
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <a
                              href="/api/angel/local-bridge-script"
                              download="angel-local-bridge.mjs"
                              className="h-7 px-2.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold inline-flex items-center gap-1.5 text-[11px]"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>1. angel-local-bridge.mjs</span>
                            </a>
                            <a
                              href="/api/angel/local-bridge-bat"
                              download="START-ANGEL-BRIDGE.bat"
                              className="h-7 px-2.5 rounded bg-[#26a69a] hover:bg-[#2bbbad] text-white font-semibold inline-flex items-center gap-1.5 text-[11px]"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>2. START-ANGEL-BRIDGE.bat</span>
                            </a>
                          </div>
                        </div>
                        <ol className="list-decimal list-inside space-y-1 text-[10.5px] text-slate-300">
                          <li>
                            Put both downloaded files in the <strong>same folder</strong> on your Windows laptop and double-click{' '}
                            <code className="text-emerald-300">START-ANGEL-BRIDGE.bat</code> (it asks for your 4 Angel One keys once and saves <code className="text-sky-200">.env</code> locally).
                          </li>
                          <li>
                            Open this app directly in its own Chrome tab (outside the embedded preview frame) so Chrome allows connecting to{' '}
                            <code className="text-sky-200">127.0.0.1:3939</code>, then click <strong>Check</strong> above.
                          </li>
                        </ol>
                        {typeof window !== 'undefined' && window.self !== window.top && (
                          <div className="p-2 rounded border border-amber-600/60 bg-amber-950/35 text-amber-200 text-[10.5px]">
                            <strong>Important:</strong> You are currently inside the AI Studio preview iframe. Chrome blocks{' '}
                            <code className="text-amber-100">127.0.0.1:3939</code> inside embedded iframes — click the{' '}
                            <strong>Open in New Tab</strong> icon (top-right of preview) after starting{' '}
                            <code className="text-amber-100">START-ANGEL-BRIDGE.bat</code> so orders route through your laptop IP!
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#787b86]">
                    Cloud Server mode sends orders from <strong className="text-[#d1d4dc] font-mono-num">{status?.serverPublicIp || 'cloud IP'}</strong> (requires that IP registered in Angel One SmartAPI).
                  </div>
                )}
              </div>

              {/* Connection Status Card */}
              <div className="p-3.5 rounded border border-[#2a2e39] bg-[#0d111a] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {status?.connected ? (
                      <CheckCircle2 className="w-4 h-4 text-[#26a69a]" />
                    ) : status?.configured ? (
                      <ShieldCheck className="w-4 h-4 text-sky-400" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                    )}
                    <div>
                      <div className="font-semibold text-[#d1d4dc]">
                        {status?.connected
                          ? `Connected · ${status.clientName || status.clientCodeMasked}`
                          : status?.configured
                          ? `Credentials Ready (${status.clientCodeMasked})`
                          : 'Server Credentials Not Set Yet'}
                      </div>
                      <div className="text-[11px] font-mono-num text-[#787b86]">
                        {status?.connected
                          ? `Authenticated at ${status.connectedAtIst} IST · Server-side JWT active`
                          : status?.configured
                          ? 'Click Connect to authenticate with auto-TOTP on the server'
                          : 'Add your Angel One SmartAPI credentials in Settings → Secrets (or local .env)'}
                      </div>
                    </div>
                  </div>

                  {status?.connected ? (
                    <button
                      type="button"
                      onClick={() => void disconnectBroker()}
                      className="h-8 px-3 rounded border border-[#ef5350]/60 bg-[#ef5350]/10 text-[#ef5350] hover:bg-[#ef5350]/20 font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Unplug className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isConnecting || !status?.configured}
                      onClick={() => void connectBroker()}
                      className="h-8 px-3 rounded bg-[#26a69a] hover:bg-[#2bbbad] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                    >
                      {isConnecting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plug className="w-3.5 h-3.5" />
                      )}
                      <span>{isConnecting ? 'Connecting...' : 'Connect Angel One'}</span>
                    </button>
                  )}
                </div>

                {!status?.configured && (
                  <div className="p-2.5 rounded border border-amber-700/50 bg-amber-950/25 text-[11px] text-amber-200 space-y-1.5">
                    <div className="font-semibold">
                      Required Server Secrets (never entered in browser):
                    </div>
                    <div className="font-mono-num text-[10.5px] text-amber-100/90 grid grid-cols-2 gap-1">
                      <span>ANGEL_API_KEY</span>
                      <span>ANGEL_CLIENT_CODE</span>
                      <span>ANGEL_MPIN</span>
                      <span>ANGEL_TOTP_SECRET</span>
                    </div>
                    <div className="text-[10.5px] text-amber-200/80">
                      Set these 4 keys in AI Studio <strong>Settings → Secrets</strong> (or in a local{' '}
                      <code className="text-amber-100">.env</code> file when running on your laptop). You can also enable{' '}
                      <strong>Dry-Run Test Mode</strong> below to verify ATM strike resolution right now.
                    </div>
                  </div>
                )}

                {status?.serverPublicIp && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[#2a2e39] bg-[#131722] text-[11px] font-mono-num">
                    <div className="text-[#9598a1]">
                      Server Outbound IP (for SmartAPI Static IP):{' '}
                      <strong className="text-white">{status.serverPublicIp}</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(status.serverPublicIp || '');
                        onNotify(`Copied IP ${status.serverPublicIp}`);
                      }}
                      className="px-2 py-0.5 rounded border border-[#2a2e39] bg-[#1e222d] text-sky-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </button>
                  </div>
                )}

                {status?.lastError && (
                  <div className="p-2 rounded border border-[#ef5350]/50 bg-[#ef5350]/10 text-[#ef5350] text-[11px]">
                    {status.lastError}
                  </div>
                )}
              </div>

              {/* 1-Click Default Order Configuration */}
              <div className="p-3.5 rounded border border-[#2a2e39] bg-[#0d111a] space-y-3">
                <div className="flex items-center gap-1.5 font-semibold text-[#d1d4dc]">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                  <span>1-Click ATM Strike Defaults</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-[10.5px] text-[#787b86] mb-1">Default Lots</div>
                    <div className="flex items-center gap-1">
                      {[1, 2, 5, 10].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => updateSettings({ lots: n })}
                          className={`h-7 px-2 rounded border font-mono-num cursor-pointer ${
                            settings.lots === n
                              ? 'border-sky-500 bg-sky-950/60 text-sky-200 font-semibold'
                              : 'border-[#2a2e39] bg-[#1e222d] text-[#9598a1]'
                          }`}
                        >
                          {n}L
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={settings.lots}
                        onChange={(e) =>
                          updateSettings({ lots: Number(e.target.value) || 1 })
                        }
                        className="w-14 h-7 px-1.5 rounded border border-[#2a2e39] bg-[#131722] text-[#d1d4dc] font-mono-num text-right"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="text-[10.5px] text-[#787b86] mb-1">Product Type</div>
                    <div className="grid grid-cols-2 gap-1 font-mono-num">
                      {(
                        [
                          ['INTRADAY', 'MIS (Intraday)'],
                          ['CARRYFORWARD', 'NRML (Pos)'],
                        ] as const
                      ).map(([prod, lbl]) => (
                        <button
                          key={prod}
                          type="button"
                          onClick={() => updateSettings({ productType: prod })}
                          className={`h-7 rounded border text-[10.5px] cursor-pointer ${
                            settings.productType === prod
                              ? 'border-sky-500 bg-sky-950/60 text-sky-200 font-semibold'
                              : 'border-[#2a2e39] bg-[#1e222d] text-[#9598a1]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10.5px] text-[#787b86] mb-1">Order Type</div>
                    <div className="grid grid-cols-2 gap-1 font-mono-num">
                      {(
                        [
                          ['MARKET', 'MARKET'],
                          ['LIMIT', 'LIMIT'],
                        ] as const
                      ).map(([ot, lbl]) => (
                        <button
                          key={ot}
                          type="button"
                          onClick={() => updateSettings({ orderType: ot })}
                          className={`h-7 rounded border text-[10.5px] cursor-pointer ${
                            settings.orderType === ot
                              ? 'border-sky-500 bg-sky-950/60 text-sky-200 font-semibold'
                              : 'border-[#2a2e39] bg-[#1e222d] text-[#9598a1]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10.5px] text-[#787b86] mb-1">Click Behavior</div>
                    <div className="grid grid-cols-2 gap-1 font-mono-num">
                      <button
                        type="button"
                        onClick={() => updateSettings({ instantOneClick: true })}
                        className={`h-7 rounded border text-[10.5px] cursor-pointer ${
                          settings.instantOneClick
                            ? 'border-[#26a69a] bg-[#26a69a]/20 text-[#26a69a] font-semibold'
                            : 'border-[#2a2e39] bg-[#1e222d] text-[#9598a1]'
                        }`}
                      >
                        Instant 1-Click
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSettings({ instantOneClick: false })}
                        className={`h-7 rounded border text-[10.5px] cursor-pointer ${
                          !settings.instantOneClick
                            ? 'border-sky-500 bg-sky-950/60 text-sky-200 font-semibold'
                            : 'border-[#2a2e39] bg-[#1e222d] text-[#9598a1]'
                        }`}
                      >
                        Confirm Ticket
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live vs Dry-Run Safety Switch */}
                <div className="flex items-center justify-between pt-2 border-t border-[#2a2e39]">
                  <div>
                    <div className="font-medium text-[#d1d4dc]">Dry-Run Test Mode</div>
                    <div className="text-[10.5px] text-[#787b86]">
                      When ON, 1-Click verifies live Angel One ATM tradingsymbol &amp; token without transmitting to exchange
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateSettings({ dryRun: !settings.dryRun })}
                    className={`h-7 px-3 rounded border font-mono-num text-[11px] font-semibold cursor-pointer ${
                      settings.dryRun
                        ? 'border-amber-500 bg-amber-950/60 text-amber-300'
                        : 'border-[#26a69a] bg-[#26a69a]/20 text-[#26a69a]'
                    }`}
                  >
                    {settings.dryRun ? 'DRY-RUN ON' : 'LIVE ORDERS'}
                  </button>
                </div>
              </div>

              {/* Session Orders & Live Angel One Order Book */}
              <div className="rounded border border-[#2a2e39] bg-[#0d111a] overflow-hidden">
                <div className="px-3 py-2 border-b border-[#2a2e39] bg-[#1e222d] flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDrawerTab('SESSION')}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                        drawerTab === 'SESSION'
                          ? 'bg-[#2a2e39] text-white'
                          : 'text-[#787b86] hover:text-[#d1d4dc]'
                      }`}
                    >
                      1-Click Log ({localOrders.length + (status?.recentOrders.length ?? 0)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawerTab('BROKER_BOOK')}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                        drawerTab === 'BROKER_BOOK'
                          ? 'bg-[#2a2e39] text-white'
                          : 'text-[#787b86] hover:text-[#d1d4dc]'
                      }`}
                    >
                      Angel Order Book ({brokerOrders.length})
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={loadingOrders}
                    onClick={() => void refreshOrderBook()}
                    className="h-7 px-2 rounded border border-[#2a2e39] text-[#9598a1] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingOrders ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {drawerTab === 'SESSION' ? (
                  localOrders.length + (status?.recentOrders.length ?? 0) === 0 ? (
                    <div className="p-6 text-center text-[#787b86]">
                      No 1-click ATM orders executed yet this session. Click any{' '}
                      <strong className="text-[#26a69a]">1-Click ATM</strong> button on Gap Board,
                      Positional Breakouts, or inside an ATM Option chart.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#1e222d] max-h-80 overflow-y-auto font-mono-num">
                      {[...localOrders, ...(status?.recentOrders ?? [])].map((o) => (
                        <div key={o.id} className="p-2.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-semibold ${
                                  o.transactionType === 'BUY' ? 'text-[#26a69a]' : 'text-[#ef5350]'
                                }`}
                              >
                                {o.transactionType}
                              </span>
                              <span className="font-semibold text-[#d1d4dc]">
                                {o.tradingsymbol}
                              </span>
                              <span className="text-[#787b86]">
                                {o.lots}L ({o.quantity} qty)
                              </span>
                            </div>
                            <span
                              className={`text-[10.5px] font-semibold ${
                                o.status === 'PLACED'
                                  ? 'text-[#26a69a]'
                                  : o.status === 'DRY_RUN'
                                  ? 'text-amber-300'
                                  : 'text-[#ef5350]'
                              }`}
                            >
                              {o.status}
                              {o.brokerOrderId ? ` #${o.brokerOrderId}` : ''}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[10.5px] text-[#787b86]">
                            <span>
                              {o.timestampIst} IST · {o.productType === 'INTRADAY' ? 'MIS' : 'NRML'} ·{' '}
                              {o.orderType} @ ₹{o.price.toFixed(2)}
                            </span>
                            <span>Token {o.symboltoken || '—'}</span>
                          </div>
                          <div className="text-[10.5px] text-[#9598a1]">{o.message}</div>
                        </div>
                      ))}
                    </div>
                  )
                ) : brokerOrders.length === 0 ? (
                  <div className="p-6 text-center text-[#787b86]">
                    {status?.connected
                      ? 'No orders in your Angel One Order Book today.'
                      : 'Connect Angel One above to view your live broker Order Book.'}
                  </div>
                ) : (
                  <div className="divide-y divide-[#1e222d] max-h-80 overflow-y-auto font-mono-num">
                    {brokerOrders.map((bo) => (
                      <div key={bo.orderid} className="p-2.5 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#d1d4dc]">
                            <span
                              className={
                                bo.transactiontype === 'BUY'
                                  ? 'text-[#26a69a] mr-1.5'
                                  : 'text-[#ef5350] mr-1.5'
                              }
                            >
                              {bo.transactiontype}
                            </span>
                            {bo.tradingsymbol}
                          </span>
                          <span className="text-[10.5px] text-sky-300 uppercase">
                            {bo.orderstatus || bo.status}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10.5px] text-[#787b86]">
                          <span>
                            Qty {bo.quantity} · {bo.producttype} · {bo.ordertype} · Avg ₹
                            {bo.averageprice || bo.price}
                          </span>
                          <span>#{bo.orderid}</span>
                        </div>
                        {bo.text && <div className="text-[10.5px] text-[#9598a1]">{bo.text}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </AngelOneOrderContext.Provider>
  );
};
