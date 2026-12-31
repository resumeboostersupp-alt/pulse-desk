# card15, item 3: kinds of question we do not cover, by proof time, with way ONE's sum (formula.py). Every count here is a guess unless said.
#   python3 research/card15/rank.py
# aDay: endings a day in season times a guessed 15 in 100 that give a card (college lists: 12-30 count of 175 priced men's games a week).
# notBefore: the first day after the last older test that holds such bets. Short coin questions are held by none past July 2027.
import json, os
from datetime import date
from formula import first_day, HERE
Y, FALL, C = [["01-01", "12-31", 1]], [["11-05", "04-05", 1]], [0.21, 0.80]
KINDS = [
 ("Ether, 15 minutes", 15, 48, Y, "2027-02-01", "2027-07-08", [0.05, 0.95], 2.9, 1800),
 ("Soccer matches", 5.4, 36, [["08-10", "05-31", 1], ["06-01", "08-09", 0.4]], "2027-03-01", "2028-01-08", C, 2.5, 100),
 ("Weather: lows, and more cities", 1.8, 12, Y, "2027-03-01", "2028-01-08", C, 2.5, 100),
 ("College basketball, men and women", 6, 40, FALL, "2027-11-05", "2028-01-08", C, 2.5, 100),
 ("College football", 1.8, 12, [["08-28", "12-10", 1], ["12-11", "01-10", 0.3]], "2027-08-28", "2028-01-08", C, 2.5, 100),
]
out = []
for name, r, ends, seasons, start, judge, cost, t, units in KINDS:
    p = {"start": start, "judge": judge, "seasons": seasons, "cost": cost, "t": t, "units": units, "days": 40}
    f = {k: {str(g): (lambda x: x.isoformat() if x else None)(first_day(p, r * m, g / 100)) for g in (2, 4, 6)} for k, m in (("middle", 1), ("half the cards", 0.5))}
    out.append({"kind": name, "endingsADayInSeason": ends, "cardsADay": r, "start": start, "notBefore": judge, "first": f}); print(name, f)
json.dump(out, open(os.path.join(HERE, "rank.json"), "w"), indent=1)
