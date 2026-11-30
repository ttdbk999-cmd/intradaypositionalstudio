import type { BreakoutAlert, StockAnalyticsRow } from '../types/market.js';

function escapeCsv(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildGapboardCsvText(rows: StockAnalyticsRow[]): string {
  const headers = [
    'rank_global',
    'priority',
    'symbol',
    'tier',
    'sector',
    'side',
    'y_side',
    'pinch_hold',
    'cash_open',
    'cash_ltp',
    'gap_pct',
    'live_change_pct',
    'cash_shares',
    'rvol_tm20',
    'rvol_raw200',
    'vol60_burst',
    'rvol_trend',
    'rvol_accel_5m',
    'rvol_rising_bars',
    'late_start_surge',
    'oi_total',
    'oi_change_1d_pct',
    'oi_change_5d_pct',
    'delivery_pct',
    'delivery_5d_avg_pct',
    'atr_pct',
    'room_status',
    'room_alert_stage',
    'target_source',
    'cash_target',
    'cleared_level_price',
    'next_cash_target',
    'initial_room_points',
    'initial_room_pct',
    'live_room_points',
    'live_room_pct',
    'atm_strike',
    'option_symbol',
    'option_ltp',
    'option_1lot_value_inr',
    'option_bid',
    'option_ask',
    'spread_bps',
    'lot_size',
    'hypothetical_pnl_ltp',
    'hypothetical_pnl_ask_to_bid',
    'milestone_2000_ltp',
    'milestone_3000_ltp',
    'milestone_4000_ltp',
    'rsi_5m',
    'rsi_15m',
    'rsi_1h',
    'rsi_1d',
    'rsi_1w',
    'rsi_10c_gt70_max',
    'positional_breakout',
    'positional_confirmed',
    'primary_ma_pair',
    'primary_ma_signal',
    'breakout_score',
  ];

  const lines = [headers.join(',')];
  for (const r of rows) {
    const vals = [
      r.rankGlobal ?? '',
      r.priority,
      r.symbol,
      r.tier,
      r.sector,
      r.side,
      r.ySide,
      r.pinchHold,
      r.openPrice,
      r.ltp,
      r.gapPct,
      r.liveChangePct,
      r.cashShares,
      r.rvolTm20 ?? 'N/A',
      r.rvolRaw200 ?? 'N/A',
      r.vol60Burst,
      r.rvolTrend,
      r.rvolAcceleration,
      r.rvolRisingBars,
      r.lateStartSurge,
      r.oiTotal ?? '',
      r.oiChange1dPct ?? '',
      r.oiChange5dPct ?? '',
      r.deliveryPct ?? '',
      r.delivery5dAvgPct ?? '',
      r.atrPct,
      r.roomStatus,
      r.roomAlertStage,
      r.targetSource ?? '',
      r.cashTarget ?? '',
      r.clearedLevelPrice ?? '',
      r.nextCashTarget ?? '',
      r.initialRoomPoints ?? '',
      r.initialRoomPct ?? '',
      r.liveRoomPoints ?? '',
      r.liveRoomPct ?? '',
      r.option.strike,
      r.option.optionSymbol,
      r.option.ltp,
      r.option.lotValue ?? Math.round(r.option.ltp * r.lotSize),
      r.option.bid,
      r.option.ask,
      r.option.spreadBps,
      r.lotSize,
      r.option.hypotheticalPnlLtp,
      r.option.hypotheticalPnlAskToBid,
      r.option.milestone2kLtp,
      r.option.milestone3kLtp,
      r.option.milestone4kLtp,
      r.mtfRsi['5m'].rsi14,
      r.mtfRsi['15m'].rsi14,
      r.mtfRsi['1h'].rsi14,
      r.mtfRsi['1D'].rsi14,
      r.mtfRsi['1W'].rsi14,
      r.maxRsi10CandlesGt70,
      r.positionalBreakoutType,
      r.positionalBreakoutConfirmed,
      r.primaryMaSignal.pair,
      r.primaryMaSignal.type,
      r.breakoutScore,
    ];
    lines.push(vals.map(escapeCsv).join(','));
  }

  return lines.join('\n');
}

export function exportGapboardCsv(rows: StockAnalyticsRow[], filenamePrefix = 'VPS_GAPBOARD_LEVEL_GUY') {
  const csvText = buildGapboardCsvText(rows);
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const day = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `${filenamePrefix}_${day}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildAlertsCsvText(alerts: BreakoutAlert[]): string {
  const headers = [
    'timestamp_ist',
    'symbol',
    'side',
    'priority',
    'category',
    'headline',
    'gap_pct',
    'cash_shares',
    'rvol_tm20',
    'mtf_rsi_confluence',
    'ma_crossover',
    'room_points',
    'option_symbol',
    'option_ltp',
    'score',
  ];
  const lines = [headers.join(',')];
  for (const a of alerts) {
    lines.push(
      [
        a.timestampIst,
        a.symbol,
        a.side,
        a.priority,
        a.category,
        a.headline,
        a.gapPct,
        a.cashShares,
        a.rvolTm20 ?? 'N/A',
        a.mtfRsiConfluence,
        a.maCrossLabel,
        a.roomPoints ?? '',
        a.optionSymbol,
        a.optionLtp,
        a.score,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function exportAlertsCsv(alerts: BreakoutAlert[]) {
  const csvText = buildAlertsCsvText(alerts);
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `BREAKOUT_ALERTS_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
