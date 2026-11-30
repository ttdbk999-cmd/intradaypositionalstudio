import crypto from 'crypto';
import type {
  AngelBrokerOrderBookItem,
  AngelBrokerStatus,
  AngelOrderProductType,
  AngelOrderRecord,
  AngelOrderRequestPayload,
  AngelOrderType,
  AngelResolvedAtmContract,
  AngelTransactionType,
} from '../types/angelOne.js';
import type { Side } from '../types/market.js';
import { formatIstTime } from './marketEngine.js';

const ANGEL_API_BASE = 'https://apiconnect.angelone.in';
const ANGEL_SCRIP_MASTER_URL =
  'https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json';

const MONTH_INDEX: Record<string, number> = {
  JAN: 0,
  FEB: 1,
  MAR: 2,
  APR: 3,
  MAY: 4,
  JUN: 5,
  JUL: 6,
  AUG: 7,
  SEP: 8,
  OCT: 9,
  NOV: 10,
  DEC: 11,
};

interface AngelScripItem {
  token: string;
  symbol: string;
  name: string;
  expiry: string;
  strikePaise: number;
  strike: number;
  lotsize: number;
  optionType: Side;
  expiryTs: number;
}

function decodeBase32(secret: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = alphabet.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** RFC 6238 6-digit TOTP generator using Node built-in crypto (zero external deps). */
function generateTotp(base32Secret: string, stepSec = 30): string {
  const key = decodeBase32(base32Secret);
  if (key.length === 0) {
    throw new Error('ANGEL_TOTP_SECRET is invalid Base32.');
  }
  const counter = Math.floor(Date.now() / 1000 / stepSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

function parseAngelExpiryTs(expiry: string): number {
  // Format from Angel One Scrip Master: e.g. "27NOV2026" or "26NOV2026"
  const m = expiry.trim().toUpperCase().match(/^(\d{2})([A-Z]{3})(\d{4})$/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const day = Number(m[1]);
  const mon = MONTH_INDEX[m[2]];
  const year = Number(m[3]);
  if (mon === undefined) return Number.MAX_SAFE_INTEGER;
  // Treat expiry as end of NSE trading day (15:30 IST = 10:00 UTC)
  return Date.UTC(year, mon, day, 10, 0, 0);
}

function maskClientCode(code: string | null): string | null {
  if (!code) return null;
  const trimmed = code.trim();
  if (trimmed.length <= 3) return '***';
  return `${trimmed.slice(0, 2)}${'*'.repeat(Math.max(2, trimmed.length - 4))}${trimmed.slice(-2)}`;
}

function getEnvCredentials() {
  const apiKey = (process.env.ANGEL_API_KEY ?? '').trim();
  const clientCode = (process.env.ANGEL_CLIENT_CODE ?? '').trim();
  const mpin = (process.env.ANGEL_MPIN ?? '').trim();
  const totpSecret = (process.env.ANGEL_TOTP_SECRET ?? '').trim();

  const missing: string[] = [];
  if (!apiKey) missing.push('ANGEL_API_KEY');
  if (!clientCode) missing.push('ANGEL_CLIENT_CODE');
  if (!mpin) missing.push('ANGEL_MPIN');
  if (!totpSecret) missing.push('ANGEL_TOTP_SECRET');

  return {
    apiKey,
    clientCode,
    mpin,
    totpSecret,
    configured: missing.length === 0,
    missing,
  };
}

class AngelOneBrokerService {
  private jwtToken: string | null = null;
  private refreshToken: string | null = null;
  private clientName: string | null = null;
  private connectedAtIst: string | null = null;
  private lastError: string | null = null;

  private nfoOptionsByUnderlying = new Map<string, AngelScripItem[]>();
  private nfoOptionContractsCount = 0;
  private scripMasterLoadedAtMs = 0;
  private scripMasterUpdatedAtIst: string | null = null;
  private scripMasterLoadPromise: Promise<void> | null = null;

  private recentOrders: AngelOrderRecord[] = [];
  private recentOrderGuard = new Map<string, number>();
  private serverPublicIp: string | null = null;
  private publicIpPromise: Promise<string | null> | null = null;

  public async detectServerPublicIp(): Promise<string | null> {
    if (this.serverPublicIp) return this.serverPublicIp;
    if (this.publicIpPromise) return this.publicIpPromise;
    this.publicIpPromise = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const resp = await fetch('https://api.ipify.org?format=json', {
          signal: controller.signal,
        });
        if (resp.ok) {
          const json = (await resp.json().catch(() => null)) as { ip?: string } | null;
          const ip = (json?.ip ?? '').trim();
          if (/^[0-9a-fA-F:.]{7,45}$/.test(ip)) {
            this.serverPublicIp = ip;
            return ip;
          }
        }
      } catch {
        // Fallback silently
      } finally {
        clearTimeout(timeout);
        this.publicIpPromise = null;
      }
      return this.serverPublicIp;
    })();
    return this.publicIpPromise;
  }

  private buildHeaders(apiKey: string, includeAuth = false): Record<string, string> {
    const publicIp = this.serverPublicIp || '127.0.0.1';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-UserType': 'USER',
      'X-SourceID': 'WEB',
      'X-ClientLocalIP': '127.0.0.1',
      'X-ClientPublicIP': publicIp,
      'X-MACAddress': '00:00:00:00:00:00',
      'X-PrivateKey': apiKey,
    };
    if (includeAuth && this.jwtToken) {
      headers.Authorization = `Bearer ${this.jwtToken}`;
    }
    return headers;
  }

  public getStatus(): AngelBrokerStatus {
    const creds = getEnvCredentials();
    return {
      configured: creds.configured,
      missingEnvVars: creds.missing,
      connected: Boolean(this.jwtToken),
      clientCodeMasked: creds.clientCode ? maskClientCode(creds.clientCode) : null,
      clientName: this.clientName,
      connectedAtIst: this.connectedAtIst,
      scripMasterLoaded: this.nfoOptionContractsCount > 0,
      nfoOptionContractsCount: this.nfoOptionContractsCount,
      scripMasterUpdatedAtIst: this.scripMasterUpdatedAtIst,
      serverPublicIp: this.serverPublicIp,
      lastError: this.lastError,
      recentOrders: this.recentOrders.slice(0, 40),
    };
  }

  public disconnect(): AngelBrokerStatus {
    this.jwtToken = null;
    this.refreshToken = null;
    this.clientName = null;
    this.connectedAtIst = null;
    this.lastError = null;
    return this.getStatus();
  }

  public async connect(): Promise<{ ok: boolean; message: string; status: AngelBrokerStatus }> {
    const creds = getEnvCredentials();
    if (!creds.configured) {
      const msg = `Missing server environment secrets: ${creds.missing.join(', ')}. Add them in Settings -> Secrets (or local .env) and restart.`;
      this.lastError = msg;
      return { ok: false, message: msg, status: this.getStatus() };
    }

    try {
      await this.detectServerPublicIp();
      const totp = generateTotp(creds.totpSecret);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const resp = await fetch(
          `${ANGEL_API_BASE}/rest/auth/angelbroking/user/v1/loginByPassword`,
          {
            method: 'POST',
            headers: this.buildHeaders(creds.apiKey, false),
            body: JSON.stringify({
              clientcode: creds.clientCode,
              password: creds.mpin,
              totp,
            }),
            signal: controller.signal,
          }
        );

        const data = (await resp.json().catch(() => null)) as {
          status?: boolean;
          message?: string;
          errorcode?: string;
          data?: { jwtToken?: string; refreshToken?: string };
        } | null;

        if (!resp.ok || !data?.status || !data.data?.jwtToken) {
          const errMsg =
            data?.message ||
            `Angel One authentication failed (HTTP ${resp.status}). Verify client code, MPIN, and TOTP secret.`;
          this.jwtToken = null;
          this.lastError = errMsg;
          return { ok: false, message: errMsg, status: this.getStatus() };
        }

        this.jwtToken = data.data.jwtToken;
        this.refreshToken = data.data.refreshToken ?? null;
        this.connectedAtIst = formatIstTime();
        this.lastError = null;

        // Best-effort profile lookup + Scrip Master warm-up in parallel
        await Promise.allSettled([
          this.fetchProfileName(creds.apiKey),
          this.ensureScripMasterLoaded(false),
        ]);

        return {
          ok: true,
          message: `Connected to Angel One SmartAPI (${maskClientCode(creds.clientCode)}).`,
          status: this.getStatus(),
        };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Angel One SmartAPI login timed out.'
          : err instanceof Error
          ? err.message
          : 'Failed to reach Angel One SmartAPI.';
      this.lastError = msg;
      return { ok: false, message: msg, status: this.getStatus() };
    }
  }

  private async fetchProfileName(apiKey: string): Promise<void> {
    if (!this.jwtToken) return;
    try {
      const resp = await fetch(
        `${ANGEL_API_BASE}/rest/secure/angelbroking/user/v1/getProfile`,
        {
          method: 'GET',
          headers: this.buildHeaders(apiKey, true),
        }
      );
      if (!resp.ok) return;
      const json = (await resp.json().catch(() => null)) as {
        status?: boolean;
        data?: { name?: string };
      } | null;
      if (json?.status && json.data?.name) {
        this.clientName = json.data.name;
      }
    } catch {
      // Non-critical
    }
  }

  public async ensureScripMasterLoaded(force = false): Promise<void> {
    const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
    if (
      !force &&
      this.nfoOptionContractsCount > 0 &&
      Date.now() - this.scripMasterLoadedAtMs < SIX_HOURS_MS
    ) {
      return;
    }
    if (this.scripMasterLoadPromise) {
      return this.scripMasterLoadPromise;
    }

    this.scripMasterLoadPromise = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 18000);
      try {
        const resp = await fetch(ANGEL_SCRIP_MASTER_URL, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!resp.ok) {
          throw new Error(`Scrip Master HTTP ${resp.status}`);
        }
        const raw = (await resp.json()) as Array<{
          token?: string;
          symbol?: string;
          name?: string;
          expiry?: string;
          strike?: string;
          lotsize?: string;
          instrumenttype?: string;
          exch_seg?: string;
        }>;

        const map = new Map<string, AngelScripItem[]>();
        let count = 0;
        const nowMs = Date.now() - 4 * 3600 * 1000;

        for (let i = 0; i < raw.length; i++) {
          const row = raw[i];
          if (row.exch_seg !== 'NFO') continue;
          if (row.instrumenttype !== 'OPTSTK' && row.instrumenttype !== 'OPTIDX') continue;
          const sym = (row.symbol ?? '').trim().toUpperCase();
          const name = (row.name ?? '').trim().toUpperCase();
          const token = (row.token ?? '').trim();
          const expiry = (row.expiry ?? '').trim().toUpperCase();
          if (!sym || !name || !token || !expiry) continue;

          const optionType: Side | null = sym.endsWith('CE')
            ? 'CE'
            : sym.endsWith('PE')
            ? 'PE'
            : null;
          if (!optionType) continue;

          const expiryTs = parseAngelExpiryTs(expiry);
          if (expiryTs < nowMs) continue;

          const strikePaise = Number(row.strike ?? 0);
          if (!Number.isFinite(strikePaise) || strikePaise <= 0) continue;
          const strike = Number((strikePaise / 100).toFixed(2));
          const lotsize = Math.max(1, Math.round(Number(row.lotsize ?? 1)));

          let list = map.get(name);
          if (!list) {
            list = [];
            map.set(name, list);
          }
          list.push({
            token,
            symbol: sym,
            name,
            expiry,
            strikePaise,
            strike,
            lotsize,
            optionType,
            expiryTs,
          });
          count++;
        }

        if (count > 0) {
          this.nfoOptionsByUnderlying = map;
          this.nfoOptionContractsCount = count;
          this.scripMasterLoadedAtMs = Date.now();
          this.scripMasterUpdatedAtIst = formatIstTime();
        }
      } catch (err) {
        console.warn(
          '[ANGEL SCRIP MASTER] Refresh failed:',
          err instanceof Error ? err.message : String(err)
        );
      } finally {
        clearTimeout(timeout);
        this.scripMasterLoadPromise = null;
      }
    })();

    return this.scripMasterLoadPromise;
  }

  private async fetchLiveOptionLtp(
    tradingsymbol: string,
    symboltoken: string
  ): Promise<number | null> {
    const creds = getEnvCredentials();
    if (!this.jwtToken || !creds.apiKey || !symboltoken) return null;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const resp = await fetch(
          `${ANGEL_API_BASE}/rest/secure/angelbroking/order/v1/getLtpData`,
          {
            method: 'POST',
            headers: this.buildHeaders(creds.apiKey, true),
            body: JSON.stringify({
              exchange: 'NFO',
              tradingsymbol,
              symboltoken,
            }),
            signal: controller.signal,
          }
        );
        if (!resp.ok) return null;
        const json = (await resp.json().catch(() => null)) as {
          status?: boolean;
          data?: { ltp?: number };
        } | null;
        const ltp = Number(json?.data?.ltp);
        return Number.isFinite(ltp) && ltp > 0 ? ltp : null;
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      return null;
    }
  }

  public async resolveAtmContract(params: {
    symbol: string;
    side: Side;
    spotLtp: number;
    fallbackStrike: number;
    fallbackLotSize: number;
    fallbackTradingSymbol: string;
    strikeOverride?: number;
  }): Promise<AngelResolvedAtmContract> {
    const cleanSymbol = params.symbol.trim().toUpperCase();
    await this.ensureScripMasterLoaded(false);

    const targetPrice =
      params.strikeOverride && Number.isFinite(params.strikeOverride) && params.strikeOverride > 0
        ? params.strikeOverride
        : params.spotLtp;

    const candidates = (this.nfoOptionsByUnderlying.get(cleanSymbol) ?? []).filter(
      (c) => c.optionType === params.side
    );

    if (candidates.length > 0) {
      // Pick the nearest active expiry first
      let minExpiryTs = Number.MAX_SAFE_INTEGER;
      for (const c of candidates) {
        if (c.expiryTs < minExpiryTs) minExpiryTs = c.expiryTs;
      }
      const nearestExpiryContracts = candidates.filter((c) => c.expiryTs === minExpiryTs);

      // Find exact ATM strike (minimum absolute distance from targetPrice / spotLtp)
      let best = nearestExpiryContracts[0];
      let bestDist = Math.abs(best.strike - targetPrice);
      for (let i = 1; i < nearestExpiryContracts.length; i++) {
        const c = nearestExpiryContracts[i];
        const d = Math.abs(c.strike - targetPrice);
        if (d < bestDist) {
          best = c;
          bestDist = d;
        }
      }

      const liveOptionLtp = await this.fetchLiveOptionLtp(best.symbol, best.token);
      return {
        symbol: cleanSymbol,
        side: params.side,
        spotLtp: params.spotLtp,
        strike: best.strike,
        tradingsymbol: best.symbol,
        symboltoken: best.token,
        expiry: best.expiry,
        lotsize: best.lotsize,
        exchange: 'NFO',
        liveOptionLtp,
        source: 'ANGEL_SCRIP_MASTER',
      };
    }

    // Fallback when Angel Scrip Master is temporarily unavailable
    return {
      symbol: cleanSymbol,
      side: params.side,
      spotLtp: params.spotLtp,
      strike: params.strikeOverride && params.strikeOverride > 0 ? params.strikeOverride : params.fallbackStrike,
      tradingsymbol: params.fallbackTradingSymbol,
      symboltoken: '',
      expiry: 'NEAREST',
      lotsize: params.fallbackLotSize,
      exchange: 'NFO',
      liveOptionLtp: null,
      source: 'ESTIMATED_FALLBACK',
    };
  }

  public async placeOneClickAtmOrder(
    input: AngelOrderRequestPayload,
    stockContext: {
      spotLtp: number;
      isLiveSynced: boolean;
      fallbackStrike: number;
      fallbackLotSize: number;
      fallbackTradingSymbol: string;
      estimatedOptionLtp: number;
    }
  ): Promise<{ ok: boolean; order: AngelOrderRecord; contract: AngelResolvedAtmContract }> {
    const symbol = input.symbol.trim().toUpperCase();
    const side: Side = input.side === 'PE' ? 'PE' : 'CE';
    const transactionType: AngelTransactionType =
      input.transactionType === 'SELL' ? 'SELL' : 'BUY';
    const productType: AngelOrderProductType =
      input.productType === 'CARRYFORWARD' ? 'CARRYFORWARD' : 'INTRADAY';
    const orderType: AngelOrderType = input.orderType === 'LIMIT' ? 'LIMIT' : 'MARKET';
    const lots = Math.max(1, Math.min(100, Math.floor(Number(input.lots) || 1)));
    const dryRun = Boolean(input.dryRun);

    if (!dryRun && !stockContext.isLiveSynced) {
      throw new Error(
        `Live NSE price for ${symbol} is still loading (simulated seed price). Wait 2–3 seconds for green real prices before placing a live ATM order.`
      );
    }

    await this.detectServerPublicIp();

    // Duplicate rapid-click guard (1.5s window per contract+direction)
    const guardKey = `${symbol}:${side}:${transactionType}:${lots}:${productType}:${dryRun ? 'D' : 'L'}`;
    const lastFired = this.recentOrderGuard.get(guardKey) ?? 0;
    const nowMs = Date.now();
    if (nowMs - lastFired < 1500) {
      throw new Error('Duplicate order click blocked (wait 1.5s before sending the exact same ATM order again).');
    }
    this.recentOrderGuard.set(guardKey, nowMs);

    const contract = await this.resolveAtmContract({
      symbol,
      side,
      spotLtp: stockContext.spotLtp,
      fallbackStrike: stockContext.fallbackStrike,
      fallbackLotSize: stockContext.fallbackLotSize,
      fallbackTradingSymbol: stockContext.fallbackTradingSymbol,
      strikeOverride: input.strikeOverride,
    });

    const quantity = lots * contract.lotsize;
    const refPrice = contract.liveOptionLtp ?? stockContext.estimatedOptionLtp;
    const price =
      orderType === 'LIMIT'
        ? Number((input.limitPrice && input.limitPrice > 0 ? input.limitPrice : refPrice).toFixed(2))
        : 0;

    if (orderType === 'LIMIT' && (!Number.isFinite(price) || price <= 0)) {
      throw new Error('LIMIT order requires a valid positive limit price.');
    }

    const baseRecord: AngelOrderRecord = {
      id: `AO-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      timestampIst: formatIstTime(),
      symbol,
      tradingsymbol: contract.tradingsymbol,
      symboltoken: contract.symboltoken,
      exchange: 'NFO',
      side,
      transactionType,
      lots,
      lotsize: contract.lotsize,
      quantity,
      productType,
      orderType,
      price: orderType === 'LIMIT' ? price : refPrice,
      spotLtp: stockContext.spotLtp,
      strike: contract.strike,
      expiry: contract.expiry,
      brokerOrderId: null,
      uniqueOrderId: null,
      status: 'DRY_RUN',
      message: '',
      mode: dryRun ? 'DRY_RUN' : 'LIVE',
    };

    if (dryRun) {
      baseRecord.status = 'DRY_RUN';
      baseRecord.message = `Dry-Run Verified: ${transactionType} ${lots} lot (${quantity} qty) ${contract.tradingsymbol} @ ${
        orderType === 'MARKET' ? 'MARKET' : `LIMIT ₹${price}`
      } (${productType === 'INTRADAY' ? 'MIS' : 'NRML'}). Switch off Dry-Run to send live to Angel One.`;
      this.recentOrders.unshift(baseRecord);
      if (this.recentOrders.length > 80) this.recentOrders.length = 80;
      return { ok: true, order: baseRecord, contract };
    }

    // Live Angel One SmartAPI execution
    const creds = getEnvCredentials();
    if (!creds.configured) {
      baseRecord.status = 'REJECTED';
      baseRecord.message = `Angel One not configured on server (missing ${creds.missing.join(', ')}). Set credentials in Secrets or enable Dry-Run to test.`;
      this.recentOrders.unshift(baseRecord);
      return { ok: false, order: baseRecord, contract };
    }

    if (!this.jwtToken) {
      const login = await this.connect();
      if (!login.ok) {
        baseRecord.status = 'FAILED';
        baseRecord.message = login.message;
        this.recentOrders.unshift(baseRecord);
        return { ok: false, order: baseRecord, contract };
      }
    }

    if (!contract.symboltoken) {
      // Retry Scrip Master once before rejecting
      await this.ensureScripMasterLoaded(true);
      const retryContract = await this.resolveAtmContract({
        symbol,
        side,
        spotLtp: stockContext.spotLtp,
        fallbackStrike: stockContext.fallbackStrike,
        fallbackLotSize: stockContext.fallbackLotSize,
        fallbackTradingSymbol: stockContext.fallbackTradingSymbol,
        strikeOverride: input.strikeOverride,
      });
      if (!retryContract.symboltoken) {
        baseRecord.status = 'REJECTED';
        baseRecord.message = `Could not resolve official Angel One NFO symboltoken for ${symbol} ${side} ATM strike. Order was NOT sent.`;
        this.recentOrders.unshift(baseRecord);
        return { ok: false, order: baseRecord, contract: retryContract };
      }
      contract.symboltoken = retryContract.symboltoken;
      contract.tradingsymbol = retryContract.tradingsymbol;
      contract.lotsize = retryContract.lotsize;
      contract.expiry = retryContract.expiry;
      baseRecord.symboltoken = retryContract.symboltoken;
      baseRecord.tradingsymbol = retryContract.tradingsymbol;
      baseRecord.lotsize = retryContract.lotsize;
      baseRecord.quantity = lots * retryContract.lotsize;
      baseRecord.expiry = retryContract.expiry;
    }

    const smartApiPayload = {
      variety: 'NORMAL',
      tradingsymbol: contract.tradingsymbol,
      symboltoken: contract.symboltoken,
      transactiontype: transactionType,
      exchange: 'NFO',
      ordertype: orderType,
      producttype: productType,
      duration: 'DAY',
      price: orderType === 'LIMIT' ? String(price) : '0',
      squareoff: '0',
      stoploss: '0',
      quantity: String(lots * contract.lotsize),
    };

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const resp = await fetch(
          `${ANGEL_API_BASE}/rest/secure/angelbroking/order/v1/placeOrder`,
          {
            method: 'POST',
            headers: this.buildHeaders(creds.apiKey, true),
            body: JSON.stringify(smartApiPayload),
            signal: controller.signal,
          }
        );

        const data = (await resp.json().catch(() => null)) as {
          status?: boolean;
          message?: string;
          errorcode?: string;
          data?: { orderid?: string; uniqueorderid?: string };
        } | null;

        if (!resp.ok || !data?.status || !data.data?.orderid) {
          // If session expired (AG8001/AB1010), clear token so next click re-authenticates cleanly
          if (data?.errorcode === 'AG8001' || data?.errorcode === 'AB1010' || resp.status === 401) {
            this.jwtToken = null;
          }
          baseRecord.status = 'REJECTED';
          baseRecord.message =
            data?.message || `Angel One rejected order (HTTP ${resp.status}).`;
          this.lastError = baseRecord.message;
          this.recentOrders.unshift(baseRecord);
          return { ok: false, order: baseRecord, contract };
        }

        baseRecord.status = 'PLACED';
        baseRecord.brokerOrderId = data.data.orderid;
        baseRecord.uniqueOrderId = data.data.uniqueorderid ?? null;
        baseRecord.message = `Order #${data.data.orderid} placed on Angel One NFO: ${transactionType} ${lots} lot (${baseRecord.quantity} qty) ${contract.tradingsymbol}.`;
        this.lastError = null;
        this.recentOrders.unshift(baseRecord);
        if (this.recentOrders.length > 80) this.recentOrders.length = 80;
        return { ok: true, order: baseRecord, contract };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      baseRecord.status = 'FAILED';
      baseRecord.message =
        err instanceof Error && err.name === 'AbortError'
          ? 'Angel One placeOrder request timed out — verify your Angel One Order Book before retrying.'
          : err instanceof Error
          ? err.message
          : 'Network error contacting Angel One SmartAPI.';
      this.lastError = baseRecord.message;
      this.recentOrders.unshift(baseRecord);
      return { ok: false, order: baseRecord, contract };
    }
  }

  public async getBrokerOrderBook(): Promise<{
    ok: boolean;
    orders: AngelBrokerOrderBookItem[];
    message?: string;
  }> {
    const creds = getEnvCredentials();
    if (!this.jwtToken || !creds.apiKey) {
      return { ok: false, orders: [], message: 'Not connected to Angel One SmartAPI.' };
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const resp = await fetch(
          `${ANGEL_API_BASE}/rest/secure/angelbroking/order/v1/getOrderBook`,
          {
            method: 'GET',
            headers: this.buildHeaders(creds.apiKey, true),
            signal: controller.signal,
          }
        );
        const json = (await resp.json().catch(() => null)) as {
          status?: boolean;
          message?: string;
          data?: AngelBrokerOrderBookItem[];
        } | null;
        if (!resp.ok || !json?.status) {
          return {
            ok: false,
            orders: [],
            message: json?.message || `Failed to load order book (HTTP ${resp.status}).`,
          };
        }
        return { ok: true, orders: Array.isArray(json.data) ? json.data : [] };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      return {
        ok: false,
        orders: [],
        message: err instanceof Error ? err.message : 'Unable to reach Angel One Order Book.',
      };
    }
  }
}

export const angelOneBroker = new AngelOneBrokerService();
