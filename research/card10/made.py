# card10: made-up seasons with known strengths and parks, in the shape of Retrosheet's gameinfo.csv, to try both programs on first.
import datetime, random
random.seed(10)
T = "ANA ARI ATL BAL BOS CHA CHN CIN CLE COL DET HOU KCA LAN MIA MIL MIN NYA NYN OAK PHI PIT SDN SEA SFN SLN TBA TEX TOR WAS".split()
print("gid,visteam,hometeam,site,date,number,innings,gametype,vruns,hruns,line,season")
r = {t: random.gauss(0, .3) for t in T}; d = {t: random.gauss(0, .3) for t in T}; p = {t: random.gauss(0, .4) for t in T}
def pois(m):
    n = 0; x = random.expovariate(1)
    while x < m: n += 1; x += random.expovariate(1)
    return n
def side(m): return pois(random.gammavariate(4, max(.5, m) / 4))
for season in range(2003, 2027):
    for t in T: r[t] = .6 * r[t] + random.gauss(0, .3); d[t] = .6 * d[t] + random.gauss(0, .3)
    day = datetime.date(season, 4, 1)
    for k in range(60 if season == 2020 else 178):
        day += datetime.timedelta(1); pool = T[:]; random.shuffle(pool)
        for i in range(0, 28, 2):
            a, h = pool[i:i + 2]
            for n in ((1, 2) if random.random() < .012 else (0,)):
                seven = season in (2020, 2021) and n; mid = 4.45 + (p[h] + d[h] + d[a]) / 2; q = (r[h] - r[a] + .15) / 2
                x, y = side(mid - q), side(mid + q)
                if x == y and random.random() < .999:
                    if random.random() < .5: x += 1
                    else: y += 1
                site = h + "01" if random.random() > .003 else "ODD01"
                print(f'{h}{day:%Y%m%d}{n},{a},{h},{site},{day:%Y%m%d},{n},{7 if seven else 9},{"allstar" if k == 90 and i == 0 else "regular"},{x},{y},"0,1",{season}')
