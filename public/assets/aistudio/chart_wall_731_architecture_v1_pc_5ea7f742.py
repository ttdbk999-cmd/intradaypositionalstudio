"""PC v7.31: architecture v1.0 numeric Gapboard leaderboard and option wall.

Windows 1-3 show the v5.82 Gapboard CORE activity order (10 CE + 10 PE),
with eight best RVOL OR cash-share leaders occupying Windows 1-2.
Window 4 independently uses the eight best remaining gapboard ROOM candidates.
BLACK LEVEL GUY? badges are drawn on any matching chart, without duplicates.
Every guess and option-LTP target snapshot is saved to an append-only PC CSV.
Stale Chrome Runtime sessions are invalidated and automatically reattached.
"""

import argparse
import csv
import json
import math
import os
import queue
import subprocess
import threading
import time
from datetime import datetime

import chart_wall_725_pc_record as old
from level_guy_activity_v1 import (FIELDS as ACTIVITY_FIELDS, csv_row as activity_csv_row,
                                   activity_headline)


VERSION = "v7.31.2 ARCHITECTURE_V1 GAPBOARD FIRST (IDLE-ONLY SLEEP GUARD; 4+4+4+8 OPTION 15m; MANUAL ONLY)"
SIZES = {1: 4, 2: 4, 3: 4, 4: 8}
BLACK = "#000000"


def core_global_rank_boxes(boxes, n=16):
    """Keep the activity order already computed by the observation feed.

    Old v7.25 re-ranked these same boxes, hard-demoting high-RVOL stocks
    below 75,000 shares.  That contradicted the agreed RVOL OR shares rule.
    No order eligibility is inferred from being visible on a chart.
    """
    selected, seen = [], set()
    for box in boxes or []:
        if not isinstance(box, dict) or box.get("side") not in ("CE", "PE"):
            continue
        symbol = box.get("sym")
        if not symbol or not box.get("oc"):
            continue
        key = (symbol, box["side"])
        if key in seen:
            continue
        selected.append(box)
        seen.add(key)
        if len(selected) >= n:
            break
    return selected


# The feed v5.82 has already ranked exactly ten CE plus ten PE CORE stocks.
# Keep that order both on screen and in the original PC_RANKING CSV recorder.
old.global_rank_boxes = core_global_rank_boxes
PC_FIELDS = (
    "pc_time_ist", "event", "stock", "side", "gap_rank", "window", "pane",
    "first_feed_guess_time_ist", "cash_open", "cash_now", "cash_target", "initial_room_points",
    "initial_room_pct", "remaining_room_points", "remaining_room_pct",
    "option_symbol", "option_ltp_now", "option_quote_time",
    "first_option_symbol", "first_option_ltp", "first_option_quote_age_s",
    "touch_option_ltp", "touch_option_quote_age_s",
    "premium_change", "premium_change_pct", "lot_size",
    "hypothetical_one_lot_pnl", "premium_for_2000_per_lot",
    "premium_for_3000_per_lot", "premium_for_4000_per_lot",
    "reached_2000_per_lot", "reached_3000_per_lot", "reached_4000_per_lot",
    "touch_time_ist", "estimate_status", "note", "priority", "target_level_source",
    "dark_target_cash", "light_target_cash", "rvol_tm20_hint", "rvol_raw200_hint",
    "premium_milestones_seen", "first_option_quote_time", "option_bid_now", "option_ask_now",
    "first_option_ask", "touch_option_bid", "gross_ask_to_bid_per_lot",
)


def candidate_key(c):
    return (c.get("sym"), c.get("side"))


def pc_ist_stamp(pattern="%Y-%m-%d %H:%M:%S"):
    return time.strftime(pattern, time.gmtime(time.time() + 19800))


class PCActivityRecorder:
    """PC evidence matches the full VPS shortlist, including unchartable rows."""

    def __init__(self, folder):
        self.folder = folder
        self.path = ""
        self.day = ""
        self.last_minute = None
        self.seen = set()

    def observe(self, rows):
        if not rows:
            return
        day = pc_ist_stamp("%d%b%Y")
        minute = int(time.time() // 60)
        if self.day != day:
            self.day, self.last_minute, self.seen = day, None, set()
            self.path = os.path.join(self.folder, "PC_GAPBOARD_TOP20_%s.csv" % day)
            if os.path.isfile(self.path):
                try:
                    with open(self.path, newline="", encoding="utf-8") as saved:
                        for rec in csv.DictReader(saved):
                            self.seen.add((rec.get("stock"), rec.get("side")))
                except (OSError, csv.Error):
                    pass
        minute_changed = minute != self.last_minute
        self.last_minute = minute
        entries, fresh = [], []
        for r in rows:
            key = r.get("sym"), r.get("side")
            if key not in self.seen:
                self.seen.add(key)
                entries.append(activity_csv_row(r, "FIRST_ON_PC", time.time()))
                fresh.append(r)
            if minute_changed:
                entries.append(activity_csv_row(r, "MINUTE_STATUS", time.time()))
        if entries:
            with open(self.path, "a", newline="", encoding="utf-8") as f:
                writer = csv.DictWriter(f, fieldnames=ACTIVITY_FIELDS)
                if f.tell() == 0:
                    writer.writeheader()
                writer.writerows(entries)
        if fresh:
            activity_headline(rows, printer=lambda x: old.log.info("%s", x))


def valid_pc_first_record(stamp):
    """Ignore prior special-session pre-open observations on CSV reload."""
    if not stamp:
        return False
    if not stamp.startswith("2026-11-08"):
        return True
    try:
        dt = datetime.strptime(stamp, "%Y-%m-%d %H:%M:%S")
        return dt.hour * 3600 + dt.minute * 60 + dt.second >= 14 * 3600 + 20 * 60
    except ValueError:
        return False


def selected_room_candidates(rows, shown, limit=8):
    """Core gapboard top-10 each side first; reserves fill genuinely empty panes."""
    shown_stock_names = {key[0] for key in shown}
    eligible = [r for r in (rows or []) if r.get("status") == "ROOM_AVAILABLE"
                and (r.get("room") or 0) > 0 and r.get("sym") not in shown_stock_names
                and (r.get("option") or {}).get("ts")]
    eligible.sort(key=lambda r: (0 if r.get("priority") == "CORE" else 1,
                                 -float(r.get("room_pct") or 0),
                                 int(r.get("rank") or 999), r.get("sym") or ""))
    seen, out = set(), []
    for r in eligible:
        if candidate_key(r) not in seen:
            out.append(r)
            seen.add(candidate_key(r))
        if len(out) >= limit:
            break
    return out


class GuessRecorder:
    """Write-once evidence of first guesses, black markers, and target touches."""

    def __init__(self, folder):
        self.folder = folder
        self.day = ""
        self.seen = set()
        self.last_location = {}
        self.seen_money = {}
        self.voice_seen = set()
        self.path = ""

    def _ensure(self):
        day = pc_ist_stamp("%d%b%Y")
        if self.day != day:
            self.day, self.seen, self.last_location, self.seen_money, self.voice_seen = day, set(), {}, {}, set()
            self.path = os.path.join(self.folder, "PC_LEVEL_GUY_FINAL_%s.csv" % day)
            if os.path.isfile(self.path):
                try:
                    with open(self.path, newline="", encoding="utf-8") as saved:
                        for row in csv.DictReader(saved):
                            if not valid_pc_first_record(row.get("pc_time_ist")):
                                continue
                            key = (row.get("stock"), row.get("side"))
                            if row.get("event") in ("FIRST_ROOM_GUESS_PC_SEEN", "FEED_GUESS_BACKFILLED_AFTER_TARGET"):
                                self.seen.add(key)
                            elif row.get("event") == "TARGET_TOUCHED":
                                self.seen.add(("touch", key))
                            elif row.get("event") == "MONEY_MILESTONE_OBSERVED":
                                self.seen_money.setdefault(key, set()).update(
                                    (row.get("premium_milestones_seen") or "").split(","))
                            elif row.get("event") == "VOICE_MANUAL_OPPORTUNITY":
                                self.voice_seen.add(key)
                except (OSError, csv.Error) as exc:
                    old.log.info("PC LEVEL GUY existing-record check: %s", exc)
        if not os.path.exists(self.path):
            with open(self.path, "a", newline="", encoding="utf-8") as f:
                writer = csv.DictWriter(f, fieldnames=PC_FIELDS)
                if f.tell() == 0:
                    writer.writeheader()

    @staticmethod
    def _estimate(item):
        start = item.get("first_option") or {}
        end = item.get("touch_option") or {}
        same = bool(start.get("ts") and start.get("ts") == end.get("ts"))
        try:
            if any((quote.get("age_s") is None and not quote.get("at")) or
                   (quote.get("age_s") is not None and float(quote["age_s"]) > 10)
                   for quote in (start, end)):
                return "", "", "", "STALE_OR_UNKNOWN_OPTION_QUOTE_TIME"
            p0, p1 = float(start["p"]), float(end["p"])
            if not same or p0 <= 0 or p1 <= 0:
                return "", "", "", "MISSING_OR_DIFFERENT_OPTION"
            diff = round(p1 - p0, 2)
            one_lot = round(diff * int(item["lot"]), 2) if item.get("lot") else ""
            return diff, round(100 * diff / p0, 2), one_lot, "LTP_ONLY_UNVERIFIED_QUOTE_TIME"
        except (TypeError, KeyError, ValueError):
            return "", "", "", "MISSING_OPTION_QUOTE"

    def record(self, event, item, window="", pane="", note=""):
        self._ensure()
        diff, pct, lot_pnl, quality = self._estimate(item)
        first, touch, opt = item.get("first_option") or {}, item.get("touch_option") or {}, item.get("option") or {}
        lot = item.get("lot")
        try:
            lotsize = int(lot)
            first_premium = float(first["p"])
            quote_age = first.get("age_s")
            # A first quote is an immutable historical websocket event, so its
            # age relative to the *current* PC clock is intentionally None.
            # Require its recorded receive timestamp; do not blank the
            # Rs2k/3k/4k reference premiums merely because age_s is None.
            if (lotsize <= 0 or not math.isfinite(first_premium)
                    or first_premium <= 0 or not first.get("at")
                    or (quote_age is not None and not 0 <= float(quote_age) <= 10)):
                raise ValueError("Invalid lot or initial premium")
            targets = [round(first_premium + cash / lotsize, 2) for cash in (2000, 3000, 4000)]
        except (ValueError, TypeError, KeyError):
            targets = ["", "", ""]
        hits = [("YES" if lot_pnl >= cash else "NO") if isinstance(lot_pnl, (int, float)) else "UNKNOWN"
                for cash in (2000, 3000, 4000)]
        exec_pnl = ""
        try:
            if first.get("ask") and touch.get("bid") and lot:
                exec_pnl = round((float(touch["bid"]) - float(first["ask"])) * int(lot), 2)
        except (TypeError, ValueError):
            pass
        row = {
            "pc_time_ist": pc_ist_stamp(),
            "event": event, "stock": item.get("sym"), "side": item.get("side"),
            "gap_rank": item.get("rank"), "window": window, "pane": pane,
            "first_feed_guess_time_ist": item.get("first_time"),
            "cash_open": item.get("open"), "cash_now": item.get("p"),
            "cash_target": item.get("target"), "initial_room_points": item.get("initial_room"),
            "initial_room_pct": item.get("initial_pct"), "remaining_room_points": item.get("room"),
            "remaining_room_pct": item.get("room_pct"), "option_symbol": opt.get("ts"),
            "option_ltp_now": opt.get("p"), "option_quote_time": opt.get("at"),
            "first_option_symbol": first.get("ts"), "first_option_ltp": first.get("p"),
            "first_option_quote_age_s": first.get("age_s"),
            "touch_option_ltp": touch.get("p"),
            "touch_option_quote_age_s": touch.get("age_s"), "premium_change": diff,
            "premium_change_pct": pct, "lot_size": item.get("lot"),
            "hypothetical_one_lot_pnl": lot_pnl, "touch_time_ist": item.get("touch_time"),
            "premium_for_2000_per_lot": targets[0], "premium_for_3000_per_lot": targets[1],
            "premium_for_4000_per_lot": targets[2],
            "reached_2000_per_lot": hits[0], "reached_3000_per_lot": hits[1],
            "reached_4000_per_lot": hits[2],
            "estimate_status": quality,
            "note": note or "Observation only. Not the trader's realized P&L or fill price.",
            "priority": item.get("priority"), "target_level_source": item.get("target_source"),
            "dark_target_cash": item.get("dark_target"), "light_target_cash": item.get("light_target"),
            "rvol_tm20_hint": item.get("tm_rvol"), "rvol_raw200_hint": item.get("raw_rvol"),
            "premium_milestones_seen": ",".join(item.get("money_events") or []),
            "first_option_quote_time": first.get("at"), "option_bid_now": opt.get("bid"),
            "option_ask_now": opt.get("ask"), "first_option_ask": first.get("ask"),
            "touch_option_bid": touch.get("bid"), "gross_ask_to_bid_per_lot": exec_pnl,
        }
        with open(self.path, "a", newline="", encoding="utf-8") as f:
            csv.DictWriter(f, fieldnames=PC_FIELDS).writerow(row)

    def capture(self, candidates, wins):
        lookup = {candidate_key(c): c for c in candidates or []
                  if c.get("target") is not None and c.get("status") != "MISSED_AT_FIRST_OBSERVATION"}
        for key, c in lookup.items():
            if key not in self.seen:
                self.seen.add(key)
                first_event = ("FEED_GUESS_BACKFILLED_AFTER_TARGET" if c.get("status") == "TARGET_TOUCHED"
                               else "FIRST_ROOM_GUESS_PC_SEEN")
                self.record(first_event, c)
                old.log.info("LEVEL GUY? FIRST %s %s open %.2f target %s room %s",
                             key[0], key[1], c.get("open") or 0, c.get("target"), c.get("initial_room"))
            if c.get("status") == "TARGET_TOUCHED" and ("touch", key) not in self.seen:
                self.seen.add(("touch", key))
                self.record("TARGET_TOUCHED", c, note="Option quote at first recorded cash target touch; hypothetical LTP result only")
                old.log.info("LEVEL GUY? TARGET %s %s %s at %s; option %s -> %s",
                             key[0], key[1], c.get("target"), c.get("touch_time"),
                             (c.get("first_option") or {}).get("p"), (c.get("touch_option") or {}).get("p"))
            now_money = set(c.get("money_events") or [])
            fresh_money = now_money - self.seen_money.setdefault(key, set())
            if fresh_money:
                self.seen_money[key].update(fresh_money)
                self.record("MONEY_MILESTONE_OBSERVED", c,
                            note="First reached times live in VPS_LEVEL_GUY_FINAL CSV, not inferred here")
        for w in wins:
            for p, stock in enumerate(w.stock):
                if not stock or not w.cur[p] or w.cur[p] != w.want[p]:
                    continue
                key = (stock, w.side[p])
                if key not in lookup:
                    continue
                spot = (w.num, p + 1)
                if self.last_location.get(key) != spot:
                    self.last_location[key] = spot
                    self.record("BLACK_MARK_SHOWN", lookup[key], *spot,
                                note="LEVEL GUY? black frame on direct 15-minute option chart")


def manual_voice_payload(item):
    """Only fresh, first-level, actionable-to-observe cash/option quotes.

    Never reinterpret a level as a guaranteed fill or order instruction.
    The option ASK is what a manual buyer would currently have to check.
    """
    if item.get("priority") != "CORE" or item.get("status") != "ROOM_AVAILABLE":
        return None
    stock, side = str(item.get("sym") or "").upper(), item.get("side")
    option = item.get("option") or {}
    contract = str(option.get("ts") or "").upper()
    if not stock or side not in ("CE", "PE") or not contract.startswith(stock) or not contract.endswith(side):
        return None
    try:
        ask, strike = float(option["ask"]), float(option["k"])
        age = float(option["age_s"])
        target, cash, room = float(item["target"]), float(item["p"]), float(item["room"])
        if (not all(map(math.isfinite, (ask, strike, age, target, cash, room)))
                or ask <= 0 or strike <= 0 or target <= 0 or cash <= 0
                or age < 0 or age > 3.0 or room <= 0):
            return None
        # Target is a destination, never a level already crossed. No next-level chase.
        if (side == "CE" and not cash < target) or (side == "PE" and not cash > target):
            return None
    except (KeyError, TypeError, ValueError):
        return None
    return dict(stock=stock, side=side, contract=contract,
                ask=ask, strike=strike, target=target, cash=cash, room=room)


def windows_say(text_to_speak):
    """System.Speech is built into Windows; stdin avoids PowerShell injection.

    This runs in a daemon thread, never on the chart/feed polling path.
    """
    if os.name != "nt":
        raise RuntimeError("Spoken alerts require the Windows PC")
    script = ("Add-Type -AssemblyName System.Speech; "
              "$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
              "$voice.Rate = 3; "
              "$voice.Speak([Console]::In.ReadToEnd())")
    result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
                            input=text_to_speak, text=True, stdout=subprocess.DEVNULL,
                            stderr=subprocess.PIPE, timeout=25, check=False)
    if result.returncode:
        raise RuntimeError("Windows speaker failed (%s): %s" % (result.returncode, result.stderr[:150]))


class VoiceAlerts:
    """One audible FIRST-room candidate per stock/side/day; no order APIs."""

    def __init__(self, speaker=None, enabled=None, cooldown=5.0):
        if enabled is None:
            enabled = os.name == "nt" and os.getenv("LEVEL_GUY_VOICE", "1").strip().lower() not in (
                "0", "off", "false", "no")
        self.enabled = enabled
        self.speaker = speaker or windows_say
        self.cooldown = cooldown
        self.busy = False
        self.last_time = -1e9
        self.pending = set()

    @staticmethod
    def _seat(wins, key, option):
        try:
            expected = set(s.upper() for s in old.tv_alts(
                {"k": option["k"], "e": option["e"]}, key[0], key[1]))
        except (KeyError, ValueError, TypeError):
            return None
        if not expected:
            return None
        for w in wins:
            for p, stock in enumerate(w.stock):
                # W1-W3 can rotate ATM contracts independently of the
                # frozen LEVEL GUY option. Never announce a mismatched pane.
                if ((stock, w.side[p]) == key and w.want[p]
                        and str(w.want[p]).upper() in expected):
                    return w.num, p + 1
        return None

    def _speak(self, words):
        try:
            self.speaker(words)
        except Exception as exc:
            old.log.warning("LEVEL GUY PC SPEAKER ERROR: %s (check Windows audio)", exc)
        finally:
            self.busy = False

    def maybe_alert(self, candidates, wins, recorder):
        if not self.enabled or self.busy or time.monotonic() - self.last_time < self.cooldown:
            return False
        recorder._ensure()  # Restore alert keys from disk after a PC restart.
        ordered = sorted(candidates or [], key=lambda c: (int(c.get("rank") or 999), c.get("sym") or ""))
        for item in ordered:
            payload = manual_voice_payload(item)
            if not payload:
                continue
            key = (payload["stock"], payload["side"])
            if key in recorder.voice_seen or key in self.pending:
                continue
            seat = self._seat(wins, key, item.get("option") or {})
            if seat is None:
                continue  # Audible candidates must be assigned to a visible option chart.
            window, pane = seat
            stock_spoken = " ".join(payload["stock"]) if len(payload["stock"]) <= 4 else payload["stock"]
            direction_spoken = "call" if payload["side"] == "CE" else "put"
            words = ("Level Guy. Manual buy opportunity. %s. %s option. Strike %.0f. "
                     "Current ask %.2f rupees. Cash target %.2f. "
                     "Room %.2f points. Window %s, chart %s. Check the price before buying." %
                     (stock_spoken, direction_spoken, payload["strike"], payload["ask"],
                      payload["target"], payload["room"], window, pane))
            # Record BEFORE playback so restarts cannot produce repeated announcements.
            recorder.record("VOICE_MANUAL_OPPORTUNITY", item, window, pane,
                            note="PC voice requested: %s. ASK live at record time; NOT a fill or placed order." % words)
            recorder.voice_seen.add(key)
            self.pending.add(key)
            self.last_time = time.monotonic()
            self.busy = True
            old.log.warning("VOICE MANUAL OPPORTUNITY: %s %s %s STRIKE %.0f ASK %.2f | CASH %.2f -> FIRST TARGET %.2f | ROOM %.2f | W%d.%d | NO ORDER",
                            payload["stock"], payload["side"], payload["contract"], payload["strike"],
                            payload["ask"], payload["cash"], payload["target"], payload["room"], window, pane)
            threading.Thread(target=self._speak, args=(words,), daemon=True,
                             name="level_guy_pc_voice").start()
            return True
        return False


def configure_room_window(w):
    """Extend only W4 to eight chart seats; W1-W3 remain the original four."""
    for name in ("want", "pinned", "stock", "side", "vol_ok", "key", "alts", "alt_i",
                 "set_at", "kind", "xat", "hot", "base_hot", "open_wrong", "qat", "checked"):
        value = getattr(w, name)
        n = 8 - len(value)
        if n:
            value.extend(([[] for _ in range(n)] if name == "alts" else
                          [False] * n if name in ("pinned", "vol_ok", "base_hot", "open_wrong", "checked") else
                          [0.0] * n if name in ("set_at", "xat", "qat") else
                          [0] * n if name == "alt_i" else [None] * n))
    w.cur = [None] * 8
    w.cur_st = [None] * 8
    w.marker_key = None
    w.marker_at = 0.0
    w.room_reorder_at = 0.0
    w.room_last_seen = {}
    w.room_cached = {}
    w.name = "W4 LEVEL GUY? eight OPTIONS"
    return w


def room_seat(item):
    opt = item.get("option") or {}
    alts = old.tv_alts({"k": opt.get("k"), "e": opt.get("e")}, item["sym"], item["side"])
    if not alts:
        return None
    return {"tv": alts[0], "alts": alts, "stock": item["sym"],
            "side": item["side"], "hot": False, "base_hot": False,
            "open_wrong": False, "vol_ok": True}


def assign_room_window(w, room_rows, visible_elsewhere):
    """Preserve each live first-room seat despite harmless ranking changes.

    Only target touch, loss of room, movement to W1--W3 or 5 minutes
    without any observation can free a pane. First candidate wins the seat.
    """
    now = time.monotonic()
    outside = {v[0] for v in visible_elsewhere}
    observed = {candidate_key(c): c for c in room_rows or []}
    for key, item in observed.items():
        w.room_last_seen[key] = now
        w.room_cached[key] = item
    # The candidate is *frozen* while the room still exists. Dropping from
    # top-eight ranking is not evidence that the target opportunity vanished.
    for p in range(8):
        if w.pinned[p]:
            continue
        key = (w.stock[p], w.side[p])
        if not w.stock[p]:
            continue
        last = observed.get(key) or {}
        just_touched = (last.get("status") == "TARGET_TOUCHED" and last.get("touch_epoch")
                        and 0 <= time.time() + 19800 - last["touch_epoch"] <= 8)
        if just_touched and key[0] not in outside:
            continue  # let the user see the BLACK TARGET TOUCHED label for eight seconds
        invalid = bool(last and (last.get("status") != "ROOM_AVAILABLE" or
                                 (last.get("room") or 0) <= 0))
        timed_out = now - w.room_last_seen.get(key, now) > 300
        if key[0] in outside or invalid or timed_out:
            reason = "moved to W1-W3" if key[0] in outside else "target/room ended" if invalid else "stale >5m"
            old.log.info("W4.%d LEVEL GUY? removed %s (%s)", p + 1, w.stock[p], reason)
            # Leave the last OPTION on the screen until another candidate is
            # available.  Do not replace it with the legacy NSE:NIFTY stock
            # placeholder; clear its LEVEL GUY badge instead.
            old._clear_pane(w, p)
            w.want[p] = None
            w.room_cached.pop(key, None)
            w.room_last_seen.pop(key, None)
    existing = {(w.stock[p], w.side[p]) for p in range(8) if w.stock[p]}
    wanted = selected_room_candidates(room_rows, visible_elsewhere | existing, 8)
    for c in wanted:
        key = candidate_key(c)
        if key in existing:
            continue
        st = room_seat(c)
        if st is None:
            continue
        free = next((p for p in range(8) if not w.stock[p] and not w.pinned[p]), None)
        if free is None:
            break
        old._put(w, free, st, kind="level_guy")
        existing.add(key)
        w.room_cached[key] = c
        w.room_last_seen[key] = now
        old.log.info("W4.%d LEVEL GUY? %s %s -> CASH target %.2f, initial room %.2f (%.2f%%)",
                     free + 1, c["sym"], c["side"], c["target"], c["initial_room"], c["initial_pct"])


def sync_room_window(wall, w):
    """Separate eight-pane path; never changes the old 4-pane grid constants."""
    try:
        if w.target is None:
            if time.time() - old._LAST_OPEN[0] < old.GRID_OPEN_GAP_SEC:
                return
            old._LAST_OPEN[0] = time.time()
            # An existing saved TradingView option layout stays intact before
            # first ranking.  No underlying-stock placeholder is requested.
            old.grid_open(wall, w, next((v for v in w.want if v), None))
            w.cur, w.cur_st = [None] * 8, [None] * 8
        if not w.ready:
            n = old._js(wall, w, old.JS_READY)
            if not isinstance(n, int) or n <= 0:
                return
            if n != 8:
                if time.time() - w.opened > old.GRID_READY_SEC:
                    old.log.warning("W4 TradingView only has %s panes, needs an 8-chart layout/Premium or higher", n)
                old._js(wall, w, old.JS_LAYOUT.replace("__L__", "8"))
                return
            w.ready, w.panes, w.phys = True, 8, 8
            old.log.info("W4 ready: 8 direct OPTION panes; enforcing 15-minute intervals")
            for i in range(8):
                old._js(wall, w, old.JS_RES.replace("__I__", str(i)).replace("__S__", '"15"'))
        for i in range(8):
            target = w.want[i]
            if target and target != w.cur[i]:
                if time.time() - old._LAST_SET[0] < old.GRID_SET_GAP_SEC:
                    break
                old._LAST_SET[0] = time.time()
                success = old._js(wall, w, old.JS_SET.replace("__I__", str(i)).replace("__S__", json.dumps(target)))
                if success == 1:
                    w.cur[i], w.set_at[i] = target, time.time()
                    old.log.info("W4.%d OPTION 15m -> %s", i + 1, target)
                else:
                    old.log.info("W4.%d could not set %s (%s)", i + 1, target, success)
    except Exception as exc:
        old.log.info("W4 eight-chart problem (%s); will reconnect", exc)
        invalidate_chart_window(w)


def invalidate_chart_window(w):
    """Discard stale CDP target/session but retain pinned + ranked OPTION seats."""
    w.reset()
    count = SIZES[w.num]
    w.cur, w.cur_st = [None] * count, [None] * count
    w.marker_key, w.marker_at = None, 0.0


class PCSleepGuard:
    """Detect a long stall or wake from system sleep without losing seats."""

    def __init__(self, max_gap=15.0, skew_gap=8.0):
        self.max_gap, self.skew_gap = float(max_gap), float(skew_gap)
        self.reset()

    def reset(self, now_wall=None, now_mono=None):
        """Start measuring from the end of the previous completed pass."""
        self.last_wall = time.time() if now_wall is None else now_wall
        self.last_mono = time.monotonic() if now_mono is None else now_mono

    def check(self, now_wall=None, now_mono=None):
        now_wall = time.time() if now_wall is None else now_wall
        now_mono = time.monotonic() if now_mono is None else now_mono
        elapsed_wall = now_wall - self.last_wall
        elapsed_mono = now_mono - self.last_mono
        self.last_wall, self.last_mono = now_wall, now_mono
        if (elapsed_wall > self.max_gap or
                abs(elapsed_wall - elapsed_mono) > self.skew_gap):
            return max(elapsed_wall, elapsed_mono)
        return None


def prevent_pc_sleep():
    """Windows process-scoped sleep inhibition while the chart wall runs.

    This does not alter the user's system power-plan configuration and cannot
    prevent explicit user sleep, lid-close policy or power interruptions.
    """
    if os.name != "nt":
        return False
    try:
        import ctypes
        # ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
        state = ctypes.windll.kernel32.SetThreadExecutionState(0x80000003)
        if not state:
            raise OSError("Windows declined sleep-inhibition request")
        return True
    except (AttributeError, OSError) as exc:
        old.log.warning("PC sleep protection unavailable: %s", exc)
        return False


def install_cdp_recovery(cdp, wins):
    """When Chrome reopens, *every* attached Runtime session is invalid."""
    original_heal = cdp.heal

    def heal_and_invalidate(reason):
        try:
            return original_heal(reason)
        finally:
            for w in wins:
                invalidate_chart_window(w)
            old.log.warning("CHROME LINK RECOVERING: all four stale chart sessions invalidated; retaining seat assignments")

    cdp.heal = heal_and_invalidate


JS_BLACK = """(()=>{
  document.querySelectorAll('[id^="cw_lg_"]').forEach(e=>e.remove());
  const panes=[...document.querySelectorAll('.chart-container')].filter(e=>e.getBoundingClientRect().width>100);
  if(panes.length<__N__)return -1;
  for(const item of __DATA__){
    const r=panes[item.p].getBoundingClientRect();
    const el=document.createElement('div');el.id='cw_lg_'+item.p;
    el.style.cssText='position:fixed;left:'+r.left+'px;top:'+r.top+'px;width:'+r.width+'px;height:'+r.height+'px;z-index:2147483500;pointer-events:none;box-sizing:border-box;'+(item.idle?'background:rgba(30,30,30,.80);border:5px solid #777;':'border:7px solid #000;box-shadow:inset 0 0 0 2px #fff,0 0 0 1px #fff;');
    const badge=document.createElement('div');
    badge.textContent=item.idle?'IDLE - NO ACTIVE LEVEL GUY CANDIDATE':item.stock+' '+item.side+' '+item.strike+' | ASK '+item.ask+' | CASH TARGET '+item.target+' | ROOM '+item.room+'%'+(item.stale?' | STALE FEED':'')+(item.mismatch?' | CHART CONTRACT CHANGED':'')+(item.done?' | TARGET TOUCHED':'');
    badge.style.cssText='position:absolute;top:0;left:0;background:'+(item.idle?'#555':'#000')+';color:#fff;font:bold 11px Arial,sans-serif;padding:3px 5px;max-width:98%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    el.appendChild(badge);document.body.appendChild(el);
  }
  return __DATA__.length;
})()"""


def black_markers(wall, w, candidates):
    if not w.ready:
        return
    lookup = {candidate_key(c): c for c in candidates or []}
    data = []
    for p, stock in enumerate(w.stock):
        if not stock or not w.cur[p] or w.cur[p] != w.want[p]:
            continue
        c = lookup.get((stock, w.side[p]))
        stale = False
        if c is None and w.num == 4:
            c = getattr(w, "room_cached", {}).get((stock, w.side[p]))
            stale = c is not None
        # Keep W1-W3's priority marker exclusive to CORE; W4 is specifically
        # our ROOM study, so RESERVE candidates there must also get BLACK.
        if (not c or c.get("target") is None
                or (w.num != 4 and c.get("priority") != "CORE")):
            continue
        frozen = str((c.get("option") or {}).get("ts") or "").upper()
        shown_option = str(w.cur[p] or "").upper()
        # W1-W3's old ranking can rotate their live ATM option.  In that case
        # the room study stays attached to the FROZEN original symbol and the
        # badge warns that the visual TradingView option changed.
        option = c.get("option") or {}
        try:
            allowed = {alt.upper() for alt in old.tv_alts(
                {"k": option.get("k"), "e": option.get("e")}, stock, w.side[p])}
        except (ValueError, TypeError):
            allowed = set()
        mismatch = bool(frozen and shown_option not in allowed)
        try:
            quote_age = float(option.get("age_s"))
            live_ask = ("%.2f" % float(option["ask"]) if not stale and 0 <= quote_age <= 3
                        and float(option["ask"]) > 0 else "STALE")
        except (TypeError, ValueError, KeyError):
            live_ask = "UNKNOWN"
        data.append({"p": p, "side": c["side"], "priority": c.get("priority") or "?",
                     "stock": stock, "strike": option.get("k") or "?", "ask": live_ask,
                     "source": c.get("target_source") or "?",
                     "target": "%.2f" % c["target"],
                     "room": "%.2f" % max(0.0, float(c.get("room_pct") or 0)),
                     "stale": stale,
                     "mismatch": mismatch,
                     "done": c.get("status") == "TARGET_TOUCHED"})
    if w.num == 4:
        occupied = {item["p"] for item in data}
        data.extend({"p": p, "idle": True} for p in range(8) if p not in occupied)
    state = json.dumps(data, sort_keys=True)
    if state == getattr(w, "marker_key", None) and time.time() - getattr(w, "marker_at", 0) < 5:
        return
    try:
        old._js(wall, w, JS_BLACK.replace("__N__", str(w.panes)).replace("__DATA__", json.dumps(data)))
        w.marker_key, w.marker_at = state, time.time()
    except Exception as exc:
        if "session with given id not found" in str(exc).lower() or "no target with given id" in str(exc).lower():
            old.log.warning("%s session expired; rebuilding window with existing OPTION seats", w.name)
            invalidate_chart_window(w)
        else:
            old.log.info("%s black marker problem: %s", w.name, exc)


def commands_20(cmds, wins, wall):
    """Preserve manual chart pin/unpin/list controls for all twenty seats."""
    while not cmds.empty():
        line = cmds.get().split()
        if not line:
            continue
        if line[0].lower() == "list":
            seat = 0
            for w in wins:
                for p in range(SIZES[w.num]):
                    seat += 1
                    print("%2d W%d.%d %-36s %s" % (
                        seat, w.num, p + 1, w.cur[p] or w.want[p] or "-",
                        "[PINNED]" if w.pinned[p] else ""))
            continue
        if line[0].lower() == "close":
            for w in wins:
                if w.target:
                    try:
                        wall.cdp.call("Target.closeTarget", {"targetId": w.target})
                    except Exception as exc:
                        old.log.info("%s close failed: %s", w.name, exc)
                w.reset()
                w.cur, w.cur_st = [None] * SIZES[w.num], [None] * SIZES[w.num]
                w.want, w.pinned = [None] * SIZES[w.num], [False] * SIZES[w.num]
                w.stock, w.side, w.key = [None] * SIZES[w.num], [None] * SIZES[w.num], [None] * SIZES[w.num]
            old.log.info("All chart windows closed; automatic ranking will restart them")
            continue
        if len(line) == 2 and line[0].isdigit() and 1 <= int(line[0]) <= 20:
            n = int(line[0])
            w = wins[0] if n <= 4 else wins[1] if n <= 8 else wins[2] if n <= 12 else wins[3]
            p = (n - 1) % 4 if n <= 12 else n - 13
            if line[1].lower() == "auto":
                w.pinned[p] = False
                if w.num == 4:
                    old._clear_pane(w, p)
                    w.want[p] = None
                old.log.info("Seat %d returned to automatic selection", n)
            else:
                symbol = line[1].upper()
                w.want[p] = symbol if ":" in symbol else "NSE:" + symbol
                w.key[p], w.alts[p], w.alt_i[p], w.checked[p] = w.want[p], [w.want[p]], 0, True
                w.pinned[p] = True
                w.stock[p], w.side[p] = None, None
                old.log.info("Seat %d PINNED to direct option %s", n, w.want[p])
            continue
        print("Commands: <seat 1-20> <NSE:OPTION_SYMBOL>  |  <seat> auto  |  list  |  close")


def run(feed_url, feed_key, probe=False):
    old.LIVE_URL, old.LIVE_KEY = feed_url, feed_key
    old.WALL_VERSION = VERSION
    old.GRID_SIZE, old.GRID_WINDOWS, old.GRID_PAIR = 4, 4, False
    old.PER_SIDE[0] = 16
    old.INSTITUTIONAL_ONLY, old.INST_MODE = True, 3
    if probe:
        client = old.Live()
        d = client._fetch_raw()
        guess = d.get("lg") or []
        print("FEED %s: source CORE %s; chartable %s; LEVEL GUY guesses %d; ROOM ready %d" % (
            d.get("ver"), d.get("lg_activity_count", "UNKNOWN"),
            d.get("lg_chart_core_count", "UNKNOWN"), len(guess),
            sum(x.get("status") == "ROOM_AVAILABLE" for x in guess)))
        if d.get("lg_activity_policy") != "ARCH_V1_GAPBOARD_10CE_10PE_RVOL_OR_SHARES":
            print("WARNING: WRONG FEED. Start VPS v5.82; do not interpret old charts as architecture v1.")
        else:
            activity_headline(d.get("lg_activity") or [])
            print("VOLUME BASIS: %s | SESSION OPEN: %s" % (
                d.get("lg_volume_status"), d.get("lg_session_open")))
        if "lg" not in d:
            print("VPS feed has no LEVEL GUY data. Start v5.82 on the VPS first.")
        return
    old.disable_console_quickedit()
    old.CON[0] = old.install_console()
    old.setup_log()
    pc_rec = old.PCRankingRecorder()
    activity_rec = PCActivityRecorder(old.PC_RECORD_DIR)
    guesses = GuessRecorder(old.PC_RECORD_DIR)
    voice = VoiceAlerts()
    sleep_guard = PCSleepGuard()
    sleep_protected = prevent_pc_sleep()
    old.log.info("PC sleep guard: %s (unexpected stalls still trigger reattach)",
                 "ON" if sleep_protected else "NO WINDOWS INHIBITOR")
    mons = old.detect_monitors()
    wins = old.build_grid_wins(mons, 1)
    if len(wins) != 4:
        raise RuntimeError("Need all four PC windows for the 4+4+4+8 layout")
    configure_room_window(wins[3])
    for w in wins:
        lo = sum(SIZES.get(i, 0) for i in range(1, w.num)) + 1
        hi = lo + SIZES[w.num] - 1
        old.log.info("%s seats %d-%d: %d direct 15-minute OPTION charts", w.name, lo, hi, SIZES[w.num])
    wall = old.Wall(old.connect())
    install_cdp_recovery(wall.cdp, wins)
    # Never close other Chrome tabs on startup.  Some may belong to the user.
    # Only the explicit `close` command acts on this wall's known target IDs.
    old.log.info("Existing Chrome tabs preserved; opening new chart windows")
    old.log.info("STARTED %s | 4+4+4+8 | black labels + exact stock voice %s | 15m OPTIONS | NO ORDERS",
                 VERSION, "ON" if voice.enabled else "OFF")
    old.log.info("PC RECORDS: %s and PC_LEVEL_GUY_FINAL_*.csv", os.path.basename(pc_rec.path))
    old.WALL_BEAT[0] = time.time()
    threading.Thread(target=old.wall_watchdog, daemon=True, name="wall_watchdog").start()
    last_cross, warn = {}, set()
    cmds = queue.Queue()
    threading.Thread(target=old.console, args=(cmds,), daemon=True).start()
    print("Commands: <seat 1-20> <option symbol>  |  <seat> auto  |  list  |  close")
    live = old.Live()
    missing_notice = False
    while True:
        gap = sleep_guard.check()
        if gap is not None:
            # A sleeping/suspended machine cannot keep CDP Runtime sessions
            # fresh. Drop stale target/session handles without clearing the
            # selected OPTION seats or deleting any TradingView tabs.
            for window in wins:
                invalidate_chart_window(window)
            old.WALL_BEAT[0] = time.time()
            old.log.warning("PC resumed or loop stalled for %.1fs; reattaching OPTION charts; seats kept", gap)
        try:
            commands_20(cmds, wins, wall)
            seats, events, info = live.poll()
            # The entire CORE list is recorded, even if only some contracts
            # are chartable.  Activity must be visible before any chart work.
            activity_rec.observe(info.get("lg_activity") or [])
            # The first twelve chartable seats are in VPS v5.82 activity order.
            # RVOL can be unknown; cash-share leaders must still be visible.
            old.grid_apply(wins[:3], seats, 1, warn)
            room_rows = info.get("lg") or []
            if info.get("lg_activity_policy") != "ARCH_V1_GAPBOARD_10CE_10PE_RVOL_OR_SHARES" and not missing_notice:
                old.log.error("Wrong VPS feed: launch v5.82 ARCHITECTURE_V1. Older versions may leave W1/W2 empty")
                missing_notice = True
            # Only actual W1-W3 selections are excluded from W4.  The remaining
            # top-ten CE/PE candidates with room compete for eight seats.
            existing = {(w.stock[p], w.side[p]) for w in wins[:3] for p in range(4) if w.stock[p]}
            assign_room_window(wins[3], room_rows, existing)
            # Ask/target speech is independent from TradingView's load time.
            # Candidate must already be assigned to a specific option pane.
            voice.maybe_alert(room_rows, wins, guesses)
            for w in wins[:3]:
                old.grid_sync(wall, w)
            sync_room_window(wall, wins[3])
            for w in wins:
                black_markers(wall, w, room_rows)
            old.grid_events(wall, wins[:3], events, last_cross)
            pc_rec.capture(info, wins)
            guesses.capture(room_rows, wins)
            old.WALL_BEAT[0] = time.time()
        except (OSError, ValueError, old.LinkLost) as exc:
            old.log.warning("Wall/feed connection problem: %s; retrying without losing CSV history", exc)
        except Exception as exc:
            old.log.exception("Level Guy wall pass failed: %s", exc)
        # A normal TradingView open/sync can take >15s, especially for W4's
        # eight panes. Never count work time as system sleep: otherwise every
        # slow pass invalidates all four sessions and opens duplicate windows.
        # The existing 180s watchdog independently handles a truly hung pass.
        sleep_guard.reset()
        time.sleep(old.POLL_SEC)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", help="VPS live_feed address")
    parser.add_argument("--live-key", help="Existing VPS live_feed key")
    parser.add_argument("--probe", action="store_true", help="Check feed only; do not open Chrome")
    parser.add_argument("--voice-test", action="store_true", help="Test Windows speakers only; no feed or orders")
    args = parser.parse_args()
    if args.voice_test:
        print("Testing Windows voice. No VPS connection, charts or orders.")
        try:
            windows_say("Level Guy voice test. T C S. Call option. Strike 2540. "
                        "Ask 65 rupees and 55 paise. Cash target 2549 point 90. Manual observation only.")
            print("Windows speaker test completed. Check that you HEARD the test.")
        except Exception as exc:
            parser.exit(1, "Speaker test failed: %s\n" % exc)
        return
    if not args.live or not args.live_key:
        parser.error("--live and --live-key are required unless --voice-test is used")
    run(args.live, args.live_key, args.probe)


if __name__ == "__main__":
    main()
