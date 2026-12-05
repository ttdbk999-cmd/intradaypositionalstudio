import { BellOff, BellRing, Crown, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddStockModal } from './components/AddStockModal.js';
import { AngelOneOrderProvider } from './components/AngelOneOrderContext.js';
import { BreakoutDaysWorkspaceView } from './components/BreakoutDaysWorkspaceView.js';
import {
  CandlesMomentumView,
  type CandleAlertEvent,
  type CandleNotifyMin,
} from './components/CandlesMomentumView.js';
import { DataStatusBar } from './components/DataStatusBar.js';
import { GapBoardView } from './components/GapBoardView.js';
import { GoogleDriveView, type WatchlistBackupPayload } from './components/GoogleDriveView.js';
import { ImpPositionalView } from './components/ImpPositionalView.js';
import { LiveConfluenceTickerBar } from './components/LiveConfluenceTickerBar.js';
import {
  createDefaultMonthlyRsiFilter,
  matchesMonthlyRsiFilter,
} from './components/MonthlyRsiFilterCard.js';
import { MtfRsiMaAlertsView } from './components/MtfRsiMaAlertsView.js';
import { filterAndSortPositionalSide, PositionalView } from './components/PositionalView.js';
import {
  createDefaultRsiBounds,
  matchesRsiBounds,
} from './components/RsiMultiTfGrid.js';
import { SectorHeatmapBar } from './components/SectorHeatmapBar.js';
import { Sidebar } from './components/Sidebar.js';
import { StockDetailDrawer } from './components/StockDetailDrawer.js';
import { StockHoverProvider } from './components/StockHoverChart.js';
import { SuggestionsView } from './components/SuggestionsView.js';
import { SwingCoilWatchlistView } from './components/SwingCoilWatchlistView.js';
import { ThreeVolView } from './components/ThreeVolView.js';
import { TopBar, type WorkspaceTab } from './components/TopBar.js';
import { UniverseTableView } from './components/UniverseTableView.js';
import {
  GapBoardSkeleton,
  ImpPositionalSkeleton,
  TopChromeSkeleton,
  VolatilitySkeleton,
} from './components/ViewSkeletonLoaders.js';
import { VolatilityWorkbenchView } from './components/VolatilityWorkbenchView.js';
import { W1W4DailyRecordView } from './components/W1W4DailyRecordView.js';
import { WeeklyArchivePanel } from './components/WeeklyArchivePanel.js';
import type {
  BreakoutAlert,
  MarketSnapshotResponse,
  PositionalFilterConfig,
  RsiMaFilterConfig,
  Side,
  StockAnalyticsRow,
  StrategyPresetConfig,
  VolatilityFilters,
  W1W4WindowId,
} from './types/market.js';
import { exportAlertsCsv, exportGapboardCsv } from './utils/exportCsv.js';
import {
  getClearEnglishVoices,
  getSelectedVoiceName,
  getSpeechRate,
  setSelectedVoiceName,
  setSpeechRate,
  setVoiceErrorListener,
  speakCandleStreakAlert,
  speakPositionalPriorityAlert,
  speakRawMessage,
  stopVoiceAlerts,
  subscribeVoicesChanged,
  unlockVoiceEngine,
} from './utils/sound.js';

const WATCHLIST_STORAGE_KEY = 'fno_breakout_watchlist_v1';

const DEFAULT_VOL_FILTERS: VolatilityFilters = {
  search: '',
  direction: 'ALL',
  capTiers: ['LARGE', 'MID', 'SMALL'],
  sector: 'ALL',
  pinchHold: 'ALL',
  minGapPct: 0.5,
  maxGapPct: 15,
  minCashShares: 0,
  minRvol200: 0,
  minTmRvol20: 0,
  minWeeklyRvol: 0,
  minWeeklyRturnover: 0,
  minVol60Burst: 0,
  maxSpreadBps: 800,
  minAtrPct: 0,
  maxAtrPct: 10,
  minIvPct: 0,
  maxIvPct: 90,
  minDeliveryPct: 0,
  minOiChangePct: -100,
  rsiBounds: createDefaultRsiBounds(),
  monthlyRsi: createDefaultMonthlyRsiFilter(),
  onlyRoomAvailable: false,
  minRoomPct: 0,
  onlyBreakoutGrade: false,
  onlyRisingRvol: false,
  minRvolAccel: 0,
};

const DEFAULT_RSI_MA_CONFIG: RsiMaFilterConfig = {
  minMtfAlignedCount: 3,
  rsiBounds: createDefaultRsiBounds(),
  monthlyRsi: createDefaultMonthlyRsiFilter(),
  streakTf: 'ANY_MTF',
  rsiThreshold: 70,
  minCandlesAboveThreshold: 0,
  minRvol: 0,
  minWeeklyRvol: 0,
  minWeeklyRturnover: 0,
  minCashShares: 0,
  require15mAboveDailySma: false,
  requireDailyWeeklyRising: false,
  requireRsi25Cross70: false,
  selectedMaPair: 'ALL',
  onlyFreshCrossovers: false,
  minBreakoutScore: 45,
};

const DEFAULT_CE_POSITIONAL_CONFIG: PositionalFilterConfig = {
  minRvol: 1.5,
  minWeeklyRvol: 0,
  minWeeklyRturnover: 0,
  minWeek1Rvol: 0,
  minWeek1Rturnover: 0,
  minCashShares: 100000,
  side: 'CE',
  rsiComparator: 'GT',
  minRsiCandlesGt70: 0,
  rsiThreshold: 70,
  rsiBounds: createDefaultRsiBounds(),
  monthlyRsi: createDefaultMonthlyRsiFilter('CE'),
  rsiTimeframeMode: 'ANY_MTF',
  allowPeLt30Mirror: false,
  onlyBreakouts: true,
  breakoutScope: '20D_5D',
  strictConfluenceMode: 'DAILY_4',
  onlyConfirmed: false,
  onlyRisingRvol: false,
  minDeliveryPct: 0,
  minOiChangePct: -100,
  sortBy: 'RVOL_SURGE',
};

const DEFAULT_PE_POSITIONAL_CONFIG: PositionalFilterConfig = {
  minRvol: 1.5,
  minWeeklyRvol: 0,
  minWeeklyRturnover: 0,
  minWeek1Rvol: 0,
  minWeek1Rturnover: 0,
  minCashShares: 100000,
  side: 'PE',
  rsiComparator: 'LT',
  minRsiCandlesGt70: 0,
  rsiThreshold: 30,
  rsiBounds: createDefaultRsiBounds(),
  monthlyRsi: createDefaultMonthlyRsiFilter('PE'),
  rsiTimeframeMode: 'ANY_MTF',
  allowPeLt30Mirror: true,
  onlyBreakouts: true,
  breakoutScope: '20D_5D',
  strictConfluenceMode: 'DAILY_4',
  onlyConfirmed: false,
  onlyRisingRvol: false,
  minDeliveryPct: 0,
  minOiChangePct: -100,
  sortBy: 'RVOL_SURGE',
};

export default function App() {
  const [snapshot, setSnapshot] = useState<MarketSnapshotResponse | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('gapboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSector, setSelectedSector] = useState('ALL');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(() => {
    try {
      const m = window.location.hash.match(/^#chart=([A-Z0-9&%-]+)$/i);
      return m ? decodeURIComponent(m[1]).toUpperCase() : null;
    } catch {
      return null;
    }
  });
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [volFilters, setVolFilters] = useState<VolatilityFilters>(DEFAULT_VOL_FILTERS);
  const [rsiMaConfig, setRsiMaConfig] = useState<RsiMaFilterConfig>(DEFAULT_RSI_MA_CONFIG);
  const [cePositionalConfig, setCePositionalConfig] = useState<PositionalFilterConfig>(
    DEFAULT_CE_POSITIONAL_CONFIG
  );
  const [pePositionalConfig, setPePositionalConfig] = useState<PositionalFilterConfig>(
    DEFAULT_PE_POSITIONAL_CONFIG
  );
  const [confirmedPositionalSymbols, setConfirmedPositionalSymbols] = useState<Set<string>>(
    () => new Set()
  );
  const [pinnedSymbols, setPinnedSymbols] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fno_voice_alerts_v1') === '1';
    } catch {
      return false;
    }
  });
  const [lastSpokenText, setLastSpokenText] = useState<string | null>(null);
  const [isSyncingNse, setIsSyncingNse] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [liveImpPositionalAlert, setLiveImpPositionalAlert] = useState<{
    id: string;
    symbol: string;
    side: Side;
    score: number;
    tierLabel: string;
    rank: number;
    timeIst: string;
    optionSymbol: string;
    optionLtp: number;
    conditionsMet: number;
  } | null>(null);
  const [candleAlertsEnabled, setCandleAlertsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fno_candle_alerts_enabled_v2') === '1';
    } catch {
      return false;
    }
  });
  const [candleNotifyMin, setCandleNotifyMin] = useState<CandleNotifyMin>(() => {
    try {
      const saved = Number(localStorage.getItem('fno_candle_notify_min_v1'));
      return saved === 7 || saved === 8 ? saved : 6;
    } catch {
      return 6;
    }
  });
  const [liveCandleAlert, setLiveCandleAlert] = useState<CandleAlertEvent | null>(null);
  const [recentCandleAlerts, setRecentCandleAlerts] = useState<CandleAlertEvent[]>([]);
  const [availableVoices, setAvailableVoices] = useState<
    Array<{ name: string; lang: string; local: boolean }>
  >(() => getClearEnglishVoices());
  const [voiceName, setVoiceName] = useState<string>(() => getSelectedVoiceName());
  const [voiceRate, setVoiceRate] = useState<number>(() => getSpeechRate());

  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem('fno_voice_alerts_v1', soundEnabled ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    if (!soundEnabled) {
      stopVoiceAlerts();
    }
  }, [soundEnabled]);

  // Automatically unlock browser AudioContext & SpeechSynthesis on first user interaction
  useEffect(() => {
    const onFirstGesture = () => {
      unlockVoiceEngine();
      setAvailableVoices(getClearEnglishVoices());
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });
    const unsubVoices = subscribeVoicesChanged(() => {
      setAvailableVoices(getClearEnglishVoices());
    });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      unsubVoices();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('fno_candle_alerts_enabled_v2', candleAlertsEnabled ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    if (!candleAlertsEnabled) {
      setLiveCandleAlert(null);
    }
  }, [candleAlertsEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem('fno_candle_notify_min_v1', String(candleNotifyMin));
    } catch {
      // Ignore storage errors
    }
  }, [candleNotifyMin]);

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(pinnedSymbols));
    } catch {
      // Ignore storage quota errors
    }
  }, [pinnedSymbols]);

  useEffect(() => {
    try {
      if (selectedSymbol) {
        const nextHash = `#chart=${encodeURIComponent(selectedSymbol)}`;
        if (window.location.hash !== nextHash) {
          window.history.replaceState(null, '', nextHash);
        }
      } else if (window.location.hash.startsWith('#chart=')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch {
      // Ignore history API restrictions in sandboxed iframes
    }
  }, [selectedSymbol]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 4000);
  }, []);

  useEffect(() => {
    setVoiceErrorListener((reason) => {
      showToast(reason);
    });
    return () => setVoiceErrorListener(null);
  }, [showToast]);

  useEffect(() => {
    let es: EventSource | null = null;
    let active = true;

    fetch('/api/market/snapshot')
      .then((r) => r.json())
      .then((data: MarketSnapshotResponse) => {
        if (active) {
          setSnapshot(data);
        }
      })
      .catch(() => {
        // SSE will retry
      });

    es = new EventSource('/api/market/stream');
    es.onmessage = (ev) => {
      if (!active) return;
      try {
        const next: MarketSnapshotResponse = JSON.parse(ev.data);
        setSnapshot(next);
      } catch {
        // Ignore parse error on malformed packet
      }
    };

    return () => {
      active = false;
      es?.close();
    };
  }, []);

  const pickTopImpPositionalStock = useCallback((stocks: StockAnalyticsRow[]) => {
    const hasReal = stocks.some((s) => s.isLiveSynced);
    const pool = hasReal ? stocks.filter((s) => s.isLiveSynced) : stocks;
    return (
      pool
        .filter((s) => s.positionalPriority?.tier === 'HIGH_PRIORITY')
        .sort(
          (a, b) =>
            (a.positionalPriority?.rank ?? 999) - (b.positionalPriority?.rank ?? 999)
        )[0] ?? null
    );
  }, []);

  const handleToggleVoice = useCallback(() => {
    const next = !soundEnabledRef.current;
    setSoundEnabled(next);
    if (next) {
      // Run synchronously inside the user click handler (never inside a React setState updater!)
      unlockVoiceEngine();
      const topImp = pickTopImpPositionalStock(snapshot?.stocks ?? []);
      if (topImp?.positionalPriority) {
        const pp = topImp.positionalPriority;
        const spoken = speakPositionalPriorityAlert({
          symbol: topImp.symbol,
          side: topImp.side,
          score: pp.totalScore,
          tierLabel: pp.tierLabel,
          rank: pp.rank,
          timeIst: pp.highPriorityAtIst ?? pp.detectedAtIst ?? snapshot?.timestampIst,
          force: true,
        });
        if (spoken) setLastSpokenText(spoken);
      } else {
        const msg = 'Voice alerts on. IMP Positional stocks only.';
        speakRawMessage(msg);
        setLastSpokenText(msg);
      }
    } else {
      stopVoiceAlerts();
    }
  }, [snapshot, pickTopImpPositionalStock]);

  const handleTestVoice = useCallback(() => {
    const topImp = pickTopImpPositionalStock(snapshot?.stocks ?? []);
    if (topImp?.positionalPriority) {
      const pp = topImp.positionalPriority;
      const spoken = speakPositionalPriorityAlert({
        symbol: topImp.symbol,
        side: topImp.side,
        score: pp.totalScore,
        tierLabel: pp.tierLabel,
        rank: pp.rank,
        timeIst: pp.highPriorityAtIst ?? pp.detectedAtIst ?? snapshot?.timestampIst,
        force: true,
      });
      if (spoken) setLastSpokenText(spoken);
    } else {
      const msg = 'Positional Gold. Rank 1. Reliance, Call. Score 82. Time, 9 15 AM.';
      speakRawMessage(msg);
      setLastSpokenText(msg);
    }
  }, [snapshot, pickTopImpPositionalStock]);

  // Hide simulated stocks from every table whenever real live quotes are loaded
  const realFilteredStocks = useMemo(() => {
    if (!snapshot) return [];
    const hasReal = (snapshot.realPriceCount ?? 0) > 0;
    return hasReal ? snapshot.stocks.filter((s) => s.isLiveSynced) : snapshot.stocks;
  }, [snapshot]);

  // Real-stock-only alerts whenever real live quotes are loaded
  const realFilteredAlerts = useMemo(() => {
    if (!snapshot) return [];
    const hasReal = (snapshot.realPriceCount ?? 0) > 0;
    return hasReal
      ? snapshot.alerts.filter((a) => a.isRealStock !== false)
      : snapshot.alerts;
  }, [snapshot]);

  const globalFilteredStocks = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return realFilteredStocks.filter((s) => {
      if (
        selectedSector !== 'ALL' &&
        s.sectorIndex !== selectedSector &&
        s.sector !== selectedSector
      ) {
        return false;
      }
      if (
        q &&
        !s.symbol.includes(q) &&
        !s.sector.includes(q) &&
        !(s.sectorIndex ?? '').includes(q) &&
        !s.option.optionSymbol.includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [realFilteredStocks, searchQuery, selectedSector]);

  const selectedSectorStocks = useMemo(() => {
    if (selectedSector === 'ALL') return [];
    return realFilteredStocks
      .filter((s) => s.sectorIndex === selectedSector || s.sector === selectedSector)
      .sort((a, b) => Math.abs(b.liveChangePct) - Math.abs(a.liveChangePct));
  }, [realFilteredStocks, selectedSector]);

  const volatilityFilteredStocks = useMemo(() => {
    return globalFilteredStocks.filter((s) => {
      if (volFilters.direction !== 'ALL' && s.side !== volFilters.direction) return false;
      if (!volFilters.capTiers.includes(s.tier)) return false;
      if (volFilters.pinchHold !== 'ALL' && s.pinchHold !== volFilters.pinchHold) return false;
      const absMove = Math.abs(s.liveChangePct);
      if (absMove < volFilters.minGapPct || absMove > volFilters.maxGapPct) return false;
      if (s.cashShares < volFilters.minCashShares) return false;
      if (
        !snapshot?.specialSessionNaRvol &&
        volFilters.minTmRvol20 > 0 &&
        (s.rvolTm20 ?? 0) < volFilters.minTmRvol20
      ) {
        return false;
      }
      if ((volFilters.minWeeklyRvol ?? 0) > 0 && (s.weeklyRvol ?? 0) < (volFilters.minWeeklyRvol ?? 0)) {
        return false;
      }
      if (
        (volFilters.minWeeklyRturnover ?? 0) > 0 &&
        (s.weeklyRturnover ?? 0) < (volFilters.minWeeklyRturnover ?? 0)
      ) {
        return false;
      }
      if (s.vol60Burst < volFilters.minVol60Burst) return false;
      if (s.option.spreadBps > volFilters.maxSpreadBps) return false;
      if (s.atrPct < volFilters.minAtrPct || s.atrPct > volFilters.maxAtrPct) return false;
      if (s.option.ivPct < volFilters.minIvPct || s.option.ivPct > volFilters.maxIvPct) {
        return false;
      }
      if (
        volFilters.minDeliveryPct > 0 &&
        (s.deliveryPct ?? 0) < volFilters.minDeliveryPct
      ) {
        return false;
      }
      if (
        volFilters.minOiChangePct > -100 &&
        (s.oiChange1dPct ?? -999) < volFilters.minOiChangePct
      ) {
        return false;
      }
      if (!matchesRsiBounds(s, volFilters.rsiBounds)) {
        return false;
      }
      if (!matchesMonthlyRsiFilter(s, volFilters.monthlyRsi)) {
        return false;
      }
      if (
        volFilters.onlyRoomAvailable &&
        (s.roomStatus !== 'ROOM_AVAILABLE' || (s.liveRoomPoints ?? 0) < s.minRoomRequired)
      ) {
        return false;
      }
      if (volFilters.onlyBreakoutGrade && s.breakoutScore < 70) return false;
      if (
        volFilters.onlyRisingRvol &&
        s.rvolTrend !== 'SURGING' &&
        s.rvolTrend !== 'RISING' &&
        !s.lateStartSurge
      ) {
        return false;
      }
      if ((volFilters.minRvolAccel ?? 0) > 0 && s.rvolAcceleration < (volFilters.minRvolAccel ?? 0)) {
        return false;
      }
      return true;
    }).sort((a, b) => {
      if (volFilters.onlyRisingRvol || (volFilters.minRvolAccel ?? 0) > 0) {
        const la = a.lateStartSurge ? 1 : 0;
        const lb = b.lateStartSurge ? 1 : 0;
        if (lb !== la) return lb - la;
        if (b.rvolAcceleration !== a.rvolAcceleration) return b.rvolAcceleration - a.rvolAcceleration;
      }
      return b.activityScore - a.activityScore;
    });
  }, [globalFilteredStocks, volFilters, snapshot?.specialSessionNaRvol]);

  const existingSymbolSet = useMemo(
    () => new Set((snapshot?.stocks ?? []).map((s) => s.symbol)),
    [snapshot]
  );

  const pinnedSymbolSet = useMemo(() => new Set(pinnedSymbols), [pinnedSymbols]);

  const watchlistStocks = useMemo(() => {
    const bySymbol = new Map((snapshot?.stocks ?? []).map((s) => [s.symbol, s]));
    return pinnedSymbols
      .map((sym) => bySymbol.get(sym))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
  }, [snapshot, pinnedSymbols]);

  const selectedLiveStock = useMemo(() => {
    if (!selectedSymbol || !snapshot) return null;
    return snapshot.stocks.find((s) => s.symbol === selectedSymbol) ?? null;
  }, [selectedSymbol, snapshot]);

  const counts = useMemo(() => {
    const all = realFilteredStocks;
    const isNaRvol = snapshot?.specialSessionNaRvol ?? false;
    const cePosMatches = filterAndSortPositionalSide(
      all,
      'CE',
      cePositionalConfig,
      isNaRvol,
      confirmedPositionalSymbols
    ).length;
    const pePosMatches = filterAndSortPositionalSide(
      all,
      'PE',
      pePositionalConfig,
      isNaRvol,
      confirmedPositionalSymbols
    ).length;
    return {
      coreCount: all.filter((s) => s.priority === 'CORE').length,
      impPositionalCount: all.filter(
        (s) => s.positionalPriority?.tier === 'HIGH_PRIORITY'
      ).length,
      breakoutDaysCount: all.filter(
        (s) =>
          (s.breakoutHorizon?.breakoutDays ?? 0) >= 20 ||
          Boolean(s.breakoutHorizon?.isNew52wHigh || s.breakoutHorizon?.isNew52wLow)
      ).length,
      swingCoilCount: all.filter((s) => Boolean(s.swingCoil)).length,
      candles678Count: all.filter((s) => {
        const sc = s.strictConfluence;
        if (!sc) return false;
        return Math.max(sc.m5CandlesGt70Of8, sc.m5CandlesLt30Of8) >= 6;
      }).length,
      positionalCount: cePosMatches + pePosMatches,
      unreadAlerts: realFilteredAlerts.filter((a) => !a.read).length,
      breakoutGrade: all.filter((s) => s.breakoutScore >= 72).length,
    };
  }, [
    realFilteredStocks,
    realFilteredAlerts,
    snapshot?.specialSessionNaRvol,
    cePositionalConfig,
    pePositionalConfig,
    confirmedPositionalSymbols,
  ]);

  // IMP Positional GOLD Alert + Voice Watcher (the ONLY automatic voice alert in the app)
  const seenHighPositionalRef = useRef<Set<string>>(new Set());
  const seededHighPositionalRef = useRef<boolean>(false);
  useEffect(() => {
    if (!snapshot) return;
    const highList = realFilteredStocks
      .filter((s) => s.positionalPriority?.tier === 'HIGH_PRIORITY')
      .sort(
        (a, b) => (a.positionalPriority?.rank ?? 999) - (b.positionalPriority?.rank ?? 999)
      );
    const currentKeys = new Set(highList.map((s) => `${s.symbol}:${s.side}`));

    if (!seededHighPositionalRef.current) {
      if (realFilteredStocks.length < 100 && highList.length === 0) return;
      seededHighPositionalRef.current = true;
      seenHighPositionalRef.current = currentKeys;
      return;
    }

    const newlyQualified = highList.filter(
      (s) => !seenHighPositionalRef.current.has(`${s.symbol}:${s.side}`) && Boolean(s.positionalPriority)
    );

    if (newlyQualified.length > 0) {
      const lead = newlyQualified[0];
      const leadPp = lead.positionalPriority!;
      setLiveImpPositionalAlert({
        id: `IMP-${lead.symbol}-${lead.side}-${Date.now()}`,
        symbol: lead.symbol,
        side: lead.side,
        score: leadPp.totalScore,
        tierLabel: leadPp.tierLabel,
        rank: leadPp.rank,
        timeIst: leadPp.highPriorityAtIst ?? leadPp.detectedAtIst ?? snapshot.timestampIst,
        optionSymbol: lead.option.optionSymbol,
        optionLtp: lead.option.ltp,
        conditionsMet: leadPp.sevenConditionScore ?? 0,
      });

      if (soundEnabled) {
        for (const s of newlyQualified.slice(0, 3)) {
          const pp = s.positionalPriority!;
          const spoken = speakPositionalPriorityAlert({
            symbol: s.symbol,
            side: s.side,
            score: pp.totalScore,
            tierLabel: pp.tierLabel,
            rank: pp.rank,
            timeIst: pp.highPriorityAtIst ?? pp.detectedAtIst ?? snapshot.timestampIst,
          });
          if (spoken) setLastSpokenText(spoken);
        }
      }
    }
    seenHighPositionalRef.current = currentKeys;
  }, [snapshot, realFilteredStocks, soundEnabled]);

  // Real-time 6/8 · 7/8 · 8/8 Candle Streak Notification Watcher (fires across ALL workspaces)
  const seenCandleStreakMapRef = useRef<Map<string, number>>(new Map());
  const seededCandleStreakRef = useRef<boolean>(false);
  useEffect(() => {
    if (!snapshot) return;
    const formatZone = (z?: string) => {
      if (z === 'OPT_ABOVE_R3') return 'Opt > R3';
      if (z === 'OPT_ABOVE_R2') return 'Opt > R2';
      if (z === 'OPT_ABOVE_R1') return 'Opt > R1';
      if (z === 'OPT_ABOVE_P') return 'Opt > P';
      return 'Opt ≤ P';
    };

    const currentMap = new Map<string, number>();
    const alignedRows: Array<{
      stock: StockAnalyticsRow;
      streakSide: Side;
      countOf8: 6 | 7 | 8;
    }> = [];
    for (const s of realFilteredStocks) {
      const sc = s.strictConfluence;
      if (!sc) continue;
      const ceCnt = sc.m5CandlesGt70Of8;
      const peCnt = sc.m5CandlesLt30Of8;
      if (ceCnt === 6 || ceCnt === 7 || ceCnt === 8) {
        currentMap.set(`${s.symbol}:CE`, ceCnt);
        alignedRows.push({ stock: s, streakSide: 'CE', countOf8: ceCnt });
      }
      if (peCnt === 6 || peCnt === 7 || peCnt === 8) {
        currentMap.set(`${s.symbol}:PE`, peCnt);
        alignedRows.push({ stock: s, streakSide: 'PE', countOf8: peCnt });
      }
    }

    if (!seededCandleStreakRef.current) {
      if (realFilteredStocks.length < 100 && alignedRows.length === 0) return;
      seededCandleStreakRef.current = true;
      seenCandleStreakMapRef.current = currentMap;
      return;
    }

    const newlyTriggered: Array<{
      stock: StockAnalyticsRow;
      streakSide: Side;
      countOf8: 6 | 7 | 8;
      isUpgrade: boolean;
    }> = [];
    for (const item of alignedRows) {
      const key = `${item.stock.symbol}:${item.streakSide}`;
      const prevCnt = seenCandleStreakMapRef.current.get(key) ?? 0;
      if (item.countOf8 >= candleNotifyMin && item.countOf8 > prevCnt) {
        newlyTriggered.push({
          stock: item.stock,
          streakSide: item.streakSide,
          countOf8: item.countOf8,
          isUpgrade: prevCnt >= 6,
        });
      }
    }

    if (candleAlertsEnabled && newlyTriggered.length > 0) {
      newlyTriggered.sort((a, b) => {
        if (b.countOf8 !== a.countOf8) return b.countOf8 - a.countOf8;
        return (
          (b.stock.strictConfluence?.m5StreakLatestAtMs ?? 0) -
          (a.stock.strictConfluence?.m5StreakLatestAtMs ?? 0)
        );
      });

      const newEvents: CandleAlertEvent[] = newlyTriggered.map(
        ({ stock: s, streakSide, countOf8, isUpgrade }) => {
          const sc = s.strictConfluence;
          const alignTime =
            (countOf8 === 8
              ? sc?.m5Streak8AtIst
              : countOf8 === 7
              ? sc?.m5Streak7AtIst
              : sc?.m5Streak6AtIst) ??
            sc?.m5StreakLatestAtIst ??
            snapshot.timestampIst;
          return {
            id: `CSTREAK-${s.symbol}-${streakSide}-${countOf8}-${Date.now()}`,
            symbol: s.symbol,
            side: streakSide,
            countOf8,
            timeIst: alignTime,
            rsi9_5m: sc?.rsi9_5m ?? 0,
            optionSymbol:
              streakSide === s.side
                ? s.option.optionSymbol
                : `${s.symbol} ${s.option.strike} ${streakSide}`,
            optionLtp:
              streakSide === s.side
                ? s.option.ltp
                : sc?.m5StreakOptionLtpAtAlign ?? s.option.ltp,
            optZoneLabel:
              streakSide === s.side
                ? formatZone(s.positionalPriority?.optionPivotZone)
                : `Intraday Rev ${streakSide}`,
            isUpgrade,
          };
        }
      );

      // Visual popup only when user manually turned Candle Alerts ON (voice stays strictly IMP Positional ONLY)
      setLiveCandleAlert(newEvents[0]);
      setRecentCandleAlerts((prev) => {
        const existingKeys = new Set(newEvents.map((e) => `${e.symbol}:${e.side}:${e.countOf8}`));
        const kept = prev.filter((e) => !existingKeys.has(`${e.symbol}:${e.side}:${e.countOf8}`));
        return [...newEvents, ...kept].slice(0, 12);
      });
    }

    seenCandleStreakMapRef.current = currentMap;
  }, [snapshot, realFilteredStocks, candleAlertsEnabled, candleNotifyMin]);

  const handleTestCandleAlert = useCallback(() => {
    if (!candleAlertsEnabled) {
      showToast('Candle alerts are turned OFF. Enable Candle Alerts first to test.');
      return;
    }
    const candidates = realFilteredStocks
      .map((s) => {
        const sc = s.strictConfluence;
        const streakSide: Side =
          sc?.m5StreakSide ?? (sc && sc.m5CandlesLt30Of8 > sc.m5CandlesGt70Of8 ? 'PE' : 'CE');
        const cnt = sc
          ? sc.m5StreakIsLiveNow
            ? sc.m5StreakActiveCount
            : sc.m5StreakPeakCount
          : 0;
        return { stock: s, streakSide, cnt, isLive: Boolean(sc?.m5StreakIsLiveNow) };
      })
      .filter((x) => x.cnt >= 6)
      .sort((a, b) => {
        if (Number(b.isLive) !== Number(a.isLive)) return Number(b.isLive) - Number(a.isLive);
        return b.cnt - a.cnt;
      });

    const pick = candidates[0];
    const sym = pick?.stock.symbol ?? 'BRITANNIA';
    const side: Side = pick?.streakSide ?? 'PE';
    const countOf8: 6 | 7 | 8 =
      pick && (pick.cnt === 8 || pick.cnt === 7 || pick.cnt === 6) ? pick.cnt : 8;
    const sc = pick?.stock.strictConfluence;
    const timeIst = sc?.m5StreakLatestAtIst ?? snapshot?.timestampIst ?? '13:05:00';
    const optLtp =
      pick && side === pick.stock.side
        ? pick.stock.option.ltp
        : sc?.m5StreakOptionLtpAtAlign ?? pick?.stock.option.ltp ?? 148.5;
    const optSym =
      pick && side === pick.stock.side
        ? pick.stock.option.optionSymbol
        : `${sym} ATM ${side}`;

    const ev: CandleAlertEvent = {
      id: `CSTREAK-TEST-${Date.now()}`,
      symbol: sym,
      side,
      countOf8,
      timeIst,
      rsi9_5m: sc?.rsi9_5m ?? 76.4,
      optionSymbol: optSym,
      optionLtp: optLtp,
      optZoneLabel: pick?.stock.positionalPriority?.optionAbovePivotR1 ? 'Opt > R1' : 'Opt Live',
      isUpgrade: false,
    };
    setLiveCandleAlert(ev);
  }, [candleAlertsEnabled, realFilteredStocks, snapshot, showToast]);

  const sendControl = async (body: Record<string, unknown>) => {
    const resp = await fetch('/api/market/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (resp.ok) {
      const next: MarketSnapshotResponse = await resp.json();
      setSnapshot(next);
    }
  };

  const handleSyncNse = async () => {
    setIsSyncingNse(true);
    try {
      const resp = await fetch('/api/universe/sync-nse', { method: 'POST' });
      const data = await resp.json();
      if (data.snapshot) setSnapshot(data.snapshot);
      showToast(data.note || 'Refreshed live NSE prices, 15m MTF candles, 5D OI & Delivery %');
    } catch {
      showToast('Unable to reach NSE sync route.');
    } finally {
      setIsSyncingNse(false);
    }
  };

  const handleToggleConfirmSymbol = useCallback((symbol: string) => {
    setConfirmedPositionalSymbols((prev) => {
      const next = new Set(prev);
      if (next.has(symbol)) {
        next.delete(symbol);
      } else {
        next.add(symbol);
      }
      return next;
    });
  }, []);

  const handleTogglePinSymbol = useCallback(
    (symbol: string) => {
      setPinnedSymbols((prev) => {
        const exists = prev.includes(symbol);
        if (exists) {
          showToast(`Removed ${symbol} from Breakout Watchlist`);
          return prev.filter((s) => s !== symbol);
        }
        showToast(`Pinned ${symbol} to Breakout Watchlist`);
        return [symbol, ...prev];
      });
    },
    [showToast]
  );

  const handleClearWatchlist = useCallback(() => {
    setPinnedSymbols([]);
    showToast('Cleared Breakout Watchlist');
  }, [showToast]);

  const handleAddStock = async (payload: {
    symbol: string;
    lotSize: number;
    tier: 'LARGE' | 'MID' | 'SMALL';
    sector: string;
    basePrice: number;
  }) => {
    const resp = await fetch('/api/universe/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await resp.json();
    if (data.snapshot) setSnapshot(data.snapshot);
    showToast(data.message || `Added ${payload.symbol}`);
  };

  const handleRemoveStock = async (symbol: string) => {
    const resp = await fetch(`/api/universe/${encodeURIComponent(symbol)}`, {
      method: 'DELETE',
    });
    const data = await resp.json();
    if (data.snapshot) setSnapshot(data.snapshot);
    showToast(`Removed ${symbol} from active universe`);
  };

  const handleApplyPreset = (presetId: string) => {
    setActivePreset(presetId);
    if (presetId === 'core_top20') {
      setActiveTab('gapboard');
    } else if (presetId === 'imp_gold_top') {
      setActiveTab('imp_positional');
    } else if (presetId === 'breakout_days_52w') {
      setActiveTab('breakout_days');
    } else if (presetId === 'candles_78_streak') {
      setActiveTab('candles_678');
    } else if (presetId === 'mtf_ma_breakout') {
      setActiveTab('mtf_alerts');
      setRsiMaConfig({
        ...DEFAULT_RSI_MA_CONFIG,
        minMtfAlignedCount: 4,
        minBreakoutScore: 70,
        onlyFreshCrossovers: false,
      });
    }
  };

  return (
    <AngelOneOrderProvider onNotify={showToast}>
      <StockHoverProvider
        stocks={snapshot?.stocks ?? []}
        pinnedSymbols={pinnedSymbolSet}
        suppressed={Boolean(selectedSymbol) || addModalOpen}
        onSelectStock={setSelectedSymbol}
        onTogglePinSymbol={handleTogglePinSymbol}
      >
      <div className="min-h-screen flex flex-col bg-[#0B1120] text-slate-100">
      <TopBar
        activeTab={activeTab}
        universeCount={snapshot?.universeCount ?? 0}
        realPriceCount={snapshot?.realPriceCount ?? 0}
        gapWatchCount={snapshot?.gapWatchCount ?? 0}
        timestampIst={snapshot?.timestampIst ?? '--:--:--'}
        isLiveRunning={snapshot?.isLiveRunning ?? true}
        specialSessionNaRvol={snapshot?.specialSessionNaRvol ?? false}
        dataSourceMode={snapshot?.dataSourceMode ?? 'SIMULATED_NSE_FEED'}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onToggleLive={() =>
          void sendControl({ isLiveRunning: !(snapshot?.isLiveRunning ?? true) })
        }
        onToggleSpecialSession={() =>
          void sendControl({
            specialSessionNaRvol: !(snapshot?.specialSessionNaRvol ?? false),
          })
        }
        onSyncLiveNse={() => void handleSyncNse()}
        isSyncingNse={isSyncingNse}
        onOpenAddModal={() => setAddModalOpen(true)}
        onDownloadArchiveCsv={() => {
          const a = document.createElement('a');
          a.href = '/api/archives/download-csv?mode=last5';
          a.download = '';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          showToast('Downloading Last 5 Sessions complete CSV (all recorded signals & exact IST times)');
        }}
        onExportCsv={() => {
          if (activeTab === 'breakout_days') {
            const a = document.createElement('a');
            a.href = '/api/market/breakout-horizons/csv';
            a.download = '';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            showToast('Exporting Breakout Days & 52W High/Low CSV');
          } else if (activeTab === 'swing_coil') {
            const a = document.createElement('a');
            a.href = '/api/market/swing-coil/export?scope=today';
            a.download = '';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            showToast('Exporting Today Pre-Breakout Swing Coils CSV');
          } else if (activeTab === 'three_vol') {
            const a = document.createElement('a');
            a.href = '/api/market/three-vol/export?tf=15m&timeMode=Cumulative';
            a.download = '';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            showToast('Exporting 3VOL Three Volume Indicators CSV');
          } else if (activeTab === 'mtf_alerts') {
            exportAlertsCsv(realFilteredAlerts);
            showToast('Exported Breakout Alerts CSV');
          } else {
            const rows =
              activeTab === 'volatility'
                ? volatilityFilteredStocks
                : globalFilteredStocks;
            exportGapboardCsv(rows);
            showToast(`Exported ${rows.length} F&O rows to CSV`);
          }
        }}
      />

      {/* Data Integrity, Stale Feed, Option Estimate & OI/Delivery Status Bar */}
      <DataStatusBar snapshot={snapshot} />

      {/* Mobile Workspace Tabs */}
      <div className="md:hidden border-b border-slate-800 bg-[#0F172A] px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
        {(
          [
            ['gapboard', 'Gap Board'],
            ['imp_positional', 'IMP Positional'],
            ['breakout_days', 'Breakout Days & 52W'],
            ['swing_coil', 'Swing Coils'],
            ['three_vol', '3VOL Clean'],
            ['candles_678', 'Candles 6/8·7/8·8/8'],
            ['w1w4_record', 'W1–W4 Record'],
            ['sessions_5d', '5-Day Sessions'],
            ['positional', 'Positional'],
            ['suggestions', 'Best Results'],
            ['universe', '210+ Universe'],
            ['mtf_alerts', 'MTF & Alerts'],
            ['drive', 'Google Drive'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`px-3 py-1 rounded text-xs font-medium whitespace-nowrap ${
              activeTab === id
                ? 'bg-sky-600 text-white'
                : 'bg-[#0B1120] text-slate-400 border border-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-1 min-h-0">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={(t) => {
            setActiveTab(t);
            setActivePreset(null);
          }}
          universeCount={realFilteredStocks.length}
          coreCount={counts.coreCount}
          impPositionalCount={counts.impPositionalCount}
          breakoutDaysCount={counts.breakoutDaysCount}
          swingCoilCount={counts.swingCoilCount}
          candles678Count={counts.candles678Count}
          positionalCount={counts.positionalCount}
          unreadAlertCount={counts.unreadAlerts}
          breakoutGradeCount={counts.breakoutGrade}
          activePreset={activePreset}
          onApplyPreset={handleApplyPreset}
          watchlistStocks={watchlistStocks}
          onSelectStock={setSelectedSymbol}
          onUnpinStock={handleTogglePinSymbol}
          onClearWatchlist={handleClearWatchlist}
        />

        <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {!snapshot ? (
            <TopChromeSkeleton />
          ) : (
            <>
              <SectorHeatmapBar
                sectors={snapshot.sectorIndices}
                sectorRotationLog={snapshot.sectorRotationLog ?? []}
                allStocks={realFilteredStocks}
                selectedSector={selectedSector}
                selectedSectorStocks={selectedSectorStocks}
                onSelectSector={setSelectedSector}
                onSelectStock={setSelectedSymbol}
              />
              <LiveConfluenceTickerBar
                stocks={realFilteredStocks}
                onSelectStock={setSelectedSymbol}
                onSelectTab={(t) => {
                  setActiveTab(t);
                  setActivePreset(null);
                }}
              />
            </>
          )}

          {/* Background Positional Holding & 5m(8c)/1m(10c) Alert Strip */}
          {snapshot && (() => {
            const strictAlerts = realFilteredAlerts.filter(
              (a) => a.category === 'STRICT_CONFLUENCE'
            );
            const liveTriggeredStocks = realFilteredStocks.filter(
              (s) => s.strictConfluence?.alignedSide != null
            );
            const heldCount = realFilteredStocks.filter(
              (s) => s.strictConfluence?.heldSide != null
            ).length;
            const cfg = snapshot.strictAlertConfig ?? {
              minRvol: 1.2,
              minCashShares: 50000,
              triggerMode: 'EITHER_OR_BOTH' as const,
            };
            return (
              <div className="px-3.5 py-1.5 border-b border-slate-800 bg-[#0D1326] flex items-center gap-2.5 overflow-x-auto text-[11px]">
                <button
                  type="button"
                  onClick={() => setActiveTab('mtf_alerts')}
                  className="inline-flex items-center gap-1.5 text-sky-300 hover:text-sky-200 font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  title="Background Positional Holding (SMA20/200 · ST(7,3) · 1D RSI(6) · 1H RSI(5) · 1H Opt RSI(10)) + 5m(8c) & 1m(10c) Alerts"
                >
                  <BellRing className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span>
                    BG Holding ({heldCount} Held · {liveTriggeredStocks.length} Live · {strictAlerts.length} Alerts)
                  </span>
                </button>
                <span className="text-slate-700 shrink-0">|</span>
                <div className="flex items-center gap-2 overflow-x-auto flex-1">
                  {strictAlerts.length > 0 ? (
                    strictAlerts.slice(0, 10).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedSymbol(a.symbol)}
                        title={`${a.headline} · ${a.reasonSummary}`}
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border bg-[#0B1120] whitespace-nowrap shrink-0 font-mono-num cursor-pointer transition-colors ${
                          a.side === 'CE'
                            ? 'border-emerald-700/70 hover:border-emerald-400'
                            : 'border-rose-700/70 hover:border-rose-400'
                        }`}
                      >
                        <span className="font-semibold text-slate-100">{a.symbol}</span>
                        <span
                          className={
                            a.side === 'CE'
                              ? 'text-emerald-400 font-semibold'
                              : 'text-rose-400 font-semibold'
                          }
                        >
                          {a.side}
                        </span>
                        <span className="text-slate-400">{a.timestampIst}</span>
                      </button>
                    ))
                  ) : (
                    <span className="text-slate-400 whitespace-nowrap font-mono-num">
                      1D R(6) · 1H R(5) · 1H Opt R(10) · RVOL &ge;{cfg.minRvol}x · &ge;{Math.round(cfg.minCashShares / 1000)}k sh · Watching 5m(8c) &amp; 1m(10c)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    title="Voice alerts only speak when a stock qualifies in IMP Positional GOLD (never for W1–W4, Candles, or other tabs)"
                    className="px-2 py-0.5 rounded border border-amber-500/45 bg-amber-950/35 text-[10px] font-mono-num text-amber-200 whitespace-nowrap inline-flex items-center gap-1"
                  >
                    <Crown className="w-2.5 h-2.5 text-amber-400" />
                    <span>IMP Pos. Only</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setCandleAlertsEnabled((v) => !v)}
                    title={
                      candleAlertsEnabled
                        ? 'Candle popup alerts are ON (visual only, no voice). Click to turn OFF.'
                        : 'Candle alerts are OFF (only IMP Positional alerts active). Click to turn ON candle popups.'
                    }
                    className={`px-2 py-0.5 rounded border text-[10px] font-mono-num inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                      candleAlertsEnabled
                        ? 'border-sky-500/70 bg-sky-950/50 text-sky-200'
                        : 'border-slate-800 bg-[#0B1120] text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {candleAlertsEnabled ? (
                      <BellRing className="w-2.5 h-2.5 text-sky-400" />
                    ) : (
                      <BellOff className="w-2.5 h-2.5 text-slate-500" />
                    )}
                    <span>Candles: {candleAlertsEnabled ? 'ON' : 'OFF'}</span>
                  </button>
                  {availableVoices.length > 0 && (
                    <select
                      aria-label="Select alert voice"
                      value={voiceName}
                      onChange={(e) => {
                        const nextName = e.target.value;
                        setVoiceName(nextName);
                        setSelectedVoiceName(nextName);
                        speakRawMessage('Voice clear. Positional Gold. Reliance, Call.');
                      }}
                      title="Pick the clearest voice on your device"
                      className="max-w-[135px] px-1.5 py-0.5 rounded border border-slate-800 bg-[#0B1120] text-[10px] text-slate-300 focus:outline-none focus:border-cyan-500/60 cursor-pointer"
                    >
                      <option value="">Auto Best Voice</option>
                      {availableVoices.map((v) => (
                        <option key={v.name} value={v.name}>
                          {v.name.replace(/^Microsoft |^Google /, '')} ({v.lang})
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const nextRate = voiceRate <= 0.82 ? 0.88 : voiceRate <= 0.92 ? 0.98 : 0.8;
                      setVoiceRate(nextRate);
                      setSpeechRate(nextRate);
                      speakRawMessage('Speed updated. Positional Gold. Reliance, Call.');
                    }}
                    title="Cycle voice clarity speed (0.80x Slow & Clear · 0.88x Crisp · 0.98x Normal)"
                    className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#0B1120] text-[10px] font-mono-num text-slate-300 hover:border-slate-600 hover:text-white whitespace-nowrap cursor-pointer"
                  >
                    {voiceRate.toFixed(2)}x
                  </button>
                  <button
                    type="button"
                    onClick={handleTestVoice}
                    title={
                      lastSpokenText
                        ? `Test IMP Positional voice callout (Last: "${lastSpokenText}")`
                        : 'Test IMP Positional spoken voice callout'
                    }
                    className="px-2 py-0.5 rounded border border-slate-800 bg-[#0B1120] text-[10px] font-mono-num text-slate-300 hover:border-slate-600 hover:text-white whitespace-nowrap cursor-pointer"
                  >
                    Test
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleVoice}
                    title={
                      soundEnabled
                        ? 'Mute IMP Positional spoken voice callouts'
                        : 'Enable spoken voice callouts for IMP Positional GOLD stocks ONLY'
                    }
                    className={`px-2 py-0.5 rounded border text-[10.5px] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                      soundEnabled
                        ? 'border-emerald-600/70 bg-emerald-950/50 text-emerald-200 font-medium'
                        : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {soundEnabled ? (
                      <Volume2 className="w-3 h-3" />
                    ) : (
                      <VolumeX className="w-3 h-3" />
                    )}
                    <span>{soundEnabled ? 'Voice On' : 'Voice Off'}</span>
                  </button>
                </div>
              </div>
            );
          })()}

          {watchlistStocks.length > 0 && (
            <div className="md:hidden px-3 py-1.5 border-b border-slate-800 bg-[#0B1120] flex items-center gap-2 overflow-x-auto text-[11px]">
              <span className="text-amber-300 font-semibold shrink-0">Watchlist:</span>
              {watchlistStocks.map((s) => (
                <button
                  key={s.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(s.symbol)}
                  className="px-2 py-0.5 rounded border border-slate-800 bg-[#0F172A] font-mono-num shrink-0 flex items-center gap-1"
                >
                  <span className="text-slate-100 font-semibold">{s.symbol}</span>
                  <span className={s.liveChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {s.liveChangePct >= 0 ? '+' : ''}
                    {s.liveChangePct.toFixed(1)}%
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto">
            {!snapshot ? (
              activeTab === 'volatility' ? (
                <VolatilitySkeleton />
              ) : activeTab === 'imp_positional' ? (
                <ImpPositionalSkeleton />
              ) : (
                <GapBoardSkeleton />
              )
            ) : (
              <>
                {activeTab === 'gapboard' && (
                  <GapBoardView
                    stocks={globalFilteredStocks}
                    specialSessionNaRvol={snapshot.specialSessionNaRvol}
                    pinnedSymbols={pinnedSymbolSet}
                    isRefreshing={isSyncingNse}
                    onTogglePinSymbol={handleTogglePinSymbol}
                    onSelectStock={setSelectedSymbol}
                  />
                )}

                {activeTab === 'imp_positional' && (
                  <ImpPositionalView
                    stocks={globalFilteredStocks}
                    timestampIst={snapshot.timestampIst}
                    isRefreshing={isSyncingNse}
                    soundEnabled={soundEnabled}
                    pinnedSymbols={pinnedSymbolSet}
                    onToggleSound={handleToggleVoice}
                    onTogglePinSymbol={handleTogglePinSymbol}
                    onSelectStock={setSelectedSymbol}
                    onRefreshEverything={() => void handleSyncNse()}
                  />
                )}

                {activeTab === 'breakout_days' && (
                  <BreakoutDaysWorkspaceView
                    globalSearch={searchQuery}
                    selectedGlobalSector={selectedSector}
                    pinnedSymbols={pinnedSymbolSet}
                    onTogglePinSymbol={handleTogglePinSymbol}
                    onSelectStock={setSelectedSymbol}
                    onRefreshEverything={() => void handleSyncNse()}
                  />
                )}

                {activeTab === 'swing_coil' && (
                  <SwingCoilWatchlistView
                    pinnedSymbols={pinnedSymbolSet}
                    onTogglePinSymbol={handleTogglePinSymbol}
                    onSelectStock={setSelectedSymbol}
                  />
                )}

                {activeTab === 'three_vol' && (
                  <ThreeVolView
                    pinnedSymbols={pinnedSymbolSet}
                    onTogglePinSymbol={handleTogglePinSymbol}
                    onSelectStock={setSelectedSymbol}
                  />
                )}

                {activeTab === 'candles_678' && (
                  <CandlesMomentumView
                    stocks={globalFilteredStocks}
                    timestampIst={snapshot.timestampIst}
                    isRefreshing={isSyncingNse}
                    candleAlertsEnabled={candleAlertsEnabled}
                    candleNotifyMin={candleNotifyMin}
                    recentCandleAlerts={recentCandleAlerts}
                    pinnedSymbols={pinnedSymbolSet}
                    onToggleCandleAlerts={() => setCandleAlertsEnabled((v) => !v)}
                    onChangeCandleNotifyMin={setCandleNotifyMin}
                    onTestCandleAlert={handleTestCandleAlert}
                    onTogglePinSymbol={handleTogglePinSymbol}
                    onSelectStock={setSelectedSymbol}
                    onRefreshEverything={() => void handleSyncNse()}
                  />
                )}

                {activeTab === 'w1w4_record' && (
                  <W1W4DailyRecordView onSelectStock={setSelectedSymbol} />
                )}

                {activeTab === 'sessions_5d' && (
                  <WeeklyArchivePanel onSelectStock={setSelectedSymbol} standalone />
                )}

                {activeTab === 'positional' && (
                  <PositionalView
                    stocks={globalFilteredStocks}
                    ceConfig={cePositionalConfig}
                    peConfig={pePositionalConfig}
                    specialSessionNaRvol={snapshot.specialSessionNaRvol}
                    oiDaysLoaded={snapshot.oiDaysLoaded}
                    deliveryDaysLoaded={snapshot.deliveryDaysLoaded}
                    lastFullRefreshIst={snapshot.lastFullRefreshIst}
                    isSyncingNse={isSyncingNse}
                    confirmedSymbols={confirmedPositionalSymbols}
                    pinnedSymbols={pinnedSymbolSet}
                    onToggleConfirmSymbol={handleToggleConfirmSymbol}
                    onTogglePinSymbol={handleTogglePinSymbol}
                    onChangeCeConfig={setCePositionalConfig}
                    onChangePeConfig={setPePositionalConfig}
                    onResetCeConfig={() => setCePositionalConfig(DEFAULT_CE_POSITIONAL_CONFIG)}
                    onResetPeConfig={() => setPePositionalConfig(DEFAULT_PE_POSITIONAL_CONFIG)}
                    onRefreshEverything={() => void handleSyncNse()}
                    onSelectStock={setSelectedSymbol}
                  />
                )}

                {activeTab === 'suggestions' && (
                  <SuggestionsView
                    stocks={globalFilteredStocks}
                    pinnedSymbols={pinnedSymbolSet}
                    onTogglePinSymbol={handleTogglePinSymbol}
                    onSelectStock={setSelectedSymbol}
                    onApplyStrategyToPositional={(
                      preset: StrategyPresetConfig,
                      openPositional = false
                    ) => {
                      const ceMonthly =
                        preset.monthlyRsiGate === 'NONE'
                          ? createDefaultMonthlyRsiFilter('CE')
                          : {
                              enabled: true,
                              period: (preset.monthlyRsiGate === 'M14_ALIGNED_50' ? 14 : 2) as 2 | 14,
                              min: 50,
                              max: 100,
                              crossRule:
                                preset.monthlyRsiGate === 'M2_CROSS_50'
                                  ? ('CROSS_ANY' as const)
                                  : ('NONE' as const),
                            };
                      const peMonthly =
                        preset.monthlyRsiGate === 'NONE'
                          ? createDefaultMonthlyRsiFilter('PE')
                          : {
                              enabled: true,
                              period: (preset.monthlyRsiGate === 'M14_ALIGNED_50' ? 14 : 2) as 2 | 14,
                              min: 0,
                              max: 50,
                              crossRule:
                                preset.monthlyRsiGate === 'M2_CROSS_50'
                                  ? ('CROSS_ANY' as const)
                                  : ('NONE' as const),
                            };

                      setCePositionalConfig((prev) => ({
                        ...prev,
                        minWeeklyRvol: preset.minWeeklyRvol,
                        minWeeklyRturnover: preset.minWeeklyRturnover,
                        minWeek1Rvol: preset.minWeek1Rvol,
                        minWeek1Rturnover: preset.minWeek1Rturnover,
                        onlyBreakouts: preset.requireBreakout,
                        breakoutScope: preset.requireBreakout ? 'ANY_BO' : 'ALL',
                        minRsiCandlesGt70: 0,
                        monthlyRsi: ceMonthly,
                        sortBy: preset.minWeek1Rvol > 0 ? 'WEEK1_RVOL' : 'WEEKLY_RVOL',
                      }));
                      setPePositionalConfig((prev) => ({
                        ...prev,
                        minWeeklyRvol: preset.minWeeklyRvol,
                        minWeeklyRturnover: preset.minWeeklyRturnover,
                        minWeek1Rvol: preset.minWeek1Rvol,
                        minWeek1Rturnover: preset.minWeek1Rturnover,
                        onlyBreakouts: preset.requireBreakout,
                        breakoutScope: preset.requireBreakout ? 'ANY_BO' : 'ALL',
                        minRsiCandlesGt70: 0,
                        monthlyRsi: peMonthly,
                        sortBy: preset.minWeek1Rvol > 0 ? 'WEEK1_RVOL' : 'WEEKLY_RVOL',
                      }));
                      showToast(`Applied "${preset.name}" to CE & PE Positional Scanners`);
                      if (openPositional) setActiveTab('positional');
                    }}
                  />
                )}

                {activeTab === 'universe' && (
                  <UniverseTableView
                    stocks={globalFilteredStocks}
                    specialSessionNaRvol={snapshot.specialSessionNaRvol}
                    onSelectStock={setSelectedSymbol}
                    onRemoveCustomStock={(sym) => void handleRemoveStock(sym)}
                  />
                )}

                {activeTab === 'volatility' && (
                  <VolatilityWorkbenchView
                    allStocks={globalFilteredStocks}
                    filteredStocks={volatilityFilteredStocks}
                    filters={volFilters}
                    specialSessionNaRvol={snapshot.specialSessionNaRvol}
                    isRefreshing={isSyncingNse}
                    onChangeFilters={setVolFilters}
                    onResetFilters={() => {
                      setVolFilters(DEFAULT_VOL_FILTERS);
                      setActivePreset(null);
                    }}
                    onSelectStock={setSelectedSymbol}
                  />
                )}

                {activeTab === 'mtf_alerts' && (
                  <MtfRsiMaAlertsView
                    stocks={globalFilteredStocks}
                    alerts={realFilteredAlerts}
                    strictAlertConfig={
                      snapshot.strictAlertConfig ?? {
                        minRvol: 1.2,
                        minCashShares: 50000,
                        triggerMode: 'EITHER_OR_BOTH',
                      }
                    }
                    onUpdateStrictAlertConfig={(next) =>
                      void sendControl({ strictAlertConfig: next })
                    }
                    config={rsiMaConfig}
                    specialSessionNaRvol={snapshot.specialSessionNaRvol}
                    soundEnabled={soundEnabled}
                    onToggleSound={handleToggleVoice}
                    onChangeConfig={setRsiMaConfig}
                    onMarkAllRead={() => void sendControl({ markAllAlertsRead: true })}
                    onExportAlerts={() => {
                      exportAlertsCsv(realFilteredAlerts);
                      showToast('Exported Strict Holding Alerts CSV');
                    }}
                    onSelectStock={setSelectedSymbol}
                  />
                )}

                {activeTab === 'drive' && (
                  <GoogleDriveView
                    stocks={realFilteredStocks}
                    alerts={realFilteredAlerts}
                    pinnedSymbols={pinnedSymbols}
                    confirmedPositionalSymbols={Array.from(confirmedPositionalSymbols)}
                    cePositionalConfig={cePositionalConfig}
                    pePositionalConfig={pePositionalConfig}
                    onRestoreBackup={(payload: WatchlistBackupPayload) => {
                      setPinnedSymbols(payload.pinnedSymbols);
                      if (Array.isArray(payload.confirmedPositionalSymbols)) {
                        setConfirmedPositionalSymbols(new Set(payload.confirmedPositionalSymbols));
                      }
                      if (payload.cePositionalConfig) {
                        setCePositionalConfig(payload.cePositionalConfig);
                      }
                      if (payload.pePositionalConfig) {
                        setPePositionalConfig(payload.pePositionalConfig);
                      }
                    }}
                    onNotify={showToast}
                  />
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Stock Deep-Dive Drawer */}
      <StockDetailDrawer
        symbol={selectedSymbol}
        liveStock={selectedLiveStock}
        isLiveRunning={snapshot?.isLiveRunning ?? true}
        snapshotTimestampIst={snapshot?.timestampIst ?? '--:--:--'}
        isPinned={selectedSymbol ? pinnedSymbolSet.has(selectedSymbol) : false}
        onTogglePin={handleTogglePinSymbol}
        onClose={() => setSelectedSymbol(null)}
      />

      {/* Dynamic Add Stock Modal */}
      <AddStockModal
        open={addModalOpen}
        existingSymbols={existingSymbolSet}
        onClose={() => setAddModalOpen(false)}
        onSubmit={handleAddStock}
      />

      {/* Live IMP Positional GOLD Alert Popup (ONLY automatic voice + alert target) */}
      {liveImpPositionalAlert && (
        <div
          className={`fixed bottom-16 right-4 z-50 max-w-md bg-[#131C2E] border text-slate-100 text-xs p-3.5 rounded shadow-2xl space-y-1.5 ${
            liveImpPositionalAlert.side === 'CE'
              ? 'border-amber-400/90'
              : 'border-rose-400/90'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
              <Crown className="w-3.5 h-3.5 text-amber-400" />
              <span>
                IMP POSITIONAL {liveImpPositionalAlert.tierLabel} · {liveImpPositionalAlert.symbol}{' '}
                {liveImpPositionalAlert.side}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLiveImpPositionalAlert(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Dismiss IMP Positional alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="font-mono-num text-[11px] text-slate-200">
            Rank #{liveImpPositionalAlert.rank} · Score{' '}
            <span className="text-amber-300 font-semibold">
              {Math.round(liveImpPositionalAlert.score)}
            </span>{' '}
            · {liveImpPositionalAlert.conditionsMet}/7 Cond ·{' '}
            <span className="text-sky-300">{liveImpPositionalAlert.timeIst} IST</span>
          </div>
          <div className="font-mono-num text-[10.5px] text-slate-400">
            {liveImpPositionalAlert.optionSymbol} · ₹{liveImpPositionalAlert.optionLtp.toFixed(2)}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setSelectedSymbol(liveImpPositionalAlert.symbol);
                setLiveImpPositionalAlert(null);
              }}
              className={`px-2.5 py-1 rounded text-white font-semibold text-[11px] cursor-pointer ${
                liveImpPositionalAlert.side === 'CE'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-rose-600 hover:bg-rose-500'
              }`}
            >
              Open {liveImpPositionalAlert.symbol} Option Chart
            </button>
            <button
              type="button"
              onClick={() => {
                speakPositionalPriorityAlert({
                  symbol: liveImpPositionalAlert.symbol,
                  side: liveImpPositionalAlert.side,
                  score: liveImpPositionalAlert.score,
                  tierLabel: liveImpPositionalAlert.tierLabel,
                  rank: liveImpPositionalAlert.rank,
                  timeIst: liveImpPositionalAlert.timeIst,
                  force: true,
                });
              }}
              title="Replay spoken IMP Positional callout"
              className="px-2 py-1 rounded border border-slate-700 bg-[#0B1120] text-cyan-300 hover:border-cyan-500/60 text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Volume2 className="w-3 h-3" />
              <span>Speak</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('imp_positional');
                setLiveImpPositionalAlert(null);
              }}
              className="px-2.5 py-1 rounded border border-slate-700 bg-[#0B1120] text-slate-200 hover:border-slate-500 text-[11px] cursor-pointer"
            >
              IMP Positional
            </button>
          </div>
        </div>
      )}

      {/* Optional Candle Alignment Popup (OFF by default — only appears when user enables Candle Alerts) */}
      {candleAlertsEnabled && liveCandleAlert && (
        <div
          className={`fixed ${
            liveImpPositionalAlert ? 'bottom-56' : 'bottom-16'
          } right-4 z-50 max-w-md bg-[#131C2E] border text-slate-100 text-xs p-3.5 rounded shadow-2xl space-y-1.5 ${
            liveCandleAlert.countOf8 === 8
              ? 'border-amber-400/90'
              : liveCandleAlert.countOf8 === 7
              ? 'border-emerald-500/80'
              : 'border-sky-500/80'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
              <BellRing className="w-3.5 h-3.5 text-amber-400" />
              <span>
                {liveCandleAlert.countOf8}/8 CANDLES {liveCandleAlert.isUpgrade ? 'UPGRADED' : 'ALIGNED'} ·{' '}
                {liveCandleAlert.symbol} {liveCandleAlert.side}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLiveCandleAlert(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Dismiss candle alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="font-mono-num text-[11px] text-slate-200">
            Aligned at <span className="text-amber-300 font-semibold">{liveCandleAlert.timeIst} IST</span> ·
            5m RSI(9) <span className="font-semibold text-white">{liveCandleAlert.rsi9_5m.toFixed(1)}</span>
          </div>
          <div className="font-mono-num text-[10.5px] text-slate-400">
            {liveCandleAlert.optionSymbol} · ₹{liveCandleAlert.optionLtp.toFixed(2)} ·{' '}
            {liveCandleAlert.optZoneLabel}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setSelectedSymbol(liveCandleAlert.symbol);
                setLiveCandleAlert(null);
              }}
              className={`px-2.5 py-1 rounded text-white font-semibold text-[11px] cursor-pointer ${
                liveCandleAlert.side === 'CE'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-rose-600 hover:bg-rose-500'
              }`}
            >
              Open {liveCandleAlert.symbol} Option Chart
            </button>
            <button
              type="button"
              onClick={() => {
                speakCandleStreakAlert({
                  symbol: liveCandleAlert.symbol,
                  side: liveCandleAlert.side,
                  countOf8: liveCandleAlert.countOf8,
                  timeIst: liveCandleAlert.timeIst,
                  optionLtp: liveCandleAlert.optionLtp,
                  force: true,
                });
              }}
              className="px-2 py-1 rounded border border-slate-700 bg-[#0B1120] text-cyan-300 hover:border-cyan-500/60 text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Volume2 className="w-3 h-3" />
              <span>Speak</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCandleAlertsEnabled(false);
                setLiveCandleAlert(null);
              }}
              className="px-2.5 py-1 rounded border border-slate-700 bg-[#0B1120] text-slate-300 hover:border-rose-500/60 hover:text-rose-200 text-[11px] cursor-pointer"
            >
              Turn Off Candle Alerts
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking status toast */}
      {toastMsg && (
        <div className="fixed bottom-4 right-4 z-50 bg-[#131C2E] border border-slate-700 text-slate-100 text-xs px-3.5 py-2 rounded shadow-lg">
          {toastMsg}
        </div>
      )}
      </div>
    </StockHoverProvider>
    </AngelOneOrderProvider>
  );
}
