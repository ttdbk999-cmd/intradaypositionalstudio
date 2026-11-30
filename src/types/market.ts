export type CapTier = 'LARGE' | 'MID' | 'SMALL';
export type Side = 'CE' | 'PE';
export type PinchHold = 'PINCH' | 'HOLD';
export type GapPriority = 'CORE' | 'RESERVE' | 'WATCH' | 'OFF_BOARD';
export type LevelSource = 'DARK' | 'LIGHT';

export type RoomStatus =
  | 'ROOM_AVAILABLE'
  | 'TARGET_TOUCHED'
  | 'NO_PREMARKED_LEVEL'
  | 'MISSED_AT_FIRST_OBSERVATION';

export type RoomAlertStage =
  | 'EARLY_ENTRY'
  | 'NEXT_LEVEL_ROLLOVER'
  | 'APPROACHING_TARGET'
  | 'PULLBACK_RETEST'
  | 'FINAL_TARGET_TOUCHED'
  | 'THIN_OR_NONE';

export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1D' | '1W';

export type MaCrossType =
  | 'BULLISH_CROSS'
  | 'BEARISH_CROSS'
  | 'ALIGNED_BULL'
  | 'ALIGNED_BEAR'
  | 'NEUTRAL';

export type MicroBadge = 'BREAK' | 'HOLD' | 'RELOAD' | 'ABSORB' | 'REJECT' | 'QUIET';
export type RvolTrend = 'SURGING' | 'RISING' | 'FLAT' | 'FADING';

export type PositionalBreakoutType =
  | 'NONE'
  | '20D_HIGH_BREAK'
  | '20D_LOW_BREAK'
  | '5D_HIGH_BREAK'
  | '5D_LOW_BREAK'
  | '1D_HIGH_BREAK'
  | '1D_LOW_BREAK'
  | 'DARK_LVL_BREAK'
  | 'MA_CROSS_BREAK';

export interface FnoStockMeta {
  symbol: string;
  lotSize: number;
  tier: CapTier;
  sector: string;
  sectorIndex: string | null;
  basePrice: number;
  strikeStep: number;
  avgDailyTurnoverCr: number;
  isCustom?: boolean;
}

export interface CandleBar {
  time: string;
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DailySessionHistoryItem {
  date: string;
  close: number;
  changePct: number;
  volume: number;
  rvol: number;
  oi: number | null;
  oiChangePct: number | null;
  deliveryPct: number | null;
  deliveryQty: number | null;
}

export type ZglLevelKind =
  | 'LG_DARK'
  | 'LG_LIGHT'
  | 'DAILY_SWING'
  | 'WEEKLY'
  | 'AVWAP'
  | 'PREV_DAY'
  | 'PIVOT'
  | 'H1_SWING'
  | 'M30_SWING';

export interface PremarkedLevel {
  price: number;
  source: LevelSource;
  strength: number;
  label: string;
  zglKind?: ZglLevelKind;
  zglRank?: number;
  zglColor?: string;
  confluenceCount?: number;
  isDotted?: boolean;
}

export interface RsiTimeframeData {
  timeframe: Timeframe;
  rsi14: number;
  rsi3: number;
  rsiSma: number;
  slope: number;
  bullish: boolean;
  bearish: boolean;
  candlesGt70Last10: number;
  candlesLt30Last10: number;
  last10Rsi: number[];
}

export interface MaCrossoverSignal {
  pair: 'EMA 9/21' | 'SMA 20/50' | 'EMA 20/VWAP' | 'SMA 50/200';
  timeframe: Timeframe;
  fastVal: number;
  slowVal: number;
  type: MaCrossType;
  barsAgo: number;
}

export interface OptionContractSnapshot {
  optionSymbol: string;
  side: Side;
  strike: number;
  expiry: string;
  ltp: number;
  lotValue: number;
  bid: number;
  ask: number;
  spreadBps: number;
  firstLtp: number;
  firstAsk: number;
  firstQuoteTimeIst: string;
  quoteAgeSec: number;
  oi: number;
  oiChangePct: number;
  ivPct: number;
  vwap: number;
  milestone2kLtp: number;
  milestone3kLtp: number;
  milestone4kLtp: number;
  milestone2kBid: number;
  milestone3kBid: number;
  milestone4kBid: number;
  reached2kLtp: boolean;
  reached3kLtp: boolean;
  reached4kLtp: boolean;
  reached2kBid: boolean;
  reached3kBid: boolean;
  reached4kBid: boolean;
  hypotheticalPnlLtp: number;
  hypotheticalPnlAskToBid: number;
}

export interface StockAnalyticsRow {
  symbol: string;
  tier: CapTier;
  sector: string;
  sectorIndex: string | null;
  lotSize: number;
  isCustom: boolean;
  isLiveSynced: boolean;

  // Cash Market Quote
  prevClose: number;
  openPrice: number;
  ltp: number;
  dayHigh: number;
  dayLow: number;
  gapPct: number;
  liveChangePct: number;
  side: Side;
  ySide: Side;
  pinchHold: PinchHold;

  // Activity & Liquidity (RVOL OR Cash Shares)
  cashShares: number;
  turnoverCr: number;
  rvolRaw200: number | null;
  rvolTm20: number | null;
  vol60Burst: number;
  rvolTrend: RvolTrend;
  rvolAcceleration: number;
  rvolDelta: number;
  rvolRisingBars: number;
  lateStartSurge: boolean;
  rvolSurgeNote: string;
  weeklyRvol: number;
  weeklyRturnover: number;
  week1Rvol: number;
  week1Rturnover: number;
  weeklyTurnoverCr: number;
  weeklyDaysElapsed: number;
  activityScore: number;
  rankGlobal: number | null;
  rankTier: number | null;
  priority: GapPriority;
  sectorBoostActive: boolean;

  // Official NSE OI & Delivery % + 5-Day History
  oiTotal: number | null;
  oiChange1dPct: number | null;
  oiChange5dPct: number | null;
  deliveryPct: number | null;
  delivery5dAvgPct: number | null;
  deliveryQty: number | null;
  fiveDayHistory: DailySessionHistoryItem[];

  // Volatility & Microstructure
  atr14: number;
  atrPct: number;
  histVolPct: number;
  intradayRangePct: number;
  vwap: number;
  vwapDistPct: number;
  microBadge: MicroBadge;

  // Level Guy Pre-marked Daily Levels & Room
  darkLevels: PremarkedLevel[];
  lightLevels: PremarkedLevel[];
  darkTarget: number | null;
  lightTarget: number | null;
  cashTarget: number | null;
  targetSource: LevelSource | null;
  initialRoomPoints: number | null;
  initialRoomPct: number | null;
  liveRoomPoints: number | null;
  liveRoomPct: number | null;
  minRoomRequired: number;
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

  // Frozen ATM Option
  option: OptionContractSnapshot;

  // MTF RSI & Moving Averages
  mtfRsi: Record<Timeframe, RsiTimeframeData>;
  monthlyRsi: MonthlyRsiSummary;
  rsi10_15m: number;
  rsi10_15mPrev: number;
  rsi10_15mGt70: boolean;
  rsi10_15mJustCrossed70: boolean;
  rsi10_15mStreakGt70: number;
  rsi25_5s: number;
  rsi25Cross70: boolean;
  rsi15mAboveDailySma: boolean;
  dailyWeeklyRsiRising: boolean;
  mtfBullishCount: number;
  mtfBearishCount: number;
  maxRsi10CandlesGt70: number;
  maxRsi10CandlesLt30: number;
  ema9: number;
  ema21: number;
  sma20: number;
  sma50: number;
  sma200: number;
  maCrossovers: MaCrossoverSignal[];
  primaryMaSignal: MaCrossoverSignal;

  // Positional Breakout & Confirmation
  high5d: number;
  low5d: number;
  high20d: number;
  low20d: number;
  positionalBreakoutType: PositionalBreakoutType;
  positionalBreakoutLabel: string;
  positionalBreakoutConfirmed: boolean;

  // Strict 7-Condition Confluence (SMA20, SMA200, Supertrend 7,3, 1D/15m/5m RSI9, 1m RSI14)
  strictConfluence?: StrictConfluenceSignal;

  // Positional Priority — ZGL 100-Point Multi-Session Scoring (does not alter GAPBOARD ranking)
  positionalPriority?: PositionalPrioritySignal;

  // Composite Breakout Probability Score (0 - 100)
  breakoutScore: number;
  breakoutReasons: string[];
  lastTickIst: string;
}

export type StrictTriggerMode = 'EITHER_OR_BOTH' | 'BOTH_ONLY' | 'M5_ONLY' | 'M1_ONLY';
export type StrictTriggerState = 'NONE' | 'M5_8C' | 'M1_10C' | 'BOTH_5M_1M';

export interface StrictAlertEngineConfig {
  minRvol: number;
  minCashShares: number;
  triggerMode: StrictTriggerMode;
}

export interface StrictConfluenceSignal {
  sma20Daily: number;
  sma200Daily: number;
  supertrend73: number;
  supertrendDir: 'BULL' | 'BEAR';
  rsi6Daily: number; // Daily RSI(6) — Strong daily momentum
  rsi9Daily: number; // Legacy reference
  rsi5_1h: number; // 1-Hour RSI(5) — Short-term positional strength
  rsi10_1hOptCe: number; // 1-Hour ATM CE Option RSI(10) — Option positional strength confirmation
  rsi10_1hOptPe: number; // 1-Hour ATM PE Option RSI(10) — Option positional strength confirmation
  rsi9_15m: number;
  rsi9_5m: number;
  rsi14_1m: number;
  m5CandlesGt70Of8: number; // 0..8 last 5m candles > 70
  m5CandlesLt30Of8: number; // 0..8 last 5m candles < 30
  m1CandlesGt70Of10: number; // 0..10 last 1m candles > 70
  m1CandlesLt30Of10: number; // 0..10 last 1m candles < 30
  ceChecks: {
    aboveSma20: boolean;
    aboveSma200: boolean;
    aboveSupertrend: boolean;
    dailyRsi6Gt70: boolean;
    h1Rsi5Gt70: boolean;
    h1OptRsi10Gt70: boolean;
    m5_8CandlesGt70: boolean;
    m1_10CandlesGt70: boolean;
  };
  peChecks: {
    belowSma20: boolean;
    belowSma200: boolean;
    belowSupertrend: boolean;
    dailyRsi6Lt30: boolean;
    h1Rsi5Lt30: boolean;
    h1OptRsi10Gt70: boolean; // ATM PE option rallies when stock drops -> Option RSI(10) > 70
    m5_8CandlesLt30: boolean;
    m1_10CandlesLt30: boolean;
  };
  ceCoreScore: number; // 0..6 (SMA20, SMA200, ST7,3, 1D R6, 1H R5, 1H Opt R10)
  peCoreScore: number; // 0..6
  ceScore: number; // 0..8 (6 core + 5m 8c + 1m 10c)
  peScore: number; // 0..8
  ceDailyCoreOk: boolean; // Price > SMA20, SMA200, ST(7,3) + Daily RSI(6) > 70
  peDailyCoreOk: boolean; // Price < SMA20, SMA200, ST(7,3) + Daily RSI(6) < 30
  ceHigherTfReady: boolean; // All 6 positional core checks (Daily 4/4 + 1H R5 + 1H Opt R10)
  peHigherTfReady: boolean;
  minRvolRequired: number; // Adjustable (default 1.2x)
  minCashSharesRequired: number; // Adjustable (default 50,000)
  participationOk: boolean; // RVOL >= minRvolRequired AND Cash Shares >= minCashSharesRequired
  ceHeldInBackground: boolean; // ceHigherTfReady && participationOk
  peHeldInBackground: boolean; // peHigherTfReady && participationOk
  heldSide: Side | null;
  heldSinceIst: string | null;
  ceTriggerState: StrictTriggerState;
  peTriggerState: StrictTriggerState;
  activeTriggerState: StrictTriggerState;
  ceTriggerAligned: boolean; // 5m(8c) or 1m(10c) or Both (per triggerMode)
  peTriggerAligned: boolean;
  ceFullAligned: boolean; // Held in background AND trigger matched -> ALERT
  peFullAligned: boolean; // Held in background AND trigger matched -> ALERT
  alignedSide: Side | null;
  armedSide: Side | null; // Alias for heldSide
  m5Streak6AtIst: string | null; // Exact IST HH:MM:SS when 5m RSI(9) aligned 6/8
  m5Streak7AtIst: string | null; // Exact IST HH:MM:SS when 5m RSI(9) aligned 7/8
  m5Streak8AtIst: string | null; // Exact IST HH:MM:SS when 5m RSI(9) aligned 8/8
  m5StreakLatestAtIst: string | null; // Exact IST HH:MM:SS of the active/peak tier (6/8, 7/8, or 8/8)
  m5StreakLatestAtMs: number | null; // Epoch ms of latest 6/8, 7/8, or 8/8 alignment
  m5StreakOptionLtpAtAlign: number | null; // ATM Option LTP when current/peak streak tier aligned
  m5StreakPeakCount: number; // Highest 5m streak (0..8) reached during today's session
  m5StreakMinutesAgo: number | null; // Minutes elapsed since current/peak tier aligned (within NSE session)
  m5StreakSide: Side | null; // Side of the active (or today's peak) 6/8-8/8 streak: 'CE' (>70) or 'PE' (<30)
  m5StreakActiveCount: number; // Live 5m streak count (0..8) on m5StreakSide right now
  m5StreakFirstAppearedIst: string | null; // Exact IST HH:MM:SS when stock FIRST appeared at >=6/8 today
  m5StreakFirstAppearedMs: number | null; // Epoch ms when stock first appeared at >=6/8 today
  m5StreakPeakAtIst: string | null; // Exact IST HH:MM:SS when stock hit its session peak (6/8, 7/8, or 8/8)
  m5StreakPeakAtMs: number | null; // Epoch ms of session peak
  m5StreakSpotAtAppear: number | null; // Spot price when stock aligned at peak/current tier
  m5StreakIsLiveNow: boolean; // True if currently holding >=6/8 on m5StreakSide right now
}

export type PositionalPriorityTier =
  | 'HIGH_PRIORITY'
  | 'STRENGTHENING'
  | 'WATCH'
  | 'LOW_PRIORITY'
  | 'WAIT';

export interface PositionalPriorityBreakdown {
  dailyTrendIndicators: number; // max 25
  sectorStrengthMultiDay: number; // max 20
  dailyMultiSessionVolume: number; // max 15
  h1OptionRsi5: number; // max 15
  futuresPriceOiAlignment: number; // max 10
  zglLevelRoom: number; // max 10
  optionLiquiditySpread: number; // max 5
}

export interface PositionalPrioritySignal {
  totalScore: number; // 0..100
  tier: PositionalPriorityTier;
  tierLabel: 'HIGH PRIORITY' | 'STRENGTHENING' | 'WATCH' | 'LOW PRIORITY' | 'WAIT';
  rank: number; // 1-based positional priority rank
  isTopTwo: boolean; // Top 2 highest-priority non-WAIT positional candidates
  isGoldHighlight: boolean; // Gold flashing border on matching option charts
  breakdown: PositionalPriorityBreakdown;
  rsi5_1hOpt: number; // Active side 1-hour Option RSI(5)
  rsi5_1hOptCe: number;
  rsi5_1hOptPe: number;
  dailyTrendChecks: {
    rsi6Aligned: boolean;
    sma20Aligned: boolean;
    sma200Aligned: boolean;
    supertrendAligned: boolean;
    rvolAligned: boolean;
    cashSharesAligned: boolean;
    h1OptRsi5Aligned: boolean;
  };
  sevenConditionScore: number; // 0..7
  orDiscoveryMatched: boolean;
  sector1dPct: number;
  sector3dPct: number;
  sector5dPct: number;
  sector10dPct: number;
  sectorBreadthPct: number;
  relativeStrengthVsSectorPct: number;
  pdhPdlBreakout: 'PDH_BREAK' | 'PDL_BREAK' | 'NONE';
  prevDayHigh: number;
  prevDayLow: number;
  sustainedActivityLabel: string;
  nextZglLevelPrice: number | null;
  nextZglLevelLabel: string | null;
  zglConfluenceCount: number;
  dataQualityNote: string;
  overnightHoldReady: boolean;

  // Exact Positional Detection Time Tracking (IST)
  detectedAtIst: string | null; // Exact HH:MM:SS IST when first detected (WATCH/STRENGTHENING/HIGH_PRIORITY)
  detectedAtMs: number | null; // Epoch ms of exact detection (for chart vertical marker & elapsed calc)
  detectedDateIst: string | null; // YYYY-MM-DD IST
  detectionSource: 'LIVE_TICK' | 'SESSION_BAR' | null;
  highPriorityAtIst: string | null; // Exact HH:MM:SS IST when first reached HIGH PRIORITY (85–100)
  highPriorityAtMs: number | null;
  tierChangedAtIst: string | null; // Exact HH:MM:SS IST of latest tier transition
  detectedScore: number | null; // Score at exact detection
  detectedOptionLtp: number | null; // ATM Option premium at exact detection
  detectedSpotLtp: number | null; // Cash spot price at exact detection
  optMoveSinceDetectPct: number | null; // % change in ATM Option from detectedOptionLtp to live option LTP
  minutesSinceDetection: number | null; // Elapsed minutes since detectedAtMs
  freshnessTag: 'JUST_DETECTED' | 'FRESH' | 'ACTIVE' | 'EARLY_SESSION' | null;
  above70AtIst: string | null; // Exact HH:MM:SS IST when score first crossed >= 70
  above70AtMs: number | null;
  above70OptionLtp: number | null; // ATM Option LTP when score first crossed >= 70
  optMoveSinceAbove70Pct: number | null; // % change in ATM Option since >= 70 detection
  peakScore: number; // Highest positional score reached today (0..100)
  peakScoreAtIst: string | null; // Exact HH:MM:SS IST of today's peak positional score
  stickyHighPriority: boolean; // True if score >69 + CE>R2/R3 or PE<S2/S3 locked today and hasn't broken down
  pivotP: number; // Classic Floor Pivot (H+L+C)/3 from previous completed day
  pivotR1: number;
  pivotR2: number;
  pivotR3: number;
  pivotS1: number;
  pivotS2: number;
  pivotS3: number;
  pivotBreakoutZone:
    | 'ABOVE_R3'
    | 'ABOVE_R2'
    | 'ABOVE_R1'
    | 'BELOW_S3'
    | 'BELOW_S2'
    | 'BELOW_S1'
    | 'INSIDE';
  pivotHighPriorityQualified: boolean; // True when CE > R2/R3 or PE < S2/S3 (or sticky locked today)
  optionPivotP: number; // ATM Option Floor Pivot P from previous completed day
  optionPivotR1: number;
  optionPivotR2: number;
  optionPivotR3: number;
  optionPivotZone: 'OPT_ABOVE_R3' | 'OPT_ABOVE_R2' | 'OPT_ABOVE_R1' | 'OPT_ABOVE_P' | 'OPT_BELOW_P';
  optionAbovePivotR1: boolean; // Strictly true only when live ATM Option LTP > Option Pivot R1 (R1/R2/R3)
}

export interface OptionMiniChartItem {
  symbol: string;
  timeframe: '5m' | '15m' | '1h' | '1D';
  optionBars: CandleBar[];
  optionLevels: Array<{
    price: number;
    stockPrice: number;
    source: LevelSource;
    label: string;
    zglColor?: string;
    confluenceCount?: number;
    isTarget?: boolean;
  }>;
  optionContract: OptionContractSnapshot;
  rsi5_1hOpt: number;
  liveOptionLtp: number;
  firstOptionLtp: number;
}

export interface OptionMiniChartsResponse {
  timeframe: '5m' | '15m' | '1h' | '1D';
  timestampIst: string;
  charts: Record<string, OptionMiniChartItem>;
}

export type SectorIgnitionStage = 'EARLY_IGNITION' | 'ROTATION_SURGE' | 'BUILDING' | 'QUIET';
export type SectorVolatilityRegime =
  | 'BREAKOUT_EXPANSION'
  | 'EARLY_EXPANSION'
  | 'NORMAL'
  | 'COMPRESSED';

export interface SectorIndexSummary {
  indexName: string;
  sector: string;
  pctChange: number;
  sectorReturn3dPct?: number;
  sectorReturn5dPct?: number;
  sectorReturn10dPct?: number;
  avgGapPct: number;
  postOpenMovePct: number;
  breadthPct: number;
  avgRvolTm20: number;
  rvolSurgeCount: number;
  ignitionStage: SectorIgnitionStage;
  leaderSymbols: string[];
  currentVolatilityPct: number;
  historicalAvgVolatilityPct: number;
  volatilityRatio: number;
  volatilitySpreadPct: number;
  expandingStockCount: number;
  volatilityRegime: SectorVolatilityRegime;
  risingRank: number;
  fallingRank: number;
  stockCount: number;
  ceWatchCount: number;
  peWatchCount: number;
  confirmedDirection: Side | null;
}

export interface BreakoutAlert {
  id: string;
  timestampIst: string;
  symbol: string;
  side: Side;
  tier: CapTier;
  sector: string;
  priority: GapPriority;
  category:
    | 'STRICT_CONFLUENCE'
    | 'SECTOR_IGNITION'
    | 'MTF_CONFLUENCE'
    | 'MA_CROSSOVER'
    | 'LEVEL_ROOM_BREAK'
    | 'VOLATILITY_BURST'
    | 'RVOL_ACCELERATION'
    | 'MONTHLY_RSI_CROSS';
  headline: string;
  reasonSummary: string;
  gapPct: number;
  cashShares: number;
  rvolTm20: number | null;
  oiChange1dPct: number | null;
  deliveryPct: number | null;
  mtfRsiConfluence: string;
  maCrossLabel: string;
  roomPoints: number | null;
  roomPct: number | null;
  roomAlertStage?: RoomAlertStage;
  score: number;
  optionSymbol: string;
  optionLtp: number;
  isRealStock?: boolean;
  read: boolean;
}

export interface MarketSnapshotResponse {
  timestampIst: string;
  lastFullRefreshIst: string;
  tickCount: number;
  isLiveRunning: boolean;
  specialSessionNaRvol: boolean;
  dataSourceMode: 'SIMULATED_NSE_FEED' | 'LIVE_HYBRID_NSE';
  universeCount: number;
  realPriceCount: number;
  simulatedCount: number;
  lastRealUpdateMs: number | null;
  lastRealUpdateIst: string | null;
  feedStalled: boolean;
  oiIsReal: boolean;
  deliveryIsReal: boolean;
  optionPricingMode: 'ESTIMATED_DELTA_052';
  gapWatchCount: number;
  oiDaysLoaded: number;
  deliveryDaysLoaded: number;
  stocks: StockAnalyticsRow[];
  sectorIndices: SectorIndexSummary[];
  alerts: BreakoutAlert[];
  strictAlertConfig?: StrictAlertEngineConfig;
}

export type MarketSessionPhase = 'PRE_OPEN' | 'LIVE' | 'POST_CLOSE';

export interface SessionTimeframeSummary {
  label: string;
  intervalMinutes: number;
  barCount: number;
  currentSessionBarCount: number;
  firstTs: number | null;
  lastTs: number | null;
}

export interface SessionTimeframeInfo {
  exchange: 'NSE';
  timezone: 'IST (UTC+5:30)';
  sessionHours: string;
  sessionPhase: MarketSessionPhase;
  currentIstDate: string;
  currentIstTime: string;
  activeSessionDateIso: string;
  activeSessionDateLabel: string;
  sessionStartTs: number;
  sessionEndTs: number;
  serverNowMs: number;
  tfSummaries: Record<'1m' | '5m' | '15m' | '1h' | '4h' | '1D', SessionTimeframeSummary>;
}

export interface StockDetailResponse {
  stock: StockAnalyticsRow;
  candlesByTf: Record<'1m' | '5m' | '15m' | '1h' | '4h' | '1D', CandleBar[]>;
  optionCandlesByTf: Record<'1m' | '5m' | '15m' | '1h' | '4h' | '1D', CandleBar[]>;
  sessionInfo: SessionTimeframeInfo;
  ema9Series15m: number[];
  ema21Series15m: number[];
  rsi14Series15m: number[];
  rsi10Series15m: number[];
  allLevels: PremarkedLevel[];
}

export type AdjustableRsiTimeframe = '1D' | '4h' | '1h' | '15m' | '5m' | '1m' | '1W';

export interface RsiBounds {
  min: number;
  max: number;
}

export type PerTfRsiBounds = Record<AdjustableRsiTimeframe, RsiBounds>;

export type MonthlyRsiPeriod = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface MonthlyRsiPeriodPoint {
  current: number;
  prev: number;
  crossedAbove50: boolean;
  crossedBelow50: boolean;
  crossedAbove70: boolean;
  crossedBelow30: boolean;
}

export interface MonthlyRsiSummary {
  barsCount: number;
  byPeriod: Record<number, MonthlyRsiPeriodPoint>;
  rsi2: MonthlyRsiPeriodPoint;
  rsi14: MonthlyRsiPeriodPoint;
  crossed50CePeriods: number[];
  crossed50PePeriods: number[];
  crossed70CePeriods: number[];
  crossed30PePeriods: number[];
}

export type MonthlyRsiCrossRule = 'NONE' | 'CROSS_50' | 'CROSS_70_30' | 'CROSS_ANY';

export interface MonthlyRsiFilterConfig {
  enabled: boolean;
  period: MonthlyRsiPeriod;
  min: number;
  max: number;
  crossRule: MonthlyRsiCrossRule;
}

export interface VolatilityFilters {
  search: string;
  direction: 'ALL' | Side;
  capTiers: CapTier[];
  sector: string;
  pinchHold: 'ALL' | PinchHold;
  minGapPct: number;
  maxGapPct: number;
  minCashShares: number;
  minRvol200: number;
  minTmRvol20: number;
  minWeeklyRvol?: number;
  minWeeklyRturnover?: number;
  minVol60Burst: number;
  maxSpreadBps: number;
  minAtrPct: number;
  maxAtrPct: number;
  minIvPct: number;
  maxIvPct: number;
  minDeliveryPct: number;
  minOiChangePct: number;
  rsiBounds: PerTfRsiBounds;
  monthlyRsi?: MonthlyRsiFilterConfig;
  onlyRoomAvailable: boolean;
  minRoomPct: number;
  onlyBreakoutGrade: boolean;
  onlyRisingRvol?: boolean;
  minRvolAccel?: number;
}

export interface RsiMaFilterConfig {
  minMtfAlignedCount: number;
  rsiBounds: PerTfRsiBounds;
  monthlyRsi?: MonthlyRsiFilterConfig;
  streakTf: 'ANY_MTF' | AdjustableRsiTimeframe;
  rsiThreshold: number;
  minCandlesAboveThreshold: number;
  minRvol: number;
  minWeeklyRvol?: number;
  minWeeklyRturnover?: number;
  minCashShares: number;
  require15mAboveDailySma: boolean;
  requireDailyWeeklyRising: boolean;
  requireRsi25Cross70: boolean;
  selectedMaPair: 'ALL' | 'EMA 9/21' | 'SMA 20/50' | 'EMA 20/VWAP' | 'SMA 50/200';
  onlyFreshCrossovers: boolean;
  minBreakoutScore: number;
}

export type PositionalBreakoutScope = 'ALL' | 'ANY_BO' | '20D_5D' | '20D' | '5D' | '1D';

export type PositionalStrictMode = 'OFF' | 'TREND_3' | 'DAILY_4' | 'POS_6' | 'ARMED_5' | 'STRICT_7';

export interface PositionalFilterConfig {
  minRvol: number;
  minWeeklyRvol?: number;
  minWeeklyRturnover?: number;
  minWeek1Rvol?: number;
  minWeek1Rturnover?: number;
  minCashShares: number;
  side: 'ALL' | Side;
  rsiComparator: 'GT' | 'LT';
  minRsiCandlesGt70: number;
  rsiThreshold: number;
  rsiBounds: PerTfRsiBounds;
  monthlyRsi?: MonthlyRsiFilterConfig;
  rsiTimeframeMode: 'ANY_MTF' | Timeframe;
  allowPeLt30Mirror: boolean;
  onlyBreakouts: boolean;
  breakoutScope?: PositionalBreakoutScope;
  strictConfluenceMode?: PositionalStrictMode;
  onlyConfirmed: boolean;
  onlyRisingRvol?: boolean;
  minDeliveryPct: number;
  minOiChangePct: number;
  sortBy:
    | 'CONFIRMED_STREAK'
    | 'MOVE_DESC'
    | 'SCORE_DESC'
    | 'DELIV_DESC'
    | 'RVOL_SURGE'
    | 'WEEKLY_RVOL'
    | 'WEEKLY_RTURN'
    | 'WEEK1_RVOL';
}

export type StrategyMonthlyRsiGate =
  | 'NONE'
  | 'M2_CROSS_50'
  | 'M2_ALIGNED_50'
  | 'M14_ALIGNED_50';

export interface PositionalBacktestRequest {
  lookbackTradingDays: number;
  side: 'BOTH' | Side;
  detectionMode?: 'EARLY_IGNITION' | 'STRICT_WEEKLY';
  minWeeklyRvol: number;
  minWeeklyRturnover: number;
  minWeek1Rvol?: number;
  minWeek1Rturnover?: number;
  minDailyRvol: number;
  ceMinDailyRsi: number;
  peMaxDailyRsi: number;
  requireBreakout: boolean;
  firstDetectionOnly: boolean;
  monthlyRsiGate?: StrategyMonthlyRsiGate;
}

export interface PositionalBacktestDetection {
  symbol: string;
  tier: CapTier;
  sector: string;
  lotSize: number;
  side: Side;
  detectedDate: string;
  detectedTs: number;
  daysAgo: number;
  triggerType: '20D_BO' | '5D_BO' | 'WEEKLY_VOL_SURGE';
  triggerLabel: string;
  earlyIgnition: boolean;
  entryPrice: number;
  currentLtp: number;
  weeklyRvolAtDetect: number;
  weeklyRturnoverAtDetect: number;
  week1RvolAtDetect: number;
  week1RturnoverAtDetect: number;
  weeklyTurnoverCrAtDetect: number;
  weeklyDaysAtDetect: number;
  dailyRvolAtDetect: number;
  dailyRturnoverAtDetect: number;
  dailyRsiAtDetect: number;
  weeklyRsiAtDetect: number;
  currentReturnPct: number;
  rawMovePct: number;
  mfePct: number;
  mfePrice: number;
  mfeDate: string;
  maePct: number;
  return5dPct: number | null;
  outcome: 'RUNNER' | 'WIN' | 'LOSS' | 'OPEN';
  liveWeeklyRvol: number;
  liveWeeklyRturnover: number;
  liveWeek1Rvol: number;
  liveWeek1Rturnover: number;
}

export interface PositionalBacktestSummary {
  universeScanned: number;
  stocksWithEnoughHistory: number;
  totalDetections: number;
  uniqueStocksDetected: number;
  ceDetections: number;
  peDetections: number;
  winCount: number;
  lossCount: number;
  runnerCount: number;
  winRatePct: number;
  avgReturnPct: number;
  avgMfePct: number;
  avgMaePct: number;
  bestSymbol: string | null;
  bestReturnPct: number | null;
  bestMfeSymbol: string | null;
  bestMfePct: number | null;
  dateFrom: string | null;
  dateTo: string | null;
}

export interface PositionalBacktestResponse {
  runAtIst: string;
  params: PositionalBacktestRequest;
  summary: PositionalBacktestSummary;
  detections: PositionalBacktestDetection[];
}

export interface StrategyPresetConfig {
  id: string;
  name: string;
  category: 'WEEK1' | 'WEEKLY_4W' | 'MONTHLY_RSI' | 'CONFLUENCE';
  shortFormula: string;
  description: string;
  detectionMode: 'EARLY_IGNITION' | 'STRICT_WEEKLY';
  minWeeklyRvol: number;
  minWeeklyRturnover: number;
  minWeek1Rvol: number;
  minWeek1Rturnover: number;
  minDailyRvol: number;
  ceMinDailyRsi: number;
  peMaxDailyRsi: number;
  requireBreakout: boolean;
  monthlyRsiGate: StrategyMonthlyRsiGate;
}

export interface StrategyTopWinner {
  symbol: string;
  side: Side;
  detectedDate: string;
  mfePct: number;
  currentReturnPct: number;
}

export interface StrategyRsiDailyFrequency {
  date: string;
  shortDate: string;
  totalSignals: number;
  ceSignals: number;
  peSignals: number;
  strongRsiCount: number;
  avgDailyRsi: number | null;
}

export interface StrategyBenchmarkRow {
  preset: StrategyPresetConfig;
  rank: number;
  edgeScore: number;
  totalDetections: number;
  uniqueStocks: number;
  ceCount: number;
  peCount: number;
  winCount: number;
  lossCount: number;
  runnerCount: number;
  winRatePct: number;
  runnerRatePct: number;
  avgReturnPct: number;
  avgMfePct: number;
  avgMaePct: number;
  rewardRiskRatio: number;
  topWinners: StrategyTopWinner[];
  liveMatchSymbols: string[];
  rsiFrequency30d: StrategyRsiDailyFrequency[];
}

export interface StrategyInsightItem {
  id: string;
  title: string;
  verdict: string;
  metricHighlight: string;
  tone: 'emerald' | 'cyan' | 'purple' | 'amber';
}

export interface StrategySuggestionsResponse {
  runAtIst: string;
  lookbackTradingDays: number;
  side: 'BOTH' | Side;
  dateFrom: string | null;
  dateTo: string | null;
  universeScanned: number;
  winnerStrategyId: string | null;
  bestWinRateId: string | null;
  bestMfeId: string | null;
  bestRewardRiskId: string | null;
  strategies: StrategyBenchmarkRow[];
  insights: StrategyInsightItem[];
}

export type W1W4WindowId = 'W1' | 'W2' | 'W3' | 'W4';

export interface W1W4RecordEntry {
  date: string;
  symbol: string;
  side: Side;
  tier: CapTier;
  sector: string;
  entryTimeIst: string;
  entryMinutesOfDay: number;
  exitTimeIst: string | null;
  active: boolean;
  currentWindow: W1W4WindowId | null;
  firstWindow: W1W4WindowId;
  windowsVisited: W1W4WindowId[];
  windowEntryTimes?: Partial<Record<W1W4WindowId, string>>;
  currentWindowSinceIst?: string | null;
  reEntryCount?: number;
  minutesInW1: number;
  minutesInW2: number;
  minutesInW3: number;
  minutesInW4: number;
  totalMinutes: number;
  entryPrice: number;
  currentPrice: number;
  bestPrice: number;
  worstPrice: number;
  bestMovePct: number;
  worstMovePct: number;
  currentMovePct: number;
  entryGapPct?: number;
  entryFromOpenPct?: number;
  entryPinchHold?: PinchHold;
  entryPriority?: GapPriority;
  entryBreakoutType?: PositionalBreakoutType;
  entryBreakoutScore?: number;
  entryActivityScore?: number;
  peakActivityScore?: number;
  currentActivityScore?: number;
  peakActivityTimeIst?: string | null;
  positionalTier?: PositionalPriorityTier | null;
  peakPositionalScore?: number | null;
  entryRvol: number | null;
  peakRvol: number | null;
  currentRvol: number | null;
  entryLevelGuyValid?: boolean;
  entryLevelGuySource?: LevelSource | null;
  entryLevelGuyRoomPts?: number | null;
  levelGuyValid: boolean;
  levelGuyTargetSource: LevelSource | null;
  levelGuyRoomPts: number | null;
  atmStrike: number;
  lotSize?: number;
  entryIvPct?: number;
  atmOptionEntryEst: number;
  atmOptionCurrentEst: number;
  atmOptionBestEst?: number;
  optionPnlPerShare?: number;
  optionPnlPct?: number;
  estLotPnlRs?: number;
  bestEstLotPnlRs?: number;
  optionPricingModelVersion?: number;
  liveSide?: Side;
  lastSeenIst: string;
}

export interface W1W4DailySummaryStock {
  rank: number;
  symbol: string;
  side: Side;
  tier: CapTier;
  sector: string;
  priority: GapPriority | 'CORE';
  positionalTier: PositionalPriorityTier | null;
  isHighPriority: boolean;
  highPriorityReasons: string[];
  firstWindow: W1W4WindowId | null;
  currentWindow: W1W4WindowId | null;
  windowsVisited: W1W4WindowId[];
  active: boolean;
  detectedAtIst: string;
  exitTimeIst: string | null;
  holdMinutes: {
    total: number;
    W1: number;
    W2: number;
    W3: number;
    W4: number;
  };
  activityScore: {
    entry: number;
    peak: number;
    current: number;
    peakTimeIst: string | null;
  };
  positionalPriority: {
    peakScore: number | null;
    currentScore: number | null;
    detectedAtIst: string | null;
    highPriorityAtIst: string | null;
  };
  spot: {
    entry: number;
    current: number;
    best: number;
    worst: number;
    currentMovePct: number;
    bestMovePct: number;
    worstMovePct: number;
  };
  rvol: {
    entry: number | null;
    peak: number | null;
    current: number | null;
  };
  levelGuy: {
    valid: boolean;
    targetSource: LevelSource | null;
    roomPts: number | null;
  };
  atmOption: {
    strike: number;
    lotSize: number | null;
    entryEst: number;
    currentEst: number;
    bestEst: number;
    pnlPerShare: number;
    pnlPct: number;
    estLotPnlRs: number;
    bestEstLotPnlRs: number;
  };
}

export interface W1W4DailySummaryArchive {
  schemaVersion: '1.0';
  reportType: 'W1_W4_DAILY_HIGH_PRIORITY_SUMMARY';
  sessionDate: string;
  exportedAtIso: string;
  exportedAtIst: string;
  recorderStatus: W1W4RecorderStatus;
  overview: {
    totalLoggedEntries: number;
    sustainedEntries: number;
    highPriorityCount: number;
    activeLiveCount: number;
    levelGuyValidCount: number;
    ceCount: number;
    peCount: number;
    netEstLotPnlRs: number;
    peakEstLotPnlRs: number;
    highestPeakActivityScore: number;
    topActivityLeader: {
      symbol: string;
      side: Side;
      peakActivityScore: number;
    } | null;
    windowCounts: Record<W1W4WindowId, number>;
  };
  highPriorityStocks: W1W4DailySummaryStock[];
  allRecordedStocks: W1W4DailySummaryStock[];
}

export interface W1W4RecorderStatus {
  state:
    | 'RECORDING'
    | 'PAUSED_OUTSIDE_HOURS'
    | 'PAUSED_WEEKEND_OR_HOLIDAY'
    | 'PAUSED_FEED_STALLED'
    | 'PAUSED_NO_REAL_DATA';
  reason: string;
  todayIso: string;
  istTime: string;
  isMarketHours: boolean;
  isTradingDay: boolean;
  lastRecordedIst: string | null;
  todayEntryCount: number;
  activeInWallCount: number;
}

export interface W1W4DayResponse {
  date: string;
  status: W1W4RecorderStatus;
  availableDates: string[];
  records: W1W4RecordEntry[];
}

export interface W1W4AllDaysResponse {
  status: W1W4RecorderStatus;
  availableDates: string[];
  dayCounts: Array<{ date: string; count: number; netLotPnlRs: number }>;
  records: W1W4RecordEntry[];
}

export interface W1W4LiveTimingItem {
  symbol: string;
  side: Side;
  firstEntryIst: string;
  entryMinutesOfDay: number;
  firstWindow: W1W4WindowId;
  currentWindow: W1W4WindowId | null;
  currentWindowSinceIst: string;
  totalMinutes: number;
  active: boolean;
  estLotPnlRs: number;
  atmOptionEntryEst: number;
  atmOptionCurrentEst: number;
}

export interface W1W4LiveTimingResponse {
  date: string;
  istTime: string;
  bySymbolSide: Record<string, W1W4LiveTimingItem>;
}

export interface W1W4DaysListResponse {
  status: W1W4RecorderStatus;
  days: Array<{ date: string; count: number; activeCount: number }>;
}
