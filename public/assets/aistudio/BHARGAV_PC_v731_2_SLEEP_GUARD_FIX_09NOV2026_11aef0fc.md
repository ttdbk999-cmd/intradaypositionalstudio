# PC Wall v7.31.2 — False sleep-trigger correction

Date: 09 November 2026. **Only the PC wall and its test/launcher were changed.**
VPS v58.1 remains the previously delivered observation-only build.

The v7.31.1 guard checked the elapsed time at the top of each wall loop,
which mistakenly included the preceding pass's active TradingView loading
time. Opening W4's eight option panes can make an otherwise healthy pass
last longer than 15 seconds. The old guard could then invalidate every
Chrome session, reopen pages and repeat.

In `chart_wall_731_architecture_v1_pc.py` the `PCSleepGuard.reset()` method
now sets both wall and monotonic clocks **after the completed pass and just
before the normal poll sleep**. The next check therefore measures only time
spent *between* completed passes. Legitimate long work no longer triggers a
false sleep/reopen loop. A true extended idle or suspension gap still does.

The 180-second watchdog remains enabled by the PC BAT and handles a loop
that is actually stuck inside a pass. Normal chart work, voice checks,
top-ten Gapboard rankings, 15-minute options and pin retention are unchanged.
This adjustment does not guarantee that Chrome will recover under every
Windows power/lid/connection condition; the next market open still needs
PC log and voice verification.

**Run:** Replace the prior PC v7.31.1 package files with the complete
v7.31.2 ZIP. Use only `wall_hub_731_ARCHITECTURE_V1_PC.bat` on the PC.
Do not change or restart the VPS solely for this PC guard correction.

**Checks:** The PC-only archive includes `test_pc_731_standalone.py`, which
tests a 45-second healthy pass followed by a 0.4-second idle gap (no trigger)
and an actual 20-second pause (trigger). Other tests cover manual voice
freshness, seat preservation and watchdog configuration. No real broker
order path is enabled.
