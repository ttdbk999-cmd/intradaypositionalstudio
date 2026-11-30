/**
 * Generates a zero-dependency local Node.js bridge script (angel-local-bridge.mjs)
 * that runs strictly on the trader's own laptop (127.0.0.1:3939) so Angel One
 * SmartAPI placeOrder requests originate directly from the trader's registered
 * residential/static IP without needing any cloud IP whitelisting or npm install.
 */
export function buildAngelLocalBridgeScript(): string {
  return `#!/usr/bin/env node
/**
 * Angel One SmartAPI Local IP Bridge (Zero Dependencies — Node.js 18+)
 * Runs strictly on 127.0.0.1:3939 on your own PC so Angel One placeOrder calls
 * originate directly from your registered broadband/static IP.
 *
 * Setup (one time):
 * 1. Put this file in any folder on your laptop (e.g. C:\\AngelBridge\\angel-local-bridge.mjs).
 * 2. Create a file named .env in the SAME folder with your 4 Angel One SmartAPI credentials:
 *      ANGEL_API_KEY=your_api_key
 *      ANGEL_CLIENT_CODE=your_client_code
 *      ANGEL_MPIN=your_mpin
 *      ANGEL_TOTP_SECRET=your_base32_totp_secret
 * 3. Open Command Prompt in that folder and run:
 *      node angel-local-bridge.mjs
 * 4. Keep the window open, then select "Local Laptop Bridge" in the app's Angel One panel.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3939;
const HOST = '127.0.0.1';
const ANGEL_API_BASE = 'https://apiconnect.angelone.in';

// Load local .env (or .env.txt if Windows Notepad added .txt) from the same folder
function loadLocalEnv() {
  const candidates = [path.join(__dirname, '.env'), path.join(__dirname, '.env.txt')];
  const envPath = candidates.find((p) => fs.existsSync(p));
  if (!envPath) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\\r?\\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv();

function getCreds() {
  const apiKey = (process.env.ANGEL_API_KEY || '').trim();
  const clientCode = (process.env.ANGEL_CLIENT_CODE || '').trim();
  const mpin = (process.env.ANGEL_MPIN || '').trim();
  const totpSecret = (process.env.ANGEL_TOTP_SECRET || '').trim();
  const missing = [];
  if (!apiKey) missing.push('ANGEL_API_KEY');
  if (!clientCode) missing.push('ANGEL_CLIENT_CODE');
  if (!mpin) missing.push('ANGEL_MPIN');
  if (!totpSecret) missing.push('ANGEL_TOTP_SECRET');
  return { apiKey, clientCode, mpin, totpSecret, configured: missing.length === 0, missing };
}

function decodeBase32(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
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

function generateTotp(base32Secret) {
  const key = decodeBase32(base32Secret);
  if (key.length === 0) throw new Error('ANGEL_TOTP_SECRET is invalid Base32');
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

function maskCode(c) {
  if (!c) return null;
  if (c.length <= 3) return '***';
  return c.slice(0, 2) + '*'.repeat(Math.max(2, c.length - 4)) + c.slice(-2);
}

let jwtToken = null;
let clientName = null;
let publicIp = null;
const duplicateGuard = new Map();

async function detectPublicIp() {
  if (publicIp) return publicIp;
  try {
    const r = await fetch('https://api.ipify.org?format=json');
    if (r.ok) {
      const j = await r.json();
      if (j && typeof j.ip === 'string' && /^[0-9a-fA-F:.]{7,45}$/.test(j.ip.trim())) {
        publicIp = j.ip.trim();
      }
    }
  } catch {}
  return publicIp;
}

function angelHeaders(apiKey, withAuth) {
  const h = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-UserType': 'USER',
    'X-SourceID': 'WEB',
    'X-ClientLocalIP': '127.0.0.1',
    'X-ClientPublicIP': publicIp || '127.0.0.1',
    'X-MACAddress': '00:00:00:00:00:00',
    'X-PrivateKey': apiKey,
  };
  if (withAuth && jwtToken) h.Authorization = 'Bearer ' + jwtToken;
  return h;
}

async function loginAngel() {
  const creds = getCreds();
  if (!creds.configured) {
    return { ok: false, message: 'Missing in local .env: ' + creds.missing.join(', ') };
  }
  await detectPublicIp();
  const totp = generateTotp(creds.totpSecret);
  const resp = await fetch(ANGEL_API_BASE + '/rest/auth/angelbroking/user/v1/loginByPassword', {
    method: 'POST',
    headers: angelHeaders(creds.apiKey, false),
    body: JSON.stringify({
      clientcode: creds.clientCode,
      password: creds.mpin,
      totp,
    }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.status || !data?.data?.jwtToken) {
    jwtToken = null;
    return { ok: false, message: data?.message || 'Angel One login failed (HTTP ' + resp.status + ')' };
  }
  jwtToken = data.data.jwtToken;
  try {
    const prof = await fetch(ANGEL_API_BASE + '/rest/secure/angelbroking/user/v1/getProfile', {
      headers: angelHeaders(creds.apiKey, true),
    });
    const pj = await prof.json().catch(() => null);
    if (pj?.status && pj?.data?.name) clientName = pj.data.name;
  } catch {}
  return { ok: true, message: 'Connected from local IP ' + (publicIp || 'unknown') };
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    if (u.protocol === 'https:' && (u.hostname.endsWith('.run.app') || u.hostname.endsWith('.google.com'))) {
      return true;
    }
  } catch {}
  return false;
}

function sendJson(req, res, statusCode, payload) {
  const origin = req.headers.origin;
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With',
    Vary: 'Origin',
  };
  if (isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 32768) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (req.method === 'OPTIONS') {
    const headers = {
      'Access-Control-Allow-Private-Network': 'true',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With',
      Vary: 'Origin',
    };
    if (isAllowedOrigin(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
    }
    res.writeHead(204, headers);
    res.end();
    return;
  }

  const url = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && url === '/health') {
    const creds = getCreds();
    await detectPublicIp();
    sendJson(req, res, 200, {
      ok: true,
      configured: creds.configured,
      missingEnvVars: creds.missing,
      connected: Boolean(jwtToken),
      clientCodeMasked: maskCode(creds.clientCode),
      clientName,
      publicIp,
    });
    return;
  }

  // Require custom header on all POST mutations to prevent cross-site form requests
  if (req.method === 'POST' && req.headers['x-requested-with'] !== 'TradePulse-Angel-Bridge') {
    sendJson(req, res, 403, { ok: false, message: 'Missing required X-Requested-With header.' });
    return;
  }

  if (req.method === 'POST' && url === '/connect') {
    const r = await loginAngel();
    sendJson(req, res, r.ok ? 200 : 400, {
      ...r,
      connected: Boolean(jwtToken),
      clientName,
      publicIp,
    });
    return;
  }

  if (req.method === 'POST' && url === '/order') {
    try {
      const body = await readJsonBody(req);
      const tradingsymbol = String(body.tradingsymbol || '').trim().toUpperCase();
      const symboltoken = String(body.symboltoken || '').trim();
      const transactiontype = body.transactiontype === 'SELL' ? 'SELL' : 'BUY';
      const producttype = body.producttype === 'CARRYFORWARD' ? 'CARRYFORWARD' : 'INTRADAY';
      const ordertype = body.ordertype === 'LIMIT' ? 'LIMIT' : 'MARKET';
      const quantity = Math.floor(Number(body.quantity));
      const price = ordertype === 'LIMIT' ? Number(body.price) : 0;

      if (!/^[A-Z0-9&-]{4,35}$/.test(tradingsymbol) || !/^[0-9]{1,12}$/.test(symboltoken)) {
        sendJson(req, res, 400, { ok: false, message: 'Invalid NFO tradingsymbol or symboltoken.' });
        return;
      }
      if (!Number.isFinite(quantity) || quantity < 1 || quantity > 500000) {
        sendJson(req, res, 400, { ok: false, message: 'Invalid order quantity.' });
        return;
      }
      if (ordertype === 'LIMIT' && (!Number.isFinite(price) || price <= 0)) {
        sendJson(req, res, 400, { ok: false, message: 'LIMIT order requires a positive price.' });
        return;
      }

      const guardKey = [tradingsymbol, transactiontype, quantity, producttype].join(':');
      const now = Date.now();
      if (now - (duplicateGuard.get(guardKey) || 0) < 1500) {
        sendJson(req, res, 400, { ok: false, message: 'Duplicate click blocked (wait 1.5s).' });
        return;
      }
      duplicateGuard.set(guardKey, now);

      const creds = getCreds();
      if (!creds.configured) {
        sendJson(req, res, 400, { ok: false, message: 'Missing in local .env: ' + creds.missing.join(', ') });
        return;
      }

      if (!jwtToken) {
        const login = await loginAngel();
        if (!login.ok) {
          sendJson(req, res, 400, { ok: false, message: login.message });
          return;
        }
      }

      const payload = {
        variety: 'NORMAL',
        tradingsymbol,
        symboltoken,
        transactiontype,
        exchange: 'NFO',
        ordertype,
        producttype,
        duration: 'DAY',
        price: ordertype === 'LIMIT' ? String(price) : '0',
        squareoff: '0',
        stoploss: '0',
        quantity: String(quantity),
      };

      const resp = await fetch(ANGEL_API_BASE + '/rest/secure/angelbroking/order/v1/placeOrder', {
        method: 'POST',
        headers: angelHeaders(creds.apiKey, true),
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.status || !data?.data?.orderid) {
        if (data?.errorcode === 'AG8001' || data?.errorcode === 'AB1010' || resp.status === 401) {
          jwtToken = null;
        }
        sendJson(req, res, 400, {
          ok: false,
          message: data?.message || 'Angel One rejected order (HTTP ' + resp.status + ')',
          publicIp,
        });
        return;
      }

      console.log('[PLACED]', transactiontype, quantity, tradingsymbol, 'Order #' + data.data.orderid, 'from IP', publicIp);
      sendJson(req, res, 200, {
        ok: true,
        orderid: data.data.orderid,
        uniqueorderid: data.data.uniqueorderid || null,
        publicIp,
        message: 'Order #' + data.data.orderid + ' placed on Angel One NFO from IP ' + (publicIp || 'local') + ': ' + transactiontype + ' ' + quantity + ' ' + tradingsymbol,
      });
    } catch (err) {
      sendJson(req, res, 500, { ok: false, message: err instanceof Error ? err.message : 'Local bridge error' });
    }
    return;
  }

  sendJson(req, res, 404, { ok: false, message: 'Not found' });
});

server.listen(PORT, HOST, async () => {
  const ip = await detectPublicIp();
  const creds = getCreds();
  console.log('===============================================================');
  console.log(' Angel One SmartAPI Local IP Bridge running on http://' + HOST + ':' + PORT);
  console.log(' Your Outbound Public IP : ' + (ip || 'checking...'));
  console.log(' Local .env Credentials  : ' + (creds.configured ? 'LOADED (' + maskCode(creds.clientCode) + ')' : 'MISSING ' + creds.missing.join(', ')));
  console.log(' Keep this window open while placing 1-click orders in browser.');
  console.log('===============================================================');
});
`;
}

export function buildAngelBridgeBatScript(): string {
  return `@echo off
title Angel One Local IP Bridge (127.0.0.1:3939)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Download LTS from https://nodejs.org/
  pause
  exit /b 1
)

set "BRIDGE_FILE="
for %%F in ("angel-local-bridge*.mjs") do set "BRIDGE_FILE=%%~F"
if "%BRIDGE_FILE%"=="" (
  echo [ERROR] Place angel-local-bridge.mjs in this same folder first!
  pause
  exit /b 1
)

if not exist ".env" if not exist ".env.txt" (
  echo.
  echo First-time Angel One SmartAPI setup (saved locally on your PC only):
  set /p A_KEY=Enter ANGEL_API_KEY: 
  set /p A_CODE=Enter ANGEL_CLIENT_CODE: 
  set /p A_MPIN=Enter ANGEL_MPIN: 
  set /p A_TOTP=Enter ANGEL_TOTP_SECRET: 
  (
    echo ANGEL_API_KEY=%A_KEY%
    echo ANGEL_CLIENT_CODE=%A_CODE%
    echo ANGEL_MPIN=%A_MPIN%
    echo ANGEL_TOTP_SECRET=%A_TOTP%
  ) > .env
  echo Saved .env locally!
  echo.
)

node "%BRIDGE_FILE%"
pause
`;
}

