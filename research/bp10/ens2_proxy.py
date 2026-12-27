"""bp10: in-sample look behind wx-ens-v2 (register 2026-12-27-bp10-weather-voices-at-hand-forward), disclosed there.
Usage: python3 research/bp10/ens2_proxy.py <estimates export>. No network, no price in any centre.
Only climate dates up to 2026-12-22, the station-days models1 and models3 already read; stand-ins for the voices the
morning write will hold: the forward log's Open-Meteo NBM figure (for the station bulletin's median) and its NWS figure,
both written about 17Z, one to two hours AFTER the scored row, so the gain is flattered. Two candidates, no more."""
import contextlib, io, json, sys
src = open(__file__.replace("ens2_proxy", "gap_cells")).read()
exp = sys.argv[1]; sys.argv = ["x", exp]
with contextlib.redirect_stdout(io.StringIO()): exec(src)
PL = {"KMDW": "Chicago Midway high", "KMIA": "Miami International high", "KAUS": "Austin-Bergstrom high", "KBOS": "Boston Logan high", "KDCA": "Washington National high", "KLAX": "Los Angeles International high", "KNYC": "New York Central Park low"}
V = defaultdict(dict)
for line in open(exp):
    if '|nbm"' not in line and '|nws"' not in line: continue
    r = json.loads(line)
    if r.get("kind") != "weather-fwd" or r["slot"][:10] > "2026-12-22": continue
    d = r["detail"]; d = json.loads(d) if isinstance(d, str) else d; st, v = r["subject"].split("|"); V[(PL[st], r["slot"][:10])][v] = d.get("center")
cs = [c for c in S if all(isinstance(V[(c["rows"][0]["place"], c["rows"][0]["day"])].get(v), (int, float)) for v in ("nbm", "nws"))]
vo = lambda c: V[(c["rows"][0]["place"], c["rows"][0]["day"])]
ds = sorted({c["due"] for c in cs}); hA = set(ds[:math.ceil(len(ds) / 2)])
cand = {"ours": lambda c: c["co"], "NBM alone": lambda c: vo(c)["nbm"], "NWS alone": lambda c: vo(c)["nws"], "mean of NBM, NWS": lambda c: (vo(c)["nbm"] + vo(c)["nws"]) / 2, "mean of NBM, NWS, ours": lambda c: (vo(c)["nbm"] + vo(c)["nws"] + c["co"]) / 3}
print(len(cs), "station-days", len(ds), "due days", ds[0], ds[-1], "price miss", round(mean([(0, abs(c["cp"] - c["val"])) for c in cs]), 3))
for n, f in cand.items():
    print(n, json.dumps({h: gain([c for c in cs if h == "all" or (c["due"] in hA) == (h == "A")], f, lambda c: c["so"]) for h in ("all", "A", "B")}))
