import type { CapTier, Side, W1W4RecordEntry, W1W4WindowId } from '../types/market.js';

export type TimeSlotId =
  | '09:15–09:30'
  | '09:30–09:45'
  | '09:45–10:15'
  | '10:15–11:30'
  | '11:30–13:30'
  | '13:30–15:30';

export const TIME_SLOT_ORDER: TimeSlotId[] = [
  '09:15–09:30',
  '09:30–09:45',
  '09:45–10:15',
  '10:15–11:30',
  '11:30–13:30',
  '13:30–15:30',
];

export const TIME_SLOT_META: Record<
  TimeSlotId,
  { short: string; phase: string; minStart: number; minEnd: number }
> = {
  '09:15–09:30': { short: '09:15–09:30', phase: 'Open Burst', minStart: 555, minEnd: 570 },
  '09:30–09:45': { short: '09:30–09:45', phase: 'Early Trend', minStart: 570, minEnd: 585 },
  '09:45–10:15': { short: '09:45–10:15', phase: 'Morning Follow', minStart: 585, minEnd: 615 },
  '10:15–11:30': { short: '10:15–11:30', phase: 'Late Morning', minStart: 615, minEnd: 690 },
  '11:30–13:30': { short: '11:30–13:30', phase: 'Midday', minStart: 690, minEnd: 810 },
  '13:30–15:30': { short: '13:30–15:30', phase: 'Afternoon', minStart: 810, minEnd: 930 },
};

export type RvolBandId = '<1.5x' | '1.5–2.5x' | '2.5–4x' | '4–8x' | '8x+' | 'N/A';
export const RVOL_BAND_ORDER: RvolBandId[] = ['<1.5x', '1.5–2.5x', '2.5–4x', '4–8x', '8x+', 'N/A'];

export type HoldBandId = '<1m' | '1–5m' | '5–15m' | '15–45m' | '45m+';
export const HOLD_BAND_ORDER: HoldBandId[] = ['<1m', '1–5m', '5–15m', '15–45m', '45m+'];

export type LevelGuyBandId = 'VALID · DARK' | 'VALID · LIGHT' | 'NO / THIN';
export const LEVEL_GUY_BAND_ORDER: LevelGuyBandId[] = ['VALID · DARK', 'VALID · LIGHT', 'NO / THIN'];

export type AnalyzerMetricMode = 'LIVE_PNL' | 'PEAK_PNL';

export function getTimeSlot(minutesOfDay: number): TimeSlotId {
  if (minutesOfDay < 9 * 60 + 30) return '09:15–09:30';
  if (minutesOfDay < 9 * 60 + 45) return '09:30–09:45';
  if (minutesOfDay < 10 * 60 + 15) return '09:45–10:15';
  if (minutesOfDay < 11 * 60 + 30) return '10:15–11:30';
  if (minutesOfDay < 13 * 60 + 30) return '11:30–13:30';
  return '13:30–15:30';
}

export function getRvolBand(rvol: number | null): RvolBandId {
  if (rvol === null || !Number.isFinite(rvol)) return 'N/A';
  if (rvol < 1.5) return '<1.5x';
  if (rvol < 2.5) return '1.5–2.5x';
  if (rvol < 4) return '2.5–4x';
  if (rvol < 8) return '4–8x';
  return '8x+';
}

export function getHoldBand(totalMinutes: number): HoldBandId {
  if (totalMinutes < 1) return '<1m';
  if (totalMinutes < 5) return '1–5m';
  if (totalMinutes < 15) return '5–15m';
  if (totalMinutes < 45) return '15–45m';
  return '45m+';
}

export function getLevelGuyBand(r: W1W4RecordEntry): LevelGuyBandId {
  const valid = r.entryLevelGuyValid ?? r.levelGuyValid;
  const src = r.entryLevelGuySource ?? r.levelGuyTargetSource;
  if (!valid) return 'NO / THIN';
  return src === 'LIGHT' ? 'VALID · LIGHT' : 'VALID · DARK';
}

export function getPrimaryWindow(r: W1W4RecordEntry): W1W4WindowId {
  if (r.active && r.currentWindow) return r.currentWindow;
  const durations: Array<[W1W4WindowId, number]> = [
    ['W1', r.minutesInW1],
    ['W2', r.minutesInW2],
    ['W3', r.minutesInW3],
    ['W4', r.minutesInW4],
  ];
  let bestWin: W1W4WindowId = r.firstWindow;
  let bestMin = -1;
  for (const [w, mins] of durations) {
    if (mins > bestMin) {
      bestMin = mins;
      bestWin = w;
    }
  }
  return bestMin > 0 ? bestWin : r.firstWindow;
}

export function getProgressionBand(r: W1W4RecordEntry): string {
  const visited = r.windowsVisited ?? [r.firstWindow];
  if (visited.includes('W1') && r.firstWindow !== 'W1') return 'Promoted to W1';
  if (visited.length >= 2) return 'Multi-Window (2+)';
  return 'Single Window Only';
}

export function getEntryTimingCue(
  entryMinutesOfDay: number,
  totalMinutes: number,
  active: boolean
): { label: string; tone: 'emerald' | 'sky' | 'amber' | 'rose' | 'slate' } {
  if (active && totalMinutes < 3) {
    return { label: 'FRESH ARRIVAL', tone: 'emerald' };
  }
  if (entryMinutesOfDay < 9 * 60 + 45) {
    return { label: totalMinutes >= 20 ? 'EARLY LEADER' : 'OPENING WINDOW', tone: 'sky' };
  }
  if (entryMinutesOfDay < 10 * 60 + 30) {
    return { label: 'MORNING BREAK', tone: 'sky' };
  }
  if (entryMinutesOfDay < 13 * 60 + 30) {
    return { label: 'MIDDAY MOVER', tone: 'amber' };
  }
  return { label: 'LATE AFTERNOON', tone: 'rose' };
}

export interface ConditionBucketStats {
  key: string;
  label: string;
  sublabel?: string;
  count: number;
  winners: number;
  losers: number;
  winRatePct: number;
  netPnlRs: number;
  avgPnlRs: number;
  peakTotalRs: number;
  avgPeakRs: number;
  profitFactor: number | null;
  avgHoldMin: number;
  avgBestMovePct: number;
  bestSymbol: string | null;
  bestPnlRs: number;
  verdict: 'STRONG EDGE' | 'POSITIVE' | 'MIXED' | 'AVOID';
}

export interface PlaybookCombo {
  id: string;
  conditions: string[];
  stats: ConditionBucketStats;
  sampleSymbols: string[];
}

export interface OverallSummaryStats {
  total: number;
  activeCount: number;
  winners: number;
  losers: number;
  flat: number;
  winRatePct: number;
  netPnlRs: number;
  avgPnlRs: number;
  peakTotalRs: number;
  avgPeakRs: number;
  capturePct: number;
  profitFactor: number | null;
  avgWinnerRs: number;
  avgLoserRs: number;
  avgHoldMin: number;
  bestTrade: W1W4RecordEntry | null;
  worstTrade: W1W4RecordEntry | null;
}

export function getEntryPnlValue(r: W1W4RecordEntry, mode: AnalyzerMetricMode): number {
  if (mode === 'PEAK_PNL') {
    return Math.max(0, r.bestEstLotPnlRs ?? 0);
  }
  return r.estLotPnlRs ?? 0;
}

export function computeOverallSummary(
  rows: W1W4RecordEntry[],
  mode: AnalyzerMetricMode = 'LIVE_PNL'
): OverallSummaryStats {
  const total = rows.length;
  const activeCount = rows.filter((r) => r.active).length;
  let winners = 0;
  let losers = 0;
  let flat = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let netPnlRs = 0;
  let peakTotalRs = 0;
  let totalHold = 0;
  let bestTrade: W1W4RecordEntry | null = null;
  let worstTrade: W1W4RecordEntry | null = null;

  for (const r of rows) {
    const val = getEntryPnlValue(r, mode);
    const livePnl = r.estLotPnlRs ?? 0;
    const peakPnl = Math.max(0, r.bestEstLotPnlRs ?? 0);
    netPnlRs += livePnl;
    peakTotalRs += peakPnl;
    totalHold += r.totalMinutes;

    if (mode === 'PEAK_PNL') {
      if (peakPnl >= 1000) {
        winners++;
        grossWin += peakPnl;
      } else {
        flat++;
      }
    } else {
      if (val > 0) {
        winners++;
        grossWin += val;
      } else if (val < 0) {
        losers++;
        grossLoss += Math.abs(val);
      } else {
        flat++;
      }
    }

    if (!bestTrade || livePnl > (bestTrade.estLotPnlRs ?? 0)) {
      bestTrade = r;
    }
    if (!worstTrade || livePnl < (worstTrade.estLotPnlRs ?? 0)) {
      worstTrade = r;
    }
  }

  const winRatePct = total > 0 ? (winners / total) * 100 : 0;
  const avgPnlRs = total > 0 ? Math.round(netPnlRs / total) : 0;
  const avgPeakRs = total > 0 ? Math.round(peakTotalRs / total) : 0;
  const capturePct = peakTotalRs > 0 ? Math.max(0, Math.min(100, (netPnlRs / peakTotalRs) * 100)) : 0;
  const profitFactor =
    grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 99 : null;

  return {
    total,
    activeCount,
    winners,
    losers,
    flat,
    winRatePct,
    netPnlRs,
    avgPnlRs,
    peakTotalRs,
    avgPeakRs,
    capturePct,
    profitFactor,
    avgWinnerRs: winners > 0 ? Math.round(grossWin / winners) : 0,
    avgLoserRs: losers > 0 ? Math.round(-grossLoss / losers) : 0,
    avgHoldMin: total > 0 ? totalHold / total : 0,
    bestTrade,
    worstTrade,
  };
}

export function computeBucketStats(
  key: string,
  label: string,
  rows: W1W4RecordEntry[],
  mode: AnalyzerMetricMode,
  sublabel?: string
): ConditionBucketStats {
  const count = rows.length;
  let winners = 0;
  let losers = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let netPnlRs = 0;
  let peakTotalRs = 0;
  let holdSum = 0;
  let bestMoveSum = 0;
  let bestSymbol: string | null = null;
  let bestPnlRs = -Infinity;

  for (const r of rows) {
    const livePnl = r.estLotPnlRs ?? 0;
    const peakPnl = Math.max(0, r.bestEstLotPnlRs ?? 0);
    const activeMetric = mode === 'PEAK_PNL' ? peakPnl : livePnl;

    netPnlRs += livePnl;
    peakTotalRs += peakPnl;
    holdSum += r.totalMinutes;
    bestMoveSum += r.bestMovePct;

    if (mode === 'PEAK_PNL') {
      if (peakPnl >= 1000) {
        winners++;
        grossWin += peakPnl;
      }
    } else {
      if (livePnl > 0) {
        winners++;
        grossWin += livePnl;
      } else if (livePnl < 0) {
        losers++;
        grossLoss += Math.abs(livePnl);
      }
    }

    if (activeMetric > bestPnlRs) {
      bestPnlRs = activeMetric;
      bestSymbol = `${r.symbol} ${r.side}`;
    }
  }

  const winRatePct = count > 0 ? (winners / count) * 100 : 0;
  const avgPnlRs = count > 0 ? Math.round(netPnlRs / count) : 0;
  const avgPeakRs = count > 0 ? Math.round(peakTotalRs / count) : 0;
  const profitFactor =
    grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 99 : null;

  let verdict: ConditionBucketStats['verdict'] = 'MIXED';
  if (count >= 3) {
    if (mode === 'PEAK_PNL') {
      if (avgPeakRs >= 5000 && winRatePct >= 65) verdict = 'STRONG EDGE';
      else if (avgPeakRs >= 2000 && winRatePct >= 45) verdict = 'POSITIVE';
      else if (avgPeakRs < 800) verdict = 'AVOID';
    } else {
      if (avgPnlRs >= 1500 && winRatePct >= 55 && (profitFactor === null || profitFactor >= 1.5)) {
        verdict = 'STRONG EDGE';
      } else if (avgPnlRs > 0 && winRatePct >= 45) {
        verdict = 'POSITIVE';
      } else if (avgPnlRs < -400 || (winRatePct < 35 && netPnlRs < 0)) {
        verdict = 'AVOID';
      }
    }
  }

  return {
    key,
    label,
    sublabel,
    count,
    winners,
    losers,
    winRatePct,
    netPnlRs,
    avgPnlRs,
    peakTotalRs,
    avgPeakRs,
    profitFactor,
    avgHoldMin: count > 0 ? holdSum / count : 0,
    avgBestMovePct: count > 0 ? bestMoveSum / count : 0,
    bestSymbol,
    bestPnlRs: Number.isFinite(bestPnlRs) ? bestPnlRs : 0,
    verdict,
  };
}

export interface FullProfitAnalysis {
  summary: OverallSummaryStats;
  byTimeSlot: ConditionBucketStats[];
  byFirstWindow: ConditionBucketStats[];
  byPrimaryWindow: ConditionBucketStats[];
  byHoldDuration: ConditionBucketStats[];
  byRvol: ConditionBucketStats[];
  byLevelGuy: ConditionBucketStats[];
  byProgression: ConditionBucketStats[];
  bySide: ConditionBucketStats[];
  byTier: ConditionBucketStats[];
  bySector: ConditionBucketStats[];
  winningPlaybooks: PlaybookCombo[];
  avoidConditions: PlaybookCombo[];
  keyTakeaways: Array<{ title: string; detail: string; tone: 'emerald' | 'sky' | 'amber' | 'rose' }>;
}

function groupByOrdered<K extends string>(
  rows: W1W4RecordEntry[],
  order: K[],
  keyFn: (r: W1W4RecordEntry) => K,
  mode: AnalyzerMetricMode,
  sublabelFn?: (k: K) => string | undefined
): ConditionBucketStats[] {
  const map = new Map<K, W1W4RecordEntry[]>();
  for (const k of order) map.set(k, []);
  for (const r of rows) {
    const k = keyFn(r);
    const arr = map.get(k);
    if (arr) arr.push(r);
    else map.set(k, [r]);
  }
  return order
    .map((k) => computeBucketStats(k, k, map.get(k) ?? [], mode, sublabelFn?.(k)))
    .filter((b) => b.count > 0);
}

export function runProfitConditionsAnalysis(
  rows: W1W4RecordEntry[],
  mode: AnalyzerMetricMode = 'LIVE_PNL'
): FullProfitAnalysis {
  const summary = computeOverallSummary(rows, mode);

  const byTimeSlot = groupByOrdered(
    rows,
    TIME_SLOT_ORDER,
    (r) => getTimeSlot(r.entryMinutesOfDay),
    mode,
    (k) => TIME_SLOT_META[k].phase
  );

  const winOrder: W1W4WindowId[] = ['W1', 'W2', 'W3', 'W4'];
  const byFirstWindow = groupByOrdered(rows, winOrder, (r) => r.firstWindow, mode);
  const byPrimaryWindow = groupByOrdered(rows, winOrder, (r) => getPrimaryWindow(r), mode);

  const byHoldDuration = groupByOrdered(
    rows,
    HOLD_BAND_ORDER,
    (r) => getHoldBand(r.totalMinutes),
    mode
  );

  const byRvol = groupByOrdered(
    rows,
    RVOL_BAND_ORDER,
    (r) => getRvolBand(r.entryRvol),
    mode
  );

  const byLevelGuy = groupByOrdered(
    rows,
    LEVEL_GUY_BAND_ORDER,
    (r) => getLevelGuyBand(r),
    mode
  );

  const byProgression = groupByOrdered(
    rows,
    ['Promoted to W1', 'Multi-Window (2+)', 'Single Window Only'],
    (r) => getProgressionBand(r),
    mode
  );

  const bySide = groupByOrdered(rows, ['CE', 'PE'] as Side[], (r) => r.side, mode);
  const byTier = groupByOrdered(rows, ['LARGE', 'MID', 'SMALL'] as CapTier[], (r) => r.tier, mode);

  const sectorMap = new Map<string, W1W4RecordEntry[]>();
  for (const r of rows) {
    const sec = r.sector || 'OTHER';
    const arr = sectorMap.get(sec);
    if (arr) arr.push(r);
    else sectorMap.set(sec, [r]);
  }
  const bySector = Array.from(sectorMap.entries())
    .map(([sec, list]) => computeBucketStats(sec, sec, list, mode))
    .sort((a, b) =>
      mode === 'PEAK_PNL' ? b.avgPeakRs - a.avgPeakRs : b.netPnlRs - a.netPnlRs
    );

  // Discover high-edge 2-factor & 3-factor combinations (min 3 trades)
  const comboMap = new Map<string, { conditions: string[]; list: W1W4RecordEntry[] }>();
  const addCombo = (conditions: string[], r: W1W4RecordEntry) => {
    const id = conditions.join(' + ');
    const cur = comboMap.get(id);
    if (cur) cur.list.push(r);
    else comboMap.set(id, { conditions, list: [r] });
  };

  for (const r of rows) {
    const slot = getTimeSlot(r.entryMinutesOfDay);
    const isEarly = r.entryMinutesOfDay < 9 * 60 + 45 ? 'Entry <09:45' : r.entryMinutesOfDay < 10 * 60 + 30 ? 'Entry 09:45–10:30' : 'Entry 10:30+';
    const lg = (r.entryLevelGuyValid ?? r.levelGuyValid) ? 'Level Guy Valid' : 'No/Thin Room';
    const rvolGrp =
      r.entryRvol === null
        ? null
        : r.entryRvol >= 2.5
        ? 'RVOL ≥ 2.5x'
        : r.entryRvol >= 1.5
        ? 'RVOL 1.5–2.5x'
        : 'RVOL < 1.5x';
    const holdGrp = r.totalMinutes >= 5 ? 'Held ≥ 5m' : r.totalMinutes >= 1 ? 'Held 1–5m' : 'Held < 1m';
    const multiWin = (r.windowsVisited?.length ?? 1) >= 2 ? 'Multi-Window (2+)' : 'Single Window';

    addCombo([isEarly, `First ${r.firstWindow}`], r);
    addCombo([slot, r.side], r);
    addCombo([isEarly, lg], r);
    addCombo([`First ${r.firstWindow}`, lg], r);
    addCombo([isEarly, holdGrp], r);
    addCombo([r.side, r.tier], r);
    addCombo([r.side, multiWin], r);
    addCombo([`Primary ${getPrimaryWindow(r)}`, holdGrp], r);
    if (rvolGrp) {
      addCombo([isEarly, rvolGrp], r);
      addCombo([`First ${r.firstWindow}`, rvolGrp], r);
      addCombo([rvolGrp, lg], r);
      addCombo([rvolGrp, holdGrp], r);
      addCombo([isEarly, rvolGrp, lg], r);
    }
    if (r.sector) {
      addCombo([r.sector, r.side], r);
    }
  }

  const allCombos: PlaybookCombo[] = [];
  for (const [id, { conditions, list }] of comboMap.entries()) {
    if (list.length < 3) continue;
    const stats = computeBucketStats(id, id, list, mode);
    const sampleSymbols = [...list]
      .sort((a, b) => getEntryPnlValue(b, mode) - getEntryPnlValue(a, mode))
      .slice(0, 3)
      .map((x) => `${x.symbol} ${x.side}`);
    allCombos.push({ id, conditions, stats, sampleSymbols });
  }

  const winningPlaybooks = [...allCombos]
    .filter((c) => (mode === 'PEAK_PNL' ? c.stats.avgPeakRs >= 2000 : c.stats.avgPnlRs > 0 && c.stats.winRatePct >= 48))
    .sort((a, b) => {
      const sa =
        mode === 'PEAK_PNL'
          ? a.stats.avgPeakRs * (a.stats.winRatePct / 100) * Math.log2(a.stats.count + 1)
          : a.stats.avgPnlRs * (a.stats.winRatePct / 100) * Math.log2(a.stats.count + 1);
      const sb =
        mode === 'PEAK_PNL'
          ? b.stats.avgPeakRs * (b.stats.winRatePct / 100) * Math.log2(b.stats.count + 1)
          : b.stats.avgPnlRs * (b.stats.winRatePct / 100) * Math.log2(b.stats.count + 1);
      return sb - sa;
    })
    .slice(0, 6);

  const avoidConditions = [...allCombos]
    .filter((c) => (mode === 'PEAK_PNL' ? c.stats.avgPeakRs < 1500 : c.stats.avgPnlRs < 0))
    .sort((a, b) =>
      mode === 'PEAK_PNL' ? a.stats.avgPeakRs - b.stats.avgPeakRs : a.stats.avgPnlRs - b.stats.avgPnlRs
    )
    .slice(0, 4);

  // Automatic concise key takeaways
  const keyTakeaways: FullProfitAnalysis['keyTakeaways'] = [];
  const bestSlot = [...byTimeSlot]
    .filter((b) => b.count >= 2)
    .sort((a, b) => (mode === 'PEAK_PNL' ? b.avgPeakRs - a.avgPeakRs : b.avgPnlRs - a.avgPnlRs))[0];
  if (bestSlot) {
    keyTakeaways.push({
      title: `Best Entry Time: ${bestSlot.label} IST`,
      detail: `${bestSlot.winRatePct.toFixed(0)}% win rate across ${bestSlot.count} trades · Avg ${
        mode === 'PEAK_PNL'
          ? `Peak +₹${bestSlot.avgPeakRs.toLocaleString('en-IN')}`
          : `${bestSlot.avgPnlRs >= 0 ? '+' : '-'}₹${Math.abs(bestSlot.avgPnlRs).toLocaleString('en-IN')}`
      } / lot`,
      tone: 'emerald',
    });
  }

  const bestWin = [...byPrimaryWindow]
    .filter((b) => b.count >= 2)
    .sort((a, b) => (mode === 'PEAK_PNL' ? b.avgPeakRs - a.avgPeakRs : b.avgPnlRs - a.avgPnlRs))[0];
  if (bestWin) {
    keyTakeaways.push({
      title: `Strongest Window: ${bestWin.label}`,
      detail: `${bestWin.count} stocks · Net ${bestWin.netPnlRs >= 0 ? '+' : '-'}₹${Math.abs(bestWin.netPnlRs).toLocaleString('en-IN')} · Peak Avg +₹${bestWin.avgPeakRs.toLocaleString('en-IN')}`,
      tone: 'sky',
    });
  }

  const bestHold = [...byHoldDuration]
    .filter((b) => b.count >= 2)
    .sort((a, b) => (mode === 'PEAK_PNL' ? b.avgPeakRs - a.avgPeakRs : b.avgPnlRs - a.avgPnlRs))[0];
  if (bestHold) {
    keyTakeaways.push({
      title: `Sweet-Spot Stay: ${bestHold.label} in Wall`,
      detail: `${bestHold.winRatePct.toFixed(0)}% winners · Avg Best Spot Move +${bestHold.avgBestMovePct.toFixed(2)}%`,
      tone: 'amber',
    });
  }

  const worstSlot = [...byTimeSlot]
    .filter((b) => b.count >= 2)
    .sort((a, b) => (mode === 'PEAK_PNL' ? a.avgPeakRs - b.avgPeakRs : a.avgPnlRs - b.avgPnlRs))[0];
  if (worstSlot && worstSlot.key !== bestSlot?.key) {
    keyTakeaways.push({
      title: `Weakest Entry Time: ${worstSlot.label} IST`,
      detail: `${worstSlot.winRatePct.toFixed(0)}% win rate · Avg ${worstSlot.avgPnlRs >= 0 ? '+' : '-'}₹${Math.abs(worstSlot.avgPnlRs).toLocaleString('en-IN')} / lot (${worstSlot.count} trades)`,
      tone: 'rose',
    });
  }

  return {
    summary,
    byTimeSlot,
    byFirstWindow,
    byPrimaryWindow,
    byHoldDuration,
    byRvol,
    byLevelGuy,
    byProgression,
    bySide,
    byTier,
    bySector,
    winningPlaybooks,
    avoidConditions,
    keyTakeaways,
  };
}

export interface CustomSetupQuery {
  timeSlot: 'ALL' | TimeSlotId;
  firstWindow: 'ALL' | W1W4WindowId;
  side: 'ALL' | Side;
  rvolBand: 'ALL' | 'GE_2_5' | '1_5_TO_2_5' | 'LT_1_5';
  levelGuy: 'ALL' | 'VALID' | 'THIN';
  tier: 'ALL' | CapTier;
}

export function evaluateCustomConditions(
  rows: W1W4RecordEntry[],
  query: CustomSetupQuery,
  mode: AnalyzerMetricMode = 'LIVE_PNL'
): { matches: W1W4RecordEntry[]; stats: ConditionBucketStats } {
  const matches = rows.filter((r) => {
    if (query.timeSlot !== 'ALL' && getTimeSlot(r.entryMinutesOfDay) !== query.timeSlot) {
      return false;
    }
    if (query.firstWindow !== 'ALL' && r.firstWindow !== query.firstWindow) {
      return false;
    }
    if (query.side !== 'ALL' && r.side !== query.side) {
      return false;
    }
    if (query.rvolBand !== 'ALL') {
      if (r.entryRvol === null) return false;
      if (query.rvolBand === 'GE_2_5' && r.entryRvol < 2.5) return false;
      if (query.rvolBand === '1_5_TO_2_5' && (r.entryRvol < 1.5 || r.entryRvol >= 2.5)) {
        return false;
      }
      if (query.rvolBand === 'LT_1_5' && r.entryRvol >= 1.5) return false;
    }
    if (query.levelGuy !== 'ALL') {
      const valid = r.entryLevelGuyValid ?? r.levelGuyValid;
      if (query.levelGuy === 'VALID' && !valid) return false;
      if (query.levelGuy === 'THIN' && valid) return false;
    }
    if (query.tier !== 'ALL' && r.tier !== query.tier) {
      return false;
    }
    return true;
  });

  const sortedMatches = [...matches].sort(
    (a, b) => getEntryPnlValue(b, mode) - getEntryPnlValue(a, mode)
  );
  const stats = computeBucketStats('custom', 'Selected Conditions', sortedMatches, mode);
  return { matches: sortedMatches, stats };
}
