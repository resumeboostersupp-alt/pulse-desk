# card8: made-up seasons with known strengths, in the shape of the games file, to try both programs on before the real one.
import datetime, random
random.seed(8)
T = [f"T{i:02d}" for i in range(28)] + ["STL", "SD", "OAK", "ARI"]
print("game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team,home_score,location,result,total")
r = {t: random.gauss(0, 5) for t in T}; d = {t: random.gauss(0, 2) for t in T}; name = dict((t, t) for t in T)
for season in range(2004, 2027):
    if season == 2016: name.update(STL="LA", SD="LAC", OAK="LV")
    for t in T: r[t] = .6 * r[t] + random.gauss(0, 4); d[t] = .5 * d[t] + random.gauss(0, 2)
    for week in range(1, 19):
        day = datetime.date(season, 9, 8) + datetime.timedelta(7 * (week - 1)); pool = T[:]; random.shuffle(pool)
        for i in range(0, 32, 2):
            h, a = pool[i], pool[i + 1]; n = random.random() < .02
            m = (0 if n else 2) + r[h] - r[a] + random.gauss(0, 12.5); t = 45 + d[h] + d[a] + random.gauss(0, 13)
            x, y = max(0, round((t + m) / 2)), max(0, round((t - m) / 2))
            print(f"x,{season},REG,{week},{day},,,{name[a]},{y},{name[h]},{x},{'Neutral' if n else 'Home'},{x-y},{x+y}")
