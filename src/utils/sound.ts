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
  retriedDefaultVoice?: boolean;
}

const VOICE_NAME_STORAGE_KEY = 'fno_voice_name_v1';
const VOICE_RATE_STORAGE_KEY = 'fno_voice_rate_v1';

// Novelty, robotic, and garbled OS voices that should NEVER be auto-selected
const BLOCKED_VOICE_PATTERNS = [
  'espeak',
  'compact',
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'eddy',
  'eloquence',
  'flo',
  'fred',
  'good news',
  'grandma',
  'grandpa',
  'jester',
  'junior',
  'kathy',
  'organ',
  'ralph',
  'reed',
  'rocko',
  'sandy',
  'shelley',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
];

const speechQueue: QueuedUtterance[] = [];
const recentSpokenAt = new Map<string, number>();
let isSpeaking = false;
let activeUtterance: SpeechSynthesisUtterance | null = null; // Prevent Chrome GC bug
let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
let startCheckTimer: ReturnType<typeof setTimeout> | null = null;
let speakLeadInTimer: ReturnType<typeof setTimeout> | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let sharedAudioCtx: AudioContext | null = null;
let voiceErrorListener: ((reason: string) => void) | null = null;
const voicesChangedListeners = new Set<() => void>();

let selectedVoiceName: string = (() => {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(VOICE_NAME_STORAGE_KEY) || ''
      : '';
  } catch {
    return '';
  }
})();

let speechRate: number = (() => {
  try {
    const raw =
      typeof localStorage !== 'undefined' ? Number(localStorage.getItem(VOICE_RATE_STORAGE_KEY)) : NaN;
    return Number.isFinite(raw) && raw >= 0.7 && raw <= 1.25 ? raw : 0.88;
  } catch {
    return 0.88;
  }
})();

const MAX_QUEUE_LEN = 4;
const DEDUPE_MS = 180_000; // 3 minutes

function isBlockedNoveltyVoice(v: SpeechSynthesisVoice): boolean {
  const n = v.name.toLowerCase();
  return BLOCKED_VOICE_PATTERNS.some((pat) => n.includes(pat));
}

function scoreVoiceClarity(v: SpeechSynthesisVoice): number {
  const name = v.name.toLowerCase();
  const lang = v.lang.toLowerCase();
  if (!lang.startsWith('en')) return -1000;
  if (isBlockedNoveltyVoice(v)) return -500;

  let score = 0;
  // Highest-clarity neural / natural voices
  if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 140;
  if (name.includes('neerja') || name.includes('prabhat')) score += 135; // Crystal clear Indian English Neural
  if (name.includes('google uk english female')) score += 130;
  if (name.includes('google us english')) score += 125;
  if (name.includes('google uk english male')) score += 120;
  if (name.includes('aria') || name.includes('jenny') || name.includes('sonia') || name.includes('natasha')) {
    score += 120;
  }
  // Apple Enhanced / Premium / Clear macOS & iOS voices
  if (name.includes('premium') || name.includes('enhanced') || name.includes('siri')) score += 115;
  if (
    name.includes('rishi') ||
    name.includes('veena') ||
    name.includes('samantha') ||
    name.includes('daniel') ||
    name.includes('karen') ||
    name.includes('moira') ||
    name.includes('tessa') ||
    name.includes('ava') ||
    name.includes('zoe')
  ) {
    score += 100;
  }
  // Standard Windows clear voices
  if (name.includes('heera') || name.includes('ravi')) score += 85;
  if (name.includes('zira') || name.includes('hazel') || name.includes('george') || name.includes('mark')) {
    score += 70;
  }
  if (name.includes('david')) score += 55;

  // Language preference bonus
  if (lang === 'en-in' || lang.startsWith('en-in')) score += 25;
  else if (lang === 'en-gb') score += 18;
  else if (lang === 'en-us') score += 15;
  else if (lang === 'en-au') score += 12;

  return score;
}

function refreshVoices(): SpeechSynthesisVoice[] {
  if (!isVoiceSupported()) return [];
  try {
    const list = window.speechSynthesis.getVoices();
    if (list && list.length > 0) {
      cachedVoices = list;
    }
  } catch {
    // ignore
  }
  return cachedVoices;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshVoices();
  try {
    window.speechSynthesis.addEventListener?.('voiceschanged', () => {
      refreshVoices();
      voicesChangedListeners.forEach((fn) => fn());
    });
  } catch {
    // ignore
  }
}

export function subscribeVoicesChanged(fn: () => void): () => void {
  voicesChangedListeners.add(fn);
  return () => {
    voicesChangedListeners.delete(fn);
  };
}

export function getClearEnglishVoices(): Array<{ name: string; lang: string; local: boolean }> {
  const voices = refreshVoices();
  return voices
    .filter((v) => v.lang.toLowerCase().startsWith('en') && !isBlockedNoveltyVoice(v))
    .sort((a, b) => scoreVoiceClarity(b) - scoreVoiceClarity(a))
    .slice(0, 20)
    .map((v) => ({ name: v.name, lang: v.lang, local: v.localService }));
}

export function getSelectedVoiceName(): string {
  return selectedVoiceName;
}

export function setSelectedVoiceName(name: string): void {
  selectedVoiceName = name;
  try {
    if (typeof localStorage !== 'undefined') {
      if (name) localStorage.setItem(VOICE_NAME_STORAGE_KEY, name);
      else localStorage.removeItem(VOICE_NAME_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function getSpeechRate(): number {
  return speechRate;
}

export function setSpeechRate(rate: number): void {
  speechRate = Math.max(0.7, Math.min(1.25, rate));
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VOICE_RATE_STORAGE_KEY, String(speechRate));
    }
  } catch {
    // ignore
  }
}

export function setVoiceErrorListener(fn: ((reason: string) => void) | null): void {
  voiceErrorListener = fn;
}

/**
 * Call inside a user gesture (click / pointerdown / keydown) to unlock
 * browser AudioContext & Web Speech API after page reload.
 */
export function unlockVoiceEngine(): void {
  if (typeof window === 'undefined') return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
      if (sharedAudioCtx.state === 'suspended') {
        void sharedAudioCtx.resume();
      }
    }
  } catch {
    // ignore
  }
  if (isVoiceSupported()) {
    try {
      refreshVoices();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch {
      // ignore
    }
  }
}

/**
 * Subtle 90ms crystalline pre-chime that wakes up Bluetooth speakers/OS audio
 * right before speech starts so the very first word is NEVER clipped.
 */
function playAudioWakePing(): void {
  if (typeof window === 'undefined') return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  } catch {
    // ignore
  }
}

/**
 * Pleasant 2-note soft desk chime used ONLY as an automatic audible fallback
 * if browser SpeechSynthesis fails, has 0 voices, or is blocked by OS/iframe.
 */
function playFallbackDeskChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const notes = [659.25, 880]; // E5 -> A5 crisp soft trading bell
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.27);
    });
  } catch {
    // ignore audio context errors
  }
}

function pickBestVoice(): SpeechSynthesisVoice | null {
  const voices = refreshVoices();
  if (!voices || voices.length === 0) return null;

  // Respect user's explicit Voice Picker selection first
  if (selectedVoiceName) {
    const exact = voices.find((v) => v.name === selectedVoiceName);
    if (exact) return exact;
  }

  const ranked = [...voices]
    .filter((v) => v.lang.toLowerCase().startsWith('en') && !isBlockedNoveltyVoice(v))
    .sort((a, b) => scoreVoiceClarity(b) - scoreVoiceClarity(a));

  if (ranked.length > 0) return ranked[0];
  return voices.find((v) => v.lang.toLowerCase().startsWith('en')) ?? voices[0] ?? null;
}

function clearTimers(): void {
  if (watchdogTimer) {
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
  if (startCheckTimer) {
    clearTimeout(startCheckTimer);
    startCheckTimer = null;
  }
  if (speakLeadInTimer) {
    clearTimeout(speakLeadInTimer);
    speakLeadInTimer = null;
  }
}

function pumpQueue(fromUserClick = false) {
  if (!isVoiceSupported()) {
    playFallbackDeskChime();
    voiceErrorListener?.('SpeechSynthesis is not supported in this browser.');
    return;
  }
  if (isSpeaking || speechQueue.length === 0) return;

  const next = speechQueue.shift();
  if (!next) return;

  try {
    const synth = window.speechSynthesis;
    if (synth.paused) {
      synth.resume();
    }

    isSpeaking = true;
    let started = false;
    let settled = false;

    const utter = new SpeechSynthesisUtterance(next.text);
    activeUtterance = utter; // Hold strong reference to prevent Chrome GC bug

    const chosenVoice = next.retriedDefaultVoice ? null : pickBestVoice();
    if (chosenVoice) {
      utter.voice = chosenVoice;
      utter.lang = chosenVoice.lang;
    } else {
      utter.lang = 'en-US';
    }
    utter.rate = speechRate;
    utter.pitch = 1.0;
    utter.volume = 1.0;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimers();
      isSpeaking = false;
      activeUtterance = null;
      if (speechQueue.length > 0) {
        setTimeout(() => pumpQueue(false), 380);
      }
    };

    const handleFailure = (errCode: string) => {
      if (settled) return;
      if (errCode === 'canceled' || errCode === 'interrupted') {
        finish();
        return;
      }
      // Retry once with browser default voice if a specific voice failed
      if (!next.retriedDefaultVoice && chosenVoice !== null) {
        settled = true;
        clearTimers();
        isSpeaking = false;
        activeUtterance = null;
        try {
          if (synth.speaking || synth.pending) synth.cancel();
        } catch {
          // ignore
        }
        speechQueue.unshift({ ...next, retriedDefaultVoice: true });
        setTimeout(() => pumpQueue(false), 120);
        return;
      }
      playFallbackDeskChime();
      if (errCode === 'not-allowed') {
        voiceErrorListener?.(
          'Browser blocked voice autoplay — click anywhere or open the Shared App URL in a new tab.'
        );
      } else {
        voiceErrorListener?.(
          `Voice engine error (${errCode}) — try selecting a different Voice in the top bar.`
        );
      }
      finish();
    };

    utter.onstart = () => {
      started = true;
      if (startCheckTimer) {
        clearTimeout(startCheckTimer);
        startCheckTimer = null;
      }
    };
    utter.onend = finish;
    utter.onerror = (ev) => {
      handleFailure(ev?.error || 'unknown');
    };

    const triggerSpeak = () => {
      if (settled) return;
      // Only treat as stalled if NEITHER onstart fired NOR synth reports speaking/pending after 3.5s
      startCheckTimer = setTimeout(() => {
        if (!started && !settled && !synth.speaking && !synth.pending) {
          handleFailure('silent-stall');
        }
      }, 3500);

      // Generous watchdog so slow clear 0.80x voices NEVER get cut off mid-sentence
      watchdogTimer = setTimeout(() => {
        if (!settled) {
          try {
            if (synth.speaking || synth.pending) synth.cancel();
          } catch {
            // ignore
          }
          finish();
        }
      }, 15_000);

      synth.speak(utter);
    };

    // Play tiny crisp ping to wake Bluetooth/speakers so first word is never clipped
    playAudioWakePing();
    if (fromUserClick) {
      // Keep inside user-gesture activation window (120ms is well within Chrome's 5s activation window)
      speakLeadInTimer = setTimeout(triggerSpeak, 120);
    } else {
      speakLeadInTimer = setTimeout(triggerSpeak, 150);
    }
  } catch {
    isSpeaking = false;
    activeUtterance = null;
    playFallbackDeskChime();
  }
}

/**
 * Safely enqueue an immediate ("force") announcement without triggering Chrome's
 * cancel()-then-speak() drop bug.
 */
function speakImmediately(text: string): void {
  unlockVoiceEngine();
  speechQueue.length = 0;
  clearTimers();
  isSpeaking = false;
  activeUtterance = null;

  let didCancel = false;
  if (isVoiceSupported()) {
    try {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending) {
        synth.cancel();
        didCancel = true;
      }
    } catch {
      // ignore
    }
  }

  speechQueue.push({ text, priority: true });
  if (didCancel) {
    speakLeadInTimer = setTimeout(() => {
      speakLeadInTimer = null;
      pumpQueue(true);
    }, 100);
  } else {
    pumpQueue(true);
  }
}

export function buildVoiceAlertText(payload: VoiceAlertPayload): string {
  const stockSpoken = formatSymbolForSpeech(payload.symbol);
  const sideSpoken = payload.side === 'CE' ? 'Call' : 'Put';
  const timeSpoken = formatIstTimeForSpeech(payload.timeIst);
  return `${payload.windowLabel}. ${stockSpoken}, ${sideSpoken}. Time, ${timeSpoken}.`;
}

export function speakAlertCallout(payload: VoiceAlertPayload): string | null {
  if (!isVoiceSupported()) {
    if (payload.force) playFallbackDeskChime();
    return null;
  }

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

  if (recentSpokenAt.size > 200) {
    for (const [k, ts] of recentSpokenAt.entries()) {
      if (now - ts > DEDUPE_MS * 2) recentSpokenAt.delete(k);
    }
  }

  const text = buildVoiceAlertText(payload);

  if (payload.force) {
    speakImmediately(text);
    return text;
  }

  if (payload.priority) {
    speechQueue.unshift({ text, priority: true });
  } else {
    speechQueue.push({ text, priority: false });
  }

  while (speechQueue.length > MAX_QUEUE_LEN) {
    const dropIdx = speechQueue.findIndex((q) => !q.priority);
    if (dropIdx >= 0) {
      speechQueue.splice(dropIdx, 1);
    } else {
      speechQueue.pop();
    }
  }

  pumpQueue(false);
  return text;
}

export function speakRawMessage(text: string): void {
  if (!isVoiceSupported()) {
    playFallbackDeskChime();
    return;
  }
  speakImmediately(text);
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
  if (!isVoiceSupported()) {
    if (payload.force) playFallbackDeskChime();
    return null;
  }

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
  const text = `Positional ${payload.tierLabel}.${rankPart} ${stockSpoken}, ${sideSpoken}. Score ${Math.round(payload.score)}. Time, ${timeSpoken}.`;

  if (payload.force) {
    speakImmediately(text);
    return text;
  }

  speechQueue.unshift({ text, priority: true });
  while (speechQueue.length > MAX_QUEUE_LEN) {
    const dropIdx = speechQueue.findIndex((q) => !q.priority);
    if (dropIdx >= 0) speechQueue.splice(dropIdx, 1);
    else speechQueue.pop();
  }
  pumpQueue(false);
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
  if (!isVoiceSupported()) {
    if (payload.force) playFallbackDeskChime();
    return null;
  }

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
  const text = `${payload.countOf8} of 8 candles. ${stockSpoken}, ${sideSpoken}. Aligned at ${timeSpoken}.`;

  if (payload.force) {
    speakImmediately(text);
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
  pumpQueue(false);
  return text;
}

export function stopVoiceAlerts(): void {
  speechQueue.length = 0;
  isSpeaking = false;
  activeUtterance = null;
  clearTimers();
  if (isVoiceSupported()) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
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
