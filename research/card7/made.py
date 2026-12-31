# card7: made-up seasons with known strengths, in the shape of the history file, to try both programs on before the real one.
import datetime, random, sys
random.seed(7)
teams = ["T%02d" % i for i in range(30)]
print("date,season,neutral,playoff,team1,team2,elo1_pre,elo2_pre,elo_prob1,elo_prob2,elo1_post,elo2_post,score1,score2,is_home")
r = {t: random.gauss(0, 5) for t in teams}; d = {t: random.gauss(0, 3) for t in teams}
for season in list(range(2004, 2024)) + [2025]:
    for t in teams: r[t] = .7 * r[t] + random.gauss(0, 3.5); d[t] = .5 * d[t] + random.gauss(0, 2.5)
    day = datetime.date(season - 1, 10, 25)
    for k in range(165):
        day += datetime.timedelta(1)
        pool = teams[:]; random.shuffle(pool)
        for i in range(0, 14, 2):
            h, a = pool[i], pool[i + 1]; n = random.random() < .01
            m = round(random.gauss((0 if n else 3) + r[h] - r[a], 12)) or 1; tot = round(random.gauss(200 + d[h] + d[a], 18))
            if (tot + m) % 2: tot += 1
            x, y = (tot + m) // 2, (tot - m) // 2
            e = "0,0,0,0,0,0"
            print(f"{day},{season},{int(n)},,{h},{a},{e},{x},{y},{0 if n else 1}")
            print(f"{day},{season},{int(n)},,{a},{h},{e},{y},{x},0")
