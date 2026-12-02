import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNetflixRead, matchNetflixQuestion, parseTop10, placings, titleKey } from "./netflix-top10.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://www.netflix.com/tudum/top10/data/all-weeks-global.tsv (2026-12-02): the header, ranks 1 to 3 of
// every list for the two latest weeks, and the #1s of the week before.
const TSV = "week\tcategory\tweekly_rank\tshow_title\tseason_title\tweekly_hours_viewed\truntime\tweekly_views\tcumulative_weeks_in_top_10\n2026-11-29\tFilms (English)\t1\tSteps\tN/A\t36500000\t1.7833\t20500000\t2\n2026-11-29\tFilms (English)\t2\tGuarding Stars\tN/A\t32400000\t1.8333\t17700000\t2\n2026-11-29\tFilms (English)\t3\tThe Mosquito Bowl\tN/A\t29400000\t2.15\t13700000\t1\n2026-11-29\tFilms (Non-English)\t1\tThe Hunchback, Soul of Paris\tN/A\t16900000\t1.7667\t9600000\t1\n2026-11-29\tFilms (Non-English)\t2\tDrishyam: The Conclusion\tN/A\t12000000\t2.45\t4900000\t1\n2026-11-29\tFilms (Non-English)\t3\tNever Surrender\tN/A\t8100000\t2.3167\t3500000\t3\n2026-11-29\tTV (English)\t1\tThe Trials of Karen Read\tThe Trials of Karen Read: Season 1\t31700000\t2.4333\t13000000\t1\n2026-11-29\tTV (English)\t2\tThe Body\tThe Body: Season 1\t42400000\t7.3833\t5700000\t3\n2026-11-29\tTV (English)\t3\tFrom\tFrom: Season 1\t36700000\t8.3333\t4400000\t3\n2026-11-29\tTV (Non-English)\t1\tThe Blue Road\tThe Blue Road: Limited Series\t22100000\t6.1167\t3600000\t2\n2026-11-29\tTV (Non-English)\t2\tThe Law of Beasts\tThe Law of Beasts: Season 1\t8500000\t3.3667\t2500000\t2\n2026-11-29\tTV (Non-English)\t3\tThe Empress\tThe Empress: Season 3\t13300000\t5.9833\t2200000\t3\n2026-11-22\tFilms (English)\t1\tGuarding Stars\tN/A\t50600000\t1.8333\t27600000\t1\n2026-11-22\tFilms (English)\t2\tHeartland\tN/A\t28100000\t1.9\t14800000\t2\n2026-11-22\tFilms (English)\t3\tSteps\tN/A\t20300000\t1.7833\t11400000\t1\n2026-11-22\tFilms (Non-English)\t1\tNever Surrender\tN/A\t26100000\t2.3167\t11300000\t2\n2026-11-22\tFilms (Non-English)\t2\tThe Christmas Switch\tN/A\t12300000\t1.7167\t7200000\t2\n2026-11-22\tFilms (Non-English)\t3\tThe Unthinkable Daughter\tN/A\t7600000\t1.6833\t4500000\t2\n2026-11-22\tTV (English)\t1\tThe Body\tThe Body: Season 1\t70300000\t7.3833\t9500000\t2\n2026-11-22\tTV (English)\t2\tBlack Doves\tBlack Doves: Season 2\t19300000\t5.2\t3700000\t3\n2026-11-22\tTV (English)\t3\tRaw\tRaw: November 16, 2026\t4400000\t1.7833\t2300000\t1\n2026-11-22\tTV (Non-English)\t1\tThe Law of Beasts\tThe Law of Beasts: Season 1\t19600000\t3.3667\t5800000\t1\n2026-11-22\tTV (Non-English)\t2\tMurder in Galicia\tMurder in Galicia: Limited Series\t9700000\t2.2\t4400000\t2\n2026-11-22\tTV (Non-English)\t3\tThe Empress\tThe Empress: Season 3\t25900000\t5.9833\t4300000\t2\n2026-11-15\tFilms (English)\t1\tHeartland\tN/A\t13900000\t1.9\t7300000\t1\n2026-11-15\tFilms (Non-English)\t1\tNever Surrender\tN/A\t25500000\t2.3167\t11000000\t1\n2026-11-15\tTV (English)\t1\tTaken: Natalee Holloway\tTaken: Natalee Holloway: Season 1\t14100000\t1.9667\t7200000\t2\n2026-11-15\tTV (Non-English)\t1\tAnaesthesia\tAnaesthesia: Season 1\t28200000\t6.5667\t4300000\t2\n";

const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "kalshi", title: "Top Netflix movie on Dec 5, 2026?", category: "Entertainment", closesAt: "2026-12-06T04:59:00Z", rules: "",
  outcomes: [{ label: "Steps", price: 0.4 }, { label: "Guarding Stars", price: 0.3 }, { label: "Some Other Film", price: 0.05 }],
  ...over,
});

test("the all-weeks file parses to the latest two weeks", () => {
  const w = parseTop10(TSV);
  assert.ok(w);
  assert.equal(w.latest, "2026-11-29");
  assert.equal(w.previous, "2026-11-22");
  assert.equal(w.rows.length, 24);
  assert.deepEqual(w.rows[0], { week: "2026-11-29", category: "Films (English)", rank: 1, title: "Steps", season: null, hours: 36500000, views: 20500000, weeks: 2 });
  assert.equal(parseTop10("<html>not here</html>"), null);
  assert.equal(parseTop10("a\tb\n1\t2\n"), null);
});

test("matching titles: Kalshi daily, Polymarket weekly; the company and release dates are not rankings", () => {
  assert.deepEqual(matchNetflixQuestion(q()), { kind: "film", daily: true, englishOnly: null });
  assert.deepEqual(matchNetflixQuestion({ title: "Top Netflix show on Nov 17, 2025?", rules: "" }), { kind: "tv", daily: true, englishOnly: null });
  assert.deepEqual(matchNetflixQuestion({ title: "#1 English movie on Netflix this week?", rules: "Resolves per netflix.com/tudum/top10 Global Top 10, Films (English)." }), { kind: "film", daily: false, englishOnly: true });
  for (const t of [
    "Netflix earnings beat?",
    "Netflix subscriber count above 320M in Q4?",
    "Netflix Streaming Subscription price increase in 2025?",
    "What will Netflix, Inc. say during their next earnings call?",
    "New \"Stranger Things\" episode released by...?",
    "Netflix top gainer in the S&P 500 this week?: Netflix stock",
    "Top Spotify song this week?",
    "Netflix Top Executive to resign?",
    "Netflix #1 song?",
    "Will Netflix be the top streamer by subscribers?",
  ]) assert.equal(matchNetflixQuestion({ title: t, rules: "" }), null, t);
});

test("placings find each named title, across seasons, and the week before", () => {
  const w = parseTop10(TSV)!;
  const p = placings(w, { kind: "film", daily: false, englishOnly: null }, q().outcomes);
  assert.equal(p[0].now?.rank, 1);
  assert.equal(p[0].before?.rank, 3);
  assert.equal(p[1].now?.rank, 2);
  assert.equal(p[1].before?.rank, 1);
  assert.equal(p[2].now, null);
  // A show named by its season title, and a film label not matched against TV lists.
  const tv = placings(w, { kind: "tv", daily: false, englishOnly: null }, [{ label: "The Body: Season 1" }, { label: "Steps" }]);
  assert.equal(tv[0].now?.rank, 2);
  assert.equal(tv[1].now, null);
  assert.equal(titleKey("The Hunchback, Soul of Paris"), "hunchback soul of paris");
  // A yes/no question: "Yes" and "No" are not titles; the title the question names is looked up instead.
  const yn = placings(w, { kind: "any", daily: false, englishOnly: null }, [{ label: "Yes" }, { label: "No" }], "Will The Body be #1 on Netflix this week?");
  assert.equal(yn.length, 1);
  assert.equal(yn[0].label, "The Body");
  assert.equal(yn[0].now?.rank, 2);
});

test("read: the #1 of each list, each outcome's place, the daily caution, no chance", () => {
  const w = parseTop10(TSV)!;
  const read = buildNetflixRead(q(), w, matchNetflixQuestion(q())!, NOW);
  assert.equal(read.id, "netflix-top10");
  assert.equal(read.chance, undefined);
  assert.equal(read.label, "Netflix's worldwide Top 10, week to Sunday Nov 29");
  assert.equal(read.value, "Films (English): Steps (20.5 million views); Films (Non-English): The Hunchback, Soul of Paris (9.6 million views)");
  assert.match(read.detail, /Steps: #1 in Films \(English\), 20\.5 million views; the week before #3, 11\.4 million views/);
  assert.match(read.detail, /Some Other Film: not in this week's lists under that name/);
  assert.match(read.detail, /asks about one day/);
  assert.equal(read.url, "https://www.netflix.com/tudum/top10");
});
