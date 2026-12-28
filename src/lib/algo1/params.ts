// algo1 (the learning engine, round 1 of 75, 2026-12-26; register 2026-12-26-algo1-learning-engine-read): the engine's
// fixed settings. The engine reads the store, writes one summary row a night and its proposals, and changes nothing
// else: no chance, pick, weight, page, verdict or register entry. History is for finding ideas; forward data proves
// them (owner, 2026-12-26 evening).
//
// IMPORTS: none, so the node test runs this file.

export const algo1Params = {
  version: "algo1-v1",
  registerId: "2026-12-26-algo1-learning-engine-read",
  /** The switch (kv). Off by default: mode=algo1-run writes nothing until mode=algo-engine-on. */
  modeKey: "algo-engine",
  /** One scan a UTC night: a second mode=algo1-run the same night stops. */
  /** A cell is listed with at least this many scored rows. */
  minCellRows: 30,
  /** Weakness list length. */
  topN: 10,
  /** Drift watch: write days looked at (no grade is read). */
  driftDays: 15,
  /** Trailing days needed before a day can be flagged. */
  driftMinTrailing: 4,
  /** The candidate search. */
  search: {
    trainShare: 0.6,
    minTrainRows: 150,
    minTestRows: 100,
    minTestDays: 5,
    maxTriesPerNight: 60,
    /** "worth a look": held-out t at least this, with held-out and training gain above 0. */
    lookT: 2,
    /** BH bar over everything ever tried plus the whole register. */
    q: 0.05,
    shrinkGrid: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
  },
  /** Hours-left bands (price-free: the write's own timing). */
  leadEdges: [0, 24, 36, 48, 72, 120, 10000],
  /** Write hour bands, UTC. */
  hourEdges: [0, 4, 8, 12, 16, 20, 24],
  /** Price bands: diagnosis only, never a candidate's cell (a transform chosen by the price would read the price into ours). */
  priceEdges: [0, 0.1, 0.25, 0.4, 0.6, 0.75, 1],
  /** A group's own chance should be written at least this often (hours); older is "writer silent". */
  writerSilentHours: 48,
  /** A crowd row past its due time by more than this with no grade is "grading stuck" (Props median grade lag 11 h, p90 51 h). */
  stuckHours: 72,
  /** Input stamps on the newest write: flag when the median age at the write is over this many hours. */
  inputStaleHours: { priceAt: 2, forecastAt: 6, obsAt: 6, correctionAt: 30, seasonAt: 8 * 24, injAt: 8 * 24, inj2At: 8 * 24 } as Record<string, number>,
} as const;

/**
 * The judge-date fence (each judgeOn is the latest date its entry names, so the fence errs late): every registered forward challenger field on crowd rows, its entry and its judge date. The
 * engine never selects any of these next to a grade; until its judge date it only counts whether the field speaks.
 * `kind`: the field lives on rows of another kind (never read by the engine, which reads crowd rows only).
 */
export const JUDGE_FENCE: ReadonlyArray<{ field: string; group: string; registerId: string; judgeOn: string; kind?: string }> = [
  { field: "oursRaw", group: "Weather", registerId: "2026-12-14-weather-correction-cli-forward", judgeOn: "2027-04-07" },
  { field: "oursInj", group: "Props", registerId: "2026-12-24-weak4-props-injury-news-forward", judgeOn: "2027-02-15" },
  { field: "oursInj2", group: "Props", registerId: "2026-12-25-models5-props-injury-team-week-forward", judgeOn: "2027-02-15" },
  { field: "oursLate", group: "Props", registerId: "2026-12-25-models3-props-injury-late-forward", judgeOn: "2027-02-15", kind: "props-late" },
  { field: "oursNws", group: "Weather", registerId: "2026-12-24-models1-weather-nws-blend-forward", judgeOn: "2027-02-15" },
  { field: "oursObs", group: "Weather", registerId: "2026-12-24-weak4-weather-observed-today-forward", judgeOn: "2027-02-15" },
  { field: "oursEns", group: "Weather", registerId: "2026-12-25-models3-weather-voices-ensemble-forward", judgeOn: "2027-02-28" },
  { field: "oursRole", group: "Props", registerId: "2026-12-26-bp2-props-role-forward", judgeOn: "2027-02-16" },
  // algo4: two registered challengers that write on crowd rows but were missing here, so nothing watched them fall silent.
  { field: "oursRoleQ", group: "Props", registerId: "2026-12-27-bp8-props-role-questionable-forward", judgeOn: "2027-02-17" },
  { field: "oursGtemp", group: "Climate", registerId: "2026-12-26-models9-gtemp-ytd-forward", judgeOn: "2029-03-31" },
  { field: "oursGtemp2", group: "Climate", registerId: "2026-12-27-models10-gtemp-rule-line-forward", judgeOn: "2029-03-31" },
  { field: "oursBook", group: "Props", registerId: "2026-12-26-bp3-props-book-forward", judgeOn: "2027-09-01" },
  { field: "oursBook2", group: "Props", registerId: "2026-12-26-bp3-props-book-v2-forward", judgeOn: "2027-09-01" },
  { field: "oursCount", group: "Props", registerId: "2026-12-26-bp3-props-count-forward", judgeOn: "2027-09-01" },
  { field: "oursNbm", group: "Weather", registerId: "2026-12-26-bp5-weather-nbm-centre-forward", judgeOn: "2027-03-15" },
  { field: "oursWidth", group: "Weather", registerId: "2026-12-28-algo5-weather-width-forward", judgeOn: "2027-12-31" },
  { field: "oursModels", group: "Weather", registerId: "2026-12-28-algo5-weather-which-model-forward", judgeOn: "2027-12-31" },
  { field: "oursJoint", group: "Weather", registerId: "2026-12-28-algo6-weather-joint-forward", judgeOn: "2027-12-31" },
  { field: "oursShape", group: "Props", registerId: "2026-12-28-algo6-props-shape-forward", judgeOn: "2028-02-16" },
  { field: "oursLine", group: "Props", registerId: "2026-12-28-algo6-props-shape-forward", judgeOn: "2028-02-16" },
  { field: "oursSday", group: "Weather", registerId: "2026-12-26-bp4-weather-settlement-day-forward", judgeOn: "2027-03-01", kind: "wx-sday" },
  { field: "oursMorning", group: "Weather", registerId: "2026-12-28-algo9-weather-morning-forward", judgeOn: "2027-06-30", kind: "wx-morning" },
  { field: "oursMorningNbm", group: "Weather", registerId: "2026-12-28-algo9-weather-morning-forward", judgeOn: "2027-06-30", kind: "wx-morning" },
  { field: "oursMorningObs", group: "Weather", registerId: "2026-12-28-algo9-weather-morning-forward", judgeOn: "2027-06-30", kind: "wx-morning" },
  { field: "oursRain", group: "Climate", registerId: "2026-12-24-weak4-rain-month-forward", judgeOn: "2027-06-30" },
  { field: "oursRain2", group: "Climate", registerId: "2026-12-24-weak7-rain-month-normals-forward", judgeOn: "2027-06-30" },
  { field: "oursGas", group: "Economy", registerId: "2026-12-24-weak4-gas-rbob-forward", judgeOn: "2027-06-30" },
];

/**
 * Registered entries that already cover a candidate family on a cell: a try there is marked "already registered", never
 * proposed again. sub "*" = every sub-cell of the group; dim "all" = the whole group.
 */
export const REGISTERED_COVERS: ReadonlyArray<{ families: readonly string[]; group: string; dim: "all" | "sub" | "*"; sub?: string; registerId: string }> = [
  { families: ["recal", "shift", "shrink"], group: "Props", dim: "sub", sub: "*", registerId: "2026-12-24-weak3-props-stat-recalibrated-forward" },
  { families: ["recal", "shift", "shrink"], group: "*", dim: "all", registerId: "2026-12-23-models8-bet-pick-recalibrated-held-out" },
  { families: ["recal", "shrink"], group: "Weather", dim: "sub", sub: "*", registerId: "2026-12-24-weak3-weather-sharpened-forward" },
];
