import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  MarketSnapshotResponse,
  StockAnalyticsRow,
  W1W4AllDaysResponse,
  W1W4DailySummaryArchive,
  W1W4DailySummaryStock,
  W1W4DayResponse,
  W1W4DaysListResponse,
  W1W4LiveTimingItem,
  W1W4LiveTimingResponse,
  W1W4RecordEntry,
  W1W4RecorderStatus,
  W1W4WindowId,
} from '../types/market.js';
import { marketEngine } from './marketEngine.js';

const OPTION_PRICING_MODEL_VERSION = 4;
const OPENING_WARMUP_SEC = 30; // Skip 09:15:00-09:15:29 while first live NSE batch replaces prior-day close prices
const MIN_CONFIRM_TICKS = 2; // Require 2 consecutive samples in W1-W4 before logging a new row (filters 0.0m flickers)

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IST_OFFSET_MS = 19800 * 1000;
const MARKET_OPEN_MIN = 9 * 60 + 15; // 09:15 IST
const MARKET_CLOSE_MIN = 15 * 60 + 30; // 15:30 IST
const STALL_THRESHOLD_MS = 90_000;

// Common NSE market holidays (YYYY-MM-DD) for 2025-2026 so recorder pauses automatically on holidays
const NSE_HOLIDAYS = new Set<string>([
  '2025-01-26',
  '2025-02-26',
  '2025-03-14',
  '2025-03-31',
  '2025-04-10',
  '2025-04-14',
  '2025-04-18',
  '2025-05-01',
  '2025-08-15',
  '2025-08-27',
  '2025-10-02',
  '2025-10-21',
  '2025-10-22',
  '2025-11-05',
  '2025-12-25',
  '2026-01-26',
  '2026-03-03',
  '2026-03-26',
  '2026-03-31',
  '2026-04-03',
  '2026-04-14',
  '2026-05-01',
  '2026-05-28',
  '2026-06-26',
  '2026-09-14',
  '2026-10-02',
  '2026-10-20',
  '2026-11-10',
  '2026-11-24',
  '2026-12-25',
]);

function getIstClock(nowMs = Date.now()) {
  const d = new Date(nowMs + IST_OFFSET_MS);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  const dayOfWeek = d.getUTCDay(); // 0=Sun..6=Sat
  const minutesOfDay = d.getUTCHours() * 60 + d.getUTCMinutes();
  const dateIso = `${yyyy}-${mm}-${dd}`;
  return {
    dateIso,
    timeIst: `${hh}:${mi}:${ss}`,
    dayOfWeek,
    minutesOfDay,
    isWeekday: dayOfWeek >= 1 && dayOfWeek <= 5,
    isHoliday: NSE_HOLIDAYS.has(dateIso),
  };
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function isPositiveFromOpen(s: StockAnalyticsRow): boolean {
  return s.side === 'CE' ? s.ltp > s.openPrice : s.ltp < s.openPrice;
}

function computeWallAllocation(realStocks: StockAnalyticsRow[]): Map<string, { window: W1W4WindowId; row: StockAnalyticsRow }> {
  const result = new Map<string, { window: W1W4WindowId; row: StockAnalyticsRow }>();

  const coreCandidates = realStocks
    .filter((s) => (s.priority === 'CORE' || s.priority === 'RESERVE') && isPositiveFromOpen(s))
    .sort((a, b) => {
      const pa = a.priority === 'CORE' ? 0 : 1;
      const pb = b.priority === 'CORE' ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return b.activityScore - a.activityScore;
    });

  const w123 = coreCandidates.slice(0, 12);
  w123.forEach((row, idx) => {
    const win: W1W4WindowId = idx < 4 ? 'W1' : idx < 8 ? 'W2' : 'W3';
    result.set(row.symbol, { window: win, row });
  });

  const w4 = realStocks
    .filter(
      (s) =>
        !result.has(s.symbol) &&
        (s.priority === 'CORE' || s.priority === 'RESERVE') &&
        isPositiveFromOpen(s) &&
        s.roomStatus === 'ROOM_AVAILABLE' &&
        (s.liveRoomPoints ?? 0) > 0
    )
    .sort((a, b) => {
      const pa = a.priority === 'CORE' ? 0 : 1;
      const pb = b.priority === 'CORE' ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return (b.liveRoomPct ?? 0) - (a.liveRoomPct ?? 0);
    })
    .slice(0, 8);

  for (const row of w4) {
    result.set(row.symbol, { window: 'W4', row });
  }

  return result;
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escapeHtml(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTimeSlotLabel(minOfDay: number): string {
  if (minOfDay < 9 * 60 + 30) return '09:15–09:30';
  if (minOfDay < 9 * 60 + 45) return '09:30–09:45';
  if (minOfDay < 10 * 60 + 15) return '09:45–10:15';
  if (minOfDay < 11 * 60 + 30) return '10:15–11:30';
  if (minOfDay < 13 * 60 + 30) return '11:30–13:30';
  return '13:30–15:30';
}

export class W1W4DailyRecorder {
  private readonly dataDir: string;
  private activeDateIso: string;
  private entries = new Map<string, W1W4RecordEntry>();
  private pendingSeatTicks = new Map<string, number>();
  private lastSampleMs: number | null = null;
  private lastSavedMs = 0;
  private lastRecordedIst: string | null = null;
  private lastStatus: W1W4RecorderStatus;

  constructor() {
    // Store per-day JSON files in <project-root>/data/w1w4-records so records survive restarts
    this.dataDir = path.resolve(__dirname, '../../data/w1w4-records');
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
    } catch {
      // Ignore if read-only filesystem
    }
    const clock = getIstClock();
    this.activeDateIso = clock.dateIso;
    this.loadDayFromDisk(this.activeDateIso);
    this.lastStatus = this.buildStatus(clock, null);
  }

  private filePathForDate(dateIso: string): string {
    const safe = dateIso.replace(/[^0-9-]/g, '').slice(0, 10);
    return path.join(this.dataDir, `${safe}.json`);
  }

  private entryKey(symbol: string, side: string): string {
    return `${symbol}:${side}`;
  }

  private recomputeLockedOptionMetrics(
    entry: W1W4RecordEntry,
    liveRow?: StockAnalyticsRow
  ): boolean {
    const prevEntry = entry.atmOptionEntryEst;
    const prevCurr = entry.atmOptionCurrentEst;
    const prevPnl = entry.estLotPnlRs;
    const prevVer = entry.optionPricingModelVersion;

    const needsEntryRepair =
      entry.optionPricingModelVersion !== OPTION_PRICING_MODEL_VERSION ||
      !Number.isFinite(entry.atmOptionEntryEst) ||
      entry.atmOptionEntryEst <= 0;

    const lockedIv =
      !needsEntryRepair &&
      typeof entry.entryIvPct === 'number' &&
      Number.isFinite(entry.entryIvPct) &&
      entry.entryIvPct >= 12
        ? entry.entryIvPct
        : liveRow?.option.ivPct;

    const entryQuote = marketEngine.estimateOptionPriceForSymbol(
      entry.symbol,
      entry.entryPrice,
      entry.atmStrike,
      entry.side,
      lockedIv
    );

    const ivToUse = entryQuote.ivPct;
    const lotSize =
      liveRow?.lotSize && liveRow.lotSize > 0
        ? liveRow.lotSize
        : entry.lotSize && entry.lotSize > 1
        ? entry.lotSize
        : entryQuote.lotSize;

    entry.lotSize = lotSize;
    entry.entryIvPct = ivToUse;

    // Always evaluate entry, current, and best on the exact same DTE & locked IV so
    // intraday P&L is 100% monotonic with spot price (zero theta/IV mismatch sign flips).
    const entryEst = Math.max(0.25, round2(entryQuote.price));
    entry.atmOptionEntryEst = entryEst;
    entry.optionPricingModelVersion = OPTION_PRICING_MODEL_VERSION;

    const currQuote = marketEngine.estimateOptionPriceForSymbol(
      entry.symbol,
      entry.currentPrice,
      entry.atmStrike,
      entry.side,
      ivToUse
    );
    const bestQuote = marketEngine.estimateOptionPriceForSymbol(
      entry.symbol,
      entry.bestPrice,
      entry.atmStrike,
      entry.side,
      ivToUse
    );

    const currEst = round2(currQuote.price);
    const bestEst = round2(Math.max(entryEst, currEst, bestQuote.price));
    const pnlPerShare = round2(currEst - entryEst);
    const pnlPct = round2((pnlPerShare / entryEst) * 100);
    const estLotPnlRs = Math.round(pnlPerShare * lotSize);
    const bestPnlPerShare = Math.max(0, round2(bestEst - entryEst));
    const bestEstLotPnlRs = Math.max(0, estLotPnlRs, Math.round(bestPnlPerShare * lotSize));

    entry.atmOptionCurrentEst = currEst;
    entry.atmOptionBestEst = bestEst;
    entry.optionPnlPerShare = pnlPerShare;
    entry.optionPnlPct = pnlPct;
    entry.estLotPnlRs = estLotPnlRs;
    entry.bestEstLotPnlRs = bestEstLotPnlRs;

    return (
      prevVer !== entry.optionPricingModelVersion ||
      prevEntry !== entry.atmOptionEntryEst ||
      prevCurr !== entry.atmOptionCurrentEst ||
      prevPnl !== entry.estLotPnlRs
    );
  }

  private applyLivePriceToEntry(
    entry: W1W4RecordEntry,
    liveRow: StockAnalyticsRow,
    timeIst?: string
  ): boolean {
    let changed = false;
    const liveLtp = round2(liveRow.ltp);
    if (entry.currentPrice !== liveLtp) {
      entry.currentPrice = liveLtp;
      changed = true;
    }
    if (entry.liveSide !== liveRow.side) {
      entry.liveSide = liveRow.side;
      changed = true;
    }

    const liveAct = round2(liveRow.activityScore);
    if (entry.entryActivityScore === undefined) {
      entry.entryActivityScore = liveAct;
      changed = true;
    }
    if (entry.currentActivityScore !== liveAct) {
      entry.currentActivityScore = liveAct;
      changed = true;
    }
    if (entry.peakActivityScore === undefined || liveAct > entry.peakActivityScore) {
      entry.peakActivityScore = liveAct;
      entry.peakActivityTimeIst = timeIst ?? getIstClock().timeIst;
      changed = true;
    }
    if (liveRow.positionalPriority) {
      if (entry.positionalTier !== liveRow.positionalPriority.tier) {
        entry.positionalTier = liveRow.positionalPriority.tier;
        changed = true;
      }
      if (
        entry.peakPositionalScore == null ||
        liveRow.positionalPriority.totalScore > entry.peakPositionalScore
      ) {
        entry.peakPositionalScore = liveRow.positionalPriority.totalScore;
        changed = true;
      }
    }

    entry.currentRvol = liveRow.rvolTm20;
    if (
      liveRow.rvolTm20 !== null &&
      (entry.peakRvol === null || liveRow.rvolTm20 > entry.peakRvol)
    ) {
      entry.peakRvol = round2(liveRow.rvolTm20);
      changed = true;
    }

    const rawMovePct =
      entry.entryPrice > 0
        ? ((liveRow.ltp - entry.entryPrice) / entry.entryPrice) * 100
        : 0;
    const directionalMovePct = entry.side === 'CE' ? rawMovePct : -rawMovePct;
    const nextMovePct = round2(directionalMovePct);
    if (entry.currentMovePct !== nextMovePct) {
      entry.currentMovePct = nextMovePct;
      changed = true;
    }

    if (directionalMovePct > entry.bestMovePct) {
      entry.bestMovePct = round2(directionalMovePct);
      entry.bestPrice = liveLtp;
      changed = true;
    }
    if (directionalMovePct < entry.worstMovePct) {
      entry.worstMovePct = round2(directionalMovePct);
      entry.worstPrice = liveLtp;
      changed = true;
    }

    // Only update Level Guy room when live side matches the entry's side
    if (liveRow.side === entry.side) {
      entry.levelGuyValid =
        liveRow.roomStatus === 'ROOM_AVAILABLE' &&
        (liveRow.liveRoomPoints ?? 0) >= liveRow.minRoomRequired;
      entry.levelGuyTargetSource = liveRow.targetSource;
      entry.levelGuyRoomPts = liveRow.liveRoomPoints;
    }

    // Price option strictly for the LOCKED entry strike & side using calibrated live IV
    if (this.recomputeLockedOptionMetrics(entry, liveRow)) {
      changed = true;
    }
    return changed;
  }

  private loadDayFromDisk(dateIso: string): Map<string, W1W4RecordEntry> {
    const map = new Map<string, W1W4RecordEntry>();
    try {
      const fp = this.filePathForDate(dateIso);
      if (fs.existsSync(fp)) {
        const raw = fs.readFileSync(fp, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item.symbol === 'string') {
              const entry = item as W1W4RecordEntry;
              if (!entry.windowEntryTimes) {
                entry.windowEntryTimes = { [entry.firstWindow]: entry.entryTimeIst };
              }
              if (entry.currentWindowSinceIst === undefined) {
                entry.currentWindowSinceIst = entry.active ? entry.entryTimeIst : null;
              }
              if (entry.entryLevelGuyValid === undefined) {
                entry.entryLevelGuyValid = entry.levelGuyValid;
                entry.entryLevelGuySource = entry.levelGuyTargetSource;
                entry.entryLevelGuyRoomPts = entry.levelGuyRoomPts;
              }
              map.set(this.entryKey(entry.symbol, entry.side), entry);
            }
          }
        }
      }
    } catch {
      // Ignore malformed file
    }
    if (dateIso === this.activeDateIso) {
      this.entries = map;
    }
    return map;
  }

  private persistToday(force = false) {
    const now = Date.now();
    if (!force && now - this.lastSavedMs < 5000) return;
    this.lastSavedMs = now;
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const fp = this.filePathForDate(this.activeDateIso);
      const list = Array.from(this.entries.values()).sort((a, b) =>
        a.entryTimeIst.localeCompare(b.entryTimeIst)
      );
      fs.writeFileSync(fp, JSON.stringify(list, null, 2), 'utf8');
    } catch {
      // Ignore write failures
    }
  }

  private buildStatus(
    clock: ReturnType<typeof getIstClock>,
    snapshot: MarketSnapshotResponse | null
  ): W1W4RecorderStatus {
    const isTradingDay = clock.isWeekday && !clock.isHoliday;
    const isMarketHours =
      clock.minutesOfDay >= MARKET_OPEN_MIN && clock.minutesOfDay <= MARKET_CLOSE_MIN;

    let state: W1W4RecorderStatus['state'] = 'RECORDING';
    let reason = 'Recording real W1–W4 entries live (09:15–15:30 IST).';

    if (!isTradingDay) {
      state = 'PAUSED_WEEKEND_OR_HOLIDAY';
      reason = clock.isHoliday
        ? `Paused — NSE market holiday (${clock.dateIso}).`
        : 'Paused — weekend (records Monday–Friday 09:15–15:30 IST).';
    } else if (!isMarketHours) {
      state = 'PAUSED_OUTSIDE_HOURS';
      reason = `Paused outside NSE hours (${clock.timeIst} IST · records 09:15–15:30 IST).`;
    } else if (!snapshot || snapshot.realPriceCount === 0) {
      state = 'PAUSED_NO_REAL_DATA';
      reason = 'Paused — waiting for real live NSE quotes (simulated stocks are never recorded).';
    } else if (
      snapshot.feedStalled ||
      (snapshot.lastRealUpdateMs !== null &&
        Date.now() - snapshot.lastRealUpdateMs > STALL_THRESHOLD_MS)
    ) {
      state = 'PAUSED_FEED_STALLED';
      reason = 'Paused — live NSE feed stalled (>90s without fresh prices).';
    }

    const activeCount = Array.from(this.entries.values()).filter((e) => e.active).length;

    return {
      state,
      reason,
      todayIso: clock.dateIso,
      istTime: clock.timeIst,
      isMarketHours,
      isTradingDay,
      lastRecordedIst: this.lastRecordedIst,
      todayEntryCount: this.entries.size,
      activeInWallCount: activeCount,
    };
  }

  public recordSnapshot(snapshot: MarketSnapshotResponse): void {
    const nowMs = Date.now();
    const clock = getIstClock(nowMs);

    // Handle day rollover cleanly
    if (clock.dateIso !== this.activeDateIso) {
      this.persistToday(true);
      this.activeDateIso = clock.dateIso;
      this.entries = new Map();
      this.loadDayFromDisk(this.activeDateIso);
      this.lastSampleMs = null;
    }

    const status = this.buildStatus(clock, snapshot);
    this.lastStatus = status;

    if (status.state !== 'RECORDING') {
      // Do not accumulate duration while paused
      this.lastSampleMs = null;
      return;
    }

    const realStocks = snapshot.stocks.filter((s) => s.isLiveSynced);
    if (realStocks.length === 0) {
      this.lastSampleMs = null;
      return;
    }

    const deltaMin =
      this.lastSampleMs !== null
        ? Math.min(2, Math.max(0, (nowMs - this.lastSampleMs) / 60_000))
        : 0;
    this.lastSampleMs = nowMs;

    const wallMap = computeWallAllocation(realStocks);
    const realBySymbol = new Map<string, StockAnalyticsRow>();
    for (const s of realStocks) realBySymbol.set(s.symbol, s);

    let changed = false;

    // 1. Update every existing tracked symbol+side (even after it exits W1-W4, keep tracking best/worst move!)
    for (const entry of this.entries.values()) {
      const liveRow = realBySymbol.get(entry.symbol);
      const seat = wallMap.get(entry.symbol);
      const seatMatchesSide = Boolean(seat && seat.row.side === entry.side);

      if (liveRow) {
        if (this.applyLivePriceToEntry(entry, liveRow, clock.timeIst)) {
          changed = true;
        }
      }

      if (seat && seatMatchesSide) {
        const wasActive = entry.active;
        const prevWindow = entry.currentWindow;
        entry.active = true;
        entry.exitTimeIst = null;
        entry.currentWindow = seat.window;
        entry.lastSeenIst = clock.timeIst;
        if (!entry.windowEntryTimes) {
          entry.windowEntryTimes = { [entry.firstWindow]: entry.entryTimeIst };
        }
        if (!entry.windowEntryTimes[seat.window]) {
          entry.windowEntryTimes[seat.window] = clock.timeIst;
        }
        if (!wasActive) {
          entry.reEntryCount = (entry.reEntryCount ?? 0) + 1;
          entry.currentWindowSinceIst = clock.timeIst;
        } else if (prevWindow !== seat.window) {
          entry.currentWindowSinceIst = clock.timeIst;
        } else if (!entry.currentWindowSinceIst) {
          entry.currentWindowSinceIst = entry.windowEntryTimes[seat.window] ?? entry.entryTimeIst;
        }
        if (!entry.windowsVisited.includes(seat.window)) {
          entry.windowsVisited.push(seat.window);
        }
        if (deltaMin > 0) {
          if (seat.window === 'W1') entry.minutesInW1 = round2(entry.minutesInW1 + deltaMin);
          else if (seat.window === 'W2') entry.minutesInW2 = round2(entry.minutesInW2 + deltaMin);
          else if (seat.window === 'W3') entry.minutesInW3 = round2(entry.minutesInW3 + deltaMin);
          else entry.minutesInW4 = round2(entry.minutesInW4 + deltaMin);
          entry.totalMinutes = round2(
            entry.minutesInW1 + entry.minutesInW2 + entry.minutesInW3 + entry.minutesInW4
          );
        }
        changed = true;
      } else if (entry.active) {
        entry.active = false;
        entry.currentWindow = null;
        entry.currentWindowSinceIst = null;
        entry.exitTimeIst = clock.timeIst;
        changed = true;
      }
    }

    // 2. Add newly entered W1-W4 stocks (after 09:15:30 opening warmup + 2-tick confirmation so stale prior-day closes never create 0.0m ghost rows)
    const secSinceOpen =
      (clock.minutesOfDay - MARKET_OPEN_MIN) * 60 + Number(clock.timeIst.slice(6, 8));
    const activeWallKeys = new Set<string>();
    for (const [symbol, seat] of wallMap.entries()) {
      activeWallKeys.add(this.entryKey(symbol, seat.row.side));
    }
    for (const k of Array.from(this.pendingSeatTicks.keys())) {
      if (!activeWallKeys.has(k)) this.pendingSeatTicks.delete(k);
    }

    if (secSinceOpen >= OPENING_WARMUP_SEC) {
      for (const [symbol, seat] of wallMap.entries()) {
        const r = seat.row;
        const key = this.entryKey(symbol, r.side);
        if (this.entries.has(key)) continue;

        const seenCount = (this.pendingSeatTicks.get(key) ?? 0) + 1;
        this.pendingSeatTicks.set(key, seenCount);
        if (seenCount < MIN_CONFIRM_TICKS) continue;
        this.pendingSeatTicks.delete(key);

        const entryFromOpenPct =
          r.openPrice > 0
            ? round2(
                ((r.side === 'CE' ? r.ltp - r.openPrice : r.openPrice - r.ltp) / r.openPrice) * 100
              )
            : 0;
        const lgValidAtEntry =
          r.roomStatus === 'ROOM_AVAILABLE' && (r.liveRoomPoints ?? 0) >= r.minRoomRequired;

        const entry: W1W4RecordEntry = {
          date: clock.dateIso,
          symbol,
          side: r.side,
          liveSide: r.side,
          tier: r.tier,
          sector: r.sector,
          entryTimeIst: clock.timeIst,
          entryMinutesOfDay: clock.minutesOfDay,
          exitTimeIst: null,
          active: true,
          currentWindow: seat.window,
          firstWindow: seat.window,
          windowsVisited: [seat.window],
          windowEntryTimes: { [seat.window]: clock.timeIst },
          currentWindowSinceIst: clock.timeIst,
          reEntryCount: 0,
          minutesInW1: 0,
          minutesInW2: 0,
          minutesInW3: 0,
          minutesInW4: 0,
          totalMinutes: 0,
          entryPrice: round2(r.ltp),
          currentPrice: round2(r.ltp),
          bestPrice: round2(r.ltp),
          worstPrice: round2(r.ltp),
          bestMovePct: 0,
          worstMovePct: 0,
          currentMovePct: 0,
          entryGapPct: round2(r.liveChangePct),
          entryFromOpenPct,
          entryPinchHold: r.pinchHold,
          entryPriority: r.priority,
          entryBreakoutType: r.positionalBreakoutType,
          entryBreakoutScore: round2(r.breakoutScore),
          entryActivityScore: round2(r.activityScore),
          peakActivityScore: round2(r.activityScore),
          currentActivityScore: round2(r.activityScore),
          peakActivityTimeIst: clock.timeIst,
          positionalTier: r.positionalPriority?.tier ?? null,
          peakPositionalScore: r.positionalPriority?.totalScore ?? null,
          entryRvol: r.rvolTm20 !== null ? round2(r.rvolTm20) : null,
          peakRvol: r.rvolTm20 !== null ? round2(r.rvolTm20) : null,
          currentRvol: r.rvolTm20 !== null ? round2(r.rvolTm20) : null,
          entryLevelGuyValid: lgValidAtEntry,
          entryLevelGuySource: r.targetSource,
          entryLevelGuyRoomPts: r.liveRoomPoints,
          levelGuyValid: lgValidAtEntry,
          levelGuyTargetSource: r.targetSource,
          levelGuyRoomPts: r.liveRoomPoints,
          atmStrike: r.option.strike,
          lotSize: r.lotSize,
          entryIvPct: r.option.ivPct,
          atmOptionEntryEst: round2(r.option.ltp),
          atmOptionCurrentEst: round2(r.option.ltp),
          atmOptionBestEst: round2(r.option.ltp),
          optionPnlPerShare: 0,
          optionPnlPct: 0,
          estLotPnlRs: 0,
          bestEstLotPnlRs: 0,
          optionPricingModelVersion: OPTION_PRICING_MODEL_VERSION,
          lastSeenIst: clock.timeIst,
        };
        this.recomputeLockedOptionMetrics(entry, r);
        this.entries.set(key, entry);
        changed = true;
      }
    }

    this.lastRecordedIst = clock.timeIst;
    if (changed) {
      this.persistToday(false);
    }
  }

  public getAvailableDates(): string[] {
    const dates = new Set<string>([this.activeDateIso]);
    try {
      if (fs.existsSync(this.dataDir)) {
        for (const name of fs.readdirSync(this.dataDir)) {
          const m = name.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
          if (m) dates.add(m[1]);
        }
      }
    } catch {
      // Ignore read errors
    }
    return Array.from(dates).sort((a, b) => b.localeCompare(a));
  }

  public getStatus(snapshot: MarketSnapshotResponse | null): W1W4RecorderStatus {
    const clock = getIstClock();
    this.lastStatus = this.buildStatus(clock, snapshot);
    return this.lastStatus;
  }

  public getDayResponse(dateIso: string | undefined, snapshot: MarketSnapshotResponse | null): W1W4DayResponse {
    const targetDate =
      dateIso && /^\d{4}-\d{2}-\d{2}$/.test(dateIso) ? dateIso : this.activeDateIso;
    const isToday = targetDate === this.activeDateIso;
    const map = isToday ? this.entries : this.loadDayFromDisk(targetDate);

    const liveBySymbol = new Map<string, StockAnalyticsRow>();
    if (isToday && snapshot) {
      for (const s of snapshot.stocks) {
        if (s.isLiveSynced) liveBySymbol.set(s.symbol, s);
      }
    }

    let updatedToday = false;
    const records = Array.from(map.values())
      .map((entry) => {
        const liveRow = liveBySymbol.get(entry.symbol);
        if (isToday && liveRow) {
          if (this.applyLivePriceToEntry(entry, liveRow)) {
            updatedToday = true;
          }
        } else {
          this.recomputeLockedOptionMetrics(entry);
        }
        return entry;
      })
      .sort((a, b) => a.entryTimeIst.localeCompare(b.entryTimeIst));

    if (isToday && updatedToday) {
      this.persistToday(false);
    }

    return {
      date: targetDate,
      status: this.getStatus(snapshot),
      availableDates: this.getAvailableDates(),
      records,
    };
  }

  public getDaysList(snapshot: MarketSnapshotResponse | null): W1W4DaysListResponse {
    const dates = this.getAvailableDates();
    const days = dates.map((d) => {
      const map = d === this.activeDateIso ? this.entries : this.loadDayFromDisk(d);
      const list = Array.from(map.values());
      return {
        date: d,
        count: list.length,
        activeCount: list.filter((e) => e.active).length,
      };
    });
    return {
      status: this.getStatus(snapshot),
      days,
    };
  }

  private buildCsv(rows: W1W4RecordEntry[]): string {
    const headers = [
      'Date',
      'Symbol',
      'Side',
      'Tier',
      'Sector',
      'First Window',
      'Current Window',
      'Windows Visited',
      'Entry Time (IST)',
      'Exit Time (IST)',
      'Status',
      'W1 Min',
      'W2 Min',
      'W3 Min',
      'W4 Min',
      'Total Min',
      'Entry Price',
      'Current Price',
      'Best Move %',
      'Worst Move %',
      'Current Move %',
      'Entry RVOL',
      'Peak RVOL',
      'Level Guy Valid',
      'Level Guy Source',
      'Level Guy Room Pts',
      'ATM Strike',
      'Lot Size',
      'ATM Opt Entry (Est)',
      'ATM Opt Current (Est)',
      'ATM Opt Best (Est)',
      'Opt P&L / Sh (Rs)',
      'Opt P&L (%)',
      'Est 1-Lot P&L (Rs)',
      'Best 1-Lot P&L (Rs)',
    ];

    const lines = [headers.map(csvCell).join(',')];
    for (const r of rows) {
      this.recomputeLockedOptionMetrics(r);
      lines.push(
        [
          r.date,
          r.symbol,
          r.side,
          r.tier,
          r.sector,
          r.firstWindow,
          r.currentWindow ?? 'EXITED',
          r.windowsVisited.join(' / '),
          r.entryTimeIst,
          r.exitTimeIst ?? 'ACTIVE',
          r.active ? 'IN WALL' : 'EXITED',
          r.minutesInW1.toFixed(1),
          r.minutesInW2.toFixed(1),
          r.minutesInW3.toFixed(1),
          r.minutesInW4.toFixed(1),
          r.totalMinutes.toFixed(1),
          r.entryPrice.toFixed(2),
          r.currentPrice.toFixed(2),
          r.bestMovePct.toFixed(2),
          r.worstMovePct.toFixed(2),
          r.currentMovePct.toFixed(2),
          r.entryRvol !== null ? r.entryRvol.toFixed(2) : 'N/A',
          r.peakRvol !== null ? r.peakRvol.toFixed(2) : 'N/A',
          r.levelGuyValid ? 'YES' : 'NO',
          r.levelGuyTargetSource ?? 'NONE',
          r.levelGuyRoomPts !== null ? r.levelGuyRoomPts.toFixed(2) : '',
          r.atmStrike,
          r.lotSize ?? '',
          r.atmOptionEntryEst.toFixed(2),
          r.atmOptionCurrentEst.toFixed(2),
          (r.atmOptionBestEst ?? r.atmOptionCurrentEst).toFixed(2),
          (r.optionPnlPerShare ?? 0).toFixed(2),
          (r.optionPnlPct ?? 0).toFixed(2),
          r.estLotPnlRs ?? 0,
          r.bestEstLotPnlRs ?? 0,
        ]
          .map(csvCell)
          .join(',')
      );
    }
    return '\uFEFF' + lines.join('\r\n'); // UTF-8 BOM so Excel opens cleanly with ₹/symbols
  }

  public getAllDaysResponse(snapshot: MarketSnapshotResponse | null): W1W4AllDaysResponse {
    const dates = this.getAvailableDates();
    const allRecords: W1W4RecordEntry[] = [];
    const dayCounts: Array<{ date: string; count: number; netLotPnlRs: number }> = [];

    for (const d of dates) {
      const resp = this.getDayResponse(d, snapshot);
      const netLotPnlRs = resp.records.reduce((acc, r) => acc + (r.estLotPnlRs ?? 0), 0);
      dayCounts.push({ date: d, count: resp.records.length, netLotPnlRs });
      allRecords.push(...resp.records);
    }

    return {
      status: this.getStatus(snapshot),
      availableDates: dates,
      dayCounts,
      records: allRecords,
    };
  }

  public getLiveTimingResponse(snapshot: MarketSnapshotResponse | null): W1W4LiveTimingResponse {
    const clock = getIstClock();
    const dayResp = this.getDayResponse(this.activeDateIso, snapshot);
    const bySymbolSide: Record<string, W1W4LiveTimingItem> = {};
    for (const r of dayResp.records) {
      const key = this.entryKey(r.symbol, r.side);
      bySymbolSide[key] = {
        symbol: r.symbol,
        side: r.side,
        firstEntryIst: r.entryTimeIst,
        entryMinutesOfDay: r.entryMinutesOfDay,
        firstWindow: r.firstWindow,
        currentWindow: r.currentWindow,
        currentWindowSinceIst:
          r.currentWindowSinceIst ??
          (r.currentWindow ? r.windowEntryTimes?.[r.currentWindow] : undefined) ??
          r.entryTimeIst,
        totalMinutes: r.totalMinutes,
        active: r.active,
        estLotPnlRs: r.estLotPnlRs ?? 0,
        atmOptionEntryEst: r.atmOptionEntryEst,
        atmOptionCurrentEst: r.atmOptionCurrentEst,
      };
    }
    return {
      date: this.activeDateIso,
      istTime: clock.timeIst,
      bySymbolSide,
    };
  }

  public exportDailyReportHtml(
    dateIso: string | undefined,
    snapshot: MarketSnapshotResponse | null
  ): { filename: string; html: string } {
    const day = this.getDayResponse(dateIso, snapshot);
    const rows = day.records.filter((r) => r.active || r.totalMinutes >= 0.5);
    const allCount = day.records.length;
    const total = rows.length;
    const winners = rows.filter((r) => (r.estLotPnlRs ?? 0) > 0);
    const losers = rows.filter((r) => (r.estLotPnlRs ?? 0) < 0);
    const winRate = total > 0 ? ((winners.length / total) * 100).toFixed(1) : '0.0';
    const netPnl = rows.reduce((acc, r) => acc + (r.estLotPnlRs ?? 0), 0);
    const peakPnl = rows.reduce((acc, r) => acc + (r.bestEstLotPnlRs ?? 0), 0);
    const grossWin = winners.reduce((acc, r) => acc + (r.estLotPnlRs ?? 0), 0);
    const grossLoss = Math.abs(losers.reduce((acc, r) => acc + (r.estLotPnlRs ?? 0), 0));
    const pf = grossLoss > 0 ? (grossWin / grossLoss).toFixed(2) : grossWin > 0 ? '∞' : '0.00';

    const windows: W1W4WindowId[] = ['W1', 'W2', 'W3', 'W4'];
    const winSummaryRows = windows
      .map((w) => {
        const wr = rows.filter((r) => r.firstWindow === w);
        const ww = wr.filter((r) => (r.estLotPnlRs ?? 0) > 0).length;
        const wNet = wr.reduce((a, r) => a + (r.estLotPnlRs ?? 0), 0);
        const wPeak = wr.reduce((a, r) => a + (r.bestEstLotPnlRs ?? 0), 0);
        const avgHold = wr.length > 0 ? wr.reduce((a, r) => a + r.totalMinutes, 0) / wr.length : 0;
        const rate = wr.length > 0 ? ((ww / wr.length) * 100).toFixed(0) : '0';
        return `<tr>
          <td><strong>${w}</strong></td>
          <td class="num">${wr.length}</td>
          <td class="num">${rate}%</td>
          <td class="num ${wNet >= 0 ? 'pos' : 'neg'}">${wNet >= 0 ? '+' : '-'}₹${Math.abs(wNet).toLocaleString('en-IN')}</td>
          <td class="num pos">+₹${Math.max(0, wPeak).toLocaleString('en-IN')}</td>
          <td class="num">${avgHold.toFixed(1)}m</td>
        </tr>`;
      })
      .join('');

    const slotOrder = ['09:15–09:30', '09:30–09:45', '09:45–10:15', '10:15–11:30', '11:30–13:30', '13:30–15:30'];
    const slotSummaryRows = slotOrder
      .map((slot) => {
        const sr = rows.filter((r) => getTimeSlotLabel(r.entryMinutesOfDay) === slot);
        if (sr.length === 0) return '';
        const sw = sr.filter((r) => (r.estLotPnlRs ?? 0) > 0).length;
        const sNet = sr.reduce((a, r) => a + (r.estLotPnlRs ?? 0), 0);
        const sPeak = sr.reduce((a, r) => a + (r.bestEstLotPnlRs ?? 0), 0);
        const rate = ((sw / sr.length) * 100).toFixed(0);
        return `<tr>
          <td class="num">${slot} IST</td>
          <td class="num">${sr.length}</td>
          <td class="num">${rate}%</td>
          <td class="num ${sNet >= 0 ? 'pos' : 'neg'}">${sNet >= 0 ? '+' : '-'}₹${Math.abs(sNet).toLocaleString('en-IN')}</td>
          <td class="num pos">+₹${Math.max(0, sPeak).toLocaleString('en-IN')}</td>
        </tr>`;
      })
      .join('');

    const tradeRows = rows
      .map((r) => {
        const pnl = r.estLotPnlRs ?? 0;
        const peak = r.bestEstLotPnlRs ?? 0;
        return `<tr>
          <td class="num">${escapeHtml(r.entryTimeIst)}</td>
          <td><strong>${escapeHtml(r.symbol)}</strong> ${escapeHtml(r.side)} <span class="muted">${escapeHtml(r.sector)}</span></td>
          <td class="num">${escapeHtml(r.firstWindow)} → ${escapeHtml(r.currentWindow ?? 'EXIT')}</td>
          <td class="num">${r.totalMinutes.toFixed(1)}m</td>
          <td class="num">₹${r.entryPrice.toFixed(1)} → ₹${r.currentPrice.toFixed(1)}</td>
          <td class="num">₹${r.atmStrike} · ₹${r.atmOptionEntryEst.toFixed(1)} → ₹${r.atmOptionCurrentEst.toFixed(1)}</td>
          <td class="num">${r.entryRvol !== null ? `${r.entryRvol.toFixed(1)}x` : 'N/A'}</td>
          <td class="num ${pnl >= 0 ? 'pos' : 'neg'}">${pnl >= 0 ? '+' : '-'}₹${Math.abs(pnl).toLocaleString('en-IN')}</td>
          <td class="num pos">+₹${Math.max(0, peak).toLocaleString('en-IN')}</td>
        </tr>`;
      })
      .join('');

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>W1–W4 Daily Report · ${escapeHtml(day.date)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0b1120; color: #e2e8f0; margin: 24px; }
  h1, h2 { margin: 0 0 8px 0; font-weight: 600; }
  h1 { font-size: 20px; }
  h2 { font-size: 14px; color: #94a3b8; margin-top: 24px; text-transform: uppercase; letter-spacing: 0.05em; }
  .meta { font-size: 12px; color: #94a3b8; margin-bottom: 18px; }
  .kpis { display: grid; grid-template-columns: repeat(5, minmax(120px, 1fr)); gap: 12px; margin-bottom: 20px; }
  .kpi { background: #0f172a; border: 1px solid #1e293b; border-radius: 6px; padding: 12px; }
  .kpi .lbl { font-size: 11px; color: #94a3b8; }
  .kpi .val { font-size: 18px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; background: #0f172a; border: 1px solid #1e293b; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #1e293b; text-align: left; }
  th { background: #131c2e; color: #94a3b8; font-size: 11px; text-transform: uppercase; }
  .num { text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
  .pos { color: #34d399; font-weight: 600; }
  .neg { color: #fb7185; font-weight: 600; }
  .muted { color: #64748b; font-size: 11px; }
  @media print { body { background: #ffffff; color: #0f172a; } .kpi, table, th { background: #ffffff; border-color: #cbd5e1; color: #0f172a; } .pos { color: #047857; } .neg { color: #be123c; } }
</style>
</head>
<body>
  <h1>NSE F&amp;O W1–W4 Daily Session Report · ${escapeHtml(day.date)}</h1>
  <div class="meta">Filtered sustained entries (≥0.5m or Active): ${total} of ${allCount} logged · Generated ${escapeHtml(day.status.istTime)} IST</div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Sustained Entries</div><div class="val">${total}</div></div>
    <div class="kpi"><div class="lbl">Win Rate</div><div class="val">${winRate}% (${winners.length}W / ${losers.length}L)</div></div>
    <div class="kpi"><div class="lbl">Profit Factor</div><div class="val">${pf}</div></div>
    <div class="kpi"><div class="lbl">Net 1-Lot Opt P&amp;L</div><div class="val ${netPnl >= 0 ? 'pos' : 'neg'}">${netPnl >= 0 ? '+' : '-'}₹${Math.abs(netPnl).toLocaleString('en-IN')}</div></div>
    <div class="kpi"><div class="lbl">Peak Potential P&amp;L</div><div class="val pos">+₹${Math.max(0, peakPnl).toLocaleString('en-IN')}</div></div>
  </div>
  <h2>By First Window (W1–W4)</h2>
  <table><thead><tr><th>Window</th><th class="num">Trades</th><th class="num">Win Rate</th><th class="num">Net 1-Lot P&amp;L</th><th class="num">Peak P&amp;L</th><th class="num">Avg Hold</th></tr></thead><tbody>${winSummaryRows}</tbody></table>
  <h2>By Entry Time Slot (IST)</h2>
  <table><thead><tr><th class="num">Entry Window (IST)</th><th class="num">Trades</th><th class="num">Win Rate</th><th class="num">Net 1-Lot P&amp;L</th><th class="num">Peak P&amp;L</th></tr></thead><tbody>${slotSummaryRows}</tbody></table>
  <h2>Chronological Window Arrival Log</h2>
  <table><thead><tr><th class="num">Entry IST</th><th>Stock</th><th class="num">Window</th><th class="num">Hold</th><th class="num">Spot</th><th class="num">ATM Option</th><th class="num">RVOL</th><th class="num">1-Lot P&amp;L</th><th class="num">Peak P&amp;L</th></tr></thead><tbody>${tradeRows}</tbody></table>
</body>
</html>`;

    return {
      filename: `w1-w4-daily-report-${day.date}.html`,
      html,
    };
  }

  public exportDayCsv(dateIso?: string): { filename: string; csv: string } {
    const targetDate =
      dateIso && /^\d{4}-\d{2}-\d{2}$/.test(dateIso) ? dateIso : this.activeDateIso;
    const map =
      targetDate === this.activeDateIso ? this.entries : this.loadDayFromDisk(targetDate);
    const rows = Array.from(map.values()).sort((a, b) =>
      a.entryTimeIst.localeCompare(b.entryTimeIst)
    );
    return {
      filename: `w1-w4-record-${targetDate}.csv`,
      csv: this.buildCsv(rows),
    };
  }

  public exportDailySummaryJson(
    dateIso: string | undefined,
    snapshot: MarketSnapshotResponse | null
  ): { filename: string; summary: W1W4DailySummaryArchive } {
    const clock = getIstClock();
    const day = this.getDayResponse(dateIso, snapshot);
    const isToday = day.date === this.activeDateIso;

    const liveBySymbol = new Map<string, StockAnalyticsRow>();
    if (isToday && snapshot) {
      for (const s of snapshot.stocks) {
        if (s.isLiveSynced) liveBySymbol.set(s.symbol, s);
      }
    }

    const buildSummaryItem = (
      r: W1W4RecordEntry,
      liveRow: StockAnalyticsRow | undefined
    ): W1W4DailySummaryStock => {
      const liveAct = liveRow ? round2(liveRow.activityScore) : null;
      const entryAct = round2(r.entryActivityScore ?? liveAct ?? r.entryBreakoutScore ?? 0);
      const currAct = round2(liveAct ?? r.currentActivityScore ?? entryAct);
      const peakAct = round2(
        Math.max(r.peakActivityScore ?? 0, entryAct, currAct)
      );
      const posTier = liveRow?.positionalPriority?.tier ?? r.positionalTier ?? null;
      const posCurrentScore = liveRow?.positionalPriority?.totalScore ?? null;
      const posPeakScore =
        r.peakPositionalScore != null || posCurrentScore != null
          ? Math.max(r.peakPositionalScore ?? 0, posCurrentScore ?? 0)
          : null;

      const reasons: string[] = [];
      if (r.entryPriority === 'CORE') reasons.push('CORE_PRIORITY');
      if (r.windowsVisited.includes('W1')) reasons.push('W1_LEADER');
      else if (r.windowsVisited.includes('W2')) reasons.push('W2_CORE');
      if (posTier === 'HIGH_PRIORITY') reasons.push('POSITIONAL_HIGH_PRIORITY');
      else if (posTier === 'STRENGTHENING') reasons.push('POSITIONAL_STRENGTHENING');
      if (peakAct >= 75) reasons.push('PEAK_ACTIVITY_75_PLUS');

      const sustained = r.active || r.totalMinutes >= 0.5;
      const isHighPriority =
        sustained &&
        (r.entryPriority === 'CORE' ||
          r.windowsVisited.includes('W1') ||
          r.windowsVisited.includes('W2') ||
          posTier === 'HIGH_PRIORITY' ||
          peakAct >= 75);

      return {
        rank: 0,
        symbol: r.symbol,
        side: r.side,
        tier: r.tier,
        sector: r.sector,
        priority: r.entryPriority ?? 'CORE',
        positionalTier: posTier,
        isHighPriority,
        highPriorityReasons: reasons,
        firstWindow: r.firstWindow,
        currentWindow: r.currentWindow,
        windowsVisited: [...r.windowsVisited],
        active: r.active,
        detectedAtIst: r.entryTimeIst,
        exitTimeIst: r.exitTimeIst,
        holdMinutes: {
          total: round2(r.totalMinutes),
          W1: round2(r.minutesInW1),
          W2: round2(r.minutesInW2),
          W3: round2(r.minutesInW3),
          W4: round2(r.minutesInW4),
        },
        activityScore: {
          entry: entryAct,
          peak: peakAct,
          current: currAct,
          peakTimeIst: r.peakActivityTimeIst ?? r.entryTimeIst,
        },
        positionalPriority: {
          peakScore: posPeakScore,
          currentScore: posCurrentScore,
          detectedAtIst: liveRow?.positionalPriority?.detectedAtIst ?? null,
          highPriorityAtIst: liveRow?.positionalPriority?.highPriorityAtIst ?? null,
        },
        spot: {
          entry: round2(r.entryPrice),
          current: round2(r.currentPrice),
          best: round2(r.bestPrice),
          worst: round2(r.worstPrice),
          currentMovePct: round2(r.currentMovePct),
          bestMovePct: round2(r.bestMovePct),
          worstMovePct: round2(r.worstMovePct),
        },
        rvol: {
          entry: r.entryRvol,
          peak: r.peakRvol,
          current: r.currentRvol,
        },
        levelGuy: {
          valid: r.levelGuyValid,
          targetSource: r.levelGuyTargetSource,
          roomPts: r.levelGuyRoomPts,
        },
        atmOption: {
          strike: r.atmStrike,
          lotSize: r.lotSize ?? null,
          entryEst: round2(r.atmOptionEntryEst),
          currentEst: round2(r.atmOptionCurrentEst),
          bestEst: round2(r.atmOptionBestEst ?? r.atmOptionCurrentEst),
          pnlPerShare: round2(r.optionPnlPerShare ?? 0),
          pnlPct: round2(r.optionPnlPct ?? 0),
          estLotPnlRs: r.estLotPnlRs ?? 0,
          bestEstLotPnlRs: r.bestEstLotPnlRs ?? 0,
        },
      };
    };

    const recordedItems = day.records.map((r) =>
      buildSummaryItem(r, liveBySymbol.get(r.symbol))
    );

    const recordedKeys = new Set(
      recordedItems.map((item) => this.entryKey(item.symbol, item.side))
    );

    // For today's live session, also include any live CORE / Positional HIGH_PRIORITY detections
    // that haven't logged into W1-W4 yet (e.g. outside trading hours or just qualified)
    const supplementalHighPriority: W1W4DailySummaryStock[] = [];
    if (isToday && snapshot) {
      const liveCandidates = snapshot.stocks.filter(
        (s) =>
          s.isLiveSynced &&
          !recordedKeys.has(this.entryKey(s.symbol, s.side)) &&
          (s.priority === 'CORE' || s.positionalPriority?.tier === 'HIGH_PRIORITY')
      );
      for (const s of liveCandidates) {
        const reasons: string[] = [];
        if (s.priority === 'CORE') reasons.push('CORE_PRIORITY');
        if (s.positionalPriority?.tier === 'HIGH_PRIORITY') {
          reasons.push('POSITIONAL_HIGH_PRIORITY');
        }
        if (s.activityScore >= 75) reasons.push('PEAK_ACTIVITY_75_PLUS');

        const optEntry = round2(s.option.firstLtp || s.option.ltp);
        const optCurr = round2(s.option.ltp);
        const pnlPerShare = round2(optCurr - optEntry);
        const pnlPct = optEntry > 0 ? round2((pnlPerShare / optEntry) * 100) : 0;
        const estLotPnlRs = Math.round(pnlPerShare * (s.lotSize || 0));

        supplementalHighPriority.push({
          rank: 0,
          symbol: s.symbol,
          side: s.side,
          tier: s.tier,
          sector: s.sector,
          priority: s.priority,
          positionalTier: s.positionalPriority?.tier ?? null,
          isHighPriority: true,
          highPriorityReasons: reasons,
          firstWindow: null,
          currentWindow: null,
          windowsVisited: [],
          active: false,
          detectedAtIst:
            s.positionalPriority?.detectedAtIst ?? s.lastTickIst ?? clock.timeIst,
          exitTimeIst: null,
          holdMinutes: { total: 0, W1: 0, W2: 0, W3: 0, W4: 0 },
          activityScore: {
            entry: round2(s.activityScore),
            peak: round2(s.activityScore),
            current: round2(s.activityScore),
            peakTimeIst: s.lastTickIst ?? clock.timeIst,
          },
          positionalPriority: {
            peakScore: s.positionalPriority?.totalScore ?? null,
            currentScore: s.positionalPriority?.totalScore ?? null,
            detectedAtIst: s.positionalPriority?.detectedAtIst ?? null,
            highPriorityAtIst: s.positionalPriority?.highPriorityAtIst ?? null,
          },
          spot: {
            entry: round2(s.openPrice || s.ltp),
            current: round2(s.ltp),
            best: round2(s.side === 'CE' ? s.dayHigh : s.dayLow),
            worst: round2(s.side === 'CE' ? s.dayLow : s.dayHigh),
            currentMovePct: round2(s.liveChangePct),
            bestMovePct: round2(
              s.openPrice > 0
                ? Math.max(
                    0,
                    ((s.side === 'CE' ? s.dayHigh - s.openPrice : s.openPrice - s.dayLow) /
                      s.openPrice) *
                      100
                  )
                : 0
            ),
            worstMovePct: 0,
          },
          rvol: {
            entry: s.rvolTm20 !== null ? round2(s.rvolTm20) : null,
            peak: s.rvolTm20 !== null ? round2(s.rvolTm20) : null,
            current: s.rvolTm20 !== null ? round2(s.rvolTm20) : null,
          },
          levelGuy: {
            valid:
              s.roomStatus === 'ROOM_AVAILABLE' && (s.liveRoomPoints ?? 0) >= s.minRoomRequired,
            targetSource: s.targetSource,
            roomPts: s.liveRoomPoints,
          },
          atmOption: {
            strike: s.option.strike,
            lotSize: s.lotSize ?? null,
            entryEst: optEntry,
            currentEst: optCurr,
            bestEst: Math.max(optEntry, optCurr),
            pnlPerShare,
            pnlPct,
            estLotPnlRs,
            bestEstLotPnlRs: Math.max(0, estLotPnlRs),
          },
        });
      }
    }

    const highPriorityStocks = [
      ...recordedItems.filter((item) => item.isHighPriority),
      ...supplementalHighPriority,
    ]
      .sort((a, b) => {
        if (b.activityScore.peak !== a.activityScore.peak) {
          return b.activityScore.peak - a.activityScore.peak;
        }
        if ((b.positionalPriority.peakScore ?? 0) !== (a.positionalPriority.peakScore ?? 0)) {
          return (b.positionalPriority.peakScore ?? 0) - (a.positionalPriority.peakScore ?? 0);
        }
        return b.atmOption.estLotPnlRs - a.atmOption.estLotPnlRs;
      })
      .map((item, idx) => ({ ...item, rank: idx + 1 }));

    const allRecordedStocks = recordedItems
      .sort((a, b) => a.detectedAtIst.localeCompare(b.detectedAtIst))
      .map((item, idx) => ({ ...item, rank: idx + 1 }));

    const sustained = day.records.filter((r) => r.active || r.totalMinutes >= 0.5);
    const windowCounts: Record<W1W4WindowId, number> = { W1: 0, W2: 0, W3: 0, W4: 0 };
    for (const r of sustained) {
      windowCounts[r.firstWindow]++;
    }

    const topLeaderSource = highPriorityStocks[0] ?? allRecordedStocks[0] ?? null;
    const summary: W1W4DailySummaryArchive = {
      schemaVersion: '1.0',
      reportType: 'W1_W4_DAILY_HIGH_PRIORITY_SUMMARY',
      sessionDate: day.date,
      exportedAtIso: new Date().toISOString(),
      exportedAtIst: `${clock.dateIso} ${clock.timeIst} IST`,
      recorderStatus: day.status,
      overview: {
        totalLoggedEntries: day.records.length,
        sustainedEntries: sustained.length,
        highPriorityCount: highPriorityStocks.length,
        activeLiveCount: day.records.filter((r) => r.active).length,
        levelGuyValidCount: sustained.filter((r) => r.levelGuyValid).length,
        ceCount: highPriorityStocks.filter((s) => s.side === 'CE').length,
        peCount: highPriorityStocks.filter((s) => s.side === 'PE').length,
        netEstLotPnlRs: sustained.reduce((acc, r) => acc + (r.estLotPnlRs ?? 0), 0),
        peakEstLotPnlRs: sustained.reduce((acc, r) => acc + (r.bestEstLotPnlRs ?? 0), 0),
        highestPeakActivityScore: topLeaderSource?.activityScore.peak ?? 0,
        topActivityLeader: topLeaderSource
          ? {
              symbol: topLeaderSource.symbol,
              side: topLeaderSource.side,
              peakActivityScore: topLeaderSource.activityScore.peak,
            }
          : null,
        windowCounts,
      },
      highPriorityStocks,
      allRecordedStocks,
    };

    return {
      filename: `w1-w4-daily-summary-${day.date}.json`,
      summary,
    };
  }

  public exportAllDaysCsv(): { filename: string; csv: string } {
    const dates = this.getAvailableDates();
    const allRows: W1W4RecordEntry[] = [];
    for (const d of dates) {
      const map = d === this.activeDateIso ? this.entries : this.loadDayFromDisk(d);
      const dayRows = Array.from(map.values()).sort((a, b) =>
        a.entryTimeIst.localeCompare(b.entryTimeIst)
      );
      allRows.push(...dayRows);
    }
    return {
      filename: `w1-w4-record-all-days.csv`,
      csv: this.buildCsv(allRows),
    };
  }
}

export const w1w4Recorder = new W1W4DailyRecorder();
