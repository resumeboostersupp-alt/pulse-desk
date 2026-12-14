import { test } from "node:test";
import assert from "node:assert/strict";
import { claimOf, cleanTitle, splitWill } from "./claim.ts";
import { foldCopies, halfLifeHours, jaccard, moodOf, type MoodStory } from "./mood.ts";

const ev = (title: string, labels: string[], subject = "Politics") => ({ title, subject, closesAt: null, outcomes: labels.map((label, i) => ({ id: `o${i}`, label })) });

test("claims: a question becomes a sentence a headline can be tested against", () => {
  assert.equal(cleanTitle("Will Rahm Emanuel announce a presidential run? (2028)"), "Will Rahm Emanuel announce a presidential run");
  assert.deepEqual(splitWill("the Fed cut rates in January"), { subject: "the Fed", rest: "cut rates in January" });
  assert.deepEqual(splitWill("Tesla and SpaceX merge"), { subject: "Tesla and SpaceX", rest: "merge" });
  const e = ev("When will Tesla and SpaceX merge? (Corporate announcement)", ["Before 2028"], "Economy");
  assert.deepEqual(claimOf(e, e.outcomes[0]), { frame: "event", pro: "Tesla and SpaceX will merge before 2028.", con: "Tesla and SpaceX will not merge before 2028." });
  const g = ev("Navy vs Army (NAVY vs ARMY (Dec 12))", ["Navy", "Army"], "Sports");
  assert.equal(claimOf(g, g.outcomes[0])?.pro, "Navy will win the game.");
  const r = ev("How many Fed rate cuts in 2026?", ["0 (0 bps)"], "Economy");
  assert.deepEqual(claimOf(r, r.outcomes[0]), { frame: "rates", pro: "The Fed will not cut interest rates.", con: "The Fed will cut interest rates." });
  const b = ev("What price will Bitcoin hit on December 8?", ["↓ 46,000"], "Crypto");
  assert.equal(claimOf(b, b.outcomes[0])?.pro, "The price of Bitcoin will fall.");
  const w = ev("Who will be Trump's next Press Secretary? (Before Jan 20, 2027)", ["Mike Waltz", "Karoline Leavitt"]);
  assert.equal(claimOf(w, w.outcomes[0])?.pro, "Mike Waltz will be Trump's next Press Secretary.");
});

test("claims: no claim where a headline cannot say yes or no (ranges, totals, weather, someone else's pardon)", () => {
  const range = ev("Bitcoin price at the end of 2026 (On Jan 1, 2027 at 12am EST)", ["45,000 to 49,999.99"], "Crypto");
  assert.equal(claimOf(range, range.outcomes[0]), null);
  const total = ev("Purdue vs Wisconsin: Point Total (PUR vs WIS (Dec 8))", ["Over 139.5 points"], "Sports");
  assert.equal(claimOf(total, total.outcomes[0]), null);
  const weather = ev("Highest temperature in Miami on Dec 12, 2026? (On Dec 12, 2026)", ["79° to 80°"], "Weather");
  assert.equal(claimOf(weather, weather.outcomes[0]), null);
  const pardon = ev("Who will Trump pardon before 2027?", ["Jensen Huang", "Someone Else"]);
  assert.equal(claimOf(pardon, pardon.outcomes[0]), null);
});

const NOW = Date.parse("2026-12-14T12:00:00Z");
const H = 3600_000;
const st = (id: string, title: string, outlet: string, hoursAgo: number, stance: MoodStory["stance"], tier: 1 | 2 | 3 = 1): MoodStory => ({ newsId: id, title, outlet, tier, firstSeen: NOW - hoursAgo * H, stance });

test("mood: the window follows the question's horizon", () => {
  assert.equal(halfLifeHours(NOW + 8 * H, NOW), 6, "a game tonight: 6 hours, the floor");
  assert.equal(halfLifeHours(NOW + 10 * 24 * H, NOW), 60);
  assert.equal(halfLifeHours(NOW + 400 * 24 * H, NOW), 168, "an election next year: 7 days, the cap");
  assert.equal(halfLifeHours(null, NOW), 168);
});

test("mood: copies of one story count once; the first seen stands", () => {
  assert.ok(jaccard("Fed raises rates by a quarter point", "Fed raises rates by a quarter point, lifting benchmark") >= 0.6);
  const { kept, folded } = foldCopies([st("b", "Fed raises rates by a quarter point, lifting benchmark", "B", 2, "yes"), st("a", "Fed raises rates by a quarter point", "A", 3, "yes"), st("c", "Powell speaks on the economy", "C", 1, "neutral")]);
  assert.deepEqual(kept.map((s) => s.newsId), ["a", "c"]);
  assert.equal(folded, 1);
});

test("mood: the plain line counts stories, caps one outlet at two, and says 'new today'", () => {
  const stories = [
    st("1", "Le Pen still ahead in new poll", "Reuters", 2, "yes"),
    st("2", "Le Pen widens lead among young voters", "Le Monde", 5, "yes"),
    st("3", "Rival gains ground but Le Pen leads", "Politico", 30, "yes"),
    st("4", "Le Pen tops first-round survey", "AFP", 50, "yes"),
    st("5", "Debate set for March", "AFP", 60, "neutral"),
    st("6", "Another AFP piece on the campaign trail", "AFP", 70, "neutral"),
    st("7", "Le Pen trails in runoff scenario", "Bloomberg", 80, "no"),
  ];
  const m = moodOf({ outcomeId: "o1", label: "Marine Le Pen", stories, closesAt: NOW + 120 * 24 * H, now: NOW, source: "rules-v1" });
  assert.equal(m.n, 6);
  assert.equal(m.capped, 1, "AFP's third story is left out");
  assert.equal(m.word, "leans yes");
  assert.equal(m.line, 'Recent coverage leans toward "Marine Le Pen": 4 of 6 articles, 2 new today.');
  assert.equal(m.tested, false);
  assert.ok(m.score != null && m.score > 0);
  assert.equal(m.dispersion, 0.2);
});

test("mood: none and thin say so plainly; a Yes/No question reads 'toward Yes'", () => {
  assert.equal(moodOf({ outcomeId: null, label: "Yes", stories: [], closesAt: NOW + 30 * 24 * H, now: NOW, source: "rules-v1" }).line, "No matched coverage in the last 21 days.");
  const thin = moodOf({ outcomeId: null, label: "Yes", stories: [st("1", "Shutdown talks continue", "Reuters", 3, "neutral")], closesAt: NOW + 30 * 24 * H, now: NOW, source: "rules-v1" });
  assert.equal(thin.word, "thin");
  assert.match(thin.line, /^Thin coverage: 1 matched article in the last 21 days/);
  const no = moodOf({ outcomeId: null, label: "Yes", stories: [st("1", "Talks collapse", "Reuters", 3, "no"), st("2", "Deal called off", "AP", 4, "no"), st("3", "Sides far apart", "BBC", 5, "neutral")], closesAt: NOW + 30 * 24 * H, now: NOW, source: "rules-v1" });
  assert.equal(no.line, "Recent coverage leans against Yes: 2 of 3 articles, 3 new today.");
});

test("mood: point in time: a story first seen after `now` is not known yet; a game ignores last week's stories", () => {
  const later = { ...st("x", "Team wins", "Reuters", 0, "yes"), firstSeen: NOW + H };
  assert.equal(moodOf({ outcomeId: "o0", label: "Navy", stories: [later], closesAt: NOW + 6 * H, now: NOW, source: "rules-v1" }).n, 0);
  assert.equal(moodOf({ outcomeId: "o0", label: "Navy", stories: [st("old", "Navy looks strong", "Reuters", 40, "yes")], closesAt: NOW + 6 * H, now: NOW, source: "rules-v1" }).n, 0, "18-hour window for a game tonight");
});

test("mood: buzz is today's links against the event's own usual day, only with 3 earlier days", () => {
  const links = [NOW - 1 * H, NOW - 2 * H, NOW - 3 * H, NOW - 4 * H, NOW - 30 * H, NOW - 54 * H, NOW - 78 * H, NOW - 102 * H];
  const m = moodOf({ outcomeId: null, label: "Yes", stories: [], closesAt: null, now: NOW, source: "rules-v1", eventLinkTimes: links });
  assert.equal(m.buzz?.today, 4);
  assert.equal(m.buzz?.days, 4);
  assert.equal(m.buzz?.usual, 1);
  assert.equal(m.buzz?.ratio, 4);
  const short = moodOf({ outcomeId: null, label: "Yes", stories: [], closesAt: null, now: NOW, source: "rules-v1", eventLinkTimes: [NOW - H, NOW - 30 * H] });
  assert.equal(short.buzz?.ratio, null);
});

test("card: the focus outcome's mood with its evidence from the card's own stories; a card with none says so", async () => {
  const { cardMood, noMoodLine } = await import("./card.ts");
  const stories = [st("id-a", "Le Pen still ahead", "Reuters", 2, "yes"), st("id-b", "Le Pen tops survey", "AFP", 5, "yes"), st("id-c", "Debate set", "BBC", 6, "neutral")];
  const mA = moodOf({ outcomeId: "A", label: "Marine Le Pen", stories, closesAt: null, now: NOW, source: "rules-v1" });
  const mB = moodOf({ outcomeId: "B", label: "Jordan Bardella", stories: [], closesAt: null, now: NOW, source: "rules-v1" });
  const articles = [{ title: "Le Pen still ahead", outlet: "Reuters", url: "u-a", at: "x" }, { title: "Le Pen tops survey", outlet: "AFP", url: "u-b", at: "x" }];
  const idOf = (u: string) => (u === "u-a" ? "id-a" : u === "u-b" ? "id-b" : "?");
  const c = cardMood({ moods: [mA, mB], source: "rules-v1" }, articles, idOf, "A")!;
  assert.equal(c.badge, "not tested yet");
  assert.equal(c.tested, false);
  assert.deepEqual(c.evidence.map((e) => e.url).sort(), ["u-a", "u-b"]);
  assert.equal(cardMood({ moods: [mA, mB], source: "rules-v1" }, articles, idOf, "B")!.line, "No matched coverage in the last 21 days.");
  assert.equal(cardMood(undefined, articles, idOf, "A"), null);
  assert.equal(noMoodLine("none"), "Coverage mood: no matched coverage yet.");
});
