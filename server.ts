import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildAngelBridgeBatScript,
  buildAngelLocalBridgeScript,
} from './src/engine/angelLocalBridgeTemplate.js';
import { angelOneBroker } from './src/engine/angelOneBroker.js';
import { marketEngine } from './src/engine/marketEngine.js';
import { w1w4Recorder } from './src/engine/w1w4Recorder.js';
import { weeklyArchiveRecorder } from './src/engine/weeklyArchiveRecorder.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, universeCount: marketEngine.getSnapshot().universeCount });
  });

  // Full 212+ F&O universe snapshot
  app.get('/api/market/snapshot', (_req, res) => {
    res.json(marketEngine.getSnapshot());
  });

  // Detailed candles, DARK/LIGHT levels, EMA & RSI series for a single stock
  app.get('/api/market/stock/:symbol', async (req, res) => {
    if (req.query.live === '1') {
      await marketEngine.refreshSingleStockLive(req.params.symbol);
    }
    const detail = marketEngine.getStockDetail(req.params.symbol);
    if (!detail) {
      res.status(404).json({ error: `Symbol ${req.params.symbol} not found in universe` });
      return;
    }
    res.json(detail);
  });

  // Batch ATM Option-Only mini charts + projected ZGL Option Levels (never stock cash bars)
  app.get('/api/market/option-charts', (req, res) => {
    const rawSyms = String(req.query.symbols ?? '');
    const symbols = rawSyms
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const rawTf = String(req.query.tf ?? '1h');
    const tf: '5m' | '15m' | '1h' | '1D' =
      rawTf === '5m' || rawTf === '15m' || rawTf === '1h' || rawTf === '1D' ? rawTf : '1h';
    res.json(marketEngine.getOptionMiniCharts(symbols, tf));
  });

  // Real-time Server-Sent Events stream
  const sseClients = new Set<express.Response>();
  const broadcastSnapshot = (snap: ReturnType<typeof marketEngine.getSnapshot>) => {
    if (sseClients.size === 0) return;
    const payload = `data: ${JSON.stringify(snap)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  app.get('/api/market/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    sseClients.add(res);
    try {
      res.write(`data: ${JSON.stringify(marketEngine.getSnapshot())}\n\n`);
    } catch {
      sseClients.delete(res);
    }

    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  // Dynamic F&O Universe management: Add stock
  app.post('/api/universe/add', (req, res) => {
    const { symbol, lotSize, tier, sector, basePrice } = req.body ?? {};
    const result = marketEngine.addDynamicStock({
      symbol: String(symbol || ''),
      lotSize: lotSize ? Number(lotSize) : undefined,
      tier,
      sector,
      basePrice: basePrice ? Number(basePrice) : undefined,
    });
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    const snap = marketEngine.getSnapshot();
    broadcastSnapshot(snap);
    res.json({ ...result, snapshot: snap });
  });

  // Dynamic F&O Universe management: Remove stock
  app.delete('/api/universe/:symbol', (req, res) => {
    const removed = marketEngine.removeStock(req.params.symbol);
    if (!removed) {
      res.status(404).json({ ok: false, message: 'Symbol not found' });
      return;
    }
    const snap = marketEngine.getSnapshot();
    broadcastSnapshot(snap);
    res.json({ ok: true, snapshot: snap });
  });

  // Market controls (Pause/Resume, Special-Session N/A RVOL mode, Mark Alerts Read — Burst is blocked)
  app.post('/api/market/control', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.triggerBurst) {
      res.status(403).json({
        error: 'Simulated Burst injection is disabled to protect real NSE price integrity.',
      });
      return;
    }
    const rawStrict =
      body.strictAlertConfig && typeof body.strictAlertConfig === 'object'
        ? (body.strictAlertConfig as Record<string, unknown>)
        : null;
    const strictAlertConfig = rawStrict
      ? {
          minRvol: typeof rawStrict.minRvol === 'number' ? rawStrict.minRvol : undefined,
          minCashShares:
            typeof rawStrict.minCashShares === 'number' ? rawStrict.minCashShares : undefined,
          triggerMode:
            rawStrict.triggerMode === 'EITHER_OR_BOTH' ||
            rawStrict.triggerMode === 'BOTH_ONLY' ||
            rawStrict.triggerMode === 'M5_ONLY' ||
            rawStrict.triggerMode === 'M1_ONLY'
              ? (rawStrict.triggerMode as 'EITHER_OR_BOTH' | 'BOTH_ONLY' | 'M5_ONLY' | 'M1_ONLY')
              : undefined,
        }
      : undefined;

    const snap = marketEngine.setControls({
      isLiveRunning: typeof body.isLiveRunning === 'boolean' ? body.isLiveRunning : undefined,
      specialSessionNaRvol:
        typeof body.specialSessionNaRvol === 'boolean' ? body.specialSessionNaRvol : undefined,
      markAllAlertsRead: Boolean(body.markAllAlertsRead),
      strictAlertConfig,
    });
    broadcastSnapshot(snap);
    res.json(snap);
  });

  // Optional live NSE (.NS) quote sync
  app.post('/api/universe/sync-nse', async (_req, res) => {
    const pushSnap = (s: ReturnType<typeof marketEngine.getSnapshot>) => {
      w1w4Recorder.recordSnapshot(s);
      weeklyArchiveRecorder.recordSnapshot(s);
      broadcastSnapshot(s);
    };
    const result = await marketEngine.syncLiveNseBatchQuotes(true, pushSnap);
    const snap = marketEngine.getSnapshot();
    pushSnap(snap);
    res.json({ ...result, snapshot: snap });
  });

  // Read-only project source bundle for Google Drive archival (strictly excludes secrets/build artifacts)
  app.get('/api/backup/project-bundle', (_req, res) => {
    try {
      const rootFiles = [
        'package.json',
        'index.html',
        'server.ts',
        'tsconfig.json',
        'vite.config.ts',
        'metadata.json',
        '.env.example',
      ];
      const files: Record<string, string> = {};
      for (const rel of rootFiles) {
        const abs = path.join(__dirname, rel);
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          files[rel] = fs.readFileSync(abs, 'utf8');
        }
      }
      const walkSrc = (dirAbs: string, relBase: string) => {
        if (!fs.existsSync(dirAbs)) return;
        for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
          if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
          const childAbs = path.join(dirAbs, entry.name);
          const childRel = `${relBase}/${entry.name}`;
          if (entry.isDirectory()) {
            walkSrc(childAbs, childRel);
          } else if (entry.isFile() && /\.(ts|tsx|css|json|html|md)$/i.test(entry.name)) {
            files[childRel] = fs.readFileSync(childAbs, 'utf8');
          }
        }
      };
      walkSrc(path.join(__dirname, 'src'), 'src');
      const istNow = new Date(Date.now() + 19800 * 1000).toISOString().replace('T', ' ').slice(0, 19);
      res.json({
        app: 'NSE F&O Gapboard & Level Guy Terminal',
        exportedAtIst: `${istNow} IST`,
        fileCount: Object.keys(files).length,
        instructions:
          'To restore locally: recreate these files in a folder, run `npm install`, then `npm run dev` and open http://localhost:3000.',
        files,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build source backup' });
    }
  });

  app.post('/api/market/positional-backtest', (req, res) => {
    try {
      const result = marketEngine.runPositionalBacktest(req.body ?? {});
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to run positional backtest',
      });
    }
  });

  app.post('/api/market/strategy-suggestions', (req, res) => {
    try {
      const result = marketEngine.runStrategySuggestionsBenchmark(req.body ?? {});
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to run strategy benchmark',
      });
    }
  });

  // Pre-Breakout Swing Coil Watchlist (4/4 READY + 3/4 Pullback Coils, CE & PE, Live Triggers & 120-Session Funnel)
  app.get('/api/market/swing-coil', (_req, res) => {
    try {
      res.json(marketEngine.getSwingCoilWatchlist());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to compute swing coil watchlist',
      });
    }
  });

  app.get('/api/market/swing-coil/export', (req, res) => {
    try {
      const rawScope = typeof req.query.scope === 'string' ? req.query.scope : 'today';
      const scope: 'today' | 'tomorrow' = rawScope === 'tomorrow' ? 'tomorrow' : 'today';
      const { filename, csv } = marketEngine.exportSwingCoilCsv(scope);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export swing coil CSV',
      });
    }
  });

  // Multi-Horizon Real Breakout Days & 52-Week High/Low Proximity Workspace (full 2Y daily bars)
  app.get('/api/market/breakout-horizons', (_req, res) => {
    try {
      res.json(marketEngine.getBreakoutHorizonWorkspace());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to compute breakout horizons',
      });
    }
  });

  app.get('/api/market/breakout-horizons/csv', (_req, res) => {
    try {
      const { filename, csv } = marketEngine.exportBreakoutHorizonCsv();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export breakout horizons CSV',
      });
    }
  });

  // Standalone 3VOL (Three Volume Indicators | Clean): Time RVOL + Classic veryfid RVOL + Flux SuperTrend KDE
  const parseThreeVolQuery = (q: Record<string, unknown>) => {
    const rawTf = typeof q.tf === 'string' ? q.tf : '15m';
    const timeframe: '5m' | '15m' | '1h' | '1D' =
      rawTf === '5m' || rawTf === '15m' || rawTf === '1h' || rawTf === '1D' ? rawTf : '15m';
    const timeMode: 'Cumulative' | 'Regular' = q.timeMode === 'Regular' ? 'Regular' : 'Cumulative';
    const timeLength = Math.max(1, Math.min(30, Number(q.timeLength ?? 10) || 10));
    const avgLength = Math.max(5, Math.min(100, Number(q.avgLength ?? 30) || 30));
    const kdeThresholdPct = Math.max(0, Math.min(100, Number(q.kdeThreshold ?? 70) || 70));
    const thresholdEnabled = q.thresholdEnabled === '1' || q.thresholdEnabled === 'true';
    const adjustRealtime = q.adjustRealtime !== '0' && q.adjustRealtime !== 'false';
    return {
      timeframe,
      timeMode,
      timeLength,
      avgLength,
      kdeThresholdPct,
      thresholdEnabled,
      adjustRealtime,
    };
  };

  app.get('/api/market/three-vol', (req, res) => {
    try {
      const cfg = parseThreeVolQuery(req.query as Record<string, unknown>);
      res.json(marketEngine.getThreeVolScan(cfg));
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to compute 3VOL scan',
      });
    }
  });

  app.get('/api/market/three-vol/series/:symbol', (req, res) => {
    try {
      const cfg = parseThreeVolQuery(req.query as Record<string, unknown>);
      const result = marketEngine.getThreeVolSeries(req.params.symbol, cfg);
      if (!result) {
        res.status(404).json({ error: `Symbol ${req.params.symbol} not found` });
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to compute 3VOL series',
      });
    }
  });

  app.get('/api/market/three-vol/export', (req, res) => {
    try {
      const cfg = parseThreeVolQuery(req.query as Record<string, unknown>);
      const { filename, csv } = marketEngine.exportThreeVolCsv(cfg);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export 3VOL CSV',
      });
    }
  });

  // W1–W4 Daily Record endpoints (persisted per day to disk, survives restarts, Excel CSV & HTML Daily Report)
  app.get('/api/w1w4-records/days', (_req, res) => {
    res.json(w1w4Recorder.getDaysList(marketEngine.getSnapshot()));
  });

  app.get('/api/w1w4-records/all', (_req, res) => {
    res.json(w1w4Recorder.getAllDaysResponse(marketEngine.getSnapshot()));
  });

  app.get('/api/w1w4-records/live-timing', (_req, res) => {
    res.json(w1w4Recorder.getLiveTimingResponse(marketEngine.getSnapshot()));
  });

  app.get('/api/w1w4-records/daily-report', (req, res) => {
    const dateParam = typeof req.query.date === 'string' ? req.query.date : undefined;
    const { filename, html } = w1w4Recorder.exportDailyReportHtml(
      dateParam,
      marketEngine.getSnapshot()
    );
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(html);
  });

  app.get('/api/w1w4-records/daily-summary', (req, res) => {
    const dateParam = typeof req.query.date === 'string' ? req.query.date : undefined;
    const { filename, summary } = w1w4Recorder.exportDailySummaryJson(
      dateParam,
      marketEngine.getSnapshot()
    );
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(summary, null, 2));
  });

  app.get('/api/w1w4-records', (req, res) => {
    const dateParam = typeof req.query.date === 'string' ? req.query.date : undefined;
    res.json(w1w4Recorder.getDayResponse(dateParam, marketEngine.getSnapshot()));
  });

  app.get('/api/w1w4-records/export', (req, res) => {
    const dateParam = typeof req.query.date === 'string' ? req.query.date : undefined;
    const { filename, csv } = w1w4Recorder.exportDayCsv(dateParam);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  app.get('/api/w1w4-records/export-all', (_req, res) => {
    const { filename, csv } = w1w4Recorder.exportAllDaysCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  // 5-Day Weekly Rolling Archive & 1-Click Complete Download (W1-W4 + IMP GOLD + Positional + Candles 6/7/8 + Alerts)
  app.get('/api/archives/weekly-catalog', (_req, res) => {
    res.json(weeklyArchiveRecorder.getWeeklyCatalog());
  });

  app.get('/api/archives/timeline', (req, res) => {
    const mode = typeof req.query.mode === 'string' ? req.query.mode : 'all';
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const weekStart = typeof req.query.weekStart === 'string' ? req.query.weekStart : undefined;
    res.json(weeklyArchiveRecorder.getTimelineResponse({ mode, date, weekStart }));
  });

  app.get('/api/archives/download-csv', (req, res) => {
    const mode = typeof req.query.mode === 'string' ? req.query.mode : 'all';
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const weekStart = typeof req.query.weekStart === 'string' ? req.query.weekStart : undefined;
    const { filename, csv } = weeklyArchiveRecorder.exportMasterCsv({ mode, date, weekStart });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  app.get('/api/archives/download-json', (req, res) => {
    const mode = typeof req.query.mode === 'string' ? req.query.mode : 'all';
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const weekStart = typeof req.query.weekStart === 'string' ? req.query.weekStart : undefined;
    const { filename, payload } = weeklyArchiveRecorder.exportMasterJson({ mode, date, weekStart });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  // Angel One SmartAPI — Server-side 1-Click ATM Strike Option Execution (credentials strictly in process.env)
  app.get('/api/angel/status', async (_req, res) => {
    await angelOneBroker.detectServerPublicIp();
    res.json(angelOneBroker.getStatus());
  });

  app.get('/api/angel/local-bridge-script', (_req, res) => {
    const script = buildAngelLocalBridgeScript();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="angel-local-bridge.mjs"');
    res.send(script);
  });

  app.get('/api/angel/local-bridge-bat', (_req, res) => {
    const bat = buildAngelBridgeBatScript();
    res.setHeader('Content-Type', 'application/x-bat; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="START-ANGEL-BRIDGE.bat"');
    res.send(bat);
  });

  app.post('/api/angel/connect', async (_req, res) => {
    const result = await angelOneBroker.connect();
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/angel/disconnect', (_req, res) => {
    const status = angelOneBroker.disconnect();
    res.json({ ok: true, status });
  });

  app.get('/api/angel/resolve-atm', async (req, res) => {
    const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : '';
    const rawSide = typeof req.query.side === 'string' ? req.query.side.trim().toUpperCase() : '';
    if (!rawSymbol || !/^[A-Z0-9&-]{1,20}$/.test(rawSymbol)) {
      res.status(400).json({ error: 'Valid symbol parameter is required.' });
      return;
    }
    const snap = marketEngine.getSnapshot();
    const stock = snap.stocks.find((s) => s.symbol === rawSymbol);
    if (!stock) {
      res.status(404).json({ error: `Symbol ${rawSymbol} not found in F&O universe.` });
      return;
    }
    const side = rawSide === 'CE' || rawSide === 'PE' ? rawSide : stock.side;
    const strikeOverrideRaw = Number(req.query.strike);
    const strikeOverride =
      Number.isFinite(strikeOverrideRaw) && strikeOverrideRaw > 0 ? strikeOverrideRaw : undefined;

    try {
      const contract = await angelOneBroker.resolveAtmContract({
        symbol: stock.symbol,
        side,
        spotLtp: stock.ltp,
        fallbackStrike: stock.option.strike,
        fallbackLotSize: stock.lotSize,
        fallbackTradingSymbol: stock.option.optionSymbol,
        strikeOverride,
      });
      res.json({ ok: true, contract });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to resolve Angel One ATM contract.',
      });
    }
  });

  app.post('/api/angel/order', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawSymbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
    if (!rawSymbol || !/^[A-Z0-9&-]{1,20}$/.test(rawSymbol)) {
      res.status(400).json({ ok: false, error: 'Invalid stock symbol.' });
      return;
    }
    const snap = marketEngine.getSnapshot();
    const stock = snap.stocks.find((s) => s.symbol === rawSymbol);
    if (!stock) {
      res.status(404).json({ ok: false, error: `Symbol ${rawSymbol} not found in active F&O universe.` });
      return;
    }

    const side = body.side === 'PE' ? 'PE' : body.side === 'CE' ? 'CE' : stock.side;
    const transactionType = body.transactionType === 'SELL' ? 'SELL' : 'BUY';
    const productType = body.productType === 'CARRYFORWARD' ? 'CARRYFORWARD' : 'INTRADAY';
    const orderType = body.orderType === 'LIMIT' ? 'LIMIT' : 'MARKET';
    const lotsNum = Math.floor(Number(body.lots));
    if (!Number.isFinite(lotsNum) || lotsNum < 1 || lotsNum > 100) {
      res.status(400).json({ ok: false, error: 'Lots must be a whole number between 1 and 100.' });
      return;
    }
    const limitPriceNum = body.limitPrice !== undefined ? Number(body.limitPrice) : undefined;
    if (orderType === 'LIMIT' && (limitPriceNum === undefined || !Number.isFinite(limitPriceNum) || limitPriceNum <= 0)) {
      res.status(400).json({ ok: false, error: 'LIMIT order requires a positive limit price.' });
      return;
    }
    const strikeOverrideNum = body.strikeOverride !== undefined ? Number(body.strikeOverride) : undefined;
    const strikeOverride =
      strikeOverrideNum !== undefined && Number.isFinite(strikeOverrideNum) && strikeOverrideNum > 0
        ? strikeOverrideNum
        : undefined;

    try {
      const result = await angelOneBroker.placeOneClickAtmOrder(
        {
          symbol: stock.symbol,
          side,
          transactionType,
          lots: lotsNum,
          productType,
          orderType,
          limitPrice: limitPriceNum,
          strikeOverride,
          dryRun: Boolean(body.dryRun),
        },
        {
          spotLtp: stock.ltp,
          isLiveSynced: stock.isLiveSynced,
          fallbackStrike: stock.option.strike,
          fallbackLotSize: stock.lotSize,
          fallbackTradingSymbol: stock.option.optionSymbol,
          estimatedOptionLtp: stock.option.ltp,
        }
      );
      res.status(result.ok ? 200 : 400).json({
        ...result,
        status: angelOneBroker.getStatus(),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to execute Angel One ATM order.',
        status: angelOneBroker.getStatus(),
      });
    }
  });

  app.get('/api/angel/orders', async (_req, res) => {
    const status = angelOneBroker.getStatus();
    const brokerBook = status.connected
      ? await angelOneBroker.getBrokerOrderBook()
      : { ok: false, orders: [], message: 'Not connected to Angel One SmartAPI.' };
    res.json({
      recentOrders: status.recentOrders,
      brokerOrderBook: brokerBook.orders,
      brokerOrderBookOk: brokerBook.ok,
      brokerOrderBookMessage: brokerBook.message ?? null,
    });
  });

  let viteReady: Promise<void> = Promise.resolve();

  if (process.env.NODE_ENV !== 'production') {
    let viteMiddleware: express.RequestHandler | null = null;
    viteReady = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            allowedHosts: true,
          },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMiddleware = vite.middlewares;
      });

    app.use(async (req, res, next) => {
      try {
        if (!viteMiddleware) {
          await viteReady;
        }
        viteMiddleware!(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NSE F&O Terminal listening on http://localhost:${PORT}`);

    // Warm up official Angel One NFO Scrip Master & outbound public IP in background
    void angelOneBroker.ensureScripMasterLoaded(false).catch(() => {});
    void angelOneBroker.detectServerPublicIp().catch(() => {});

    const publishSnapshot = (snap: ReturnType<typeof marketEngine.getSnapshot>) => {
      w1w4Recorder.recordSnapshot(snap);
      weeklyArchiveRecorder.recordSnapshot(snap);
      broadcastSnapshot(snap);
    };

    // Start live NSE sync after HTTP port 3000 is open and Vite middleware is initialized
    void viteReady
      .catch((err) => {
        console.error('[VITE INIT] Failed to initialize Vite middleware:', err);
      })
      .then(() => marketEngine.syncLiveNseBatchQuotes(true, publishSnapshot))
      .then((res) => {
        console.log(`[NSE SYNC] ${res.note}`);
        publishSnapshot(marketEngine.getSnapshot());
      })
      .catch((err) => {
        console.error('[NSE SYNC] Initial sync failed:', err);
      });

    // Periodic live NSE refresh every 8 seconds (fast sliding-pool quote sync + async mover 1m bars)
    setInterval(() => {
      if (!marketEngine.getIsLiveRunning()) return;
      void marketEngine
        .syncLiveNseBatchQuotes(false, publishSnapshot)
        .then(() => {
          publishSnapshot(marketEngine.getSnapshot());
        })
        .catch((err) => {
          console.error('[NSE SYNC] Periodic sync failed:', err);
        });
    }, 8000);

    // Periodic UI tick heartbeat every 3 seconds
    setInterval(() => {
      if (!marketEngine.getIsLiveRunning()) return;
      try {
        const snap = marketEngine.stepTick();
        publishSnapshot(snap);
      } catch (err) {
        console.error('[TICK] Heartbeat error:', err);
      }
    }, 3000);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
