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

  // Pre-Breakout Swing Coil (4/4 READY or 3/4 Pullback Coil from previous completed close + live trigger)
  swingCoil?: SwingCoilSignal | null;

  // Live Multi-Horizon Breakout Days & 52W Proximity Summary (computed from full 2Y daily bars)
  breakoutHorizon?: {
    side: Side;
    breakoutDays: number;
    spanLabel: string;
    isNew52wHigh: boolean;
    isNew52wLow: boolean;
    isNear52wHigh: boolean;
    isNear52wLow: boolean;
    distTo52wHighPct: number;
    distTo52wLowPct: number;
  };

  // Composite Breakout Probability Score (0 - 100)
  breakoutScore: number;
  breakoutReasons: string[];
  lastTickIst: string;
  firstDetectedAtIst?: string | null;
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
  // Cross-sectional universe percentiles & ₹10k–₹40k 1-lot institutional move capacity
  rvolPercentile?: number; // 0..100 percentile rank of RVOL among all live F&O stocks
  turnoverPercentile?: number; // 0..100 percentile rank of cash turnover among all live F&O stocks
  projected1Lot3PctRs?: number; // Estimated 1-lot ATM option gain on a 3% directional spot move
  institutionalGatePassed?: boolean; // Passed strict high-RVOL + high-Turnover + high-RSI + 1-lot capacity gate
  gateSummary?: string; // Concise diagnostic (e.g. "ELITE: RVOL p98 · Turn p85 · 1L ₹16k" or why excluded)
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
  momentumSide: Side; // Strict CE (bullish) or PE (bearish) side — never clubbed
  ceRank: number | null; // 1, 2, 3, 4, 5... among CE sectors only
  peRank: number | null; // 1, 2, 3, 4, 5... among PE sectors only
  rankDelta: number; // +N = jumped N ranks in last ~15m (rotating in), -N = faded
  ceMomentumScore: number;
  peMomentumScore: number;
  recentMove15mPct: number; // Live last-15m intraday avg % move for rotation tracking
  recentMove30mPct: number; // Live last-30m intraday avg % move
  ceStockCount: number;
  peStockCount: number;
  ceLeaderSymbols: string[];
  peLeaderSymbols: string[];
  updatedAtIst: string;
  becameRank1AtIst: string | null; // Exact IST time this sector took over Sector #1
  dethronedSector: string | null; // Previous #1 sector it overtook (e.g. "NIFTY IT")
  isFreshRank1: boolean; // True if fresh takeover (rotated into #1 recently / after open)
  rank1DurationMin: number | null; // Minutes held at Rank #1
  enteredTop3AtIst: string | null; // Exact IST time this sector entered Top 3 (CE or PE)
  stockCount: number;
  ceWatchCount: number;
  peWatchCount: number;
  confirmedDirection: Side | null;
}

export interface SectorRankChangeEvent {
  id: string;
  sessionDateIso: string;
  side: Side; // Strictly separate CE #1 vs PE #1 changes
  timeIst: string;
  fromSector: string | null;
  toSector: string;
  pctChange: number;
  postOpenMovePct: number;
  source: 'LIVE' | 'INTRADAY_5M';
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
  sectorRotationLog?: SectorRankChangeEvent[];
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
  windowLatestEntryTimes?: Partial<Record<W1W4WindowId, string>>;
  windowTimeline?: Array<{ window: W1W4WindowId; timeIst: string; spotPrice?: number }>;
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
  peakPriceTimeIst?: string | null;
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
  atmOptionWorstEst?: number;
  optionPnlPerShare?: number;
  optionPnlPct?: number;
  peakOptionPnlPerShare?: number;
  peakOptionPnlPct?: number;
  estLotPnlRs?: number;
  bestEstLotPnlRs?: number;
  maxDrawdownLotPnlRs?: number;
  optionPricingModelVersion?: number;
  optionPriceSource?: 'LIVE_EXCHANGE' | 'ESTIMATED_BS';
  // Rich analytical context captured at W1–W4 entry for post-session CSV analysis
  entrySectorRank?: string | null; // e.g. "CE #1", "PE #2"
  entrySectorRank1SinceIst?: string | null;
  entrySwingCoil?: string | null; // e.g. "4/4 TRIGGERED", "3/4 COIL", "NONE"
  entryDailyRsi6?: number | null;
  entryRsi15m?: number | null;
  entryH1OptRsi5?: number | null;
  entryTurnoverCr?: number | null;
  entryRvolPercentile?: number | null;
  entryTurnoverPercentile?: number | null;
  entrySupertrendAligned?: boolean | null;
  entryOptionAboveR1?: boolean | null;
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

export interface W1W4WindowTransitionItem {
  window: W1W4WindowId;
  timeIst: string;
  spotPrice?: number;
}

export interface W1W4LiveTimingItem {
  symbol: string;
  side: Side;
  firstEntryIst: string;
  entryMinutesOfDay: number;
  firstWindow: W1W4WindowId;
  currentWindow: W1W4WindowId | null;
  currentWindowSinceIst: string;
  windowEntryTimes: Partial<Record<W1W4WindowId, string>>;
  windowLatestEntryTimes: Partial<Record<W1W4WindowId, string>>;
  minutesByWindow: Record<W1W4WindowId, number>;
  windowsVisited: W1W4WindowId[];
  windowTimeline: W1W4WindowTransitionItem[];
  totalMinutes: number;
  active: boolean;
  entryPrice?: number;
  bestPrice?: number;
  worstPrice?: number;
  dayLow?: number;
  dayHigh?: number;
  atmStrike?: number;
  bestMovePct?: number;
  optBottomTimeIst?: string | null;
  peakPriceTimeIst?: string | null;
  estLotPnlRs: number;
  bestEstLotPnlRs: number;
  peakOptionPnlPct?: number;
  atmOptionEntryEst: number;
  atmOptionCurrentEst: number;
  atmOptionBestEst: number;
  source?: 'LIVE' | 'SAVED_SESSION' | 'FALLBACK';
}

export interface W1W4LiveTimingResponse {
  date: string;
  sessionDate: string;
  isLatestSessionFallback: boolean;
  istTime: string;
  bySymbolSide: Record<string, W1W4LiveTimingItem>;
}

export interface W1W4DaysListResponse {
  status: W1W4RecorderStatus;
  days: Array<{ date: string; count: number; activeCount: number }>;
}

export type ArchiveEventCategory =
  | 'W1_W4_WINDOW'
  | 'IMP_GOLD'
  | 'IMP_POSITIONAL'
  | 'CANDLE_STREAK'
  | 'ALERT';

export interface RecordedSessionEvent {
  id: string;
  date: string;
  timeIst: string;
  tsMs: number;
  lastUpdatedMs?: number;
  category: 'IMP_GOLD' | 'IMP_STRENGTHENING' | 'CANDLE_STREAK' | 'ALERT';
  symbol: string;
  side: Side;
  sector: string;
  stageLabel: string;
  spotLtp: number;
  spotBest?: number;
  spotWorst?: number;
  spotLatest?: number;
  atmStrike: number | null;
  lotSize?: number | null;
  optionLtp: number | null;
  optionBest?: number | null;
  optionWorst?: number | null;
  optionLatest?: number | null;
  optionPriceSource?: 'LIVE_EXCHANGE' | 'ESTIMATED_BS';
  score: number | null;
  conditions: string | null;
  cashPivot: string | null;
  optionPivot: string | null;
  rvol: number | null;
  rvolPercentile?: number | null;
  turnoverCr?: number | null;
  turnoverPercentile?: number | null;
  gapPct?: number | null;
  postOpenMovePct?: number | null;
  dailyRsi6?: number | null;
  intradayRsi15m?: number | null;
  h1OptRsi5?: number | null;
  supertrendAligned?: boolean | null;
  optionAboveR1?: boolean | null;
  sectorRank?: string | null;
  sectorRank1SinceIst?: string | null;
  swingCoilStatus?: string | null;
  levelGuyRoomPts?: number | null;
  levelGuySource?: string | null;
  holdMinutes?: number | null;
  peakPriceTimeIst?: string | null;
  bestLotPnlRs?: number | null;
  latestLotPnlRs?: number | null;
  maxDrawdownLotPnlRs?: number | null;
  details: string;
}

export interface UnifiedRecordedRow {
  weekStart: string;
  weekEnd: string;
  weekLabel: string;
  date: string;
  dayShort: string;
  timeIst: string;
  category: ArchiveEventCategory;
  symbol: string;
  side: Side;
  sector: string;
  sectorRank?: string;
  sectorRank1SinceIst?: string;
  stageOrWindow: string;
  // Separate W1–W4 window entry times & durations for effortless Excel/Python analysis
  w1FirstTimeIst?: string;
  w2FirstTimeIst?: string;
  w3FirstTimeIst?: string;
  w4FirstTimeIst?: string;
  latestReEntryTimeIst?: string;
  reEntryCount?: number | null;
  w1Min?: number | null;
  w2Min?: number | null;
  w3Min?: number | null;
  w4Min?: number | null;
  // Pre-breakout & indicator context at detection
  swingCoilStatus?: string;
  gapPct?: number | null;
  postOpenMovePct?: number | null;
  dailyRsi6?: number | null;
  intradayRsi15m?: number | null;
  h1OptRsi5?: number | null;
  rvol: number | null;
  rvolPercentile?: number | null;
  turnoverCr?: number | null;
  turnoverPercentile?: number | null;
  supertrendAligned?: string;
  optionAboveR1?: string;
  levelGuyRoomPts?: number | null;
  // Spot & ATM Option MFE / MAE / Net outcomes across ALL categories
  spotAtDetect: number | null;
  spotLatestOrBest: number | null;
  spotWorst?: number | null;
  spotLatest?: number | null;
  spotMfePct?: number | null;
  spotMaePct?: number | null;
  spotNetPct?: number | null;
  atmStrike: number | null;
  lotSize?: number | null;
  optAtDetect: number | null;
  optLatestOrBest: number | null;
  optWorst?: number | null;
  optLatest?: number | null;
  optPriceSource?: string;
  score: number | null;
  conditions: string;
  pivotSummary: string;
  holdMinutes: number | null;
  peakPriceTimeIst?: string | null;
  estLotPnlRs: number | null;
  bestLotPnlRs?: number | null;
  maxDrawdownLotPnlRs?: number | null;
  isSub1mFlicker?: string;
  details: string;
}

export interface WeeklyDaySlot {
  dateIso: string;
  dayNum: string;
  monthShort: string;
  dayShort: string;
  isToday: boolean;
  isHoliday: boolean;
  hasData: boolean;
  w1w4Count: number;
  goldCount: number;
  positionalCount: number;
  candleStreakCount: number;
  alertEventCount: number;
  totalRecorded: number;
}

export interface TradingWeekBucket {
  weekStart: string; // Monday YYYY-MM-DD
  weekEnd: string; // Friday YYYY-MM-DD
  weekLabel: string; // e.g. "30 Nov – 04 Dec 2026"
  dayRangeShort: string; // e.g. "30 · 01 · 02 · 03 · 04"
  isCurrentWeek: boolean;
  savedDaysCount: number;
  totalRecorded: number;
  w1w4Count: number;
  goldCount: number;
  candleStreakCount: number;
  alertEventCount: number;
  days: WeeklyDaySlot[]; // Exactly 5 trading days (Mon–Fri)
}

export interface WeeklyCatalogResponse {
  todayIso: string;
  istTime: string;
  isRecordingNow: boolean;
  recordingWindowLabel: string;
  totalSavedDays: number;
  totalWeeks: number;
  totalRecordedItems: number;
  savedDates: string[];
  last5Sessions: WeeklyDaySlot[]; // Latest 5 saved trading sessions, ordered chronologically (oldest -> newest)
  weeks: TradingWeekBucket[];
}

export interface ArchiveTimelineResponse {
  mode: 'day' | 'week' | 'last5' | 'all';
  label: string;
  datesIncluded: string[];
  totalCount: number;
  categoryCounts: Record<ArchiveEventCategory, number>;
  rows: UnifiedRecordedRow[];
}

export type SwingCoilTier = 'READY_4_OF_4' | 'COIL_3_OF_4';
export type SwingCoilLiveStatus = 'TRIGGERED' | 'TESTING' | 'ARMED' | 'FAILED';

export interface SwingCoilSignal {
  symbol: string;
  sector: string;
  side: Side; // 'CE' (bullish coil under swing high) | 'PE' (bearish coil above swing low)
  tier: SwingCoilTier;
  scoreOf4: 3 | 4;
  basisDateIso: string; // Completed trading day close this coil was computed from
  basisClose: number;
  triggerPrice: number; // Unbroken Swing High (CE) or Swing Low (PE)
  triggerPivotDateIso: string;
  invalidationPrice: number | null; // Last Swing Low (CE) or Swing High (PE)
  distToTriggerAtClosePct: number; // % distance at basis close (0..4.5%)
  distToTriggerLivePct: number; // % remaining live (<= 0 means already broken!)
  moveBeyondTriggerPct: number; // Positive when live LTP has broken past triggerPrice
  vol3ToVol20: number; // Average 3d vol / prior 20d vol (< 1.0 = QUIET)
  closePos: number; // 0..1 position of close within day's range (>=0.80 CE / <=0.20 PE)
  conditions: {
    near: boolean;
    quiet: boolean;
    strongClose: boolean;
    structureAligned: boolean; // HL for CE, LH for PE
  };
  liveStatus: SwingCoilLiveStatus;
  triggeredLive: boolean;
  triggeredAtIst: string | null;
  liveLtp: number;
  liveDayHigh: number;
  liveDayLow: number;
  liveChangePct: number;
  liveRvol: number | null;
  optionSymbol: string;
  optionStrike: number;
  optionLtp: number;
  optionAboveR1: boolean;
  isGoldNow: boolean;
  goldRank: number | null;
  positionalScore: number | null;
}

export interface SwingCoilFunnelRow {
  label: string;
  perDay: number;
  brokePct: number;
  gainGe3Pct: number;
  median3dRetPct: number;
  upRatePct: number;
  sampleCount: number;
}

export interface SwingCoilHistoryPick {
  symbol: string;
  sector: string;
  side: Side;
  tier: SwingCoilTier;
  distPct: number;
  vol3ToVol20: number;
  triggerPrice: number;
  done: boolean;
  broke: boolean;
  maxGainPct: number | null;
  ret3dPct: number | null;
}

export interface SwingCoilHistoryDay {
  dateIso: string;
  totalPicks: number;
  ready4Count: number;
  coil3Count: number;
  picks: SwingCoilHistoryPick[];
}

export interface SwingCoilWatchlistResponse {
  generatedAtIst: string;
  todayBasisDateIso: string | null;
  nextBasisDateIso: string | null;
  universeEvaluated: number;
  backtestSessions: number;
  backtestDateFrom: string | null;
  backtestDateTo: string | null;
  breakoutMedianVolXCe: number | null;
  breakoutMedianVolXPe: number | null;
  todayActiveCoils: SwingCoilSignal[];
  nextSessionCoils: SwingCoilSignal[];
  funnelCe: SwingCoilFunnelRow[];
  funnelPe: SwingCoilFunnelRow[];
  recentHistoryCe: SwingCoilHistoryDay[];
  recentHistoryPe: SwingCoilHistoryDay[];
}

export type ThreeVolTimeframe = '5m' | '15m' | '1h' | '1D';
export type ThreeVolTimeMode = 'Cumulative' | 'Regular';

export interface ThreeVolBarPoint {
  time: string;
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  // 1. Official Relative Volume at Time
  timeRvol: number | null;
  currentTimeVol: number;
  pastTimeVol: number | null;
  // 2. Classic veryfid Relative Volume
  classicAvg: number | null;
  classicRvol: number | null;
  sma20: number | null;
  lsma50: number | null;
  hullMa: number | null;
  almaVol: number | null;
  stdVol21: number | null;
  zlsmaDiff: number | null;
  isAnomaly: boolean;
  entrySignal: boolean;
  increasedVolume: boolean;
  // 3. Flux SuperTrend(10,3) + Directional RV + Gaussian KDE
  stValue: number | null;
  stDirection: 'BULL' | 'BEAR';
  buyRv: number | null;
  sellRv: number | null;
  fluxKdePct: number | null;
  bullSignal: boolean;
  bearSignal: boolean;
}

export interface ThreeVolStockRow {
  symbol: string;
  sector: string;
  tier: CapTier;
  ltp: number;
  liveChangePct: number;
  dayVolume: number;
  barTimeIst: string;
  // 1. Official Relative Volume at Time (10D anchor)
  timeRvol: number | null;
  currentTimeVol: number;
  pastTimeVol: number | null;
  sessionsCompared: number;
  // 2. Classic veryfid Relative Volume (30-bar previous SMA)
  classicRvol: number | null;
  classicAvg: number | null;
  barVolume: number;
  lsma50: number | null;
  stdVol21: number | null;
  zlsmaDiff: number | null;
  isAnomaly: boolean;
  entrySignal: boolean;
  entrySources: string[]; // e.g. ['LSMA50', 'LSMA21', 'LSMA6']
  increasedVolume: boolean;
  isGreenBar: boolean;
  // 3. Flux SuperTrend(10,3) + Directional RV + Gaussian KDE
  stValue: number | null;
  stDirection: 'BULL' | 'BEAR';
  distToStPct: number | null;
  buyRv: number | null;
  sellRv: number | null;
  activeDirRv: number | null;
  fluxKdePct: number | null;
  kdeBullSamples: number;
  kdeBearSamples: number;
  freshBullSignal: boolean;
  freshBearSignal: boolean;
  lastSignalSide: 'BULL' | 'BEAR' | null;
  lastSignalTimeIst: string | null;
  lastSignalBarsAgo: number | null;
  lastSignalKdePct: number | null;
}

export interface ThreeVolScannerResponse {
  generatedAtIst: string;
  timeframe: ThreeVolTimeframe;
  timeMode: ThreeVolTimeMode;
  timeLength: number;
  avgLength: number;
  kdeThresholdPct: number;
  thresholdEnabled: boolean;
  universeEvaluated: number;
  summary: {
    timeRvolGt15Count: number;
    classicRvolGt15Count: number;
    anomalyCount: number;
    entrySignalCount: number;
    freshBullCount: number;
    freshBearCount: number;
    highKdeCount: number;
  };
  rows: ThreeVolStockRow[];
}

export interface ThreeVolSeriesResponse {
  symbol: string;
  sector: string;
  timeframe: ThreeVolTimeframe;
  timeMode: ThreeVolTimeMode;
  generatedAtIst: string;
  summary: ThreeVolStockRow | null;
  bars: ThreeVolBarPoint[];
}

export type BreakoutHorizonBucket =
  | '52W_BREAK'
  | '6M_BREAK'
  | '3M_BREAK'
  | '2M_BREAK'
  | '1M_BREAK'
  | 'NEAR_52W'
  | 'SHORT_TERM'
  | 'NONE';

export interface BreakoutHorizonRow {
  symbol: string;
  sector: string;
  sectorIndex?: string;
  tier: CapTier;
  side: Side; // Active breakout direction (or live day direction if no breakout)
  liveDaySide: Side;
  ltp: number;
  prevClose: number;
  dayHigh: number;
  dayLow: number;
  liveChangePct: number;
  gapPct: number;
  rvolTm20: number | null;
  turnoverCr: number;
  cashShares: number;
  rsi6Daily: number | null;
  rsi5_1hOpt: number | null;
  lotSize: number;
  optionSymbol: string;
  optionStrike: number;
  optionSide: Side;
  optionLtp: number;
  est1Lot3PctRs: number;
  priority: GapPriority;
  positionalTier: PositionalPriorityTier | null;
  candleStreak5m: number; // Max live/peak 5m RSI(9) streak (0..8) for 3-place confluence matching
  // Real trading-day breakout span across full 2Y NSE daily history
  historyDaysAvailable: number;
  breakoutDays: number; // Exact consecutive prior trading days exceeded by live LTP
  intradayPeakBreakoutDays: number; // Same using today's Day High (CE) / Day Low (PE)
  ceBreakoutDays: number;
  peBreakoutDays: number;
  breakoutMonthsApprox: number; // breakoutDays / 21
  breakoutSpanLabel: string; // e.g. "2Y High (495D)", "52W+ (268D)", "3.1M (65D)", "2.1M (44D)", "20D (1M)"
  brokenLevelPrice: number | null; // Highest prior high broken (CE) or lowest prior low broken (PE)
  pctBeyondBrokenLevel: number | null;
  lastHigherOrLowerDateIso: string | null; // Last date price was higher (CE) or lower (PE); null = full-history extreme
  lastHigherOrLowerPrice: number | null;
  horizonBucket: BreakoutHorizonBucket;
  // 52-Week (252 trading days) High / Low & Proximity
  prior52wHigh: number;
  prior52wLow: number;
  high52w: number;
  low52w: number;
  high52wDateIso: string | null;
  low52wDateIso: string | null;
  distTo52wHighPct: number; // >= 0 means breaking above prior 52W High; -1.5 means 1.5% below 52W High
  distTo52wLowPct: number; // <= 0 means breaking below prior 52W Low; +1.5 means 1.5% above 52W Low
  range52wPosPct: number; // 0..100 position within 52W range
  isNew52wHigh: boolean;
  isNew52wLow: boolean;
  touched52wHighToday: boolean;
  touched52wLowToday: boolean;
  isNear52wHigh: boolean; // Within 3% below prior 52W High
  isNear52wLow: boolean; // Within 3% above prior 52W Low
  isAllHistoryHigh: boolean;
  isAllHistoryLow: boolean;
  // Multi-horizon exact price checkpoints (prior completed trading days)
  high20d: number | null;
  low20d: number | null;
  high42d: number | null; // ~2 Months
  low42d: number | null;
  high63d: number | null; // ~3 Months
  low63d: number | null;
  high126d: number | null; // ~6 Months
  low126d: number | null;
  broke20d: boolean;
  broke42d: boolean;
  broke63d: boolean;
  broke126d: boolean;
  broke252d: boolean;
}

export interface BreakoutHorizonResponse {
  generatedAtIst: string;
  universeEvaluated: number;
  avgHistoryDays: number;
  maxHistoryDays: number;
  summary: {
    new52wHighCount: number;
    new52wLowCount: number;
    near52wHighCount: number;
    near52wLowCount: number;
    break6mPlusCount: number;
    break3mPlusCount: number;
    break2mPlusCount: number;
    break1mPlusCount: number;
    ceBreak20dCount: number;
    peBreak20dCount: number;
  };
  rows: BreakoutHorizonRow[];
}



