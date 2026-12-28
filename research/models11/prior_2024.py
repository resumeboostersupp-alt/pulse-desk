"""models11 item 3 (register 2026-12-28-models11-previous-season-2024-read): models10's one chosen variant, K16 w0.25, on
2024 with 2023 behind it. Scored once; the other eight are printed with no verdict. Committed before its first run.

    python3 -I research/models11/prior_2024.py <stats 2023.csv.gz> <stats 2024.csv.gz>
"""
import json
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
sys.path.insert(0, __file__.rsplit("/", 2)[0] + "/models10")
from prior_season_dev import gains, logs  # noqa: E402
from role_change import tdist  # noqa: E402

p23, _ = logs(sys.argv[1])
p24, pos24 = logs(sys.argv[2])
r = gains(p24, pos24, p23, lambda p: True)
v = r["variants"]["K16 w0.25"]
p, q = tdist(v["t"], r["weeks"] - 1)
se = v["gain"] / v["t"]
print(json.dumps({"primary": {"variant": "K16 w0.25", **v, "ci95": [round(v["gain"] - q * se, 5), round(v["gain"] + q * se, 5)], "p2": p}, "2024": r}, indent=1))
