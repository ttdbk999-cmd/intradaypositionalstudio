# Bhargav F&O Observation System — Architecture v1.1

Date: 08 Nov 2026. Release: VPS v58 + PC wall v7.31. **Observation only; no orders.**

## The required startup arrangement

**VPS:** Start `start_main_58_ONE_VPS_OBSERVE_ONLY.bat` only. This starts
`Blitztirupathi_58_ONE_VPS_OBSERVE_ONLY.py`, which runs the unchanged
`Blitztirupathi_57_LEVEL_GUY_OBSERVE_ONLY.py` data/broker program and the
v5.82 read-only Level Guy feed in a single OS process. The older v57 launcher,
`start_live_feed_580...`, and standalone v5.82 must NOT run in parallel.

**PC:** Start `wall_hub_731_ARCHITECTURE_V1_PC.bat` to display 15-minute
option charts. Its separate PC process is a display and voice client, not a
second trading or data bot. The PC still needs the original private feed key
(`feed_key.txt`) and a reachable VPS URL. The VPS needs its existing broker
token, configuration and `live_feed_key.txt`. Do not share those values.

**One running VPS main** does not mean that there is literally one Python
source file: the v58 file imports visible support source modules. Keeping
the v57 source byte-for-byte unchanged avoids hiding 1.8 MB of historical
logic inside an opaque generated blob. Supporting source files are not run
separately, so the operator starts exactly one VPS BAT and one PC BAT.

## What the system is required to do

| Stage | Authoritative rule | Release owner |
| --- | --- | --- |
| F&O universe | Use only the main bot's NSE Gapboard candidates | Unchanged v57 main |
| Direction | Gapboard CE or PE stays locked; never flip due to a chart | v57 → v5.82 |
| Shortlist | Show global Gapboard top **10 CE + 10 PE** independently of a chart's availability | v5.82 activity |
| Activity | Rank with comparable recent RVOL **OR** actual cash shares. Unknown RVOL displays `N/A`; it cannot erase a high-share candidate | `level_guy_activity_v1.py` |
| First cash destination | CE nearest premarked DARK/LIGHT level **above opening cash**; PE nearest **below opening cash** | v5.80 Level Guy and v5.82 display |
| Missed first level | Do not chase the second/third level; show why first is missed | Level Guy |
| Option premium | Record exact contract/strike, real option bid/ask and timestamp; no fictitious fills | v57 ticks + v5.80 + PC |
| Windows 1, 2 | Top 8 Gapboard stocks by activity, subject to having actual option chart data | v7.31 PC |
| Windows 3, 4 | Level study; window 4 has up to 8 first-level-room opportunities | v7.31 PC |
| Chart timeframe | Direct OPTION 15-minute charts; no cash stock charts | v7.31 PC |
| Voice | PC says symbol, CE/PE, strike, live ask, first cash destination and room when a valid manual opportunity is observed | v7.31 PC |
| Orders | Neither VPS main nor PC client can submit buy/exit orders in this release | v57 safety flags + v58 server `orders=None` |

## Why 8 November looked wrong

The 08-Nov Muhurat continuous session began at **14:20 IST**, but the old
feed used 09:15 as its regular-session anchor. Its normal-day 60-second RVOL
reference could not fairly represent a special session, and missing RVOL was
in practice filtering real candidates. The old wall treated missing option
charts as missing candidate stocks, with repeated Chrome session failures.

The v5.82 data table keeps the top 10 CE and 10 PE visible independently
of chart failure, prints actual cash shares, and explicitly marks
incomparable special-session RVOL as `N/A`. It does not invent a ratio.
This is a historical explanation from uploaded 08-Nov logs, not a claim that
the complete system was live-tested after consolidation.

## Why DIVISLAB and TATASTEEL were not valid first-level entries

The user-provided 08-Nov data showed DIVISLAB CE opening at about 10850,
but available premarked DARK/LIGHT levels were below the open (highest
reported DARK about 9740, LIGHT about 9699.50): no level above open and
thus no available first CE destination. TATASTEEL CE opened near 188.45;
the nearby LIGHT level near 188.68 gave only ~0.23 cash-point room and
had been crossed by the first reliable post-open tick. Those are reasons to
show `NO_ROOM` / `FIRST_LEVEL_MISSED`, not to erase the Gapboard candidate.

## Safety, checks and limitations

The actual v57 source retains `R76_OBSERVE_ONLY=True`,
`CO_ENABLED=False`, `AUTO_STOCK_ENTRY=False` and
`NIFTY_LIVE_ORDERS=False`. The v58 startup refuses any change in those
flags; it never constructs an AutoBuy object and runs its HTTP server with
`orders=None` so `POST /co_send` returns HTTP 404. There is no auto buy/exit.

Tested offline: 42 previous feed/wall/unit acceptance checks and 5 additional
v58 unit checks, including no key rotation, no HTTP order endpoint and
start-up safety. Python source syntax also compiles. **Not yet verified:**
actual broker logins, live VPS network/port 8770, PC connectivity, first
cash/option ticks under the next regular opening, speaker playback and
real-time end-to-end latency. Do not call this production-verified yet.

The isolated test machine lacks `requests`, a library imported by v57;
therefore importing the actual v57 main on this machine cannot pass.
The original VPS must already have its normal `requests`, `kiteconnect`,
`pytz` and broker SmartAPI dependencies installed. A v58 `--check` on
the VPS tests the actual dependency imports and safety flags without
logging into the broker or opening the dashboard.

## The visible run sequence and expected output

Stop **old** VPS main and separate live_feed instances first. Unzip all
v58 VPS support files into the same existing bot directory (do not replace
the broker token or `live_feed_key.txt`). Double-click
`start_main_58_ONE_VPS_OBSERVE_ONLY.bat`. It runs a safety check and then
one Python process. Watch for `[V58 ONE VPS] PC feed READY on port 8770;`
`orders HTTP DISABLED`. If the message says `PC feed UNAVAILABLE`, the
display is NOT ready even if v57 still logs market data. Resolve its
exact logged reason before starting the PC wall.

Then start the single PC BAT; choose **1** to inspect today's 10+10 ranked
list and `N/A` evidence, or **2** to open all four chart windows. Use **3**
for speaker test. Compare `VPS_GAPBOARD_TOP20_YYYY-MM-DD.csv`, the existing
VPS Level Guy files, and `PC_RANKING_YYYYMMDD.csv` before trusting a chart.

If an option chart is unavailable, the stock still belongs in the source
table with its explicit `NO_OPTION_CONTRACT`/`NO_TICKS` reason. One can
observe the next market opening without manual trading; do not assume an
observed opportunity would have produced a real fill or ₹4,000 profit.

## Files and version roles

The VPS package contains `Blitztirupathi_58_ONE_VPS_OBSERVE_ONLY.py` as the
only executable entrypoint, unchanged `Blitztirupathi_57_LEVEL_GUY_OBSERVE_ONLY.py`
and the existing v5.82/v5.80/v5.78 and Level Guy support Python source.
The PC package contains v7.31, its v7.25 recording support and the same
shared read-only Gapboard activity scorer. No old v7.27 wall should be started.

Next review: verify captured Top 10 CE + Top 10 PE together with exact
shares, valid regular-session fresh60 RVOL, first DARK/LIGHT destination,
room, missed-first-level reasons, option quote age and chart eligibility
from the same opening session and report any mismatches as code issues.
