import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildInitialFnoUniverse,
  inferStrikeStep,
  SECTOR_TO_IDX,
} from '../data/fnoUniverse.js';
import type {
  BreakoutAlert,
  BreakoutHorizonBucket,
  BreakoutHorizonResponse,
  BreakoutHorizonRow,
  CandleBar,
  CapTier,
  DailySessionHistoryItem,
  FnoStockMeta,
  GapPriority,
  LevelSource,
  MaCrossoverSignal,
  MarketSessionPhase,
  MarketSnapshotResponse,
  MicroBadge,
  MonthlyRsiPeriodPoint,
  MonthlyRsiSummary,
  OptionContractSnapshot,
  OptionMiniChartItem,
  OptionMiniChartsResponse,
  PinchHold,
  PositionalBacktestDetection,
  PositionalBacktestRequest,
  PositionalBacktestResponse,
  PositionalBacktestSummary,
  PositionalBreakoutType,
  PositionalPriorityBreakdown,
  PositionalPrioritySignal,
  PositionalPriorityTier,
  PremarkedLevel,
  RoomAlertStage,
  RoomStatus,
  RsiTimeframeData,
  RvolTrend,
  SectorIgnitionStage,
  SectorIndexSummary,
  SectorRankChangeEvent,
  SessionTimeframeInfo,
  Side,
  StockAnalyticsRow,
  StockDetailResponse,
  StrategyBenchmarkRow,
  StrategyInsightItem,
  StrategyMonthlyRsiGate,
  StrategyPresetConfig,
  StrategySuggestionsResponse,
  StrictAlertEngineConfig,
  StrictConfluenceSignal,
  StrictTriggerState,
  SwingCoilWatchlistResponse,
  ThreeVolScannerResponse,
  ThreeVolSeriesResponse,
  ThreeVolTimeframe,
  ThreeVolTimeMode,
  Timeframe,
} from '../types/market.js';
import {
  computeATR,
  computeDarkAndLightLevels,
  computeEMA,
  computeRsiSnapshot,
  computeSMA,
  computeSupertrend,
  computeVWAP,
  computeWilderRSI,
  detectMaCross,
} from './indicators.js';
import { swingCoilEngine, type SwingCoilInputStock } from './swingCoilEngine.js';
import {
  threeVolEngine,
  type ThreeVolConfig,
  type ThreeVolStockInput,
} from './threeVolEngine.js';
import {
  fetchLast6DaysNseArchives,
  type NseDayDeliveryEntry,
  type NseDayOiEntry,
} from './nseArchives.js';

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function formatIstTime(date = new Date()): string {
  const istMs = date.getTime() + 19800 * 1000;
  const d = new Date(istMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function isNsePreOpenIst(tsMs: number): boolean {
  const d = new Date(tsMs + 19800 * 1000);
  const dow = d.getUTCDay();
  if (dow < 1 || dow > 5) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return mins >= 9 * 60 + 8 && mins < 9 * 60 + 15;
}

function isNseMarketHoursIst(tsMs: number): boolean {
  const d = new Date(tsMs + 19800 * 1000);
  const dow = d.getUTCDay();
  if (dow < 1 || dow > 5) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  // Include 09:08–09:15 NSE pre-open equilibrium discovery window through 15:30 close
  return mins >= 9 * 60 + 8 && mins <= 15 * 60 + 30;
}

const __engineFilename = fileURLToPath(import.meta.url);
const __engineDirname = path.dirname(__engineFilename);

function computeActiveNseMonthlyExpiry(nowMs = Date.now()): {
  expiryDateMs: number;
  dteDays: number;
  label: string;
} {
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const nowIst = new Date(nowMs + 19800 * 1000);
  const year = nowIst.getUTCFullYear();
  const month = nowIst.getUTCMonth();

  // NSE monthly F&O expiry is the last Tuesday of the month (15:30 IST = 10:00 UTC)
  const findLastTuesday = (y: number, m: number) => {
    const lastDay = new Date(Date.UTC(y, m + 1, 0));
    let day = lastDay.getUTCDate();
    while (new Date(Date.UTC(y, m, day)).getUTCDay() !== 2 && day > 1) {
      day--;
    }
    const expDate = new Date(Date.UTC(y, m, day, 10, 0, 0));
    return {
      expMs: expDate.getTime(),
      expYear: expDate.getUTCFullYear(),
      expMonth: expDate.getUTCMonth(),
    };
  };

  let chosen = findLastTuesday(year, month);
  let dte = (chosen.expMs - nowMs) / (24 * 3600 * 1000);
  if (dte < 0.5) {
    // Roll to next month's last Tuesday once current expiry has passed (or afternoon of expiry)
    chosen = findLastTuesday(year, month + 1);
    dte = (chosen.expMs - nowMs) / (24 * 3600 * 1000);
  }

  const label = `${String(chosen.expYear).slice(-2)}${months[chosen.expMonth]}`;
  return {
    expiryDateMs: chosen.expMs,
    dteDays: Math.max(1, Math.min(36, dte)),
    label,
  };
}

function getMonthlyExpiryLabel(): string {
  return computeActiveNseMonthlyExpiry().label;
}

interface InternalStockState {
  meta: FnoStockMeta;
  rng: () => number;
  isLiveSynced: boolean;
  hasRealIntradayBars: boolean;
  prevClose: number;
  openPrice: number;
  ltp: number;
  dayHigh: number;
  dayLow: number;
  ySide: Side;
  side: Side;
  cashShares: number;
  avgShares200d: number;
  avgSharesSameMin20d: number;
  vol60Shares: number;
  avgVol60Shares: number;
  trendBias: number;
  volatilityScale: number;
  dailyBars: CandleBar[];
  hourlyBars: CandleBar[];
  bars15m: CandleBar[];
  bars5m: CandleBar[];
  bars1m: CandleBar[];
  darkLevels: PremarkedLevel[];
  lightLevels: PremarkedLevel[];
  zglLevels: PremarkedLevel[];
  darkTarget: number | null;
  lightTarget: number | null;
  cashTarget: number | null;
  targetSource: LevelSource | null;
  initialRoomPoints: number | null;
  initialRoomPct: number | null;
  roomStatus: RoomStatus;
  roomAlertStage: RoomAlertStage;
  roomConsumedPct: number;
  clearedLevelPrice: number | null;
  clearedLevelSource: LevelSource | null;
  nextCashTarget: number | null;
  nextTargetSource: LevelSource | null;
  nextRoomPoints: number | null;
  roomNote: string;
  touchTimeIst: string | null;
  option: OptionContractSnapshot;
  rsi25_5s: number;
  prevRsi25_5s: number;
  lastTickIst: string;
  oiHistory: NseDayOiEntry[];
  deliveryHistory: NseDayDeliveryEntry[];
  rvolSamples: Array<{ ts: number; rvol: number; shares: number }>;
  lastPollVolDelta: number;
}

export class FnoMarketEngine {
  private states = new Map<string, InternalStockState>();
  private alerts: BreakoutAlert[] = [];
  private alertDedupe = new Set<string>();
  private strictAlignedActiveKeys = new Set<string>();
  private backgroundHeldSince = new Map<string, string>();
  private positionalAuxCache = new Map<
    string,
    {
      rsi5_1hOptCe: number;
      rsi5_1hOptPe: number;
      ret3dPct: number;
      ret5dPct: number;
      ret10dPct: number;
      prevDayHigh: number;
      prevDayLow: number;
      dailyBarsCount: number;
      multiSessionVolRatio: number;
      allZglLevels: PremarkedLevel[];
      sessionBreakoutTsCe: number | null;
      sessionBreakoutTsPe: number | null;
      sessionBreakoutSpotCe: number | null;
      sessionBreakoutSpotPe: number | null;
      sessionDateIso: string;
    }
  >();
  private positionalDetectionRegistry = new Map<
    string,
    {
      sessionDateIso: string;
      side: Side;
      detectedAtMs: number;
      detectedAtIst: string;
      detectedDateIst: string;
      detectionSource: 'LIVE_TICK' | 'SESSION_BAR';
      highPriorityAtMs: number | null;
      highPriorityAtIst: string | null;
      pivotHpAtMs: number | null;
      pivotHpAtIst: string | null;
      pivotHpZone: 'ABOVE_R3' | 'ABOVE_R2' | 'BELOW_S3' | 'BELOW_S2' | null;
      above70AtMs: number | null;
      above70AtIst: string | null;
      above70OptionLtp: number | null;
      peakScore: number;
      peakScoreAtIst: string;
      lastTier: PositionalPriorityTier;
      tierChangedAtIst: string;
      detectedScore: number;
      detectedOptionLtp: number;
      detectedSpotLtp: number;
    }
  >();
  private readonly positionalDetectionsDir = path.resolve(
    __engineDirname,
    '../../data/positional-detections'
  );
  private lastPositionalPersistMs = 0;
  private candleStreakRegistry = new Map<
    string,
    {
      sessionDateIso: string;
      side: Side;
      streak6Ms: number | null;
      streak6Ist: string | null;
      streak6OptLtp: number | null;
      streak7Ms: number | null;
      streak7Ist: string | null;
      streak7OptLtp: number | null;
      streak8Ms: number | null;
      streak8Ist: string | null;
      streak8OptLtp: number | null;
      peakCount: number;
    }
  >();
  private readonly candleStreaksDir = path.resolve(
    __engineDirname,
    '../../data/candle-streaks'
  );
  private lastCandleStreakPersistMs = 0;
  private initialPositionalSeedDone = false;
  private strictAlertConfig: StrictAlertEngineConfig = {
    minRvol: 1.2,
    minCashShares: 50000,
    triggerMode: 'EITHER_OR_BOTH',
  };
  private tickCount = 0;
  private isLiveRunning = true;
  private specialSessionNaRvol = false;
  private dataSourceMode: 'SIMULATED_NSE_FEED' | 'LIVE_HYBRID_NSE' = 'SIMULATED_NSE_FEED';
  private lastFullRefreshIst = '--:--:--';
  private lastRealUpdateMs: number | null = null;
  private lastRealUpdateIst: string | null = null;
  private oiDaysLoaded = 0;
  private deliveryDaysLoaded = 0;
  private expiryLabel = getMonthlyExpiryLabel();
  private lastSnapshot: MarketSnapshotResponse | null = null;
  private isSyncing = false;
  private isIntradayHydrating = false;
  private lastSingleStockSyncMs = new Map<string, number>();
  private pollCycleCount = 0;
  private sectorRankHistory: Array<{
    ts: number;
    ceRanks: Record<string, number>;
    peRanks: Record<string, number>;
  }> = [];
  private sectorRotationLog: SectorRankChangeEvent[] = [];
  private sectorRotationSessionDate = '';
  private sectorRotationBootstrappedKey = '';
  private sectorTop3EnteredAt = new Map<string, string>(); // key: `${side}:${indexName}` -> HH:MM:SS
  private readonly sectorRotationDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../data/sector-rotation'
  );

  constructor() {
    this.loadPositionalDetectionsFromDisk();
    this.loadCandleStreaksFromDisk();
    const universe = buildInitialFnoUniverse();
    for (const meta of universe) {
      this.initStockState(meta);
    }
    this.recomputeSnapshot();
    this.seedInitialBreakoutAlerts();
  }

  private getTodayIstIso(nowMs = Date.now()): string {
    return new Date(nowMs + 19800 * 1000).toISOString().slice(0, 10);
  }

  private loadPositionalDetectionsFromDisk(dateIso = this.getTodayIstIso()) {
    try {
      const fp = path.join(this.positionalDetectionsDir, `${dateIso}.json`);
      if (!fs.existsSync(fp)) return;
      const raw = fs.readFileSync(fp, 'utf8');
      const parsed = JSON.parse(raw) as Record<
        string,
        {
          sessionDateIso: string;
          side: Side;
          detectedAtMs: number;
          detectedAtIst: string;
          detectedDateIst: string;
          detectionSource: 'LIVE_TICK' | 'SESSION_BAR';
          highPriorityAtMs: number | null;
          highPriorityAtIst: string | null;
          pivotHpAtMs?: number | null;
          pivotHpAtIst?: string | null;
          pivotHpZone?: 'ABOVE_R3' | 'ABOVE_R2' | 'BELOW_S3' | 'BELOW_S2' | null;
          above70AtMs?: number | null;
          above70AtIst?: string | null;
          above70OptionLtp?: number | null;
          peakScore?: number;
          peakScoreAtIst?: string;
          lastTier: PositionalPriorityTier;
          tierChangedAtIst: string;
          detectedScore: number;
          detectedOptionLtp: number;
          detectedSpotLtp: number;
        }
      >;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [k, rec] of Object.entries(parsed)) {
        if (!rec || typeof rec.detectedAtMs !== 'number') continue;
        // Drop any corrupted off-hours timestamps outside NSE 09:15-15:30 IST
        if (!isNseMarketHoursIst(rec.detectedAtMs)) continue;
        this.positionalDetectionRegistry.set(k, {
          ...rec,
          highPriorityAtMs:
            rec.highPriorityAtMs !== null && isNseMarketHoursIst(rec.highPriorityAtMs)
              ? rec.highPriorityAtMs
              : null,
          highPriorityAtIst:
            rec.highPriorityAtMs !== null && isNseMarketHoursIst(rec.highPriorityAtMs)
              ? rec.highPriorityAtIst
              : null,
          pivotHpAtMs:
            rec.pivotHpAtMs != null && isNseMarketHoursIst(rec.pivotHpAtMs)
              ? rec.pivotHpAtMs
              : null,
          pivotHpAtIst:
            rec.pivotHpAtMs != null && isNseMarketHoursIst(rec.pivotHpAtMs)
              ? rec.pivotHpAtIst ?? null
              : null,
          pivotHpZone:
            rec.pivotHpAtMs != null && isNseMarketHoursIst(rec.pivotHpAtMs)
              ? rec.pivotHpZone ?? null
              : null,
          above70AtMs:
            rec.above70AtMs != null && isNseMarketHoursIst(rec.above70AtMs)
              ? rec.above70AtMs
              : rec.detectedScore >= 70
              ? rec.detectedAtMs
              : null,
          above70AtIst:
            rec.above70AtMs != null && isNseMarketHoursIst(rec.above70AtMs)
              ? rec.above70AtIst ?? rec.detectedAtIst
              : rec.detectedScore >= 70
              ? rec.detectedAtIst
              : null,
          above70OptionLtp:
            rec.above70OptionLtp ?? (rec.detectedScore >= 70 ? rec.detectedOptionLtp : null),
          peakScore: rec.peakScore ?? rec.detectedScore,
          peakScoreAtIst:
            rec.peakScoreAtIst && rec.peakScoreAtIst >= '09:08:00' && rec.peakScoreAtIst <= '15:35:00'
              ? rec.peakScoreAtIst
              : rec.detectedAtIst,
          tierChangedAtIst:
            rec.tierChangedAtIst &&
            rec.tierChangedAtIst >= '09:08:00' &&
            rec.tierChangedAtIst <= '15:35:00'
              ? rec.tierChangedAtIst
              : rec.detectedAtIst,
        });
      }
    } catch {
      // Ignore corrupt or unavailable disk cache
    }
  }

  private persistPositionalDetectionsToDisk(dateIso: string, force = false) {
    const now = Date.now();
    if (!force && now - this.lastPositionalPersistMs < 6000) return;
    this.lastPositionalPersistMs = now;
    try {
      fs.mkdirSync(this.positionalDetectionsDir, { recursive: true });
      const payload: Record<string, unknown> = {};
      for (const [k, rec] of this.positionalDetectionRegistry.entries()) {
        if (rec.sessionDateIso === dateIso && isNseMarketHoursIst(rec.detectedAtMs)) {
          payload[k] = rec;
        }
      }
      const fp = path.join(this.positionalDetectionsDir, `${dateIso}.json`);
      fs.writeFileSync(fp, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // Ignore read-only filesystem errors
    }
  }

  private loadCandleStreaksFromDisk(dateIso = this.getTodayIstIso()) {
    try {
      const fp = path.join(this.candleStreaksDir, `${dateIso}.json`);
      if (!fs.existsSync(fp)) return;
      const raw = fs.readFileSync(fp, 'utf8');
      const parsed = JSON.parse(raw) as Record<
        string,
        {
          sessionDateIso: string;
          side: Side;
          streak6Ms: number | null;
          streak6Ist: string | null;
          streak6OptLtp: number | null;
          streak7Ms: number | null;
          streak7Ist: string | null;
          streak7OptLtp: number | null;
          streak8Ms: number | null;
          streak8Ist: string | null;
          streak8OptLtp: number | null;
          peakCount: number;
        }
      >;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [k, rec] of Object.entries(parsed)) {
        if (!rec || rec.sessionDateIso !== dateIso) continue;
        const s6Valid = rec.streak6Ms !== null && isNseMarketHoursIst(rec.streak6Ms);
        const s7Valid = rec.streak7Ms !== null && isNseMarketHoursIst(rec.streak7Ms);
        const s8Valid = rec.streak8Ms !== null && isNseMarketHoursIst(rec.streak8Ms);
        if (!s6Valid && !s7Valid && !s8Valid) continue;
        this.candleStreakRegistry.set(k, {
          sessionDateIso: dateIso,
          side: rec.side,
          streak6Ms: s6Valid ? rec.streak6Ms : null,
          streak6Ist: s6Valid ? rec.streak6Ist : null,
          streak6OptLtp: s6Valid ? rec.streak6OptLtp : null,
          streak7Ms: s7Valid ? rec.streak7Ms : null,
          streak7Ist: s7Valid ? rec.streak7Ist : null,
          streak7OptLtp: s7Valid ? rec.streak7OptLtp : null,
          streak8Ms: s8Valid ? rec.streak8Ms : null,
          streak8Ist: s8Valid ? rec.streak8Ist : null,
          streak8OptLtp: s8Valid ? rec.streak8OptLtp : null,
          peakCount: Math.max(0, Math.min(8, Number(rec.peakCount) || 0)),
        });
      }
    } catch {
      // Ignore corrupt or unavailable disk cache
    }
  }

  private persistCandleStreaksToDisk(dateIso: string, force = false) {
    const now = Date.now();
    if (!force && now - this.lastCandleStreakPersistMs < 6000) return;
    this.lastCandleStreakPersistMs = now;
    try {
      fs.mkdirSync(this.candleStreaksDir, { recursive: true });
      const payload: Record<string, unknown> = {};
      for (const [k, rec] of this.candleStreakRegistry.entries()) {
        if (rec.sessionDateIso === dateIso) {
          payload[k] = rec;
        }
      }
      const fp = path.join(this.candleStreaksDir, `${dateIso}.json`);
      fs.writeFileSync(fp, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // Ignore read-only filesystem errors
    }
  }

  private initStockState(meta: FnoStockMeta) {
    const rng = createRng(hashStr(meta.symbol) ^ 0x9e3779b9);
    const prevClose = Number((meta.basePrice * (0.992 + rng() * 0.016)).toFixed(2));

    const archetypeRoll = rng();
    let gapPctRaw = 0;
    let volBoost = 1;
    let trendBias = 0;

    if (archetypeRoll < 0.055) {
      gapPctRaw = 0.65 + rng() * 1.15;
      volBoost = 1.9 + rng() * 2.6;
      trendBias = 0.00018;
    } else if (archetypeRoll < 0.11) {
      gapPctRaw = -(0.65 + rng() * 1.15);
      volBoost = 1.9 + rng() * 2.5;
      trendBias = -0.00018;
    } else if (archetypeRoll < 0.25) {
      const sign = rng() > 0.5 ? 1 : -1;
      gapPctRaw = sign * (0.35 + rng() * 0.45);
      volBoost = 1.1 + rng() * 1.4;
      trendBias = sign * 0.00009;
    } else {
      gapPctRaw = (rng() - 0.5) * 0.65;
      volBoost = 0.5 + rng() * 0.8;
      trendBias = (rng() - 0.5) * 0.00004;
    }

    const openPrice = Number((prevClose * (1 + gapPctRaw / 100)).toFixed(2));
    const ySide: Side = rng() > 0.5 ? 'CE' : 'PE';
    const side: Side = gapPctRaw >= 0 ? 'CE' : 'PE';
    const volatilityScale = 0.006 + rng() * 0.008;

    const dailyBars = this.generateHistoricalBars(
      380,
      prevClose,
      volatilityScale * 1.2,
      trendBias * 6,
      (meta.avgDailyTurnoverCr * 1e7) / Math.max(5, prevClose),
      rng,
      'D'
    );
    if (dailyBars.length > 0) {
      dailyBars[dailyBars.length - 1].close = prevClose;
    }

    const hourlyBars = this.generateHistoricalBars(
      48,
      openPrice,
      volatilityScale * 0.5,
      trendBias * 2,
      (meta.avgDailyTurnoverCr * 1e7) / (Math.max(5, prevClose) * 6),
      rng,
      '1h'
    );
    const bars15m = this.generateHistoricalBars(
      48,
      openPrice,
      volatilityScale * 0.3,
      trendBias * 1.4,
      (meta.avgDailyTurnoverCr * 1e7) / (Math.max(5, prevClose) * 25),
      rng,
      '15m'
    );
    const bars5m = this.generateHistoricalBars(
      150,
      openPrice,
      volatilityScale * 0.2,
      trendBias,
      (meta.avgDailyTurnoverCr * 1e7) / (Math.max(5, prevClose) * 75),
      rng,
      '5m'
    );
    const bars1m = this.generateHistoricalBars(
      375,
      openPrice,
      volatilityScale * 0.1,
      trendBias * 0.4,
      (meta.avgDailyTurnoverCr * 1e7) / (Math.max(5, prevClose) * 375),
      rng,
      '1m'
    );

    const intradayDrift = trendBias * (1.2 + rng() * 3.5);
    const ltp = Number(Math.max(2, openPrice * (1 + intradayDrift)).toFixed(2));
    const dayHigh = Number(Math.max(openPrice, ltp * (1 + rng() * 0.0025)).toFixed(2));
    const dayLow = Number(Math.min(openPrice, ltp * (1 - rng() * 0.0025)).toFixed(2));

    const nowLabel = formatIstTime();
    const pushLive = (arr: CandleBar[], baseVol: number) => {
      arr[arr.length - 1] = {
        ...arr[arr.length - 1],
        high: Math.max(arr[arr.length - 1].high, ltp),
        low: Math.min(arr[arr.length - 1].low, ltp),
        close: ltp,
        volume: Math.round(baseVol * volBoost),
        time: nowLabel.slice(0, 5),
      };
    };
    pushLive(bars1m, 1800);
    pushLive(bars5m, 8000);
    pushLive(bars15m, 22000);
    pushLive(hourlyBars, 65000);

    const { darkLevels, lightLevels, zglOverlayLevels } = computeDarkAndLightLevels(
      dailyBars,
      hourlyBars,
      bars15m
    );
    const levelPack = this.computeLevelGuyRoom(
      darkLevels,
      lightLevels,
      openPrice,
      ltp,
      dayHigh,
      dayLow,
      side,
      nowLabel
    );

    const avgDailyShares = Math.max(
      40000,
      Math.round((meta.avgDailyTurnoverCr * 1e7) / Math.max(5, prevClose))
    );
    const avgSharesSameMin20d = Math.max(6000, Math.round(avgDailyShares * 0.08));
    const cashShares = Math.round(avgSharesSameMin20d * volBoost * (0.75 + rng() * 0.7));
    const avgVol60Shares = Math.max(800, Math.round(avgSharesSameMin20d * 0.065));
    const vol60Shares = Math.round(avgVol60Shares * volBoost * (0.8 + rng() * 0.75));

    const option = this.buildOptionSnapshot(
      meta,
      openPrice,
      ltp,
      side,
      gapPctRaw,
      volBoost,
      rng
    );

    const rsi25 =
      50 + (side === 'CE' ? 1 : -1) * Math.min(22, Math.abs(gapPctRaw) * 8 + rng() * 6);

    // Seed placeholder 6-day OI & Delivery history until live NSE Bhavcopy/CombineOI syncs (~1s)
    const oiHistory: NseDayOiEntry[] = [];
    const deliveryHistory: NseDayDeliveryEntry[] = [];
    let seedOi = Math.round((1200000 + rng() * 8000000) / meta.lotSize) * meta.lotSize;
    const baseDeliv = meta.tier === 'LARGE' ? 42 + rng() * 24 : 32 + rng() * 28;
    const recentBars = dailyBars.slice(-6);
    for (let i = 0; i < recentBars.length; i++) {
      const b = recentBars[i];
      seedOi = Math.round(seedOi * (1 + (rng() - 0.45) * 0.06));
      const isoDate = new Date(b.ts).toISOString().slice(0, 10);
      oiHistory.push({
        dateLabel: b.time,
        isoDate,
        oi: seedOi,
        futEqOi: Math.round(seedOi * 0.6),
        mwpl: Math.round(seedOi * 2.5),
      });
      const dp = Number(Math.max(12, Math.min(86, baseDeliv + (rng() - 0.5) * 14)).toFixed(2));
      deliveryHistory.push({
        dateLabel: b.time,
        isoDate,
        deliveryPct: dp,
        deliveryQty: Math.round((b.volume * dp) / 100),
        closePrice: b.close,
        tradedQty: b.volume,
      });
    }

    this.states.set(meta.symbol, {
      meta,
      rng,
      isLiveSynced: false,
      hasRealIntradayBars: false,
      prevClose,
      openPrice,
      ltp,
      dayHigh,
      dayLow,
      ySide,
      side,
      cashShares,
      avgShares200d: avgDailyShares,
      avgSharesSameMin20d,
      vol60Shares,
      avgVol60Shares,
      trendBias,
      volatilityScale,
      dailyBars,
      hourlyBars,
      bars15m,
      bars5m,
      bars1m,
      darkLevels,
      lightLevels,
      zglLevels: zglOverlayLevels,
      ...levelPack,
      option,
      rsi25_5s: Number(rsi25.toFixed(1)),
      prevRsi25_5s: Number((rsi25 - 1.2).toFixed(1)),
      lastTickIst: nowLabel,
      oiHistory,
      deliveryHistory,
      rvolSamples: [],
      lastPollVolDelta: 0,
    });
  }

  private computeExpectedIntradayVolFraction(isTodayActive: boolean, nowMs = Date.now()): number {
    if (!isTodayActive) return 1.0;
    const ist = new Date(nowMs + 19800 * 1000);
    const day = ist.getUTCDay();
    const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    if (day === 0 || day === 6) return 1.0;
    // During pre-open (09:08–09:15 IST), use a lean baseline so pre-open volume/fallback doesn't crush RVOL to 0.5x
    if (mins < 9 * 60 + 15) return 0.03;
    if (mins >= 15 * 60 + 30) return 1.0;
    const elapsed = Math.max(1, mins - (9 * 60 + 15));
    const t = Math.min(1, elapsed / 375);
    return Math.min(1, Number((0.045 + 0.14 * Math.sqrt(t) + 0.815 * t).toFixed(4)));
  }

  private recordRvolSample(st: InternalStockState, nowMs = Date.now()) {
    const curRvol = Number((st.cashShares / Math.max(1, st.avgSharesSameMin20d)).toFixed(2));
    const prev = st.rvolSamples[st.rvolSamples.length - 1];
    if (prev && nowMs - prev.ts < 12_000 && prev.shares === st.cashShares) return;
    st.rvolSamples.push({ ts: nowMs, rvol: curRvol, shares: st.cashShares });
    const cutoff = nowMs - 45 * 60_000;
    while (st.rvolSamples.length > 36 || (st.rvolSamples.length > 2 && st.rvolSamples[0].ts < cutoff)) {
      st.rvolSamples.shift();
    }
  }

  private computeRvolAccelerationMetrics(
    st: InternalStockState,
    gapPct: number,
    liveChangePct: number,
    rvolTm20: number | null
  ): {
    rvolTrend: RvolTrend;
    rvolAcceleration: number;
    rvolDelta: number;
    rvolRisingBars: number;
    lateStartSurge: boolean;
    rvolSurgeNote: string;
    computedVol60Burst: number;
  } {
    const bars5m = st.bars5m.filter((b) => b.volume > 0);
    const bars1m = st.bars1m.filter((b) => b.volume > 0);
    const fallback5mBase = Math.max(800, st.avgShares200d / 75);

    // Morning 09:15-09:50 IST naturally trades heavier than mid-day; normalize baseline so routine open bars aren't flagged
    const nowMs = Date.now();
    const istNow = new Date(nowMs + 19800 * 1000);
    const minsIst = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
    const isOpeningHour = minsIst >= 9 * 60 + 15 && minsIst <= 9 * 60 + 50;
    const sessionPaceFactor = isOpeningHour ? 1.85 : 1.0;

    let baseline5m = fallback5mBase * sessionPaceFactor;
    let bar5mRatio = 1.0;
    let rvolRisingBars = 0;
    let fadingBars = false;

    if (bars5m.length >= 3) {
      const n = bars5m.length;
      const latest = bars5m[n - 1];
      const prev1 = bars5m[n - 2];
      const prev2 = bars5m[n - 3];

      // Build robust baseline from prior 5m bars (excluding the latest 2 surging bars)
      const histSlice = bars5m.slice(Math.max(0, n - 26), Math.max(1, n - 2)).map((b) => b.volume);
      if (histSlice.length >= 3) {
        const sorted = [...histSlice].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        const trimStart = Math.floor(sorted.length * 0.15);
        const trimEnd = Math.max(trimStart + 1, Math.ceil(sorted.length * 0.85));
        const trimmed = sorted.slice(trimStart, trimEnd);
        const trimmedMean = trimmed.reduce((a, b) => a + b, 0) / Math.max(1, trimmed.length);
        const histBase = trimmedMean * 0.6 + median * 0.4;
        baseline5m = Math.max(800, histBase * sessionPaceFactor, fallback5mBase * 0.85 * sessionPaceFactor);
      } else {
        const histAvg = histSlice.reduce((a, b) => a + b, 0) / Math.max(1, histSlice.length);
        baseline5m = Math.max(800, histAvg * sessionPaceFactor, fallback5mBase * 0.85 * sessionPaceFactor);
      }

      // Project run-rate volume for an actively forming 5m candle (30s..285s elapsed) so live surges register immediately
      const latestAgeMs = Math.max(0, nowMs - latest.ts);
      const isFormingBar = latestAgeMs >= 25_000 && latestAgeMs < 285_000;
      const isUltraFreshBar = latestAgeMs < 25_000;
      const runRateScale = isFormingBar ? Math.min(4.0, 300_000 / Math.max(45_000, latestAgeMs)) : 1.0;
      const effectiveLatestVol = isUltraFreshBar
        ? prev1.volume
        : Math.round(latest.volume * runRateScale);

      const recentPeak = Math.max(effectiveLatestVol, prev1.volume);
      const recent2Avg = isUltraFreshBar
        ? (prev1.volume + prev2.volume) / 2
        : (effectiveLatestVol + prev1.volume) / 2;

      bar5mRatio = Math.max(recentPeak / baseline5m, (recent2Avg * 1.1) / baseline5m);

      // Count consecutive rising 5m volume bars using projected run-rate on the forming bar
      const effectiveVols = bars5m.map((b, idx) =>
        idx === n - 1 && isFormingBar ? effectiveLatestVol : b.volume
      );
      const endIdx = isUltraFreshBar ? n - 2 : n - 1;
      let steps = 0;
      for (let k = endIdx; k >= Math.max(1, endIdx - 4); k--) {
        if (effectiveVols[k] > effectiveVols[k - 1] * 1.05) {
          steps++;
        } else {
          break;
        }
      }
      rvolRisingBars = steps > 0 ? Math.min(5, steps + 1) : 0;

      if (
        !isUltraFreshBar &&
        effectiveLatestVol < prev1.volume * 0.55 &&
        prev1.volume < prev2.volume * 0.8
      ) {
        fadingBars = true;
      }
    }

    // Also evaluate latest 15m bar vs 15m baseline so multi-bar surges register cleanly
    const bars15m = st.bars15m.filter((b) => b.volume > 0);
    if (bars15m.length >= 2) {
      const latest15 = bars15m[bars15m.length - 1];
      const base15 = Math.max(2400, baseline5m * 3);
      const ratio15 = latest15.volume / base15;
      if (ratio15 > bar5mRatio) {
        bar5mRatio = bar5mRatio * 0.45 + ratio15 * 0.55;
      }
    }

    // Real 1m/5m burst for vol60Burst when live synced
    let computedVol60Burst = Number((st.vol60Shares / Math.max(1, st.avgVol60Shares)).toFixed(2));
    if (st.isLiveSynced) {
      if (bars1m.length >= 6) {
        const last1m = bars1m[bars1m.length - 1].volume;
        const prev1m = bars1m[bars1m.length - 2].volume;
        const hist1m = bars1m.slice(-22, -2).map((b) => b.volume);
        const avg1m =
          hist1m.length > 0
            ? Math.max(150, (hist1m.reduce((a, b) => a + b, 0) / hist1m.length) * sessionPaceFactor)
            : Math.max(150, baseline5m / 5);
        const burst1m = Math.max(last1m, prev1m) / avg1m;
        computedVol60Burst = Number(
          Math.min(18, Math.max(0.1, Math.max(burst1m, bar5mRatio * 0.85))).toFixed(2)
        );
      } else {
        computedVol60Burst = Number(Math.min(18, Math.max(0.1, bar5mRatio)).toFixed(2));
      }
    }

    // Live rolling RVOL sample delta
    let sampleDelta = 0;
    if (st.rvolSamples.length >= 2) {
      const latestSample = st.rvolSamples[st.rvolSamples.length - 1];
      const targetTs = latestSample.ts - 12 * 60_000;
      let refSample = st.rvolSamples[0];
      for (const s of st.rvolSamples) {
        if (s.ts <= targetTs) refSample = s;
      }
      sampleDelta = Number((latestSample.rvol - refSample.rvol).toFixed(2));
    }

    const rvolAcceleration = Number(Math.min(25, Math.max(0.1, bar5mRatio)).toFixed(2));
    const effectiveRvol = rvolTm20 ?? computedVol60Burst;
    const inferredDelta =
      bar5mRatio >= 1.5
        ? Number(Math.min(Math.max(0.35, effectiveRvol * 0.5), (bar5mRatio - 1) * 0.3).toFixed(2))
        : bar5mRatio <= 0.65
        ? Number((-0.18).toFixed(2))
        : 0;
    const rvolDelta =
      st.rvolSamples.length >= 3
        ? Number((sampleDelta * 0.7 + inferredDelta * 0.3).toFixed(2))
        : inferredDelta;

    let rvolTrend: RvolTrend = 'FLAT';
    if (
      (rvolAcceleration >= 2.5 && effectiveRvol >= 1.5) ||
      rvolAcceleration >= 3.8 ||
      (rvolDelta >= 0.5 && rvolAcceleration >= 2.0 && effectiveRvol >= 1.3) ||
      (rvolRisingBars >= 3 && rvolAcceleration >= 2.1 && effectiveRvol >= 1.2)
    ) {
      rvolTrend = 'SURGING';
    } else if (
      (rvolAcceleration >= 1.6 && (rvolRisingBars >= 2 || rvolDelta >= 0.2) && effectiveRvol >= 1.1) ||
      (rvolAcceleration >= 2.0 && effectiveRvol >= 1.25) ||
      (rvolDelta >= 0.3 && effectiveRvol >= 1.2)
    ) {
      rvolTrend = 'RISING';
    } else if ((rvolAcceleration <= 0.65 && rvolDelta <= -0.1) || fadingBars) {
      rvolTrend = 'FADING';
    }

    // Directional post-open expansion (e.g. PGEL opened flat +0.02% and ran to +4.69%, or DALBHARAT reversed +0.7% -> -1.47%)
    const postOpenMove = liveChangePct - gapPct;
    const postOpenExpansion = Math.abs(postOpenMove);
    const expandingInLiveDirection =
      Math.abs(liveChangePct) >= 0.8 &&
      Math.sign(postOpenMove) === Math.sign(liveChangePct);

    const flatOpenLateBreak =
      Math.abs(gapPct) <= 1.0 &&
      Math.abs(liveChangePct) >= 1.0 &&
      postOpenExpansion >= 0.75 &&
      expandingInLiveDirection &&
      (rvolTrend === 'SURGING' || (rvolTrend === 'RISING' && rvolAcceleration >= 2.1)) &&
      effectiveRvol >= 1.4 &&
      st.cashShares >= 50_000;

    const midSessionIgnition =
      postOpenExpansion >= 1.4 &&
      expandingInLiveDirection &&
      rvolAcceleration >= 2.8 &&
      effectiveRvol >= 1.5 &&
      st.cashShares >= 75_000;

    // Sustained flat/red-open breakout with heavy institutional TM-RVOL (e.g. VOLTAS, MARUTI, AMBER, BLUESTARCO)
    const sustainedLateRotation =
      Math.abs(gapPct) <= 1.2 &&
      postOpenExpansion >= 1.6 &&
      expandingInLiveDirection &&
      effectiveRvol >= 2.2 &&
      rvolTrend !== 'FADING' &&
      st.cashShares >= 75_000;

    const lateStartSurge = flatOpenLateBreak || midSessionIgnition || sustainedLateRotation;

    const gapStr = `${gapPct >= 0 ? '+' : ''}${gapPct.toFixed(2)}%`;
    const chgStr = `${liveChangePct >= 0 ? '+' : ''}${liveChangePct.toFixed(2)}%`;
    let rvolSurgeNote = `Steady Volume · 5m Vol ${rvolAcceleration.toFixed(1)}x avg`;
    if (lateStartSurge) {
      rvolSurgeNote = `Late-Start Surge · Gap ${gapStr} → ${chgStr} · 5m Vol ${rvolAcceleration.toFixed(
        1
      )}x${rvolRisingBars >= 2 ? ` · ${rvolRisingBars} rising 5m bars` : ''}`;
    } else if (rvolTrend === 'SURGING') {
      rvolSurgeNote = `Surging RVOL · 5m Vol ${rvolAcceleration.toFixed(1)}x avg${
        rvolRisingBars >= 2 ? ` · ${rvolRisingBars} rising bars` : ''
      }${rvolDelta > 0 ? ` · +${rvolDelta.toFixed(2)}x ramp` : ''}`;
    } else if (rvolTrend === 'RISING') {
      rvolSurgeNote = `Rising RVOL · 5m Vol ${rvolAcceleration.toFixed(1)}x avg${
        rvolRisingBars >= 2 ? ` · ${rvolRisingBars} rising bars` : ''
      }`;
    } else if (rvolTrend === 'FADING') {
      rvolSurgeNote = `Fading Volume · 5m Vol ${rvolAcceleration.toFixed(1)}x avg`;
    }

    return {
      rvolTrend,
      rvolAcceleration,
      rvolDelta,
      rvolRisingBars,
      lateStartSurge,
      rvolSurgeNote,
      computedVol60Burst,
    };
  }

  private computeLevelGuyRoom(
    darkLevels: PremarkedLevel[],
    lightLevels: PremarkedLevel[],
    openPrice: number,
    ltp: number,
    dayHigh: number,
    dayLow: number,
    side: Side,
    nowLabel: string
  ) {
    const minRoomRequired = ltp <= 700 ? 5 : ltp <= 2000 ? 10 : 20;

    // Combine DARK & LIGHT into a unified ladder sorted in the active trade direction.
    // Deduplicate near-identical prices within 0.15%, preferring DARK when both sit at the same level.
    const combinedRaw: PremarkedLevel[] = [...darkLevels, ...lightLevels].sort((a, b) =>
      side === 'CE' ? a.price - b.price : b.price - a.price
    );
    const ladder: PremarkedLevel[] = [];
    for (const lvl of combinedRaw) {
      const prev = ladder[ladder.length - 1];
      if (prev && Math.abs(lvl.price - prev.price) / Math.max(1, prev.price) <= 0.0015) {
        if (prev.source === 'LIGHT' && lvl.source === 'DARK') {
          ladder[ladder.length - 1] = lvl;
        }
      } else {
        ladder.push(lvl);
      }
    }

    // Use today's intraday extreme (dayHigh for CE, dayLow for PE) so already-swept levels
    // (e.g. DALBHARAT PE hitting dayLow 1491.7 through DARK 1504.4 then bouncing to 1517) are NOT forgotten!
    const sessionExtreme = side === 'CE' ? Math.max(ltp, dayHigh) : Math.min(ltp, dayLow);
    const sweptLevels = ladder.filter((lvl) =>
      side === 'CE'
        ? lvl.price > openPrice * 1.0005 && lvl.price <= sessionExtreme * 1.0005
        : lvl.price < openPrice * 0.9995 && lvl.price >= sessionExtreme * 0.9995
    );
    const lastSwept = sweptLevels.length > 0 ? sweptLevels[sweptLevels.length - 1] : null;
    const clearedLevelPrice = lastSwept ? lastSwept.price : null;
    const clearedLevelSource: LevelSource | null = lastSwept ? lastSwept.source : null;

    // Detect counter-trend retracement:
    // 1) Price bounced back across the swept level (e.g. DALBHARAT PE swept 1504.4, now back at 1517)
    // 2) Price moved against side relative to openPrice (e.g. TIINDIA PE open 2195, now bouncing at 2209)
    const bouncedAcrossSwept =
      clearedLevelPrice !== null &&
      (side === 'CE' ? ltp < clearedLevelPrice * 0.9992 : ltp > clearedLevelPrice * 1.0008);
    const counterTrendVsOpen =
      side === 'CE' ? ltp < openPrice * 0.9985 : ltp > openPrice * 1.0015;
    const isPullbackRetest = bouncedAcrossSwept || counterTrendVsOpen;

    // Anchor untouched targets strictly beyond BOTH live LTP and today's session extreme
    // so an already-swept level is never recycled as a fresh target!
    const targetRefPrice = sessionExtreme;
    const aheadLevels = ladder.filter((lvl) =>
      side === 'CE' ? lvl.price > targetRefPrice * 1.0008 : lvl.price < targetRefPrice * 0.9992
    );

    const findNearestAhead = (source: LevelSource): number | null => {
      const match = aheadLevels.find((lvl) => lvl.source === source);
      return match ? match.price : null;
    };

    const darkTarget = findNearestAhead('DARK');
    const lightTarget = findNearestAhead('LIGHT');

    // Pick nearest actionable untouched target; skip tiny noise clusters < 35% minRoom when a cleaner level sits behind
    let activeTarget: PremarkedLevel | null = null;
    if (aheadLevels.length > 0) {
      activeTarget =
        aheadLevels.find((lvl) => Math.abs(lvl.price - targetRefPrice) >= minRoomRequired * 0.35) ??
        aheadLevels[0];
    }

    // Identify the NEXT untouched level beyond the active target so trader sees follow-through room ahead of time
    let nextLevel: PremarkedLevel | null = null;
    if (activeTarget) {
      const activeIdx = aheadLevels.indexOf(activeTarget);
      for (let i = activeIdx + 1; i < aheadLevels.length; i++) {
        const cand = aheadLevels[i];
        if (Math.abs(cand.price - activeTarget.price) / Math.max(1, activeTarget.price) >= 0.0025) {
          nextLevel = cand;
          break;
        }
      }
    }

    let cashTarget: number | null = activeTarget ? activeTarget.price : null;
    let targetSource: LevelSource | null = activeTarget ? activeTarget.source : null;
    const nextCashTarget: number | null = nextLevel ? nextLevel.price : null;
    const nextTargetSource: LevelSource | null = nextLevel ? nextLevel.source : null;
    const nextRoomPoints: number | null =
      nextCashTarget !== null
        ? Number((side === 'CE' ? nextCashTarget - ltp : ltp - nextCashTarget).toFixed(2))
        : null;

    let initialRoomPoints: number | null = null;
    let initialRoomPct: number | null = null;
    let roomConsumedPct = 0;
    let roomStatus: RoomStatus = 'NO_PREMARKED_LEVEL';
    let roomAlertStage: RoomAlertStage = 'THIN_OR_NONE';
    let roomNote = 'No pre-marked DARK/LIGHT level ahead';
    let touchTimeIst: string | null = null;

    if (cashTarget !== null && targetSource !== null) {
      const liveRoom = Number((side === 'CE' ? cashTarget - ltp : ltp - cashTarget).toFixed(2));
      const legAnchor = clearedLevelPrice !== null ? clearedLevelPrice : openPrice;
      const anchorSpan = side === 'CE' ? cashTarget - legAnchor : legAnchor - cashTarget;
      initialRoomPoints = Number(Math.max(0.1, Math.max(liveRoom, anchorSpan)).toFixed(2));
      initialRoomPct = Number(((100 * initialRoomPoints) / Math.max(1, legAnchor)).toFixed(2));
      roomConsumedPct =
        anchorSpan > 0
          ? Math.round(
              Math.max(
                0,
                Math.min(100, ((anchorSpan - Math.max(0, liveRoom)) / anchorSpan) * 100)
              )
            )
          : 0;

      if (initialRoomPoints < minRoomRequired * 0.25 && nextCashTarget === null) {
        roomStatus = 'MISSED_AT_FIRST_OBSERVATION';
        roomAlertStage = 'THIN_OR_NONE';
        roomNote = `Thin room (${liveRoom.toFixed(1)}pt < min ${minRoomRequired}pt)`;
      } else {
        roomStatus = 'ROOM_AVAILABLE';
        if (isPullbackRetest) {
          roomAlertStage = 'PULLBACK_RETEST';
          if (bouncedAcrossSwept && clearedLevelPrice !== null) {
            const extLabel = side === 'CE' ? `High ₹${dayHigh.toFixed(1)}` : `Low ₹${dayLow.toFixed(1)}`;
            const trigDir = side === 'CE' ? '>' : '<';
            roomNote = `Swept ${clearedLevelSource} ₹${clearedLevelPrice.toFixed(
              1
            )} (${extLabel}), retracing · ${trigDir} ₹${clearedLevelPrice.toFixed(
              1
            )} unlocks ${targetSource} ₹${cashTarget.toFixed(1)}`;
          } else {
            const trigDir = side === 'CE' ? '>' : '<';
            roomNote = `Retracing vs Open ₹${openPrice.toFixed(
              1
            )} · Wait for ${trigDir} ₹${openPrice.toFixed(
              1
            )} to unlock ${Math.max(0, anchorSpan).toFixed(1)}pt to ${targetSource} ₹${cashTarget.toFixed(
              1
            )}`;
          }
        } else if (clearedLevelPrice !== null && liveRoom >= minRoomRequired * 0.6 && roomConsumedPct <= 65) {
          roomAlertStage = 'NEXT_LEVEL_ROLLOVER';
          touchTimeIst = nowLabel;
          roomNote = `Cleared ${clearedLevelSource} ₹${clearedLevelPrice.toFixed(
            1
          )} → ${liveRoom.toFixed(1)}pt fresh room to ${targetSource} ₹${cashTarget.toFixed(1)}`;
        } else if (liveRoom >= minRoomRequired && roomConsumedPct <= 55) {
          roomAlertStage = 'EARLY_ENTRY';
          roomNote = `Early open room · ${liveRoom.toFixed(1)}pt (${100 - roomConsumedPct}% left) to ${targetSource} ₹${cashTarget.toFixed(1)}`;
        } else {
          roomAlertStage = 'APPROACHING_TARGET';
          const nextHint =
            nextCashTarget !== null
              ? ` · Next ${nextTargetSource} ₹${nextCashTarget.toFixed(1)}`
              : '';
          roomNote = `Approaching ${targetSource} ₹${cashTarget.toFixed(1)} · ${liveRoom.toFixed(
            1
          )}pt left${nextHint}`;
        }
      }
    } else if (clearedLevelPrice !== null && clearedLevelSource !== null) {
      // Only mark TARGET_TOUCHED when the FINAL pre-marked DARK/LIGHT level has been cleared with no further level ahead
      cashTarget = clearedLevelPrice;
      targetSource = clearedLevelSource;
      initialRoomPoints = Number(Math.max(0.1, Math.abs(clearedLevelPrice - openPrice)).toFixed(2));
      initialRoomPct = Number(((100 * initialRoomPoints) / Math.max(1, openPrice)).toFixed(2));
      roomConsumedPct = 100;
      roomStatus = 'TARGET_TOUCHED';
      roomAlertStage = 'FINAL_TARGET_TOUCHED';
      touchTimeIst = nowLabel;
      roomNote = `Cleared final ${clearedLevelSource} ₹${clearedLevelPrice.toFixed(
        1
      )} (no further pre-marked level)`;
    }

    return {
      darkTarget,
      lightTarget,
      cashTarget,
      targetSource,
      initialRoomPoints,
      initialRoomPct,
      roomStatus,
      roomAlertStage,
      roomConsumedPct,
      clearedLevelPrice,
      clearedLevelSource,
      nextCashTarget,
      nextTargetSource,
      nextRoomPoints,
      roomNote,
      touchTimeIst,
    };
  }

  private applyDynamicLevelGuyRoom(st: InternalStockState, nowLabel: string) {
    const prevCleared = st.clearedLevelPrice;
    const prevTouchTime = st.touchTimeIst;
    const levelPack = this.computeLevelGuyRoom(
      st.darkLevels,
      st.lightLevels,
      st.openPrice,
      st.ltp,
      st.dayHigh,
      st.dayLow,
      st.side,
      nowLabel
    );
    st.darkTarget = levelPack.darkTarget;
    st.lightTarget = levelPack.lightTarget;
    st.cashTarget = levelPack.cashTarget;
    st.targetSource = levelPack.targetSource;
    st.initialRoomPoints = levelPack.initialRoomPoints;
    st.initialRoomPct = levelPack.initialRoomPct;
    st.roomStatus = levelPack.roomStatus;
    st.roomAlertStage = levelPack.roomAlertStage;
    st.roomConsumedPct = levelPack.roomConsumedPct;
    st.clearedLevelPrice = levelPack.clearedLevelPrice;
    st.clearedLevelSource = levelPack.clearedLevelSource;
    st.nextCashTarget = levelPack.nextCashTarget;
    st.nextTargetSource = levelPack.nextTargetSource;
    st.nextRoomPoints = levelPack.nextRoomPoints;
    st.roomNote = levelPack.roomNote;
    st.touchTimeIst =
      levelPack.clearedLevelPrice !== null && levelPack.clearedLevelPrice === prevCleared && prevTouchTime
        ? prevTouchTime
        : levelPack.touchTimeIst;
  }

  private computeDaysToExpiry(): number {
    const info = computeActiveNseMonthlyExpiry();
    this.expiryLabel = info.label;
    return info.dteDays;
  }

  private normCdf(x: number): number {
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
    const p =
      d *
      t *
      (0.31938153 +
        t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x >= 0 ? 1 - p : p;
  }

  private priceBlackScholes(
    spot: number,
    strike: number,
    dteDays: number,
    sigma: number,
    side: Side
  ): number {
    const s = Math.max(1, spot);
    const k = Math.max(1, strike);
    const t = Math.max(1 / 365, dteDays / 365);
    const r = 0.065;
    const vol = Math.max(0.12, Math.min(1.2, sigma));
    const sqrtT = Math.sqrt(t);
    const d1 = (Math.log(s / k) + (r + 0.5 * vol * vol) * t) / (vol * sqrtT);
    const d2 = d1 - vol * sqrtT;
    const intrinsic = side === 'CE' ? Math.max(0, s - k) : Math.max(0, k - s);
    if (side === 'CE') {
      const bs = s * this.normCdf(d1) - k * Math.exp(-r * t) * this.normCdf(d2);
      return Math.max(0.25, intrinsic, bs);
    }
    const bs = k * Math.exp(-r * t) * this.normCdf(-d2) - s * this.normCdf(-d1);
    return Math.max(0.25, intrinsic, bs);
  }

  /**
   * Price any locked option contract (fixed strike + fixed side) using the exact same
   * NSE monthly expiry DTE & Black-Scholes model used across the scanner.
   */
  public estimateOptionPriceForSymbol(
    symbol: string,
    spot: number,
    strike: number,
    side: Side,
    ivPctOverride?: number
  ): { price: number; ivPct: number; lotSize: number; expiry: string; dteDays: number } {
    const st = this.states.get(symbol);
    const expiryInfo = computeActiveNseMonthlyExpiry();
    const ivPct =
      typeof ivPctOverride === 'number' && Number.isFinite(ivPctOverride) && ivPctOverride >= 12
        ? ivPctOverride
        : st?.option.ivPct ?? 28;
    const sigma = Math.max(0.14, Math.min(0.9, ivPct / 100));
    const raw = this.priceBlackScholes(spot, strike, expiryInfo.dteDays, sigma, side);
    return {
      price: Number(Math.max(0.25, raw).toFixed(2)),
      ivPct: Number(ivPct.toFixed(1)),
      lotSize: st?.meta.lotSize ?? 1,
      expiry: expiryInfo.label,
      dteDays: expiryInfo.dteDays,
    };
  }

  /**
   * Lookup real daily OHLCV, RVOL, Turnover, Gap%, and Daily RSI(6) for a symbol on a specific
   * trading date (YYYY-MM-DD IST) so archive CSV exports can retroactively populate complete
   * outcomes and filter out pre-hydration price glitches.
   */
  public getHistoricalSessionContext(
    symbol: string,
    dateIso: string
  ): {
    sector: string;
    lotSize: number;
    strikeStep: number;
    prevClose: number | null;
    open: number | null;
    high: number | null;
    low: number | null;
    close: number | null;
    volume: number | null;
    turnoverCr: number | null;
    dayRvol: number | null;
    dailyRsi6: number | null;
    gapPct: number | null;
    postOpenMovePct: number | null;
    currentSpot: number | null;
    currentStrike: number | null;
    currentIvPct: number | null;
  } | null {
    const st = this.states.get(symbol);
    if (!st) return null;

    const bars = st.dailyBars ?? [];
    let matchIdx = -1;
    for (let i = bars.length - 1; i >= 0; i--) {
      const barDate = new Date(bars[i].ts + 19800 * 1000).toISOString().slice(0, 10);
      if (barDate === dateIso) {
        matchIdx = i;
        break;
      }
    }

    const baseOut = {
      sector: st.meta.sector,
      lotSize: st.meta.lotSize,
      strikeStep: st.meta.strikeStep,
      prevClose: st.prevClose > 0 ? st.prevClose : null,
      open: null as number | null,
      high: null as number | null,
      low: null as number | null,
      close: null as number | null,
      volume: null as number | null,
      turnoverCr: null as number | null,
      dayRvol: null as number | null,
      dailyRsi6: null as number | null,
      gapPct: null as number | null,
      postOpenMovePct: null as number | null,
      currentSpot: st.ltp > 0 ? st.ltp : null,
      currentStrike: st.option.strike > 0 ? st.option.strike : null,
      currentIvPct: st.option.ivPct > 0 ? st.option.ivPct : null,
    };

    if (matchIdx < 0) return baseOut;

    const b = bars[matchIdx];
    const prev = matchIdx > 0 ? bars[matchIdx - 1] : null;
    const prevClose = prev && prev.close > 0 ? prev.close : baseOut.prevClose;

    // 20-day prior average volume for daily RVOL
    let volSum = 0;
    let volCnt = 0;
    for (let j = Math.max(0, matchIdx - 20); j < matchIdx; j++) {
      if (bars[j].volume > 0) {
        volSum += bars[j].volume;
        volCnt++;
      }
    }
    const avgVol20 = volCnt > 0 ? volSum / volCnt : 0;
    const dayRvol = avgVol20 > 0 && b.volume > 0 ? Number((b.volume / avgVol20).toFixed(2)) : null;

    // Daily RSI(6) up to matchIdx
    let dailyRsi6: number | null = null;
    if (matchIdx >= 7) {
      const closes = bars.slice(Math.max(0, matchIdx - 30), matchIdx + 1).map((x) => x.close);
      const rsiSeries = computeWilderRSI(closes, 6);
      const lastRsi = rsiSeries[rsiSeries.length - 1];
      if (Number.isFinite(lastRsi)) dailyRsi6 = Number(lastRsi.toFixed(1));
    }

    const turnoverCr =
      b.volume > 0 && b.close > 0 ? Number(((b.volume * b.close) / 1e7).toFixed(1)) : null;
    const gapPct =
      prevClose && prevClose > 0 && b.open > 0
        ? Number((((b.open - prevClose) / prevClose) * 100).toFixed(2))
        : null;
    const postOpenMovePct =
      b.open > 0 && b.close > 0 ? Number((((b.close - b.open) / b.open) * 100).toFixed(2)) : null;

    return {
      ...baseOut,
      prevClose,
      open: Number(b.open.toFixed(2)),
      high: Number(b.high.toFixed(2)),
      low: Number(b.low.toFixed(2)),
      close: Number(b.close.toFixed(2)),
      volume: b.volume,
      turnoverCr,
      dayRvol,
      dailyRsi6,
      gapPct,
      postOpenMovePct,
    };
  }

  /**
   * Computes exact intraday Entry, Post-Entry Peak (High for CE / Low for PE),
   * exact Peak Timestamp (IST), Post-Entry Worst (Low for CE / High for PE),
   * Session High/Low (with timestamps), and active latest 5m bar High/Low
   * directly from real NSE 5-minute OHLC bars (`st.bars5m`) + exchange dayHigh/dayLow.
   */
  public getIntradayBarStats(
    symbol: string,
    dateIso: string,
    side: Side,
    fromTimeIst?: string | null
  ): {
    sessionOpen: number;
    sessionHigh: number;
    sessionHighTimeIst: string;
    sessionLow: number;
    sessionLowTimeIst: string;
    entryPrice: number;
    entryTimeIst: string;
    peakPrice: number;
    peakTimeIst: string;
    worstPrice: number;
    worstTimeIst: string;
    latestBarHigh: number;
    latestBarLow: number;
    latestBarTimeIst: string;
    strikeStep: number;
    lotSize: number;
    ivPct: number;
    barCount: number;
  } | null {
    const st = this.states.get(symbol);
    if (!st || !st.bars5m || st.bars5m.length === 0) return null;

    const toIstDate = (ts: number) => new Date(ts + 19800 * 1000).toISOString().slice(0, 10);
    const toIstTime = (ts: number) => new Date(ts + 19800 * 1000).toISOString().slice(11, 19);

    const dayBars = st.bars5m
      .filter(
        (b) =>
          isNseMarketHoursIst(b.ts) &&
          toIstDate(b.ts) === dateIso &&
          Number.isFinite(b.open) &&
          b.open > 0 &&
          Number.isFinite(b.high) &&
          b.high > 0 &&
          Number.isFinite(b.low) &&
          b.low > 0 &&
          Number.isFinite(b.close) &&
          b.close > 0
      )
      .sort((a, b) => a.ts - b.ts);

    if (dayBars.length === 0) return null;

    const latestAllBar = st.bars5m[st.bars5m.length - 1];
    const isLatestBarSession =
      st.isLiveSynced && latestAllBar && toIstDate(latestAllBar.ts) === dateIso;

    const firstBar = dayBars[0];
    const sessionOpen =
      isLatestBarSession &&
      st.openPrice > 0 &&
      Math.abs(st.openPrice - firstBar.open) / firstBar.open <= 0.05
        ? Number(st.openPrice.toFixed(2))
        : Number(firstBar.open.toFixed(2));

    let sessionHigh = firstBar.high;
    let sessionHighTimeIst = toIstTime(firstBar.ts);
    let sessionLow = firstBar.low;
    let sessionLowTimeIst = toIstTime(firstBar.ts);

    for (const b of dayBars) {
      const t = toIstTime(b.ts);
      if (b.high > sessionHigh) {
        sessionHigh = b.high;
        sessionHighTimeIst = t;
      }
      if (b.low < sessionLow) {
        sessionLow = b.low;
        sessionLowTimeIst = t;
      }
    }

    if (isLatestBarSession) {
      if (
        st.dayHigh > sessionHigh &&
        Math.abs(st.dayHigh - sessionHigh) / Math.max(1, sessionHigh) <= 0.02
      ) {
        sessionHigh = st.dayHigh;
      }
      if (
        st.dayLow > 0 &&
        st.dayLow < sessionLow &&
        Math.abs(st.dayLow - sessionLow) / Math.max(1, sessionLow) <= 0.02
      ) {
        sessionLow = st.dayLow;
      }
    }

    let entryIdx = 0;
    if (fromTimeIst && /^\d{2}:\d{2}:\d{2}$/.test(fromTimeIst)) {
      const hh = Number(fromTimeIst.slice(0, 2));
      const mm = Number(fromTimeIst.slice(3, 5));
      const bucketMin = Math.floor(mm / 5) * 5;
      const bucketStr = `${String(hh).padStart(2, '0')}:${String(bucketMin).padStart(2, '0')}:00`;
      const exactIdx = dayBars.findIndex((b) => toIstTime(b.ts) === bucketStr);
      if (exactIdx >= 0) {
        entryIdx = exactIdx;
      } else {
        const nextIdx = dayBars.findIndex((b) => toIstTime(b.ts) >= bucketStr);
        entryIdx = nextIdx >= 0 ? nextIdx : dayBars.length - 1;
      }
    }

    const entryBar = dayBars[entryIdx];
    const entryBarTimeIst = toIstTime(entryBar.ts);
    const entryTimeIst =
      fromTimeIst &&
      /^\d{2}:\d{2}:\d{2}$/.test(fromTimeIst) &&
      fromTimeIst >= '09:15:00' &&
      fromTimeIst <= '15:30:00'
        ? fromTimeIst
        : entryBarTimeIst;
    const entryPrice =
      entryIdx === 0 ? sessionOpen : Number(entryBar.open.toFixed(2));

    let peakPrice = entryPrice;
    let peakTimeIst = entryTimeIst;
    let worstPrice = entryPrice;
    let worstTimeIst = entryTimeIst;

    for (let i = entryIdx; i < dayBars.length; i++) {
      const b = dayBars[i];
      const t = toIstTime(b.ts);
      if (side === 'CE') {
        if (b.high > peakPrice) {
          peakPrice = b.high;
          peakTimeIst = t;
        }
        if (b.low < worstPrice) {
          worstPrice = b.low;
          worstTimeIst = t;
        }
      } else {
        if (b.low < peakPrice) {
          peakPrice = b.low;
          peakTimeIst = t;
        }
        if (b.high > worstPrice) {
          worstPrice = b.high;
          worstTimeIst = t;
        }
      }
    }

    // Snap peak/worst to exchange dayHigh/dayLow ONLY if the session extreme happened AT OR AFTER entryBarTimeIst
    if (isLatestBarSession) {
      if (side === 'CE') {
        if (
          sessionHighTimeIst >= entryBarTimeIst &&
          st.dayHigh > peakPrice &&
          Math.abs(st.dayHigh - peakPrice) / Math.max(1, peakPrice) <= 0.02
        ) {
          peakPrice = st.dayHigh;
          peakTimeIst = sessionHighTimeIst;
        }
        if (
          sessionLowTimeIst >= entryBarTimeIst &&
          st.dayLow > 0 &&
          st.dayLow < worstPrice &&
          Math.abs(st.dayLow - worstPrice) / Math.max(1, worstPrice) <= 0.02
        ) {
          worstPrice = st.dayLow;
          worstTimeIst = sessionLowTimeIst;
        }
      } else {
        if (
          sessionLowTimeIst >= entryBarTimeIst &&
          st.dayLow > 0 &&
          st.dayLow < peakPrice &&
          Math.abs(st.dayLow - peakPrice) / Math.max(1, peakPrice) <= 0.02
        ) {
          peakPrice = st.dayLow;
          peakTimeIst = sessionLowTimeIst;
        }
        if (
          sessionHighTimeIst >= entryBarTimeIst &&
          st.dayHigh > worstPrice &&
          Math.abs(st.dayHigh - worstPrice) / Math.max(1, worstPrice) <= 0.02
        ) {
          worstPrice = st.dayHigh;
          worstTimeIst = sessionHighTimeIst;
        }
      }
    }

    const latestBar = dayBars[dayBars.length - 1];
    const strikeStep = inferStrikeStep(entryPrice);

    return {
      sessionOpen: Number(sessionOpen.toFixed(2)),
      sessionHigh: Number(sessionHigh.toFixed(2)),
      sessionHighTimeIst,
      sessionLow: Number(sessionLow.toFixed(2)),
      sessionLowTimeIst,
      entryPrice: Number(entryPrice.toFixed(2)),
      entryTimeIst,
      peakPrice: Number(peakPrice.toFixed(2)),
      peakTimeIst,
      worstPrice: Number(worstPrice.toFixed(2)),
      worstTimeIst,
      latestBarHigh: Number(latestBar.high.toFixed(2)),
      latestBarLow: Number(latestBar.low.toFixed(2)),
      latestBarTimeIst: toIstTime(latestBar.ts),
      strikeStep,
      lotSize: st.meta.lotSize,
      ivPct: st.option.ivPct > 0 ? st.option.ivPct : 28,
      barCount: dayBars.length,
    };
  }

  /**
   * For mid-day server restarts (when W1-W4 recorder booted after 09:20 IST and a stock has no
   * explicit positional/m5-streak detection time), find the earliest real NSE 5-minute bar on
   * `dateIso` where the stock broke out in `side` direction so entry & peak are anchored to the
   * true morning breakout rather than the mid-day boot timestamp.
   */
  public findEarliestBreakoutBarIst(
    symbol: string,
    dateIso: string,
    side: Side
  ): string | null {
    const st = this.states.get(symbol);
    if (!st || !st.bars5m || st.bars5m.length === 0) return null;

    const toIstDate = (ts: number) => new Date(ts + 19800 * 1000).toISOString().slice(0, 10);
    const toIstTime = (ts: number) => new Date(ts + 19800 * 1000).toISOString().slice(11, 19);

    const dayBars = st.bars5m
      .filter(
        (b) =>
          isNseMarketHoursIst(b.ts) &&
          toIstDate(b.ts) === dateIso &&
          b.open > 0 &&
          b.close > 0
      )
      .sort((a, b) => a.ts - b.ts);

    if (dayBars.length === 0) return null;

    const latestAllBar = st.bars5m[st.bars5m.length - 1];
    const isLatestBarSession =
      st.isLiveSynced && latestAllBar && toIstDate(latestAllBar.ts) === dateIso;
    const open0 =
      isLatestBarSession &&
      st.openPrice > 0 &&
      Math.abs(st.openPrice - dayBars[0].open) / dayBars[0].open <= 0.05
        ? st.openPrice
        : dayBars[0].open;
    const prevClose = st.prevClose > 0 ? st.prevClose : open0;

    // 1. Opening gap + immediate continuation in side direction right at 09:15
    const b0 = dayBars[0];
    if (
      side === 'CE' &&
      ((open0 >= prevClose * 1.005 && b0.close >= open0 * 1.002) || b0.close >= open0 * 1.008)
    ) {
      return toIstTime(b0.ts);
    }
    if (
      side === 'PE' &&
      ((open0 <= prevClose * 0.995 && b0.close <= open0 * 0.998) || b0.close <= open0 * 0.992)
    ) {
      return toIstTime(b0.ts);
    }

    // 2. Earliest 5m candle expanding >= 0.6% from open in side direction with directional body
    for (const b of dayBars) {
      if (side === 'CE') {
        if ((b.close >= open0 * 1.006 && b.close > b.open) || b.close >= open0 * 1.01) {
          return toIstTime(b.ts);
        }
      } else {
        if ((b.close <= open0 * 0.994 && b.close < b.open) || b.close <= open0 * 0.99) {
          return toIstTime(b.ts);
        }
      }
    }

    // 3. Fallback: earliest bar closing in side direction past open
    for (const b of dayBars) {
      if (side === 'CE' && b.close > open0 * 1.002) return toIstTime(b.ts);
      if (side === 'PE' && b.close < open0 * 0.998) return toIstTime(b.ts);
    }

    return toIstTime(dayBars[0].ts);
  }

  /**
   * Computes exact intraday Option Bottom (Low) -> Option Peak (High) and matching Spot Bottom -> Peak
   * directly from the EXACT same `buildOptionCandlesFromCash` 5-minute option series rendered on
   * the Option Chart (`StockHoverChart` / `StockDetailDrawer`), guaranteeing 100% parity between
   * the Option Chart, W1-W4 cards, Daily Records, and CSV exports.
   */
  public getIntradayOptionChartStats(
    symbol: string,
    dateIso: string,
    side: Side
  ): {
    strike: number;
    optionSymbol: string;
    lotSize: number;
    ivPct: number;
    optOpen: number;
    optBottom: number;
    optBottomTimeIst: string;
    optPeak: number;
    optPeakTimeIst: string;
    dayOptLow: number;
    dayOptHigh: number;
    optGainPerShare: number;
    optGainPct: number;
    peakLotPnlRs: number;
    spotOpen: number;
    spotBottom: number;
    spotPeak: number;
    spotMovePct: number;
    daySpotLow: number;
    daySpotHigh: number;
  } | null {
    const st = this.states.get(symbol);
    if (!st || !st.bars5m || st.bars5m.length === 0) return null;

    const toIstDate = (ts: number) => new Date(ts + 19800 * 1000).toISOString().slice(0, 10);
    const toIstTime = (ts: number) => new Date(ts + 19800 * 1000).toISOString().slice(11, 19);

    const allValid5m = st.bars5m.filter(
      (b) =>
        isNseMarketHoursIst(b.ts) &&
        Number.isFinite(b.open) &&
        b.open > 0 &&
        Number.isFinite(b.high) &&
        b.high > 0 &&
        Number.isFinite(b.low) &&
        b.low > 0 &&
        Number.isFinite(b.close) &&
        b.close > 0
    );
    if (allValid5m.length === 0) return null;

    const dayIndices: number[] = [];
    for (let i = 0; i < allValid5m.length; i++) {
      if (toIstDate(allValid5m[i].ts) === dateIso) dayIndices.push(i);
    }
    if (dayIndices.length === 0) return null;

    const dteDays = this.computeDaysToExpiry();
    const expiryInfo = computeActiveNseMonthlyExpiry();

    // Use the exact displayed Option Contract when side matches (100% identical to Option Chart).
    // For opposite-side historical records, construct an ATM contract at session open with same IV.
    let contract: OptionContractSnapshot = st.option;
    if (st.option.side !== side) {
      const refSpot = allValid5m[dayIndices[0]].open;
      const step = inferStrikeStep(refSpot);
      const strike = Math.round(refSpot / step) * step;
      const sigma = Math.max(0.14, Math.min(0.85, (st.option.ivPct || 28) / 100));
      const latestSpot = allValid5m[allValid5m.length - 1].close;
      const estLtp = Math.max(0.25, this.priceBlackScholes(latestSpot, strike, dteDays, sigma, side));
      contract = {
        ...st.option,
        side,
        strike,
        optionSymbol: `${symbol}${expiryInfo.label}${strike}${side}`,
        ltp: Number(estLtp.toFixed(2)),
      };
    }

    // Build option candles over the EXACT same 375-bar 5m window as getStockDetail so clampedScale is 100% identical!
    const window5m = allValid5m.slice(-375);
    const optCandlesAll = this.buildOptionCandlesFromCash(window5m, contract, dteDays);

    const dayPairs: Array<{ spot: CandleBar; opt: CandleBar; timeIst: string }> = [];
    for (let i = 0; i < window5m.length; i++) {
      if (toIstDate(window5m[i].ts) === dateIso && optCandlesAll[i]) {
        dayPairs.push({
          spot: window5m[i],
          opt: optCandlesAll[i],
          timeIst: toIstTime(window5m[i].ts),
        });
      }
    }
    if (dayPairs.length === 0) return null;

    const latestAllBar = allValid5m[allValid5m.length - 1];
    const isLatestBarSession =
      st.isLiveSynced && latestAllBar && toIstDate(latestAllBar.ts) === dateIso;

    let dayOptLow = Infinity;
    let dayOptHigh = -Infinity;
    let daySpotLow = Infinity;
    let daySpotHigh = -Infinity;

    // Causal Bottom -> Peak scan: finds the exact Option Bottom (Low) followed by its Peak (High)
    // so peak timestamp is ALWAYS >= bottom timestamp and captures the full Bottom-to-Peak move.
    let runMinOpt = Infinity;
    let runMinOptTime = dayPairs[0].timeIst;
    let runMinSpot = side === 'CE' ? dayPairs[0].spot.low : dayPairs[0].spot.high;

    let bestGain = -1;
    let optBottom = dayPairs[0].opt.low;
    let optBottomTimeIst = dayPairs[0].timeIst;
    let optPeak = dayPairs[0].opt.high;
    let optPeakTimeIst = dayPairs[0].timeIst;
    let spotBottom = side === 'CE' ? dayPairs[0].spot.low : dayPairs[0].spot.high;
    let spotPeak = side === 'CE' ? dayPairs[0].spot.high : dayPairs[0].spot.low;

    for (const p of dayPairs) {
      if (p.opt.low < dayOptLow) dayOptLow = p.opt.low;
      if (p.opt.high > dayOptHigh) dayOptHigh = p.opt.high;
      if (p.spot.low < daySpotLow) daySpotLow = p.spot.low;
      if (p.spot.high > daySpotHigh) daySpotHigh = p.spot.high;

      const barSpotBottom = side === 'CE' ? p.spot.low : p.spot.high;
      const barSpotPeak = side === 'CE' ? p.spot.high : p.spot.low;

      if (p.opt.low < runMinOpt) {
        runMinOpt = p.opt.low;
        runMinOptTime = p.timeIst;
        runMinSpot = barSpotBottom;
      }
      const gain = p.opt.high - runMinOpt;
      if (gain > bestGain) {
        bestGain = gain;
        optBottom = runMinOpt;
        optBottomTimeIst = runMinOptTime;
        optPeak = p.opt.high;
        optPeakTimeIst = p.timeIst;
        spotBottom = runMinSpot;
        spotPeak = barSpotPeak;
      }
    }

    // Align spot day high/low with exact exchange dayHigh/dayLow when on latest session
    if (isLatestBarSession) {
      if (
        st.dayHigh > daySpotHigh &&
        Math.abs(st.dayHigh - daySpotHigh) / Math.max(1, daySpotHigh) <= 0.02
      ) {
        daySpotHigh = st.dayHigh;
        if (side === 'CE' && Math.abs(spotPeak - daySpotHigh) / Math.max(1, daySpotHigh) <= 0.005) {
          spotPeak = st.dayHigh;
        }
        if (side === 'PE' && Math.abs(spotBottom - daySpotHigh) / Math.max(1, daySpotHigh) <= 0.005) {
          spotBottom = st.dayHigh;
        }
      }
      if (
        st.dayLow > 0 &&
        st.dayLow < daySpotLow &&
        Math.abs(st.dayLow - daySpotLow) / Math.max(1, daySpotLow) <= 0.02
      ) {
        daySpotLow = st.dayLow;
        if (side === 'CE' && Math.abs(spotBottom - daySpotLow) / Math.max(1, daySpotLow) <= 0.005) {
          spotBottom = st.dayLow;
        }
        if (side === 'PE' && Math.abs(spotPeak - daySpotLow) / Math.max(1, daySpotLow) <= 0.005) {
          spotPeak = st.dayLow;
        }
      }
    }

    const spotOpen =
      isLatestBarSession &&
      st.openPrice > 0 &&
      Math.abs(st.openPrice - dayPairs[0].spot.open) / dayPairs[0].spot.open <= 0.05
        ? st.openPrice
        : dayPairs[0].spot.open;

    const cleanOptBottom = Math.max(0.25, Number(optBottom.toFixed(2)));
    const cleanOptPeak = Math.max(cleanOptBottom, Number(optPeak.toFixed(2)));
    const optGainPerShare = Number(Math.max(0, cleanOptPeak - cleanOptBottom).toFixed(2));
    const optGainPct =
      cleanOptBottom > 0 ? Number(((optGainPerShare / cleanOptBottom) * 100).toFixed(2)) : 0;
    const lotSize = st.meta.lotSize > 0 ? st.meta.lotSize : 1;
    const peakLotPnlRs = Math.max(0, Math.round(optGainPerShare * lotSize));
    const spotMovePct =
      spotBottom > 0
        ? Number(
            Math.max(
              0,
              ((side === 'CE' ? spotPeak - spotBottom : spotBottom - spotPeak) / spotBottom) * 100
            ).toFixed(2)
          )
        : 0;

    return {
      strike: contract.strike,
      optionSymbol: contract.optionSymbol,
      lotSize,
      ivPct: contract.ivPct > 0 ? contract.ivPct : 28,
      optOpen: Number(dayPairs[0].opt.open.toFixed(2)),
      optBottom: cleanOptBottom,
      optBottomTimeIst,
      optPeak: cleanOptPeak,
      optPeakTimeIst,
      dayOptLow: Math.max(0.25, Number(dayOptLow.toFixed(2))),
      dayOptHigh: Math.max(0.25, Number(dayOptHigh.toFixed(2))),
      optGainPerShare,
      optGainPct,
      peakLotPnlRs,
      spotOpen: Number(spotOpen.toFixed(2)),
      spotBottom: Number(spotBottom.toFixed(2)),
      spotPeak: Number(spotPeak.toFixed(2)),
      spotMovePct,
      daySpotLow: Number(daySpotLow.toFixed(2)),
      daySpotHigh: Number(daySpotHigh.toFixed(2)),
    };
  }

  private computeRealizedAnnualVol(dailyBars?: CandleBar[]): number | null {
    if (!dailyBars || dailyBars.length < 12) return null;
    const recent = dailyBars.slice(-22);
    const rets: number[] = [];
    for (let i = 1; i < recent.length; i++) {
      if (recent[i - 1].close > 0 && recent[i].close > 0) {
        rets.push(Math.log(recent[i].close / recent[i - 1].close));
      }
    }
    if (rets.length < 8) return null;
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance =
      rets.reduce((a, r) => a + (r - mean) * (r - mean), 0) / Math.max(1, rets.length - 1);
    return Math.sqrt(variance * 252);
  }

  private buildOptionSnapshot(
    meta: FnoStockMeta,
    openPrice: number,
    ltp: number,
    side: Side,
    gapPct: number,
    volBoost: number,
    rng: () => number,
    dailyBars?: CandleBar[]
  ): OptionContractSnapshot {
    const step = inferStrikeStep(ltp);
    const strike = Math.round(ltp / step) * step;
    const optionSymbol = `${meta.symbol}${this.expiryLabel}${strike}${side}`;
    const dteDays = this.computeDaysToExpiry();
    const realizedHv = this.computeRealizedAnnualVol(dailyBars);
    const baseIvPct =
      realizedHv !== null
        ? Math.max(15, Math.min(68, realizedHv * 100 * 1.12 + Math.min(7, Math.abs(gapPct) * 0.45)))
        : Math.max(16, Math.min(55, 22 + rng() * 14 + Math.abs(gapPct) * 1.1));
    const ivPct = Number(baseIvPct.toFixed(1));
    const sigma = ivPct / 100;

    // Evaluate 09:15 Open and live LTP on the exact same (dteDays, sigma) so option P&L is
    // 100% monotonic with spot movement from open (eliminates IV/theta sign flips across all stocks)
    const openStrikePrice = this.priceBlackScholes(openPrice, strike, dteDays, sigma, side);
    const liveStrikePrice = this.priceBlackScholes(ltp, strike, dteDays, sigma, side);
    const firstLtp = Number(Math.max(0.5, openStrikePrice).toFixed(2));
    const curOptLtp = Number(Math.max(0.5, liveStrikePrice).toFixed(2));

    const spreadPct =
      meta.tier === 'LARGE'
        ? 0.004 + rng() * 0.008
        : meta.tier === 'MID'
        ? 0.008 + rng() * 0.015
        : 0.014 + rng() * 0.022;
    const firstAsk = Number((firstLtp * (1 + spreadPct * 0.5)).toFixed(2));
    const halfSpread = Math.max(0.05, curOptLtp * spreadPct * 0.5);
    const bid = Number(Math.max(0.25, curOptLtp - halfSpread).toFixed(2));
    const ask = Number((curOptLtp + halfSpread).toFixed(2));
    const spreadBps = Math.round(((ask - bid) / Math.max(0.5, (ask + bid) / 2)) * 10000);

    const lot = meta.lotSize;
    const lotValue = Math.round(curOptLtp * lot);
    const milestone2kLtp = Number((firstLtp + 2000 / lot).toFixed(2));
    const milestone3kLtp = Number((firstLtp + 3000 / lot).toFixed(2));
    const milestone4kLtp = Number((firstLtp + 4000 / lot).toFixed(2));
    const milestone2kBid = Number((firstAsk + 2000 / lot).toFixed(2));
    const milestone3kBid = Number((firstAsk + 3000 / lot).toFixed(2));
    const milestone4kBid = Number((firstAsk + 4000 / lot).toFixed(2));

    return {
      optionSymbol,
      side,
      strike,
      expiry: this.expiryLabel,
      ltp: curOptLtp,
      lotValue,
      bid,
      ask,
      spreadBps,
      firstLtp,
      firstAsk,
      firstQuoteTimeIst: '09:15:00',
      quoteAgeSec: Number((0.2 + rng() * 1.4).toFixed(1)),
      oi: Math.round((80000 + rng() * 1400000) / lot) * lot,
      oiChangePct: Number(((rng() * 28 - 5) * (volBoost > 1.5 ? 1.3 : 1)).toFixed(1)),
      ivPct,
      vwap: Number(((firstLtp + curOptLtp) / 2).toFixed(2)),
      milestone2kLtp,
      milestone3kLtp,
      milestone4kLtp,
      milestone2kBid,
      milestone3kBid,
      milestone4kBid,
      reached2kLtp: curOptLtp >= milestone2kLtp,
      reached3kLtp: curOptLtp >= milestone3kLtp,
      reached4kLtp: curOptLtp >= milestone4kLtp,
      reached2kBid: bid >= milestone2kBid,
      reached3kBid: bid >= milestone3kBid,
      reached4kBid: bid >= milestone4kBid,
      hypotheticalPnlLtp: Math.round((curOptLtp - firstLtp) * lot),
      hypotheticalPnlAskToBid: Math.round((bid - firstAsk) * lot),
    };
  }

  private buildOptionCandlesFromCash(
    cashBars: CandleBar[],
    option: OptionContractSnapshot,
    dteDays: number
  ): CandleBar[] {
    if (!cashBars || cashBars.length === 0) return [];
    const strike = option.strike;
    const side = option.side;
    const sigma = Math.max(0.12, Math.min(0.85, (option.ivPct || 28) / 100));
    const latestTs = cashBars[cashBars.length - 1].ts;

    const raw = cashBars.map((b) => {
      const daysBack = Math.max(0, (latestTs - b.ts) / 86_400_000);
      const barDte = Math.max(0.25, dteDays + daysBack);
      const pO = Math.max(0.25, this.priceBlackScholes(b.open, strike, barDte, sigma, side));
      const pH = Math.max(0.25, this.priceBlackScholes(b.high, strike, barDte, sigma, side));
      const pL = Math.max(0.25, this.priceBlackScholes(b.low, strike, barDte, sigma, side));
      const pC = Math.max(0.25, this.priceBlackScholes(b.close, strike, barDte, sigma, side));
      return {
        time: b.time,
        ts: b.ts,
        open: pO,
        high: Math.max(pO, pH, pL, pC),
        low: Math.min(pO, pH, pL, pC),
        close: pC,
        volume: Math.max(1, Math.round(b.volume * 0.35)),
      };
    });

    // Smoothly align the series scale so the live last candle matches the exact option LTP
    const lastClose = raw[raw.length - 1]?.close ?? option.ltp;
    const scale = lastClose > 0.25 && option.ltp > 0.25 ? option.ltp / lastClose : 1;
    const clampedScale = Math.max(0.8, Math.min(1.25, scale));
    return raw.map((b, idx) => {
      const isLast = idx === raw.length - 1;
      const o = Number(Math.max(0.25, b.open * clampedScale).toFixed(2));
      const h = Number(Math.max(0.25, b.high * clampedScale).toFixed(2));
      const l = Number(Math.max(0.25, b.low * clampedScale).toFixed(2));
      const c = isLast
        ? Number(Math.max(0.25, option.ltp).toFixed(2))
        : Number(Math.max(0.25, b.close * clampedScale).toFixed(2));
      return {
        ...b,
        open: o,
        high: Number(Math.max(h, o, c).toFixed(2)),
        low: Number(Math.min(l, o, c).toFixed(2)),
        close: c,
      };
    });
  }

  private generateHistoricalBars(
    count: number,
    anchorEndPrice: number,
    vol: number,
    drift: number,
    avgBarVol: number,
    rng: () => number,
    tfLabel: string
  ): CandleBar[] {
    const prices: number[] = [anchorEndPrice];
    for (let i = 1; i < count; i++) {
      const shock = (rng() - 0.5) * 2 * vol + drift;
      const prev = prices[0] / Math.max(0.2, 1 + shock);
      prices.unshift(Math.max(2, prev));
    }
    const bars: CandleBar[] = [];
    const now = Date.now();
    const stepMs =
      tfLabel === 'D'
        ? 86400000
        : tfLabel === '1h'
        ? 3600000
        : tfLabel === '15m'
        ? 900000
        : tfLabel === '5m'
        ? 300000
        : 60000;

    for (let i = 0; i < count; i++) {
      const close = prices[i];
      const open = i === 0 ? close * (1 + (rng() - 0.5) * vol * 0.5) : prices[i - 1];
      const wickUp = Math.abs(rng() * vol * 0.65);
      const wickDn = Math.abs(rng() * vol * 0.65);
      const high = Math.max(open, close) * (1 + wickUp);
      const low = Math.min(open, close) * (1 - wickDn);
      const ts = now - (count - 1 - i) * stepMs;
      const time =
        tfLabel === 'D'
          ? new Date(ts).toISOString().slice(5, 10)
          : formatIstTime(new Date(ts)).slice(0, 5);
      bars.push({
        time,
        ts,
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(Math.max(1, low).toFixed(2)),
        close: Number(close.toFixed(2)),
        volume: Math.max(500, Math.round(avgBarVol * (0.55 + rng() * 1.15))),
      });
    }
    return bars;
  }

  public stepTick(): MarketSnapshotResponse {
    this.tickCount++;
    const nowIst = formatIstTime();

    const hasRealQuotes = Array.from(this.states.values()).some((s) => s.isLiveSynced);

    for (const st of this.states.values()) {
      // Never randomly move simulated stocks once real NSE prices are loaded
      if (!st.isLiveSynced && !hasRealQuotes) {
        const r = st.rng();
        const shock = (r - 0.495) * st.volatilityScale * 0.08 + st.trendBias * 0.35;
        const nextLtp = Number(Math.max(2, st.ltp * (1 + shock)).toFixed(2));
        st.ltp = nextLtp;
        if (nextLtp > st.dayHigh) st.dayHigh = nextLtp;
        if (nextLtp < st.dayLow) st.dayLow = nextLtp;

        const shareDelta = Math.round(
          st.avgSharesSameMin20d * (0.005 + st.rng() * 0.02)
        );
        st.cashShares += shareDelta;
        st.vol60Shares = Math.round(st.vol60Shares * 0.88 + shareDelta * 3.2);

        const nowMs = Date.now();
        this.upsertLiveCandle(st.bars1m, 60_000, nextLtp, shareDelta, nowMs, false, 780);
        this.upsertLiveCandle(st.bars5m, 300_000, nextLtp, shareDelta, nowMs, false, 375);
        this.upsertLiveCandle(st.bars15m, 900_000, nextLtp, shareDelta, nowMs, false, 200);
        this.upsertLiveCandle(st.hourlyBars, 3_600_000, nextLtp, shareDelta, nowMs, false, 180);
        this.upsertLiveDailyCandle(st, nextLtp, shareDelta, nowMs);
        st.side = nextLtp >= st.prevClose ? 'CE' : 'PE';
      }

      // Dynamically re-evaluate Level Guy Room & roll forward to next DARK/LIGHT target on every tick
      this.applyDynamicLevelGuyRoom(st, nowIst);

      const opt = st.option;
      const dteDays = this.computeDaysToExpiry();
      const sigma = Math.max(0.14, Math.min(0.9, (opt.ivPct || 28) / 100));
      const newFirstLtp = Number(
        Math.max(0.5, this.priceBlackScholes(st.openPrice, opt.strike, dteDays, sigma, opt.side)).toFixed(2)
      );
      const newOptLtp = Number(
        Math.max(0.5, this.priceBlackScholes(st.ltp, opt.strike, dteDays, sigma, opt.side)).toFixed(2)
      );
      const spreadFrac = opt.spreadBps / 10000;
      const halfSpr = Math.max(0.05, newOptLtp * (spreadFrac * 0.5));
      const lot = st.meta.lotSize;
      if (opt.firstLtp !== newFirstLtp) {
        opt.firstLtp = newFirstLtp;
        opt.firstAsk = Number((newFirstLtp * (1 + spreadFrac * 0.5)).toFixed(2));
        opt.milestone2kLtp = Number((newFirstLtp + 2000 / lot).toFixed(2));
        opt.milestone3kLtp = Number((newFirstLtp + 3000 / lot).toFixed(2));
        opt.milestone4kLtp = Number((newFirstLtp + 4000 / lot).toFixed(2));
        opt.milestone2kBid = Number((opt.firstAsk + 2000 / lot).toFixed(2));
        opt.milestone3kBid = Number((opt.firstAsk + 3000 / lot).toFixed(2));
        opt.milestone4kBid = Number((opt.firstAsk + 4000 / lot).toFixed(2));
      }
      opt.ltp = newOptLtp;
      opt.vwap = Number(((opt.firstLtp + newOptLtp) / 2).toFixed(2));
      opt.lotValue = Math.round(newOptLtp * lot);
      opt.bid = Number(Math.max(0.25, newOptLtp - halfSpr).toFixed(2));
      opt.ask = Number((newOptLtp + halfSpr).toFixed(2));
      opt.quoteAgeSec = Number((0.2 + st.rng() * 0.8).toFixed(1));

      opt.reached2kLtp = opt.reached2kLtp || opt.ltp >= opt.milestone2kLtp;
      opt.reached3kLtp = opt.reached3kLtp || opt.ltp >= opt.milestone3kLtp;
      opt.reached4kLtp = opt.reached4kLtp || opt.ltp >= opt.milestone4kLtp;
      opt.reached2kBid = opt.reached2kBid || opt.bid >= opt.milestone2kBid;
      opt.reached3kBid = opt.reached3kBid || opt.bid >= opt.milestone3kBid;
      opt.reached4kBid = opt.reached4kBid || opt.bid >= opt.milestone4kBid;
      opt.hypotheticalPnlLtp = Math.round((opt.ltp - opt.firstLtp) * lot);
      opt.hypotheticalPnlAskToBid = Math.round((opt.bid - opt.firstAsk) * lot);
      st.lastTickIst = nowIst;
    }

    const snap = this.recomputeSnapshot();
    this.evaluateLiveAlerts(snap.stocks, nowIst);
    return snap;
  }

  private buildFiveDayHistory(st: InternalStockState): {
    history: DailySessionHistoryItem[];
    oiTotal: number | null;
    oiChange1dPct: number | null;
    oiChange5dPct: number | null;
    deliveryPct: number | null;
    delivery5dAvgPct: number | null;
    deliveryQty: number | null;
  } {
    const oiList = st.oiHistory;
    const delivList = st.deliveryHistory;

    const oiByDate = new Map<string, NseDayOiEntry>();
    for (const o of oiList) oiByDate.set(o.isoDate, o);
    const delivByDate = new Map<string, NseDayDeliveryEntry>();
    for (const d of delivList) delivByDate.set(d.isoDate, d);

    // Combine chronological dates from deliveryHistory (or dailyBars) for at least 5 trading days
    const baseDates = delivList.length >= 5
      ? delivList.slice(-6)
      : st.dailyBars.slice(-6).map((b) => ({
          dateLabel: b.time,
          isoDate: new Date(b.ts).toISOString().slice(0, 10),
          deliveryPct: null as number | null,
          deliveryQty: null as number | null,
          closePrice: b.close,
          tradedQty: b.volume,
        }));

    const history: DailySessionHistoryItem[] = [];
    const avgVol = Math.max(1, st.avgShares200d);

    for (let i = 0; i < baseDates.length; i++) {
      const d = baseDates[i];
      const prevD = i > 0 ? baseDates[i - 1] : null;
      const oiCur = oiByDate.get(d.isoDate) ?? oiList[i] ?? null;
      const oiPrev = prevD ? (oiByDate.get(prevD.isoDate) ?? oiList[i - 1] ?? null) : null;

      const oiChangePct =
        oiCur && oiPrev && oiPrev.oi > 0
          ? Number((((oiCur.oi - oiPrev.oi) / oiPrev.oi) * 100).toFixed(2))
          : null;

      const changePct =
        prevD && prevD.closePrice > 0
          ? Number((((d.closePrice - prevD.closePrice) / prevD.closePrice) * 100).toFixed(2))
          : 0;

      history.push({
        date: d.dateLabel,
        close: d.closePrice,
        changePct,
        volume: d.tradedQty,
        rvol: Number((d.tradedQty / avgVol).toFixed(2)),
        oi: oiCur ? oiCur.oi : null,
        oiChangePct,
        deliveryPct: d.deliveryPct,
        deliveryQty: d.deliveryQty,
      });
    }

    // Keep last 5+ days cleanly
    const last5 = history.slice(-5);

    const latestOi = oiList[oiList.length - 1]?.oi ?? null;
    const prevOi = oiList.length >= 2 ? oiList[oiList.length - 2]?.oi ?? null : null;
    const first5dOi = oiList.length >= 5 ? oiList[oiList.length - 5]?.oi ?? null : oiList[0]?.oi ?? null;

    const oiChange1dPct =
      latestOi !== null && prevOi !== null && prevOi > 0
        ? Number((((latestOi - prevOi) / prevOi) * 100).toFixed(2))
        : null;
    const oiChange5dPct =
      latestOi !== null && first5dOi !== null && first5dOi > 0
        ? Number((((latestOi - first5dOi) / first5dOi) * 100).toFixed(2))
        : null;

    const latestDeliv = delivList[delivList.length - 1] ?? null;
    const last5DelivVals = delivList.slice(-5).map((x) => x.deliveryPct);
    const delivery5dAvgPct =
      last5DelivVals.length > 0
        ? Number(
            (last5DelivVals.reduce((a, b) => a + b, 0) / last5DelivVals.length).toFixed(2)
          )
        : null;

    return {
      history: last5,
      oiTotal: latestOi,
      oiChange1dPct,
      oiChange5dPct,
      deliveryPct: latestDeliv ? latestDeliv.deliveryPct : null,
      delivery5dAvgPct,
      deliveryQty: latestDeliv ? latestDeliv.deliveryQty : null,
    };
  }

  private recomputeSnapshot(): MarketSnapshotResponse {
    const nowIst = formatIstTime();
    const rawRows: StockAnalyticsRow[] = [];

    for (const st of this.states.values()) {
      const gapPct = Number((((st.openPrice - st.prevClose) / st.prevClose) * 100).toFixed(2));
      const liveChangePct = Number((((st.ltp - st.prevClose) / st.prevClose) * 100).toFixed(2));
      const pinchHold: PinchHold = st.ySide === st.side ? 'PINCH' : 'HOLD';

      const rvolRaw200 = this.specialSessionNaRvol
        ? null
        : Number((st.cashShares / Math.max(1, st.avgShares200d)).toFixed(2));
      const rvolTm20 = this.specialSessionNaRvol
        ? null
        : Number((st.cashShares / Math.max(1, st.avgSharesSameMin20d)).toFixed(2));
      const rvolAccelMetrics = this.computeRvolAccelerationMetrics(st, gapPct, liveChangePct, rvolTm20);
      const vol60Burst = rvolAccelMetrics.computedVol60Burst;
      const turnoverCr = Number(((st.cashShares * st.ltp) / 1e7).toFixed(2));

      const rvolComponent = rvolTm20 !== null ? rvolTm20 * 24 : 0;
      const sharesComponent =
        Math.log10(Math.max(1000, st.cashShares)) * 11 + (st.cashShares > 75000 ? 15 : 0);
      const gapComponent = Math.abs(liveChangePct) * 8.5;
      const surgeBonus =
        (rvolAccelMetrics.lateStartSurge ? 16 : 0) +
        (rvolAccelMetrics.rvolTrend === 'SURGING'
          ? 12
          : rvolAccelMetrics.rvolTrend === 'RISING'
          ? 5
          : 0);
      const activityScore = Number(
        (Math.max(rvolComponent, sharesComponent) + gapComponent + surgeBonus).toFixed(2)
      );

      const atr14 = Number(computeATR(st.dailyBars, 14).toFixed(2));
      const atrPct = Number(((atr14 / Math.max(1, st.ltp)) * 100).toFixed(2));
      const intradayRangePct = Number(
        (((st.dayHigh - st.dayLow) / Math.max(1, st.ltp)) * 100).toFixed(2)
      );
      const vwap = Number(computeVWAP(st.bars5m.slice(-18)).toFixed(2));
      const vwapDistPct = Number((((st.ltp - vwap) / Math.max(1, vwap)) * 100).toFixed(2));

      let microBadge: MicroBadge = 'QUIET';
      const inSideDirectionVsOpen =
        st.side === 'CE' ? st.ltp > st.openPrice : st.ltp < st.openPrice;
      const rejectedVsVwap =
        (st.side === 'CE' && vwapDistPct < -0.35) || (st.side === 'PE' && vwapDistPct > 0.35);

      if (!inSideDirectionVsOpen || rejectedVsVwap) {
        microBadge = 'REJECT';
      } else if (vol60Burst >= 2.8 && Math.abs(liveChangePct) >= 0.8) {
        microBadge = 'BREAK';
      } else if (st.side === 'CE' && st.ltp > vwap && liveChangePct > 0.35) {
        microBadge = 'HOLD';
      } else if (st.side === 'PE' && st.ltp < vwap && liveChangePct < -0.35) {
        microBadge = 'HOLD';
      } else if (vol60Burst >= 1.8 && Math.abs(vwapDistPct) < 0.35) {
        microBadge = 'ABSORB';
      } else if (st.cashShares > 100000) {
        microBadge = 'RELOAD';
      }

      const liveRoomPoints =
        st.cashTarget !== null
          ? Number((st.side === 'CE' ? st.cashTarget - st.ltp : st.ltp - st.cashTarget).toFixed(2))
          : null;
      const liveRoomPct =
        liveRoomPoints !== null
          ? Number(((100 * liveRoomPoints) / Math.max(1, st.ltp)).toFixed(2))
          : null;
      const minRoomRequired = st.ltp <= 700 ? 5 : st.ltp <= 2000 ? 10 : 20;

      const c1 = st.bars1m.map((b) => b.close);
      const c5 = st.bars5m.map((b) => b.close);
      const c15 = st.bars15m.map((b) => b.close);
      const c30 = this.aggregateBars(st.bars15m, 1800).map((b) => b.close);
      const c1h = st.hourlyBars.map((b) => b.close);
      const c4h = this.aggregateNse4hBars(st.hourlyBars).map((b) => b.close);
      const dailyWithLive = this.getDailyBarsWithLiveToday(st);
      const weeklyMetrics = this.computeWeeklyVolumeAndTurnoverMetrics(dailyWithLive);
      const monthlyRsi = this.computeMonthlyRsiSummary(dailyWithLive);
      const c1d = dailyWithLive.map((b) => b.close);
      const c1w = this.aggregateWeeklyBars(dailyWithLive).map((b) => b.close);

      const mtfRsi: Record<Timeframe, RsiTimeframeData> = {
        '1m': computeRsiSnapshot('1m', c1, 7),
        '5m': computeRsiSnapshot('5m', c5, 7),
        '15m': computeRsiSnapshot('15m', c15, 7),
        '30m': computeRsiSnapshot('30m', c30, 4),
        '1h': computeRsiSnapshot('1h', c1h, 8),
        '4h': computeRsiSnapshot('4h', c4h, 3),
        '1D': computeRsiSnapshot('1D', c1d, 9),
        '1W': computeRsiSnapshot('1W', c1w, 6),
      };

      const tfList: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W'];
      const mtfBullishCount = tfList.filter((tf) => mtfRsi[tf].rsi14 >= 55).length;
      const mtfBearishCount = tfList.filter((tf) => mtfRsi[tf].rsi14 <= 45).length;
      const maxRsi10CandlesGt70 = Math.max(
        mtfRsi['1m'].candlesGt70Last10,
        mtfRsi['5m'].candlesGt70Last10,
        mtfRsi['15m'].candlesGt70Last10,
        mtfRsi['1h'].candlesGt70Last10,
        mtfRsi['4h'].candlesGt70Last10,
        mtfRsi['1D'].candlesGt70Last10,
        mtfRsi['1W'].candlesGt70Last10
      );
      const maxRsi10CandlesLt30 = Math.max(
        mtfRsi['1m'].candlesLt30Last10,
        mtfRsi['5m'].candlesLt30Last10,
        mtfRsi['15m'].candlesLt30Last10,
        mtfRsi['1h'].candlesLt30Last10,
        mtfRsi['4h'].candlesLt30Last10,
        mtfRsi['1D'].candlesLt30Last10,
        mtfRsi['1W'].candlesLt30Last10
      );

      const rsi15mAboveDailySma = mtfRsi['15m'].rsi14 > mtfRsi['1D'].rsiSma;
      const dailyWeeklyRsiRising = mtfRsi['1D'].slope > 0 && mtfRsi['1W'].slope >= 0;
      const rsi25Cross70 = st.prevRsi25_5s < 70 && st.rsi25_5s >= 70;

      const ema9Arr = computeEMA(c15, 9);
      const ema21Arr = computeEMA(c15, 21);
      const sma20Arr = computeSMA(c15, 20);
      const sma50Arr = computeSMA(c1h, 50);
      const sma200Arr = computeSMA(c1d, 200);
      const vwapArr = c15.map((_, idx) => {
        const slice = st.bars15m.slice(Math.max(0, idx - 12), idx + 1);
        return computeVWAP(slice);
      });

      const ema9 = Number((ema9Arr[ema9Arr.length - 1] ?? st.ltp).toFixed(2));
      const ema21 = Number((ema21Arr[ema21Arr.length - 1] ?? st.ltp).toFixed(2));
      const sma20 = Number((sma20Arr[sma20Arr.length - 1] ?? st.ltp).toFixed(2));
      const sma50 = Number((sma50Arr[sma50Arr.length - 1] ?? st.ltp).toFixed(2));
      const sma200 = Number((sma200Arr[sma200Arr.length - 1] ?? st.ltp).toFixed(2));

      const maCrossovers: MaCrossoverSignal[] = [
        detectMaCross('EMA 9/21', '15m', ema9Arr, ema21Arr),
        detectMaCross('SMA 20/50', '1h', computeSMA(c1h, 20), sma50Arr),
        detectMaCross('EMA 20/VWAP', '15m', computeEMA(c15, 20), vwapArr),
        detectMaCross('SMA 50/200', '1D', computeSMA(c1d, 20), sma200Arr),
      ];

      const primaryMaSignal =
        maCrossovers.find((m) => m.type === 'BULLISH_CROSS' || m.type === 'BEARISH_CROSS') ??
        maCrossovers[0];

      // 20D, 5D & 1D (PDH/PDL) High/Low Breakout detection (shared by Positional & Intraday Gap Board)
      const prev20d = st.dailyBars.slice(-21, -1);
      const prev5d = st.dailyBars.slice(-6, -1);
      const prev1dBar = st.dailyBars.length >= 2 ? st.dailyBars[st.dailyBars.length - 2] : null;
      const high20d = prev20d.length > 0 ? Math.max(...prev20d.map((b) => b.high)) : st.prevClose * 1.03;
      const low20d = prev20d.length > 0 ? Math.min(...prev20d.map((b) => b.low)) : st.prevClose * 0.97;
      const high5d = prev5d.length > 0 ? Math.max(...prev5d.map((b) => b.high)) : st.prevClose * 1.01;
      const low5d = prev5d.length > 0 ? Math.min(...prev5d.map((b) => b.low)) : st.prevClose * 0.99;
      const high1d = prev1dBar ? prev1dBar.high : st.prevClose * 1.005;
      const low1d = prev1dBar ? prev1dBar.low : st.prevClose * 0.995;

      // Exact real trading-day breakout span & 52W proximity from full 2Y st.dailyBars
      const dBars = st.dailyBars;
      const dLen = dBars.length;
      let ceBoDays = 0;
      for (let i = dLen - 1; i >= 0; i--) {
        if (st.ltp > dBars[i].high) ceBoDays++;
        else break;
      }
      let peBoDays = 0;
      for (let i = dLen - 1; i >= 0; i--) {
        if (st.ltp < dBars[i].low) peBoDays++;
        else break;
      }
      const slice52 = dLen > 252 ? dBars.slice(-252) : dBars;
      let p52H = -Infinity;
      let p52L = Infinity;
      for (const b of slice52) {
        if (b.high > p52H) p52H = b.high;
        if (b.low < p52L) p52L = b.low;
      }
      if (!Number.isFinite(p52H) || p52H <= 0) p52H = Math.max(st.ltp, st.prevClose);
      if (!Number.isFinite(p52L) || p52L <= 0) p52L = Math.min(st.ltp, st.prevClose);
      const dist52H = Number((((st.ltp - p52H) / Math.max(0.01, p52H)) * 100).toFixed(2));
      const dist52L = Number((((st.ltp - p52L) / Math.max(0.01, p52L)) * 100).toFixed(2));
      const hasYr = slice52.length >= 200;
      const isNew52wHigh = st.ltp > p52H && hasYr;
      const isNew52wLow = st.ltp < p52L && hasYr;
      const isNear52wHigh = !isNew52wHigh && dist52H >= -3.0 && dist52H <= 0;
      const isNear52wLow = !isNew52wLow && dist52L <= 3.0 && dist52L >= 0;
      const bhSide: Side =
        ceBoDays > 0 && ceBoDays >= peBoDays
          ? 'CE'
          : peBoDays > 0
          ? 'PE'
          : isNear52wHigh && !isNear52wLow
          ? 'CE'
          : isNear52wLow && !isNear52wHigh
          ? 'PE'
          : st.side;
      const bhDays = bhSide === 'CE' ? ceBoDays : peBoDays;
      const bhSpanLabel =
        bhSide === 'CE' && ceBoDays >= dLen && dLen >= 450
          ? `2Y High (${dLen}D)`
          : bhSide === 'PE' && peBoDays >= dLen && dLen >= 450
          ? `2Y Low (${dLen}D)`
          : bhDays >= 252
          ? `52W+ (${bhDays}D)`
          : bhDays >= 42
          ? `${(bhDays / 21).toFixed(1)}M (${bhDays}D)`
          : bhDays >= 20
          ? `1M+ (${bhDays}D)`
          : isNear52wHigh
          ? `Near 52W H (${dist52H.toFixed(1)}%)`
          : isNear52wLow
          ? `Near 52W L (+${dist52L.toFixed(1)}%)`
          : bhDays > 0
          ? `${bhDays}D`
          : 'Range';
      const breakoutHorizon = {
        side: bhSide,
        breakoutDays: bhDays,
        spanLabel: bhSpanLabel,
        isNew52wHigh,
        isNew52wLow,
        isNear52wHigh,
        isNear52wLow,
        distTo52wHighPct: dist52H,
        distTo52wLowPct: dist52L,
      };

      let positionalBreakoutType: PositionalBreakoutType = 'NONE';
      let positionalBreakoutLabel = 'Range Bound';

      if (st.ltp > high20d && st.side === 'CE') {
        positionalBreakoutType = '20D_HIGH_BREAK';
        positionalBreakoutLabel = `20D High Breakout (> ₹${high20d.toFixed(1)})`;
      } else if (st.ltp < low20d && st.side === 'PE') {
        positionalBreakoutType = '20D_LOW_BREAK';
        positionalBreakoutLabel = `20D Low Breakdown (< ₹${low20d.toFixed(1)})`;
      } else if (st.ltp > high5d && st.side === 'CE') {
        positionalBreakoutType = '5D_HIGH_BREAK';
        positionalBreakoutLabel = `5D High Breakout (> ₹${high5d.toFixed(1)})`;
      } else if (st.ltp < low5d && st.side === 'PE') {
        positionalBreakoutType = '5D_LOW_BREAK';
        positionalBreakoutLabel = `5D Low Breakdown (< ₹${low5d.toFixed(1)})`;
      } else if (st.ltp > high1d && st.side === 'CE') {
        positionalBreakoutType = '1D_HIGH_BREAK';
        positionalBreakoutLabel = `1D High Breakout (> ₹${high1d.toFixed(1)})`;
      } else if (st.ltp < low1d && st.side === 'PE') {
        positionalBreakoutType = '1D_LOW_BREAK';
        positionalBreakoutLabel = `1D Low Breakdown (< ₹${low1d.toFixed(1)})`;
      } else if (
        ((st.clearedLevelPrice !== null && st.roomAlertStage !== 'PULLBACK_RETEST') ||
          st.roomStatus === 'TARGET_TOUCHED') &&
        (st.clearedLevelSource ?? st.targetSource) === 'DARK'
      ) {
        positionalBreakoutType = 'DARK_LVL_BREAK';
        const brokePx = st.clearedLevelPrice ?? st.cashTarget;
        positionalBreakoutLabel = `DARK Level Break (₹${brokePx?.toFixed(1)})`;
      } else {
        const positionalMaSignal = maCrossovers.find(
          (m) =>
            (m.timeframe === '1D' || m.timeframe === '1h') &&
            ((st.side === 'CE' && m.type === 'BULLISH_CROSS') ||
              (st.side === 'PE' && m.type === 'BEARISH_CROSS'))
        );
        if (positionalMaSignal) {
          positionalBreakoutType = 'MA_CROSS_BREAK';
          positionalBreakoutLabel = `${positionalMaSignal.pair} Crossover (${positionalMaSignal.timeframe})`;
        }
      }

      const instStats = this.buildFiveDayHistory(st);

      const rvolCheck = rvolTm20 !== null ? rvolTm20 > 1.5 : vol60Burst > 1.5;
      const rsiExtremePass =
        (st.side === 'CE' && maxRsi10CandlesGt70 >= 5) ||
        (st.side === 'PE' && maxRsi10CandlesLt30 >= 5) ||
        mtfBullishCount >= 5 ||
        mtfBearishCount >= 5;
      const positionalBreakoutConfirmed =
        positionalBreakoutType !== 'NONE' &&
        rvolCheck &&
        st.cashShares > 50000 &&
        rsiExtremePass;

      let score = 20;
      const reasons: string[] = [];
      if (Math.abs(liveChangePct) >= 0.5) {
        score += 14;
        reasons.push(`Gap ${liveChangePct >= 0 ? '+' : ''}${liveChangePct}%`);
      }
      if (st.cashShares >= 50000) {
        score += 14;
        reasons.push(`${(st.cashShares / 1000).toFixed(0)}k shares`);
      }
      if ((rvolTm20 !== null && rvolTm20 > 1.5) || vol60Burst >= 2.0) {
        score += 14;
        reasons.push(rvolTm20 !== null ? `TM-RVOL ${rvolTm20}x` : `VOL60 ${vol60Burst}x`);
      }
      if (rvolAccelMetrics.lateStartSurge) {
        score += 14;
        reasons.push(
          `Late-Start Surge (${rvolAccelMetrics.rvolAcceleration.toFixed(1)}x 5m vol${
            rvolAccelMetrics.rvolRisingBars >= 2 ? `, ${rvolAccelMetrics.rvolRisingBars}b` : ''
          })`
        );
      } else if (rvolAccelMetrics.rvolTrend === 'SURGING') {
        score += 10;
        reasons.push(`Surging RVOL (${rvolAccelMetrics.rvolAcceleration.toFixed(1)}x 5m)`);
      } else if (rvolAccelMetrics.rvolTrend === 'RISING') {
        score += 5;
        reasons.push(`Rising RVOL (${rvolAccelMetrics.rvolAcceleration.toFixed(1)}x 5m)`);
      }
      if (
        st.roomStatus === 'ROOM_AVAILABLE' &&
        st.roomAlertStage !== 'PULLBACK_RETEST' &&
        liveRoomPoints !== null &&
        liveRoomPoints >= minRoomRequired
      ) {
        score += st.roomAlertStage === 'NEXT_LEVEL_ROLLOVER' ? 14 : 12;
        if (st.roomAlertStage === 'NEXT_LEVEL_ROLLOVER' && st.clearedLevelPrice !== null) {
          reasons.push(
            `Cleared ₹${st.clearedLevelPrice.toFixed(1)} → +${liveRoomPoints.toFixed(1)}pt ${st.targetSource} room`
          );
        } else {
          reasons.push(`${liveRoomPoints.toFixed(1)}pt ${st.targetSource} open room`);
        }
      } else if (st.roomAlertStage === 'PULLBACK_RETEST') {
        score -= 8;
        reasons.push('Counter-trend bounce / retest');
      }
      const alignedCount = st.side === 'CE' ? mtfBullishCount : mtfBearishCount;
      if (alignedCount >= 4) {
        score += 12;
        reasons.push(`MTF RSI ${alignedCount}/7 ${st.side === 'CE' ? 'Bull' : 'Bear'}`);
      }
      if (positionalBreakoutType !== 'NONE') {
        score += 10;
        reasons.push(positionalBreakoutLabel);
      }
      if (instStats.deliveryPct !== null && instStats.deliveryPct >= 45) {
        score += 4;
      }
      const breakoutScore = Math.min(99, Math.round(score));

      const c15ForRsi10 = st.bars15m.map((b) => b.close);
      const rsi10Series15m = computeWilderRSI(c15ForRsi10, 10);
      const rsi10_15m = Number(
        (rsi10Series15m[rsi10Series15m.length - 1] ?? mtfRsi['15m'].rsi14).toFixed(1)
      );
      const rsi10_15mPrev = Number(
        (rsi10Series15m[rsi10Series15m.length - 2] ?? rsi10_15m).toFixed(1)
      );
      let rsi10_15mStreakGt70 = 0;
      for (let idx = rsi10Series15m.length - 1; idx >= 0; idx--) {
        if (rsi10Series15m[idx] > 70) rsi10_15mStreakGt70++;
        else break;
      }
      const rsi10_15mJustCrossed70 =
        rsi10_15m > 70 && (rsi10_15mPrev <= 70 || rsi10_15mStreakGt70 <= 2);

      // Background Positional Holding + 5m (8-candle) & 1m (10-candle) Alert Engine (CE & exact PE Reflection):
      // Positional Core (6 checks + adjustable RVOL & Cash Shares):
      //   CE: Price > Daily SMA(20), SMA(200), Supertrend(7,3) BULL + Daily RSI(6) > 70 + 1H RSI(5) > 70 + 1H ATM CE Option RSI(10) > 70
      //   PE: Price < Daily SMA(20), SMA(200), Supertrend(7,3) BEAR + Daily RSI(6) < 30 + 1H RSI(5) < 30 + 1H ATM PE Option RSI(10) > 70
      // Background Alerts on Held Stocks:
      //   5m (8/8 candles >70 CE / <30 PE), 1m (10/10 candles >70 CE / <30 PE), or BOTH aligned!
      const sma20DailyArr = computeSMA(c1d, 20);
      const sma20Daily = Number((sma20DailyArr[sma20DailyArr.length - 1] ?? st.ltp).toFixed(2));
      const sma200Daily = sma200;
      const st73 = computeSupertrend(dailyWithLive, 7, 3);

      const rsi6DailySeries = computeWilderRSI(c1d, 6);
      const rsi9DailySeries = computeWilderRSI(c1d, 9);
      const rsi5_1hSeries = computeWilderRSI(c1h, 5);
      const rsi9_15mSeries = computeWilderRSI(c15, 9);
      const rsi9_5mSeries = computeWilderRSI(c5, 9);
      const rsi14_1mSeries = computeWilderRSI(c1, 14);

      const rsi6Daily = Number((rsi6DailySeries[rsi6DailySeries.length - 1] ?? 50).toFixed(1));
      const rsi9Daily = Number((rsi9DailySeries[rsi9DailySeries.length - 1] ?? 50).toFixed(1));
      const rsi5_1h = Number((rsi5_1hSeries[rsi5_1hSeries.length - 1] ?? 50).toFixed(1));
      const rsi9_15m = Number((rsi9_15mSeries[rsi9_15mSeries.length - 1] ?? 50).toFixed(1));
      const rsi9_5m = Number((rsi9_5mSeries[rsi9_5mSeries.length - 1] ?? 50).toFixed(1));
      const rsi14_1m = Number(
        (rsi14_1mSeries[rsi14_1mSeries.length - 1] ?? mtfRsi['1m'].rsi14).toFixed(1)
      );

      // 1-Hour ATM Option RSI(10) — computed on projected 1H ATM CE and ATM PE option price series
      const h1Slice = st.hourlyBars.slice(-45);
      const atmStrike = st.option.strike;
      const optSigma = Math.max(0.12, Math.min(0.85, (st.option.ivPct || 28) / 100));
      const latestH1Ts = h1Slice[h1Slice.length - 1]?.ts ?? Date.now();
      const baseDte = computeActiveNseMonthlyExpiry().dteDays;
      const ceOpt1hCloses: number[] = [];
      const peOpt1hCloses: number[] = [];
      for (const hb of h1Slice) {
        const daysBack = Math.max(0, (latestH1Ts - hb.ts) / 86_400_000);
        const barDte = Math.max(0.25, baseDte + daysBack);
        ceOpt1hCloses.push(
          Math.max(0.25, this.priceBlackScholes(hb.close, atmStrike, barDte, optSigma, 'CE'))
        );
        peOpt1hCloses.push(
          Math.max(0.25, this.priceBlackScholes(hb.close, atmStrike, barDte, optSigma, 'PE'))
        );
      }
      const rsi10OptCeSeries = computeWilderRSI(ceOpt1hCloses, 10);
      const rsi10OptPeSeries = computeWilderRSI(peOpt1hCloses, 10);
      const rsi5OptCeSeries = computeWilderRSI(ceOpt1hCloses, 5);
      const rsi5OptPeSeries = computeWilderRSI(peOpt1hCloses, 5);
      const rsi10_1hOptCe = Number(
        (rsi10OptCeSeries[rsi10OptCeSeries.length - 1] ?? 50).toFixed(1)
      );
      const rsi10_1hOptPe = Number(
        (rsi10OptPeSeries[rsi10OptPeSeries.length - 1] ?? 50).toFixed(1)
      );
      const rsi5_1hOptCe = Number(
        (rsi5OptCeSeries[rsi5OptCeSeries.length - 1] ?? 50).toFixed(1)
      );
      const rsi5_1hOptPe = Number(
        (rsi5OptPeSeries[rsi5OptPeSeries.length - 1] ?? 50).toFixed(1)
      );

      // Multi-day stock returns (3D, 5D, 10D) & PDH/PDL for Positional Priority — ZGL
      const dlLen = dailyWithLive.length;
      const calcLookbackRet = (daysBack: number): number => {
        if (dlLen <= daysBack) return liveChangePct;
        const refClose = dailyWithLive[dlLen - 1 - daysBack]?.close ?? st.prevClose;
        if (!Number.isFinite(refClose) || refClose <= 0) return liveChangePct;
        return Number((((st.ltp - refClose) / refClose) * 100).toFixed(2));
      };
      const prevCompletedDayBar =
        dlLen >= 2 ? dailyWithLive[dlLen - 2] : dailyWithLive[dlLen - 1];
      const prevDayHigh = Number((prevCompletedDayBar?.high ?? st.prevClose * 1.01).toFixed(2));
      const prevDayLow = Number((prevCompletedDayBar?.low ?? st.prevClose * 0.99).toFixed(2));
      const vol20Slice = dailyWithLive.slice(-21, -1);
      const avgVol20 =
        vol20Slice.length > 0
          ? vol20Slice.reduce((s, b) => s + Math.max(0, b.volume), 0) / vol20Slice.length
          : 0;
      const recent3VolSlice = dailyWithLive.slice(-3);
      const avgVol3 =
        recent3VolSlice.length > 0
          ? recent3VolSlice.reduce((s, b) => s + Math.max(0, b.volume), 0) / recent3VolSlice.length
          : 0;
      const multiSessionVolRatio =
        avgVol20 > 0 ? Number((avgVol3 / avgVol20).toFixed(2)) : 1;

      // Determine exact intraday session breakout candle timestamp strictly from REAL NSE-hours bars (09:15–15:30 IST)
      let sessionBreakoutTsCe: number | null = null;
      let sessionBreakoutSpotCe: number | null = null;
      let sessionBreakoutTsPe: number | null = null;
      let sessionBreakoutSpotPe: number | null = null;
      const latestRealBarTs = st.hasRealIntradayBars
        ? st.bars5m[st.bars5m.length - 1]?.ts ?? st.hourlyBars[st.hourlyBars.length - 1]?.ts ?? Date.now()
        : Date.now();
      const activeSessionIso = new Date(latestRealBarTs + 19800 * 1000).toISOString().slice(0, 10);

      if (st.hasRealIntradayBars && st.ltp > 0) {
        const isValidBarPrice = (p: number) =>
          Number.isFinite(p) && p > 0 && Math.abs(p - st.ltp) / st.ltp <= 0.18;
        const todayBars5m = st.bars5m.filter(
          (b) =>
            isNseMarketHoursIst(b.ts) &&
            new Date(b.ts + 19800 * 1000).toISOString().slice(0, 10) === activeSessionIso &&
            isValidBarPrice(b.close)
        );
        const ceBreakBar =
          todayBars5m.find(
            (b) =>
              b.close > prevDayHigh ||
              (b.close > st.openPrice * 1.007 && b.close > b.open)
          ) ??
          todayBars5m.find((b) => b.close > st.prevClose * 1.008) ??
          null;
        const peBreakBar =
          todayBars5m.find(
            (b) =>
              b.close < prevDayLow ||
              (b.close < st.openPrice * 0.993 && b.close < b.open)
          ) ??
          todayBars5m.find((b) => b.close < st.prevClose * 0.992) ??
          null;

        // Also check earliest real NSE-hours 1H bar today where Option RSI(5) crossed >= 65
        let firstH1OptCeTs: number | null = null;
        let firstH1OptPeTs: number | null = null;
        let firstH1OptCeSpot: number | null = null;
        let firstH1OptPeSpot: number | null = null;
        for (let hi = 0; hi < st.hourlyBars.length; hi++) {
          const hb = st.hourlyBars[hi];
          if (!isNseMarketHoursIst(hb.ts) || !isValidBarPrice(hb.close)) continue;
          const hDate = new Date(hb.ts + 19800 * 1000).toISOString().slice(0, 10);
          if (hDate !== activeSessionIso) continue;
          if (firstH1OptCeTs === null && (rsi5OptCeSeries[hi] ?? 0) >= 65) {
            firstH1OptCeTs = hb.ts;
            firstH1OptCeSpot = hb.close;
          }
          if (firstH1OptPeTs === null && (rsi5OptPeSeries[hi] ?? 0) >= 65) {
            firstH1OptPeTs = hb.ts;
            firstH1OptPeSpot = hb.close;
          }
        }

        sessionBreakoutTsCe = ceBreakBar?.ts ?? firstH1OptCeTs;
        sessionBreakoutSpotCe = ceBreakBar?.close ?? firstH1OptCeSpot;
        sessionBreakoutTsPe = peBreakBar?.ts ?? firstH1OptPeTs;
        sessionBreakoutSpotPe = peBreakBar?.close ?? firstH1OptPeSpot;
      }

      this.positionalAuxCache.set(st.meta.symbol, {
        rsi5_1hOptCe,
        rsi5_1hOptPe,
        ret3dPct: calcLookbackRet(3),
        ret5dPct: calcLookbackRet(5),
        ret10dPct: calcLookbackRet(10),
        prevDayHigh,
        prevDayLow,
        dailyBarsCount: dlLen,
        multiSessionVolRatio,
        allZglLevels: [...st.darkLevels, ...st.lightLevels, ...st.zglLevels],
        sessionBreakoutTsCe,
        sessionBreakoutTsPe,
        sessionBreakoutSpotCe,
        sessionBreakoutSpotPe,
        sessionDateIso: activeSessionIso,
      });

      // 5m 8-candle & 1m 10-candle sustained momentum checks
      const last8_5m = rsi9_5mSeries.slice(-8);
      const last10_1m = rsi14_1mSeries.slice(-10);
      const m5CandlesGt70Of8 = last8_5m.filter((v) => v > 70).length;
      const m5CandlesLt30Of8 = last8_5m.filter((v) => v < 30).length;
      const m1CandlesGt70Of10 = last10_1m.filter((v) => v > 70).length;
      const m1CandlesLt30Of10 = last10_1m.filter((v) => v < 30).length;

      // Exact NSE market-hours alignment timestamps for BOTH CE (>70) and PE (<30) 5m RSI(9) streaks
      // Preserves today's full session appearance history even after a streak cools off or reverses against morning gap!
      const nowMsForStreak = Date.now();
      const isLiveMarketNow = isNseMarketHoursIst(nowMsForStreak);
      const lastBarTs5m = st.bars5m[st.bars5m.length - 1]?.ts ?? 0;

      const estimateOptLtpForSide = (
        evalSide: Side,
        alignMs: number,
        alignSpot: number | null
      ): number => {
        const spotRef = alignSpot && Number.isFinite(alignSpot) && alignSpot > 0 ? alignSpot : st.ltp;
        const daysBack = Math.max(0, (latestRealBarTs - alignMs) / 86_400_000);
        if (evalSide === st.side) {
          if (Math.abs(latestRealBarTs - alignMs) <= 60_000) {
            return Number(st.option.ltp.toFixed(2));
          }
          const bsNow = Math.max(
            0.25,
            this.priceBlackScholes(st.ltp, atmStrike, baseDte, optSigma, evalSide)
          );
          const bsThen = Math.max(
            0.25,
            this.priceBlackScholes(spotRef, atmStrike, baseDte + daysBack, optSigma, evalSide)
          );
          return Number(Math.max(0.25, st.option.ltp * (bsThen / bsNow)).toFixed(2));
        }
        return Number(
          Math.max(
            0.25,
            this.priceBlackScholes(spotRef, atmStrike, baseDte + daysBack, optSigma, evalSide)
          ).toFixed(2)
        );
      };

      const evaluateSideStreak = (evalSide: Side) => {
        const liveCnt = evalSide === 'CE' ? m5CandlesGt70Of8 : m5CandlesLt30Of8;
        const isLiveNow = liveCnt >= 6;
        const sKey = `${st.meta.symbol}:${evalSide}`;

        let firstAppearedMs: number | null = null;
        let runStartMs = 0;
        let runPeak = 0;
        let run6Ms: number | null = null;
        let run7Ms: number | null = null;
        let run8Ms: number | null = null;
        let run6Spot: number | null = null;
        let run7Spot: number | null = null;
        let run8Spot: number | null = null;
        let lastResetMs = 0;

        let bestPeak = liveCnt;
        let bestRunStartMs = 0;
        let best6Ms: number | null = null;
        let best7Ms: number | null = null;
        let best8Ms: number | null = null;
        let best6Spot: number | null = null;
        let best7Spot: number | null = null;
        let best8Spot: number | null = null;

        if (st.hasRealIntradayBars && st.bars5m.length >= 8 && rsi9_5mSeries.length === st.bars5m.length) {
          const barCount = st.bars5m.length;
          for (let bi = 7; bi < barCount; bi++) {
            const b = st.bars5m[bi];
            if (!isNseMarketHoursIst(b.ts)) continue;
            const bDate = new Date(b.ts + 19800 * 1000).toISOString().slice(0, 10);
            if (bDate !== activeSessionIso) continue;

            let winCnt = 0;
            for (let j = bi - 7; j <= bi; j++) {
              const rv = rsi9_5mSeries[j];
              if (evalSide === 'CE' ? rv > 70 : rv < 30) winCnt++;
            }

            if (winCnt < 4) {
              runStartMs = 0;
              runPeak = 0;
              run6Ms = null;
              run7Ms = null;
              run8Ms = null;
              run6Spot = null;
              run7Spot = null;
              run8Spot = null;
              lastResetMs = b.ts;
            } else {
              if (runStartMs === 0) runStartMs = b.ts;
              if (winCnt > runPeak) runPeak = winCnt;
              if (winCnt >= 6) {
                if (firstAppearedMs === null) firstAppearedMs = b.ts;
                if (run6Ms === null) {
                  run6Ms = b.ts;
                  run6Spot = b.close;
                }
              }
              if (winCnt >= 7 && run7Ms === null) {
                run7Ms = b.ts;
                run7Spot = b.close;
              }
              if (winCnt >= 8 && run8Ms === null) {
                run8Ms = b.ts;
                run8Spot = b.close;
              }
              if (
                runPeak >= 6 &&
                (runPeak > bestPeak || (runPeak === bestPeak && runStartMs >= bestRunStartMs))
              ) {
                bestPeak = runPeak;
                bestRunStartMs = runStartMs;
                best6Ms = run6Ms;
                best7Ms = run7Ms;
                best8Ms = run8Ms;
                best6Spot = run6Spot;
                best7Spot = run7Spot;
                best8Spot = run8Spot;
              }
            }
          }
        }

        // Use current active run if live (>=6/8), otherwise preserve today's highest peak run (never wipe!)
        const src6Ms = isLiveNow ? run6Ms : best6Ms;
        const src7Ms = isLiveNow ? run7Ms : best7Ms;
        const src8Ms = isLiveNow ? run8Ms : best8Ms;
        const src6Spot = isLiveNow ? run6Spot : best6Spot;
        const src7Spot = isLiveNow ? run7Spot : best7Spot;
        const src8Spot = isLiveNow ? run8Spot : best8Spot;
        const runMinResetMs = isLiveNow ? lastResetMs : bestRunStartMs;

        const prevRec = this.candleStreakRegistry.get(sKey);
        const sameRec = prevRec && prevRec.sessionDateIso === activeSessionIso ? prevRec : null;

        const pickTier = (
          tierMin: 6 | 7 | 8,
          barMs: number | null,
          barSpot: number | null,
          savedMs: number | null,
          savedOptLtp: number | null
        ): {
          ms: number | null;
          ist: string | null;
          optLtp: number | null;
          spot: number | null;
          changed: boolean;
        } => {
          const savedValid =
            savedMs !== null &&
            isNseMarketHoursIst(savedMs) &&
            savedMs >= runMinResetMs &&
            (barMs === null || Math.abs(savedMs - barMs) <= 5 * 60_000);

          if (barMs !== null && barMs < lastBarTs5m) {
            const finalMs = savedValid && savedMs! >= barMs ? savedMs! : barMs;
            const finalOpt =
              savedValid && savedOptLtp !== null
                ? savedOptLtp
                : estimateOptLtpForSide(evalSide, finalMs, barSpot);
            return {
              ms: finalMs,
              ist: formatIstTime(new Date(finalMs)),
              optLtp: finalOpt,
              spot: barSpot,
              changed: savedMs !== finalMs,
            };
          }

          if (liveCnt >= tierMin) {
            if (savedValid) {
              return {
                ms: savedMs!,
                ist: formatIstTime(new Date(savedMs!)),
                optLtp: savedOptLtp ?? estimateOptLtpForSide(evalSide, savedMs!, barSpot ?? st.ltp),
                spot: barSpot ?? st.ltp,
                changed: false,
              };
            }
            if (isLiveMarketNow && st.isLiveSynced) {
              return {
                ms: nowMsForStreak,
                ist: formatIstTime(new Date(nowMsForStreak)),
                optLtp: estimateOptLtpForSide(evalSide, nowMsForStreak, st.ltp),
                spot: st.ltp,
                changed: true,
              };
            }
            if (barMs !== null && isNseMarketHoursIst(barMs)) {
              return {
                ms: barMs,
                ist: formatIstTime(new Date(barMs)),
                optLtp: estimateOptLtpForSide(evalSide, barMs, barSpot),
                spot: barSpot,
                changed: savedMs !== barMs,
              };
            }
          }

          if (barMs !== null && isNseMarketHoursIst(barMs)) {
            const finalMs = savedValid ? savedMs! : barMs;
            return {
              ms: finalMs,
              ist: formatIstTime(new Date(finalMs)),
              optLtp:
                savedValid && savedOptLtp !== null
                  ? savedOptLtp
                  : estimateOptLtpForSide(evalSide, finalMs, barSpot),
              spot: barSpot,
              changed: savedMs !== finalMs,
            };
          }

          // Fallback to persisted session peak if bars haven't reloaded it yet
          if (!isLiveNow && savedMs !== null && isNseMarketHoursIst(savedMs)) {
            return {
              ms: savedMs,
              ist: formatIstTime(new Date(savedMs)),
              optLtp: savedOptLtp,
              spot: null,
              changed: false,
            };
          }

          return { ms: null, ist: null, optLtp: null, spot: null, changed: false };
        };

        const t6 = pickTier(6, src6Ms, src6Spot, sameRec?.streak6Ms ?? null, sameRec?.streak6OptLtp ?? null);
        const t7 = pickTier(7, src7Ms, src7Spot, sameRec?.streak7Ms ?? null, sameRec?.streak7OptLtp ?? null);
        const t8 = pickTier(8, src8Ms, src8Spot, sameRec?.streak8Ms ?? null, sameRec?.streak8OptLtp ?? null);
        const peakCount = Math.max(bestPeak, sameRec?.peakCount ?? 0);

        if (st.hasRealIntradayBars && (t6.ms !== null || t7.ms !== null || t8.ms !== null)) {
          const shouldPersist =
            !sameRec ||
            t6.changed ||
            t7.changed ||
            t8.changed ||
            peakCount > sameRec.peakCount;
          if (shouldPersist) {
            this.candleStreakRegistry.set(sKey, {
              sessionDateIso: activeSessionIso,
              side: evalSide,
              streak6Ms: t6.ms,
              streak6Ist: t6.ist,
              streak6OptLtp: t6.optLtp,
              streak7Ms: t7.ms,
              streak7Ist: t7.ist,
              streak7OptLtp: t7.optLtp,
              streak8Ms: t8.ms,
              streak8Ist: t8.ist,
              streak8OptLtp: t8.optLtp,
              peakCount,
            });
            this.persistCandleStreaksToDisk(activeSessionIso);
          }
        }

        const peakTierObj =
          t8.ms !== null ? t8 : t7.ms !== null ? t7 : t6;
        const activeTierObj =
          liveCnt >= 8
            ? t8
            : liveCnt === 7
            ? t7
            : liveCnt === 6
            ? t6
            : peakTierObj;
        const resolvedFirstMs =
          firstAppearedMs ??
          t6.ms ??
          t7.ms ??
          t8.ms ??
          null;

        return {
          side: evalSide,
          liveCnt,
          isLiveNow,
          peakCount,
          t6,
          t7,
          t8,
          peakTierObj,
          activeTierObj,
          firstAppearedMs: resolvedFirstMs,
          firstAppearedIst:
            resolvedFirstMs !== null ? formatIstTime(new Date(resolvedFirstMs)) : null,
        };
      };

      const ceStreakRes = evaluateSideStreak('CE');
      const peStreakRes = evaluateSideStreak('PE');

      // Choose active live streak first (even if opposite to morning gap side!), else highest session peak today
      let chosenStreak = st.side === 'CE' ? ceStreakRes : peStreakRes;
      if (ceStreakRes.isLiveNow && peStreakRes.isLiveNow) {
        chosenStreak =
          ceStreakRes.liveCnt > peStreakRes.liveCnt
            ? ceStreakRes
            : peStreakRes.liveCnt > ceStreakRes.liveCnt
            ? peStreakRes
            : st.side === 'CE'
            ? ceStreakRes
            : peStreakRes;
      } else if (ceStreakRes.isLiveNow) {
        chosenStreak = ceStreakRes;
      } else if (peStreakRes.isLiveNow) {
        chosenStreak = peStreakRes;
      } else if (ceStreakRes.peakCount >= 6 || peStreakRes.peakCount >= 6) {
        if (ceStreakRes.peakCount !== peStreakRes.peakCount) {
          chosenStreak = ceStreakRes.peakCount > peStreakRes.peakCount ? ceStreakRes : peStreakRes;
        } else {
          const cePeakMs = ceStreakRes.peakTierObj.ms ?? 0;
          const pePeakMs = peStreakRes.peakTierObj.ms ?? 0;
          chosenStreak = pePeakMs > cePeakMs ? peStreakRes : ceStreakRes;
        }
      }

      const hasAnyStreakToday = chosenStreak.isLiveNow || chosenStreak.peakCount >= 6;
      const m5StreakSide: Side | null = hasAnyStreakToday ? chosenStreak.side : null;
      const m5StreakActiveCount = chosenStreak.liveCnt;
      const m5StreakPeakCount = chosenStreak.peakCount;
      const m5StreakIsLiveNow = chosenStreak.isLiveNow;
      const m5StreakLatestAtMs = chosenStreak.activeTierObj.ms;
      const m5StreakLatestAtIst = chosenStreak.activeTierObj.ist;
      const m5StreakOptionLtpAtAlign = chosenStreak.activeTierObj.optLtp;
      const m5StreakPeakAtMs = chosenStreak.peakTierObj.ms;
      const m5StreakPeakAtIst = chosenStreak.peakTierObj.ist;
      const m5StreakFirstAppearedMs = chosenStreak.firstAppearedMs;
      const m5StreakFirstAppearedIst = chosenStreak.firstAppearedIst;
      const m5StreakSpotAtAppear =
        chosenStreak.activeTierObj.spot ?? chosenStreak.peakTierObj.spot ?? null;
      const refClockMs = isLiveMarketNow ? nowMsForStreak : latestRealBarTs;
      const m5StreakMinutesAgo =
        m5StreakLatestAtMs !== null
          ? Math.max(0, Math.round((refClockMs - m5StreakLatestAtMs) / 60_000))
          : null;
      const t6 = chosenStreak.t6;
      const t7 = chosenStreak.t7;
      const t8 = chosenStreak.t8;

      const ceChecks = {
        aboveSma20: st.ltp > sma20Daily,
        aboveSma200: st.ltp > sma200Daily,
        aboveSupertrend: st.ltp > st73.value && st73.direction === 'BULL',
        dailyRsi6Gt70: rsi6Daily > 70,
        h1Rsi5Gt70: rsi5_1h > 70,
        h1OptRsi10Gt70: rsi10_1hOptCe > 70,
        m5_8CandlesGt70: last8_5m.length >= 8 && m5CandlesGt70Of8 >= 8,
        m1_10CandlesGt70: last10_1m.length >= 10 && m1CandlesGt70Of10 >= 10,
      };
      const peChecks = {
        belowSma20: st.ltp < sma20Daily,
        belowSma200: st.ltp < sma200Daily,
        belowSupertrend: st.ltp < st73.value && st73.direction === 'BEAR',
        dailyRsi6Lt30: rsi6Daily < 30,
        h1Rsi5Lt30: rsi5_1h < 30,
        h1OptRsi10Gt70: rsi10_1hOptPe > 70,
        m5_8CandlesLt30: last8_5m.length >= 8 && m5CandlesLt30Of8 >= 8,
        m1_10CandlesLt30: last10_1m.length >= 10 && m1CandlesLt30Of10 >= 10,
      };

      const ceCoreScore = [
        ceChecks.aboveSma20,
        ceChecks.aboveSma200,
        ceChecks.aboveSupertrend,
        ceChecks.dailyRsi6Gt70,
        ceChecks.h1Rsi5Gt70,
        ceChecks.h1OptRsi10Gt70,
      ].filter(Boolean).length;
      const peCoreScore = [
        peChecks.belowSma20,
        peChecks.belowSma200,
        peChecks.belowSupertrend,
        peChecks.dailyRsi6Lt30,
        peChecks.h1Rsi5Lt30,
        peChecks.h1OptRsi10Gt70,
      ].filter(Boolean).length;
      const ceScore = ceCoreScore + (ceChecks.m5_8CandlesGt70 ? 1 : 0) + (ceChecks.m1_10CandlesGt70 ? 1 : 0);
      const peScore = peCoreScore + (peChecks.m5_8CandlesLt30 ? 1 : 0) + (peChecks.m1_10CandlesLt30 ? 1 : 0);

      const ceDailyCoreOk =
        ceChecks.aboveSma20 &&
        ceChecks.aboveSma200 &&
        ceChecks.aboveSupertrend &&
        ceChecks.dailyRsi6Gt70;
      const peDailyCoreOk =
        peChecks.belowSma20 &&
        peChecks.belowSma200 &&
        peChecks.belowSupertrend &&
        peChecks.dailyRsi6Lt30;

      const ceHigherTfReady = ceDailyCoreOk && ceChecks.h1Rsi5Gt70 && ceChecks.h1OptRsi10Gt70;
      const peHigherTfReady = peDailyCoreOk && peChecks.h1Rsi5Lt30 && peChecks.h1OptRsi10Gt70;

      // Adjustable minimum participation gate (default RVOL >= 1.2x AND Cash Shares >= 50,000)
      const minRvolRequired = this.strictAlertConfig.minRvol;
      const minCashSharesRequired = this.strictAlertConfig.minCashShares;
      const effectiveRvol = this.specialSessionNaRvol ? vol60Burst : (rvolTm20 ?? 0);
      const participationOk =
        effectiveRvol >= minRvolRequired && st.cashShares >= minCashSharesRequired;

      const ceHeldInBackground = ceHigherTfReady && participationOk;
      const peHeldInBackground = peHigherTfReady && participationOk;
      const heldSide: Side | null = ceHeldInBackground ? 'CE' : peHeldInBackground ? 'PE' : null;

      // Maintain background held-since IST timestamp map
      const heldKeyCe = `${st.meta.symbol}:CE`;
      const heldKeyPe = `${st.meta.symbol}:PE`;
      if (ceHeldInBackground) {
        if (!this.backgroundHeldSince.has(heldKeyCe)) {
          this.backgroundHeldSince.set(heldKeyCe, nowIst);
        }
      } else {
        this.backgroundHeldSince.delete(heldKeyCe);
      }
      if (peHeldInBackground) {
        if (!this.backgroundHeldSince.has(heldKeyPe)) {
          this.backgroundHeldSince.set(heldKeyPe, nowIst);
        }
      } else {
        this.backgroundHeldSince.delete(heldKeyPe);
      }
      const heldSinceIst =
        heldSide === 'CE'
          ? this.backgroundHeldSince.get(heldKeyCe) ?? nowIst
          : heldSide === 'PE'
          ? this.backgroundHeldSince.get(heldKeyPe) ?? nowIst
          : null;

      const ceTriggerState: StrictTriggerState =
        ceChecks.m5_8CandlesGt70 && ceChecks.m1_10CandlesGt70
          ? 'BOTH_5M_1M'
          : ceChecks.m5_8CandlesGt70
          ? 'M5_8C'
          : ceChecks.m1_10CandlesGt70
          ? 'M1_10C'
          : 'NONE';
      const peTriggerState: StrictTriggerState =
        peChecks.m5_8CandlesLt30 && peChecks.m1_10CandlesLt30
          ? 'BOTH_5M_1M'
          : peChecks.m5_8CandlesLt30
          ? 'M5_8C'
          : peChecks.m1_10CandlesLt30
          ? 'M1_10C'
          : 'NONE';

      const matchesTriggerMode = (ts: StrictTriggerState): boolean => {
        const mode = this.strictAlertConfig.triggerMode;
        if (ts === 'NONE') return false;
        if (mode === 'EITHER_OR_BOTH') return true;
        if (mode === 'BOTH_ONLY') return ts === 'BOTH_5M_1M';
        if (mode === 'M5_ONLY') return ts === 'M5_8C' || ts === 'BOTH_5M_1M';
        if (mode === 'M1_ONLY') return ts === 'M1_10C' || ts === 'BOTH_5M_1M';
        return true;
      };

      const ceTriggerAligned = matchesTriggerMode(ceTriggerState);
      const peTriggerAligned = matchesTriggerMode(peTriggerState);
      const ceFullAligned = ceHeldInBackground && ceTriggerAligned;
      const peFullAligned = peHeldInBackground && peTriggerAligned;
      const activeTriggerState: StrictTriggerState =
        heldSide === 'CE' ? ceTriggerState : heldSide === 'PE' ? peTriggerState : 'NONE';

      const strictConfluence: StrictConfluenceSignal = {
        sma20Daily,
        sma200Daily,
        supertrend73: st73.value,
        supertrendDir: st73.direction,
        rsi6Daily,
        rsi9Daily,
        rsi5_1h,
        rsi10_1hOptCe,
        rsi10_1hOptPe,
        rsi9_15m,
        rsi9_5m,
        rsi14_1m,
        m5CandlesGt70Of8,
        m5CandlesLt30Of8,
        m1CandlesGt70Of10,
        m1CandlesLt30Of10,
        ceChecks,
        peChecks,
        ceCoreScore,
        peCoreScore,
        ceScore,
        peScore,
        ceDailyCoreOk,
        peDailyCoreOk,
        ceHigherTfReady,
        peHigherTfReady,
        minRvolRequired,
        minCashSharesRequired,
        participationOk,
        ceHeldInBackground,
        peHeldInBackground,
        heldSide,
        heldSinceIst,
        ceTriggerState,
        peTriggerState,
        activeTriggerState,
        ceTriggerAligned,
        peTriggerAligned,
        ceFullAligned,
        peFullAligned,
        alignedSide: ceFullAligned ? 'CE' : peFullAligned ? 'PE' : null,
        armedSide: heldSide,
        m5Streak6AtIst: t6.ist,
        m5Streak7AtIst: t7.ist,
        m5Streak8AtIst: t8.ist,
        m5StreakLatestAtIst,
        m5StreakLatestAtMs,
        m5StreakOptionLtpAtAlign,
        m5StreakPeakCount,
        m5StreakMinutesAgo,
        m5StreakSide,
        m5StreakActiveCount,
        m5StreakFirstAppearedIst,
        m5StreakFirstAppearedMs,
        m5StreakPeakAtIst,
        m5StreakPeakAtMs,
        m5StreakSpotAtAppear,
        m5StreakIsLiveNow,
      };

      rawRows.push({
        symbol: st.meta.symbol,
        tier: st.meta.tier,
        sector: st.meta.sector,
        sectorIndex: st.meta.sectorIndex,
        lotSize: st.meta.lotSize,
        isCustom: Boolean(st.meta.isCustom),
        isLiveSynced: st.isLiveSynced,
        prevClose: st.prevClose,
        openPrice: st.openPrice,
        ltp: st.ltp,
        dayHigh: st.dayHigh,
        dayLow: st.dayLow,
        gapPct,
        liveChangePct,
        side: st.side,
        ySide: st.ySide,
        pinchHold,
        cashShares: st.cashShares,
        turnoverCr,
        rvolRaw200,
        rvolTm20,
        vol60Burst,
        rvolTrend: rvolAccelMetrics.rvolTrend,
        rvolAcceleration: rvolAccelMetrics.rvolAcceleration,
        rvolDelta: rvolAccelMetrics.rvolDelta,
        rvolRisingBars: rvolAccelMetrics.rvolRisingBars,
        lateStartSurge: rvolAccelMetrics.lateStartSurge,
        rvolSurgeNote: rvolAccelMetrics.rvolSurgeNote,
        weeklyRvol: weeklyMetrics.weeklyRvol,
        weeklyRturnover: weeklyMetrics.weeklyRturnover,
        week1Rvol: weeklyMetrics.week1Rvol,
        week1Rturnover: weeklyMetrics.week1Rturnover,
        weeklyTurnoverCr: weeklyMetrics.weeklyTurnoverCr,
        weeklyDaysElapsed: weeklyMetrics.weeklyDaysElapsed,
        activityScore,
        rankGlobal: null,
        rankTier: null,
        priority: 'OFF_BOARD',
        sectorBoostActive: false,
        oiTotal: instStats.oiTotal,
        oiChange1dPct: instStats.oiChange1dPct,
        oiChange5dPct: instStats.oiChange5dPct,
        deliveryPct: instStats.deliveryPct,
        delivery5dAvgPct: instStats.delivery5dAvgPct,
        deliveryQty: instStats.deliveryQty,
        fiveDayHistory: instStats.history,
        atr14,
        atrPct,
        histVolPct: Number((st.volatilityScale * 1580).toFixed(1)),
        intradayRangePct,
        vwap,
        vwapDistPct,
        microBadge,
        darkLevels: st.darkLevels,
        lightLevels: st.lightLevels,
        darkTarget: st.darkTarget,
        lightTarget: st.lightTarget,
        cashTarget: st.cashTarget,
        targetSource: st.targetSource,
        initialRoomPoints: st.initialRoomPoints,
        initialRoomPct: st.initialRoomPct,
        liveRoomPoints,
        liveRoomPct,
        minRoomRequired,
        roomStatus: st.roomStatus,
        roomAlertStage: st.roomAlertStage,
        roomConsumedPct: st.roomConsumedPct,
        clearedLevelPrice: st.clearedLevelPrice,
        clearedLevelSource: st.clearedLevelSource,
        nextCashTarget: st.nextCashTarget,
        nextTargetSource: st.nextTargetSource,
        nextRoomPoints: st.nextRoomPoints,
        roomNote: st.roomNote,
        touchTimeIst: st.touchTimeIst,
        option: { ...st.option },
        mtfRsi,
        monthlyRsi,
        rsi10_15m,
        rsi10_15mPrev,
        rsi10_15mGt70: rsi10_15m > 70,
        rsi10_15mJustCrossed70,
        rsi10_15mStreakGt70,
        rsi25_5s: st.rsi25_5s,
        rsi25Cross70,
        rsi15mAboveDailySma,
        dailyWeeklyRsiRising,
        mtfBullishCount,
        mtfBearishCount,
        maxRsi10CandlesGt70,
        maxRsi10CandlesLt30,
        ema9,
        ema21,
        sma20,
        sma50,
        sma200,
        maCrossovers,
        primaryMaSignal,
        high5d: Number(high5d.toFixed(2)),
        low5d: Number(low5d.toFixed(2)),
        high20d: Number(high20d.toFixed(2)),
        low20d: Number(low20d.toFixed(2)),
        positionalBreakoutType,
        positionalBreakoutLabel,
        positionalBreakoutConfirmed,
        strictConfluence,
        breakoutHorizon,
        breakoutScore,
        breakoutReasons: reasons,
        lastTickIst: st.lastTickIst,
      });
    }

    // Build Early Sector Ignition & Rotation summaries directly from enriched stock rows
    const rowsByIdx = new Map<string, StockAnalyticsRow[]>();
    for (const r of rawRows) {
      if (!r.sectorIndex) continue;
      if (!rowsByIdx.has(r.sectorIndex)) rowsByIdx.set(r.sectorIndex, []);
      rowsByIdx.get(r.sectorIndex)!.push(r);
    }

    const sectorIndices: SectorIndexSummary[] = [];
    const seenIdx = new Set<string>();
    const ignitingByIdx = new Map<string, SectorIndexSummary>();

    for (const [sector, idxName] of Object.entries(SECTOR_TO_IDX)) {
      if (seenIdx.has(idxName)) continue;
      seenIdx.add(idxName);
      const members = rowsByIdx.get(idxName) ?? [];
      const count = members.length;
      const avgPct =
        count > 0 ? members.reduce((acc, m) => acc + m.liveChangePct, 0) / count : 0;
      const avgGap =
        count > 0 ? members.reduce((acc, m) => acc + m.gapPct, 0) / count : 0;
      const postOpenMovePct = Number((avgPct - avgGap).toFixed(2));

      let ceWatchCount = 0;
      let peWatchCount = 0;
      for (const m of members) {
        const postM = m.liveChangePct - m.gapPct;
        if (m.liveChangePct >= 0.5 || (postM >= 0.45 && m.liveChangePct >= 0.15)) ceWatchCount++;
        if (m.liveChangePct <= -0.5 || (postM <= -0.45 && m.liveChangePct <= -0.15)) peWatchCount++;
      }

      const confirmedDirection: Side | null =
        ceWatchCount >= 2 && ceWatchCount > peWatchCount
          ? 'CE'
          : peWatchCount >= 2 && peWatchCount > ceWatchCount
          ? 'PE'
          : null;

      const domDir: Side = confirmedDirection ?? (postOpenMovePct >= 0 ? 'CE' : 'PE');
      const alignedPostOpen = members.filter((m) => {
        const pm = m.liveChangePct - m.gapPct;
        return domDir === 'CE'
          ? (pm >= 0.35 && m.liveChangePct > 0) || m.liveChangePct >= 0.65
          : (pm <= -0.35 && m.liveChangePct < 0) || m.liveChangePct <= -0.65;
      });
      const breadthPct = count > 0 ? Math.round((alignedPostOpen.length / count) * 100) : 0;

      const avgRvolTm20 =
        count > 0
          ? Number(
              (
                members.reduce((acc, m) => acc + (m.rvolTm20 ?? m.vol60Burst), 0) / count
              ).toFixed(2)
            )
          : 0;

      const rvolSurgeCount = members.filter(
        (m) =>
          m.side === domDir &&
          (m.lateStartSurge ||
            m.rvolTrend === 'SURGING' ||
            m.rvolTrend === 'RISING' ||
            (m.rvolTm20 ?? 0) >= 1.8)
      ).length;

      let ignitionStage: SectorIgnitionStage = 'QUIET';
      if (
        confirmedDirection !== null &&
        Math.abs(postOpenMovePct) >= 1.0 &&
        breadthPct >= 55 &&
        (rvolSurgeCount >= 2 || avgRvolTm20 >= 1.6)
      ) {
        ignitionStage = 'ROTATION_SURGE';
      } else if (
        confirmedDirection !== null &&
        Math.abs(postOpenMovePct) >= 0.45 &&
        breadthPct >= 45 &&
        ((confirmedDirection === 'CE' && avgPct >= 0.1) ||
          (confirmedDirection === 'PE' && avgPct <= -0.1) ||
          breadthPct >= 55) &&
        (rvolSurgeCount >= 2 || avgRvolTm20 >= 1.35)
      ) {
        ignitionStage = 'EARLY_IGNITION';
      } else if (
        confirmedDirection !== null &&
        (Math.abs(avgPct) >= 0.45 || Math.abs(postOpenMovePct) >= 0.35) &&
        breadthPct >= 35
      ) {
        ignitionStage = 'BUILDING';
      }

      const leaderSymbols = [...members]
        .sort((a, b) => {
          const da = domDir === 'CE' ? a.liveChangePct : -a.liveChangePct;
          const db = domDir === 'CE' ? b.liveChangePct : -b.liveChangePct;
          const sa = da * 2 + (a.rvolTm20 ?? 0) * 0.7;
          const sb = db * 2 + (b.rvolTm20 ?? 0) * 0.7;
          return sb - sa;
        })
        .slice(0, 3)
        .map((m) => m.symbol);

      const currentVolatilityPct =
        count > 0
          ? Number(
              (members.reduce((acc, m) => acc + m.intradayRangePct, 0) / count).toFixed(2)
            )
          : 0;
      const historicalAvgVolatilityPct =
        count > 0
          ? Number(
              (members.reduce((acc, m) => acc + Math.max(0.4, m.atrPct), 0) / count).toFixed(2)
            )
          : 1.5;
      const volatilityRatio = Number(
        (currentVolatilityPct / Math.max(0.25, historicalAvgVolatilityPct)).toFixed(2)
      );
      const volatilitySpreadPct = Number(
        (currentVolatilityPct - historicalAvgVolatilityPct).toFixed(2)
      );
      const expandingStockCount = members.filter(
        (m) => m.intradayRangePct >= Math.max(0.4, m.atrPct) * 0.85 || m.vol60Burst >= 1.8
      ).length;

      let volatilityRegime: SectorIndexSummary['volatilityRegime'] = 'NORMAL';
      if (volatilityRatio >= 1.2) {
        volatilityRegime = 'BREAKOUT_EXPANSION';
      } else if (
        (volatilityRatio >= 0.85 &&
          (Math.abs(postOpenMovePct) >= 0.4 || avgRvolTm20 >= 1.2 || breadthPct >= 45)) ||
        ignitionStage === 'EARLY_IGNITION' ||
        (ignitionStage === 'BUILDING' && volatilityRatio >= 0.78)
      ) {
        volatilityRegime = 'EARLY_EXPANSION';
      } else if (volatilityRatio < 0.55) {
        volatilityRegime = 'COMPRESSED';
      }

      const sectorReturn3dPct =
        count > 0
          ? Number(
              (
                members.reduce(
                  (acc, m) => acc + (this.positionalAuxCache.get(m.symbol)?.ret3dPct ?? m.liveChangePct),
                  0
                ) / count
              ).toFixed(2)
            )
          : 0;
      const sectorReturn5dPct =
        count > 0
          ? Number(
              (
                members.reduce(
                  (acc, m) => acc + (this.positionalAuxCache.get(m.symbol)?.ret5dPct ?? m.liveChangePct),
                  0
                ) / count
              ).toFixed(2)
            )
          : 0;
      const sectorReturn10dPct =
        count > 0
          ? Number(
              (
                members.reduce(
                  (acc, m) => acc + (this.positionalAuxCache.get(m.symbol)?.ret10dPct ?? m.liveChangePct),
                  0
                ) / count
              ).toFixed(2)
            )
          : 0;

      // Live intraday rotation velocity from recent 5m / 15m constituent candles
      let move15mSum = 0;
      let move15mCnt = 0;
      let move30mSum = 0;
      let move30mCnt = 0;
      for (const m of members) {
        const st = this.states.get(m.symbol);
        if (!st) continue;
        const b5 = st.bars5m;
        if (b5.length >= 2) {
          const ref15Idx = Math.max(0, b5.length - 4); // ~15 minutes ago (3 x 5m bars)
          const ref30Idx = Math.max(0, b5.length - 7); // ~30 minutes ago (6 x 5m bars)
          const p15 = b5[ref15Idx]?.close ?? 0;
          const p30 = b5[ref30Idx]?.close ?? 0;
          if (p15 > 0) {
            move15mSum += ((m.ltp - p15) / p15) * 100;
            move15mCnt += 1;
          }
          if (p30 > 0) {
            move30mSum += ((m.ltp - p30) / p30) * 100;
            move30mCnt += 1;
          }
        }
      }
      const recentMove15mPct =
        move15mCnt > 0 ? Number((move15mSum / move15mCnt).toFixed(2)) : 0;
      const recentMove30mPct =
        move30mCnt > 0 ? Number((move30mSum / move30mCnt).toFixed(2)) : 0;

      const ceStockCount = members.filter((m) => m.liveChangePct > 0.001).length;
      const peStockCount = members.filter((m) => m.liveChangePct < -0.001).length;
      const ceBreadthRatio = count > 0 ? ceStockCount / count : 0;
      const peBreadthRatio = count > 0 ? peStockCount / count : 0;

      // Strict directional assignment (never club CE & PE together):
      // Primary: live sector % change; Tie-breaker when flat (0.00%): recent 15m rotation & stock breadth
      const momentumSide: Side =
        avgPct > 0.005
          ? 'CE'
          : avgPct < -0.005
          ? 'PE'
          : recentMove15mPct > 0.01
          ? 'CE'
          : recentMove15mPct < -0.01
          ? 'PE'
          : ceStockCount >= peStockCount
          ? 'CE'
          : 'PE';

      // Dynamic live momentum scores that react immediately when intraday leadership rotates
      // (e.g. IT stalling while Banking accelerates over the last 15m/30m + post-open move)
      const rvolBoost = Math.min(2.0, Math.max(0, avgRvolTm20 - 1.0)) * 0.3;
      const ceActiveBoost = ceStockCount > 0 ? 0.5 + rvolBoost : 0;
      const peActiveBoost = peStockCount > 0 ? 0.5 + rvolBoost : 0;
      const ceMomentumScore = Number(
        (
          avgPct * 3.0 +
          postOpenMovePct * 1.8 +
          recentMove15mPct * 2.0 +
          recentMove30mPct * 1.2 +
          ceBreadthRatio * 1.4 +
          ceActiveBoost
        ).toFixed(2)
      );
      const peMomentumScore = Number(
        (
          -avgPct * 3.0 +
          -postOpenMovePct * 1.8 +
          -recentMove15mPct * 2.0 +
          -recentMove30mPct * 1.2 +
          peBreadthRatio * 1.4 +
          peActiveBoost
        ).toFixed(2)
      );

      const ceLeaderSymbols = [...members]
        .filter((m) => m.liveChangePct >= 0)
        .sort((a, b) => b.liveChangePct * 2 + (b.rvolTm20 ?? 0) * 0.5 - (a.liveChangePct * 2 + (a.rvolTm20 ?? 0) * 0.5))
        .slice(0, 4)
        .map((m) => m.symbol);

      const peLeaderSymbols = [...members]
        .filter((m) => m.liveChangePct < 0)
        .sort((a, b) => -b.liveChangePct * 2 + (b.rvolTm20 ?? 0) * 0.5 - (-a.liveChangePct * 2 + (a.rvolTm20 ?? 0) * 0.5))
        .slice(0, 4)
        .map((m) => m.symbol);

      const summary: SectorIndexSummary = {
        indexName: idxName,
        sector,
        pctChange: Number(avgPct.toFixed(2)),
        sectorReturn3dPct,
        sectorReturn5dPct,
        sectorReturn10dPct,
        avgGapPct: Number(avgGap.toFixed(2)),
        postOpenMovePct,
        breadthPct,
        avgRvolTm20,
        rvolSurgeCount,
        ignitionStage,
        leaderSymbols,
        currentVolatilityPct,
        historicalAvgVolatilityPct,
        volatilityRatio,
        volatilitySpreadPct,
        expandingStockCount,
        volatilityRegime,
        risingRank: 1,
        fallingRank: 1,
        momentumSide,
        ceRank: null,
        peRank: null,
        rankDelta: 0,
        ceMomentumScore,
        peMomentumScore,
        recentMove15mPct,
        recentMove30mPct,
        ceStockCount,
        peStockCount,
        ceLeaderSymbols,
        peLeaderSymbols,
        updatedAtIst: nowIst,
        becameRank1AtIst: null,
        dethronedSector: null,
        isFreshRank1: false,
        rank1DurationMin: null,
        enteredTop3AtIst: null,
        stockCount: count,
        ceWatchCount,
        peWatchCount,
        confirmedDirection,
      };
      sectorIndices.push(summary);
      if (ignitionStage === 'EARLY_IGNITION' || ignitionStage === 'ROTATION_SURGE') {
        ignitingByIdx.set(idxName, summary);
      }
    }

    // Overall rising/falling rank by pctChange (for legacy tooltips & downstream scores)
    sectorIndices.sort((a, b) => b.pctChange - a.pctChange);
    sectorIndices.forEach((s, i) => {
      s.risingRank = i + 1;
      s.fallingRank = sectorIndices.length - i;
    });

    // Strictly separate CE Sector 1..N and PE Sector 1..N ranked by live momentum + intraday rotation
    const ceSectors = sectorIndices
      .filter((s) => s.momentumSide === 'CE')
      .sort((a, b) => {
        if (b.ceMomentumScore !== a.ceMomentumScore) return b.ceMomentumScore - a.ceMomentumScore;
        return b.pctChange - a.pctChange;
      });
    const peSectors = sectorIndices
      .filter((s) => s.momentumSide === 'PE')
      .sort((a, b) => {
        if (b.peMomentumScore !== a.peMomentumScore) return b.peMomentumScore - a.peMomentumScore;
        return a.pctChange - b.pctChange;
      });

    const curCeRanks: Record<string, number> = {};
    const curPeRanks: Record<string, number> = {};
    ceSectors.forEach((s, i) => {
      s.ceRank = i + 1;
      s.peRank = null;
      curCeRanks[s.indexName] = i + 1;
    });
    peSectors.forEach((s, i) => {
      s.peRank = i + 1;
      s.ceRank = null;
      curPeRanks[s.indexName] = i + 1;
    });

    // Record rolling 1-minute sector rank snapshots (last ~20 min) to detect live IT -> Bank rotation
    const nowSnapMs = Date.now();
    const lastHist = this.sectorRankHistory[this.sectorRankHistory.length - 1];
    if (!lastHist || nowSnapMs - lastHist.ts >= 60_000) {
      this.sectorRankHistory.push({
        ts: nowSnapMs,
        ceRanks: curCeRanks,
        peRanks: curPeRanks,
      });
      if (this.sectorRankHistory.length > 20) {
        this.sectorRankHistory.shift();
      }
    }
    const baselineSnap =
      this.sectorRankHistory.find((h) => nowSnapMs - h.ts <= 15 * 60_000) ??
      this.sectorRankHistory[0];

    if (baselineSnap) {
      for (const s of ceSectors) {
        const prev = baselineSnap.ceRanks[s.indexName];
        if (typeof prev === 'number' && s.ceRank !== null) {
          s.rankDelta = prev - s.ceRank; // positive = moved UP toward Sector #1
        } else if (baselineSnap.peRanks[s.indexName] !== undefined && s.ceRank !== null) {
          // Flipped from PE to CE!
          s.rankDelta = Math.max(1, ceSectors.length - s.ceRank + 1);
        }
      }
      for (const s of peSectors) {
        const prev = baselineSnap.peRanks[s.indexName];
        if (typeof prev === 'number' && s.peRank !== null) {
          s.rankDelta = prev - s.peRank; // positive = moved UP toward PE Sector #1
        } else if (baselineSnap.ceRanks[s.indexName] !== undefined && s.peRank !== null) {
          // Flipped from CE to PE!
          s.rankDelta = Math.max(1, peSectors.length - s.peRank + 1);
        }
      }
    }

    // Record exact IST time when any sector takes over CE Sector #1 or PE Sector #1 (live + 5m bootstrap)
    this.syncSectorRotationTimestamps(ceSectors, peSectors, nowIst);

    const confirmedIdxDir = new Map<string, Side>();
    for (const s of sectorIndices) {
      if (s.confirmedDirection) confirmedIdxDir.set(s.indexName, s.confirmedDirection);
    }

    // Apply early sector tailwind to stocks aligned with an igniting/confirmed sector
    for (const r of rawRows) {
      if (!r.sectorIndex) continue;
      const dir = confirmedIdxDir.get(r.sectorIndex);
      if (dir && dir === r.side) {
        r.sectorBoostActive = true;
      }
      const ignSec = ignitingByIdx.get(r.sectorIndex);
      if (ignSec && ignSec.confirmedDirection === r.side && r.roomAlertStage !== 'PULLBACK_RETEST') {
        r.breakoutScore = Math.min(99, r.breakoutScore + 6);
        const postMove = r.liveChangePct - r.gapPct;
        if ((r.side === 'CE' && postMove >= 0.35) || (r.side === 'PE' && postMove <= -0.35)) {
          r.activityScore = Number((r.activityScore + 8).toFixed(2));
        }
        const tag =
          ignSec.ignitionStage === 'ROTATION_SURGE' ? 'Sector Rotation' : 'Early Sector Ignition';
        r.breakoutReasons.unshift(
          `${ignSec.indexName.replace('NIFTY ', '')} ${tag} (${ignSec.breadthPct}% breadth)`
        );
      }
    }

    const isPositiveFromOpen = (r: StockAnalyticsRow) =>
      r.side === 'CE' ? r.ltp > r.openPrice : r.ltp < r.openPrice;

    const assignSideRanks = (side: Side) => {
      // Strictly positive from Open in trade direction (CE: LTP > Open, PE: LTP < Open)
      // Backwards gap-fades or flat-at-open stocks never receive CORE/RESERVE or W1-W4 seats
      let watch = rawRows
        .filter((r) => r.side === side && isPositiveFromOpen(r) && Math.abs(r.liveChangePct) >= 0.5)
        .sort((a, b) => b.activityScore - a.activityScore);
      if (watch.length < 10) {
        const extra = rawRows
          .filter(
            (r) =>
              r.side === side &&
              isPositiveFromOpen(r) &&
              Math.abs(r.liveChangePct) < 0.5 &&
              Math.abs(r.liveChangePct) >= 0.15
          )
          .sort((a, b) => Math.abs(b.liveChangePct) - Math.abs(a.liveChangePct));
        watch = [...watch, ...extra];
      }
      watch.forEach((row, idx) => {
        const rank = idx + 1;
        row.rankGlobal = rank;
        row.priority = rank <= 10 ? 'CORE' : rank <= 20 ? 'RESERVE' : 'WATCH';
      });
    };
    assignSideRanks('CE');
    assignSideRanks('PE');

    for (const tier of ['LARGE', 'MID', 'SMALL'] as CapTier[]) {
      for (const side of ['CE', 'PE'] as Side[]) {
        const list = rawRows
          .filter((r) => r.tier === tier && r.side === side && Math.abs(r.liveChangePct) >= 0.25)
          .sort((a, b) => b.activityScore - a.activityScore);
        list.forEach((row, i) => {
          row.rankTier = i + 1;
        });
      }
    }

    rawRows.sort((a, b) => b.activityScore - a.activityScore);

    const realPriceCount = rawRows.filter((r) => r.isLiveSynced).length;
    const simulatedCount = Math.max(0, rawRows.length - realPriceCount);
    const feedStalled =
      realPriceCount > 0 &&
      this.lastRealUpdateMs !== null &&
      Date.now() - this.lastRealUpdateMs > 90_000;
    const effectiveMode: 'SIMULATED_NSE_FEED' | 'LIVE_HYBRID_NSE' =
      realPriceCount > 0 ? 'LIVE_HYBRID_NSE' : 'SIMULATED_NSE_FEED';
    this.dataSourceMode = effectiveMode;

    // Evaluate Pre-Breakout Swing Coils (4/4 READY & 3/4 Pullback Coils from previous completed close + live trigger)
    this.attachSwingCoils(rawRows);

    // Compute POSITIONAL PRIORITY — ZGL (100-Point Scoring) without altering GAPBOARD ranking
    this.attachPositionalPriorityScores(rawRows, sectorIndices, realPriceCount);

    const snap: MarketSnapshotResponse = {
      timestampIst: nowIst,
      lastFullRefreshIst: this.lastFullRefreshIst,
      tickCount: this.tickCount,
      isLiveRunning: this.isLiveRunning,
      specialSessionNaRvol: this.specialSessionNaRvol,
      dataSourceMode: effectiveMode,
      universeCount: rawRows.length,
      realPriceCount,
      simulatedCount,
      lastRealUpdateMs: this.lastRealUpdateMs,
      lastRealUpdateIst: this.lastRealUpdateIst,
      feedStalled,
      oiIsReal: this.oiDaysLoaded > 0,
      deliveryIsReal: this.deliveryDaysLoaded > 0,
      optionPricingMode: 'ESTIMATED_DELTA_052',
      gapWatchCount: rawRows.filter(
        (r) => (realPriceCount === 0 || r.isLiveSynced) && Math.abs(r.liveChangePct) >= 0.5
      ).length,
      oiDaysLoaded: this.oiDaysLoaded,
      deliveryDaysLoaded: this.deliveryDaysLoaded,
      stocks: rawRows,
      sectorIndices,
      sectorRotationLog: [...this.sectorRotationLog],
      alerts: this.buildRetainedAlerts(90),
      strictAlertConfig: { ...this.strictAlertConfig },
    };
    this.lastSnapshot = snap;
    return snap;
  }

  private trimAlertBuffer() {
    if (this.alerts.length <= 200) return;
    this.alerts = this.buildRetainedAlerts(200);
  }

  private buildRetainedAlerts(limit = 115): BreakoutAlert[] {
    const hasRealQuotes = Array.from(this.states.values()).some((s) => s.isLiveSynced);
    const pool = hasRealQuotes
      ? this.alerts.filter(
          (a) =>
            a.category === 'STRICT_CONFLUENCE' &&
            a.isRealStock !== false &&
            this.states.get(a.symbol)?.isLiveSynced
        )
      : this.alerts.filter((a) => a.category === 'STRICT_CONFLUENCE');

    return pool.slice(0, limit);
  }

  private syncSnapshotAlerts() {
    if (this.lastSnapshot) {
      this.lastSnapshot.alerts = this.buildRetainedAlerts(115);
    }
  }

  private isEarlyRoomAlertCandidate(row: StockAnalyticsRow): boolean {
    if (row.roomStatus !== 'ROOM_AVAILABLE' || row.cashTarget === null) return false;
    if (row.roomAlertStage === 'PULLBACK_RETEST') return false;
    const rem = row.liveRoomPoints ?? 0;
    if (rem <= 0) return false;

    const minMove = row.sectorBoostActive ? 0.3 : 0.5;
    const hasMomentum =
      Math.abs(row.liveChangePct) >= minMove &&
      (row.sectorBoostActive ||
        row.rvolTrend === 'SURGING' ||
        row.rvolTrend === 'RISING' ||
        (row.rvolTm20 ?? 0) >= 1.2 ||
        row.vol60Burst >= 1.5 ||
        row.breakoutScore >= 60);

    if (row.roomAlertStage === 'NEXT_LEVEL_ROLLOVER') {
      return rem >= row.minRoomRequired * 0.6 && Math.abs(row.liveChangePct) >= 0.35;
    }
    if (row.roomAlertStage === 'EARLY_ENTRY') {
      return rem >= row.minRoomRequired && hasMomentum;
    }
    if (row.roomAlertStage === 'APPROACHING_TARGET') {
      return (
        row.nextCashTarget !== null &&
        Math.abs(row.liveChangePct) >= 0.75 &&
        ((row.rvolTm20 ?? 0) >= 1.3 || row.rvolTrend === 'SURGING' || row.rvolTrend === 'RISING')
      );
    }
    return false;
  }

  private buildEarlyRoomHeadline(row: StockAnalyticsRow): string {
    const rem = row.liveRoomPoints ?? 0;
    const remPct = row.liveRoomPct ?? 0;
    const tgt = row.cashTarget !== null ? `₹${row.cashTarget.toFixed(1)}` : '';
    const leftPct = Math.max(0, 100 - row.roomConsumedPct);

    if (row.roomAlertStage === 'NEXT_LEVEL_ROLLOVER' && row.clearedLevelPrice !== null) {
      return `${row.symbol} ${row.side} Cleared ${row.clearedLevelSource} ₹${row.clearedLevelPrice.toFixed(
        1
      )} → +${rem.toFixed(1)}pt (${remPct.toFixed(2)}%) Fresh Room to ${row.targetSource} ${tgt}`;
    }
    if (row.roomAlertStage === 'EARLY_ENTRY') {
      const nextStr =
        row.nextCashTarget !== null
          ? ` · Next ${row.nextTargetSource} ₹${row.nextCashTarget.toFixed(1)}`
          : '';
      return `${row.symbol} ${row.side} Early Room Open · +${rem.toFixed(1)}pt (${remPct.toFixed(
        2
      )}%) to ${row.targetSource} ${tgt} (${leftPct}% left)${nextStr}`;
    }
    const nextHint =
      row.nextCashTarget !== null
        ? ` · Next ${row.nextTargetSource} ₹${row.nextCashTarget.toFixed(1)}`
        : '';
    return `${row.symbol} ${row.side} Approaching ${row.targetSource} ${tgt} · ${rem.toFixed(
      1
    )}pt left${nextHint}`;
  }

  private pushSectorIgnitionAlerts(
    sectors: SectorIndexSummary[],
    stocks: StockAnalyticsRow[],
    nowIst: string,
    isSeed: boolean
  ) {
    const stockMap = new Map<string, StockAnalyticsRow>();
    for (const s of stocks) stockMap.set(s.symbol, s);

    for (const sec of sectors) {
      if (
        (sec.ignitionStage !== 'EARLY_IGNITION' && sec.ignitionStage !== 'ROTATION_SURGE') ||
        !sec.confirmedDirection
      ) {
        continue;
      }
      const leader = sec.leaderSymbols.map((sym) => stockMap.get(sym)).find(Boolean);
      if (!leader) continue;

      const dedupeKey = `SECTOR:${sec.indexName}:${sec.ignitionStage}:${sec.confirmedDirection}`;
      if (this.alertDedupe.has(dedupeKey)) continue;
      this.alertDedupe.add(dedupeKey);

      const dir = sec.confirmedDirection;
      const stageLabel =
        sec.ignitionStage === 'ROTATION_SURGE' ? 'Sector Rotation Surge' : 'Early Sector Ignition';
      const gapStr = `${sec.avgGapPct >= 0 ? '+' : ''}${sec.avgGapPct.toFixed(1)}%`;
      const liveStr = `${sec.pctChange >= 0 ? '+' : ''}${sec.pctChange.toFixed(2)}%`;
      const watchCnt = dir === 'CE' ? sec.ceWatchCount : sec.peWatchCount;

      const alert: BreakoutAlert = {
        id: `SEC-${sec.sector}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestampIst: nowIst,
        symbol: leader.symbol,
        side: dir,
        tier: leader.tier,
        sector: sec.sector,
        priority: leader.priority,
        category: 'SECTOR_IGNITION',
        headline: `${sec.indexName.replace('NIFTY ', '')} ${dir} ${stageLabel} · Gap ${gapStr} → ${liveStr} · ${sec.breadthPct}% Breadth (${watchCnt}/${sec.stockCount}) · Leaders: ${sec.leaderSymbols.join(', ')}`,
        reasonSummary: `Avg TM-RVOL ${sec.avgRvolTm20.toFixed(1)}x · ${sec.rvolSurgeCount} stocks surging · Post-open ${sec.postOpenMovePct >= 0 ? '+' : ''}${sec.postOpenMovePct.toFixed(2)}%`,
        gapPct: sec.pctChange,
        cashShares: leader.cashShares,
        rvolTm20: sec.avgRvolTm20,
        oiChange1dPct: leader.oiChange1dPct,
        deliveryPct: leader.deliveryPct,
        mtfRsiConfluence: `${sec.breadthPct}% Sector Breadth · ${sec.rvolSurgeCount} RVOL Surge`,
        maCrossLabel: `Leaders: ${sec.leaderSymbols.join(', ')}`,
        roomPoints: leader.liveRoomPoints,
        roomPct: leader.liveRoomPct,
        roomAlertStage: leader.roomAlertStage,
        score: Math.min(99, Math.max(leader.breakoutScore, 85)),
        optionSymbol: leader.option.optionSymbol,
        optionLtp: leader.option.ltp,
        isRealStock: leader.isLiveSynced,
        read: isSeed,
      };

      this.alerts.unshift(alert);
      this.trimAlertBuffer();
    }
  }

  private seedInitialBreakoutAlerts() {
    if (!this.lastSnapshot) return;
    const nowIst = formatIstTime();
    const realOnly = this.lastSnapshot.stocks.filter((s) => s.isLiveSynced);
    const alertUniverse = realOnly.length > 0 ? realOnly : this.lastSnapshot.stocks;

    // Only emit strict 7-condition confluence alerts (stop all noisy/unnecessary alerts)
    this.pushStrictConfluenceAlerts(alertUniverse, nowIst, true);
    this.syncSnapshotAlerts();
  }

  private pushStrictConfluenceAlerts(
    stocks: StockAnalyticsRow[],
    nowIst: string,
    isSeed: boolean
  ) {
    const currentlyAlignedKeys = new Set<string>();

    for (const row of stocks) {
      const sc = row.strictConfluence;
      if (!sc || !sc.alignedSide || sc.activeTriggerState === 'NONE') continue;

      const side = sc.alignedSide;
      const trig = sc.activeTriggerState; // 'M5_8C' | 'M1_10C' | 'BOTH_5M_1M'
      const activeKey = `${row.symbol}:${side}:${trig}`;
      currentlyAlignedKeys.add(activeKey);

      // Edge-triggered per stage:
      // - Fires once if 5m hits 8/8 candles
      // - Fires once if 1m hits 10/10 candles
      // - Fires once as an upgraded BOTH ALIGNED alert if 5m (8/8) AND 1m (10/10) align together
      if (this.strictAlignedActiveKeys.has(activeKey)) continue;
      this.strictAlignedActiveKeys.add(activeKey);

      const cmp = side === 'CE' ? '>' : '<';
      const rsiLvl = side === 'CE' ? '>70' : '<30';
      const optRsi = side === 'CE' ? sc.rsi10_1hOptCe : sc.rsi10_1hOptPe;
      const m5Cnt = side === 'CE' ? sc.m5CandlesGt70Of8 : sc.m5CandlesLt30Of8;
      const m1Cnt = side === 'CE' ? sc.m1CandlesGt70Of10 : sc.m1CandlesLt30Of10;
      const rvolTxt =
        row.rvolTm20 !== null ? `${row.rvolTm20.toFixed(1)}x` : `${row.vol60Burst.toFixed(1)}x`;
      const sharesTxt = `${Math.round(row.cashShares / 1000)}k`;

      const trigBadge =
        trig === 'BOTH_5M_1M'
          ? '5m (8/8) + 1m (10/10) BOTH ALIGNED'
          : trig === 'M5_8C'
          ? '5m (8/8 Candles) TRIGGER'
          : '1m (10/10 Candles) TRIGGER';

      const headline = `${row.symbol} ${side} · ${trigBadge} · RVOL ${rvolTxt} · ${sharesTxt} sh`;
      const reasonSummary = `1D R(6) ${sc.rsi6Daily} (${rsiLvl}) · 1H R(5) ${sc.rsi5_1h} · 1H ${side} Opt R(10) ${optRsi} (>70) · 5m ${m5Cnt}/8c · 1m ${m1Cnt}/10c · P ₹${row.ltp.toFixed(1)} ${cmp} SMA20 ₹${sc.sma20Daily.toFixed(1)}, SMA200 ₹${sc.sma200Daily.toFixed(1)}, ST(7,3) ₹${sc.supertrend73.toFixed(1)}`;

      const alert: BreakoutAlert = {
        id: `STRICT-${row.symbol}-${side}-${trig}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestampIst: nowIst,
        symbol: row.symbol,
        side,
        tier: row.tier,
        sector: row.sector,
        priority: row.priority,
        category: 'STRICT_CONFLUENCE',
        headline,
        reasonSummary,
        gapPct: row.liveChangePct,
        cashShares: row.cashShares,
        rvolTm20: row.rvolTm20,
        oiChange1dPct: row.oiChange1dPct,
        deliveryPct: row.deliveryPct,
        mtfRsiConfluence: `1D R6 ${sc.rsi6Daily} · 1H R5 ${sc.rsi5_1h} · 1H Opt R10 ${optRsi} · 5m ${m5Cnt}/8c · 1m ${m1Cnt}/10c`,
        maCrossLabel: `P ${cmp} SMA20 / SMA200 / ST(7,3) ${sc.supertrendDir} · Held ${sc.heldSinceIst ?? nowIst}`,
        roomPoints: row.liveRoomPoints,
        roomPct: row.liveRoomPct,
        roomAlertStage: row.roomAlertStage,
        score: trig === 'BOTH_5M_1M' ? 99 : Math.min(97, Math.max(row.breakoutScore, 93)),
        optionSymbol: row.option.optionSymbol,
        optionLtp: row.option.ltp,
        isRealStock: row.isLiveSynced,
        read: isSeed,
      };

      this.alerts.unshift(alert);
      this.trimAlertBuffer();
    }

    // Re-arm any stage that dropped out so a fresh re-alignment fires again
    for (const k of Array.from(this.strictAlignedActiveKeys)) {
      if (!currentlyAlignedKeys.has(k)) {
        this.strictAlignedActiveKeys.delete(k);
      }
    }
  }

  private pushMonthlyRsiAutoAlerts(
    stocks: StockAnalyticsRow[],
    nowIst: string,
    isSeed: boolean
  ) {
    for (const row of stocks) {
      const m = row.monthlyRsi;
      if (!m || m.barsCount < 3) continue;

      const r2 = m.rsi2;
      const emitMonthlyAlert = (
        alertSide: Side,
        levelTag: string,
        headline: string,
        detail: string,
        dedupeSuffix: string,
        priorityBoost: number
      ) => {
        const dedupeKey = `MONTHLY_RSI:${row.symbol}:${alertSide}:${dedupeSuffix}`;
        if (this.alertDedupe.has(dedupeKey)) return;
        this.alertDedupe.add(dedupeKey);

        const alert: BreakoutAlert = {
          id: `MRSI-${row.symbol}-${dedupeSuffix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          timestampIst: nowIst,
          symbol: row.symbol,
          side: alertSide,
          tier: row.tier,
          sector: row.sector,
          priority: row.priority,
          category: 'MONTHLY_RSI_CROSS',
          headline,
          reasonSummary: `${detail} · W-RV ${row.weeklyRvol.toFixed(2)}x · W-RT ${row.weeklyRturnover.toFixed(2)}x`,
          gapPct: row.liveChangePct,
          cashShares: row.cashShares,
          rvolTm20: row.rvolTm20,
          oiChange1dPct: row.oiChange1dPct,
          deliveryPct: row.deliveryPct,
          mtfRsiConfluence: `${levelTag} · 1M(2) ${r2.prev.toFixed(1)}→${r2.current.toFixed(1)} · 1M(14) ${m.rsi14.current.toFixed(1)}`,
          maCrossLabel: `W-RVOL ${row.weeklyRvol.toFixed(2)}x · W-RTurn ${row.weeklyRturnover.toFixed(2)}x`,
          roomPoints: row.liveRoomPoints,
          roomPct: row.liveRoomPct,
          roomAlertStage: row.roomAlertStage,
          score: Math.min(99, Math.max(row.breakoutScore, priorityBoost)),
          optionSymbol: row.option.optionSymbol,
          optionLtp: row.option.ltp,
          isRealStock: row.isLiveSynced,
          read: isSeed,
        };
        this.alerts.unshift(alert);
        this.trimAlertBuffer();
      };

      // Priority 1: Automatic Monthly 2-Candle RSI Alerts (70/30 and 50-100 CE / 50-0 PE)
      if (r2.crossedAbove70) {
        emitMonthlyAlert(
          'CE',
          '1M(2) >70',
          `${row.symbol} CE Monthly RSI(2) Crossed >70 (${r2.prev.toFixed(1)} → ${r2.current.toFixed(1)}) · Auto 2-Candle Alert`,
          `Monthly 2-candle RSI broke above 70 into strong bullish CE momentum`,
          'P2_GT70',
          92
        );
      } else if (r2.crossedAbove50) {
        emitMonthlyAlert(
          'CE',
          '1M(2) 50–100',
          `${row.symbol} CE Monthly RSI(2) Crossed >50 (${r2.prev.toFixed(1)} → ${r2.current.toFixed(1)} · CE 50–100 Zone)`,
          `Monthly 2-candle RSI crossed above 50 into CE 50–100 zone`,
          'P2_GT50',
          86
        );
      }

      if (r2.crossedBelow30) {
        emitMonthlyAlert(
          'PE',
          '1M(2) <30',
          `${row.symbol} PE Monthly RSI(2) Crossed <30 (${r2.prev.toFixed(1)} → ${r2.current.toFixed(1)}) · Auto 2-Candle Alert`,
          `Monthly 2-candle RSI broke below 30 into strong bearish PE momentum`,
          'P2_LT30',
          92
        );
      } else if (r2.crossedBelow50) {
        emitMonthlyAlert(
          'PE',
          '1M(2) 50–0',
          `${row.symbol} PE Monthly RSI(2) Crossed <50 (${r2.prev.toFixed(1)} → ${r2.current.toFixed(1)} · PE 50–0 Zone)`,
          `Monthly 2-candle RSI crossed below 50 into PE 50–0 zone`,
          'P2_LT50',
          86
        );
      }

      // Priority 2: Automatic Monthly Multi-Period (3..14 Candles) Cross Alerts (50-100 CE / 50-0 PE & 70/30)
      const p3to14Ce70 = m.crossed70CePeriods.filter((p) => p >= 3);
      const p3to14Ce50 = m.crossed50CePeriods.filter((p) => p >= 3);
      const p3to14Pe30 = m.crossed30PePeriods.filter((p) => p >= 3);
      const p3to14Pe50 = m.crossed50PePeriods.filter((p) => p >= 3);

      if (p3to14Ce70.length > 0) {
        const pList = p3to14Ce70.join(',');
        const sampleP = p3to14Ce70[0];
        const pt = m.byPeriod[sampleP];
        emitMonthlyAlert(
          'CE',
          `1M(${pList}) >70`,
          `${row.symbol} CE Monthly RSI(${pList}) Crossed >70 (${pt.prev.toFixed(1)} → ${pt.current.toFixed(1)})`,
          `Monthly RSI periods [${pList}] crossed above 70`,
          `MULTI_GT70_${sampleP}`,
          88
        );
      } else if (p3to14Ce50.length > 0) {
        const pList = p3to14Ce50.join(',');
        const sampleP = p3to14Ce50[0];
        const pt = m.byPeriod[sampleP];
        emitMonthlyAlert(
          'CE',
          `1M(${pList}) 50–100`,
          `${row.symbol} CE Monthly RSI(${pList}) Crossed >50 (${pt.prev.toFixed(1)} → ${pt.current.toFixed(1)} · CE 50–100)`,
          `Monthly RSI periods [${pList}] crossed above 50 into CE 50–100 zone`,
          `MULTI_GT50_${sampleP}`,
          82
        );
      }

      if (p3to14Pe30.length > 0) {
        const pList = p3to14Pe30.join(',');
        const sampleP = p3to14Pe30[0];
        const pt = m.byPeriod[sampleP];
        emitMonthlyAlert(
          'PE',
          `1M(${pList}) <30`,
          `${row.symbol} PE Monthly RSI(${pList}) Crossed <30 (${pt.prev.toFixed(1)} → ${pt.current.toFixed(1)})`,
          `Monthly RSI periods [${pList}] crossed below 30`,
          `MULTI_LT30_${sampleP}`,
          88
        );
      } else if (p3to14Pe50.length > 0) {
        const pList = p3to14Pe50.join(',');
        const sampleP = p3to14Pe50[0];
        const pt = m.byPeriod[sampleP];
        emitMonthlyAlert(
          'PE',
          `1M(${pList}) 50–0`,
          `${row.symbol} PE Monthly RSI(${pList}) Crossed <50 (${pt.prev.toFixed(1)} → ${pt.current.toFixed(1)} · PE 50–0)`,
          `Monthly RSI periods [${pList}] crossed below 50 into PE 50–0 zone`,
          `MULTI_LT50_${sampleP}`,
          82
        );
      }
    }
  }

  private evaluateLiveAlerts(stocks: StockAnalyticsRow[], nowIst: string) {
    const realOnly = stocks.filter((s) => s.isLiveSynced);
    const alertUniverse = realOnly.length > 0 ? realOnly : stocks;

    // Strictly alert ONLY on 7/7 Confluence (SMA20, SMA200, Supertrend 7,3, 1D/15m/5m RSI9, 1m RSI14)
    this.pushStrictConfluenceAlerts(alertUniverse, nowIst, false);
    this.syncSnapshotAlerts();
  }

  private pushAlertForRow(
    row: StockAnalyticsRow,
    nowIst: string,
    isSeed: boolean,
    forcedCategory?: BreakoutAlert['category']
  ) {
    let category: BreakoutAlert['category'] = forcedCategory ?? 'MTF_CONFLUENCE';
    let headline = `${row.symbol} ${row.side} MTF RSI + Gap Confluence`;

    if (category === 'LEVEL_ROOM_BREAK') {
      if (!this.isEarlyRoomAlertCandidate(row)) return;
      headline = this.buildEarlyRoomHeadline(row);
    } else if (
      category === 'RVOL_ACCELERATION' ||
      (!forcedCategory && row.lateStartSurge) ||
      (!forcedCategory && row.rvolTrend === 'SURGING' && row.rvolAcceleration >= 2.8)
    ) {
      category = 'RVOL_ACCELERATION';
      if (row.lateStartSurge) {
        headline = `${row.symbol} ${row.side} Late-Start RVOL Surge (${row.rvolAcceleration.toFixed(
          1
        )}x 5m Vol · Gap ${row.gapPct >= 0 ? '+' : ''}${row.gapPct.toFixed(1)}% → ${
          row.liveChangePct >= 0 ? '+' : ''
        }${row.liveChangePct.toFixed(1)}%)`;
      } else {
        headline = `${row.symbol} ${row.side} Surging RVOL (${row.rvolAcceleration.toFixed(1)}x 5m Vol${
          row.rvolRisingBars >= 2 ? ` · ${row.rvolRisingBars} Rising Bars` : ''
        })`;
      }
    } else if (
      !forcedCategory &&
      (row.primaryMaSignal.type === 'BULLISH_CROSS' || row.primaryMaSignal.type === 'BEARISH_CROSS')
    ) {
      category = 'MA_CROSSOVER';
      headline = `${row.symbol} ${row.primaryMaSignal.pair} ${
        row.primaryMaSignal.type === 'BULLISH_CROSS' ? 'Bullish' : 'Bearish'
      } Crossover (${row.primaryMaSignal.timeframe})`;
    } else if (!forcedCategory && this.isEarlyRoomAlertCandidate(row)) {
      category = 'LEVEL_ROOM_BREAK';
      headline = this.buildEarlyRoomHeadline(row);
    } else if (!forcedCategory && row.vol60Burst >= 2.8) {
      category = 'VOLATILITY_BURST';
      headline = `${row.symbol} ${row.side} ${row.vol60Burst}x VOL60 Volatility Burst`;
    }

    const dedupeKey =
      category === 'LEVEL_ROOM_BREAK'
        ? `${row.symbol}:LEVEL_ROOM_BREAK:${row.roomAlertStage}:${row.cashTarget?.toFixed(1) ?? 'NA'}`
        : `${row.symbol}:${category}:${Math.floor(this.tickCount / 45)}`;
    if (!isSeed && this.alertDedupe.has(dedupeKey)) return;
    if (isSeed && this.alertDedupe.has(dedupeKey)) return;
    this.alertDedupe.add(dedupeKey);

    const alignedCount = row.side === 'CE' ? row.mtfBullishCount : row.mtfBearishCount;
    const alert: BreakoutAlert = {
      id: `${row.symbol}-${category}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestampIst: nowIst,
      symbol: row.symbol,
      side: row.side,
      tier: row.tier,
      sector: row.sector,
      priority: row.priority,
      category,
      headline,
      reasonSummary: row.breakoutReasons.join(' · ') || 'Active F&O Gapboard Candidate',
      gapPct: row.liveChangePct,
      cashShares: row.cashShares,
      rvolTm20: row.rvolTm20,
      oiChange1dPct: row.oiChange1dPct,
      deliveryPct: row.deliveryPct,
      mtfRsiConfluence: `${alignedCount}/7 TFs · 10c>70: ${row.maxRsi10CandlesGt70}/10`,
      maCrossLabel: `${row.primaryMaSignal.pair} ${row.primaryMaSignal.type.replace('_', ' ')}`,
      roomPoints: row.liveRoomPoints,
      roomPct: row.liveRoomPct,
      roomAlertStage: row.roomAlertStage,
      score: row.breakoutScore,
      optionSymbol: row.option.optionSymbol,
      optionLtp: row.option.ltp,
      isRealStock: row.isLiveSynced,
      read: isSeed,
    };

    this.alerts.unshift(alert);
    this.trimAlertBuffer();
  }

  public getSnapshot(): MarketSnapshotResponse {
    if (this.lastSnapshot) {
      this.lastSnapshot.alerts = this.buildRetainedAlerts(90);
      return this.lastSnapshot;
    }
    return this.recomputeSnapshot();
  }

  public getStockDetail(symbol: string): StockDetailResponse | null {
    const clean = symbol.toUpperCase();
    const st = this.states.get(clean);
    const snap = this.getSnapshot();
    const row = snap.stocks.find((s) => s.symbol === clean);
    if (!st || !row) return null;

    const c15 = st.bars15m.map((b) => b.close);
    const bars4h = this.aggregateNse4hBars(st.hourlyBars);
    const dailyWithLive = this.getDailyBarsWithLiveToday(st);
    const candlesByTf = {
      '1m': st.bars1m.slice(-780),
      '5m': st.bars5m.slice(-375),
      '15m': st.bars15m.slice(-200),
      '1h': st.hourlyBars.slice(-180),
      '4h': bars4h.slice(-60),
      '1D': dailyWithLive.slice(-120),
    };
    const dteDays = this.computeDaysToExpiry();
    const optionCandlesByTf = {
      '1m': this.buildOptionCandlesFromCash(candlesByTf['1m'], row.option, dteDays),
      '5m': this.buildOptionCandlesFromCash(candlesByTf['5m'], row.option, dteDays),
      '15m': this.buildOptionCandlesFromCash(candlesByTf['15m'], row.option, dteDays),
      '1h': this.buildOptionCandlesFromCash(candlesByTf['1h'], row.option, dteDays),
      '4h': this.buildOptionCandlesFromCash(candlesByTf['4h'], row.option, dteDays),
      '1D': this.buildOptionCandlesFromCash(candlesByTf['1D'], row.option, dteDays),
    };
    const sessionInfo = this.buildSessionTimeframeInfo(candlesByTf);
    return {
      stock: row,
      candlesByTf,
      optionCandlesByTf,
      sessionInfo,
      ema9Series15m: computeEMA(c15, 9).map((v) => Number(v.toFixed(2))),
      ema21Series15m: computeEMA(c15, 21).map((v) => Number(v.toFixed(2))),
      rsi14Series15m: computeWilderRSI(c15, 14).map((v) => Number(v.toFixed(1))),
      rsi10Series15m: computeWilderRSI(c15, 10).map((v) => Number(v.toFixed(1))),
      // Exact zgl Pine Script draw order: joined MTF overlay levels underneath, then LG LIGHT, then LG DARK last on top
      allLevels: [...st.zglLevels, ...st.lightLevels, ...st.darkLevels],
    };
  }

  /**
   * Batch ATM Option-Only mini charts + projected ZGL Option Levels for the 26-seat
   * IMP Positional Option Chart Wall & Top 2 Spotlight (NEVER returns stock/cash bars).
   */
  public getOptionMiniCharts(
    symbols: string[],
    tf: '5m' | '15m' | '1h' | '1D' = '1h'
  ): OptionMiniChartsResponse {
    const snap = this.getSnapshot();
    const rowBySym = new Map(snap.stocks.map((s) => [s.symbol, s]));
    const dteDays = this.computeDaysToExpiry();
    const charts: Record<string, OptionMiniChartItem> = {};

    const uniqueSymbols = Array.from(
      new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))
    ).slice(0, 32);

    for (const sym of uniqueSymbols) {
      const st = this.states.get(sym);
      const row = rowBySym.get(sym);
      if (!st || !row) continue;

      const dailyWithLive = this.getDailyBarsWithLiveToday(st);
      const rawCashBars =
        tf === '5m'
          ? st.bars5m.slice(-220)
          : tf === '15m'
          ? st.bars15m.slice(-160)
          : tf === '1D'
          ? dailyWithLive.slice(-160)
          : st.hourlyBars.slice(-160);

      const optionBars = this.buildOptionCandlesFromCash(rawCashBars, row.option, dteDays);

      // Project ZGL levels onto the ATM option price axis via Black-Scholes
      const optSigma = Math.max(0.12, Math.min(0.85, (row.option.ivPct || 28) / 100));
      const bsSpot = Math.max(
        0.25,
        this.priceBlackScholes(row.ltp, row.option.strike, Math.max(0.5, dteDays), optSigma, row.option.side)
      );
      const scaleAnchor = bsSpot > 0 ? row.option.ltp / bsSpot : 1;

      const allZgl = [...st.darkLevels, ...st.lightLevels, ...st.zglLevels];
      const nearZgl = allZgl
        .filter((lv) => Math.abs(lv.price - row.ltp) / Math.max(1, row.ltp) <= 0.18)
        .sort((a, b) => Math.abs(a.price - row.ltp) - Math.abs(b.price - row.ltp))
        .slice(0, 16);

      const optionLevels = nearZgl.map((lv) => {
        const bsAtLvl = this.priceBlackScholes(
          lv.price,
          row.option.strike,
          Math.max(0.5, dteDays),
          optSigma,
          row.option.side
        );
        const projectedOptPrice = Number(Math.max(0.1, bsAtLvl * scaleAnchor).toFixed(2));
        const isTarget =
          row.cashTarget !== null && Math.abs(lv.price - row.cashTarget) <= Math.max(0.25, row.ltp * 0.0015);
        return {
          price: projectedOptPrice,
          stockPrice: lv.price,
          source: lv.source,
          label: lv.label,
          zglColor: lv.zglColor,
          confluenceCount: lv.confluenceCount,
          isTarget,
        };
      });

      // Overlay Option Floor Pivot R1, R2, R3 directly on the ATM Option chart
      const ppOpt = row.positionalPriority;
      if (ppOpt && ppOpt.optionPivotR1 > 0) {
        const pivotExtras: Array<{ price: number; stockPrice: number; label: string; color: string }> = [
          {
            price: ppOpt.optionPivotR1,
            stockPrice: row.side === 'CE' ? ppOpt.pivotR1 : ppOpt.pivotS1,
            label: 'Opt R1',
            color: '#38BDF8',
          },
          {
            price: ppOpt.optionPivotR2,
            stockPrice: row.side === 'CE' ? ppOpt.pivotR2 : ppOpt.pivotS2,
            label: 'Opt R2',
            color: '#F59E0B',
          },
          {
            price: ppOpt.optionPivotR3,
            stockPrice: row.side === 'CE' ? ppOpt.pivotR3 : ppOpt.pivotS3,
            label: 'Opt R3',
            color: '#F97316',
          },
        ];
        for (const pe of pivotExtras) {
          optionLevels.push({
            price: pe.price,
            stockPrice: pe.stockPrice,
            source: 'LIGHT',
            label: pe.label,
            zglColor: pe.color,
            confluenceCount: 2,
            isTarget: false,
          });
        }
      }

      charts[sym] = {
        symbol: sym,
        timeframe: tf,
        optionBars,
        optionLevels,
        optionContract: row.option,
        rsi5_1hOpt: row.positionalPriority?.rsi5_1hOpt ?? 50,
        liveOptionLtp: row.option.ltp,
        firstOptionLtp: row.option.firstLtp,
      };
    }

    return {
      timeframe: tf,
      timestampIst: snap.timestampIst,
      charts,
    };
  }

  /**
   * POSITIONAL PRIORITY — ZGL 100-Point Scoring Rubric:
   *   1. Daily trend and indicators                 25 pts
   *   2. Sector strength — 1, 3, 5 and 10 days      20 pts
   *   3. Daily and multi-session volume             15 pts
   *   4. 1-hour option RSI(5)                       15 pts
   *   5. Futures price and OI alignment             10 pts
   *   6. Available room to next ZGL level           10 pts
   *   7. Option liquidity and bid/ask spread         5 pts
   *   TOTAL                                        100 pts
   * Does NOT modify GAPBOARD ranking (activityScore / rankGlobal / priority).
   */
  private attachPositionalPriorityScores(
    rows: StockAnalyticsRow[],
    sectorIndices: SectorIndexSummary[],
    realPriceCount: number
  ): void {
    const sectorByIdx = new Map(sectorIndices.map((s) => [s.indexName, s]));
    const sectorByName = new Map(sectorIndices.map((s) => [s.sector, s]));

    // Cross-sectional universe distribution (compare RVOL & Cash Turnover against ALL live F&O stocks)
    const universePool = realPriceCount > 0 ? rows.filter((r) => r.isLiveSynced) : rows;
    const sortedRvols = universePool
      .map((r) => (this.specialSessionNaRvol ? r.vol60Burst : (r.rvolTm20 ?? r.vol60Burst)))
      .filter((v) => Number.isFinite(v))
      .sort((a, b) => a - b);
    const sortedTurnovers = universePool
      .map((r) => r.turnoverCr)
      .filter((v) => Number.isFinite(v))
      .sort((a, b) => a - b);
    const computePercentile = (sorted: number[], val: number): number => {
      if (sorted.length === 0) return 50;
      let lo = 0;
      let hi = sorted.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] <= val) lo = mid + 1;
        else hi = mid;
      }
      return Math.round((lo / sorted.length) * 100);
    };

    // Time-of-day intraday volume curve so turnover thresholds work cleanly from 09:20 AM through 15:30 PM
    const nowIstDate = new Date(Date.now() + 19800 * 1000);
    const nowIstMins = nowIstDate.getUTCHours() * 60 + nowIstDate.getUTCMinutes();
    const isIntradaySessionNow =
      nowIstDate.getUTCDay() >= 1 &&
      nowIstDate.getUTCDay() <= 5 &&
      nowIstMins >= 9 * 60 + 15 &&
      nowIstMins < 15 * 60 + 30;
    const sessionVolProgress = isIntradaySessionNow
      ? Math.min(1, Math.max(0.14, Math.pow((nowIstMins - 555) / 375, 0.72)))
      : 1.0;

    for (const row of rows) {
      const aux = this.positionalAuxCache.get(row.symbol);
      const sc = row.strictConfluence;
      const isCe = row.side === 'CE';
      const dirSign = isCe ? 1 : -1;

      const sec =
        (row.sectorIndex ? sectorByIdx.get(row.sectorIndex) : undefined) ??
        sectorByName.get(row.sector);

      const sector1dPct = sec?.pctChange ?? row.liveChangePct;
      const sector3dPct = sec?.sectorReturn3dPct ?? aux?.ret3dPct ?? sector1dPct;
      const sector5dPct = sec?.sectorReturn5dPct ?? aux?.ret5dPct ?? sector1dPct;
      const sector10dPct = sec?.sectorReturn10dPct ?? aux?.ret10dPct ?? sector1dPct;
      const sectorBreadthPct = sec?.breadthPct ?? 50;
      const relativeStrengthVsSectorPct = Number(
        ((row.liveChangePct - sector1dPct) * dirSign).toFixed(2)
      );

      const rsi5_1hOptCe = aux?.rsi5_1hOptCe ?? 50;
      const rsi5_1hOptPe = aux?.rsi5_1hOptPe ?? 50;
      const rsi5_1hOpt = isCe ? rsi5_1hOptCe : rsi5_1hOptPe;

      // 1) Daily trend and indicators (max 25 pts)
      const rsi6Daily = sc?.rsi6Daily ?? 50;
      const rsi6Aligned = isCe ? rsi6Daily > 70 : rsi6Daily < 30;
      const sma20Aligned = isCe
        ? (sc ? sc.ceChecks.aboveSma20 : row.ltp > row.sma20)
        : (sc ? sc.peChecks.belowSma20 : row.ltp < row.sma20);
      const sma200Aligned = isCe
        ? (sc ? sc.ceChecks.aboveSma200 : row.ltp > row.sma200)
        : (sc ? sc.peChecks.belowSma200 : row.ltp < row.sma200);
      const supertrendAligned = isCe
        ? Boolean(sc?.ceChecks.aboveSupertrend)
        : Boolean(sc?.peChecks.belowSupertrend);

      let rsi6Pts = 0;
      if (rsi6Aligned) rsi6Pts = 7;
      else if (isCe ? rsi6Daily >= 62 : rsi6Daily <= 38) rsi6Pts = 5;
      else if (isCe ? rsi6Daily >= 55 : rsi6Daily <= 45) rsi6Pts = 3;
      else if (isCe ? rsi6Daily >= 50 : rsi6Daily <= 50) rsi6Pts = 1.5;

      const dailyTrendIndicators = Number(
        Math.min(
          25,
          rsi6Pts +
            (sma20Aligned ? 6 : 0) +
            (sma200Aligned ? 6 : 0) +
            (supertrendAligned ? 6 : 0)
        ).toFixed(1)
      );

      // 2) Sector strength — 1, 3, 5 and 10 days (max 20 pts)
      const scoreHorizon = (retPct: number, strongThresh: number, modThresh: number): number => {
        const directional = retPct * dirSign;
        if (directional >= strongThresh) return 5;
        if (directional >= modThresh) return 3.5;
        if (directional > 0) return 2;
        if (directional > -0.3) return 0.5;
        return 0;
      };
      const s1 = scoreHorizon(sector1dPct, 1.0, 0.35);
      const s3 = scoreHorizon(sector3dPct, 2.0, 0.7);
      const s5 = scoreHorizon(sector5dPct, 3.0, 1.0);
      const s10 = scoreHorizon(sector10dPct, 4.5, 1.5);
      const breadthBonus =
        sec?.confirmedDirection === row.side && sectorBreadthPct >= 55
          ? 2
          : sectorBreadthPct >= 50
          ? 1
          : 0;
      const sectorStrengthMultiDay = Number(
        Math.min(20, s1 + s3 + s5 + s10 + breadthBonus).toFixed(1)
      );

      // 3) Daily and multi-session volume (max 15 pts)
      const effRvol = this.specialSessionNaRvol ? row.vol60Burst : (row.rvolTm20 ?? row.vol60Burst);
      const rvolAligned = effRvol >= 1.2;
      const cashSharesAligned = row.cashShares >= 50000;
      let rvolPts = 0;
      if (effRvol >= 2.2) rvolPts = 6;
      else if (effRvol >= 1.6) rvolPts = 5;
      else if (effRvol >= 1.2) rvolPts = 3.5;
      else if (effRvol >= 0.9) rvolPts = 1.5;

      let sharePts = 0;
      if (row.cashShares >= 500000) sharePts = 4;
      else if (row.cashShares >= 150000) sharePts = 3;
      else if (row.cashShares >= 50000) sharePts = 2;
      else if (row.cashShares >= 20000) sharePts = 1;

      const multiRatio = Math.max(row.weeklyRvol ?? 1, aux?.multiSessionVolRatio ?? 1);
      let multiVolPts = 0;
      if (multiRatio >= 1.8) multiVolPts = 5;
      else if (multiRatio >= 1.35) multiVolPts = 3.8;
      else if (multiRatio >= 1.1) multiVolPts = 2.5;
      else if (multiRatio >= 0.9) multiVolPts = 1;

      const dailyMultiSessionVolume = Number(
        Math.min(15, rvolPts + sharePts + multiVolPts).toFixed(1)
      );

      // 4) 1-hour option RSI(5) (max 15 pts)
      const h1OptRsi5Aligned = rsi5_1hOpt > 70;
      let h1OptionRsi5 = 0;
      if (rsi5_1hOpt >= 78) h1OptionRsi5 = 15;
      else if (rsi5_1hOpt >= 70) h1OptionRsi5 = 13.5;
      else if (rsi5_1hOpt >= 62) h1OptionRsi5 = 10.5;
      else if (rsi5_1hOpt >= 55) h1OptionRsi5 = 7.5;
      else if (rsi5_1hOpt >= 48) h1OptionRsi5 = 4.5;
      else if (rsi5_1hOpt >= 40) h1OptionRsi5 = 2;
      else h1OptionRsi5 = 0.5;

      // 5) Futures price and OI alignment (max 10 pts)
      const priceAligned = isCe ? row.liveChangePct >= 0.5 : row.liveChangePct <= -0.5;
      const oi1d = row.oiChange1dPct ?? 0;
      const oi5d = row.oiChange5dPct ?? 0;
      const deliv = row.deliveryPct ?? 0;
      let futOiPts = 0;
      if (priceAligned) futOiPts += 3;
      else if (row.liveChangePct * dirSign > 0) futOiPts += 1.5;

      if (oi1d >= 4) futOiPts += 3.5;
      else if (oi1d >= 1.2) futOiPts += 2.5;
      else if (oi1d > -1) futOiPts += 1;

      if (oi5d >= 8) futOiPts += 2.5;
      else if (oi5d >= 2.5) futOiPts += 1.5;
      else if (oi5d > 0) futOiPts += 0.8;

      if (deliv >= 50) futOiPts += 1;
      else if (deliv >= 38) futOiPts += 0.5;

      const futuresPriceOiAlignment = Number(Math.min(10, futOiPts).toFixed(1));

      // 6) Available room to next ZGL level (max 10 pts)
      const allZgl = aux?.allZglLevels ?? [...row.darkLevels, ...row.lightLevels];
      const nextZglCandidates = allZgl
        .filter((lv) => (isCe ? lv.price > row.ltp * 1.001 : lv.price < row.ltp * 0.999))
        .sort((a, b) => Math.abs(a.price - row.ltp) - Math.abs(b.price - row.ltp));
      const nearestZgl = nextZglCandidates[0] ?? null;
      const nextZglLevelPrice = row.cashTarget ?? nearestZgl?.price ?? null;
      const nextZglLevelLabel = nearestZgl?.label ?? row.targetSource ?? null;
      const zglConfluenceCount = nearestZgl?.confluenceCount ?? 1;

      let zglLevelRoom = 0;
      const roomPts = row.liveRoomPoints ?? 0;
      if (
        row.roomStatus === 'ROOM_AVAILABLE' &&
        row.roomAlertStage !== 'PULLBACK_RETEST' &&
        roomPts >= row.minRoomRequired
      ) {
        if (
          row.roomAlertStage === 'EARLY_ENTRY' ||
          row.roomAlertStage === 'NEXT_LEVEL_ROLLOVER'
        ) {
          zglLevelRoom = 10;
        } else if (row.roomAlertStage === 'APPROACHING_TARGET') {
          zglLevelRoom = 6.5;
        } else {
          zglLevelRoom = 7.5;
        }
      } else if (row.roomStatus === 'ROOM_AVAILABLE' && roomPts > 0) {
        zglLevelRoom = 4;
      } else if (nearestZgl) {
        const distPct = Math.abs(nearestZgl.price - row.ltp) / Math.max(1, row.ltp) * 100;
        zglLevelRoom = distPct >= 1.2 ? 6 : distPct >= 0.5 ? 3 : 1;
      }

      // 7) Option liquidity and bid/ask spread (max 5 pts)
      const spr = row.option.spreadBps;
      const optOi = row.option.oi;
      let optionLiquiditySpread = 0.5;
      if (spr <= 180 && optOi >= 40000) optionLiquiditySpread = 5;
      else if (spr <= 320 && optOi >= 15000) optionLiquiditySpread = 4;
      else if (spr <= 550) optionLiquiditySpread = 3;
      else if (spr <= 850) optionLiquiditySpread = 1.5;

      const breakdown: PositionalPriorityBreakdown = {
        dailyTrendIndicators,
        sectorStrengthMultiDay,
        dailyMultiSessionVolume,
        h1OptionRsi5,
        futuresPriceOiAlignment,
        zglLevelRoom,
        optionLiquiditySpread,
      };

      const rawTotal =
        dailyTrendIndicators +
        sectorStrengthMultiDay +
        dailyMultiSessionVolume +
        h1OptionRsi5 +
        futuresPriceOiAlignment +
        zglLevelRoom +
        optionLiquiditySpread;
      const totalScore = Math.max(0, Math.min(100, Math.round(rawTotal)));

      // Missing or stale critical data check -> WAIT
      const missingReasons: string[] = [];
      if (realPriceCount > 0 && !row.isLiveSynced) missingReasons.push('Unverified live quote');
      if (row.option.quoteAgeSec > 180) missingReasons.push(`Stale opt (${row.option.quoteAgeSec}s)`);
      if ((aux?.dailyBarsCount ?? 0) < 20) missingReasons.push('Insufficient daily bars');
      if (!Number.isFinite(row.option.ltp) || row.option.ltp <= 0) missingReasons.push('No option LTP');

      // Classic Floor Pivots (P, R1, R2, R3, S1, S2, S3) from previous completed trading day
      const prevDayHigh = aux?.prevDayHigh ?? row.prevClose * 1.01;
      const prevDayLow = aux?.prevDayLow ?? row.prevClose * 0.99;
      const prevDayClose = row.prevClose;
      const pivotP = Number(((prevDayHigh + prevDayLow + prevDayClose) / 3).toFixed(2));
      const pivotRange = Math.max(0.05, prevDayHigh - prevDayLow);
      const pivotR1 = Number((2 * pivotP - prevDayLow).toFixed(2));
      const pivotS1 = Number((2 * pivotP - prevDayHigh).toFixed(2));
      const pivotR2 = Number((pivotP + pivotRange).toFixed(2));
      const pivotS2 = Number((pivotP - pivotRange).toFixed(2));
      const pivotR3 = Number((prevDayHigh + 2 * (pivotP - prevDayLow)).toFixed(2));
      const pivotS3 = Number((prevDayLow - 2 * (prevDayHigh - pivotP)).toFixed(2));

      const pivotBreakoutZone: PositionalPrioritySignal['pivotBreakoutZone'] = isCe
        ? row.ltp > pivotR3
          ? 'ABOVE_R3'
          : row.ltp > pivotR2
          ? 'ABOVE_R2'
          : row.ltp > pivotR1
          ? 'ABOVE_R1'
          : 'INSIDE'
        : row.ltp < pivotS3
        ? 'BELOW_S3'
        : row.ltp < pivotS2
        ? 'BELOW_S2'
        : row.ltp < pivotS1
        ? 'BELOW_S1'
        : 'INSIDE';

      // Strict Directional Cash Pivot Point Rules:
      // - Minimum breakout for CE: Cash LTP > Pivot R1; for PE: Cash LTP < Pivot S1
      // - Strong High-Priority zone: Cash CE > R2/R3 or PE < S2/S3
      const cashAboveR1OrBelowS1 = isCe ? row.ltp > pivotR1 : row.ltp < pivotS1;
      const livePivotHpHit = isCe ? row.ltp > pivotR2 : row.ltp < pivotS2;
      const livePivotHpZone: 'ABOVE_R3' | 'ABOVE_R2' | 'BELOW_S3' | 'BELOW_S2' | null =
        pivotBreakoutZone === 'ABOVE_R3' ||
        pivotBreakoutZone === 'ABOVE_R2' ||
        pivotBreakoutZone === 'BELOW_S3' ||
        pivotBreakoutZone === 'BELOW_S2'
          ? pivotBreakoutZone
          : null;

      // Exact ATM Option Floor Pivots (P, R1, R2, R3) projected from previous completed day OHLC
      const optDteNow = Math.max(0.5, this.computeDaysToExpiry());
      const optSigma = Math.max(0.12, Math.min(0.85, (row.option.ivPct || 28) / 100));
      const bsOptNow = Math.max(
        0.15,
        this.priceBlackScholes(row.ltp, row.option.strike, optDteNow, optSigma, row.option.side)
      );
      const optScaleAnchor = row.option.ltp > 0 ? row.option.ltp / bsOptNow : 1;
      const optPrevA =
        this.priceBlackScholes(prevDayHigh, row.option.strike, optDteNow + 1, optSigma, row.option.side) *
        optScaleAnchor;
      const optPrevB =
        this.priceBlackScholes(prevDayLow, row.option.strike, optDteNow + 1, optSigma, row.option.side) *
        optScaleAnchor;
      const optPrevC =
        this.priceBlackScholes(prevDayClose, row.option.strike, optDteNow + 1, optSigma, row.option.side) *
        optScaleAnchor;
      const optPrevH = Math.max(optPrevA, optPrevB, optPrevC);
      const optPrevL = Math.min(optPrevA, optPrevB, optPrevC);
      const optionPivotP = Number(((optPrevH + optPrevL + optPrevC) / 3).toFixed(2));
      const optPivotRange = Math.max(0.05, optPrevH - optPrevL);
      const optionPivotR1 = Number((2 * optionPivotP - optPrevL).toFixed(2));
      const optionPivotR2 = Number((optionPivotP + optPivotRange).toFixed(2));
      const optionPivotR3 = Number((optPrevH + 2 * (optionPivotP - optPrevL)).toFixed(2));
      const optionPivotZone: PositionalPrioritySignal['optionPivotZone'] =
        row.option.ltp > optionPivotR3
          ? 'OPT_ABOVE_R3'
          : row.option.ltp > optionPivotR2
          ? 'OPT_ABOVE_R2'
          : row.option.ltp > optionPivotR1
          ? 'OPT_ABOVE_R1'
          : row.option.ltp > optionPivotP
          ? 'OPT_ABOVE_P'
          : 'OPT_BELOW_P';
      // Mandatory Option Breakout Rule: Stock Option Price MUST be strictly above Option Pivot R1/R2/R3
      const optionAbovePivotR1 = row.option.ltp > optionPivotR1;
      const optionAbovePivotR2 = row.option.ltp > optionPivotR2;

      // Exact Positional Detection Time & Sticky High-Priority Tracking
      // Persists per NSE session + symbol + side so qualifying breakouts stay locked cleanly
      const nowMs = Date.now();
      const formatIstHmsFromMs = (ms: number) => {
        const d = new Date(ms + 19800 * 1000);
        const hh = String(d.getUTCHours()).padStart(2, '0');
        const mm = String(d.getUTCMinutes()).padStart(2, '0');
        const ss = String(d.getUTCSeconds()).padStart(2, '0');
        return `${hh}:${mm}:${ss}`;
      };
      const sessionDateIso =
        aux?.sessionDateIso ?? new Date(nowMs + 19800 * 1000).toISOString().slice(0, 10);
      const regKey = `${sessionDateIso}:${row.symbol}:${row.side}`;
      let rec = this.positionalDetectionRegistry.get(regKey);
      let registryDirty = false;

      // Sanitize any legacy non-market-hours entry automatically
      if (rec && !isNseMarketHoursIst(rec.detectedAtMs)) {
        this.positionalDetectionRegistry.delete(regKey);
        rec = undefined;
      }

      // Guard against partial cold-start hydration noise before live quotes settle
      const universeHydratedEnough = realPriceCount === 0 || realPriceCount >= 120;
      const previouslyLockedPivotHp = rec !== undefined && rec.pivotHpAtMs !== null;

      const dailyTrendChecks = {
        rsi6Aligned,
        sma20Aligned,
        sma200Aligned,
        supertrendAligned,
        rvolAligned,
        cashSharesAligned,
        h1OptRsi5Aligned,
      };
      const sevenConditionScore = Object.values(dailyTrendChecks).filter(Boolean).length;
      const isFullSevenOfSeven = sevenConditionScore === 7;
      const orDiscoveryMatched =
        sevenConditionScore >= 4 ||
        (rsi6Aligned && (sma20Aligned || supertrendAligned)) ||
        (h1OptRsi5Aligned && rvolAligned && cashSharesAligned);

      const isPreOpenNow = isNsePreOpenIst(nowMs);
      const cashExtremeR3S3 =
        pivotBreakoutZone === 'ABOVE_R3' || pivotBreakoutZone === 'BELOW_S3';
      const minCondForHp = isPreOpenNow ? 3 : 4;
      const absLiveMovePct = Math.abs(row.liveChangePct);

      // Cross-sectional universe percentiles & ₹10,000–₹40,000 1-lot institutional move capacity
      const rvolPercentile = computePercentile(sortedRvols, effRvol);
      const turnoverPercentile = computePercentile(sortedTurnovers, row.turnoverCr);
      const projected1Lot3PctRs = Math.round(row.ltp * 0.03 * 0.52 * Math.max(1, row.lotSize));
      const minTurnCrGold = isPreOpenNow ? 5 : Math.max(25, Math.round(180 * sessionVolProgress));
      const minTurnCrStr = isPreOpenNow ? 3 : Math.max(18, Math.round(120 * sessionVolProgress));
      const rsi15mVal = row.mtfRsi['15m']?.rsi14 ?? 50;
      const rsi1hVal = row.mtfRsi['1h']?.rsi14 ?? 50;
      const directionalRsiStrong = isCe
        ? rsi15mVal >= 62 || rsi1hVal >= 62 || rsi6Daily >= 62
        : rsi15mVal <= 38 || rsi1hVal <= 38 || rsi6Daily <= 38;

      // Strict Institutional Gates (minimizes IMP Positional to true high-RVOL, high-Volume, high-RSI ₹10k–₹40k movers)
      const goldRvolOk = isPreOpenNow
        ? absLiveMovePct >= 1.5
        : effRvol >= 1.5 && rvolPercentile >= 75;
      const goldVolumeOk = isPreOpenNow
        ? row.cashShares >= 25_000
        : row.turnoverCr >= minTurnCrGold &&
          turnoverPercentile >= 65 &&
          (row.cashShares >= 100_000 || row.turnoverCr >= minTurnCrGold * 1.35);
      const goldRsiOk = rsi5_1hOpt >= 70 && directionalRsiStrong;
      const goldLotCapacityOk = projected1Lot3PctRs >= 7500;
      const institutionalGatePassed =
        goldRvolOk && goldVolumeOk && goldRsiOk && goldLotCapacityOk;

      const gateFailReasons: string[] = [];
      if (!goldRvolOk) gateFailReasons.push(`RVOL ${effRvol.toFixed(2)}x (p${rvolPercentile})`);
      if (!goldVolumeOk)
        gateFailReasons.push(`Turn ₹${Math.round(row.turnoverCr)}Cr (p${turnoverPercentile})`);
      if (!goldRsiOk) gateFailReasons.push(`OptR5 ${rsi5_1hOpt.toFixed(0)} / 15m ${rsi15mVal.toFixed(0)}`);
      if (!goldLotCapacityOk) gateFailReasons.push(`1L Cap ₹${projected1Lot3PctRs}`);
      const gateSummary = institutionalGatePassed
        ? `ELITE · RVOL ${effRvol.toFixed(2)}x (Top ${Math.max(1, 100 - rvolPercentile)}%) · ₹${Math.round(row.turnoverCr)}Cr · 1L Cap ₹${Math.round(projected1Lot3PctRs / 1000)}k`
        : `Filtered: ${gateFailReasons.slice(0, 2).join(' · ')}`;

      // Strict Runners-Up Gate for STRENGTHENING (no more 0.3x–0.8x dead-volume stocks!)
      const strRvolOk = isPreOpenNow
        ? absLiveMovePct >= 1.0
        : effRvol >= 1.25 && rvolPercentile >= 65;
      const strVolumeOk = isPreOpenNow
        ? row.cashShares >= 15_000
        : row.turnoverCr >= minTurnCrStr && turnoverPercentile >= 55;
      const strRsiOk = rsi5_1hOpt >= 65 && directionalRsiStrong;

      // Elite Institutional GOLD (HIGH PRIORITY) Rule (strictly capped to Top 6 below):
      // Mandatory: ATM Option > R1 + Institutional Gate (RVOL >= 1.5x & Top 25%, Turnover Top 35%, 1H Opt RSI5 >= 70, Strong RSI, 1-Lot Cap >= ₹7.5k)
      const qualifiesEliteHighScoreLeader =
        cashAboveR1OrBelowS1 &&
        totalScore >= 78 &&
        sevenConditionScore >= 5 &&
        absLiveMovePct >= 2.0;

      const qualifiesTriggeredCoilBreakout =
        Boolean(row.swingCoil) &&
        row.swingCoil!.triggeredLive &&
        row.swingCoil!.side === row.side &&
        totalScore >= 64 &&
        sevenConditionScore >= minCondForHp &&
        absLiveMovePct >= 1.8;

      const qualifiesLiveHpNow =
        missingReasons.length === 0 &&
        optionAbovePivotR1 &&
        institutionalGatePassed &&
        ((isFullSevenOfSeven && cashAboveR1OrBelowS1 && totalScore >= 68 && absLiveMovePct >= 1.5) ||
          (livePivotHpHit &&
            totalScore >= 65 &&
            sevenConditionScore >= minCondForHp &&
            absLiveMovePct >= 2.0) ||
          (cashExtremeR3S3 &&
            optionAbovePivotR2 &&
            totalScore >= 65 &&
            sevenConditionScore >= minCondForHp &&
            absLiveMovePct >= 2.0) ||
          qualifiesEliteHighScoreLeader ||
          qualifiesTriggeredCoilBreakout);

      const isStickyKeptHighPriority = qualifiesLiveHpNow;

      let tier: PositionalPriorityTier;
      let tierLabel: PositionalPrioritySignal['tierLabel'];
      if (missingReasons.length > 0) {
        tier = 'WAIT';
        tierLabel = 'WAIT';
      } else if (isStickyKeptHighPriority) {
        tier = 'HIGH_PRIORITY';
        tierLabel = 'HIGH PRIORITY';
      } else if (
        cashAboveR1OrBelowS1 &&
        optionAbovePivotR1 &&
        totalScore >= 62 &&
        sevenConditionScore >= minCondForHp &&
        absLiveMovePct >= 1.5 &&
        strRvolOk &&
        strVolumeOk &&
        strRsiOk
      ) {
        tier = 'STRENGTHENING';
        tierLabel = 'STRENGTHENING';
      } else if (totalScore >= 50) {
        tier = 'WATCH';
        tierLabel = 'WATCH';
      } else {
        tier = 'LOW_PRIORITY';
        tierLabel = 'LOW PRIORITY';
      }

      const pdhPdlBreakout: 'PDH_BREAK' | 'PDL_BREAK' | 'NONE' =
        isCe && row.ltp > prevDayHigh
          ? 'PDH_BREAK'
          : !isCe && row.ltp < prevDayLow
          ? 'PDL_BREAK'
          : 'NONE';

      const sustainedActivityLabel = isCe
        ? `${
            row.rvolTrend === 'SURGING' || row.lateStartSurge
              ? 'Sustained Buying Surge'
              : row.rvolTrend === 'RISING'
              ? 'Steady Accumulation'
              : 'Moderate Buying'
          } · 5m ${row.rvolAcceleration.toFixed(1)}x${
            row.deliveryPct !== null ? ` · Deliv ${row.deliveryPct.toFixed(0)}%` : ''
          }`
        : `${
            row.rvolTrend === 'SURGING' || row.lateStartSurge
              ? 'Sustained Selling Pressure'
              : row.rvolTrend === 'RISING'
              ? 'Steady Distribution'
              : 'Moderate Selling'
          } · 5m ${row.rvolAcceleration.toFixed(1)}x${
            row.deliveryPct !== null ? ` · Deliv ${row.deliveryPct.toFixed(0)}%` : ''
          }`;

      const overnightHoldReady =
        tier !== 'WAIT' &&
        totalScore >= 70 &&
        rsi5_1hOpt >= 65 &&
        effRvol >= 1.5 &&
        zglLevelRoom >= 6 &&
        optionLiquiditySpread >= 3;

      // Only record genuine HIGH_PRIORITY / STRENGTHENING institutional setups to disk (never 100+ WATCH stocks!)
      const isQualifying =
        (tier === 'HIGH_PRIORITY' || tier === 'STRENGTHENING') &&
        universeHydratedEnough &&
        (realPriceCount === 0 || row.isLiveSynced);

      if (isQualifying && !rec) {
        const breakoutTs = isCe ? aux?.sessionBreakoutTsCe : aux?.sessionBreakoutTsPe;
        const breakoutSpot = isCe ? aux?.sessionBreakoutSpotCe : aux?.sessionBreakoutSpotPe;
        // On initial engine hydration, anchor to a verified REAL NSE-hours breakout bar when available;
        // during live polling ticks (or before intraday bars load), capture the exact live NSE tick second!
        const useSessionBarAnchor =
          !this.initialPositionalSeedDone &&
          typeof breakoutTs === 'number' &&
          Number.isFinite(breakoutTs) &&
          breakoutTs <= nowMs &&
          isNseMarketHoursIst(breakoutTs);
        const detMs = useSessionBarAnchor
          ? breakoutTs
          : isNseMarketHoursIst(nowMs)
          ? nowMs
          : typeof breakoutTs === 'number' && isNseMarketHoursIst(breakoutTs)
          ? breakoutTs
          : nowMs;
        const detIst = formatIstHmsFromMs(detMs);
        const detDate = new Date(detMs + 19800 * 1000).toISOString().slice(0, 10);

        // Estimate option LTP at breakout bar via Black-Scholes only if anchored to an earlier verified NSE bar
        let detOptLtp = row.option.ltp;
        const detSpot = useSessionBarAnchor && breakoutSpot ? breakoutSpot : row.ltp;
        if (
          useSessionBarAnchor &&
          breakoutSpot &&
          breakoutSpot > 0 &&
          row.ltp > 0 &&
          Math.abs(breakoutSpot - row.ltp) / row.ltp <= 0.18
        ) {
          const dte = Math.max(0.5, this.computeDaysToExpiry());
          const sigma = Math.max(0.12, Math.min(0.85, (row.option.ivPct || 28) / 100));
          const bsNow = Math.max(
            0.2,
            this.priceBlackScholes(row.ltp, row.option.strike, dte, sigma, row.option.side)
          );
          const bsThen = Math.max(
            0.2,
            this.priceBlackScholes(breakoutSpot, row.option.strike, dte, sigma, row.option.side)
          );
          detOptLtp = Number(Math.max(0.1, row.option.ltp * (bsThen / bsNow)).toFixed(2));
        }

        const hit70Now = totalScore >= 70;
        const hitHpNow = qualifiesLiveHpNow;
        rec = {
          sessionDateIso,
          side: row.side,
          detectedAtMs: detMs,
          detectedAtIst: detIst,
          detectedDateIst: detDate,
          detectionSource: useSessionBarAnchor ? 'SESSION_BAR' : 'LIVE_TICK',
          highPriorityAtMs: hitHpNow ? detMs : null,
          highPriorityAtIst: hitHpNow ? detIst : null,
          pivotHpAtMs: hitHpNow ? detMs : null,
          pivotHpAtIst: hitHpNow ? detIst : null,
          pivotHpZone: hitHpNow ? livePivotHpZone : null,
          above70AtMs: hit70Now ? detMs : null,
          above70AtIst: hit70Now ? detIst : null,
          above70OptionLtp: hit70Now ? Number(detOptLtp.toFixed(2)) : null,
          peakScore: totalScore,
          peakScoreAtIst: detIst,
          lastTier: tier,
          tierChangedAtIst: detIst,
          detectedScore: totalScore,
          detectedOptionLtp: Number(detOptLtp.toFixed(2)),
          detectedSpotLtp: Number(detSpot.toFixed(2)),
        };
        this.positionalDetectionRegistry.set(regKey, rec);
        registryDirty = true;
      } else if (rec && tier !== 'WAIT' && universeHydratedEnough && isNseMarketHoursIst(nowMs)) {
        const nowIst = formatIstHmsFromMs(nowMs);
        if (totalScore >= 70 && rec.above70AtMs === null) {
          rec.above70AtMs = nowMs;
          rec.above70AtIst = nowIst;
          rec.above70OptionLtp = Number(row.option.ltp.toFixed(2));
          registryDirty = true;
        }
        if (qualifiesLiveHpNow) {
          if (rec.pivotHpAtMs === null) {
            rec.pivotHpAtMs = nowMs;
            rec.pivotHpAtIst = nowIst;
            rec.highPriorityAtMs = nowMs;
            rec.highPriorityAtIst = nowIst;
            registryDirty = true;
          }
          if (
            livePivotHpZone &&
            (rec.pivotHpZone === null ||
              livePivotHpZone === 'ABOVE_R3' ||
              livePivotHpZone === 'BELOW_S3')
          ) {
            if (rec.pivotHpZone !== livePivotHpZone) {
              rec.pivotHpZone = livePivotHpZone;
              registryDirty = true;
            }
          }
        }
        if (totalScore > rec.peakScore) {
          rec.peakScore = totalScore;
          rec.peakScoreAtIst = nowIst;
          registryDirty = true;
        }
        if (rec.lastTier !== tier) {
          rec.lastTier = tier;
          rec.tierChangedAtIst = nowIst;
          registryDirty = true;
        }
      }

      if (registryDirty && realPriceCount > 0 && universeHydratedEnough) {
        this.persistPositionalDetectionsToDisk(sessionDateIso, false);
      }

      const detectedAtMs = rec?.detectedAtMs ?? null;
      const detectedAtIst = rec?.detectedAtIst ?? null;
      const detectedDateIst = rec?.detectedDateIst ?? null;
      const detectionSource = rec?.detectionSource ?? null;
      const highPriorityAtIst = rec?.pivotHpAtIst ?? (tier === 'HIGH_PRIORITY' ? rec?.highPriorityAtIst ?? null : null);
      const highPriorityAtMs = rec?.pivotHpAtMs ?? (tier === 'HIGH_PRIORITY' ? rec?.highPriorityAtMs ?? null : null);
      const above70AtIst = rec?.above70AtIst ?? null;
      const above70AtMs = rec?.above70AtMs ?? null;
      const above70OptionLtp = rec?.above70OptionLtp ?? null;
      const peakScore = Math.max(totalScore, rec?.peakScore ?? totalScore);
      const peakScoreAtIst = rec?.peakScoreAtIst ?? detectedAtIst;
      const tierChangedAtIst = rec?.tierChangedAtIst ?? null;
      const detectedScore = rec?.detectedScore ?? null;
      const detectedOptionLtp = rec?.detectedOptionLtp ?? null;
      const detectedSpotLtp = rec?.detectedSpotLtp ?? null;
      const optMoveSinceDetectPct =
        detectedOptionLtp !== null && detectedOptionLtp > 0
          ? Number((((row.option.ltp - detectedOptionLtp) / detectedOptionLtp) * 100).toFixed(1))
          : null;
      const optMoveSinceAbove70Pct =
        above70OptionLtp !== null && above70OptionLtp > 0
          ? Number((((row.option.ltp - above70OptionLtp) / above70OptionLtp) * 100).toFixed(1))
          : null;
      const minutesSinceDetection =
        detectedAtMs !== null ? Math.max(0, Math.round((nowMs - detectedAtMs) / 60_000)) : null;
      const freshnessTag: PositionalPrioritySignal['freshnessTag'] =
        minutesSinceDetection === null
          ? null
          : minutesSinceDetection <= 5
          ? 'JUST_DETECTED'
          : minutesSinceDetection <= 20
          ? 'FRESH'
          : minutesSinceDetection <= 90
          ? 'ACTIVE'
          : 'EARLY_SESSION';
      // Keep any stock that reached >69 + CE>R2/R3 or PE<S2/S3 today locked in HIGH_PRIORITY unless invalidated
      const stickyHighPriority = isStickyKeptHighPriority;

      row.positionalPriority = {
        totalScore,
        tier,
        tierLabel,
        rank: 999,
        isTopTwo: false,
        isGoldHighlight: false,
        breakdown,
        rsi5_1hOpt,
        rsi5_1hOptCe,
        rsi5_1hOptPe,
        dailyTrendChecks,
        sevenConditionScore,
        orDiscoveryMatched,
        sector1dPct,
        sector3dPct,
        sector5dPct,
        sector10dPct,
        sectorBreadthPct,
        relativeStrengthVsSectorPct,
        pdhPdlBreakout,
        prevDayHigh,
        prevDayLow,
        sustainedActivityLabel,
        nextZglLevelPrice,
        nextZglLevelLabel,
        zglConfluenceCount,
        dataQualityNote: missingReasons.length > 0 ? missingReasons.join(' · ') : 'All feeds fresh',
        overnightHoldReady,
        detectedAtIst,
        detectedAtMs,
        detectedDateIst,
        detectionSource,
        highPriorityAtIst,
        highPriorityAtMs,
        tierChangedAtIst,
        detectedScore,
        detectedOptionLtp,
        detectedSpotLtp,
        optMoveSinceDetectPct,
        minutesSinceDetection,
        freshnessTag,
        above70AtIst,
        above70AtMs,
        above70OptionLtp,
        optMoveSinceAbove70Pct,
        peakScore,
        peakScoreAtIst,
        stickyHighPriority,
        pivotP,
        pivotR1,
        pivotR2,
        pivotR3,
        pivotS1,
        pivotS2,
        pivotS3,
        pivotBreakoutZone,
        pivotHighPriorityQualified:
          cashAboveR1OrBelowS1 &&
          optionAbovePivotR1 &&
          (isFullSevenOfSeven ||
            livePivotHpHit ||
            qualifiesEliteHighScoreLeader ||
            qualifiesTriggeredCoilBreakout),
        optionPivotP,
        optionPivotR1,
        optionPivotR2,
        optionPivotR3,
        optionPivotZone,
        optionAbovePivotR1,
        rvolPercentile,
        turnoverPercentile,
        projected1Lot3PctRs,
        institutionalGatePassed,
        gateSummary,
      };
    }

    // Single canonical first-detected IST timestamp per stock across the entire app
    // (Sector views, W1-W4, IMP Positional, Candles, Option Chart, Daily Records)
    const isValidDetIst = (t: string | null | undefined): t is string =>
      typeof t === 'string' && /^\d{2}:\d{2}:\d{2}$/.test(t) && t >= '09:08:00' && t <= '15:30:00';
    for (const row of rows) {
      const st = this.states.get(row.symbol);
      const latestBarTs = st?.bars5m?.[st.bars5m.length - 1]?.ts;
      const sessionIso = latestBarTs
        ? new Date(latestBarTs + 19800 * 1000).toISOString().slice(0, 10)
        : new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10);
      const posDet = isValidDetIst(row.positionalPriority?.detectedAtIst)
        ? row.positionalPriority!.detectedAtIst!
        : null;
      const m5Det = isValidDetIst(row.strictConfluence?.m5StreakFirstAppearedIst)
        ? row.strictConfluence!.m5StreakFirstAppearedIst!
        : null;
      const barDet =
        !posDet && !m5Det ? this.findEarliestBreakoutBarIst(row.symbol, sessionIso, row.side) : null;
      const canonicalDet = posDet ?? m5Det ?? (isValidDetIst(barDet) ? barDet : null);

      row.firstDetectedAtIst = canonicalDet;
      if (canonicalDet) {
        if (row.positionalPriority && isValidDetIst(row.positionalPriority.detectedAtIst)) {
          row.positionalPriority.detectedAtIst = canonicalDet;
        }
        if (row.strictConfluence && row.strictConfluence.m5StreakFirstAppearedIst) {
          row.strictConfluence.m5StreakFirstAppearedIst = canonicalDet;
        }
      }
    }

    if (realPriceCount >= 120) {
      this.initialPositionalSeedDone = true;
    }

    // Assign positional priority ranks on a separate sorted list (GAPBOARD order untouched)
    // Strict Tradeable Order:
    //  1) HIGH_PRIORITY: 7/7 FULL ALIGNMENT IS ALWAYS TOP HIGHEST PRIORITY (#1, #2, #3...)
    //     followed by Cash CE>R2/R3 or PE<S2/S3 + Option > R1/R2/R3 + Score > 69
    //  2) STRENGTHENING (Option > R1/R2/R3 AND Score >= 60, approaching Cash R2/S2)
    //  3) WATCH / LOW_PRIORITY (Options <= R1 cannot jump above Option > R1 breakouts!)
    const ranked = [...rows].sort((a, b) => {
      const pa = a.positionalPriority!;
      const pb = b.positionalPriority!;
      const aWait = pa.tier === 'WAIT' ? 1 : 0;
      const bWait = pb.tier === 'WAIT' ? 1 : 0;
      if (aWait !== bWait) return aWait - bWait;

      const aHp = pa.tier === 'HIGH_PRIORITY' ? 1 : 0;
      const bHp = pb.tier === 'HIGH_PRIORITY' ? 1 : 0;
      if (bHp !== aHp) return bHp - aHp;

      if (aHp === 1 && bHp === 1) {
        // 1) 7/7 Full Alignment is ALWAYS Top Priority
        const aSeven = pa.sevenConditionScore === 7 ? 1 : 0;
        const bSeven = pb.sevenConditionScore === 7 ? 1 : 0;
        if (bSeven !== aSeven) return bSeven - aSeven;

        // 2) Explosive High-Conviction Leaders (R3/S3 + Opt>R2 with RVOL>=2x & move>=2.5%, OR Score>=80 & move>=2.5%)
        // Ensures leaders like MCX (+3.56%, Score 87), UNOMINDA (+3.62%, 5.6x RVOL, R3+OptR3), FORTIS, CROMPTON, BIOCON rank at the top!
        const isExplosiveLeader = (row: StockAnalyticsRow, p: PositionalPrioritySignal): number => {
          const absChg = Math.abs(row.liveChangePct);
          const r3 = p.pivotBreakoutZone === 'ABOVE_R3' || p.pivotBreakoutZone === 'BELOW_S3';
          const optR2Plus =
            p.optionPivotZone === 'OPT_ABOVE_R3' || p.optionPivotZone === 'OPT_ABOVE_R2';
          if (r3 && optR2Plus && (row.rvolTm20 ?? 0) >= 2.0 && absChg >= 2.5) return 2;
          if (p.totalScore >= 80 && absChg >= 2.5) return 2;
          if ((r3 && optR2Plus && absChg >= 2.0) || (p.totalScore >= 76 && absChg >= 2.0)) return 1;
          return 0;
        };
        const aExp = isExplosiveLeader(a, pa);
        const bExp = isExplosiveLeader(b, pb);
        if (bExp !== aExp) return bExp - aExp;

        // 3) Conviction Composite: totalScore + R3/S3 + Opt>R3 + High RVOL + 5m 6/7/8 candle momentum
        const convictionScore = (row: StockAnalyticsRow, p: PositionalPrioritySignal): number => {
          let c = p.totalScore + Math.min(8, Math.max(0, p.peakScore - p.totalScore) * 0.4);
          if (p.pivotBreakoutZone === 'ABOVE_R3' || p.pivotBreakoutZone === 'BELOW_S3') c += 7;
          else if (p.pivotBreakoutZone === 'ABOVE_R2' || p.pivotBreakoutZone === 'BELOW_S2') c += 3;
          if (p.optionPivotZone === 'OPT_ABOVE_R3') c += 6;
          else if (p.optionPivotZone === 'OPT_ABOVE_R2') c += 3;
          const rvol = row.rvolTm20 ?? 0;
          if (rvol >= 4.0) c += 8;
          else if (rvol >= 2.0) c += 5;
          else if (rvol >= 1.2) c += 2;
          if ((row.strictConfluence?.m5StreakPeakCount ?? 0) >= 8) c += 4;
          else if ((row.strictConfluence?.m5StreakPeakCount ?? 0) >= 6) c += 2;
          if (row.swingCoil?.triggeredLive && row.swingCoil.side === row.side) {
            c += row.swingCoil.tier === 'READY_4_OF_4' ? 6 : 3.5;
          }
          return c;
        };
        const aConv = convictionScore(a, pa);
        const bConv = convictionScore(b, pb);
        if (Math.abs(bConv - aConv) > 0.25) return bConv - aConv;

        if (pb.totalScore !== pa.totalScore) return pb.totalScore - pa.totalScore;
        const ta = pa.highPriorityAtMs ?? pa.above70AtMs ?? pa.detectedAtMs ?? Number.MAX_SAFE_INTEGER;
        const tb = pb.highPriorityAtMs ?? pb.above70AtMs ?? pb.detectedAtMs ?? Number.MAX_SAFE_INTEGER;
        if (ta !== tb) return ta - tb;
      } else {
        // Strictly rank Option > Pivot R1/R2/R3 stocks ahead of options below R1
        const aOptR1 = pa.optionAbovePivotR1 ? 1 : 0;
        const bOptR1 = pb.optionAbovePivotR1 ? 1 : 0;
        if (bOptR1 !== aOptR1) return bOptR1 - aOptR1;
        const aSeven = pa.sevenConditionScore === 7 ? 1 : 0;
        const bSeven = pb.sevenConditionScore === 7 ? 1 : 0;
        if (bSeven !== aSeven) return bSeven - aSeven;
        if (pb.totalScore !== pa.totalScore) return pb.totalScore - pa.totalScore;
      }

      if (pb.sevenConditionScore !== pa.sevenConditionScore) {
        return pb.sevenConditionScore - pa.sevenConditionScore;
      }
      return b.activityScore - a.activityScore;
    });

    // Cap HIGH_PRIORITY to Top 6 elite institutional movers (₹10k–₹40k 1-lot capacity)
    // and STRENGTHENING to Top 6 runners-up so IMP Positional stays razor-sharp.
    const MAX_HIGH_PRIORITY = 6;
    const MAX_STRENGTHENING = 6;
    let hpAssigned = 0;
    let strAssigned = 0;

    ranked.forEach((row, idx) => {
      const pp = row.positionalPriority!;
      const rank = idx + 1;
      pp.rank = rank;
      const isActive = pp.tier !== 'WAIT';
      if (isActive && pp.tier === 'HIGH_PRIORITY') {
        hpAssigned += 1;
        if (hpAssigned > MAX_HIGH_PRIORITY) {
          pp.tier = 'STRENGTHENING';
          pp.tierLabel = 'STRENGTHENING';
          pp.stickyHighPriority = false;
        }
      }
      if (isActive && pp.tier === 'STRENGTHENING') {
        strAssigned += 1;
        if (strAssigned > MAX_STRENGTHENING) {
          pp.tier = 'WATCH';
          pp.tierLabel = 'WATCH';
        }
      }
      pp.isTopTwo = isActive && rank <= 2 && pp.optionAbovePivotR1 && pp.totalScore >= 65;
      // Gold highlight strictly for Top-6 HIGH_PRIORITY elite setups
      pp.isGoldHighlight = isActive && pp.tier === 'HIGH_PRIORITY';

      // Sync live GOLD & score metadata back onto swingCoil badge
      if (row.swingCoil) {
        row.swingCoil.isGoldNow = pp.isGoldHighlight;
        row.swingCoil.goldRank = pp.isGoldHighlight ? pp.rank : null;
        row.swingCoil.positionalScore = pp.totalScore;
        row.swingCoil.optionAboveR1 =
          row.side === row.swingCoil.side && Boolean(pp.optionAbovePivotR1);
      }
    });
  }

  private attachSwingCoils(rows: StockAnalyticsRow[]): void {
    const nowMs = Date.now();
    for (const row of rows) {
      const st = this.states.get(row.symbol);
      if (!st || st.dailyBars.length < 30) {
        row.swingCoil = null;
        continue;
      }
      const coil = swingCoilEngine.evaluateLiveSignalForStock(
        row.symbol,
        row.sector,
        st.dailyBars,
        row,
        nowMs
      );
      // Only attach same-side active/triggered coils to row badges & IMP Positional cards
      row.swingCoil =
        coil && coil.side === row.side && coil.liveStatus !== 'FAILED' ? coil : null;
    }
  }

  private getDailyBarsWithLatestSession(st: InternalStockState): CandleBar[] {
    const base = this.getDailyBarsWithLiveToday(st);
    if (base.length === 0) return base;
    const last = base[base.length - 1];
    // If Yahoo/NSE daily history still ends at st.prevClose (e.g. post-close or after midnight IST
    // before the next 9:08 AM open), append the completed/live session candle so tomorrow's
    // Next Session Watchlist evaluates on the newest close rather than repeating yesterday's list.
    const matchesPrevClose =
      st.prevClose > 0 && Math.abs(last.close - st.prevClose) / st.prevClose <= 0.005;
    const hasSessionActivity =
      Math.abs(st.ltp - st.prevClose) > 0.001 ||
      st.cashShares > 0 ||
      Math.abs(st.dayHigh - st.dayLow) > 0.01;
    if (matchesPrevClose && hasSessionActivity) {
      const nextDate = new Date(last.ts + 19800 * 1000);
      do {
        nextDate.setUTCDate(nextDate.getUTCDate() + 1);
      } while (nextDate.getUTCDay() === 0 || nextDate.getUTCDay() === 6);
      const nextIso = nextDate.toISOString().slice(0, 10);
      const nextOpenTs = Date.UTC(
        nextDate.getUTCFullYear(),
        nextDate.getUTCMonth(),
        nextDate.getUTCDate(),
        3,
        45,
        0
      );
      base.push({
        time: nextIso.slice(5),
        ts: nextOpenTs,
        open: Number(st.openPrice.toFixed(2)),
        high: Number(Math.max(st.openPrice, st.dayHigh, st.ltp).toFixed(2)),
        low: Number(Math.min(st.openPrice, st.dayLow, st.ltp).toFixed(2)),
        close: Number(st.ltp.toFixed(2)),
        volume: Math.max(1, st.cashShares),
      });
    }
    return base;
  }

  private buildSwingCoilInputs(): SwingCoilInputStock[] {
    const snap = this.lastSnapshot ?? this.getSnapshot();
    const hasReal = (snap.realPriceCount ?? 0) > 0;
    const inputs: SwingCoilInputStock[] = [];
    for (const row of snap.stocks) {
      if (hasReal && !row.isLiveSynced) continue;
      const st = this.states.get(row.symbol);
      if (!st || st.dailyBars.length < 30) continue;
      inputs.push({
        symbol: row.symbol,
        sector: row.sector,
        dailyBars: st.dailyBars,
        dailyBarsWithToday: this.getDailyBarsWithLatestSession(st),
        row,
      });
    }
    return inputs;
  }

  public getSwingCoilWatchlist(): SwingCoilWatchlistResponse {
    return swingCoilEngine.buildWatchlistResponse(this.buildSwingCoilInputs());
  }

  public exportSwingCoilCsv(scope: 'today' | 'tomorrow' = 'today'): {
    filename: string;
    csv: string;
  } {
    return swingCoilEngine.exportCsv(this.buildSwingCoilInputs(), scope);
  }

  private parseIstToMinutes(timeIst: string): number {
    const parts = timeIst.split(':');
    const hh = Number(parts[0] ?? 0) || 0;
    const mm = Number(parts[1] ?? 0) || 0;
    return hh * 60 + mm;
  }

  private loadSectorRotationFromDisk(sessionDateIso: string): SectorRankChangeEvent[] {
    try {
      const fp = path.join(this.sectorRotationDir, `${sessionDateIso}.json`);
      if (!fs.existsSync(fp)) return [];
      const raw = JSON.parse(fs.readFileSync(fp, 'utf8'));
      if (!Array.isArray(raw)) return [];
      return raw.filter(
        (e): e is SectorRankChangeEvent =>
          Boolean(e && typeof e.toSector === 'string' && typeof e.timeIst === 'string' && (e.side === 'CE' || e.side === 'PE'))
      );
    } catch {
      return [];
    }
  }

  private persistSectorRotationToDisk(sessionDateIso: string) {
    try {
      fs.mkdirSync(this.sectorRotationDir, { recursive: true });
      const fp = path.join(this.sectorRotationDir, `${sessionDateIso}.json`);
      fs.writeFileSync(fp, JSON.stringify(this.sectorRotationLog, null, 2), 'utf8');
    } catch {
      // Ignore disk persistence errors in read-only environments
    }
  }

  /**
   * Reconstruct exact intraday Sector #1 takeover timestamps from real 5-minute constituent bars
   * for the latest trading session, strictly separated into CE #1 changes and PE #1 changes.
   */
  private reconstructSectorRotationFrom5m(sessionDateIso: string): {
    events: SectorRankChangeEvent[];
    top3At: Map<string, string>;
    latestBarMin: number;
  } {
    const membersByIdx = new Map<string, InternalStockState[]>();
    const tsSet = new Set<number>();
    let latestBarMin = 15 * 60 + 25;

    for (const st of this.states.values()) {
      const idx = st.meta.sectorIndex;
      if (!idx || !st.isLiveSynced || !st.hasRealIntradayBars || st.bars5m.length < 5) continue;
      if (!membersByIdx.has(idx)) membersByIdx.set(idx, []);
      membersByIdx.get(idx)!.push(st);
      for (const b of st.bars5m) {
        const dIso = new Date(b.ts + 19800 * 1000).toISOString().slice(0, 10);
        if (dIso === sessionDateIso) {
          tsSet.add(b.ts);
        }
      }
    }

    const sortedTs = Array.from(tsSet).sort((a, b) => a - b);
    if (sortedTs.length === 0) {
      return { events: [], top3At: new Map(), latestBarMin };
    }

    const lastIst = new Date(sortedTs[sortedTs.length - 1] + 19800 * 1000).toISOString().slice(11, 19);
    latestBarMin = this.parseIstToMinutes(lastIst);

    // Pre-index each stock's session 5m bars by timestamp for O(1) lookup
    const barByStockTs = new Map<string, Map<number, CandleBar>>();
    const firstOpenByStock = new Map<string, number>();
    for (const members of membersByIdx.values()) {
      for (const st of members) {
        const m = new Map<number, CandleBar>();
        for (const b of st.bars5m) {
          const dIso = new Date(b.ts + 19800 * 1000).toISOString().slice(0, 10);
          if (dIso !== sessionDateIso) continue;
          m.set(b.ts, b);
          if (!firstOpenByStock.has(st.meta.symbol)) {
            firstOpenByStock.set(st.meta.symbol, b.open);
          }
        }
        barByStockTs.set(st.meta.symbol, m);
      }
    }

    // Track last seen close per stock as we step chronologically through every 5m bar
    const lastPriceByStock = new Map<string, number>();
    const priceHistoryByStock = new Map<string, number[]>(); // last ~6 closes for 15m/30m momentum
    const events: SectorRankChangeEvent[] = [];
    const top3At = new Map<string, string>();
    let curCeLeader: string | null = null;
    let curPeLeader: string | null = null;

    for (let ti = 0; ti < sortedTs.length; ti++) {
      const ts = sortedTs[ti];
      const timeIst = new Date(ts + 19800 * 1000).toISOString().slice(11, 19);

      // Update each stock's price at timestamp ts
      for (const [sym, m] of barByStockTs.entries()) {
        const bar = m.get(ts);
        if (bar) {
          lastPriceByStock.set(sym, bar.close);
        }
        const curP = lastPriceByStock.get(sym);
        if (curP !== undefined) {
          let hist = priceHistoryByStock.get(sym);
          if (!hist) {
            hist = [];
            priceHistoryByStock.set(sym, hist);
          }
          hist.push(curP);
          if (hist.length > 7) hist.shift();
        }
      }

      const ceCand: Array<{ idx: string; score: number; avgPct: number; postOpen: number }> = [];
      const peCand: Array<{ idx: string; score: number; avgPct: number; postOpen: number }> = [];

      for (const [idx, members] of membersByIdx.entries()) {
        let pctSum = 0;
        let gapSum = 0;
        let m15Sum = 0;
        let m15Cnt = 0;
        let ceCnt = 0;
        let peCnt = 0;
        let validCnt = 0;

        for (const st of members) {
          const p = lastPriceByStock.get(st.meta.symbol);
          const prevC = st.prevClose;
          if (p === undefined || !prevC || prevC <= 0) continue;
          const openP = firstOpenByStock.get(st.meta.symbol) ?? st.openPrice ?? prevC;
          const pct = ((p - prevC) / prevC) * 100;
          const gap = ((openP - prevC) / prevC) * 100;
          pctSum += pct;
          gapSum += gap;
          validCnt += 1;
          if (pct > 0.005) ceCnt += 1;
          else if (pct < -0.005) peCnt += 1;

          const hist = priceHistoryByStock.get(st.meta.symbol);
          if (hist && hist.length >= 2) {
            const ref = hist[Math.max(0, hist.length - 4)];
            if (ref > 0) {
              m15Sum += ((p - ref) / ref) * 100;
              m15Cnt += 1;
            }
          }
        }

        if (validCnt === 0) continue;
        const avgPct = pctSum / validCnt;
        const avgGap = gapSum / validCnt;
        const postOpen = avgPct - avgGap;
        const m15 = m15Cnt > 0 ? m15Sum / m15Cnt : 0;
        const side: Side =
          avgPct > 0.005
            ? 'CE'
            : avgPct < -0.005
            ? 'PE'
            : m15 > 0.01
            ? 'CE'
            : m15 < -0.01
            ? 'PE'
            : ceCnt >= peCnt
            ? 'CE'
            : 'PE';

        if (side === 'CE') {
          const score =
            avgPct * 3.0 +
            postOpen * 1.8 +
            m15 * 2.0 +
            (ceCnt / validCnt) * 1.4 +
            (ceCnt > 0 ? 0.5 : 0);
          ceCand.push({ idx, score, avgPct, postOpen });
        } else {
          const score =
            -avgPct * 3.0 +
            -postOpen * 1.8 +
            -m15 * 2.0 +
            (peCnt / validCnt) * 1.4 +
            (peCnt > 0 ? 0.5 : 0);
          peCand.push({ idx, score, avgPct, postOpen });
        }
      }

      ceCand.sort((a, b) => b.score - a.score);
      peCand.sort((a, b) => b.score - a.score);

      for (let r = 0; r < Math.min(3, ceCand.length); r++) {
        const key = `CE:${ceCand[r].idx}`;
        if (!top3At.has(key)) top3At.set(key, timeIst);
      }
      for (let r = 0; r < Math.min(3, peCand.length); r++) {
        const key = `PE:${peCand[r].idx}`;
        if (!top3At.has(key)) top3At.set(key, timeIst);
      }

      // Record CE #1 transition (with tiny 0.12 score hysteresis after open to avoid noisy ping-pong)
      if (ceCand.length > 0) {
        const top = ceCand[0];
        const prevEntry = curCeLeader ? ceCand.find((c) => c.idx === curCeLeader) : null;
        const clearlyOvertook =
          curCeLeader === null ||
          !prevEntry ||
          top.score - prevEntry.score >= 0.12 ||
          ti === sortedTs.length - 1;
        if (top.idx !== curCeLeader && clearlyOvertook) {
          events.push({
            id: `SEC-CE-${sessionDateIso}-${timeIst}-${top.idx}`,
            sessionDateIso,
            side: 'CE',
            timeIst,
            fromSector: curCeLeader,
            toSector: top.idx,
            pctChange: Number(top.avgPct.toFixed(2)),
            postOpenMovePct: Number(top.postOpen.toFixed(2)),
            source: 'INTRADAY_5M',
          });
          curCeLeader = top.idx;
        }
      }

      // Record PE #1 transition
      if (peCand.length > 0) {
        const top = peCand[0];
        const prevEntry = curPeLeader ? peCand.find((c) => c.idx === curPeLeader) : null;
        const clearlyOvertook =
          curPeLeader === null ||
          !prevEntry ||
          top.score - prevEntry.score >= 0.12 ||
          ti === sortedTs.length - 1;
        if (top.idx !== curPeLeader && clearlyOvertook) {
          events.push({
            id: `SEC-PE-${sessionDateIso}-${timeIst}-${top.idx}`,
            sessionDateIso,
            side: 'PE',
            timeIst,
            fromSector: curPeLeader,
            toSector: top.idx,
            pctChange: Number(top.avgPct.toFixed(2)),
            postOpenMovePct: Number(top.postOpen.toFixed(2)),
            source: 'INTRADAY_5M',
          });
          curPeLeader = top.idx;
        }
      }
    }

    return { events, top3At, latestBarMin };
  }

  private syncSectorRotationTimestamps(
    ceSectors: SectorIndexSummary[],
    peSectors: SectorIndexSummary[],
    nowIst: string
  ) {
    const nowMs = Date.now();
    const todayIso = new Date(nowMs + 19800 * 1000).toISOString().slice(0, 10);
    const nowIstMin = this.parseIstToMinutes(nowIst);

    // Determine latest real intraday session date & hydrated count
    let latestSessionIso = '';
    let hydratedCount = 0;
    for (const st of this.states.values()) {
      if (st.isLiveSynced && st.hasRealIntradayBars && st.bars5m.length >= 5) {
        hydratedCount += 1;
        const dIso = new Date(st.bars5m[st.bars5m.length - 1].ts + 19800 * 1000)
          .toISOString()
          .slice(0, 10);
        if (dIso > latestSessionIso) latestSessionIso = dIso;
      }
    }
    const activeSessionIso = latestSessionIso || todayIso;
    const isLiveMarketNow =
      activeSessionIso === todayIso &&
      nowIstMin >= 9 * 60 + 8 &&
      nowIstMin <= 15 * 60 + 35;

    // Reset if trading session date rolled over
    if (this.sectorRotationSessionDate !== activeSessionIso) {
      this.sectorRotationSessionDate = activeSessionIso;
      this.sectorRotationBootstrappedKey = '';
      this.sectorTop3EnteredAt.clear();
      this.sectorRotationLog = this.loadSectorRotationFromDisk(activeSessionIso);
    }

    // Bootstrap / refresh intraday 5m timeline once real 5m bars hydrate across the universe
    const bucket = hydratedCount >= 160 ? 'FULL' : hydratedCount >= 40 ? 'PARTIAL' : 'NONE';
    const bootKey = `${activeSessionIso}:${bucket}`;
    let refEndMin = isLiveMarketNow ? nowIstMin : 15 * 60 + 25;

    if (bucket !== 'NONE' && this.sectorRotationBootstrappedKey !== bootKey) {
      const recon = this.reconstructSectorRotationFrom5m(activeSessionIso);
      refEndMin = isLiveMarketNow ? nowIstMin : recon.latestBarMin;
      if (recon.events.length > 0) {
        // Preserve any exact LIVE second-level events recorded later than the last 5m bar
        const liveEvents = this.sectorRotationLog.filter(
          (e) => e.sessionDateIso === activeSessionIso && e.source === 'LIVE'
        );
        const lastReconTime = recon.events[recon.events.length - 1]?.timeIst ?? '00:00:00';
        const newerLive = liveEvents.filter((e) => e.timeIst > lastReconTime);
        this.sectorRotationLog = [...recon.events, ...newerLive];
        for (const [k, v] of recon.top3At.entries()) {
          this.sectorTop3EnteredAt.set(k, v);
        }
        this.sectorRotationBootstrappedKey = bootKey;
        this.persistSectorRotationToDisk(activeSessionIso);
      }
    }

    // Record live Rank-1 takeovers in real time (and align final Rank-1 if current leader differs)
    let logChanged = false;
    const recordSideLeader = (side: Side, list: SectorIndexSummary[]) => {
      const leader = list[0];
      if (!leader) return;
      for (const s of list.slice(0, 3)) {
        const k = `${side}:${s.indexName}`;
        if (!this.sectorTop3EnteredAt.has(k)) {
          this.sectorTop3EnteredAt.set(k, isLiveMarketNow ? nowIst : '09:15:00');
        }
      }

      const sideEvents = this.sectorRotationLog.filter((e) => e.side === side);
      const lastEv = sideEvents[sideEvents.length - 1] ?? null;

      if (!lastEv) {
        this.sectorRotationLog.push({
          id: `SEC-${side}-${activeSessionIso}-${nowIst}-${leader.indexName}`,
          sessionDateIso: activeSessionIso,
          side,
          timeIst: isLiveMarketNow ? nowIst : '09:15:00',
          fromSector: null,
          toSector: leader.indexName,
          pctChange: leader.pctChange,
          postOpenMovePct: leader.postOpenMovePct,
          source: isLiveMarketNow ? 'LIVE' : 'INTRADAY_5M',
        });
        logChanged = true;
      } else if (lastEv.toSector !== leader.indexName) {
        this.sectorRotationLog.push({
          id: `SEC-${side}-${activeSessionIso}-${nowIst}-${leader.indexName}`,
          sessionDateIso: activeSessionIso,
          side,
          timeIst: isLiveMarketNow ? nowIst : '15:25:00',
          fromSector: lastEv.toSector,
          toSector: leader.indexName,
          pctChange: leader.pctChange,
          postOpenMovePct: leader.postOpenMovePct,
          source: isLiveMarketNow ? 'LIVE' : 'INTRADAY_5M',
        });
        logChanged = true;
      }
    };

    recordSideLeader('CE', ceSectors);
    recordSideLeader('PE', peSectors);
    if (logChanged) {
      this.persistSectorRotationToDisk(activeSessionIso);
    }

    // Hydrate Rank-1 timestamps, freshness, and Top-3 arrival times onto every SectorIndexSummary
    const hydrateSide = (side: Side, list: SectorIndexSummary[]) => {
      const sideEvents = this.sectorRotationLog.filter((e) => e.side === side);
      const latestEv = sideEvents[sideEvents.length - 1] ?? null;
      for (const sec of list) {
        sec.enteredTop3AtIst = this.sectorTop3EnteredAt.get(`${side}:${sec.indexName}`) ?? null;
        const isRank1 = (side === 'CE' ? sec.ceRank : sec.peRank) === 1;
        if (isRank1 && latestEv && latestEv.toSector === sec.indexName) {
          sec.becameRank1AtIst = latestEv.timeIst;
          sec.dethronedSector = latestEv.fromSector;
          const evMin = this.parseIstToMinutes(latestEv.timeIst);
          const dur = Math.max(0, refEndMin - evMin);
          sec.rank1DurationMin = dur;
          sec.isFreshRank1 =
            latestEv.fromSector !== null &&
            (isLiveMarketNow ? dur <= 45 : evMin >= 9 * 60 + 30);
        } else {
          sec.becameRank1AtIst = null;
          sec.dethronedSector = null;
          sec.rank1DurationMin = null;
          sec.isFreshRank1 = false;
        }
      }
    };

    hydrateSide('CE', ceSectors);
    hydrateSide('PE', peSectors);
  }

  private getBarsForThreeVol(st: InternalStockState, tf: ThreeVolTimeframe): CandleBar[] {
    if (tf === '5m') return st.bars5m;
    if (tf === '15m') return st.bars15m;
    if (tf === '1h') return st.hourlyBars;
    return this.getDailyBarsWithLatestSession(st);
  }

  private buildThreeVolInputs(tf: ThreeVolTimeframe): ThreeVolStockInput[] {
    const snap = this.lastSnapshot ?? this.getSnapshot();
    const hasReal = (snap.realPriceCount ?? 0) > 0;
    const inputs: ThreeVolStockInput[] = [];
    for (const row of snap.stocks) {
      if (hasReal && !row.isLiveSynced) continue;
      const st = this.states.get(row.symbol);
      if (!st) continue;
      const bars = this.getBarsForThreeVol(st, tf);
      if (bars.length < 15) continue;
      inputs.push({
        symbol: row.symbol,
        sector: row.sector,
        tier: row.tier,
        ltp: row.ltp,
        liveChangePct: row.liveChangePct,
        dayVolume: row.cashShares,
        bars,
      });
    }
    return inputs;
  }

  public getThreeVolScan(cfg: {
    timeframe?: ThreeVolTimeframe;
    timeMode?: ThreeVolTimeMode;
    timeLength?: number;
    avgLength?: number;
    kdeThresholdPct?: number;
    thresholdEnabled?: boolean;
    adjustRealtime?: boolean;
  } = {}): ThreeVolScannerResponse {
    const timeframe: ThreeVolTimeframe =
      cfg.timeframe === '5m' || cfg.timeframe === '15m' || cfg.timeframe === '1h' || cfg.timeframe === '1D'
        ? cfg.timeframe
        : '15m';
    const fullCfg: ThreeVolConfig = {
      timeframe,
      timeMode: cfg.timeMode === 'Regular' ? 'Regular' : 'Cumulative',
      timeLength: cfg.timeLength ?? 10,
      avgLength: cfg.avgLength ?? 30,
      kdeThresholdPct: cfg.kdeThresholdPct ?? 70,
      thresholdEnabled: Boolean(cfg.thresholdEnabled),
      adjustRealtime: cfg.adjustRealtime !== undefined ? Boolean(cfg.adjustRealtime) : true,
    };
    return threeVolEngine.scanUniverse(this.buildThreeVolInputs(timeframe), fullCfg);
  }

  public getThreeVolSeries(
    symbol: string,
    cfg: {
      timeframe?: ThreeVolTimeframe;
      timeMode?: ThreeVolTimeMode;
      timeLength?: number;
      avgLength?: number;
      kdeThresholdPct?: number;
      thresholdEnabled?: boolean;
      adjustRealtime?: boolean;
    } = {}
  ): ThreeVolSeriesResponse | null {
    const sym = symbol.trim().toUpperCase();
    const st = this.states.get(sym);
    if (!st) return null;
    const snap = this.lastSnapshot ?? this.getSnapshot();
    const row = snap.stocks.find((s) => s.symbol === sym);
    const timeframe: ThreeVolTimeframe =
      cfg.timeframe === '5m' || cfg.timeframe === '15m' || cfg.timeframe === '1h' || cfg.timeframe === '1D'
        ? cfg.timeframe
        : '15m';
    const bars = this.getBarsForThreeVol(st, timeframe);
    const input: ThreeVolStockInput = {
      symbol: sym,
      sector: st.meta.sector,
      tier: st.meta.tier,
      ltp: row?.ltp ?? st.ltp,
      liveChangePct: row?.liveChangePct ?? 0,
      dayVolume: row?.cashShares ?? st.cashShares,
      bars,
    };
    const fullCfg: ThreeVolConfig = {
      timeframe,
      timeMode: cfg.timeMode === 'Regular' ? 'Regular' : 'Cumulative',
      timeLength: cfg.timeLength ?? 10,
      avgLength: cfg.avgLength ?? 30,
      kdeThresholdPct: cfg.kdeThresholdPct ?? 70,
      thresholdEnabled: Boolean(cfg.thresholdEnabled),
      adjustRealtime: cfg.adjustRealtime !== undefined ? Boolean(cfg.adjustRealtime) : true,
    };
    return threeVolEngine.getSeriesForSymbol(input, fullCfg);
  }

  public exportThreeVolCsv(cfg: {
    timeframe?: ThreeVolTimeframe;
    timeMode?: ThreeVolTimeMode;
    timeLength?: number;
    avgLength?: number;
    kdeThresholdPct?: number;
    thresholdEnabled?: boolean;
  } = {}): { filename: string; csv: string } {
    const timeframe: ThreeVolTimeframe =
      cfg.timeframe === '5m' || cfg.timeframe === '15m' || cfg.timeframe === '1h' || cfg.timeframe === '1D'
        ? cfg.timeframe
        : '15m';
    const fullCfg: ThreeVolConfig = {
      timeframe,
      timeMode: cfg.timeMode === 'Regular' ? 'Regular' : 'Cumulative',
      timeLength: cfg.timeLength ?? 10,
      avgLength: cfg.avgLength ?? 30,
      kdeThresholdPct: cfg.kdeThresholdPct ?? 70,
      thresholdEnabled: Boolean(cfg.thresholdEnabled),
      adjustRealtime: true,
    };
    return threeVolEngine.exportCsv(this.buildThreeVolInputs(timeframe), fullCfg);
  }

  private buildSessionTimeframeInfo(
    candlesByTf: Record<'1m' | '5m' | '15m' | '1h' | '4h' | '1D', CandleBar[]>
  ): SessionTimeframeInfo {
    const nowMs = Date.now();
    const istNow = new Date(nowMs + 19800 * 1000);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const formatDateLabel = (d: Date) =>
      `${days[d.getUTCDay()]}, ${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

    const dayOfWeek = istNow.getUTCDay();
    const mins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
    let sessionPhase: MarketSessionPhase = 'POST_CLOSE';
    if (dayOfWeek >= 1 && dayOfWeek <= 5) {
      if (mins < 9 * 60 + 15) sessionPhase = 'PRE_OPEN';
      else if (mins < 15 * 60 + 30) sessionPhase = 'LIVE';
      else sessionPhase = 'POST_CLOSE';
    }

    const latestIntradayBar =
      candlesByTf['1m'][candlesByTf['1m'].length - 1] ??
      candlesByTf['15m'][candlesByTf['15m'].length - 1] ??
      candlesByTf['1D'][candlesByTf['1D'].length - 1];

    const activeRefMs = latestIntradayBar ? latestIntradayBar.ts : nowMs;
    const activeIst = new Date(activeRefMs + 19800 * 1000);
    const activeSessionDateIso = activeIst.toISOString().slice(0, 10);
    const activeSessionDateLabel = formatDateLabel(activeIst);

    // 09:15 IST = 03:45 UTC, 15:30 IST = 10:00 UTC
    const sessionStartTs = Date.UTC(
      activeIst.getUTCFullYear(),
      activeIst.getUTCMonth(),
      activeIst.getUTCDate(),
      3,
      45,
      0
    );
    const sessionEndTs = Date.UTC(
      activeIst.getUTCFullYear(),
      activeIst.getUTCMonth(),
      activeIst.getUTCDate(),
      10,
      0,
      0
    );

    const summarize = (bars: CandleBar[], label: string, intervalMinutes: number) => ({
      label,
      intervalMinutes,
      barCount: bars.length,
      currentSessionBarCount: bars.filter((b) => this.getIstDateKey(b.ts) === activeSessionDateIso).length,
      firstTs: bars.length > 0 ? bars[0].ts : null,
      lastTs: bars.length > 0 ? bars[bars.length - 1].ts : null,
    });

    return {
      exchange: 'NSE',
      timezone: 'IST (UTC+5:30)',
      sessionHours: '09:15–15:30 IST',
      sessionPhase,
      currentIstDate: formatDateLabel(istNow),
      currentIstTime: formatIstTime(new Date(nowMs)),
      activeSessionDateIso,
      activeSessionDateLabel,
      sessionStartTs,
      sessionEndTs,
      serverNowMs: nowMs,
      tfSummaries: {
        '1m': summarize(candlesByTf['1m'], '1 Minute', 1),
        '5m': summarize(candlesByTf['5m'], '5 Minutes', 5),
        '15m': summarize(candlesByTf['15m'], '15 Minutes', 15),
        '1h': summarize(candlesByTf['1h'], '1 Hour', 60),
        '4h': summarize(candlesByTf['4h'], '4 Hours', 240),
        '1D': summarize(candlesByTf['1D'], '1 Day', 1440),
      },
    };
  }

  private getIstDateKey(tsMs: number): string {
    return new Date(tsMs + 19800 * 1000).toISOString().slice(0, 10);
  }

  private getNseBucketStart(tsMs: number, bucketMs: number): number {
    if (bucketMs === 3_600_000) {
      // Align 1h candles to NSE 09:15, 10:15, 11:15, 12:15, 13:15, 14:15, 15:15 IST
      const istOffsetMs = 19800 * 1000;
      const anchorOffsetMs = 15 * 60_000;
      const istMs = tsMs + istOffsetMs;
      const alignedIstMs =
        Math.floor((istMs - anchorOffsetMs) / bucketMs) * bucketMs + anchorOffsetMs;
      return alignedIstMs - istOffsetMs;
    }
    return Math.floor(tsMs / bucketMs) * bucketMs;
  }

  private upsertLiveCandle(
    bars: CandleBar[],
    bucketMs: number,
    price: number,
    volDelta: number,
    nowMs: number,
    preserveSameSessionOnly: boolean,
    maxLen: number
  ) {
    if (bars.length === 0) return;
    const bucketStart = this.getNseBucketStart(nowMs, bucketMs);
    const last = bars[bars.length - 1];
    const lastBucket = this.getNseBucketStart(last.ts, bucketMs);

    if (bucketStart <= lastBucket) {
      last.high = Number(Math.max(last.high, price).toFixed(2));
      last.low = Number(Math.min(last.low, price).toFixed(2));
      last.close = Number(price.toFixed(2));
      last.volume = Math.max(0, last.volume + Math.max(0, volDelta));
      return;
    }

    if (preserveSameSessionOnly) {
      // Open intraday bucket during NSE pre-open equilibrium (09:08–09:15) & regular hours (09:15–15:30 IST, Mon–Fri)
      const ist = new Date(nowMs + 19800 * 1000);
      const day = ist.getUTCDay();
      const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
      const isMarketOpen = day >= 1 && day <= 5 && mins >= 9 * 60 + 8 && mins <= 15 * 60 + 30;
      if (!isMarketOpen) {
        last.high = Number(Math.max(last.high, price).toFixed(2));
        last.low = Number(Math.min(last.low, price).toFixed(2));
        last.close = Number(price.toFixed(2));
        return;
      }
    }

    const open = last.close;
    bars.push({
      time: formatIstTime(new Date(bucketStart)).slice(0, 5),
      ts: bucketStart,
      open: Number(open.toFixed(2)),
      high: Number(Math.max(open, price).toFixed(2)),
      low: Number(Math.min(open, price).toFixed(2)),
      close: Number(price.toFixed(2)),
      volume: Math.max(1, volDelta),
    });
    if (bars.length > maxLen) {
      bars.splice(0, bars.length - maxLen);
    }
  }

  private upsertLiveDailyCandle(
    st: InternalStockState,
    price: number,
    volDelta: number,
    nowMs: number
  ) {
    if (st.dailyBars.length === 0) return;
    const todayIso = this.getIstDateKey(nowMs);
    const last = st.dailyBars[st.dailyBars.length - 1];
    const lastIso = this.getIstDateKey(last.ts);
    if (lastIso === todayIso) {
      last.high = Number(Math.max(last.high, price, st.dayHigh).toFixed(2));
      last.low = Number(Math.min(last.low, price, st.dayLow).toFixed(2));
      last.close = Number(price.toFixed(2));
      last.volume = Math.max(last.volume + Math.max(0, volDelta), st.cashShares);
    }
  }

  private getDailyBarsWithLiveToday(st: InternalStockState): CandleBar[] {
    const base = st.dailyBars.map((b) => ({ ...b }));
    if (base.length === 0) return base;
    const nowMs = Date.now();
    const ist = new Date(nowMs + 19800 * 1000);
    const day = ist.getUTCDay();
    const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    const isTradingDayAfterOpen = day >= 1 && day <= 5 && mins >= 9 * 60 + 8;
    const todayIso = this.getIstDateKey(nowMs);
    const last = base[base.length - 1];
    const lastIso = this.getIstDateKey(last.ts);

    if (lastIso === todayIso) {
      last.open = Number(st.openPrice.toFixed(2));
      last.high = Number(Math.max(last.high, st.dayHigh, st.ltp).toFixed(2));
      last.low = Number(Math.min(last.low, st.dayLow, st.ltp).toFixed(2));
      last.close = Number(st.ltp.toFixed(2));
      last.volume = Math.max(last.volume, st.cashShares);
    } else if (isTradingDayAfterOpen && Math.abs(st.ltp - st.prevClose) > 0.001) {
      const todayOpenTs = Date.UTC(
        ist.getUTCFullYear(),
        ist.getUTCMonth(),
        ist.getUTCDate(),
        3,
        45,
        0
      );
      base.push({
        time: todayIso.slice(5),
        ts: todayOpenTs,
        open: Number(st.openPrice.toFixed(2)),
        high: Number(Math.max(st.openPrice, st.dayHigh, st.ltp).toFixed(2)),
        low: Number(Math.min(st.openPrice, st.dayLow, st.ltp).toFixed(2)),
        close: Number(st.ltp.toFixed(2)),
        volume: Math.max(1, st.cashShares),
      });
    }
    return base;
  }

  private aggregateNse4hBars(hourlyBars: CandleBar[]): CandleBar[] {
    const out: CandleBar[] = [];
    let curKey = '';
    let cur: CandleBar | null = null;
    for (const b of hourlyBars) {
      const ist = new Date(b.ts + 19800 * 1000);
      const dateStr = ist.toISOString().slice(0, 10);
      const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
      // Session half 0: 09:15–13:14 IST, Session half 1: 13:15–15:30 IST
      const slot = mins < 13 * 60 + 15 ? 0 : 1;
      const key = `${dateStr}:${slot}`;
      if (key !== curKey || !cur) {
        if (cur) out.push(cur);
        curKey = key;
        cur = { ...b };
      } else {
        cur.high = Math.max(cur.high, b.high);
        cur.low = Math.min(cur.low, b.low);
        cur.close = b.close;
        cur.volume += b.volume;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  private aggregateWeeklyBars(dailyBars: CandleBar[]): CandleBar[] {
    const out: CandleBar[] = [];
    let curKey = '';
    let cur: CandleBar | null = null;
    for (const b of dailyBars) {
      const ist = new Date(b.ts + 19800 * 1000);
      // ISO calendar week Monday anchor in IST
      const dow = (ist.getUTCDay() + 6) % 7; // Mon=0..Sun=6
      const monMs = Date.UTC(
        ist.getUTCFullYear(),
        ist.getUTCMonth(),
        ist.getUTCDate() - dow
      );
      const key = new Date(monMs).toISOString().slice(0, 10);
      if (key !== curKey || !cur) {
        if (cur) out.push(cur);
        curKey = key;
        cur = { ...b };
      } else {
        cur.high = Math.max(cur.high, b.high);
        cur.low = Math.min(cur.low, b.low);
        cur.close = b.close;
        cur.volume += b.volume;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  private aggregateMonthlyBars(dailyBars: CandleBar[]): CandleBar[] {
    const out: CandleBar[] = [];
    let curKey = '';
    let cur: CandleBar | null = null;
    for (const b of dailyBars) {
      const ist = new Date(b.ts + 19800 * 1000);
      const key = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
      if (key !== curKey || !cur) {
        if (cur) out.push(cur);
        curKey = key;
        cur = { ...b };
      } else {
        cur.high = Math.max(cur.high, b.high);
        cur.low = Math.min(cur.low, b.low);
        cur.close = b.close;
        cur.volume += b.volume;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  /**
   * Computes Monthly (1M) Wilder RSI across every period from 2 to 14 monthly candles,
   * tracking exact previous-month -> live-month crossings of 50 (CE 50-100 / PE 50-0) and 70 / 30.
   */
  private computeMonthlyRsiSummary(dailyBars: CandleBar[]): MonthlyRsiSummary {
    const monthlyBars = this.aggregateMonthlyBars(dailyBars);
    const closes = monthlyBars.map((b) => b.close);
    const byPeriod: Record<number, MonthlyRsiPeriodPoint> = {};
    const crossed50CePeriods: number[] = [];
    const crossed50PePeriods: number[] = [];
    const crossed70CePeriods: number[] = [];
    const crossed30PePeriods: number[] = [];

    for (let p = 2; p <= 14; p++) {
      const series = computeWilderRSI(closes, p);
      const current = Number((series[series.length - 1] ?? 50).toFixed(1));
      const prev = Number((series[series.length - 2] ?? current).toFixed(1));
      const crossedAbove50 = prev < 50 && current >= 50;
      const crossedBelow50 = prev > 50 && current <= 50;
      const crossedAbove70 = prev < 70 && current >= 70;
      const crossedBelow30 = prev > 30 && current <= 30;

      if (crossedAbove50) crossed50CePeriods.push(p);
      if (crossedBelow50) crossed50PePeriods.push(p);
      if (crossedAbove70) crossed70CePeriods.push(p);
      if (crossedBelow30) crossed30PePeriods.push(p);

      byPeriod[p] = {
        current,
        prev,
        crossedAbove50,
        crossedBelow50,
        crossedAbove70,
        crossedBelow30,
      };
    }

    const fallback: MonthlyRsiPeriodPoint = {
      current: 50,
      prev: 50,
      crossedAbove50: false,
      crossedBelow50: false,
      crossedAbove70: false,
      crossedBelow30: false,
    };

    return {
      barsCount: monthlyBars.length,
      byPeriod,
      rsi2: byPeriod[2] ?? fallback,
      rsi14: byPeriod[14] ?? fallback,
      crossed50CePeriods,
      crossed50PePeriods,
      crossed70CePeriods,
      crossed30PePeriods,
    };
  }

  /**
   * Computes lag-free Rolling 5-Trading-Day (1W) Weekly RVOL and Weekly Relative Turnover (R-Turnover).
   * Eliminates calendar Mon-Fri drag (where quiet Mon-Wed dilutes a Thu/Fri breakout until next Monday)
   * by using a recency-weighted 5-day rolling weekly window vs the prior 4-week (20-trading-day) base.
   * Also returns the pure unweighted 5-day rolling weekly ratios for Strict Weekly mode.
   */
  private computeWeeklyVolumeAndTurnoverMetrics(dailyBars: CandleBar[]): {
    weeklyRvol: number;
    weeklyRturnover: number;
    strictRolling5dRvol: number;
    strictRolling5dRturnover: number;
    week1Rvol: number;
    week1Rturnover: number;
    strictWeek1Rvol: number;
    strictWeek1Rturnover: number;
    weeklyTurnoverCr: number;
    weeklyDaysElapsed: number;
  } {
    const n = dailyBars.length;
    if (n === 0) {
      return {
        weeklyRvol: 1,
        weeklyRturnover: 1,
        strictRolling5dRvol: 1,
        strictRolling5dRturnover: 1,
        week1Rvol: 1,
        week1Rturnover: 1,
        strictWeek1Rvol: 1,
        strictWeek1Rturnover: 1,
        weeklyTurnoverCr: 0,
        weeklyDaysElapsed: 0,
      };
    }

    // Count trading days elapsed in the active IST calendar week (for display metadata)
    const lastBar = dailyBars[n - 1];
    const lastIst = new Date(lastBar.ts + 19800 * 1000);
    const lastDow = (lastIst.getUTCDay() + 6) % 7;
    const activeWeekKey = new Date(
      Date.UTC(lastIst.getUTCFullYear(), lastIst.getUTCMonth(), lastIst.getUTCDate() - lastDow)
    )
      .toISOString()
      .slice(0, 10);

    let weeklyDaysElapsed = 0;
    for (let i = n - 1; i >= Math.max(0, n - 7); i--) {
      const ist = new Date(dailyBars[i].ts + 19800 * 1000);
      const dow = (ist.getUTCDay() + 6) % 7;
      const k = new Date(
        Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - dow)
      )
        .toISOString()
        .slice(0, 10);
      if (k === activeWeekKey) weeklyDaysElapsed++;
      else break;
    }

    const winLen = Math.min(5, n);
    let rolling5dTurnCr = 0;
    let rolling5dVol = 0;
    for (let i = n - winLen; i < n; i++) {
      const v = Math.max(0, dailyBars[i].volume || 0);
      const tCr = (Math.max(0, dailyBars[i].close || 0) * v) / 1e7;
      rolling5dVol += v;
      rolling5dTurnCr += tCr;
    }

    if (n < 10) {
      return {
        weeklyRvol: 1,
        weeklyRturnover: 1,
        strictRolling5dRvol: 1,
        strictRolling5dRturnover: 1,
        week1Rvol: 1,
        week1Rturnover: 1,
        strictWeek1Rvol: 1,
        strictWeek1Rturnover: 1,
        weeklyTurnoverCr: Number(rolling5dTurnCr.toFixed(1)),
        weeklyDaysElapsed: Math.max(1, weeklyDaysElapsed),
      };
    }

    // Recent 4-week (20 trading days) baseline strictly BEFORE the current day
    const baseEnd = n - 1;
    const baseStart = Math.max(0, baseEnd - 20);
    const baseLen = Math.max(1, baseEnd - baseStart);
    let baseVolSum = 0;
    let baseTurnSum = 0;
    for (let i = baseStart; i < baseEnd; i++) {
      const v = Math.max(0, dailyBars[i].volume || 0);
      baseVolSum += v;
      baseTurnSum += (Math.max(0, dailyBars[i].close || 0) * v) / 1e7;
    }
    const baseAvgVol = baseVolSum / baseLen;
    const baseAvgTurn = baseTurnSum / baseLen;

    // Week1 baseline: strictly ONLY the 1 immediately previous week (5 trading days before current 5-day window)
    const prevW1End = Math.max(1, n - winLen);
    const prevW1Start = Math.max(0, prevW1End - 5);
    const prevW1Len = Math.max(1, prevW1End - prevW1Start);
    let prevW1VolSum = 0;
    let prevW1TurnSum = 0;
    for (let i = prevW1Start; i < prevW1End; i++) {
      const v = Math.max(0, dailyBars[i].volume || 0);
      prevW1VolSum += v;
      prevW1TurnSum += (Math.max(0, dailyBars[i].close || 0) * v) / 1e7;
    }
    const prevW1AvgVol = prevW1VolSum / prevW1Len;
    const prevW1AvgTurn = prevW1TurnSum / prevW1Len;

    // Strict unweighted 5-day rolling average vs prior 4-week baseline
    const strictVol = rolling5dVol / winLen;
    const strictTurn = rolling5dTurnCr / winLen;
    const strictRolling5dRvol = baseAvgVol > 0 ? strictVol / baseAvgVol : 1;
    const strictRolling5dRturnover = baseAvgTurn > 0 ? strictTurn / baseAvgTurn : 1;

    // Strict Week1: exact current 5-day week vs 1 immediately previous 5-day week ONLY
    const strictWeek1Rvol = prevW1AvgVol > 0 ? strictVol / prevW1AvgVol : 1;
    const strictWeek1Rturnover = prevW1AvgTurn > 0 ? strictTurn / prevW1AvgTurn : 1;

    // Recency-weighted 5-day (1W) rolling pace: gives Breakout Day 1-2 immediate responsiveness
    // without quiet Mon-Wed consolidation dragging down Thu/Fri breakouts
    const WEIGHTS = [0.5, 0.75, 1.0, 2.0, 4.0];
    const startW = WEIGHTS.length - winLen;
    let wVolSum = 0;
    let wTurnSum = 0;
    let wDenom = 0;
    for (let k = 0; k < winLen; k++) {
      const bar = dailyBars[n - winLen + k];
      const w = WEIGHTS[startW + k];
      const v = Math.max(0, bar.volume || 0);
      const tCr = (Math.max(0, bar.close || 0) * v) / 1e7;
      wVolSum += v * w;
      wTurnSum += tCr * w;
      wDenom += w;
    }
    const weightedVol = wDenom > 0 ? wVolSum / wDenom : strictVol;
    const weightedTurn = wDenom > 0 ? wTurnSum / wDenom : strictTurn;

    const rawWeeklyRvol = baseAvgVol > 0 ? weightedVol / baseAvgVol : 1;
    const rawWeeklyRturn = baseAvgTurn > 0 ? weightedTurn / baseAvgTurn : 1;

    // Lag-free Week1: recency-weighted current week vs 1 immediately previous week ONLY
    const rawWeek1Rvol = prevW1AvgVol > 0 ? weightedVol / prevW1AvgVol : 1;
    const rawWeek1Rturn = prevW1AvgTurn > 0 ? weightedTurn / prevW1AvgTurn : 1;

    return {
      weeklyRvol: Number(Math.max(0, Math.min(50, rawWeeklyRvol)).toFixed(2)),
      weeklyRturnover: Number(Math.max(0, Math.min(50, rawWeeklyRturn)).toFixed(2)),
      strictRolling5dRvol: Number(Math.max(0, Math.min(50, strictRolling5dRvol)).toFixed(2)),
      strictRolling5dRturnover: Number(
        Math.max(0, Math.min(50, strictRolling5dRturnover)).toFixed(2)
      ),
      week1Rvol: Number(Math.max(0, Math.min(50, rawWeek1Rvol)).toFixed(2)),
      week1Rturnover: Number(Math.max(0, Math.min(50, rawWeek1Rturn)).toFixed(2)),
      strictWeek1Rvol: Number(Math.max(0, Math.min(50, strictWeek1Rvol)).toFixed(2)),
      strictWeek1Rturnover: Number(Math.max(0, Math.min(50, strictWeek1Rturnover)).toFixed(2)),
      weeklyTurnoverCr: Number(rolling5dTurnCr.toFixed(1)),
      weeklyDaysElapsed: Math.max(1, weeklyDaysElapsed),
    };
  }

  /**
   * Zero-look-ahead 1-Month (or custom lookback) Positional Detection Backtest.
   * Walks real historical daily bars across the entire F&O universe chronologically and reports
   * every stock detected, exact detection date, Weekly RVOL / R-Turnover on detection day,
   * and actual subsequent return / peak MFE% / max drawdown MAE% / +5D return%.
   */
  public runPositionalBacktest(
    rawReq: Partial<PositionalBacktestRequest> = {}
  ): PositionalBacktestResponse {
    const detectionMode: 'EARLY_IGNITION' | 'STRICT_WEEKLY' =
      rawReq.detectionMode === 'STRICT_WEEKLY' ? 'STRICT_WEEKLY' : 'EARLY_IGNITION';

    const params: PositionalBacktestRequest = {
      lookbackTradingDays: Math.max(
        5,
        Math.min(65, Math.round(Number(rawReq.lookbackTradingDays) || 22))
      ),
      side: rawReq.side === 'CE' || rawReq.side === 'PE' ? rawReq.side : 'BOTH',
      detectionMode,
      minWeeklyRvol: Math.max(0, Math.min(20, Number(rawReq.minWeeklyRvol ?? 1.4) || 0)),
      minWeeklyRturnover: Math.max(
        0,
        Math.min(20, Number(rawReq.minWeeklyRturnover ?? 1.4) || 0)
      ),
      minWeek1Rvol: Math.max(0, Math.min(20, Number(rawReq.minWeek1Rvol ?? 0) || 0)),
      minWeek1Rturnover: Math.max(0, Math.min(20, Number(rawReq.minWeek1Rturnover ?? 0) || 0)),
      minDailyRvol: Math.max(0, Math.min(20, Number(rawReq.minDailyRvol ?? 1.3) || 0)),
      ceMinDailyRsi: Math.max(30, Math.min(90, Number(rawReq.ceMinDailyRsi ?? 55) || 55)),
      peMaxDailyRsi: Math.max(10, Math.min(70, Number(rawReq.peMaxDailyRsi ?? 45) || 45)),
      requireBreakout: rawReq.requireBreakout !== undefined ? Boolean(rawReq.requireBreakout) : true,
      firstDetectionOnly:
        rawReq.firstDetectionOnly !== undefined ? Boolean(rawReq.firstDetectionOnly) : true,
      monthlyRsiGate:
        rawReq.monthlyRsiGate === 'M2_CROSS_50' ||
        rawReq.monthlyRsiGate === 'M2_ALIGNED_50' ||
        rawReq.monthlyRsiGate === 'M14_ALIGNED_50'
          ? rawReq.monthlyRsiGate
          : 'NONE',
    };

    const detections: PositionalBacktestDetection[] = [];
    let stocksWithEnoughHistory = 0;
    let minDateIso: string | null = null;
    let maxDateIso: string | null = null;

    for (const st of this.states.values()) {
      const dailyWithLive = this.getDailyBarsWithLiveToday(st);
      if (dailyWithLive.length < 26) continue;
      stocksWithEnoughHistory += 1;

      const closes = dailyWithLive.map((b) => b.close);
      // Wilder RSI at index t depends strictly on closes[0..t] (no look-ahead)
      const dailyRsiSeries = computeWilderRSI(closes, 14);
      const liveWeekly = this.computeWeeklyVolumeAndTurnoverMetrics(dailyWithLive);

      const startIdx = Math.max(25, dailyWithLive.length - params.lookbackTradingDays);
      const endIdx = dailyWithLive.length - 1;

      const startDateIso = this.getIstDateKey(dailyWithLive[startIdx].ts);
      const endDateIso = this.getIstDateKey(dailyWithLive[endIdx].ts);
      if (!minDateIso || startDateIso < minDateIso) minDateIso = startDateIso;
      if (!maxDateIso || endDateIso > maxDateIso) maxDateIso = endDateIso;

      let seenCe = false;
      let seenPe = false;

      for (let t = startIdx; t <= endIdx; t++) {
        if (
          params.firstDetectionOnly &&
          ((params.side === 'CE' && seenCe) ||
            (params.side === 'PE' && seenPe) ||
            (params.side === 'BOTH' && seenCe && seenPe))
        ) {
          break;
        }
        const bar = dailyWithLive[t];
        const prevBar = dailyWithLive[t - 1];
        if (!bar || !prevBar || bar.close <= 0) continue;

        // Strictly prior 20-day average daily volume & turnover
        let sumVol20 = 0;
        let sumTurn20 = 0;
        let prev20High = -Infinity;
        let prev20Low = Infinity;
        for (let j = t - 20; j < t; j++) {
          const pj = dailyWithLive[j];
          const pv = Math.max(0, pj.volume || 0);
          sumVol20 += pv;
          sumTurn20 += (Math.max(0, pj.close || 0) * pv) / 1e7;
          if (pj.high > prev20High) prev20High = pj.high;
          if (pj.low < prev20Low) prev20Low = pj.low;
        }
        const avgVol20 = sumVol20 / 20;
        const avgTurn20 = sumTurn20 / 20;
        const barVol = Math.max(0, bar.volume || 0);
        const barTurnCr = (bar.close * barVol) / 1e7;
        const dailyRvolAtDetect = avgVol20 > 0 ? barVol / avgVol20 : 1;
        const dailyRturnoverAtDetect = avgTurn20 > 0 ? barTurnCr / avgTurn20 : 1;
        if (dailyRvolAtDetect < params.minDailyRvol) continue;

        let prev5High = -Infinity;
        let prev5Low = Infinity;
        for (let j = t - 5; j < t; j++) {
          const pj = dailyWithLive[j];
          if (pj.high > prev5High) prev5High = pj.high;
          if (pj.low < prev5Low) prev5Low = pj.low;
        }

        const dailyRsi = dailyRsiSeries[t] ?? 50;
        const bo20Ce = bar.close > prev20High;
        const bo5Ce = bar.close > prev5High;
        const bo20Pe = bar.close < prev20Low;
        const bo5Pe = bar.close < prev5Low;

        const ceCandidate =
          params.side !== 'PE' &&
          (!params.firstDetectionOnly || !seenCe) &&
          dailyRsi >= params.ceMinDailyRsi &&
          (bar.close >= prevBar.close || bo20Ce || bo5Ce) &&
          (!params.requireBreakout || bo20Ce || bo5Ce);

        const peCandidate =
          params.side !== 'CE' &&
          (!params.firstDetectionOnly || !seenPe) &&
          dailyRsi <= params.peMaxDailyRsi &&
          (bar.close <= prevBar.close || bo20Pe || bo5Pe) &&
          (!params.requireBreakout || bo20Pe || bo5Pe);

        if (!ceCandidate && !peCandidate) continue;

        // Compute Weekly RVOL & Weekly R-Turnover strictly using bars 0..t (zero look-ahead)
        const prefix = dailyWithLive.slice(0, t + 1);
        const wkAtDetect = this.computeWeeklyVolumeAndTurnoverMetrics(prefix);

        const detSide: Side = ceCandidate ? 'CE' : 'PE';
        const hasBreakout = detSide === 'CE' ? bo20Ce || bo5Ce : bo20Pe || bo5Pe;

        let weeklyPassed = false;
        let earlyIgnition = false;

        if (detectionMode === 'STRICT_WEEKLY') {
          weeklyPassed =
            wkAtDetect.strictRolling5dRvol >= params.minWeeklyRvol &&
            wkAtDetect.strictRolling5dRturnover >= params.minWeeklyRturnover;
        } else {
          // EARLY_IGNITION: passes immediately when either:
          // (A) Recency-weighted 5-day Weekly RVOL & R-Turnover already meet thresholds, OR
          // (B) Day-1 Breakout Ignition: stock breaks 5D/20D range with Daily RVOL & R-Turnover
          //     surging above threshold AND weekly pace expanding cleanly above yesterday
          const weightedPass =
            wkAtDetect.weeklyRvol >= params.minWeeklyRvol &&
            wkAtDetect.weeklyRturnover >= params.minWeeklyRturnover;

          if (weightedPass) {
            weeklyPassed = true;
            earlyIgnition = wkAtDetect.strictRolling5dRvol < params.minWeeklyRvol;
          } else if (
            hasBreakout &&
            dailyRvolAtDetect >= Math.max(params.minDailyRvol, params.minWeeklyRvol * 0.95) &&
            dailyRturnoverAtDetect >= params.minWeeklyRturnover &&
            wkAtDetect.weeklyRvol >= Math.max(1.0, params.minWeeklyRvol * 0.72) &&
            wkAtDetect.weeklyRturnover >= Math.max(1.0, params.minWeeklyRturnover * 0.72)
          ) {
            const prevWk = this.computeWeeklyVolumeAndTurnoverMetrics(
              dailyWithLive.slice(0, t)
            );
            if (
              wkAtDetect.weeklyRvol > prevWk.weeklyRvol &&
              wkAtDetect.weeklyRturnover > prevWk.weeklyRturnover
            ) {
              weeklyPassed = true;
              earlyIgnition = true;
            }
          }
        }

        if (!weeklyPassed) continue;

        // Extra Week1 filter (current 5D week vs 1 immediately previous week ONLY)
        const minW1Rvol = params.minWeek1Rvol ?? 0;
        const minW1Rturn = params.minWeek1Rturnover ?? 0;
        const evalW1Rvol =
          detectionMode === 'STRICT_WEEKLY'
            ? wkAtDetect.strictWeek1Rvol
            : wkAtDetect.week1Rvol;
        const evalW1Rturn =
          detectionMode === 'STRICT_WEEKLY'
            ? wkAtDetect.strictWeek1Rturnover
            : wkAtDetect.week1Rturnover;
        if (minW1Rvol > 0 && evalW1Rvol < minW1Rvol) continue;
        if (minW1Rturn > 0 && evalW1Rturn < minW1Rturn) continue;

        // Optional zero-look-ahead Monthly RSI gate on bars 0..t
        const mGate: StrategyMonthlyRsiGate = params.monthlyRsiGate ?? 'NONE';
        if (mGate !== 'NONE') {
          const mBarsAtDetect = this.aggregateMonthlyBars(prefix);
          const mCloses = mBarsAtDetect.map((b) => b.close);
          if (mGate === 'M2_CROSS_50' || mGate === 'M2_ALIGNED_50') {
            const m2Series = computeWilderRSI(mCloses, 2);
            const curM2 = m2Series[m2Series.length - 1] ?? 50;
            const prevM2 = m2Series[m2Series.length - 2] ?? curM2;
            if (mGate === 'M2_CROSS_50') {
              const ok =
                detSide === 'CE'
                  ? (prevM2 < 50 && curM2 >= 50) || (prevM2 < 70 && curM2 >= 70)
                  : (prevM2 > 50 && curM2 <= 50) || (prevM2 > 30 && curM2 <= 30);
              if (!ok) continue;
            } else {
              const ok = detSide === 'CE' ? curM2 >= 50 : curM2 <= 50;
              if (!ok) continue;
            }
          } else if (mGate === 'M14_ALIGNED_50') {
            const m14Series = computeWilderRSI(mCloses, 14);
            const curM14 = m14Series[m14Series.length - 1] ?? 50;
            const ok = detSide === 'CE' ? curM14 >= 50 : curM14 <= 50;
            if (!ok) continue;
          }
        }

        const triggerType: '20D_BO' | '5D_BO' | 'WEEKLY_VOL_SURGE' =
          detSide === 'CE'
            ? bo20Ce
              ? '20D_BO'
              : bo5Ce
              ? '5D_BO'
              : 'WEEKLY_VOL_SURGE'
            : bo20Pe
            ? '20D_BO'
            : bo5Pe
            ? '5D_BO'
            : 'WEEKLY_VOL_SURGE';

        const baseTriggerLabel =
          detSide === 'CE'
            ? triggerType === '20D_BO'
              ? '20D High Breakout'
              : triggerType === '5D_BO'
              ? '5D High Breakout'
              : 'Weekly Vol+Turn Surge (CE)'
            : triggerType === '20D_BO'
            ? '20D Low Breakdown'
            : triggerType === '5D_BO'
            ? '5D Low Breakdown'
            : 'Weekly Vol+Turn Surge (PE)';

        const triggerLabel = earlyIgnition
          ? `${baseTriggerLabel} · Day-1 Ignition`
          : baseTriggerLabel;

        const weeklyBarsAtDetect = this.aggregateWeeklyBars(prefix);
        const weeklyRsiSeries = computeWilderRSI(
          weeklyBarsAtDetect.map((b) => b.close),
          14
        );
        const weeklyRsiAtDetect = Number(
          (weeklyRsiSeries[weeklyRsiSeries.length - 1] ?? dailyRsi).toFixed(1)
        );

        const entryPrice = Number(bar.close.toFixed(2));
        const currentLtp = Number(st.ltp.toFixed(2));
        const detectedDate = this.getIstDateKey(bar.ts);
        const daysAgo = endIdx - t;

        // Forward performance strictly AFTER detection bar t
        let mfePct = 0;
        let mfePrice = entryPrice;
        let mfeDate = detectedDate;
        let maePct = 0;

        for (let k = t + 1; k <= endIdx; k++) {
          const fb = dailyWithLive[k];
          const fbDate = this.getIstDateKey(fb.ts);
          if (detSide === 'CE') {
            const favPct = ((fb.high - entryPrice) / entryPrice) * 100;
            if (favPct > mfePct) {
              mfePct = favPct;
              mfePrice = fb.high;
              mfeDate = fbDate;
            }
            const advPct = ((fb.low - entryPrice) / entryPrice) * 100;
            if (advPct < maePct) maePct = advPct;
          } else {
            const favPct = ((entryPrice - fb.low) / entryPrice) * 100;
            if (favPct > mfePct) {
              mfePct = favPct;
              mfePrice = fb.low;
              mfeDate = fbDate;
            }
            const advPct = ((entryPrice - fb.high) / entryPrice) * 100;
            if (advPct < maePct) maePct = advPct;
          }
        }

        // Also include live LTP in MFE/MAE if we are past detection day
        const rawMovePct = Number((((currentLtp - entryPrice) / entryPrice) * 100).toFixed(2));
        const currentReturnPct = Number(
          (detSide === 'CE' ? rawMovePct : -rawMovePct).toFixed(2)
        );
        if (daysAgo > 0) {
          if (currentReturnPct > mfePct) {
            mfePct = currentReturnPct;
            mfePrice = currentLtp;
            mfeDate = this.getIstDateKey(dailyWithLive[endIdx].ts);
          }
          if (currentReturnPct < maePct) {
            maePct = currentReturnPct;
          }
        }

        let return5dPct: number | null = null;
        if (t + 5 <= endIdx) {
          const c5 = dailyWithLive[t + 5].close;
          const r5Raw = ((c5 - entryPrice) / entryPrice) * 100;
          return5dPct = Number((detSide === 'CE' ? r5Raw : -r5Raw).toFixed(2));
        }

        const outcome: 'RUNNER' | 'WIN' | 'LOSS' | 'OPEN' =
          daysAgo === 0
            ? 'OPEN'
            : mfePct >= 5 && currentReturnPct >= 1.5
            ? 'RUNNER'
            : currentReturnPct > 0
            ? 'WIN'
            : 'LOSS';

        const reportedWeeklyRvol =
          detectionMode === 'STRICT_WEEKLY'
            ? wkAtDetect.strictRolling5dRvol
            : wkAtDetect.weeklyRvol;
        const reportedWeeklyRturn =
          detectionMode === 'STRICT_WEEKLY'
            ? wkAtDetect.strictRolling5dRturnover
            : wkAtDetect.weeklyRturnover;
        const reportedWeek1Rvol =
          detectionMode === 'STRICT_WEEKLY'
            ? wkAtDetect.strictWeek1Rvol
            : wkAtDetect.week1Rvol;
        const reportedWeek1Rturn =
          detectionMode === 'STRICT_WEEKLY'
            ? wkAtDetect.strictWeek1Rturnover
            : wkAtDetect.week1Rturnover;

        detections.push({
          symbol: st.meta.symbol,
          tier: st.meta.tier,
          sector: st.meta.sector,
          lotSize: st.meta.lotSize,
          side: detSide,
          detectedDate,
          detectedTs: bar.ts,
          daysAgo,
          triggerType,
          triggerLabel,
          earlyIgnition,
          entryPrice,
          currentLtp,
          weeklyRvolAtDetect: reportedWeeklyRvol,
          weeklyRturnoverAtDetect: reportedWeeklyRturn,
          week1RvolAtDetect: reportedWeek1Rvol,
          week1RturnoverAtDetect: reportedWeek1Rturn,
          weeklyTurnoverCrAtDetect: wkAtDetect.weeklyTurnoverCr,
          weeklyDaysAtDetect: wkAtDetect.weeklyDaysElapsed,
          dailyRvolAtDetect: Number(Math.min(50, dailyRvolAtDetect).toFixed(2)),
          dailyRturnoverAtDetect: Number(Math.min(50, dailyRturnoverAtDetect).toFixed(2)),
          dailyRsiAtDetect: Number(dailyRsi.toFixed(1)),
          weeklyRsiAtDetect,
          currentReturnPct,
          rawMovePct,
          mfePct: Number(mfePct.toFixed(2)),
          mfePrice: Number(mfePrice.toFixed(2)),
          mfeDate,
          maePct: Number(maePct.toFixed(2)),
          return5dPct,
          outcome,
          liveWeeklyRvol: liveWeekly.weeklyRvol,
          liveWeeklyRturnover: liveWeekly.weeklyRturnover,
          liveWeek1Rvol: liveWeekly.week1Rvol,
          liveWeek1Rturnover: liveWeekly.week1Rturnover,
        });

        if (detSide === 'CE') seenCe = true;
        else seenPe = true;
      }
    }

    // Sort newest detection date first, then highest weekly R-Turnover
    detections.sort((a, b) => {
      if (b.detectedTs !== a.detectedTs) return b.detectedTs - a.detectedTs;
      return b.weeklyRturnoverAtDetect - a.weeklyRturnoverAtDetect;
    });

    const uniqueSymbols = new Set(detections.map((d) => d.symbol));
    const closedOrAged = detections.filter((d) => d.daysAgo > 0);
    const winCount = closedOrAged.filter((d) => d.currentReturnPct > 0).length;
    const lossCount = closedOrAged.filter((d) => d.currentReturnPct <= 0).length;
    const runnerCount = detections.filter((d) => d.mfePct >= 5).length;

    const avgReturnPct =
      closedOrAged.length > 0
        ? Number(
            (
              closedOrAged.reduce((acc, d) => acc + d.currentReturnPct, 0) / closedOrAged.length
            ).toFixed(2)
          )
        : 0;
    const avgMfePct =
      closedOrAged.length > 0
        ? Number(
            (closedOrAged.reduce((acc, d) => acc + d.mfePct, 0) / closedOrAged.length).toFixed(2)
          )
        : 0;
    const avgMaePct =
      closedOrAged.length > 0
        ? Number(
            (closedOrAged.reduce((acc, d) => acc + d.maePct, 0) / closedOrAged.length).toFixed(2)
          )
        : 0;

    let bestByReturn: PositionalBacktestDetection | null = null;
    let bestByMfe: PositionalBacktestDetection | null = null;
    for (const d of closedOrAged) {
      if (!bestByReturn || d.currentReturnPct > bestByReturn.currentReturnPct) {
        bestByReturn = d;
      }
      if (!bestByMfe || d.mfePct > bestByMfe.mfePct) {
        bestByMfe = d;
      }
    }

    const summary: PositionalBacktestSummary = {
      universeScanned: this.states.size,
      stocksWithEnoughHistory,
      totalDetections: detections.length,
      uniqueStocksDetected: uniqueSymbols.size,
      ceDetections: detections.filter((d) => d.side === 'CE').length,
      peDetections: detections.filter((d) => d.side === 'PE').length,
      winCount,
      lossCount,
      runnerCount,
      winRatePct:
        closedOrAged.length > 0
          ? Number(((winCount / closedOrAged.length) * 100).toFixed(1))
          : 0,
      avgReturnPct,
      avgMfePct,
      avgMaePct,
      bestSymbol: bestByReturn?.symbol ?? null,
      bestReturnPct: bestByReturn?.currentReturnPct ?? null,
      bestMfeSymbol: bestByMfe?.symbol ?? null,
      bestMfePct: bestByMfe?.mfePct ?? null,
      dateFrom: minDateIso,
      dateTo: maxDateIso,
    };

    const runAtIst = new Date(Date.now() + 19800 * 1000).toISOString().slice(11, 19);

    return {
      runAtIst,
      params,
      summary,
      detections,
    };
  }

  /**
   * Benchmarks 9 distinct institutional strategy combinations (Week1 vs 1 Prev Week, Weekly 4W Avg,
   * Early Ignition vs Strict 5D, Monthly RSI(2)/RSI(14), and Dual Confluence) over the real NSE
   * historical daily bars across the entire 212+ F&O universe, ranks them by risk-adjusted Edge Score,
   * surfaces live matching symbols right now, and generates data-driven verdict insights.
   */
  public runStrategySuggestionsBenchmark(
    rawReq: { lookbackTradingDays?: number; side?: 'BOTH' | Side } = {}
  ): StrategySuggestionsResponse {
    const lookbackTradingDays = Math.max(
      10,
      Math.min(60, Math.round(Number(rawReq.lookbackTradingDays) || 22))
    );
    const side: 'BOTH' | Side =
      rawReq.side === 'CE' || rawReq.side === 'PE' ? rawReq.side : 'BOTH';

    const PRESETS: StrategyPresetConfig[] = [
      {
        id: 'week1_early_16',
        name: 'Week1 Surge (vs 1 Prev Week >= 1.6x)',
        category: 'WEEK1',
        shortFormula: 'W1 >= 1.6x · W1-RT >= 1.6x · Day-1 BO',
        description:
          'Compares current rolling week strictly against ONLY the 1 immediately previous week (Early Ignition Day-1).',
        detectionMode: 'EARLY_IGNITION',
        minWeeklyRvol: 0,
        minWeeklyRturnover: 0,
        minWeek1Rvol: 1.6,
        minWeek1Rturnover: 1.6,
        minDailyRvol: 1.3,
        ceMinDailyRsi: 55,
        peMaxDailyRsi: 45,
        requireBreakout: true,
        monthlyRsiGate: 'NONE',
      },
      {
        id: 'week1_explosive_20',
        name: 'Week1 Explosive (>= 2.0x vs 1 Prev Week)',
        category: 'WEEK1',
        shortFormula: 'W1 >= 2.0x · W1-RT >= 2.0x · D-RV >= 1.5x',
        description:
          'High-conviction institutional expansion doubling both volume and turnover vs the single prior week.',
        detectionMode: 'EARLY_IGNITION',
        minWeeklyRvol: 0,
        minWeeklyRturnover: 0,
        minWeek1Rvol: 2.0,
        minWeek1Rturnover: 2.0,
        minDailyRvol: 1.5,
        ceMinDailyRsi: 55,
        peMaxDailyRsi: 45,
        requireBreakout: true,
        monthlyRsiGate: 'NONE',
      },
      {
        id: 'week1_strict_15',
        name: 'Week1 Strict 5D vs 1 Prev Week (>= 1.5x)',
        category: 'WEEK1',
        shortFormula: 'Strict 5D W1 >= 1.5x · W1-RT >= 1.5x',
        description:
          'Pure unweighted 5-day volume & turnover strictly >= 1.5x the single immediately prior 5-day week.',
        detectionMode: 'STRICT_WEEKLY',
        minWeeklyRvol: 0,
        minWeeklyRturnover: 0,
        minWeek1Rvol: 1.5,
        minWeek1Rturnover: 1.5,
        minDailyRvol: 1.2,
        ceMinDailyRsi: 55,
        peMaxDailyRsi: 45,
        requireBreakout: true,
        monthlyRsiGate: 'NONE',
      },
      {
        id: 'weekly4w_early_15',
        name: 'Weekly 4W Avg Early Ignition (>= 1.5x)',
        category: 'WEEKLY_4W',
        shortFormula: 'W-RV >= 1.5x · W-RT >= 1.5x · Day-1 BO',
        description:
          'Lag-free recency-weighted 5D pace compared against the prior 4-week (20D) baseline.',
        detectionMode: 'EARLY_IGNITION',
        minWeeklyRvol: 1.5,
        minWeeklyRturnover: 1.5,
        minWeek1Rvol: 0,
        minWeek1Rturnover: 0,
        minDailyRvol: 1.3,
        ceMinDailyRsi: 55,
        peMaxDailyRsi: 45,
        requireBreakout: true,
        monthlyRsiGate: 'NONE',
      },
      {
        id: 'weekly4w_strict_15',
        name: 'Weekly 4W Strict 5D Avg (>= 1.5x)',
        category: 'WEEKLY_4W',
        shortFormula: 'Strict 5D W-RV >= 1.5x · W-RT >= 1.5x',
        description:
          'Sustained full 5-day average volume & turnover above the 4-week baseline before triggering.',
        detectionMode: 'STRICT_WEEKLY',
        minWeeklyRvol: 1.5,
        minWeeklyRturnover: 1.5,
        minWeek1Rvol: 0,
        minWeek1Rturnover: 0,
        minDailyRvol: 1.2,
        ceMinDailyRsi: 55,
        peMaxDailyRsi: 45,
        requireBreakout: true,
        monthlyRsiGate: 'NONE',
      },
      {
        id: 'dual_4w_week1',
        name: 'Dual Confluence: 4W Weekly + Week1',
        category: 'CONFLUENCE',
        shortFormula: 'W-RV >= 1.4x + W1 >= 1.6x · Day-1 BO',
        description:
          'Requires expansion over BOTH the 4-week average AND a sharp jump over the single immediately prior week.',
        detectionMode: 'EARLY_IGNITION',
        minWeeklyRvol: 1.4,
        minWeeklyRturnover: 1.4,
        minWeek1Rvol: 1.6,
        minWeek1Rturnover: 1.6,
        minDailyRvol: 1.3,
        ceMinDailyRsi: 55,
        peMaxDailyRsi: 45,
        requireBreakout: true,
        monthlyRsiGate: 'NONE',
      },
      {
        id: 'monthly2_cross50_w1',
        name: 'Monthly RSI(2) Cross 50/70-30 + Week1',
        category: 'MONTHLY_RSI',
        shortFormula: '1M(2) Cross 50/70-30 + W1 >= 1.3x',
        description:
          'Captures fresh Monthly 2-candle momentum reversals crossing 50 or 70/30 backed by Week1 volume expansion.',
        detectionMode: 'EARLY_IGNITION',
        minWeeklyRvol: 0,
        minWeeklyRturnover: 0,
        minWeek1Rvol: 1.3,
        minWeek1Rturnover: 1.3,
        minDailyRvol: 1.2,
        ceMinDailyRsi: 52,
        peMaxDailyRsi: 48,
        requireBreakout: true,
        monthlyRsiGate: 'M2_CROSS_50',
      },
      {
        id: 'monthly2_aligned_w1',
        name: 'Monthly RSI(2) Aligned + Week1 Surge',
        category: 'MONTHLY_RSI',
        shortFormula: '1M(2) 50-100/50-0 + W1 >= 1.6x · BO',
        description:
          'Trades only in the direction of Monthly RSI(2) (CE 50-100 / PE 50-0) combined with Week1 breakout surge.',
        detectionMode: 'EARLY_IGNITION',
        minWeeklyRvol: 0,
        minWeeklyRturnover: 0,
        minWeek1Rvol: 1.6,
        minWeek1Rturnover: 1.6,
        minDailyRvol: 1.3,
        ceMinDailyRsi: 55,
        peMaxDailyRsi: 45,
        requireBreakout: true,
        monthlyRsiGate: 'M2_ALIGNED_50',
      },
      {
        id: 'monthly14_trend_dual',
        name: 'Sniper Combo: 1M(14) Trend + 4W + Week1',
        category: 'CONFLUENCE',
        shortFormula: '1M(14) 50-100/50-0 + W-RV >= 1.4x + W1 >= 1.5x',
        description:
          'Full multi-timeframe institutional alignment: structural Monthly RSI(14) trend + 4W Weekly + fresh Week1 surge.',
        detectionMode: 'EARLY_IGNITION',
        minWeeklyRvol: 1.4,
        minWeeklyRturnover: 1.4,
        minWeek1Rvol: 1.5,
        minWeek1Rturnover: 1.5,
        minDailyRvol: 1.4,
        ceMinDailyRsi: 58,
        peMaxDailyRsi: 42,
        requireBreakout: true,
        monthlyRsiGate: 'M14_ALIGNED_50',
      },
    ];

    const liveRows = this.getSnapshot().stocks;
    let dateFrom: string | null = null;
    let dateTo: string | null = null;

    // Collect the last 30 chronological NSE trading dates across the universe for 30D RSI signal frequency mini-trends
    const allDatesSet = new Set<string>();
    for (const st of this.states.values()) {
      const tail = st.dailyBars.slice(-32);
      for (const b of tail) {
        const iso = new Date(b.ts + 19800 * 1000).toISOString().slice(0, 10);
        allDatesSet.add(iso);
      }
    }
    const last30Dates = Array.from(allDatesSet).sort().slice(-30);
    const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const fmtShortDate = (iso: string) => {
      const parts = iso.split('-');
      const m = Number(parts[1]) - 1;
      const d = Number(parts[2]);
      return `${d} ${MONTH_NAMES[m] ?? ''}`;
    };

    const rows: StrategyBenchmarkRow[] = PRESETS.map((preset) => {
      const bt = this.runPositionalBacktest({
        lookbackTradingDays,
        side,
        detectionMode: preset.detectionMode,
        minWeeklyRvol: preset.minWeeklyRvol,
        minWeeklyRturnover: preset.minWeeklyRturnover,
        minWeek1Rvol: preset.minWeek1Rvol,
        minWeek1Rturnover: preset.minWeek1Rturnover,
        minDailyRvol: preset.minDailyRvol,
        ceMinDailyRsi: preset.ceMinDailyRsi,
        peMaxDailyRsi: preset.peMaxDailyRsi,
        requireBreakout: preset.requireBreakout,
        firstDetectionOnly: true,
        monthlyRsiGate: preset.monthlyRsiGate,
      });

      // Full 30-day daily RSI signal frequency scan (firstDetectionOnly: false so every session's frequency is captured)
      const bt30Freq = this.runPositionalBacktest({
        lookbackTradingDays: 30,
        side,
        detectionMode: preset.detectionMode,
        minWeeklyRvol: preset.minWeeklyRvol,
        minWeeklyRturnover: preset.minWeeklyRturnover,
        minWeek1Rvol: preset.minWeek1Rvol,
        minWeek1Rturnover: preset.minWeek1Rturnover,
        minDailyRvol: preset.minDailyRvol,
        ceMinDailyRsi: preset.ceMinDailyRsi,
        peMaxDailyRsi: preset.peMaxDailyRsi,
        requireBreakout: preset.requireBreakout,
        firstDetectionOnly: false,
        monthlyRsiGate: preset.monthlyRsiGate,
      });

      const freqMap = new Map<
        string,
        { ce: number; pe: number; strong: number; rsiSum: number; count: number }
      >();
      for (const d of bt30Freq.detections) {
        const cur = freqMap.get(d.detectedDate) ?? { ce: 0, pe: 0, strong: 0, rsiSum: 0, count: 0 };
        if (d.side === 'CE') cur.ce += 1;
        else cur.pe += 1;
        if ((d.side === 'CE' && d.dailyRsiAtDetect >= 70) || (d.side === 'PE' && d.dailyRsiAtDetect <= 30)) {
          cur.strong += 1;
        }
        cur.rsiSum += d.dailyRsiAtDetect;
        cur.count += 1;
        freqMap.set(d.detectedDate, cur);
      }

      const rsiFrequency30d = last30Dates.map((iso) => {
        const bucket = freqMap.get(iso);
        return {
          date: iso,
          shortDate: fmtShortDate(iso),
          totalSignals: bucket ? bucket.count : 0,
          ceSignals: bucket ? bucket.ce : 0,
          peSignals: bucket ? bucket.pe : 0,
          strongRsiCount: bucket ? bucket.strong : 0,
          avgDailyRsi: bucket && bucket.count > 0 ? Number((bucket.rsiSum / bucket.count).toFixed(1)) : null,
        };
      });

      if (!dateFrom && bt.summary.dateFrom) dateFrom = bt.summary.dateFrom;
      if (!dateTo && bt.summary.dateTo) dateTo = bt.summary.dateTo;

      const agedCount = bt.summary.winCount + bt.summary.lossCount;
      const runnerRatePct =
        agedCount > 0 ? Number(((bt.summary.runnerCount / agedCount) * 100).toFixed(1)) : 0;
      const rewardRiskRatio = Number(
        (bt.summary.avgMfePct / Math.max(0.5, Math.abs(bt.summary.avgMaePct))).toFixed(2)
      );

      // Composite Edge Score (0-100) balancing Win Rate, Avg Peak MFE (option exit move),
      // Reward-to-Risk Ratio (MFE/|MAE|), Runner Rate, and Sample Size reliability
      const sampleConfidence = Math.min(1, agedCount / 12);
      const winPart = Math.min(35, (bt.summary.winRatePct / 100) * 35);
      const mfePart = Math.min(25, (bt.summary.avgMfePct / 8) * 25);
      const rrPart = Math.min(25, (rewardRiskRatio / 3.2) * 25);
      const runnerPart = Math.min(15, (runnerRatePct / 60) * 15);
      const edgeScore =
        agedCount === 0
          ? 0
          : Number(((winPart + mfePart + rrPart + runnerPart) * (0.45 + 0.55 * sampleConfidence)).toFixed(1));

      const topWinners = [...bt.detections]
        .filter((d) => d.daysAgo > 0)
        .sort((a, b) => b.mfePct - a.mfePct)
        .slice(0, 3)
        .map((d) => ({
          symbol: d.symbol,
          side: d.side,
          detectedDate: d.detectedDate,
          mfePct: d.mfePct,
          currentReturnPct: d.currentReturnPct,
        }));

      // Evaluate live F&O universe right now against this preset
      const liveMatchSymbols = liveRows
        .filter((r) => {
          if (side !== 'BOTH' && r.side !== side) return false;
          if (preset.minWeeklyRvol > 0 && (r.weeklyRvol ?? 0) < preset.minWeeklyRvol) return false;
          if (preset.minWeeklyRturnover > 0 && (r.weeklyRturnover ?? 0) < preset.minWeeklyRturnover)
            return false;
          if (preset.minWeek1Rvol > 0 && (r.week1Rvol ?? 0) < preset.minWeek1Rvol) return false;
          if (preset.minWeek1Rturnover > 0 && (r.week1Rturnover ?? 0) < preset.minWeek1Rturnover)
            return false;
          const dRsi = r.mtfRsi['1D']?.rsi14 ?? 50;
          if (r.side === 'CE' && dRsi < preset.ceMinDailyRsi) return false;
          if (r.side === 'PE' && dRsi > preset.peMaxDailyRsi) return false;
          if (preset.requireBreakout && r.positionalBreakoutType === 'NONE') return false;
          if (preset.monthlyRsiGate === 'M2_CROSS_50') {
            const pt = r.monthlyRsi?.rsi2;
            if (!pt) return false;
            const ok =
              r.side === 'CE'
                ? pt.crossedAbove50 || pt.crossedAbove70
                : pt.crossedBelow50 || pt.crossedBelow30;
            if (!ok) return false;
          } else if (preset.monthlyRsiGate === 'M2_ALIGNED_50') {
            const pt = r.monthlyRsi?.rsi2;
            if (!pt) return false;
            if (r.side === 'CE' ? pt.current < 50 : pt.current > 50) return false;
          } else if (preset.monthlyRsiGate === 'M14_ALIGNED_50') {
            const pt = r.monthlyRsi?.rsi14;
            if (!pt) return false;
            if (r.side === 'CE' ? pt.current < 50 : pt.current > 50) return false;
          }
          return true;
        })
        .sort((a, b) => (b.week1Rvol ?? 0) - (a.week1Rvol ?? 0) || b.breakoutScore - a.breakoutScore)
        .map((r) => r.symbol);

      return {
        preset,
        rank: 0,
        edgeScore,
        totalDetections: bt.summary.totalDetections,
        uniqueStocks: bt.summary.uniqueStocksDetected,
        ceCount: bt.summary.ceDetections,
        peCount: bt.summary.peDetections,
        winCount: bt.summary.winCount,
        lossCount: bt.summary.lossCount,
        runnerCount: bt.summary.runnerCount,
        winRatePct: bt.summary.winRatePct,
        runnerRatePct,
        avgReturnPct: bt.summary.avgReturnPct,
        avgMfePct: bt.summary.avgMfePct,
        avgMaePct: bt.summary.avgMaePct,
        rewardRiskRatio,
        topWinners,
        liveMatchSymbols,
        rsiFrequency30d,
      };
    });

    rows.sort((a, b) => {
      if (b.edgeScore !== a.edgeScore) return b.edgeScore - a.edgeScore;
      return b.rewardRiskRatio - a.rewardRiskRatio;
    });
    rows.forEach((r, idx) => {
      r.rank = idx + 1;
    });

    const eligible = rows.filter((r) => r.winCount + r.lossCount >= 3);
    const pool = eligible.length > 0 ? eligible : rows;

    const winner = rows[0] ?? null;
    const bestWinRate = [...pool].sort((a, b) => b.winRatePct - a.winRatePct)[0] ?? null;
    const bestMfe = [...pool].sort((a, b) => b.avgMfePct - a.avgMfePct)[0] ?? null;
    const bestRR = [...pool].sort((a, b) => b.rewardRiskRatio - a.rewardRiskRatio)[0] ?? null;

    const w1Row = rows.find((r) => r.preset.id === 'week1_early_16');
    const w4Row = rows.find((r) => r.preset.id === 'weekly4w_early_15');
    const strict4wRow = rows.find((r) => r.preset.id === 'weekly4w_strict_15');
    const m2Row = rows.find((r) => r.preset.id === 'monthly2_aligned_w1');
    const sniperRow = rows.find((r) => r.preset.id === 'monthly14_trend_dual');

    const insights: StrategyInsightItem[] = [];

    if (winner) {
      insights.push({
        id: 'overall_winner',
        title: 'Top Overall Strategy Right Now',
        verdict: `${winner.preset.name} ranks #1 with ${winner.winRatePct.toFixed(1)}% win rate, +${winner.avgMfePct.toFixed(2)}% avg peak move, and ${winner.rewardRiskRatio.toFixed(2)}x MFE/Drawdown ratio across ${winner.totalDetections} signals.`,
        metricHighlight: `Edge ${winner.edgeScore.toFixed(0)}/100 · ${winner.liveMatchSymbols.length} Live Today`,
        tone: 'emerald',
      });
    }

    if (w1Row && w4Row) {
      const w1Better = w1Row.edgeScore >= w4Row.edgeScore;
      const winDiff = Number((w1Row.winRatePct - w4Row.winRatePct).toFixed(1));
      const mfeDiff = Number((w1Row.avgMfePct - w4Row.avgMfePct).toFixed(2));
      insights.push({
        id: 'week1_vs_4w',
        title: 'Week1 (1 Prev Week) vs Weekly (4W Avg)',
        verdict: w1Better
          ? `Week1 beats 4W Avg on Edge Score (${w1Row.edgeScore.toFixed(1)} vs ${w4Row.edgeScore.toFixed(1)}): Win Rate ${winDiff >= 0 ? '+' : ''}${winDiff}% and Peak MFE ${mfeDiff >= 0 ? '+' : ''}${mfeDiff}%. Comparing against only 1 prior week reacts faster to fresh accumulation.`
          : `4W Weekly Avg leads Week1 slightly (${w4Row.edgeScore.toFixed(1)} vs ${w1Row.edgeScore.toFixed(1)}), while Week1 catches sharper single-week turns (${w1Row.avgMfePct.toFixed(2)}% avg MFE). Combining both (Dual Confluence) filters false spikes.`,
        metricHighlight: `W1 ${w1Row.winRatePct.toFixed(1)}% vs 4W ${w4Row.winRatePct.toFixed(1)}%`,
        tone: 'cyan',
      });
    }

    if (w4Row && strict4wRow) {
      const earlyLeads = w4Row.avgMfePct >= strict4wRow.avgMfePct;
      insights.push({
        id: 'early_vs_strict',
        title: 'Day-1 Early Ignition vs Strict 5D Avg',
        verdict: earlyLeads
          ? `Early Ignition (Day-1) captures +${w4Row.avgMfePct.toFixed(2)}% avg peak move vs +${strict4wRow.avgMfePct.toFixed(2)}% for Strict 5D Avg — entering on breakout day gives significantly more option premium room before resistance.`
          : `Strict 5D Avg delivers tighter confirmation (${strict4wRow.winRatePct.toFixed(1)}% win rate, ${strict4wRow.avgMaePct.toFixed(2)}% DD) vs Early Ignition (${w4Row.winRatePct.toFixed(1)}%), making it safer for multi-day positional holds.`,
        metricHighlight: `Early +${w4Row.avgMfePct.toFixed(1)}% vs Strict +${strict4wRow.avgMfePct.toFixed(1)}%`,
        tone: 'amber',
      });
    }

    if (m2Row || sniperRow) {
      const bestM =
        sniperRow && m2Row
          ? sniperRow.edgeScore >= m2Row.edgeScore
            ? sniperRow
            : m2Row
          : (sniperRow ?? m2Row)!;
      insights.push({
        id: 'monthly_rsi_edge',
        title: 'Monthly RSI Filter Impact (2 & 14 Candles)',
        verdict: `${bestM.preset.name} achieves ${bestM.winRatePct.toFixed(1)}% win rate with ${bestM.avgMaePct.toFixed(2)}% avg drawdown (${bestM.rewardRiskRatio.toFixed(2)}x reward/risk). Aligning trades with Monthly RSI eliminates counter-trend traps.`,
        metricHighlight: `DD ${bestM.avgMaePct.toFixed(2)}% · R/R ${bestM.rewardRiskRatio.toFixed(2)}x`,
        tone: 'purple',
      });
    }

    return {
      runAtIst: new Date(Date.now() + 19800 * 1000).toISOString().slice(11, 19),
      lookbackTradingDays,
      side,
      dateFrom,
      dateTo,
      universeScanned: this.states.size,
      winnerStrategyId: winner?.preset.id ?? null,
      bestWinRateId: bestWinRate?.preset.id ?? null,
      bestMfeId: bestMfe?.preset.id ?? null,
      bestRewardRiskId: bestRR?.preset.id ?? null,
      strategies: rows,
      insights,
    };
  }

  public addDynamicStock(input: {
    symbol: string;
    lotSize?: number;
    tier?: CapTier;
    sector?: string;
    basePrice?: number;
  }): { ok: boolean; message: string; symbol: string } {
    const symbol = input.symbol.trim().toUpperCase().replace(/[^A-Z0-9&-]/g, '');
    if (!symbol) {
      return { ok: false, message: 'Invalid symbol name', symbol: '' };
    }
    const basePrice = Math.max(5, Number(input.basePrice) || 950);
    const lotSize = Math.max(1, Number(input.lotSize) || 500);
    const tier: CapTier = input.tier ?? 'MID';
    const sector = (input.sector || 'INFRA').toUpperCase();

    const meta: FnoStockMeta = {
      symbol,
      lotSize,
      tier,
      sector,
      sectorIndex: SECTOR_TO_IDX[sector] ?? null,
      basePrice,
      strikeStep: inferStrikeStep(basePrice),
      avgDailyTurnoverCr: tier === 'LARGE' ? 600 : tier === 'MID' ? 240 : 120,
      isCustom: true,
    };

    this.initStockState(meta);
    void this.syncSymbolList([symbol], '2y');
    this.recomputeSnapshot();
    return { ok: true, message: `${symbol} added to live F&O universe`, symbol };
  }

  public removeStock(symbol: string): boolean {
    const clean = symbol.toUpperCase();
    if (!this.states.has(clean)) return false;
    this.states.delete(clean);
    this.recomputeSnapshot();
    return true;
  }

  public setControls(opts: {
    isLiveRunning?: boolean;
    specialSessionNaRvol?: boolean;
    markAllAlertsRead?: boolean;
    strictAlertConfig?: Partial<StrictAlertEngineConfig>;
  }): MarketSnapshotResponse {
    if (typeof opts.isLiveRunning === 'boolean') {
      this.isLiveRunning = opts.isLiveRunning;
    }
    if (typeof opts.specialSessionNaRvol === 'boolean') {
      this.specialSessionNaRvol = opts.specialSessionNaRvol;
    }
    if (opts.markAllAlertsRead) {
      this.alerts = this.alerts.map((a) => ({ ...a, read: true }));
    }
    let configChanged = false;
    if (opts.strictAlertConfig) {
      const cfg = opts.strictAlertConfig;
      if (typeof cfg.minRvol === 'number' && Number.isFinite(cfg.minRvol)) {
        this.strictAlertConfig.minRvol = Math.max(0, Math.min(20, Number(cfg.minRvol.toFixed(2))));
        configChanged = true;
      }
      if (typeof cfg.minCashShares === 'number' && Number.isFinite(cfg.minCashShares)) {
        this.strictAlertConfig.minCashShares = Math.max(
          0,
          Math.min(50_000_000, Math.round(cfg.minCashShares))
        );
        configChanged = true;
      }
      if (
        cfg.triggerMode === 'EITHER_OR_BOTH' ||
        cfg.triggerMode === 'BOTH_ONLY' ||
        cfg.triggerMode === 'M5_ONLY' ||
        cfg.triggerMode === 'M1_ONLY'
      ) {
        this.strictAlertConfig.triggerMode = cfg.triggerMode;
        configChanged = true;
      }
    }
    const snap = this.recomputeSnapshot();
    if (configChanged) {
      const nowIst = formatIstTime();
      const realOnly = snap.stocks.filter((s) => s.isLiveSynced);
      this.pushStrictConfluenceAlerts(realOnly.length > 0 ? realOnly : snap.stocks, nowIst, false);
      this.syncSnapshotAlerts();
    }
    // Simulated Burst injection is permanently blocked to protect real NSE price integrity
    return this.lastSnapshot ?? snap;
  }

  private aggregateBars(bars: CandleBar[], bucketSec: number): CandleBar[] {
    const out: CandleBar[] = [];
    const bucketMs = bucketSec * 1000;
    let curBucketStart = -1;
    let cur: CandleBar | null = null;
    for (const b of bars) {
      const bucketStart = this.getNseBucketStart(b.ts, bucketMs);
      if (bucketStart !== curBucketStart || !cur) {
        if (cur) out.push(cur);
        curBucketStart = bucketStart;
        cur = {
          ...b,
          ts: bucketStart,
          time: formatIstTime(new Date(bucketStart)).slice(0, 5),
        };
      } else {
        cur.high = Math.max(cur.high, b.high);
        cur.low = Math.min(cur.low, b.low);
        cur.close = b.close;
        cur.volume += b.volume;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  public async refreshSingleStockLive(symbol: string): Promise<boolean> {
    const clean = symbol.toUpperCase();
    const st = this.states.get(clean);
    if (!st) return false;

    const nowMs = Date.now();
    const prevSync = this.lastSingleStockSyncMs.get(clean) ?? 0;
    if (nowMs - prevSync < 4000) return false;
    this.lastSingleStockSyncMs.set(clean, nowMs);

    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        `${clean}.NS`
      )}?range=5d&interval=1m&includePrePost=true`;
      const resp = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      clearTimeout(timer);
      if (!resp.ok) return false;

      const json = (await resp.json()) as {
        chart?: {
          result?: Array<{
            meta?: {
              regularMarketPrice?: number;
              regularMarketDayHigh?: number;
              regularMarketDayLow?: number;
              regularMarketVolume?: number;
              regularMarketTime?: number;
            };
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
                volume?: Array<number | null>;
              }>;
            };
          }>;
        };
      };
      const res = json?.chart?.result?.[0];
      const ts = res?.timestamp ?? [];
      const q = res?.indicators?.quote?.[0];
      if (!q || ts.length < 5) return false;

      const real1m: CandleBar[] = [];
      for (let k = 0; k < ts.length; k++) {
        const o = q.open?.[k];
        const h = q.high?.[k];
        const l = q.low?.[k];
        const c = q.close?.[k];
        const v = q.volume?.[k];
        if (o == null || h == null || l == null || c == null) continue;
        real1m.push({
          time: formatIstTime(new Date(ts[k] * 1000)).slice(0, 5),
          ts: ts[k] * 1000,
          open: Number(o.toFixed(2)),
          high: Number(h.toFixed(2)),
          low: Number(l.toFixed(2)),
          close: Number(c.toFixed(2)),
          volume: Math.max(0, Math.round(v ?? 0)),
        });
      }
      if (real1m.length < 5) return false;

      const latestPrice = Number(
        (res?.meta?.regularMarketPrice ?? real1m[real1m.length - 1].close).toFixed(2)
      );
      const latestBarTs =
        res?.meta?.regularMarketTime != null
          ? res.meta.regularMarketTime * 1000
          : real1m[real1m.length - 1].ts;

      // Ensure the final 1m candle reflects the exact latest LTP while preserving full 2-day 09:15+ history
      this.upsertLiveCandle(real1m, 60_000, latestPrice, 0, latestBarTs, true, 1200);

      st.bars1m = real1m.slice(-780);
      const real5m = this.aggregateBars(real1m, 300);
      const real15m = this.aggregateBars(real1m, 900);
      const real1h = this.aggregateBars(real1m, 3600);
      if (real5m.length >= 10) {
        st.bars5m = real5m.slice(-375);
        st.hasRealIntradayBars = true;
      }
      if (real15m.length >= 10) st.bars15m = real15m.slice(-200);
      if (real1h.length >= 4) {
        const cutoffTs = real1h[0].ts;
        const older1h = st.hourlyBars.filter((b) => b.ts < cutoffTs);
        st.hourlyBars = [...older1h, ...real1h].slice(-180);
      }
      if (st.dailyBars.length >= 15) {
        const { darkLevels, lightLevels, zglOverlayLevels } = computeDarkAndLightLevels(
          st.dailyBars,
          st.hourlyBars,
          st.bars15m
        );
        st.darkLevels = darkLevels;
        st.lightLevels = lightLevels;
        st.zglLevels = zglOverlayLevels;
      }

      st.ltp = latestPrice;
      if (res?.meta?.regularMarketDayHigh != null) {
        st.dayHigh = Number(Math.max(latestPrice, res.meta.regularMarketDayHigh).toFixed(2));
      } else {
        st.dayHigh = Number(Math.max(st.dayHigh, latestPrice).toFixed(2));
      }
      if (res?.meta?.regularMarketDayLow != null) {
        st.dayLow = Number(Math.min(latestPrice, res.meta.regularMarketDayLow).toFixed(2));
      } else {
        st.dayLow = Number(Math.min(st.dayLow, latestPrice).toFixed(2));
      }
      if (res?.meta?.regularMarketVolume != null && res.meta.regularMarketVolume > 0) {
        st.cashShares = res.meta.regularMarketVolume;
      }
      const todayIso = new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10);
      const lastBarDate = new Date(latestBarTs + 19800 * 1000).toISOString().slice(0, 10);
      const expectedFrac = this.computeExpectedIntradayVolFraction(lastBarDate === todayIso);
      st.avgSharesSameMin20d = Math.max(4000, Math.round(st.avgShares200d * expectedFrac));
      this.recordRvolSample(st);
      st.side = st.ltp >= st.prevClose ? 'CE' : 'PE';
      st.lastTickIst = formatIstTime();
      st.isLiveSynced = true;
      this.applyDynamicLevelGuyRoom(st, st.lastTickIst);
      this.recomputeSnapshot();
      return true;
    } catch {
      return false;
    }
  }

  private async runConcurrencyPool<T>(
    items: T[],
    concurrency: number,
    worker: (item: T) => Promise<void>
  ): Promise<void> {
    if (items.length === 0) return;
    let cursor = 0;
    const workerCount = Math.max(1, Math.min(concurrency, items.length));
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (cursor < items.length) {
          const idx = cursor++;
          await worker(items[idx]);
        }
      })
    );
  }

  private async syncIntraday15mBars(symbols: string[], incrementalOnly = false): Promise<void> {
    const concurrency = incrementalOnly ? 24 : 28;
    const timeoutMs = incrementalOnly ? 3200 : 4500;
    await this.runConcurrencyPool(symbols, concurrency, async (sym) => {
      const st = this.states.get(sym);
      if (!st) return;
      try {
        const fetchChart = async (range: string, interval: string): Promise<CandleBar[]> => {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), timeoutMs);
          const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
            `${sym}.NS`
          )}?range=${range}&interval=${interval}&includePrePost=true`;
          const resp = await fetch(url, {
            signal: ctrl.signal,
            headers: { 'User-Agent': 'Mozilla/5.0' },
          });
          clearTimeout(timer);
          if (!resp.ok) return [];
          const json = (await resp.json()) as {
            chart?: {
              result?: Array<{
                timestamp?: number[];
                indicators?: {
                  quote?: Array<{
                    open?: Array<number | null>;
                    high?: Array<number | null>;
                    low?: Array<number | null>;
                    close?: Array<number | null>;
                    volume?: Array<number | null>;
                  }>;
                };
              }>;
            };
          };
          const res = json?.chart?.result?.[0];
          const ts = res?.timestamp ?? [];
          const q = res?.indicators?.quote?.[0];
          if (!q || ts.length < 5) return [];
          const out: CandleBar[] = [];
          for (let k = 0; k < ts.length; k++) {
            const o = q.open?.[k];
            const h = q.high?.[k];
            const l = q.low?.[k];
            const c = q.close?.[k];
            const v = q.volume?.[k];
            if (o == null || h == null || l == null || c == null) continue;
            out.push({
              time: formatIstTime(new Date(ts[k] * 1000)).slice(0, 5),
              ts: ts[k] * 1000,
              open: Number(o.toFixed(2)),
              high: Number(h.toFixed(2)),
              low: Number(l.toFixed(2)),
              close: Number(c.toFixed(2)),
              volume: Math.max(0, Math.round(v ?? 0)),
            });
          }
          return out;
        };

        if (incrementalOnly) {
          // Fast live refresh: single lightweight 2d/1m call updates 1m, 5m, 15m, and latest 1h bars
          const real1m = await fetchChart('2d', '1m');
          if (real1m.length >= 10) {
            const cutoff1m = real1m[0].ts;
            st.bars1m = [...st.bars1m.filter((b) => b.ts < cutoff1m), ...real1m].slice(-780);
            const real5m = this.aggregateBars(st.bars1m, 300);
            const real15m = this.aggregateBars(st.bars1m, 900);
            const recent1h = this.aggregateBars(st.bars1m, 3600);
            if (real5m.length >= 10) {
              st.bars5m = real5m.slice(-375);
              st.hasRealIntradayBars = true;
            }
            if (real15m.length >= 10) st.bars15m = real15m.slice(-200);
            if (recent1h.length >= 2) {
              const cutoff1h = recent1h[0].ts;
              st.hourlyBars = [
                ...st.hourlyBars.filter((b) => b.ts < cutoff1h),
                ...recent1h,
              ].slice(-180);
            }
          }
          return;
        }

        const [real1m, real60m] = await Promise.all([
          fetchChart('5d', '1m'),
          fetchChart('1mo', '60m'),
        ]);
        if (real1m.length >= 25) {
          st.bars1m = real1m.slice(-780);
          const real5m = this.aggregateBars(real1m, 300);
          const real15m = this.aggregateBars(real1m, 900);
          const recent1h = this.aggregateBars(real1m, 3600);
          if (real5m.length >= 20) {
            st.bars5m = real5m.slice(-375);
            st.hasRealIntradayBars = true;
          }
          if (real15m.length >= 20) st.bars15m = real15m.slice(-200);
          if (real60m.length >= 20) {
            const cutoffTs = recent1h.length > 0 ? recent1h[0].ts : Number.MAX_SAFE_INTEGER;
            const merged1h = [...real60m.filter((b) => b.ts < cutoffTs), ...recent1h];
            st.hourlyBars = merged1h.slice(-180);
          } else if (recent1h.length >= 8) {
            st.hourlyBars = recent1h;
          }
          if (st.dailyBars.length >= 15) {
            const { darkLevels, lightLevels, zglOverlayLevels } = computeDarkAndLightLevels(
              st.dailyBars,
              st.hourlyBars,
              st.bars15m
            );
            st.darkLevels = darkLevels;
            st.lightLevels = lightLevels;
            st.zglLevels = zglOverlayLevels;
          }
          return;
        }

        if (real60m.length >= 20) {
          st.hourlyBars = real60m.slice(-180);
          st.hasRealIntradayBars = true;
        }
        const real15m = await fetchChart('5d', '15m');
        if (real15m.length >= 20) {
          st.bars15m = real15m;
          st.hasRealIntradayBars = true;
          if (real60m.length < 20) {
            const real1h = this.aggregateBars(real15m, 3600);
            if (real1h.length >= 8) st.hourlyBars = real1h;
          }
        }
        if (st.dailyBars.length >= 15) {
          const { darkLevels, lightLevels, zglOverlayLevels } = computeDarkAndLightLevels(
            st.dailyBars,
            st.hourlyBars,
            st.bars15m
          );
          st.darkLevels = darkLevels;
          st.lightLevels = lightLevels;
          st.zglLevels = zglOverlayLevels;
        }
      } catch {
        // Keep existing intraday bars if request fails
      }
    });
  }

  private async syncSymbolList(
    symbols: string[],
    range: '5d' | '3mo' | '1y' | '2y'
  ): Promise<number> {
    let updated = 0;
    const concurrency = range === '5d' ? 36 : 32;
    const timeoutMs = range === '5d' ? 3000 : 4000;
    const nowLabel = formatIstTime();
    const todayIso = new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10);

    await this.runConcurrencyPool(symbols, concurrency, async (sym) => {
      const st = this.states.get(sym);
      if (!st) return;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          `${sym}.NS`
        )}?range=${range}&interval=1d&includePrePost=true`;
        const resp = await fetch(url, {
          signal: controller.signal,
          headers: { 'User-Agent': 'Mozilla/5.0' },
        });
        clearTimeout(timer);
        if (!resp.ok) return;
        const json = (await resp.json()) as {
          chart?: {
            result?: Array<{
              meta?: {
                regularMarketPrice?: number;
                regularMarketDayHigh?: number;
                regularMarketDayLow?: number;
                regularMarketVolume?: number;
                regularMarketTime?: number;
                chartPreviousClose?: number;
              };
              timestamp?: number[];
              indicators?: {
                quote?: Array<{
                  open?: Array<number | null>;
                  high?: Array<number | null>;
                  low?: Array<number | null>;
                  close?: Array<number | null>;
                  volume?: Array<number | null>;
                }>;
              };
            }>;
          };
        };
        const res = json?.chart?.result?.[0];
        if (!res || !res.meta) return;

        const ts = res.timestamp ?? [];
        const q = res.indicators?.quote?.[0];
        if (!q || ts.length < 2) return;

        const parsedBars: CandleBar[] = [];
        let rawQuoteSessionOpen: number | null = null;
        const quoteSessionDate =
          res.meta.regularMarketTime != null && Number.isFinite(res.meta.regularMarketTime)
            ? new Date(res.meta.regularMarketTime * 1000 + 19800 * 1000).toISOString().slice(0, 10)
            : todayIso;

        for (let k = 0; k < ts.length; k++) {
          const istDate = new Date(ts[k] * 1000 + 19800 * 1000).toISOString().slice(0, 10);
          const o = q.open?.[k];
          const h = q.high?.[k];
          const l = q.low?.[k];
          const c = q.close?.[k];
          const v = q.volume?.[k];
          if (istDate === quoteSessionDate && o != null && Number.isFinite(o) && o > 0) {
            rawQuoteSessionOpen = Number(o.toFixed(2));
          }
          if (o == null || h == null || l == null || c == null) continue;
          parsedBars.push({
            time: istDate.slice(5),
            ts: ts[k] * 1000,
            open: Number(o.toFixed(2)),
            high: Number(h.toFixed(2)),
            low: Number(l.toFixed(2)),
            close: Number(c.toFixed(2)),
            volume: Math.max(0, Math.round(v ?? 0)),
          });
        }

        if (parsedBars.length < 2) return;

        const lastBar = parsedBars[parsedBars.length - 1];
        const lastBarIstDate = new Date(lastBar.ts + 19800 * 1000).toISOString().slice(0, 10);
        // Compare against quoteSessionDate (regularMarketTime's IST date), NOT calendar todayIso!
        // This guarantees that after midnight IST, on weekends/holidays, and post-close,
        // the latest trading session bar is NOT mistakenly used as prevClose (which zeroed out 160+ stocks).
        const isQuoteSessionBar = lastBarIstDate === quoteSessionDate;
        const isLiveCalendarToday = quoteSessionDate === todayIso;
        const completedBars = isQuoteSessionBar ? parsedBars.slice(0, -1) : parsedBars;
        const prevDayBar = completedBars[completedBars.length - 1] ?? parsedBars[0];

        const prevClose = prevDayBar.close;
        const ySide: Side = prevDayBar.close >= prevDayBar.open ? 'CE' : 'PE';

        const regPrice = Number((res.meta.regularMarketPrice ?? prevClose).toFixed(2));
        const todayOpenRaw = isQuoteSessionBar
          ? lastBar.open
          : rawQuoteSessionOpen !== null
          ? rawQuoteSessionOpen
          : regPrice;
        const liveLtp =
          isLiveCalendarToday && isQuoteSessionBar && Math.abs(regPrice - prevClose) < 0.05 && todayOpenRaw > 0
            ? todayOpenRaw
            : regPrice;
        const openPrice = todayOpenRaw > 0 ? todayOpenRaw : liveLtp;
        const dayHigh = Number(
          Math.max(
            liveLtp,
            openPrice,
            res.meta.regularMarketDayHigh ?? (isQuoteSessionBar ? lastBar.high : liveLtp)
          ).toFixed(2)
        );
        const dayLow = Number(
          Math.min(
            liveLtp,
            openPrice,
            res.meta.regularMarketDayLow ?? (isQuoteSessionBar ? lastBar.low : liveLtp)
          ).toFixed(2)
        );

        const vols = completedBars.map((b) => b.volume).filter((v) => v > 0);
        const avgDailyVol =
          vols.length > 0
            ? Math.round(vols.reduce((a, b) => a + b, 0) / vols.length)
            : st.avgShares200d;

        const prevOpenPrice = st.openPrice;
        const priceChangedSignificantly = Math.abs(st.ltp - liveLtp) / Math.max(1, st.ltp) > 0.15;
        st.meta.basePrice = liveLtp;
        st.meta.strikeStep = inferStrikeStep(liveLtp);
        st.prevClose = prevClose;
        st.openPrice = openPrice;
        st.ltp = liveLtp;
        st.dayHigh = dayHigh;
        st.dayLow = dayLow;
        st.ySide = ySide;
        st.side = liveLtp >= prevClose ? 'CE' : 'PE';
        const prevCashShares = st.isLiveSynced ? st.cashShares : 0;
        st.avgShares200d = Math.max(10000, avgDailyVol);
        const expectedFrac = this.computeExpectedIntradayVolFraction(isLiveCalendarToday);
        st.avgSharesSameMin20d = Math.max(4000, Math.round(avgDailyVol * expectedFrac));

        const liveVol = res.meta.regularMarketVolume ?? (isQuoteSessionBar ? lastBar.volume : 0);
        if (liveVol > 0 && (!isLiveCalendarToday || liveVol !== prevDayBar.volume)) {
          st.cashShares = liveVol;
        } else {
          st.cashShares = Math.round(avgDailyVol * 0.04);
        }
        const volDelta =
          prevCashShares > 0 && st.cashShares > prevCashShares
            ? st.cashShares - prevCashShares
            : 0;
        st.lastPollVolDelta = volDelta;
        this.recordRvolSample(st);

        if (
          (range === '2y' ||
            ((range === '1y' || range === '3mo') &&
              completedBars.length >= st.dailyBars.length)) &&
          completedBars.length >= 15
        ) {
          st.dailyBars = completedBars;
          const { darkLevels, lightLevels, zglOverlayLevels } = computeDarkAndLightLevels(
            completedBars,
            st.hourlyBars,
            st.bars15m
          );
          st.darkLevels = darkLevels;
          st.lightLevels = lightLevels;
          st.zglLevels = zglOverlayLevels;
        }

        const expectedStep = inferStrikeStep(liveLtp);
        const expectedStrike = Math.round(liveLtp / expectedStep) * expectedStep;
        const needsOptionRebuild =
          !st.isLiveSynced ||
          priceChangedSignificantly ||
          Math.abs(prevOpenPrice - openPrice) > 0.01 ||
          st.option.side !== st.side ||
          st.option.strike !== expectedStrike;

        if (priceChangedSignificantly) {
          st.bars5m = this.generateHistoricalBars(
            48,
            liveLtp,
            0.0025,
            0,
            Math.max(1000, avgDailyVol / 75),
            st.rng,
            '5m'
          );
        } else {
          const nowTickMs = Date.now();
          this.upsertLiveCandle(st.bars1m, 60_000, liveLtp, volDelta, nowTickMs, true, 780);
          this.upsertLiveCandle(st.bars5m, 300_000, liveLtp, volDelta, nowTickMs, true, 375);
          this.upsertLiveCandle(st.bars15m, 900_000, liveLtp, volDelta, nowTickMs, true, 200);
          this.upsertLiveCandle(st.hourlyBars, 3_600_000, liveLtp, volDelta, nowTickMs, true, 180);
        }

        if (needsOptionRebuild) {
          const gapPctNow = ((liveLtp - prevClose) / Math.max(0.01, prevClose)) * 100;
          st.option = this.buildOptionSnapshot(
            st.meta,
            openPrice,
            liveLtp,
            st.side,
            gapPctNow,
            1.2,
            st.rng,
            st.dailyBars
          );
        }

        this.applyDynamicLevelGuyRoom(st, nowLabel);

        st.isLiveSynced = true;
        st.lastTickIst = nowLabel;
        updated++;
      } catch {
        // Keep existing state
      }
    });

    return updated;
  }

  public async syncLiveNseBatchQuotes(
    fullRefresh = true,
    onProgressSnapshot?: (snap: MarketSnapshotResponse) => void
  ): Promise<{
    updatedCount: number;
    mode: 'SIMULATED_NSE_FEED' | 'LIVE_HYBRID_NSE';
    note: string;
  }> {
    if (this.isSyncing) {
      return {
        updatedCount: 0,
        mode: this.dataSourceMode,
        note: 'Full NSE sync already in progress.',
      };
    }
    this.isSyncing = true;
    try {
      const symbols = Array.from(this.states.keys());
      const symSet = new Set(symbols);

      // Start NSE OI/Delivery archive fetch in background on fullRefresh so it never blocks fast live quote detection
      const archivesPromise = fullRefresh
        ? fetchLast6DaysNseArchives(symSet)
            .then((archives) => {
              this.oiDaysLoaded = archives.oiDaysLoaded;
              this.deliveryDaysLoaded = archives.deliveryDaysLoaded;
              for (const [sym, oiList] of archives.oiBySymbol.entries()) {
                const st = this.states.get(sym);
                if (st && oiList.length >= 2) st.oiHistory = oiList;
              }
              for (const [sym, delivList] of archives.deliveryBySymbol.entries()) {
                const st = this.states.get(sym);
                if (st && delivList.length >= 2) st.deliveryHistory = delivList;
              }
              if (this.dataSourceMode === 'LIVE_HYBRID_NSE') {
                const updatedSnap = this.recomputeSnapshot();
                onProgressSnapshot?.(updatedSnap);
              }
            })
            .catch(() => {
              // Archive endpoints can occasionally timeout; keep existing history
            })
        : Promise.resolve();

      const updated = await this.syncSymbolList(symbols, fullRefresh ? '2y' : '5d');

      if (updated > 0) {
        this.lastRealUpdateMs = Date.now();
        this.lastRealUpdateIst = formatIstTime();
        this.dataSourceMode = 'LIVE_HYBRID_NSE';
        if (fullRefresh && !this.initialPositionalSeedDone) {
          this.positionalDetectionRegistry.clear();
          this.loadPositionalDetectionsFromDisk();
        }
        const snap = this.recomputeSnapshot();
        if (fullRefresh) {
          this.lastFullRefreshIst = formatIstTime();
          this.alerts = [];
          this.alertDedupe.clear();
          this.strictAlignedActiveKeys.clear();
          this.seedInitialBreakoutAlerts();
          // Broadcast live quotes & GOLD detections immediately (~3-5s) before intraday chart backfill completes
          onProgressSnapshot?.(snap);
        } else {
          this.evaluateLiveAlerts(snap.stocks, formatIstTime());
        }

        // Non-blocking intraday candle hydration: prioritize top movers first so 1m/5m/1h RSI & streaks detect fast
        if (!this.isIntradayHydrating) {
          this.isIntradayHydrating = true;
          const rankedMovers = Array.from(this.states.values())
            .map((st) => {
              const relVolJump = st.lastPollVolDelta / Math.max(1000, st.avgSharesSameMin20d);
              const pctMove = Math.abs(
                ((st.ltp - st.prevClose) / Math.max(1, st.prevClose)) * 100
              );
              const rvolNow = st.cashShares / Math.max(1, st.avgSharesSameMin20d);
              return {
                symbol: st.meta.symbol,
                priorityScore: relVolJump * 40 + pctMove * 3.0 + Math.min(8, rvolNow),
              };
            })
            .sort((a, b) => b.priorityScore - a.priorityScore)
            .map((x) => x.symbol);

          if (fullRefresh) {
            const wave1 = rankedMovers.slice(0, 40);
            const wave2 = rankedMovers.slice(40);
            void (async () => {
              try {
                await this.syncIntraday15mBars(wave1, false);
                const snapWave1 = this.recomputeSnapshot();
                this.evaluateLiveAlerts(snapWave1.stocks, formatIstTime());
                onProgressSnapshot?.(snapWave1);

                await this.syncIntraday15mBars(wave2, false);
                await archivesPromise;
                const snapWave2 = this.recomputeSnapshot();
                this.evaluateLiveAlerts(snapWave2.stocks, formatIstTime());
                onProgressSnapshot?.(snapWave2);
              } finally {
                this.isIntradayHydrating = false;
              }
            })();
          } else {
            this.pollCycleCount++;
            const topActive = rankedMovers.slice(0, 24);
            void (async () => {
              try {
                await this.syncIntraday15mBars(topActive, true);
                const snapAfterBars = this.recomputeSnapshot();
                this.evaluateLiveAlerts(snapAfterBars.stocks, formatIstTime());
                onProgressSnapshot?.(snapAfterBars);
              } finally {
                this.isIntradayHydrating = false;
              }
            })();
          }
        }

        return {
          updatedCount: updated,
          mode: 'LIVE_HYBRID_NSE',
          note: `Refreshed ${updated}/${symbols.length} NSE quotes (intraday MTF & archives hydrating in background).`,
        };
      }
      return {
        updatedCount: 0,
        mode: this.dataSourceMode,
        note: 'Live NSE endpoint unreachable; continuing real-time simulation.',
      };
    } finally {
      this.isSyncing = false;
    }
  }

  public getBreakoutHorizonWorkspace(): BreakoutHorizonResponse {
    const snap = this.getSnapshot();
    const rowBySymbol = new Map<string, StockAnalyticsRow>();
    for (const r of snap.stocks) {
      rowBySymbol.set(r.symbol, r);
    }
    const hasReal = (snap.realPriceCount ?? 0) > 0;
    const toIstDateIso = (tsMs: number) =>
      new Date(tsMs + 19800 * 1000).toISOString().slice(0, 10);

    const rows: BreakoutHorizonRow[] = [];
    let historySum = 0;
    let maxHistoryDays = 0;

    for (const st of this.states.values()) {
      if (hasReal && !st.isLiveSynced) continue;
      const snapRow = rowBySymbol.get(st.meta.symbol);
      if (!snapRow) continue;

      const bars = st.dailyBars;
      const n = bars.length;
      if (n < 5) continue;

      historySum += n;
      if (n > maxHistoryDays) maxHistoryDays = n;

      const ltp = st.ltp;
      const dayHigh = Math.max(st.dayHigh, ltp);
      const dayLow = Math.min(st.dayLow, ltp);

      // Walk backwards through ALL completed prior trading days (~500 days / 2Y)
      let ceBreakoutDays = 0;
      let ceLastHigherDateIso: string | null = null;
      let ceLastHigherPrice: number | null = null;
      let ceBrokenHigh: number | null = null;
      for (let i = n - 1; i >= 0; i--) {
        if (ltp > bars[i].high) {
          ceBreakoutDays++;
          if (ceBrokenHigh === null || bars[i].high > ceBrokenHigh) {
            ceBrokenHigh = bars[i].high;
          }
        } else {
          ceLastHigherDateIso = toIstDateIso(bars[i].ts);
          ceLastHigherPrice = Number(bars[i].high.toFixed(2));
          break;
        }
      }

      let ceIntradayPeakDays = 0;
      for (let i = n - 1; i >= 0; i--) {
        if (dayHigh > bars[i].high) {
          ceIntradayPeakDays++;
        } else {
          break;
        }
      }

      let peBreakoutDays = 0;
      let peLastLowerDateIso: string | null = null;
      let peLastLowerPrice: number | null = null;
      let peBrokenLow: number | null = null;
      for (let i = n - 1; i >= 0; i--) {
        if (ltp < bars[i].low) {
          peBreakoutDays++;
          if (peBrokenLow === null || bars[i].low < peBrokenLow) {
            peBrokenLow = bars[i].low;
          }
        } else {
          peLastLowerDateIso = toIstDateIso(bars[i].ts);
          peLastLowerPrice = Number(bars[i].low.toFixed(2));
          break;
        }
      }

      let peIntradayPeakDays = 0;
      for (let i = n - 1; i >= 0; i--) {
        if (dayLow < bars[i].low) {
          peIntradayPeakDays++;
        } else {
          break;
        }
      }

      // Multi-horizon checkpoints from prior completed trading sessions
      const rangeExtreme = (lookback: number): { high: number | null; low: number | null } => {
        if (n < Math.min(lookback, 10)) return { high: null, low: null };
        const slice = bars.slice(-lookback);
        if (slice.length === 0) return { high: null, low: null };
        let hi = -Infinity;
        let lo = Infinity;
        for (const b of slice) {
          if (b.high > hi) hi = b.high;
          if (b.low < lo) lo = b.low;
        }
        return {
          high: Number(hi.toFixed(2)),
          low: Number(lo.toFixed(2)),
        };
      };

      const r20 = rangeExtreme(20);
      const r42 = n >= 40 ? rangeExtreme(42) : { high: null, low: null };
      const r63 = n >= 60 ? rangeExtreme(63) : { high: null, low: null };
      const r126 = n >= 120 ? rangeExtreme(126) : { high: null, low: null };

      // 52-Week (252 trading days) High & Low with exact dates
      const bars52w = bars.slice(-252);
      let prior52wHigh = -Infinity;
      let prior52wLow = Infinity;
      let high52wDateIso: string | null = null;
      let low52wDateIso: string | null = null;
      for (const b of bars52w) {
        if (b.high > prior52wHigh) {
          prior52wHigh = b.high;
          high52wDateIso = toIstDateIso(b.ts);
        }
        if (b.low < prior52wLow) {
          prior52wLow = b.low;
          low52wDateIso = toIstDateIso(b.ts);
        }
      }
      prior52wHigh = Number(prior52wHigh.toFixed(2));
      prior52wLow = Number(prior52wLow.toFixed(2));
      const high52w = Number(Math.max(prior52wHigh, dayHigh).toFixed(2));
      const low52w = Number(Math.min(prior52wLow, dayLow).toFixed(2));

      const distTo52wHighPct = Number(
        (((ltp - prior52wHigh) / Math.max(0.01, prior52wHigh)) * 100).toFixed(2)
      );
      const distTo52wLowPct = Number(
        (((ltp - prior52wLow) / Math.max(0.01, prior52wLow)) * 100).toFixed(2)
      );
      const range52wPosPct = Number(
        (high52w > low52w
          ? Math.max(0, Math.min(100, ((ltp - low52w) / (high52w - low52w)) * 100))
          : 50
        ).toFixed(1)
      );

      const hasFullYear = bars52w.length >= 200;
      const isNew52wHigh = ltp > prior52wHigh && hasFullYear;
      const isNew52wLow = ltp < prior52wLow && hasFullYear;
      const touched52wHighToday = dayHigh > prior52wHigh && hasFullYear;
      const touched52wLowToday = dayLow < prior52wLow && hasFullYear;
      const isNear52wHigh = !isNew52wHigh && distTo52wHighPct >= -3.0 && distTo52wHighPct <= 0;
      const isNear52wLow = !isNew52wLow && distTo52wLowPct <= 3.0 && distTo52wLowPct >= 0;
      const isAllHistoryHigh = ceBreakoutDays >= n && n >= 20;
      const isAllHistoryLow = peBreakoutDays >= n && n >= 20;

      // Determine active breakout side
      let side: Side = snapRow.side;
      if (ceBreakoutDays > 0 && ceBreakoutDays >= peBreakoutDays) {
        side = 'CE';
      } else if (peBreakoutDays > 0) {
        side = 'PE';
      } else if (isNear52wHigh && !isNear52wLow) {
        side = 'CE';
      } else if (isNear52wLow && !isNear52wHigh) {
        side = 'PE';
      } else if (ceIntradayPeakDays > 0 && ceIntradayPeakDays >= peIntradayPeakDays) {
        side = 'CE';
      } else if (peIntradayPeakDays > 0) {
        side = 'PE';
      }

      const breakoutDays = side === 'CE' ? ceBreakoutDays : peBreakoutDays;
      const intradayPeakBreakoutDays = side === 'CE' ? ceIntradayPeakDays : peIntradayPeakDays;
      const brokenLevelPrice =
        side === 'CE'
          ? ceBrokenHigh !== null
            ? Number(ceBrokenHigh.toFixed(2))
            : null
          : peBrokenLow !== null
          ? Number(peBrokenLow.toFixed(2))
          : null;
      const pctBeyondBrokenLevel =
        brokenLevelPrice !== null && brokenLevelPrice > 0
          ? Number(
              (side === 'CE'
                ? ((ltp - brokenLevelPrice) / brokenLevelPrice) * 100
                : ((brokenLevelPrice - ltp) / brokenLevelPrice) * 100
              ).toFixed(2)
            )
          : null;
      const lastHigherOrLowerDateIso = side === 'CE' ? ceLastHigherDateIso : peLastLowerDateIso;
      const lastHigherOrLowerPrice = side === 'CE' ? ceLastHigherPrice : peLastLowerPrice;
      const breakoutMonthsApprox = Number((breakoutDays / 21).toFixed(1));

      let breakoutSpanLabel = 'Inside Range';
      if (side === 'CE' && isAllHistoryHigh) {
        breakoutSpanLabel = n >= 450 ? `2Y High (${n}D)` : n >= 245 ? `52W+ High (${n}D)` : `All-Hist High (${n}D)`;
      } else if (side === 'PE' && isAllHistoryLow) {
        breakoutSpanLabel = n >= 450 ? `2Y Low (${n}D)` : n >= 245 ? `52W+ Low (${n}D)` : `All-Hist Low (${n}D)`;
      } else if (breakoutDays >= 252) {
        breakoutSpanLabel = `52W+ (${breakoutDays}D)`;
      } else if (breakoutDays >= 126) {
        breakoutSpanLabel = `${breakoutMonthsApprox.toFixed(1)}M (${breakoutDays}D)`;
      } else if (breakoutDays >= 63) {
        breakoutSpanLabel = `${breakoutMonthsApprox.toFixed(1)}M (${breakoutDays}D)`;
      } else if (breakoutDays >= 42) {
        breakoutSpanLabel = `${breakoutMonthsApprox.toFixed(1)}M (${breakoutDays}D)`;
      } else if (breakoutDays >= 20) {
        breakoutSpanLabel = `1M+ (${breakoutDays}D)`;
      } else if (breakoutDays >= 5) {
        breakoutSpanLabel = `${breakoutDays}D`;
      } else if (breakoutDays > 0) {
        breakoutSpanLabel = `${breakoutDays}D`;
      } else if (isNear52wHigh) {
        breakoutSpanLabel = `Near 52W H (${distTo52wHighPct.toFixed(1)}%)`;
      } else if (isNear52wLow) {
        breakoutSpanLabel = `Near 52W L (+${distTo52wLowPct.toFixed(1)}%)`;
      } else if (intradayPeakBreakoutDays >= 20) {
        breakoutSpanLabel = `Retest (Peak ${intradayPeakBreakoutDays}D)`;
      }

      let horizonBucket: BreakoutHorizonBucket = 'NONE';
      if (isNew52wHigh || isNew52wLow || breakoutDays >= 252) {
        horizonBucket = '52W_BREAK';
      } else if (breakoutDays >= 126) {
        horizonBucket = '6M_BREAK';
      } else if (breakoutDays >= 63) {
        horizonBucket = '3M_BREAK';
      } else if (breakoutDays >= 42) {
        horizonBucket = '2M_BREAK';
      } else if (breakoutDays >= 20) {
        horizonBucket = '1M_BREAK';
      } else if (isNear52wHigh || isNear52wLow) {
        horizonBucket = 'NEAR_52W';
      } else if (breakoutDays >= 5) {
        horizonBucket = 'SHORT_TERM';
      }

      const broke20d = breakoutDays >= 20;
      const broke42d = breakoutDays >= 42;
      const broke63d = breakoutDays >= 63;
      const broke126d = breakoutDays >= 126;
      const broke252d = isNew52wHigh || isNew52wLow || breakoutDays >= 252;

      const turnoverCr = Number(((st.cashShares * st.ltp) / 1e7).toFixed(2));
      const est1Lot3PctRs = Math.round(st.ltp * 0.03 * 0.55 * st.meta.lotSize);

      rows.push({
        symbol: st.meta.symbol,
        sector: st.meta.sector,
        sectorIndex: snapRow.sectorIndex ?? undefined,
        tier: st.meta.tier,
        side,
        liveDaySide: snapRow.side,
        ltp: Number(ltp.toFixed(2)),
        prevClose: Number(st.prevClose.toFixed(2)),
        dayHigh: Number(dayHigh.toFixed(2)),
        dayLow: Number(dayLow.toFixed(2)),
        liveChangePct: snapRow.liveChangePct,
        gapPct: snapRow.gapPct,
        rvolTm20: snapRow.rvolTm20,
        turnoverCr,
        cashShares: st.cashShares,
        rsi6Daily: snapRow.strictConfluence?.rsi6Daily ?? snapRow.mtfRsi['1D']?.rsi14 ?? null,
        rsi5_1hOpt:
          side === 'CE'
            ? snapRow.strictConfluence?.rsi10_1hOptCe ?? null
            : snapRow.strictConfluence?.rsi10_1hOptPe ?? null,
        lotSize: st.meta.lotSize,
        optionSymbol: snapRow.option.optionSymbol,
        optionStrike: snapRow.option.strike,
        optionSide: snapRow.option.side,
        optionLtp: snapRow.option.ltp,
        est1Lot3PctRs,
        priority: snapRow.priority,
        positionalTier: snapRow.positionalPriority?.tier ?? null,
        candleStreak5m: (() => {
          const sc = snapRow.strictConfluence;
          const liveMax = Math.max(sc?.m5CandlesGt70Of8 ?? 0, sc?.m5CandlesLt30Of8 ?? 0);
          return liveMax >= 6 ? liveMax : sc?.m5StreakPeakCount ?? 0;
        })(),
        historyDaysAvailable: n,
        breakoutDays,
        intradayPeakBreakoutDays,
        ceBreakoutDays,
        peBreakoutDays,
        breakoutMonthsApprox,
        breakoutSpanLabel,
        brokenLevelPrice,
        pctBeyondBrokenLevel,
        lastHigherOrLowerDateIso,
        lastHigherOrLowerPrice,
        horizonBucket,
        prior52wHigh,
        prior52wLow,
        high52w,
        low52w,
        high52wDateIso,
        low52wDateIso,
        distTo52wHighPct,
        distTo52wLowPct,
        range52wPosPct,
        isNew52wHigh,
        isNew52wLow,
        touched52wHighToday,
        touched52wLowToday,
        isNear52wHigh,
        isNear52wLow,
        isAllHistoryHigh,
        isAllHistoryLow,
        high20d: r20.high,
        low20d: r20.low,
        high42d: r42.high,
        low42d: r42.low,
        high63d: r63.high,
        low63d: r63.low,
        high126d: r126.high,
        low126d: r126.low,
        broke20d,
        broke42d,
        broke63d,
        broke126d,
        broke252d,
      });
    }

    // Default sort: longest real trading-day breakout first, then nearest 52W extreme, then RVOL
    rows.sort((a, b) => {
      if (b.breakoutDays !== a.breakoutDays) return b.breakoutDays - a.breakoutDays;
      const aNear = a.isNear52wHigh || a.isNear52wLow ? 1 : 0;
      const bNear = b.isNear52wHigh || b.isNear52wLow ? 1 : 0;
      if (bNear !== aNear) return bNear - aNear;
      const aDist = a.side === 'CE' ? Math.abs(a.distTo52wHighPct) : Math.abs(a.distTo52wLowPct);
      const bDist = b.side === 'CE' ? Math.abs(b.distTo52wHighPct) : Math.abs(b.distTo52wLowPct);
      if (Math.abs(aDist - bDist) > 0.05) return aDist - bDist;
      return (b.rvolTm20 ?? 0) - (a.rvolTm20 ?? 0);
    });

    const summary = {
      new52wHighCount: rows.filter((r) => r.isNew52wHigh).length,
      new52wLowCount: rows.filter((r) => r.isNew52wLow).length,
      near52wHighCount: rows.filter((r) => r.isNear52wHigh).length,
      near52wLowCount: rows.filter((r) => r.isNear52wLow).length,
      break6mPlusCount: rows.filter((r) => r.broke126d).length,
      break3mPlusCount: rows.filter((r) => r.broke63d).length,
      break2mPlusCount: rows.filter((r) => r.broke42d).length,
      break1mPlusCount: rows.filter((r) => r.broke20d).length,
      ceBreak20dCount: rows.filter((r) => r.side === 'CE' && r.broke20d).length,
      peBreak20dCount: rows.filter((r) => r.side === 'PE' && r.broke20d).length,
    };

    return {
      generatedAtIst: formatIstTime(),
      universeEvaluated: rows.length,
      avgHistoryDays: rows.length > 0 ? Math.round(historySum / rows.length) : 0,
      maxHistoryDays,
      summary,
      rows,
    };
  }

  public exportBreakoutHorizonCsv(): { filename: string; csv: string } {
    const data = this.getBreakoutHorizonWorkspace();
    const todayIso = new Date(Date.now() + 19800 * 1000).toISOString().slice(0, 10);
    const filename = `breakout-days-52w-${todayIso}.csv`;

    const headers = [
      'Symbol',
      'Sector',
      'Side',
      'Horizon_Bucket',
      'Breakout_Trading_Days',
      'Intraday_Peak_Days',
      'Breakout_Months',
      'Breakout_Span_Label',
      'Last_Higher_Or_Lower_Date',
      'Last_Higher_Or_Lower_Price',
      'Broken_Level_Price',
      'Pct_Beyond_Level',
      'History_Days_Loaded',
      'Live_LTP',
      'Day_Chg_Pct',
      'Prior_52W_High',
      '52W_High_Date',
      'Dist_To_52W_High_Pct',
      'Prior_52W_Low',
      '52W_Low_Date',
      'Dist_To_52W_Low_Pct',
      'Range_52W_Pos_Pct',
      'Is_New_52W_High',
      'Is_New_52W_Low',
      'Is_Near_52W_High_3Pct',
      'Is_Near_52W_Low_3Pct',
      '20D_High_1M',
      '42D_High_2M',
      '63D_High_3M',
      '126D_High_6M',
      '20D_Low_1M',
      '42D_Low_2M',
      '63D_Low_3M',
      '126D_Low_6M',
      'RVOL',
      'Turnover_Cr',
      'Daily_RSI6',
      'Opt_1H_RSI5',
      'ATM_Option',
      'ATM_Option_LTP',
      'Lot_Size',
      'Est_1Lot_3Pct_Rs',
    ];

    const esc = (v: unknown) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const lines = [
      headers.join(','),
      ...data.rows.map((r) =>
        [
          r.symbol,
          r.sector,
          r.side,
          r.horizonBucket,
          r.breakoutDays,
          r.intradayPeakBreakoutDays,
          r.breakoutMonthsApprox,
          r.breakoutSpanLabel,
          r.lastHigherOrLowerDateIso ?? 'FULL_HISTORY_EXTREME',
          r.lastHigherOrLowerPrice ?? '',
          r.brokenLevelPrice ?? '',
          r.pctBeyondBrokenLevel ?? '',
          r.historyDaysAvailable,
          r.ltp,
          r.liveChangePct,
          r.prior52wHigh,
          r.high52wDateIso ?? '',
          r.distTo52wHighPct,
          r.prior52wLow,
          r.low52wDateIso ?? '',
          r.distTo52wLowPct,
          r.range52wPosPct,
          r.isNew52wHigh ? 'YES' : 'NO',
          r.isNew52wLow ? 'YES' : 'NO',
          r.isNear52wHigh ? 'YES' : 'NO',
          r.isNear52wLow ? 'YES' : 'NO',
          r.high20d ?? '',
          r.high42d ?? '',
          r.high63d ?? '',
          r.high126d ?? '',
          r.low20d ?? '',
          r.low42d ?? '',
          r.low63d ?? '',
          r.low126d ?? '',
          r.rvolTm20 ?? '',
          r.turnoverCr,
          r.rsi6Daily ?? '',
          r.rsi5_1hOpt ?? '',
          r.optionSymbol,
          r.optionLtp,
          r.lotSize,
          r.est1Lot3PctRs,
        ]
          .map(esc)
          .join(',')
      ),
    ];

    return { filename, csv: lines.join('\n') };
  }

  public getIsLiveRunning(): boolean {
    return this.isLiveRunning;
  }
}

export const marketEngine = new FnoMarketEngine();
