import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  ArchiveEventCategory,
  ArchiveTimelineResponse,
  MarketSnapshotResponse,
  RecordedSessionEvent,
  SectorIndexSummary,
  SectorRankChangeEvent,
  Side,
  StockAnalyticsRow,
  TradingWeekBucket,
  UnifiedRecordedRow,
  W1W4RecordEntry,
  WeeklyCatalogResponse,
  WeeklyDaySlot,
} from '../types/market.js';
import { marketEngine } from './marketEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IST_OFFSET_MS = 19800 * 1000;
const RECORD_START_MIN = 9 * 60 + 8; // 09:08 IST (captures 09:08–09:15 pre-open equilibrium + 09:15 open)
const RECORD_END_MIN = 15 * 60 + 30; // 15:30 IST close
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_HYDRATED_LIVE_STOCKS = 120; // Guard against pre-sync/stale startup quotes

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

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

interface PositionalDiskRecord {
  sessionDateIso?: string;
  side?: Side;
  detectedAtMs?: number;
  detectedAtIst?: string;
  highPriorityAtMs?: number | null;
  highPriorityAtIst?: string | null;
  pivotHpAtMs?: number | null;
  pivotHpAtIst?: string | null;
  pivotHpZone?: string | null;
  above70AtMs?: number | null;
  above70AtIst?: string | null;
  above70OptionLtp?: number | null;
  peakScore?: number;
  peakScoreAtIst?: string;
  lastTier?: string;
  tierChangedAtIst?: string;
  detectedScore?: number;
  detectedOptionLtp?: number;
  detectedSpotLtp?: number;
}

interface CandleStreakDiskRecord {
  sessionDateIso?: string;
  side?: Side;
  streak6Ms?: number | null;
  streak6Ist?: string | null;
  streak6OptLtp?: number | null;
  streak7Ms?: number | null;
  streak7Ist?: string | null;
  streak7OptLtp?: number | null;
  streak8Ms?: number | null;
  streak8Ist?: string | null;
  streak8OptLtp?: number | null;
  peakCount?: number;
}

function getIstNow(nowMs = Date.now()) {
  const d = new Date(nowMs + IST_OFFSET_MS);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  const dow = d.getUTCDay();
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  const dateIso = `${yyyy}-${mm}-${dd}`;
  return {
    dateIso,
    timeIst: `${hh}:${mi}:${ss}`,
    dow,
    mins,
    isWeekday: dow >= 1 && dow <= 5,
    isHoliday: NSE_HOLIDAYS.has(dateIso),
    isRecordingHours:
      dow >= 1 &&
      dow <= 5 &&
      !NSE_HOLIDAYS.has(dateIso) &&
      mins >= RECORD_START_MIN &&
      mins <= RECORD_END_MIN,
  };
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function parseIsoUtc(dateIso: string): Date {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function formatUtcIso(d: Date): string {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getMondayOfWeek(dateIso: string): string {
  const d = parseIsoUtc(dateIso);
  const dow = d.getUTCDay(); // 0=Sun, 1=Mon..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + offset);
  return formatUtcIso(d);
}

function getFiveWeekdays(mondayIso: string): string[] {
  const base = parseIsoUtc(mondayIso);
  const out: string[] = [];
  for (let i = 0; i < 5; i++) {
    const d = new Date(base.getTime() + i * 86_400_000);
    out.push(formatUtcIso(d));
  }
  return out;
}

function formatWeekLabel(mondayIso: string, fridayIso: string): string {
  const m = parseIsoUtc(mondayIso);
  const f = parseIsoUtc(fridayIso);
  const mStr = `${String(m.getUTCDate()).padStart(2, '0')} ${MONTHS_SHORT[m.getUTCMonth()]}`;
  const fStr = `${String(f.getUTCDate()).padStart(2, '0')} ${MONTHS_SHORT[f.getUTCMonth()]} ${f.getUTCFullYear()}`;
  return `${mStr} – ${fStr}`;
}

function dayShortFromIso(dateIso: string): string {
  return DAYS_SHORT[parseIsoUtc(dateIso).getUTCDay()] ?? '';
}

function isValidMarketTimeStr(t: string | null | undefined): boolean {
  if (!t || typeof t !== 'string') return false;
  return t >= '09:08:00' && t <= '15:35:00';
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function formatPivotShort(zone: string | null | undefined): string {
  if (!zone) return '';
  return zone
    .replace('OPT_ABOVE_', 'Opt>')
    .replace('OPT_BELOW_', 'Opt<')
    .replace('ABOVE_', '>')
    .replace('BELOW_', '<');
}

function formatSwingCoilShort(s: StockAnalyticsRow | undefined): string {
  if (!s?.swingCoil) return 'NONE';
  return `${s.swingCoil.scoreOf4}/4 ${
    s.swingCoil.triggeredLive
      ? 'TRIGGERED'
      : s.swingCoil.tier === 'READY_4_OF_4'
      ? 'READY'
      : 'COIL'
  }`;
}

function inferAtmStrike(spot: number, stepHint?: number): number {
  const step =
    stepHint && stepHint > 0
      ? stepHint
      : spot >= 5000
      ? 100
      : spot >= 2000
      ? 50
      : spot >= 500
      ? 10
      : spot >= 200
      ? 5
      : 2.5;
  return Math.round(spot / step) * step;
}

function computeDirectionalPct(entry: number | null, target: number | null, side: Side): number | null {
  if (entry === null || target === null || entry <= 0 || target <= 0) return null;
  const raw = ((target - entry) / entry) * 100;
  return round2(side === 'CE' ? raw : -raw);
}

function resolveSectorRankFromRotationLog(
  sector: string,
  side: Side,
  timeIst: string,
  rotationEvents: SectorRankChangeEvent[]
): { rankLabel: string; rank1SinceIst: string } {
  if (!sector || rotationEvents.length === 0) return { rankLabel: '', rank1SinceIst: '' };
  const sideEvents = rotationEvents
    .filter((ev) => ev.side === side && ev.timeIst <= timeIst)
    .sort((a, b) => a.timeIst.localeCompare(b.timeIst));
  if (sideEvents.length === 0) return { rankLabel: '', rank1SinceIst: '' };
  const activeLeader = sideEvents[sideEvents.length - 1];
  const secUpper = sector.toUpperCase();
  const leaderUpper = activeLeader.toSector.toUpperCase();
  if (leaderUpper.includes(secUpper) || secUpper.includes(leaderUpper.replace(/^NIFTY\s+/, ''))) {
    return {
      rankLabel: `${side} #1`,
      rank1SinceIst: activeLeader.timeIst,
    };
  }
  return { rankLabel: '', rank1SinceIst: '' };
}

export class WeeklyArchiveRecorder {
  private readonly dataRoot = path.resolve(__dirname, '../../data');
  private readonly w1w4Dir = path.join(this.dataRoot, 'w1w4-records');
  private readonly positionalDir = path.join(this.dataRoot, 'positional-detections');
  private readonly candleDir = path.join(this.dataRoot, 'candle-streaks');
  private readonly eventsDir = path.join(this.dataRoot, 'session-events');
  private readonly sectorRotationDir = path.join(this.dataRoot, 'sector-rotation');

  private activeDateIso: string;
  private todayEvents = new Map<string, RecordedSessionEvent>();
  private lastPersistMs = 0;

  constructor() {
    try {
      fs.mkdirSync(this.eventsDir, { recursive: true });
    } catch {
      // Ignore read-only filesystem
    }
    this.activeDateIso = getIstNow().dateIso;
    this.loadEventsForDate(this.activeDateIso, true);
  }

  private safeDate(dateIso: string): string | null {
    if (!DATE_RE.test(dateIso)) return null;
    return dateIso;
  }

  private readJsonFile<T>(filePath: string): T | null {
    try {
      if (!fs.existsSync(filePath)) return null;
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
    } catch {
      return null;
    }
  }

  private loadEventsForDate(dateIso: string, setAsActive = false): RecordedSessionEvent[] {
    const safe = this.safeDate(dateIso);
    if (!safe) return [];
    const parsed = this.readJsonFile<RecordedSessionEvent[]>(
      path.join(this.eventsDir, `${safe}.json`)
    );
    const list = Array.isArray(parsed) ? parsed : [];
    if (setAsActive) {
      this.todayEvents.clear();
      for (const ev of list) {
        if (ev && ev.id) this.todayEvents.set(ev.id, ev);
      }
    }
    return list;
  }

  private persistTodayEvents(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastPersistMs < 5000) return;
    this.lastPersistMs = now;
    try {
      fs.mkdirSync(this.eventsDir, { recursive: true });
      const fp = path.join(this.eventsDir, `${this.activeDateIso}.json`);
      const list = Array.from(this.todayEvents.values()).sort((a, b) =>
        a.timeIst.localeCompare(b.timeIst)
      );
      fs.writeFileSync(fp, JSON.stringify(list, null, 2), 'utf8');
    } catch {
      // Ignore write errors
    }
  }

  private extractStockContext(
    s: StockAnalyticsRow,
    sectorByIdx: Map<string, SectorIndexSummary>,
    sectorByName: Map<string, SectorIndexSummary>
  ) {
    const pp = s.positionalPriority;
    const sc = s.strictConfluence;
    const sec = (s.sectorIndex ? sectorByIdx.get(s.sectorIndex) : undefined) ?? sectorByName.get(s.sector);
    const dirRank = s.side === 'CE' ? sec?.ceRank ?? null : sec?.peRank ?? null;
    const sectorRank = dirRank !== null ? `${s.side} #${dirRank}` : null;
    const sectorRank1SinceIst = dirRank === 1 ? sec?.becameRank1AtIst ?? null : null;
    const postOpenMovePct =
      s.openPrice > 0
        ? round2(((s.side === 'CE' ? s.ltp - s.openPrice : s.openPrice - s.ltp) / s.openPrice) * 100)
        : null;
    return {
      sectorRank,
      sectorRank1SinceIst,
      swingCoilStatus: formatSwingCoilShort(s),
      gapPct: round2(s.gapPct),
      postOpenMovePct,
      dailyRsi6: sc ? round2(sc.rsi6Daily) : null,
      intradayRsi15m: s.mtfRsi['15m'] ? round2(s.mtfRsi['15m'].rsi14) : null,
      h1OptRsi5: pp ? round2(pp.rsi5_1hOpt) : null,
      rvol: s.rvolTm20 !== null ? round2(s.rvolTm20) : null,
      rvolPercentile: pp?.rvolPercentile ?? null,
      turnoverCr: round2(s.turnoverCr),
      turnoverPercentile: pp?.turnoverPercentile ?? null,
      supertrendAligned: pp?.dailyTrendChecks.supertrendAligned ?? null,
      optionAboveR1: pp?.optionAbovePivotR1 ?? null,
      levelGuyRoomPts: s.liveRoomPoints !== null ? round2(s.liveRoomPoints) : null,
      levelGuySource: s.targetSource ?? null,
      lotSize: s.lotSize,
    };
  }

  private updateEventLiveOutcomes(
    ev: RecordedSessionEvent,
    liveStock: StockAnalyticsRow,
    nowMs: number
  ): boolean {
    if (!liveStock.isLiveSynced || liveStock.ltp <= 0) return false;
    let changed = false;
    const spotNow = round2(liveStock.ltp);
    const entrySpot = ev.spotLtp > 0 ? ev.spotLtp : spotNow;
    const clockIst = getIstNow(nowMs).timeIst;

    const prevBest = ev.spotBest ?? entrySpot;
    const prevWorst = ev.spotWorst ?? entrySpot;
    const isBetter = ev.side === 'CE' ? spotNow > prevBest : spotNow < prevBest;
    const isWorse = ev.side === 'CE' ? spotNow < prevWorst : spotNow > prevWorst;

    if (ev.spotBest === undefined || isBetter) {
      ev.spotBest = isBetter ? spotNow : prevBest;
      ev.peakPriceTimeIst = clockIst;
      changed = true;
    }
    if (!ev.peakPriceTimeIst) {
      ev.peakPriceTimeIst = ev.timeIst;
    }
    if (ev.spotWorst === undefined || isWorse) {
      ev.spotWorst = isWorse ? spotNow : prevWorst;
      changed = true;
    }

    const strike = ev.atmStrike ?? liveStock.option.strike;
    const lotSize = ev.lotSize ?? liveStock.lotSize;
    ev.atmStrike = strike;
    ev.lotSize = lotSize;
    ev.optionPriceSource = 'ESTIMATED_BS';

    // Price locked ATM strike consistently across Entry / Peak / Worst
    const ivPct = liveStock.option.ivPct;
    const entryOptQuote = marketEngine.estimateOptionPriceForSymbol(ev.symbol, entrySpot, strike, ev.side, ivPct);
    const bestOptQuote = marketEngine.estimateOptionPriceForSymbol(ev.symbol, ev.spotBest, strike, ev.side, ivPct);
    const worstOptQuote = marketEngine.estimateOptionPriceForSymbol(ev.symbol, ev.spotWorst, strike, ev.side, ivPct);

    const optEntry = ev.optionLtp && ev.optionLtp > 0 ? ev.optionLtp : entryOptQuote.price;
    const scale = entryOptQuote.price > 0 ? optEntry / entryOptQuote.price : 1;
    const optBest = round2(Math.max(optEntry, ev.optionBest ?? optEntry, bestOptQuote.price * scale));
    const optWorst = round2(Math.max(0.15, Math.min(optEntry, worstOptQuote.price * scale)));

    // Peak-only recording policy: record Peak Spot, Peak Option, and Peak 1-Lot Profit monotonically
    const bestLotPnlRs = Math.max(0, ev.bestLotPnlRs ?? 0, Math.round((optBest - optEntry) * lotSize));
    const maxDrawdownLotPnlRs = Math.min(0, Math.round((optWorst - optEntry) * lotSize));
    const holdMinutes = round2(Math.max(0, (nowMs - ev.tsMs) / 60_000));

    if (
      ev.spotLatest !== ev.spotBest ||
      ev.optionLatest !== optBest ||
      ev.optionBest !== optBest ||
      ev.optionWorst !== optWorst ||
      ev.latestLotPnlRs !== bestLotPnlRs ||
      ev.bestLotPnlRs !== bestLotPnlRs
    ) {
      ev.spotLatest = ev.spotBest;
      ev.optionLtp = round2(optEntry);
      ev.optionLatest = optBest;
      ev.optionBest = optBest;
      ev.optionWorst = optWorst;
      ev.latestLotPnlRs = bestLotPnlRs;
      ev.bestLotPnlRs = bestLotPnlRs;
      ev.maxDrawdownLotPnlRs = maxDrawdownLotPnlRs;
      ev.holdMinutes = holdMinutes;
      ev.lastUpdatedMs = nowMs;
      changed = true;
    }

    return changed;
  }

  public recordSnapshot(snapshot: MarketSnapshotResponse): void {
    const nowMs = Date.now();
    const clock = getIstNow(nowMs);

    if (clock.dateIso !== this.activeDateIso) {
      this.persistTodayEvents(true);
      this.activeDateIso = clock.dateIso;
      this.loadEventsForDate(this.activeDateIso, true);
    }

    if (!clock.isRecordingHours) return;
    // Strict hydration guard: never log events until >=120 real live NSE stocks have synced
    if (!snapshot || snapshot.realPriceCount < MIN_HYDRATED_LIVE_STOCKS) return;

    const sectorByIdx = new Map(snapshot.sectorIndices.map((sec) => [sec.indexName, sec]));
    const sectorByName = new Map(snapshot.sectorIndices.map((sec) => [sec.sector, sec]));
    const liveBySymbol = new Map<string, StockAnalyticsRow>();
    for (const s of snapshot.stocks) {
      if (s.isLiveSynced) liveBySymbol.set(s.symbol, s);
    }

    let dirty = false;

    // 0) Continuously update Spot MFE/MAE/Latest & 1-Lot Option P&L for EVERY already-recorded event today
    for (const ev of this.todayEvents.values()) {
      const liveRow = liveBySymbol.get(ev.symbol);
      if (liveRow && this.updateEventLiveOutcomes(ev, liveRow, nowMs)) {
        dirty = true;
      }
    }

    for (const s of snapshot.stocks) {
      if (!s.isLiveSynced) continue;

      // 1) Record IMP Positional GOLD (HIGH_PRIORITY) & STRENGTHENING live arrivals
      const pp = s.positionalPriority;
      if (pp && (pp.tier === 'HIGH_PRIORITY' || pp.tier === 'STRENGTHENING')) {
        const isGold = pp.tier === 'HIGH_PRIORITY';
        const evId = `${isGold ? 'GOLD' : 'STR'}:${s.symbol}:${s.side}`;
        const existing = this.todayEvents.get(evId);
        const pivotStr = `${formatPivotShort(pp.pivotBreakoutZone)} · ${formatPivotShort(pp.optionPivotZone)}`.trim();
        const condStr = `${pp.sevenConditionScore}/7`;

        if (!existing) {
          const eventTime =
            isGold && isValidMarketTimeStr(pp.highPriorityAtIst)
              ? pp.highPriorityAtIst!
              : isValidMarketTimeStr(pp.detectedAtIst)
              ? pp.detectedAtIst!
              : clock.timeIst;
          const ctx = this.extractStockContext(s, sectorByIdx, sectorByName);
          const spotEntry = round2(s.ltp);
          const optEntry = round2(s.option.ltp);
          this.todayEvents.set(evId, {
            id: evId,
            date: clock.dateIso,
            timeIst: eventTime,
            tsMs: nowMs,
            lastUpdatedMs: nowMs,
            category: isGold ? 'IMP_GOLD' : 'IMP_STRENGTHENING',
            symbol: s.symbol,
            side: s.side,
            sector: s.sector,
            stageLabel: isGold ? `GOLD #${pp.rank} (${condStr})` : `STRENGTHENING #${pp.rank} (${condStr})`,
            spotLtp: spotEntry,
            spotBest: spotEntry,
            spotWorst: spotEntry,
            spotLatest: spotEntry,
            atmStrike: s.option.strike,
            optionLtp: optEntry,
            optionBest: optEntry,
            optionWorst: optEntry,
            optionLatest: optEntry,
            optionPriceSource: 'ESTIMATED_BS',
            score: pp.totalScore,
            conditions: condStr,
            cashPivot: pp.pivotBreakoutZone,
            optionPivot: pp.optionPivotZone,
            ...ctx,
            holdMinutes: 0,
            bestLotPnlRs: 0,
            latestLotPnlRs: 0,
            maxDrawdownLotPnlRs: 0,
            details: `${isGold ? 'IMP GOLD' : 'STRENGTHENING'} @ ${eventTime} IST · Score ${pp.totalScore}/100 (${condStr}) · ${pivotStr} · RVOL ${ctx.rvol ?? '—'}x (p${ctx.rvolPercentile ?? '—'}) · Turn ₹${ctx.turnoverCr ?? '—'}Cr · Spot ₹${spotEntry.toFixed(2)} · Opt ₹${optEntry.toFixed(2)}`,
          });
          dirty = true;
        } else if (pp.totalScore > (existing.score ?? 0)) {
          existing.score = pp.totalScore;
          existing.details = `${isGold ? 'IMP GOLD' : 'STRENGTHENING'} @ ${existing.timeIst} IST · Peak Score ${pp.totalScore}/100 (${condStr}) · ${pivotStr} · Spot ₹${existing.spotLtp.toFixed(2)} → ₹${(existing.spotBest ?? s.ltp).toFixed(2)} · Opt ₹${(existing.optionLtp ?? s.option.ltp).toFixed(2)} → ₹${(existing.optionBest ?? s.option.ltp).toFixed(2)} · Best 1L ₹${existing.bestLotPnlRs ?? 0}`;
          dirty = true;
        }
      }

      // 2) Record 6/8, 7/8, 8/8 Candle Momentum milestones with complete context & live outcome tracking
      const sc = s.strictConfluence;
      if (sc && sc.m5StreakSide && sc.m5StreakPeakCount >= 6) {
        const milestone = Math.min(8, Math.max(sc.m5StreakActiveCount, sc.m5StreakPeakCount));
        const evId = `CANDLE_${milestone}:${s.symbol}:${sc.m5StreakSide}`;
        if (!this.todayEvents.has(evId)) {
          const rawStreakIst =
            milestone >= 8
              ? sc.m5Streak8AtIst
              : milestone === 7
              ? sc.m5Streak7AtIst
              : sc.m5Streak6AtIst;
          const eventTime = isValidMarketTimeStr(rawStreakIst)
            ? rawStreakIst!
            : isValidMarketTimeStr(sc.m5StreakLatestAtIst)
            ? sc.m5StreakLatestAtIst!
            : clock.timeIst;
          const optPrice = round2(sc.m5StreakOptionLtpAtAlign ?? s.option.ltp);
          const spotPrice = round2(sc.m5StreakSpotAtAppear ?? s.ltp);
          const ctx = this.extractStockContext(s, sectorByIdx, sectorByName);
          this.todayEvents.set(evId, {
            id: evId,
            date: clock.dateIso,
            timeIst: eventTime,
            tsMs: nowMs,
            lastUpdatedMs: nowMs,
            category: 'CANDLE_STREAK',
            symbol: s.symbol,
            side: sc.m5StreakSide,
            sector: s.sector,
            stageLabel: `${milestone}/8 CANDLES (${sc.m5StreakSide})`,
            spotLtp: spotPrice,
            spotBest: spotPrice,
            spotWorst: spotPrice,
            spotLatest: round2(s.ltp),
            atmStrike: s.option.strike,
            optionLtp: optPrice,
            optionBest: optPrice,
            optionWorst: optPrice,
            optionLatest: round2(s.option.ltp),
            optionPriceSource: 'ESTIMATED_BS',
            score: pp?.totalScore ?? null,
            conditions: `${milestone}/8 5m RSI`,
            cashPivot: pp?.pivotBreakoutZone ?? null,
            optionPivot: pp?.optionPivotZone ?? null,
            ...ctx,
            holdMinutes: 0,
            bestLotPnlRs: 0,
            latestLotPnlRs: 0,
            maxDrawdownLotPnlRs: 0,
            details: `${milestone}/8 Candle Streak @ ${eventTime} IST · Spot ₹${spotPrice.toFixed(2)} · Opt ₹${optPrice.toFixed(2)} · RVOL ${ctx.rvol ?? '—'}x`,
          });
          dirty = true;
        }
      }
    }

    // 3) Record live Breakout / Confluence / Room Alerts with full context
    for (const al of snapshot.alerts) {
      if (!al || !al.symbol || !isValidMarketTimeStr(al.timestampIst)) continue;
      const evId = `ALERT:${al.category}:${al.symbol}:${al.side}:${al.timestampIst}`;
      if (!this.todayEvents.has(evId)) {
        const stockRow = liveBySymbol.get(al.symbol);
        if (!stockRow) continue;
        const ctx = this.extractStockContext(stockRow, sectorByIdx, sectorByName);
        const spotEntry = round2(stockRow.ltp);
        const optEntry = round2(al.optionLtp ?? stockRow.option.ltp);
        this.todayEvents.set(evId, {
          id: evId,
          date: clock.dateIso,
          timeIst: al.timestampIst,
          tsMs: nowMs,
          lastUpdatedMs: nowMs,
          category: 'ALERT',
          symbol: al.symbol,
          side: al.side,
          sector: al.sector || stockRow.sector || '',
          stageLabel: `${al.category} · ${al.priority}`,
          spotLtp: spotEntry,
          spotBest: spotEntry,
          spotWorst: spotEntry,
          spotLatest: spotEntry,
          atmStrike: stockRow.option.strike,
          optionLtp: optEntry,
          optionBest: optEntry,
          optionWorst: optEntry,
          optionLatest: optEntry,
          optionPriceSource: 'ESTIMATED_BS',
          score: al.score ?? stockRow.positionalPriority?.totalScore ?? null,
          conditions: al.mtfRsiConfluence || null,
          cashPivot: stockRow.positionalPriority?.pivotBreakoutZone ?? null,
          optionPivot: stockRow.positionalPriority?.optionPivotZone ?? null,
          ...ctx,
          rvol:
            al.rvolTm20 !== null && al.rvolTm20 !== undefined
              ? round2(al.rvolTm20)
              : ctx.rvol,
          holdMinutes: 0,
          bestLotPnlRs: 0,
          latestLotPnlRs: 0,
          maxDrawdownLotPnlRs: 0,
          details: `${al.headline}${al.reasonSummary ? ` — ${al.reasonSummary}` : ''}`,
        });
        dirty = true;
      }
    }

    if (dirty) {
      this.persistTodayEvents(false);
    }
  }

  private collectDatesFromDir(dirPath: string): string[] {
    const dates: string[] = [];
    try {
      if (!fs.existsSync(dirPath)) return dates;
      for (const name of fs.readdirSync(dirPath)) {
        const m = name.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
        if (m) dates.push(m[1]);
      }
    } catch {
      // Ignore read errors
    }
    return dates;
  }

  public getAllSavedDates(): string[] {
    const set = new Set<string>();
    for (const dir of [this.w1w4Dir, this.positionalDir, this.candleDir, this.eventsDir]) {
      for (const d of this.collectDatesFromDir(dir)) {
        const counts = this.getDayCounts(d);
        if (counts.totalRecorded > 0) {
          set.add(d);
        }
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }

  private loadDayRawData(dateIso: string): {
    w1w4: W1W4RecordEntry[];
    positional: Record<string, PositionalDiskRecord>;
    candles: Record<string, CandleStreakDiskRecord>;
    events: RecordedSessionEvent[];
    sectorRotation: SectorRankChangeEvent[];
  } {
    const safe = this.safeDate(dateIso);
    if (!safe) {
      return { w1w4: [], positional: {}, candles: {}, events: [], sectorRotation: [] };
    }
    const w1w4Raw = this.readJsonFile<W1W4RecordEntry[]>(path.join(this.w1w4Dir, `${safe}.json`));
    const posRaw = this.readJsonFile<Record<string, PositionalDiskRecord>>(
      path.join(this.positionalDir, `${safe}.json`)
    );
    const candleRaw = this.readJsonFile<Record<string, CandleStreakDiskRecord>>(
      path.join(this.candleDir, `${safe}.json`)
    );
    const rotRaw = this.readJsonFile<SectorRankChangeEvent[]>(
      path.join(this.sectorRotationDir, `${safe}.json`)
    );
    const events =
      safe === this.activeDateIso
        ? Array.from(this.todayEvents.values())
        : this.loadEventsForDate(safe, false);

    return {
      w1w4: Array.isArray(w1w4Raw) ? w1w4Raw : [],
      positional: posRaw && typeof posRaw === 'object' ? posRaw : {},
      candles: candleRaw && typeof candleRaw === 'object' ? candleRaw : {},
      events,
      sectorRotation: Array.isArray(rotRaw) ? rotRaw : [],
    };
  }

  private isActionablePositionalDiskRecord(rec: PositionalDiskRecord): boolean {
    return (
      rec.lastTier === 'HIGH_PRIORITY' ||
      rec.lastTier === 'STRENGTHENING' ||
      Boolean(rec.highPriorityAtIst && isValidMarketTimeStr(rec.highPriorityAtIst))
    );
  }

  private getDayCounts(dateIso: string): {
    w1w4Count: number;
    goldCount: number;
    positionalCount: number;
    candleStreakCount: number;
    alertEventCount: number;
    totalRecorded: number;
  } {
    const raw = this.loadDayRawData(dateIso);
    const w1w4Count = raw.w1w4.length;
    const actionablePos = Object.values(raw.positional).filter((p) =>
      this.isActionablePositionalDiskRecord(p)
    );
    const posGold = actionablePos.filter(
      (p) => p.lastTier === 'HIGH_PRIORITY' || Boolean(p.highPriorityAtIst)
    ).length;
    const evGold = raw.events.filter((e) => e.category === 'IMP_GOLD').length;
    const goldCount = Math.max(posGold, evGold);
    const positionalCount = actionablePos.length;
    const candleStreakCount = Object.keys(raw.candles).length;
    const alertEventCount = raw.events.filter((e) => e.category === 'ALERT').length;
    const totalRecorded = w1w4Count + positionalCount + candleStreakCount + raw.events.length;
    return {
      w1w4Count,
      goldCount,
      positionalCount,
      candleStreakCount,
      alertEventCount,
      totalRecorded,
    };
  }

  public getWeeklyCatalog(): WeeklyCatalogResponse {
    const clock = getIstNow();
    const savedDates = this.getAllSavedDates();
    const currentMonday = getMondayOfWeek(clock.dateIso);

    const mondaySet = new Set<string>([currentMonday]);
    for (const d of savedDates) {
      mondaySet.add(getMondayOfWeek(d));
    }

    const sortedMondays = Array.from(mondaySet).sort((a, b) => b.localeCompare(a));
    let totalRecordedItems = 0;

    const buildDaySlot = (dateIso: string): WeeklyDaySlot => {
      const counts = this.getDayCounts(dateIso);
      const dt = parseIsoUtc(dateIso);
      return {
        dateIso,
        dayNum: dateIso.slice(8, 10),
        monthShort: MONTHS_SHORT[dt.getUTCMonth()] ?? '',
        dayShort: dayShortFromIso(dateIso),
        isToday: dateIso === clock.dateIso,
        isHoliday: NSE_HOLIDAYS.has(dateIso),
        hasData: counts.totalRecorded > 0,
        ...counts,
      };
    };

    const weeks: TradingWeekBucket[] = sortedMondays.map((mondayIso) => {
      const fiveDays = getFiveWeekdays(mondayIso);
      const fridayIso = fiveDays[4];
      const days: WeeklyDaySlot[] = fiveDays.map((dateIso) => buildDaySlot(dateIso));

      const w1w4Count = days.reduce((s, d) => s + d.w1w4Count, 0);
      const goldCount = days.reduce((s, d) => s + d.goldCount, 0);
      const candleStreakCount = days.reduce((s, d) => s + d.candleStreakCount, 0);
      const alertEventCount = days.reduce((s, d) => s + d.alertEventCount, 0);
      const totalRecorded = days.reduce((s, d) => s + d.totalRecorded, 0);
      totalRecordedItems += totalRecorded;

      return {
        weekStart: mondayIso,
        weekEnd: fridayIso,
        weekLabel: formatWeekLabel(mondayIso, fridayIso),
        dayRangeShort: days.map((d) => d.dayNum).join(' · '),
        isCurrentWeek: mondayIso === currentMonday,
        savedDaysCount: days.filter((d) => d.hasData).length,
        totalRecorded,
        w1w4Count,
        goldCount,
        candleStreakCount,
        alertEventCount,
        days,
      };
    });

    const last5Dates = savedDates.slice(0, 5).sort((a, b) => a.localeCompare(b));
    const last5Sessions: WeeklyDaySlot[] = last5Dates.map((dateIso) => buildDaySlot(dateIso));

    return {
      todayIso: clock.dateIso,
      istTime: clock.timeIst,
      isRecordingNow: clock.isRecordingHours,
      recordingWindowLabel: 'Mon–Fri · 09:08–15:30 IST (Pre-Open + Live)',
      totalSavedDays: savedDates.length,
      totalWeeks: weeks.length,
      totalRecordedItems,
      savedDates,
      last5Sessions,
      weeks,
    };
  }

  /**
   * Retroactively enriches any historical or live record (Positional / Candle Streak / Alert)
   * with Sector, Lot Size, ATM Strike, RVOL, Turnover, Gap %, Daily RSI(6), Spot MFE/MAE/Close,
   * and 1-Lot Option P&L while guarding against pre-hydration price glitches.
   */
  private enrichOutcomes(params: {
    symbol: string;
    side: Side;
    dateIso: string;
    timeIst: string;
    spotAtDetectRaw: number | null;
    optAtDetectRaw: number | null;
    atmStrikeRaw: number | null;
    w1w4Match?: W1W4RecordEntry;
    liveEv?: RecordedSessionEvent;
    rotationEvents: SectorRankChangeEvent[];
  }) {
    const { symbol, side, dateIso, timeIst, w1w4Match, liveEv, rotationEvents } = params;
    const hist = marketEngine.getHistoricalSessionContext(symbol, dateIso);

    const sector = liveEv?.sector || w1w4Match?.sector || hist?.sector || '';
    const lotSize = liveEv?.lotSize ?? w1w4Match?.lotSize ?? hist?.lotSize ?? null;

    // Sanitize pre-hydration stale spot prices (e.g. >28% outside the real daily OHLC range)
    let spotAtDetect = params.spotAtDetectRaw;
    let hadPriceGlitch = false;
    if (hist && hist.low && hist.high && hist.low > 0 && hist.high > 0) {
      const validLo = hist.low * 0.72;
      const validHi = hist.high * 1.28;
      if (spotAtDetect === null || spotAtDetect < validLo || spotAtDetect > validHi) {
        if (spotAtDetect !== null) hadPriceGlitch = true;
        spotAtDetect = w1w4Match?.entryPrice ?? hist.open ?? hist.close;
      }
    } else if (spotAtDetect === null) {
      spotAtDetect = w1w4Match?.entryPrice ?? hist?.open ?? hist?.currentSpot ?? null;
    }

    // Determine Best (MFE), Worst (MAE), and Latest/Close spot prices
    let spotBest: number | null =
      liveEv?.spotBest ??
      w1w4Match?.bestPrice ??
      (hist ? (side === 'CE' ? hist.high : hist.low) : null) ??
      spotAtDetect;
    let spotWorst: number | null =
      liveEv?.spotWorst ??
      w1w4Match?.worstPrice ??
      (hist ? (side === 'CE' ? hist.low : hist.high) : null) ??
      spotAtDetect;
    let spotLatest: number | null =
      liveEv?.spotLatest ?? w1w4Match?.currentPrice ?? hist?.close ?? spotAtDetect;

    // Enforce monotonicity: Best >= Entry >= Worst in trade direction
    if (spotAtDetect !== null) {
      if (spotBest !== null) {
        spotBest = side === 'CE' ? Math.max(spotAtDetect, spotBest) : Math.min(spotAtDetect, spotBest);
      }
      if (spotWorst !== null) {
        spotWorst = side === 'CE' ? Math.min(spotAtDetect, spotWorst) : Math.max(spotAtDetect, spotWorst);
      }
    }

    const spotMfePct = computeDirectionalPct(spotAtDetect, spotBest, side);
    const spotMaePct = computeDirectionalPct(spotAtDetect, spotWorst, side);
    const spotNetPct = computeDirectionalPct(spotAtDetect, spotLatest, side);

    const atmStrike =
      params.atmStrikeRaw ??
      liveEv?.atmStrike ??
      w1w4Match?.atmStrike ??
      (spotAtDetect !== null ? inferAtmStrike(spotAtDetect, hist?.strikeStep) : hist?.currentStrike ?? null);

    // Compute consistent locked-strike Option Entry / Best / Worst / Latest & 1-Lot P&L
    let optAtDetect = params.optAtDetectRaw;
    let optBest: number | null = liveEv?.optionBest ?? null;
    let optWorst: number | null = liveEv?.optionWorst ?? null;
    let optLatest: number | null = liveEv?.optionLatest ?? null;
    let bestLotPnlRs: number | null = liveEv?.bestLotPnlRs ?? null;
    let estLotPnlRs: number | null = liveEv?.latestLotPnlRs ?? null;
    let maxDrawdownLotPnlRs: number | null = liveEv?.maxDrawdownLotPnlRs ?? null;

    if (spotAtDetect !== null && atmStrike !== null && atmStrike > 0) {
      const iv = w1w4Match?.entryIvPct ?? hist?.currentIvPct ?? undefined;
      const qEntry = marketEngine.estimateOptionPriceForSymbol(symbol, spotAtDetect, atmStrike, side, iv);
      const qBest =
        spotBest !== null
          ? marketEngine.estimateOptionPriceForSymbol(symbol, spotBest, atmStrike, side, iv)
          : qEntry;
      const qWorst =
        spotWorst !== null
          ? marketEngine.estimateOptionPriceForSymbol(symbol, spotWorst, atmStrike, side, iv)
          : qEntry;
      const qLatest =
        spotLatest !== null
          ? marketEngine.estimateOptionPriceForSymbol(symbol, spotLatest, atmStrike, side, iv)
          : qEntry;

      const resolvedLot = lotSize ?? qEntry.lotSize;
      // Discard corrupted option price if spot had a pre-hydration glitch or opt is unreasonable
      if (hadPriceGlitch || optAtDetect === null || optAtDetect <= 0) {
        optAtDetect = qEntry.price;
      }
      const scale = qEntry.price > 0 ? optAtDetect / qEntry.price : 1;
      if (optLatest === null) optLatest = round2(Math.max(0.15, qLatest.price * scale));
      if (optBest === null) optBest = round2(Math.max(optAtDetect, optLatest, qBest.price * scale));
      if (optWorst === null) optWorst = round2(Math.max(0.15, Math.min(optAtDetect, optLatest, qWorst.price * scale)));

      if (resolvedLot && resolvedLot > 0) {
        if (bestLotPnlRs === null) {
          bestLotPnlRs = Math.max(0, Math.round((optBest - optAtDetect) * resolvedLot));
        }
        // Peak-only recording policy: recorded profit is Peak Profit
        estLotPnlRs = bestLotPnlRs;
        if (maxDrawdownLotPnlRs === null) {
          maxDrawdownLotPnlRs = Math.min(0, Math.round((optWorst - optAtDetect) * resolvedLot));
        }
      }
    }

    const rvol = liveEv?.rvol ?? w1w4Match?.entryRvol ?? hist?.dayRvol ?? null;
    const turnoverCr = liveEv?.turnoverCr ?? w1w4Match?.entryTurnoverCr ?? hist?.turnoverCr ?? null;
    const gapPct = liveEv?.gapPct ?? w1w4Match?.entryGapPct ?? hist?.gapPct ?? null;
    const postOpenMovePct =
      liveEv?.postOpenMovePct ?? w1w4Match?.entryFromOpenPct ?? hist?.postOpenMovePct ?? null;
    const dailyRsi6 = liveEv?.dailyRsi6 ?? w1w4Match?.entryDailyRsi6 ?? hist?.dailyRsi6 ?? null;
    const rotInfo = resolveSectorRankFromRotationLog(sector, side, timeIst, rotationEvents);
    const sectorRank = liveEv?.sectorRank || w1w4Match?.entrySectorRank || rotInfo.rankLabel;
    const sectorRank1SinceIst =
      liveEv?.sectorRank1SinceIst || w1w4Match?.entrySectorRank1SinceIst || rotInfo.rank1SinceIst;
    const peakPriceTimeIst = liveEv?.peakPriceTimeIst ?? w1w4Match?.peakPriceTimeIst ?? timeIst;

    return {
      sector,
      lotSize,
      spotAtDetect: spotAtDetect !== null ? round2(spotAtDetect) : null,
      spotBest: spotBest !== null ? round2(spotBest) : null,
      spotWorst: spotWorst !== null ? round2(spotWorst) : null,
      spotLatest: spotBest !== null ? round2(spotBest) : null,
      spotMfePct,
      spotMaePct,
      spotNetPct: spotMfePct,
      atmStrike,
      optAtDetect: optAtDetect !== null ? round2(optAtDetect) : null,
      optBest: optBest !== null ? round2(optBest) : null,
      optWorst: optWorst !== null ? round2(optWorst) : null,
      optLatest: optBest !== null ? round2(optBest) : null,
      optPriceSource: liveEv?.optionPriceSource ?? w1w4Match?.optionPriceSource ?? 'ESTIMATED_BS',
      peakPriceTimeIst,
      bestLotPnlRs,
      estLotPnlRs: bestLotPnlRs,
      maxDrawdownLotPnlRs,
      rvol,
      rvolPercentile: liveEv?.rvolPercentile ?? w1w4Match?.entryRvolPercentile ?? null,
      turnoverCr,
      turnoverPercentile: liveEv?.turnoverPercentile ?? w1w4Match?.entryTurnoverPercentile ?? null,
      gapPct,
      postOpenMovePct,
      dailyRsi6,
      intradayRsi15m: liveEv?.intradayRsi15m ?? w1w4Match?.entryRsi15m ?? null,
      h1OptRsi5: liveEv?.h1OptRsi5 ?? w1w4Match?.entryH1OptRsi5 ?? null,
      supertrendAligned:
        liveEv?.supertrendAligned === true || w1w4Match?.entrySupertrendAligned === true
          ? 'YES'
          : liveEv?.supertrendAligned === false || w1w4Match?.entrySupertrendAligned === false
          ? 'NO'
          : '',
      optionAboveR1:
        liveEv?.optionAboveR1 === true || w1w4Match?.entryOptionAboveR1 === true
          ? 'YES'
          : liveEv?.optionAboveR1 === false || w1w4Match?.entryOptionAboveR1 === false
          ? 'NO'
          : '',
      swingCoilStatus: liveEv?.swingCoilStatus || w1w4Match?.entrySwingCoil || '',
      levelGuyRoomPts: liveEv?.levelGuyRoomPts ?? w1w4Match?.levelGuyRoomPts ?? null,
      sectorRank,
      sectorRank1SinceIst,
      holdMinutes: liveEv?.holdMinutes ?? (w1w4Match ? round2(w1w4Match.totalMinutes) : null),
      hadPriceGlitch,
    };
  }

  public buildUnifiedRowsForDate(dateIso: string): UnifiedRecordedRow[] {
    const safe = this.safeDate(dateIso);
    if (!safe) return [];
    const mondayIso = getMondayOfWeek(safe);
    const fiveDays = getFiveWeekdays(mondayIso);
    const fridayIso = fiveDays[4];
    const weekLabel = formatWeekLabel(mondayIso, fridayIso);
    const dayShort = dayShortFromIso(safe);

    const raw = this.loadDayRawData(safe);
    const rows: UnifiedRecordedRow[] = [];

    const w1w4BySymSide = new Map<string, W1W4RecordEntry>();
    for (const r of raw.w1w4) {
      w1w4BySymSide.set(`${r.symbol}:${r.side}`, r);
    }

    // 1) W1–W4 Window Records (with separate W1/W2/W3/W4 entry time columns + full MFE/MAE/context)
    for (const r of raw.w1w4) {
      const winPath = (r.windowsVisited ?? [r.firstWindow]).join(' → ');
      const wt = r.windowEntryTimes ?? { [r.firstWindow]: r.entryTimeIst };
      const winTimes = Object.entries(wt)
        .map(([w, t]) => `${w}@${t}`)
        .join(', ');
      const latestReEntry =
        r.currentWindowSinceIst && r.currentWindowSinceIst !== r.entryTimeIst
          ? r.currentWindowSinceIst
          : '';
      const hist = marketEngine.getHistoricalSessionContext(r.symbol, safe);
      const rotInfo = resolveSectorRankFromRotationLog(r.sector, r.side, r.entryTimeIst, raw.sectorRotation);
      const iv = r.entryIvPct ?? hist?.currentIvPct ?? undefined;
      let optWorst = r.atmOptionWorstEst ?? null;
      let maxDdLot = r.maxDrawdownLotPnlRs ?? null;
      if ((optWorst === null || maxDdLot === null) && r.atmStrike > 0 && r.worstPrice > 0) {
        const qWorst = marketEngine.estimateOptionPriceForSymbol(r.symbol, r.worstPrice, r.atmStrike, r.side, iv);
        const qEntry = marketEngine.estimateOptionPriceForSymbol(r.symbol, r.entryPrice, r.atmStrike, r.side, iv);
        const scale = qEntry.price > 0 ? r.atmOptionEntryEst / qEntry.price : 1;
        optWorst = round2(Math.max(0.15, Math.min(r.atmOptionEntryEst, qWorst.price * scale)));
        const lot = r.lotSize ?? hist?.lotSize ?? qEntry.lotSize;
        maxDdLot = Math.min(0, r.estLotPnlRs ?? 0, Math.round((optWorst - r.atmOptionEntryEst) * lot));
      }

      rows.push({
        weekStart: mondayIso,
        weekEnd: fridayIso,
        weekLabel,
        date: safe,
        dayShort,
        timeIst: r.entryTimeIst,
        category: 'W1_W4_WINDOW',
        symbol: r.symbol,
        side: r.side,
        sector: r.sector,
        sectorRank: r.entrySectorRank || rotInfo.rankLabel,
        sectorRank1SinceIst: r.entrySectorRank1SinceIst || rotInfo.rank1SinceIst,
        stageOrWindow: `${r.firstWindow} (${r.active ? `ACTIVE ${r.currentWindow ?? r.firstWindow}` : `EXITED ${r.exitTimeIst ?? ''}`})`,
        w1FirstTimeIst: wt.W1 ?? '',
        w2FirstTimeIst: wt.W2 ?? '',
        w3FirstTimeIst: wt.W3 ?? '',
        w4FirstTimeIst: wt.W4 ?? '',
        latestReEntryTimeIst: latestReEntry,
        reEntryCount: r.reEntryCount ?? 0,
        w1Min: round2(r.minutesInW1 ?? 0),
        w2Min: round2(r.minutesInW2 ?? 0),
        w3Min: round2(r.minutesInW3 ?? 0),
        w4Min: round2(r.minutesInW4 ?? 0),
        swingCoilStatus: r.entrySwingCoil ?? '',
        gapPct: r.entryGapPct ?? hist?.gapPct ?? null,
        postOpenMovePct: r.entryFromOpenPct ?? hist?.postOpenMovePct ?? null,
        dailyRsi6: r.entryDailyRsi6 ?? hist?.dailyRsi6 ?? null,
        intradayRsi15m: r.entryRsi15m ?? null,
        h1OptRsi5: r.entryH1OptRsi5 ?? null,
        rvol: r.entryRvol ?? hist?.dayRvol ?? null,
        rvolPercentile: r.entryRvolPercentile ?? null,
        turnoverCr: r.entryTurnoverCr ?? hist?.turnoverCr ?? null,
        turnoverPercentile: r.entryTurnoverPercentile ?? null,
        supertrendAligned:
          r.entrySupertrendAligned === true ? 'YES' : r.entrySupertrendAligned === false ? 'NO' : '',
        optionAboveR1:
          r.entryOptionAboveR1 === true ? 'YES' : r.entryOptionAboveR1 === false ? 'NO' : '',
        levelGuyRoomPts: r.levelGuyRoomPts ?? null,
        spotAtDetect: round2(r.entryPrice),
        spotLatestOrBest: round2(r.bestPrice),
        spotWorst: round2(r.worstPrice),
        spotLatest: round2(r.bestPrice),
        spotMfePct: round2(r.bestMovePct),
        spotMaePct: round2(r.worstMovePct),
        spotNetPct: round2(r.bestMovePct),
        atmStrike: r.atmStrike,
        lotSize: r.lotSize ?? hist?.lotSize ?? null,
        optAtDetect: round2(r.atmOptionEntryEst),
        optLatestOrBest: round2(r.atmOptionBestEst ?? r.atmOptionCurrentEst),
        optWorst,
        optLatest: round2(r.atmOptionBestEst ?? r.atmOptionCurrentEst),
        optPriceSource: r.optionPriceSource ?? 'ESTIMATED_BS',
        score: r.peakActivityScore ?? r.entryActivityScore ?? r.entryBreakoutScore ?? null,
        conditions: r.levelGuyValid ? `LevelGuy Valid (${r.levelGuyTargetSource ?? 'ZGL'})` : 'LevelGuy Thin/None',
        pivotSummary: `Path: ${winPath}`,
        holdMinutes: round2(r.totalMinutes),
        peakPriceTimeIst: r.peakPriceTimeIst ?? r.entryTimeIst,
        estLotPnlRs: Math.max(0, r.bestEstLotPnlRs ?? r.estLotPnlRs ?? 0),
        bestLotPnlRs: Math.max(0, r.bestEstLotPnlRs ?? r.estLotPnlRs ?? 0),
        maxDrawdownLotPnlRs: maxDdLot,
        isSub1mFlicker: !r.active && r.totalMinutes < 1.0 ? 'YES' : 'NO',
        details: `Arrived ${r.entryTimeIst} IST (${winTimes}) · Hold ${r.totalMinutes.toFixed(1)}m · Peak +${r.bestMovePct.toFixed(2)}% @ ${r.peakPriceTimeIst ?? r.entryTimeIst} · Peak 1-Lot Profit +₹${Math.max(0, r.bestEstLotPnlRs ?? 0).toLocaleString('en-IN')}`,
      });
    }

    // Track recorded live GOLD/STR & Candle Streak events so we merge seamlessly without duplicates
    const liveEventByPosKey = new Map<string, RecordedSessionEvent>();
    const liveEventByCandleKey = new Map<string, RecordedSessionEvent>();
    for (const ev of raw.events) {
      if (ev.category === 'IMP_GOLD' || ev.category === 'IMP_STRENGTHENING') {
        liveEventByPosKey.set(`${ev.symbol}:${ev.side}`, ev);
      } else if (ev.category === 'CANDLE_STREAK') {
        liveEventByCandleKey.set(`${ev.symbol}:${ev.side}`, ev);
      }
    }

    // 2) IMP Positional & GOLD Detections (only actionable HIGH_PRIORITY / STRENGTHENING, fully enriched)
    for (const [key, rec] of Object.entries(raw.positional)) {
      if (!this.isActionablePositionalDiskRecord(rec)) continue;
      const parts = key.split(':');
      const symbol = parts.length >= 3 ? parts[1] : parts[0];
      const side: Side = rec.side === 'PE' || parts[2] === 'PE' ? 'PE' : 'CE';
      const isGold = rec.lastTier === 'HIGH_PRIORITY' || Boolean(rec.highPriorityAtIst);
      const detTime = isValidMarketTimeStr(rec.highPriorityAtIst)
        ? rec.highPriorityAtIst!
        : isValidMarketTimeStr(rec.detectedAtIst)
        ? rec.detectedAtIst!
        : '09:15:00';
      const peakTime = isValidMarketTimeStr(rec.peakScoreAtIst) ? rec.peakScoreAtIst! : detTime;
      const liveEv = liveEventByPosKey.get(`${symbol}:${side}`);
      const w1w4Match = w1w4BySymSide.get(`${symbol}:${side}`);

      const en = this.enrichOutcomes({
        symbol,
        side,
        dateIso: safe,
        timeIst: detTime,
        spotAtDetectRaw:
          typeof rec.detectedSpotLtp === 'number' ? rec.detectedSpotLtp : liveEv?.spotLtp ?? null,
        optAtDetectRaw:
          typeof rec.detectedOptionLtp === 'number' ? rec.detectedOptionLtp : liveEv?.optionLtp ?? null,
        atmStrikeRaw: liveEv?.atmStrike ?? null,
        w1w4Match,
        liveEv,
        rotationEvents: raw.sectorRotation,
      });

      const wt = w1w4Match?.windowEntryTimes ?? (w1w4Match ? { [w1w4Match.firstWindow]: w1w4Match.entryTimeIst } : {});

      rows.push({
        weekStart: mondayIso,
        weekEnd: fridayIso,
        weekLabel,
        date: safe,
        dayShort,
        timeIst: detTime,
        category: isGold ? 'IMP_GOLD' : 'IMP_POSITIONAL',
        symbol,
        side,
        sector: en.sector,
        sectorRank: en.sectorRank,
        sectorRank1SinceIst: en.sectorRank1SinceIst,
        stageOrWindow: isGold
          ? liveEv?.stageLabel ?? 'GOLD · HIGH PRIORITY'
          : rec.lastTier ?? 'STRENGTHENING',
        w1FirstTimeIst: wt.W1 ?? '',
        w2FirstTimeIst: wt.W2 ?? '',
        w3FirstTimeIst: wt.W3 ?? '',
        w4FirstTimeIst: wt.W4 ?? '',
        latestReEntryTimeIst: '',
        reEntryCount: w1w4Match?.reEntryCount ?? null,
        w1Min: w1w4Match ? round2(w1w4Match.minutesInW1) : null,
        w2Min: w1w4Match ? round2(w1w4Match.minutesInW2) : null,
        w3Min: w1w4Match ? round2(w1w4Match.minutesInW3) : null,
        w4Min: w1w4Match ? round2(w1w4Match.minutesInW4) : null,
        swingCoilStatus: en.swingCoilStatus,
        gapPct: en.gapPct,
        postOpenMovePct: en.postOpenMovePct,
        dailyRsi6: en.dailyRsi6,
        intradayRsi15m: en.intradayRsi15m,
        h1OptRsi5: en.h1OptRsi5,
        rvol: en.rvol,
        rvolPercentile: en.rvolPercentile,
        turnoverCr: en.turnoverCr,
        turnoverPercentile: en.turnoverPercentile,
        supertrendAligned: en.supertrendAligned,
        optionAboveR1: en.optionAboveR1 || (isGold ? 'YES' : ''),
        levelGuyRoomPts: en.levelGuyRoomPts,
        spotAtDetect: en.spotAtDetect,
        spotLatestOrBest: en.spotBest,
        spotWorst: en.spotWorst,
        spotLatest: en.spotLatest,
        spotMfePct: en.spotMfePct,
        spotMaePct: en.spotMaePct,
        spotNetPct: en.spotNetPct,
        atmStrike: en.atmStrike,
        lotSize: en.lotSize,
        optAtDetect: en.optAtDetect,
        optLatestOrBest: en.optBest,
        optWorst: en.optWorst,
        optLatest: en.optLatest,
        optPriceSource: en.optPriceSource,
        score: rec.peakScore ?? rec.detectedScore ?? liveEv?.score ?? null,
        conditions: liveEv?.conditions ?? (isGold ? 'GOLD Qualified' : 'Strengthening Runner-Up'),
        pivotSummary: rec.pivotHpZone
          ? `${formatPivotShort(rec.pivotHpZone)}${liveEv?.optionPivot ? ` · ${formatPivotShort(liveEv.optionPivot)}` : ''}`
          : liveEv?.cashPivot
          ? `${formatPivotShort(liveEv.cashPivot)} · ${formatPivotShort(liveEv.optionPivot)}`
          : '',
        holdMinutes: en.holdMinutes,
        estLotPnlRs: en.estLotPnlRs,
        bestLotPnlRs: en.bestLotPnlRs,
        maxDrawdownLotPnlRs: en.maxDrawdownLotPnlRs,
        isSub1mFlicker: 'NO',
        details: [
          `Detected ${rec.detectedAtIst ?? detTime} IST (Score ${rec.detectedScore ?? '—'})`,
          rec.highPriorityAtIst && isValidMarketTimeStr(rec.highPriorityAtIst)
            ? `GOLD @ ${rec.highPriorityAtIst} IST`
            : null,
          rec.above70AtIst && isValidMarketTimeStr(rec.above70AtIst)
            ? `Score≥70 @ ${rec.above70AtIst} IST`
            : null,
          `Peak ${rec.peakScore ?? rec.detectedScore ?? '—'} @ ${peakTime} IST`,
          en.bestLotPnlRs !== null ? `Best 1L ₹${en.bestLotPnlRs}` : null,
          en.hadPriceGlitch ? '[Pre-sync spot repaired from NSE daily OHLC]' : null,
        ]
          .filter(Boolean)
          .join(' · '),
      });
      liveEventByPosKey.delete(`${symbol}:${side}`);
    }

    // Include any live GOLD/STR events not yet in positional disk registry
    for (const ev of liveEventByPosKey.values()) {
      const w1w4Match = w1w4BySymSide.get(`${ev.symbol}:${ev.side}`);
      const en = this.enrichOutcomes({
        symbol: ev.symbol,
        side: ev.side,
        dateIso: safe,
        timeIst: ev.timeIst,
        spotAtDetectRaw: ev.spotLtp,
        optAtDetectRaw: ev.optionLtp,
        atmStrikeRaw: ev.atmStrike,
        w1w4Match,
        liveEv: ev,
        rotationEvents: raw.sectorRotation,
      });
      rows.push({
        weekStart: mondayIso,
        weekEnd: fridayIso,
        weekLabel,
        date: safe,
        dayShort,
        timeIst: ev.timeIst,
        category: ev.category === 'IMP_GOLD' ? 'IMP_GOLD' : 'IMP_POSITIONAL',
        symbol: ev.symbol,
        side: ev.side,
        sector: en.sector,
        sectorRank: en.sectorRank,
        sectorRank1SinceIst: en.sectorRank1SinceIst,
        stageOrWindow: ev.stageLabel,
        swingCoilStatus: en.swingCoilStatus,
        gapPct: en.gapPct,
        postOpenMovePct: en.postOpenMovePct,
        dailyRsi6: en.dailyRsi6,
        intradayRsi15m: en.intradayRsi15m,
        h1OptRsi5: en.h1OptRsi5,
        rvol: en.rvol,
        rvolPercentile: en.rvolPercentile,
        turnoverCr: en.turnoverCr,
        turnoverPercentile: en.turnoverPercentile,
        supertrendAligned: en.supertrendAligned,
        optionAboveR1: en.optionAboveR1,
        levelGuyRoomPts: en.levelGuyRoomPts,
        spotAtDetect: en.spotAtDetect,
        spotLatestOrBest: en.spotBest,
        spotWorst: en.spotWorst,
        spotLatest: en.spotLatest,
        spotMfePct: en.spotMfePct,
        spotMaePct: en.spotMaePct,
        spotNetPct: en.spotNetPct,
        atmStrike: en.atmStrike,
        lotSize: en.lotSize,
        optAtDetect: en.optAtDetect,
        optLatestOrBest: en.optBest,
        optWorst: en.optWorst,
        optLatest: en.optLatest,
        optPriceSource: en.optPriceSource,
        score: ev.score,
        conditions: ev.conditions ?? '',
        pivotSummary: `${formatPivotShort(ev.cashPivot)} · ${formatPivotShort(ev.optionPivot)}`.replace(
          /^ · | · $/g,
          ''
        ),
        holdMinutes: en.holdMinutes,
        estLotPnlRs: en.estLotPnlRs,
        bestLotPnlRs: en.bestLotPnlRs,
        maxDrawdownLotPnlRs: en.maxDrawdownLotPnlRs,
        isSub1mFlicker: 'NO',
        details: ev.details,
      });
    }

    // 3) Candles 6/8 · 7/8 · 8/8 Momentum Streaks (fully enriched with Sector, RVOL, Spot MFE/MAE & 1-Lot P&L!)
    for (const [key, rec] of Object.entries(raw.candles)) {
      const [symPart, sidePart] = key.split(':');
      const symbol = symPart || key;
      const side: Side = rec.side === 'PE' || sidePart === 'PE' ? 'PE' : 'CE';
      const bestTime =
        (isValidMarketTimeStr(rec.streak8Ist) && rec.streak8Ist) ||
        (isValidMarketTimeStr(rec.streak7Ist) && rec.streak7Ist) ||
        (isValidMarketTimeStr(rec.streak6Ist) && rec.streak6Ist) ||
        '09:15:00';
      const firstTime = (isValidMarketTimeStr(rec.streak6Ist) && rec.streak6Ist) || bestTime;
      const optDetect = rec.streak6OptLtp ?? rec.streak7OptLtp ?? rec.streak8OptLtp ?? null;
      const peak = rec.peakCount ?? (rec.streak8Ist ? 8 : rec.streak7Ist ? 7 : 6);
      const timelineParts = [
        rec.streak6Ist ? `6/8 @ ${rec.streak6Ist} (Opt ₹${rec.streak6OptLtp?.toFixed(1) ?? '—'})` : null,
        rec.streak7Ist ? `7/8 @ ${rec.streak7Ist} (Opt ₹${rec.streak7OptLtp?.toFixed(1) ?? '—'})` : null,
        rec.streak8Ist ? `8/8 @ ${rec.streak8Ist} (Opt ₹${rec.streak8OptLtp?.toFixed(1) ?? '—'})` : null,
      ].filter(Boolean);

      const liveEv = liveEventByCandleKey.get(`${symbol}:${side}`);
      const w1w4Match = w1w4BySymSide.get(`${symbol}:${side}`);
      const en = this.enrichOutcomes({
        symbol,
        side,
        dateIso: safe,
        timeIst: firstTime,
        spotAtDetectRaw: liveEv?.spotLtp ?? null,
        optAtDetectRaw: optDetect,
        atmStrikeRaw: liveEv?.atmStrike ?? null,
        w1w4Match,
        liveEv,
        rotationEvents: raw.sectorRotation,
      });

      const wt = w1w4Match?.windowEntryTimes ?? (w1w4Match ? { [w1w4Match.firstWindow]: w1w4Match.entryTimeIst } : {});

      rows.push({
        weekStart: mondayIso,
        weekEnd: fridayIso,
        weekLabel,
        date: safe,
        dayShort,
        timeIst: firstTime,
        category: 'CANDLE_STREAK',
        symbol,
        side,
        sector: en.sector,
        sectorRank: en.sectorRank,
        sectorRank1SinceIst: en.sectorRank1SinceIst,
        stageOrWindow: `${peak}/8 CANDLES (${side})`,
        w1FirstTimeIst: wt.W1 ?? '',
        w2FirstTimeIst: wt.W2 ?? '',
        w3FirstTimeIst: wt.W3 ?? '',
        w4FirstTimeIst: wt.W4 ?? '',
        swingCoilStatus: en.swingCoilStatus,
        gapPct: en.gapPct,
        postOpenMovePct: en.postOpenMovePct,
        dailyRsi6: en.dailyRsi6,
        intradayRsi15m: en.intradayRsi15m,
        h1OptRsi5: en.h1OptRsi5,
        rvol: en.rvol,
        rvolPercentile: en.rvolPercentile,
        turnoverCr: en.turnoverCr,
        turnoverPercentile: en.turnoverPercentile,
        supertrendAligned: en.supertrendAligned,
        optionAboveR1: en.optionAboveR1,
        levelGuyRoomPts: en.levelGuyRoomPts,
        spotAtDetect: en.spotAtDetect,
        spotLatestOrBest: en.spotBest,
        spotWorst: en.spotWorst,
        spotLatest: en.spotLatest,
        spotMfePct: en.spotMfePct,
        spotMaePct: en.spotMaePct,
        spotNetPct: en.spotNetPct,
        atmStrike: en.atmStrike,
        lotSize: en.lotSize,
        optAtDetect: en.optAtDetect,
        optLatestOrBest: en.optBest,
        optWorst: en.optWorst,
        optLatest: en.optLatest,
        optPriceSource: en.optPriceSource,
        score: liveEv?.score ?? null,
        conditions: `Peak ${peak}/8 5m RSI`,
        pivotSummary: w1w4Match ? `W1-W4: ${w1w4Match.windowsVisited.join(' → ')}` : '',
        holdMinutes: en.holdMinutes,
        estLotPnlRs: en.estLotPnlRs,
        bestLotPnlRs: en.bestLotPnlRs,
        maxDrawdownLotPnlRs: en.maxDrawdownLotPnlRs,
        isSub1mFlicker: 'NO',
        details: timelineParts.join(' → ') || `Peak ${peak}/8 candle streak`,
      });
    }

    // 4) Live Alerts from session-events
    for (const ev of raw.events) {
      if (ev.category !== 'ALERT') continue;
      const w1w4Match = w1w4BySymSide.get(`${ev.symbol}:${ev.side}`);
      const en = this.enrichOutcomes({
        symbol: ev.symbol,
        side: ev.side,
        dateIso: safe,
        timeIst: ev.timeIst,
        spotAtDetectRaw: ev.spotLtp,
        optAtDetectRaw: ev.optionLtp,
        atmStrikeRaw: ev.atmStrike,
        w1w4Match,
        liveEv: ev,
        rotationEvents: raw.sectorRotation,
      });
      rows.push({
        weekStart: mondayIso,
        weekEnd: fridayIso,
        weekLabel,
        date: safe,
        dayShort,
        timeIst: ev.timeIst,
        category: 'ALERT',
        symbol: ev.symbol,
        side: ev.side,
        sector: en.sector,
        sectorRank: en.sectorRank,
        sectorRank1SinceIst: en.sectorRank1SinceIst,
        stageOrWindow: ev.stageLabel,
        swingCoilStatus: en.swingCoilStatus,
        gapPct: en.gapPct,
        postOpenMovePct: en.postOpenMovePct,
        dailyRsi6: en.dailyRsi6,
        intradayRsi15m: en.intradayRsi15m,
        h1OptRsi5: en.h1OptRsi5,
        rvol: en.rvol,
        rvolPercentile: en.rvolPercentile,
        turnoverCr: en.turnoverCr,
        turnoverPercentile: en.turnoverPercentile,
        supertrendAligned: en.supertrendAligned,
        optionAboveR1: en.optionAboveR1,
        levelGuyRoomPts: en.levelGuyRoomPts,
        spotAtDetect: en.spotAtDetect,
        spotLatestOrBest: en.spotBest,
        spotWorst: en.spotWorst,
        spotLatest: en.spotLatest,
        spotMfePct: en.spotMfePct,
        spotMaePct: en.spotMaePct,
        spotNetPct: en.spotNetPct,
        atmStrike: en.atmStrike,
        lotSize: en.lotSize,
        optAtDetect: en.optAtDetect,
        optLatestOrBest: en.optBest,
        optWorst: en.optWorst,
        optLatest: en.optLatest,
        optPriceSource: en.optPriceSource,
        score: ev.score,
        conditions: ev.conditions ?? '',
        pivotSummary: `${formatPivotShort(ev.cashPivot)} · ${formatPivotShort(ev.optionPivot)}`.replace(
          /^ · | · $/g,
          ''
        ),
        holdMinutes: en.holdMinutes,
        estLotPnlRs: en.estLotPnlRs,
        bestLotPnlRs: en.bestLotPnlRs,
        maxDrawdownLotPnlRs: en.maxDrawdownLotPnlRs,
        isSub1mFlicker: 'NO',
        details: ev.details,
      });
    }

    rows.sort((a, b) => {
      const t = a.timeIst.localeCompare(b.timeIst);
      if (t !== 0) return t;
      return a.symbol.localeCompare(b.symbol);
    });
    return rows;
  }

  private resolveScopeDates(params: {
    mode?: string;
    date?: string;
    weekStart?: string;
  }): {
    mode: 'day' | 'week' | 'last5' | 'all';
    dates: string[];
    label: string;
    fileSlug: string;
  } {
    const modeRaw = params.mode;
    const mode: 'day' | 'week' | 'last5' | 'all' =
      modeRaw === 'day' || modeRaw === 'week' || modeRaw === 'last5' || modeRaw === 'all'
        ? modeRaw
        : 'all';

    const savedDesc = this.getAllSavedDates();
    const todayIso = getIstNow().dateIso;

    if (mode === 'day') {
      const d = params.date && this.safeDate(params.date) ? params.date : savedDesc[0] ?? todayIso;
      return {
        mode: 'day',
        dates: [d],
        label: `Single Day (${d})`,
        fileSlug: `day-${d}`,
      };
    }

    if (mode === 'week') {
      const baseDate =
        params.weekStart && this.safeDate(params.weekStart)
          ? params.weekStart
          : params.date && this.safeDate(params.date)
          ? params.date
          : savedDesc[0] ?? todayIso;
      const mon = getMondayOfWeek(baseDate);
      const five = getFiveWeekdays(mon);
      return {
        mode: 'week',
        dates: five,
        label: `5-Day Week (${formatWeekLabel(five[0], five[4])})`,
        fileSlug: `5day-week-${five[0]}_to_${five[4]}`,
      };
    }

    if (mode === 'last5') {
      const lastFive = savedDesc.slice(0, 5).sort((a, b) => a.localeCompare(b));
      const finalDates = lastFive.length > 0 ? lastFive : [todayIso];
      return {
        mode: 'last5',
        dates: finalDates,
        label: `Last 5 Recorded Trading Days (${finalDates[0]} to ${finalDates[finalDates.length - 1]})`,
        fileSlug: `last-5-days-${finalDates[0]}_to_${finalDates[finalDates.length - 1]}`,
      };
    }

    const allAsc = [...savedDesc].sort((a, b) => a.localeCompare(b));
    const finalDates = allAsc.length > 0 ? allAsc : [todayIso];
    return {
      mode: 'all',
      dates: finalDates,
      label: `All Recorded Weeks (${finalDates.length} day${finalDates.length === 1 ? '' : 's'})`,
      fileSlug: `ALL-weeks-recorded-through-${finalDates[finalDates.length - 1]}`,
    };
  }

  public getTimelineResponse(params: {
    mode?: string;
    date?: string;
    weekStart?: string;
  }): ArchiveTimelineResponse {
    const scope = this.resolveScopeDates(params);
    const rows: UnifiedRecordedRow[] = [];
    for (const d of scope.dates) {
      rows.push(...this.buildUnifiedRowsForDate(d));
    }
    rows.sort((a, b) => {
      const dc = a.date.localeCompare(b.date);
      if (dc !== 0) return dc;
      return a.timeIst.localeCompare(b.timeIst);
    });

    const categoryCounts: Record<ArchiveEventCategory, number> = {
      W1_W4_WINDOW: 0,
      IMP_GOLD: 0,
      IMP_POSITIONAL: 0,
      CANDLE_STREAK: 0,
      ALERT: 0,
    };
    for (const r of rows) {
      categoryCounts[r.category]++;
    }

    return {
      mode: scope.mode,
      label: scope.label,
      datesIncluded: scope.dates,
      totalCount: rows.length,
      categoryCounts,
      rows,
    };
  }

  public exportMasterCsv(params: {
    mode?: string;
    date?: string;
    weekStart?: string;
  }): { filename: string; csv: string } {
    const scope = this.resolveScopeDates(params);
    const timeline = this.getTimelineResponse(params);

    const headers = [
      'Trading Week (5 Days)',
      'Date',
      'Day',
      'Exact Time (IST)',
      'Category',
      'Symbol',
      'Side',
      'Sector',
      'Sector Rank',
      'Sector #1 Since (IST)',
      'Stage / Window / Milestone',
      'W1 First Time (IST)',
      'W2 First Time (IST)',
      'W3 First Time (IST)',
      'W4 First Time (IST)',
      'Latest Re-Entry Time (IST)',
      'Re-Entries',
      'W1 Min',
      'W2 Min',
      'W3 Min',
      'W4 Min',
      'Hold Minutes',
      'Sub-1m Flicker',
      'Swing Coil',
      'Opening Gap %',
      'Post-Open Move %',
      'Daily RSI(6)',
      '15m RSI(14)',
      '1H Opt RSI(5)',
      'RVOL',
      'RVOL Percentile',
      'Turnover (Cr)',
      'Turnover Percentile',
      'SuperTrend Aligned',
      'Option > R1',
      'Score',
      'Conditions / Room',
      'Level Guy Room Pts',
      'Pivot / Path Summary',
      'Spot At Detect (Rs)',
      'Spot Peak (Rs)',
      'Peak Time (IST)',
      'Spot Worst MAE (Rs)',
      'Spot Peak Move %',
      'Spot MAE % (Max DD)',
      'ATM Strike',
      'Lot Size',
      'Opt At Detect (Rs)',
      'Opt Peak (Rs)',
      'Opt Worst (Rs)',
      'Option Price Source',
      'Peak 1-Lot Opt Profit (Rs)',
      'Max DD 1-Lot Opt P&L (Rs)',
      'Full Recorded Timeline Details',
    ];

    const lines = [headers.map(csvCell).join(',')];
    for (const r of timeline.rows) {
      lines.push(
        [
          `${r.weekStart} to ${r.weekEnd}`,
          r.date,
          r.dayShort,
          r.timeIst,
          r.category,
          r.symbol,
          r.side,
          r.sector,
          r.sectorRank ?? '',
          r.sectorRank1SinceIst ?? '',
          r.stageOrWindow,
          r.w1FirstTimeIst ?? '',
          r.w2FirstTimeIst ?? '',
          r.w3FirstTimeIst ?? '',
          r.w4FirstTimeIst ?? '',
          r.latestReEntryTimeIst ?? '',
          r.reEntryCount ?? '',
          r.w1Min != null ? r.w1Min.toFixed(1) : '',
          r.w2Min != null ? r.w2Min.toFixed(1) : '',
          r.w3Min != null ? r.w3Min.toFixed(1) : '',
          r.w4Min != null ? r.w4Min.toFixed(1) : '',
          r.holdMinutes !== null ? r.holdMinutes.toFixed(1) : '',
          r.isSub1mFlicker ?? '',
          r.swingCoilStatus ?? '',
          r.gapPct != null ? r.gapPct.toFixed(2) : '',
          r.postOpenMovePct != null ? r.postOpenMovePct.toFixed(2) : '',
          r.dailyRsi6 != null ? r.dailyRsi6.toFixed(1) : '',
          r.intradayRsi15m != null ? r.intradayRsi15m.toFixed(1) : '',
          r.h1OptRsi5 != null ? r.h1OptRsi5.toFixed(1) : '',
          r.rvol !== null ? r.rvol.toFixed(2) : '',
          r.rvolPercentile != null ? r.rvolPercentile : '',
          r.turnoverCr != null ? r.turnoverCr.toFixed(1) : '',
          r.turnoverPercentile != null ? r.turnoverPercentile : '',
          r.supertrendAligned ?? '',
          r.optionAboveR1 ?? '',
          r.score ?? '',
          r.conditions,
          r.levelGuyRoomPts != null ? r.levelGuyRoomPts.toFixed(2) : '',
          r.pivotSummary,
          r.spotAtDetect !== null ? r.spotAtDetect.toFixed(2) : '',
          r.spotLatestOrBest !== null ? r.spotLatestOrBest.toFixed(2) : '',
          r.peakPriceTimeIst ?? r.timeIst,
          r.spotWorst != null ? r.spotWorst.toFixed(2) : '',
          r.spotMfePct != null ? r.spotMfePct.toFixed(2) : '',
          r.spotMaePct != null ? r.spotMaePct.toFixed(2) : '',
          r.atmStrike ?? '',
          r.lotSize ?? '',
          r.optAtDetect !== null ? r.optAtDetect.toFixed(2) : '',
          r.optLatestOrBest !== null ? r.optLatestOrBest.toFixed(2) : '',
          r.optWorst != null ? r.optWorst.toFixed(2) : '',
          r.optPriceSource ?? '',
          r.bestLotPnlRs ?? r.estLotPnlRs ?? '',
          r.maxDrawdownLotPnlRs ?? '',
          r.details,
        ]
          .map(csvCell)
          .join(',')
      );
    }

    return {
      filename: `tradepulse-${scope.fileSlug}.csv`,
      csv: '\uFEFF' + lines.join('\r\n'),
    };
  }

  public exportMasterJson(params: {
    mode?: string;
    date?: string;
    weekStart?: string;
  }): { filename: string; payload: Record<string, unknown> } {
    const scope = this.resolveScopeDates(params);
    const clock = getIstNow();
    const timeline = this.getTimelineResponse(params);

    const byWeek = new Map<
      string,
      {
        weekStart: string;
        weekEnd: string;
        weekLabel: string;
        days: Record<
          string,
          {
            date: string;
            dayShort: string;
            w1w4Records: W1W4RecordEntry[];
            positionalDetections: Record<string, PositionalDiskRecord>;
            candleStreaks: Record<string, CandleStreakDiskRecord>;
            sessionEvents: RecordedSessionEvent[];
            sectorRotation: SectorRankChangeEvent[];
            unifiedTimeline: UnifiedRecordedRow[];
          }
        >;
      }
    >();

    for (const d of scope.dates) {
      const mon = getMondayOfWeek(d);
      const five = getFiveWeekdays(mon);
      const fri = five[4];
      if (!byWeek.has(mon)) {
        byWeek.set(mon, {
          weekStart: mon,
          weekEnd: fri,
          weekLabel: formatWeekLabel(mon, fri),
          days: {},
        });
      }
      const raw = this.loadDayRawData(d);
      byWeek.get(mon)!.days[d] = {
        date: d,
        dayShort: dayShortFromIso(d),
        w1w4Records: raw.w1w4,
        positionalDetections: raw.positional,
        candleStreaks: raw.candles,
        sessionEvents: raw.events,
        sectorRotation: raw.sectorRotation,
        unifiedTimeline: this.buildUnifiedRowsForDate(d),
      };
    }

    return {
      filename: `tradepulse-${scope.fileSlug}.json`,
      payload: {
        schemaVersion: '3.0',
        archiveType: 'TRADEPULSE_5DAY_WEEKLY_COMPLETE_ANALYTICS_RECORD',
        scopeMode: scope.mode,
        scopeLabel: scope.label,
        exportedAtIso: new Date().toISOString(),
        exportedAtIst: `${clock.dateIso} ${clock.timeIst} IST`,
        datesIncluded: scope.dates,
        totalRecordedRows: timeline.totalCount,
        categoryCounts: timeline.categoryCounts,
        weeks: Array.from(byWeek.values()).sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
        unifiedChronologicalTimeline: timeline.rows,
      },
    };
  }
}

export const weeklyArchiveRecorder = new WeeklyArchiveRecorder();
