# test5_swing_watchlist.py - ANALYSIS ONLY (no app changes)
# Watchlist rule, checked at each day's CLOSE (daily candles from Angel, 218 F&O stocks, last 120 sessions):
#   1 NEAR   close is 0-4.5% below the last swing high (2% zigzag, daily wicks), and that high is not broken yet
#   2 QUIET  average volume of the last 3 days < average volume of the 20 days before them
#   3 STRONG close in the top 20% of the day's range
#   4 HL     last swing low is higher than the swing low before it
# Result checked over the next 3 sessions: did the high break, max gain from that close, 3-day close return.
# Prints a small funnel + the last 10 days' lists. Saves ONE file: Desktop\swing_watchlist.csv
# Run:  py test5_swing_watchlist.py
import os, sys, time, pickle
from datetime import datetime, timedelta
import numpy as np, pandas as pd, requests, pyotp
from SmartApi import SmartConnect

NEAR, ZZ, AHEAD, SESS, GAP = 4.5, 2.0, 3, 120, 0.45
DESK = os.path.join(os.path.expanduser("~"), "Desktop")
ENVS = [os.path.join(DESK, f, ".env") for f in ("tradepulse-foo", "tradepulse-fo")]
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "angel_daily_cache.pkl")
SCRIP = "https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json"
OUT = os.path.join(DESK, "swing_watchlist.csv")

SECTORS = {
 "IT":        ["TCS","INFY","HCLTECH","WIPRO","TECHM","LTM","PERSISTENT","COFORGE","MPHASIS","KPITTECH","TATAELXSI","OFSS","SAGILITY"],
 "PVT_BANK":  ["HDFCBANK","ICICIBANK","AXISBANK","KOTAKBANK","INDUSINDBK","IDFCFIRSTB","FEDERALBNK","BANDHANBNK","AUBANK","RBLBANK","YESBANK","CUB","KARURVYSYA","UJJIVANSFB"],
 "PSU_BANK":  ["SBIN","BANKBARODA","PNB","CANBK","UNIONBANK","BANKINDIA","INDIANB","MAHABANK"],
 "NBFC":      ["BAJFINANCE","BAJAJFINSV","SHRIRAMFIN","CHOLAFIN","MUTHOOTFIN","LICHSGFIN","PFC","RECLTD","IRFC","ABCAPITAL","LTF","MANAPPURAM","PNBHOUSING","SBICARD","JIOFIN"],
 "INSURANCE": ["HDFCLIFE","SBILIFE","ICICIGI","ICICILIFE","LICI","MFSL"],
 "CAP_MKT":   ["BSE","MCX","CDSL","ANGELONE","KFINTECH","HDFCAMC","NAM-INDIA","360ONE","CAMS","MOTILALOFS","ANANDRATHI"],
 "METAL":     ["TATASTEEL","JSWSTEEL","HINDALCO","VEDL","SAIL","JINDALSTEL","NMDC","NATIONALUM","HINDZINC","APLAPOLLO","COALINDIA"],
 "AUTO":      ["MARUTI","M&M","BAJAJ-AUTO","EICHERMOT","HEROMOTOCO","TVSMOTOR","ASHOKLEY","TMPV","HYUNDAI","FORCEMOT","ATHERENERG","BHARATFORG","TIINDIA","BOSCHLTD","MOTHERSON","SONACOMS","UNOMINDA"],
 "PHARMA":    ["SUNPHARMA","DRREDDY","CIPLA","DIVISLAB","LUPIN","AUROPHARMA","GLENMARK","ZYDUSLIFE","BIOCON","TORNTPHARM","ALKEM","MANKIND","LAURUSLABS","MAXHEALTH","APOLLOHOSP","FORTIS"],
 "FMCG":      ["HINDUNILVR","ITC","NESTLEIND","BRITANNIA","DABUR","TATACONSUM","GODREJCP","MARICO","COLPAL","PATANJALI","VBL","UNITDSPR","RADICO","GODFRYPHLP","JUBLFOOD"],
 "OIL_GAS":   ["RELIANCE","ONGC","BPCL","IOC","GAIL","OIL","HINDPETRO","PETRONET"],
 "POWER":     ["NTPC","POWERGRID","TATAPOWER","ADANIGREEN","JSWENERGY","NHPC","ADANIPOWER","ADANIENSOL","SUZLON","INOXWIND","WAAREEENER","PREMIERENE"],
 "DEFENCE":   ["HAL","BEL","BDL","MAZDOCK","COCHINSHIP","SOLARINDS","DATAPATTNS"],
 "CAP_GOODS": ["ABB","SIEMENS","CGPOWER","BHEL","CUMMINSIND","POWERINDIA","GVT&D","KEI","POLYCAB","APARINDS","ENRIN","KAYNES","PGEL","SYRMA"],
 "REALTY":    ["DLF","LODHA","GODREJPROP","PRESTIGE","OBEROIRLTY","PHOENIXLTD"],
 "INFRA_CEM": ["LT","ULTRACEMCO","AMBUJACEM","SHREECEM","GRASIM","ADANIPORTS","ADANIENT","GMRAIRPORT","CONCOR","RVNL","NBCC"],
 "TELECOM":   ["BHARTIARTL","INDUSTOWER","IDEA"],
 "CONSUMER":  ["TITAN","TRENT","ASIANPAINT","DMART","HAVELLS","VOLTAS","DIXON","BLUESTARCO","CROMPTON","AMBER","KALYANKJIL","PAGEIND","VMM","INDHOTEL","ASTRAL","SUPREMEIND"],
 "CHEM":      ["SRF","PIIND","UPL","COROMANDEL","NAVINFLUOR","PIDILITIND","ACUTAAS"],
 "INTERNET":  ["ETERNAL","SWIGGY","NYKAA","PAYTM","POLICYBZR","NAUKRI","DELHIVERY","INDIGO"],
}
SYM2SEC = {s: k for k, v in SECTORS.items() for s in v}

def read_env():
    for p in ENVS:
        if os.path.exists(p):
            e = {}
            for line in open(p, encoding="utf-8", errors="ignore"):
                if "=" in line and not line.strip().startswith("#"):
                    k, v = line.strip().split("=", 1); e[k.strip()] = v.strip().strip('"').strip("'")
            return e
    sys.exit("No .env found in Desktop\\tradepulse-foo or Desktop\\tradepulse-fo")

# ---------- daily candles (cached for reruns the same day) ----------
data = {}
if os.path.exists(CACHE):
    c = pickle.load(open(CACHE, "rb"))
    if c.get("day") == str(datetime.now().date()): data = c["data"]
need = [s for s in SYM2SEC if s not in data]
if need:
    E = read_env()
    obj = SmartConnect(api_key=E["ANGEL_API_KEY"])
    ses = obj.generateSession(E["ANGEL_CLIENT_CODE"], E["ANGEL_MPIN"], pyotp.TOTP(E["ANGEL_TOTP_SECRET"]).now())
    if not isinstance(ses, dict) or not ses.get("status"): sys.exit(f"Angel login failed: {ses}")
    print("Angel login OK - downloading instrument list ...")
    M = pd.DataFrame(requests.get(SCRIP, timeout=120).json())
    EQ = {r.symbol[:-3]: r.token for r in M[(M.exch_seg == "NSE") & M.symbol.str.endswith("-EQ")].itertuples()}
    to = datetime.now(); fr = to - timedelta(days=400)
    print(f"Fetching daily candles: {len(need)} stocks (about {len(need) * GAP / 60:.0f} min)")
    for i, s in enumerate(need, 1):
        if s not in EQ: continue
        for k in range(4):
            time.sleep(GAP)
            try:
                r = obj.getCandleData({"exchange": "NSE", "symboltoken": str(EQ[s]), "interval": "ONE_DAY",
                                       "fromdate": fr.strftime("%Y-%m-%d 09:15"), "todate": to.strftime("%Y-%m-%d %H:%M")})
                rows = (r or {}).get("data") or []
                if rows:
                    d = pd.DataFrame(rows, columns=["t", "Open", "High", "Low", "Close", "Volume"])
                    d.index = pd.to_datetime(d.t); d = d.drop(columns="t").astype(float)
                    if d.index.tz is not None: d.index = d.index.tz_convert("Asia/Kolkata").tz_localize(None)
                    data[s] = d
                break
            except Exception:
                time.sleep(2)
        if i % 25 == 0: print(f"  {i}/{len(need)}")
    pickle.dump({"day": str(datetime.now().date()), "data": data}, open(CACHE, "wb"))

# ---------- swings: each pivot carries the day it got CONFIRMED (no look-ahead) ----------
def swings(H, L, pct):
    out, mode, hi_i, lo_i = [], None, 0, 0
    for i in range(len(H)):
        if H[i] >= H[hi_i]: hi_i = i
        if L[i] <= L[lo_i]: lo_i = i
        if mode != "down" and hi_i < i and L[i] <= H[hi_i] * (1 - pct / 100):
            out.append((hi_i, H[hi_i], "H", i)); mode = "down"; lo_i = i
        elif mode != "up" and lo_i < i and H[i] >= L[lo_i] * (1 + pct / 100):
            out.append((lo_i, L[lo_i], "L", i)); mode = "up"; hi_i = i
    return out

now = datetime.now()
rows = []
for s, d in data.items():
    d = d[[ix.date() < now.date() or now.hour * 60 + now.minute >= 15 * 60 + 35 for ix in d.index]]  # finished days only
    if len(d) < 80: continue
    H, L, C, O, V = (d[k].values for k in ("High", "Low", "Close", "Open", "Volume"))
    sw = swings(H, L, ZZ)
    n = len(d)
    for t in range(max(30, n - SESS - AHEAD), n):
        conf = [p for p in sw if p[3] <= t]
        hs = [p for p in conf if p[2] == "H"]; ls = [p for p in conf if p[2] == "L"]
        if not hs: continue
        hi_idx, sh = hs[-1][0], hs[-1][1]
        unbroken = H[hi_idx + 1:t + 1].max() < sh if t > hi_idx else True
        dist = (sh / C[t] - 1) * 100                               # % still to go to the swing high
        v3 = V[t - 2:t + 1].mean(); v20 = V[t - 22:t - 2].mean()
        rng = H[t] - L[t]
        pos = (C[t] - L[t]) / rng if rng > 0 else 0.5
        hl = len(ls) >= 2 and ls[-1][1] > ls[-2][1]
        done = t + AHEAD < n
        f = {"day": d.index[t].date(), "stock": s, "sector": SYM2SEC.get(s, ""), "close": C[t], "swing_high": sh,
             "swing_high_day": d.index[hi_idx].date(), "dist%": round(dist, 2),
             "vol3/vol20": round(v3 / v20, 2) if v20 > 0 else np.nan, "close_pos": round(pos, 2),
             "near": bool(unbroken and 0 < dist <= NEAR), "quiet": bool(v20 > 0 and v3 < v20),
             "strong": bool(pos >= 0.8), "hl": bool(hl), "done": done}
        if done:
            fh = H[t + 1:t + 1 + AHEAD]
            br = np.where(fh > sh)[0]
            f["broke"] = len(br) > 0
            f["max_gain%"] = round((fh.max() / C[t] - 1) * 100, 2)
            f["ret3d%"] = round((C[t + AHEAD] / C[t] - 1) * 100, 2)
            f["break_vol_x"] = round(V[t + 1 + br[0]] / v20, 2) if len(br) and v20 > 0 else np.nan
        rows.append(f)
R = pd.DataFrame(rows)
R["all4"] = R.near & R.quiet & R.strong & R.hl
days_all = sorted(R.day.unique())
T = R[R.done & R.day.isin(days_all[-(SESS + AHEAD):])]
ndays = T.day.nunique()

def line(name, m):
    x = T[m]
    if x.empty: print(f"{name:28s} none"); return
    print(f"{name:28s} {len(x) / ndays:6.1f}/day  broke {x.broke.mean() * 100:5.1f}%  "
          f"gain>=3% {(x['max_gain%'] >= 3).mean() * 100:5.1f}%  median 3d {x['ret3d%'].median():+5.2f}%  "
          f"up {(x['ret3d%'] > 0).mean() * 100:4.0f}%  (n={len(x)})")

print(f"\nTested {T.stock.nunique()} stocks, {ndays} sessions ({T.day.min()} to {T.day.max()}). "
      f"Next {AHEAD} sessions after the close.\n")
line("All stock-days", T.near | ~T.near)
line("1 NEAR (0-4.5% below SH)", T.near)
line("1+2 NEAR+QUIET", T.near & T.quiet)
line("1+2+3 +STRONG close", T.near & T.quiet & T.strong)
line("1+2+3+4 +HIGHER LOW (all 4)", T.all4)
line("1+2+4 (no strong close)", T.near & T.quiet & T.hl)
print("\nAll 4, by distance to swing high:")
line("  0-2%", T.all4 & (T["dist%"] <= 2))
line("  2-4.5%", T.all4 & (T["dist%"] > 2))
b = T[T.all4 & T.broke]
if len(b):
    print(f"\nAll 4 that broke: break-day volume = {b['break_vol_x'].median():.1f}x the 20-day avg (median)")

print("\nUNOMINDA / MCX, last 8 days (1=yes):")
for s in ("UNOMINDA", "MCX"):
    x = R[R.stock == s].tail(8)
    for _, r in x.iterrows():
        print(f"  {s:9s} {r.day:%d-%b} close {r.close:8.1f} SH {r.swing_high:8.1f} ({r.swing_high_day:%d-%b}) "
              f"dist {r['dist%']:5.1f}%  near {int(r.near)} quiet {int(r.quiet)} ({r['vol3/vol20']}) "
              f"strong {int(r.strong)} ({r.close_pos}) hl {int(r.hl)}  ALL4 {int(r.all4)}")

print("\nAll-4 list, last 10 days (dist% to swing high | result if 3 days done):")
for dt in days_all[-10:]:
    x = R[(R.day == dt) & R.all4].sort_values("dist%")
    items = ", ".join(f"{r.stock} {r['dist%']:.1f}%" + (f" [{'BROKE' if r.broke else 'no'} {r['max_gain%']:+.1f}%]"
                                                        if r.done else "") for _, r in x.iterrows())
    print(f"{pd.Timestamp(dt):%d-%b} ({len(x):2d}): {items or '-'}")

R[R.near].to_csv(OUT, index=False)
print(f"\nSaved {OUT} (all NEAR stock-days with every condition)")
