// algo21 item 6: the 16 overlapping tests that end at their next look (register 2026-12-29-algo21-overlapping-tests-end,
// the owner's yes of 2026-12-29). Pure: which test, which look, why in a visitor's words, which stored chances of its own
// stop with it, and which other tests must have been read first because they read those chances too. A test holds this list
// to the register entry. Who uses it: the look route (no later look), the writers (no new rows), the calendar, the ledger.

export const STOPS_ID = "2026-12-29-algo21-overlapping-tests-end";
export type Stop = {
  id: string; /** its next look */ look: string; /** the overlap, in a visitor's words */ why: string;
  /** its own chances on the ledger's rows, each with the field that says why it is silent */ fields?: ReadonlyArray<readonly [field: string, why: string]>;
  /** other tests that read those chances: they are written until these have been read too */ until?: readonly string[];
  /** a reading with later dates needs the rows: they never stop here */ keep?: string;
};
const NBM = "2026-12-26-bp5-weather-nbm-centre-forward", FAMILY = "2026-12-28-algo7-weather-family-one-count";
const INJ1 = "2026-12-24-weak4-props-injury-news-forward", INJ2 = "2026-12-25-models5-props-injury-team-week-forward", INJ3 = "2026-12-25-models3-props-injury-late-forward";
const injury = "it is one of three versions of the same idea, the injury report", late = "it asks whether the price later moves our way";

export const STOPS: readonly Stop[] = [
  { id: "2026-12-28-algo5-weather-width-forward", look: "2027-03-31", why: "the test of everything together uses the same input", fields: [["oursWidth", "oursWidthWhy"]], keep: FAMILY },
  { id: "2026-12-28-algo5-weather-which-model-forward", look: "2027-03-31", why: "the test of everything together uses the same input", fields: [["oursModels", "oursModelsWhy"]], keep: FAMILY },
  { id: "2026-12-24-models1-weather-nws-blend-forward", look: "2027-02-15", why: "another test does the same with a forecast made for the station itself", fields: [["oursNws", "oursNwsWhy"]], until: ["2026-12-25-models3-weather-voices-ensemble-forward", NBM] },
  { id: "2026-12-25-models3-weather-voices-ensemble-forward", look: "2027-02-28", why: "the forecasts it averages are already in tests of their own", fields: [["oursEns", "oursEnsWhy"]], until: [NBM] },
  { id: "2026-12-24-weak4-weather-observed-today-forward", look: "2027-02-15", why: "the morning Weather test already carries today's reading so far", fields: [["oursObs", "oursObsWhy"]] },
  { id: "2026-12-24-weak3-weather-sharpened-forward", look: "2027-02-15", why: "the learning rule already holds a sharpened copy of our chance" },
  { id: "2026-12-27-algo3-clv-leads-weather-forward", look: "2027-01-20", why: `${late}, on contracts whose results other Weather tests read directly` },
  { id: INJ1, look: "2027-02-15", why: injury, fields: [["oursInj", "injWhy"]], until: [INJ2, INJ3] },
  { id: INJ2, look: "2027-02-15", why: injury, fields: [["oursInj2", "inj2Why"]], until: [INJ1, INJ3] },
  { id: INJ3, look: "2027-02-15", why: injury, until: [INJ1, INJ2] },
  { id: "2026-12-26-bp3-props-book-v2-forward", look: "2027-02-16", why: "it is a second version of the sportsbook line test, on the same rows", fields: [["oursBook2", "oursBook2Why"]] },
  { id: "2026-12-24-weak3-props-stat-recalibrated-forward", look: "2027-02-15", why: "the learning rule already holds a corrected copy of our chance" },
  { id: "2026-12-27-algo3-clv-leads-props-forward", look: "2027-01-27", why: `${late}, as a second test does` },
  { id: "2026-12-27-algo4-clv-v2-props-last-price-forward", look: "2027-01-30", why: `${late}, as a second test does` },
  { id: "2026-12-27-algo2-learning-rule-forward", look: "2027-02-20", why: "it blends copies of our own chance that are tested one by one" },
  { id: "2026-12-24-weak4-rain-month-forward", look: "2027-06-30", why: "a second version asks the same question and is still being written" },
];
const BY_ID = new Map(STOPS.map((s) => [s.id, s]));
export const stopOf = (id: string): Stop | null => BY_ID.get(id) ?? null;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const longDay = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
/** What the Tests list adds to one of the 16 while it is open. */
export const stopWords = (s: Stop) => `This test ends at its next result date, ${longDay(s.look)}: ${s.why}. It is read once more by its own rule and the answer is kept.`;
export const ENDED_WHY = "the entry ended at its look, by the owner's decision of 2026-12-29: no further look";

/** Which of the 16 may stop writing, from the tests whose answer is kept. */
export function endedOf(read: ReadonlySet<string>): Set<string> {
  return new Set(STOPS.filter((s) => !s.keep && read.has(s.id) && (s.until ?? []).every((x) => read.has(x))).map((s) => s.id));
}
/** A stored row's detail with an ended test's chance taken out and the reason in its place. The shown chance and the price are never touched. */
export function endedDetail(detail: string, ended: ReadonlySet<string>): string {
  const gone = STOPS.filter((s) => ended.has(s.id)).flatMap((s) => s.fields ?? []).filter(([f]) => detail.includes(`"${f}":`));
  if (!gone.length) return detail;
  const d = JSON.parse(detail) as Record<string, unknown>;
  for (const [f, why] of gone) { d[f] = null; d[why] = `switched off: its test ended (${STOPS_ID})`; }
  return JSON.stringify(d);
}
