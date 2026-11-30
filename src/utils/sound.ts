/**
 * Spoken Voice Alert Engine (Web Speech API)
 * Replaces the generic tone buzzer with crisp trading-desk voice announcements:
 *   "Window 1. Prestige, Call. Time 9 27 AM."
 *   "Window 1, 5 minute and 1 minute. Reliance, Call. Time 10 24 AM."
 *
 * Uses a deduplicated FIFO queue so rapid multi-stock updates never overlap or buzz.
 */

export type VoiceAlertScope = 'ALL' | 'STRICT_ONLY';

export interface VoiceAlertPayload {
  /** Spoken window/trigger name, e.g. "Window 1", "Window 2", "Positional 5 minute and 1 minute" */
  windowLabel: string;
  /** NSE symbol, e.g. "RELIANCE", "GODREJPROP", "M&M" */
  symbol: string;
  /** Direction side: CE -> "Call", PE -> "Put" */
  side: 'CE' | 'PE';
  /** IST time string like "09:27:14" or "14:05" */
  timeIst?: string;
  /** Prioritize at front of queue (e.g. Strict 5m+1m alert) */
  priority?: boolean;
  /** Optional dedupe key to prevent repeating the same announcement within 3 minutes */
  dedupeKey?: string;
  /** Bypass dedupe (e.g. manual Replay / Test click) */
  force?: boolean;
}

const SYMBOL_SPEECH_MAP: Record<string, string> = {
  'M&M': 'M and M',
  'M&MFIN': 'M and M Finance',
  LT: 'L and T',
  LTIM: 'L T I Mindtree',
  LTF: 'L and T Finance',
  LTTS: 'L and T Tech',
  HDFCBANK: 'HDFC Bank',
  ICICIBANK: 'ICICI Bank',
  KOTAKBANK: 'Kotak Bank',
  AXISBANK: 'Axis Bank',
  SBIN: 'S B I',
  INDUSINDBK: 'IndusInd Bank',
  BANDHANBNK: 'Bandhan Bank',
  FEDERALBNK: 'Federal Bank',
  IDFCFIRSTB: 'IDFC First Bank',
  AUBANK: 'A U Bank',
  RBLBANK: 'R B L Bank',
  BANKBARODA: 'Bank of Baroda',
  PNB: 'P N B',
  CANBK: 'Canara Bank',
  UNIONBANK: 'Union Bank',
  INDIANB: 'Indian Bank',
  YESBANK: 'Yes Bank',
  BAJFINANCE: 'Bajaj Finance',
  BAJAJFINSV: 'Bajaj Finserv',
  'BAJAJ-AUTO': 'Bajaj Auto',
  SBILIFE: 'S B I Life',
  SBICARD: 'S B I Card',
  HDFCLIFE: 'HDFC Life',
  HDFCAMC: 'HDFC A M C',
  ICICIGI: 'ICICI Lombard',
  ICICIPRULI: 'ICICI Prudential',
  CHOLAFIN: 'Chola Finance',
  SHRIRAMFIN: 'Shriram Finance',
  MUTHOOTFIN: 'Muthoot Finance',
  MANAPPURAM: 'Manappuram',
  LICHSGFIN: 'L I C Housing',
  LICI: 'L I C',
  JIOFIN: 'Jio Financial',
  ABCAPITAL: 'Aditya Birla Capital',
  TATAMOTORS: 'Tata Motors',
  TATASTEEL: 'Tata Steel',
  TATAPOWER: 'Tata Power',
  TATACONSUM: 'Tata Consumer',
  TATACOMM: 'Tata Comm',
  TATACHEM: 'Tata Chemicals',
  TATAELXSI: 'Tata Elxsi',
  TATATECH: 'Tata Tech',
  TCS: 'T C S',
  INFY: 'Infosys',
  HCLTECH: 'H C L Tech',
  TECHM: 'Tech Mahindra',
  WIPRO: 'Wipro',
  COFORGE: 'Coforge',
  PERSISTENT: 'Persistent',
  MPHASIS: 'Mphasis',
  KPITTECH: 'K P I T Tech',
  OFSS: 'Oracle Finserv',
  BHARTIARTL: 'Bharti Airtel',
  RELIANCE: 'Reliance',
  SUNPHARMA: 'Sun Pharma',
  DRREDDY: 'Doctor Reddys',
  DIVISLAB: 'Divis Lab',
  CIPLA: 'Cipla',
  APOLLOHOSP: 'Apollo Hospitals',
  MAXHEALTH: 'Max Healthcare',
  LUPIN: 'Lupin',
  AUROPHARMA: 'Auro Pharma',
  TORNTPHARM: 'Torrent Pharma',
  ALKEM: 'Alkem',
  ZYDUSLIFE: 'Zydus Life',
  BIOCON: 'Biocon',
  GLENMARK: 'Glenmark',
  LAURUSLABS: 'Laurus Labs',
  SYNGENE: 'Syngene',
  GRANULES: 'Granules',
  LODHA: 'Lodha',
  GODREJPROP: 'Godrej Properties',
  GODREJCP: 'Godrej Consumer',
  PRESTIGE: 'Prestige',
  DLF: 'D L F',
  OBEROIRLTY: 'Oberoi Realty',
  PHOENIXLTD: 'Phoenix Mills',
  NCC: 'N C C',
  NBCC: 'N B C C',
  MARUTI: 'Maruti',
  EICHERMOT: 'Eicher Motors',
  HEROMOTOCO: 'Hero MotoCorp',
  TVSMOTOR: 'T V S Motor',
  ASHOKLEY: 'Ashok Leyland',
  BHARATFORG: 'Bharat Forge',
  MOTHERSON: 'Motherson',
  EXIDEIND: 'Exide',
  APOLLOTYRE: 'Apollo Tyres',
  BALKRISIND: 'Balkrishna Industries',
  SONACOMS: 'Sona Comstar',
  ESCORTS: 'Escorts',
  TIINDIA: 'Tube Investments',
  ADANIENT: 'Adani Enterprises',
  ADANIPORTS: 'Adani Ports',
  ADANIGREEN: 'Adani Green',
  ADANIENSOL: 'Adani Energy',
  ATGL: 'Adani Total Gas',
  AMBUJACEM: 'Ambuja Cement',
  ACC: 'A C C',
  ULTRACEMCO: 'UltraTech Cement',
  SHREECEM: 'Shree Cement',
  GRASIM: 'Grasim',
  DALBHARAT: 'Dalmia Bharat',
  RAMCOCEM: 'Ramco Cements',
  JKCEMENT: 'J K Cement',
  HINDUNILVR: 'Hindustan Unilever',
  ITC: 'I T C',
  NESTLEIND: 'Nestle',
  BRITANNIA: 'Britannia',
  DABUR: 'Dabur',
  MARICO: 'Marico',
  COLPAL: 'Colgate',
  UNITDSPR: 'United Spirits',
  UBL: 'United Breweries',
  VBL: 'Varun Beverages',
  DMART: 'D Mart',
  TRENT: 'Trent',
  TITAN: 'Titan',
  ASIANPAINT: 'Asian Paints',
  BERGEPAINT: 'Berger Paints',
  PIDILITIND: 'Pidilite',
  INDIGO: 'IndiGo',
  INDHOTEL: 'Indian Hotels',
  ZOMATO: 'Zomato',
  ETERNAL: 'Eternal',
  NAUKRI: 'Naukri',
  POLICYBZR: 'Policybazaar',
  DELHIVERY: 'Delhivery',
  NYKAA: 'Nykaa',
  PAYTM: 'Paytm',
  JUBLFOOD: 'Jubilant FoodWorks',
  PAGEIND: 'Page Industries',
  KALYANKJIL: 'Kalyan Jewellers',
  HINDALCO: 'Hindalco',
  JSWSTEEL: 'J S W Steel',
  JINDALSTEL: 'Jindal Steel',
  VEDL: 'Vedanta',
  NMDC: 'N M D C',
  NATIONALUM: 'Nalco',
  SAIL: 'Sail',
  HINDCOPPER: 'Hindustan Copper',
  COALINDIA: 'Coal India',
  ONGC: 'O N G C',
  OIL: 'Oil India',
  NTPC: 'N T P C',
  POWERGRID: 'Power Grid',
  BPCL: 'B P C L',
  IOC: 'Indian Oil',
  HINDPETRO: 'H P C L',
  GAIL: 'Gail',
  IGL: 'I G L',
  MGL: 'M G L',
  PETRONET: 'Petronet',
  JSWENERGY: 'J S W Energy',
  TORNTPOWER: 'Torrent Power',
  NHPC: 'N H P C',
  SJVN: 'S J V N',
  CESC: 'C E S C',
  RECLTD: 'R E C',
  PFC: 'P F C',
  IREDA: 'Ireda',
  IRFC: 'I R F C',
  IRCTC: 'I R C T C',
  RVNL: 'R V N L',
  HAL: 'H A L',
  BEL: 'B E L',
  BHEL: 'B H E L',
  BDL: 'B D L',
  MAZDOCK: 'Mazagon Dock',
  CONCOR: 'Concor',
  CGPOWER: 'C G Power',
  SIEMENS: 'Siemens',
  ABB: 'A B B',
  CUMMINSIND: 'Cummins',
  POLYCAB: 'Polycab',
  HAVELLS: 'Havells',
  VOLTAS: 'Voltas',
  BLUESTARCO: 'Blue Star',
  DIXON: 'Dixon',
  KEI: 'K E I',
  APLAPOLLO: 'A P L Apollo',
  ASTRAL: 'Astral',
  SUPREMEIND: 'Supreme Industries',
  SRF: 'S R F',
  PIIND: 'P I Industries',
  UPL: 'U P L',
  DEEPAKNTR: 'Deepak Nitrite',
  CHAMBLFERT: 'Chambal Fertilisers',
  COROMANDEL: 'Coromandel',
  BSE: 'B S E',
  CDSL: 'C D S L',
  MCX: 'M C X',
  ANGELONE: 'Angel One',
  CAMS: 'Cams',
  KFINTECH: 'K Fin Tech',
  IEX: 'I E X',
  MFSL: 'Max Financial',
  INDUSTOWER: 'Indus Towers',
  IDEA: 'Vodafone Idea',
  HFCL: 'H F C L',
  GMRAIRPORT: 'G M R Airport',
  PATANJALI: 'Patanjali',
  SOLARINDS: 'Solar Industries',
  UNOMINDA: 'Uno Minda',
  BOSCHLTD: 'Bosch',
  HUDCO: 'Hudco',
};

export function isVoiceSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function formatSymbolForSpeech(symbol: string): string {
  const clean = symbol.trim().toUpperCase();
  if (SYMBOL_SPEECH_MAP[clean]) return SYMBOL_SPEECH_MAP[clean];
  // Short 2-3 char uppercase tickers sound clearest spelled out ("A B B", "D L F")
  if (/^[A-Z]{2,3}$/.test(clean)) {
    return clean.split('').join(' ');
  }
  // Longer words read naturally when title-cased instead of ALL CAPS
  return clean
    .replace(/&/g, ' and ')
    .replace(/-/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatIstTimeForSpeech(timeIst?: string): string {
  let hh = 0;
  let mm = 0;
  const match = timeIst?.match(/(\d{1,2}):(\d{2})/);
  if (match) {
    hh = parseInt(match[1], 10);
    mm = parseInt(match[2], 10);
  } else {
    const ist = new Date(Date.now() + 19800 * 1000);
    hh = ist.getUTCHours();
    mm = ist.getUTCMinutes();
  }
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  if (mm === 0) return `${h12} ${ampm}`;
  if (mm < 10) return `${h12} oh ${mm} ${ampm}`;
  return `${h12} ${mm} ${ampm}`;
}

export function formatWindowNameForSpeech(win: 'W1' | 'W2' | 'W3' | 'W4'): string {
  switch (win) {
    case 'W1':
      return 'Window 1';
    case 'W2':
      return 'Window 2';
    case 'W3':
      return 'Window 3';
    case 'W4':
      return 'Window 4';
  }
}

export function describeStrictAlertWindow(
  headline: string,
  w1w4Window?: 'W1' | 'W2' | 'W3' | 'W4' | null
): string {
  const winPrefix = w1w4Window ? `${formatWindowNameForSpeech(w1w4Window)}, ` : 'Positional ';
  if (headline.includes('BOTH ALIGNED') || headline.includes('5m (8/8) + 1m (10/10)')) {
    return `${winPrefix}5 minute and 1 minute`;
  }
  if (headline.includes('5m (8/8')) {
    return `${winPrefix}5 minute`;
  }
  if (headline.includes('1m (10/10')) {
    return `${winPrefix}1 minute`;
  }
  return w1w4Window ? formatWindowNameForSpeech(w1w4Window) : 'Positional alert';
}

interface QueuedUtterance {
  text: string;
  priority: boolean;
}

const speechQueue: QueuedUtterance[] = [];
const recentSpokenAt = new Map<string, number>();
let isSpeaking = false;
let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
const MAX_QUEUE_LEN = 4;
const DEDUPE_MS = 180_000; // 3 minutes

function pickBestVoice(): SpeechSynthesisVoice | null {
  if (!isVoiceSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;
  // Prefer crisp Indian English voice for NSE stock names, then UK/US English
  return (
    voices.find((v) => v.lang.toLowerCase() === 'en-in') ??
    voices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ??
    voices.find((v) => v.lang.toLowerCase() === 'en-gb' && !v.name.toLowerCase().includes('compact')) ??
    voices.find((v) => v.lang.toLowerCase() === 'en-us' && v.name.toLowerCase().includes('google')) ??
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ??
    voices[0]
  );
}

function pumpQueue() {
  if (!isVoiceSupported()) return;
  if (isSpeaking || speechQueue.length === 0) return;

  const next = speechQueue.shift();
  if (!next) return;

  try {
    isSpeaking = true;
    const utter = new SpeechSynthesisUtterance(next.text);
    const voice = pickBestVoice();
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    } else {
      utter.lang = 'en-IN';
    }
    utter.rate = 1.03;
    utter.pitch = 1.0;
    utter.volume = 1.0;

    const finish = () => {
      if (watchdogTimer) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
      isSpeaking = false;
      // Short breath between consecutive announcements
      if (speechQueue.length > 0) {
        setTimeout(pumpQueue, 180);
      }
    };

    utter.onend = finish;
    utter.onerror = finish;

    // Chrome sometimes drops onend in background tabs; safety watchdog recovers queue
    watchdogTimer = setTimeout(() => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      finish();
    }, 9000);

    window.speechSynthesis.speak(utter);
  } catch {
    isSpeaking = false;
  }
}

export function buildVoiceAlertText(payload: VoiceAlertPayload): string {
  const stockSpoken = formatSymbolForSpeech(payload.symbol);
  const sideSpoken = payload.side === 'CE' ? 'Call' : 'Put';
  const timeSpoken = formatIstTimeForSpeech(payload.timeIst);
  return `${payload.windowLabel}. ${stockSpoken}, ${sideSpoken}. Time ${timeSpoken}.`;
}

export function speakAlertCallout(payload: VoiceAlertPayload): string | null {
  if (!isVoiceSupported()) return null;

  const now = Date.now();
  const dedupeKey =
    payload.dedupeKey ?? `${payload.windowLabel}:${payload.symbol}:${payload.side}`;

  if (!payload.force) {
    const lastTs = recentSpokenAt.get(dedupeKey);
    if (lastTs && now - lastTs < DEDUPE_MS) {
      return null;
    }
  }
  recentSpokenAt.set(dedupeKey, now);

  // Prune old dedupe keys periodically
  if (recentSpokenAt.size > 200) {
    for (const [k, ts] of recentSpokenAt.entries()) {
      if (now - ts > DEDUPE_MS * 2) recentSpokenAt.delete(k);
    }
  }

  const text = buildVoiceAlertText(payload);

  if (payload.force) {
    // User clicked Replay or Test — speak immediately
    stopVoiceAlerts();
    speechQueue.push({ text, priority: true });
    pumpQueue();
    return text;
  }

  if (payload.priority) {
    speechQueue.unshift({ text, priority: true });
  } else {
    speechQueue.push({ text, priority: false });
  }

  // Cap queue so bursts stay fresh instead of lagging minutes behind
  while (speechQueue.length > MAX_QUEUE_LEN) {
    const dropIdx = speechQueue.findIndex((q) => !q.priority);
    if (dropIdx >= 0) {
      speechQueue.splice(dropIdx, 1);
    } else {
      speechQueue.pop();
    }
  }

  pumpQueue();
  return text;
}

export function speakRawMessage(text: string): void {
  if (!isVoiceSupported()) return;
  stopVoiceAlerts();
  speechQueue.push({ text, priority: true });
  pumpQueue();
}

export interface PositionalVoiceAlertPayload {
  symbol: string;
  side: 'CE' | 'PE';
  score: number;
  tierLabel: string;
  rank?: number;
  timeIst?: string;
  force?: boolean;
}

export function speakPositionalPriorityAlert(
  payload: PositionalVoiceAlertPayload
): string | null {
  if (!isVoiceSupported()) return null;

  const now = Date.now();
  const dedupeKey = `IMP_POS:${payload.symbol}:${payload.side}:${payload.tierLabel}`;
  if (!payload.force) {
    const lastTs = recentSpokenAt.get(dedupeKey);
    if (lastTs && now - lastTs < 300_000) {
      return null;
    }
  }
  recentSpokenAt.set(dedupeKey, now);

  const stockSpoken = formatSymbolForSpeech(payload.symbol);
  const sideSpoken = payload.side === 'CE' ? 'Call' : 'Put';
  const timeSpoken = formatIstTimeForSpeech(payload.timeIst);
  const rankPart = payload.rank && payload.rank <= 2 ? ` Rank ${payload.rank}.` : '';
  const text = `Important Positional ${payload.tierLabel}.${rankPart} ${stockSpoken}, ${sideSpoken}. Score ${Math.round(payload.score)} out of 100. Time ${timeSpoken}.`;

  if (payload.force) {
    stopVoiceAlerts();
    speechQueue.push({ text, priority: true });
    pumpQueue();
    return text;
  }

  speechQueue.unshift({ text, priority: true });
  while (speechQueue.length > MAX_QUEUE_LEN) {
    const dropIdx = speechQueue.findIndex((q) => !q.priority);
    if (dropIdx >= 0) speechQueue.splice(dropIdx, 1);
    else speechQueue.pop();
  }
  pumpQueue();
  return text;
}

export interface CandleStreakVoiceAlertPayload {
  symbol: string;
  side: 'CE' | 'PE';
  countOf8: 6 | 7 | 8;
  timeIst?: string | null;
  optionLtp?: number;
  force?: boolean;
}

export function speakCandleStreakAlert(
  payload: CandleStreakVoiceAlertPayload
): string | null {
  if (!isVoiceSupported()) return null;

  const now = Date.now();
  const dedupeKey = `CANDLE_STREAK:${payload.symbol}:${payload.side}:${payload.countOf8}`;
  if (!payload.force) {
    const lastTs = recentSpokenAt.get(dedupeKey);
    if (lastTs && now - lastTs < 300_000) {
      return null;
    }
  }
  recentSpokenAt.set(dedupeKey, now);

  const stockSpoken = formatSymbolForSpeech(payload.symbol);
  const sideSpoken = payload.side === 'CE' ? 'Call' : 'Put';
  const timeSpoken = formatIstTimeForSpeech(payload.timeIst ?? undefined);
  const optPart =
    typeof payload.optionLtp === 'number' && payload.optionLtp > 0
      ? ` Option ${Math.round(payload.optionLtp)} rupees.`
      : '';
  const text = `${payload.countOf8} of 8 Candles aligned. ${stockSpoken}, ${sideSpoken}. Time ${timeSpoken}.${optPart}`;

  if (payload.force) {
    stopVoiceAlerts();
    speechQueue.push({ text, priority: true });
    pumpQueue();
    return text;
  }

  const isTopPriority = payload.countOf8 === 8;
  if (isTopPriority) {
    speechQueue.unshift({ text, priority: true });
  } else {
    speechQueue.push({ text, priority: payload.countOf8 === 7 });
  }
  while (speechQueue.length > MAX_QUEUE_LEN) {
    const dropIdx = speechQueue.findIndex((q) => !q.priority);
    if (dropIdx >= 0) speechQueue.splice(dropIdx, 1);
    else speechQueue.pop();
  }
  pumpQueue();
  return text;
}

export function stopVoiceAlerts(): void {
  speechQueue.length = 0;
  isSpeaking = false;
  if (watchdogTimer) {
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
  if (isVoiceSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

/**
 * Legacy export retained as a silent no-op so no buzzing tone ever plays.
 * Use speakAlertCallout() for spoken Window + Stock + Time callouts.
 */
export function playBreakoutChime(_type: 'BULL' | 'BEAR' = 'BULL') {
  // Intentionally silent: buzzer replaced by spoken voice callouts
}
