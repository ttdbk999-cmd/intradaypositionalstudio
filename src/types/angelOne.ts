import type { Side } from './market.js';

export type AngelOrderProductType = 'INTRADAY' | 'CARRYFORWARD';
export type AngelOrderType = 'MARKET' | 'LIMIT';
export type AngelTransactionType = 'BUY' | 'SELL';

export type AngelExecutionRoute = 'SERVER' | 'LOCAL_BRIDGE';

export interface AngelOneClickSettings {
  lots: number;
  productType: AngelOrderProductType;
  orderType: AngelOrderType;
  instantOneClick: boolean;
  dryRun: boolean;
  executionRoute: AngelExecutionRoute;
}

export interface AngelResolvedAtmContract {
  symbol: string;
  side: Side;
  spotLtp: number;
  strike: number;
  tradingsymbol: string;
  symboltoken: string;
  expiry: string;
  lotsize: number;
  exchange: 'NFO';
  liveOptionLtp: number | null;
  source: 'ANGEL_SCRIP_MASTER' | 'ESTIMATED_FALLBACK';
}

export interface AngelOrderRequestPayload {
  symbol: string;
  side: Side;
  transactionType: AngelTransactionType;
  lots: number;
  productType: AngelOrderProductType;
  orderType: AngelOrderType;
  limitPrice?: number;
  strikeOverride?: number;
  dryRun?: boolean;
}

export interface AngelOrderRecord {
  id: string;
  timestampIst: string;
  symbol: string;
  tradingsymbol: string;
  symboltoken: string;
  exchange: 'NFO';
  side: Side;
  transactionType: AngelTransactionType;
  lots: number;
  lotsize: number;
  quantity: number;
  productType: AngelOrderProductType;
  orderType: AngelOrderType;
  price: number;
  spotLtp: number;
  strike: number;
  expiry: string;
  brokerOrderId: string | null;
  uniqueOrderId: string | null;
  status: 'PLACED' | 'DRY_RUN' | 'REJECTED' | 'FAILED';
  message: string;
  mode: 'LIVE' | 'DRY_RUN';
}

export interface AngelBrokerOrderBookItem {
  orderid: string;
  tradingsymbol: string;
  transactiontype: string;
  producttype: string;
  ordertype: string;
  quantity: string;
  price: string;
  averageprice: string;
  orderstatus: string;
  status: string;
  text: string;
  updatetime: string;
}

export interface AngelBrokerStatus {
  configured: boolean;
  missingEnvVars: string[];
  connected: boolean;
  clientCodeMasked: string | null;
  clientName: string | null;
  connectedAtIst: string | null;
  scripMasterLoaded: boolean;
  nfoOptionContractsCount: number;
  scripMasterUpdatedAtIst: string | null;
  serverPublicIp: string | null;
  lastError: string | null;
  recentOrders: AngelOrderRecord[];
}
