// Written by scripts/earn6-count.mjs write, from a stored run on the site's own exports (research/earn/round6.json holds all of
// it). Do not edit by hand. Counts of turns in reported figures; no price was read.
export const turnResults = {
 "registerId": "2026-12-30-earn6-company-trends",
 "status": "scored",
 "asOf": "2026-12-30",
 "companies": 4229,
 "check": {
  "companies": 200,
  "readings": 20264,
  "turns": 1000,
  "differences": 0
 },
 "readings": {
  "sales": {
   "companies": 1457,
   "quarters": 22971,
   "upIn100": 4.53,
   "downIn100": 4.77,
   "judged": 1601,
   "backIn100": 7.6,
   "chanceBackIn100": 28.6,
   "now": {
    "reported": 1082,
    "up": 47,
    "down": 33
   }
  },
  "margin": {
   "companies": 1512,
   "quarters": 29229,
   "upIn100": 4.58,
   "downIn100": 4.22,
   "judged": 2138,
   "backIn100": 14.5,
   "chanceBackIn100": 27.9,
   "now": {
    "reported": 1133,
    "up": 39,
    "down": 38
   }
  },
  "cash": {
   "companies": 2423,
   "quarters": 12325,
   "upIn100": 4.19,
   "downIn100": 7.57,
   "judged": 1044,
   "backIn100": 30.2,
   "chanceBackIn100": 27.7,
   "now": {
    "reported": 846,
    "up": 38,
    "down": 72
   }
  },
  "debt": {
   "companies": 2792,
   "quarters": 27870,
   "upIn100": 2.64,
   "downIn100": 2.91,
   "judged": 1205,
   "backIn100": 27.6,
   "chanceBackIn100": 22.6,
   "now": {
    "reported": 1529,
    "up": 31,
    "down": 63
   }
  },
  "shares": {
   "companies": 3902,
   "quarters": 47235,
   "upIn100": 2.46,
   "downIn100": 2.56,
   "judged": 1768,
   "backIn100": 10.9,
   "chanceBackIn100": 21.4,
   "now": {
    "reported": 2548,
    "up": 64,
    "down": 69
   }
  }
 },
 "across": {
  "sales": {
   "industryQuarters": 621,
   "shown": 32,
   "shownIn100": 5.2,
   "byLotIn100": 0.2,
   "firstRule": {
    "shown": 185,
    "shownIn100": 29.8,
    "byLotIn100": 16.5
   }
  },
  "margin": {
   "industryQuarters": 805,
   "shown": 37,
   "shownIn100": 4.6,
   "byLotIn100": 0.2,
   "firstRule": {
    "shown": 243,
    "shownIn100": 30.2,
    "byLotIn100": 17.4
   }
  },
  "cash": {
   "industryQuarters": 134,
   "shown": 3,
   "shownIn100": 2.2,
   "byLotIn100": 0.1,
   "firstRule": {
    "shown": 34,
    "shownIn100": 25.4,
    "byLotIn100": 14.6
   }
  },
  "debt": {
   "industryQuarters": 943,
   "shown": 14,
   "shownIn100": 1.5,
   "byLotIn100": 0.2,
   "firstRule": {
    "shown": 158,
    "shownIn100": 16.8,
    "byLotIn100": 11.9
   }
  },
  "shares": {
   "industryQuarters": 1410,
   "shown": 22,
   "shownIn100": 1.6,
   "byLotIn100": 0.2,
   "firstRule": {
    "shown": 171,
    "shownIn100": 12.1,
    "byLotIn100": 9.4
   }
  }
 }
} as const;
