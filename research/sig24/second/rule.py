"""sig24: the stock BUY, second implementation, from the words of 2026-12-14-signals1-indicator-rule-forward,
2026-12-27-buys1-strict-buy-history and 2026-12-27-buys1-strict-buy-forward alone. Every figure is worked out along the
whole series at once, so a day's reading can only use closes up to that day. Shares no code with the site."""
import bisect, datetime

D0 = datetime.date
def minus(day, n):
    return (D0.fromisoformat(day) - datetime.timedelta(days=n)).isoformat()

def ema(xs, n, a=None):
    """Smoothed mean; the first value is the plain mean of the first n readable ones."""
    a = a or 2 / (n + 1)
    out, seed, p = [], [], None
    for x in xs:
        if x is None: out.append(None); continue
        if p is None:
            seed.append(x)
            if len(seed) == n: p = sum(seed) / n
        else: p += a * (x - p)
        out.append(p)
    return out

class Line:
    """One listing's closes with everything the rule reads."""
    def __init__(s, d, c, v=None):
        s.d, s.c, s.v = d, c, v
        s.cum = [0.0]
        for x in c: s.cum.append(s.cum[-1] + x)
        e12, e26 = ema(c, 12), ema(c, 26)
        s.macd = [a - b if a is not None and b is not None else None for a, b in zip(e12, e26)]
        s.sig = ema(s.macd, 9)
        up = [None] + [max(c[i] - c[i - 1], 0) for i in range(1, len(c))]
        dn = [None] + [max(c[i - 1] - c[i], 0) for i in range(1, len(c))]
        s.up, s.dn = ema(up, 14, 1 / 14), ema(dn, 14, 1 / 14)
    def avg(s, t, n):
        return (s.cum[t + 1] - s.cum[t + 1 - n]) / n if t + 1 >= n else None
    def rsi(s, t):
        u, w = s.up[t], s.dn[t]
        if u is None: return None
        return 50.0 if u + w == 0 else 100 * u / (u + w)
    def before(s, day):
        """The close at or before a calendar day."""
        i = bisect.bisect_right(s.d, day) - 1
        return s.c[i] if i >= 0 else None
    def gain91(s, t, back=91):
        a = s.before(minus(s.d[t], back))
        return s.c[t] / a - 1 if a else None

def read(x, t, spy, bars=None, back=91):
    """'buy', 'sell', 'watch', 'none' or None (not read), and whether a buy is strong. `bars`: closes to t (default all)."""
    n = t + 1 if bars is None else bars
    if n < 210: return None, False
    c, a, b = x.c[t], x.avg(t, 50), x.avg(t, 200)
    r = x.c[t] / x.c[t - 1]
    if r > 3 or r < 1 / 3: return None, False        # the newest close jumped more than 3 times: not read
    rs, m, g = x.rsi(t), x.macd[t], x.sig[t]
    me, k = x.gain91(t, back), bisect.bisect_right(spy.d, x.d[t]) - 1
    if k < 0 or me is None: return None, False
    base = spy.before(minus(x.d[t], back))
    if not base: return None, False
    rel = me - (spy.c[k] / base - 1)
    if c > a > b and m > g and 40 <= rs <= 70 and rel > 0:
        strong = c >= 1.02 * a and a >= 1.02 * b and (m - g) / c >= 0.002 and 45 <= rs <= 65 and rel >= 0.05
        return "buy", strong
    if c < a < b and m < g and 30 <= rs <= 60 and rel < 0: return "sell", False
    # watch
    for i in range(t, t - 10, -1):
        p, q, p0, q0 = x.avg(i, 50), x.avg(i, 200), x.avg(i - 1, 50), x.avg(i - 1, 200)
        if None in (p, q, p0, q0): break
        if (p0 <= q0 and p > q) or (p0 >= q0 and p < q): return "watch", False
    for i in range(t, t - 3, -1):
        h1, h0 = x.macd[i] - x.sig[i], x.macd[i - 1] - x.sig[i - 1]
        if (h0 <= 0 < h1) or (h0 >= 0 > h1): return "watch", False
    if rs < 30 or rs > 70: return "watch", False
    if x.v and x.v[t]:
        y = minus(x.d[t], 365)
        if x.d[0] <= y:
            i = bisect.bisect_right(x.d, y)
            past = [w for w in x.v[t - 20:t] if w]
            if len(past) >= 15 and c >= 0.97 * max(x.c[i:t + 1]) and x.v[t] >= 1.5 * sum(past) / len(past): return "watch", False
    return "none", False

def near_high(x, t, sessions=252):
    return x.c[t] >= 0.95 * max(x.c[t + 1 - sessions:t + 1]) if t + 1 >= sessions else None

def near_high_year(x, t):
    y = minus(x.d[t], 365)
    if x.d[0] > y: return None
    return x.c[t] >= 0.95 * max(x.c[bisect.bisect_right(x.d, y):t + 1])

def usual_volume(x, t):
    w = sorted(a * b for a, b in zip(x.c[max(0, t - 19):t + 1], x.v[max(0, t - 19):t + 1]))
    k = len(w) // 2
    return w[k] if len(w) % 2 else (w[k - 1] + w[k]) / 2
