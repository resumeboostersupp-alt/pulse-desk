import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRtRead, filmKey, matchRtQuestion, parseFilmPage, parseSearch, pickFilm, rangesHolding } from "./rotten-tomatoes.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://www.rottentomatoes.com/search?search=Artificial (2026-12-02): the Movies group with its first
// three rows (images dropped) and the start of the TV group.
const SEARCH = `<search-page-result data-qa="search-result" skeleton="panel" type="movie"><h2 class="unset" slot="title" data-qa="search-result-title"><rt-text context="heading" size="1.25"> Movies </rt-text></h2><ul slot="list">
<search-page-media-row skeleton="panel" cast="Andrew Garfield,Billie Lourd,Monica Barbaro" data-qa="data-row" end-year="" release-year="2026" start-year="" tomatometer-is-certified="false" tomatometer-score="93" tomatometer-sentiment="POSITIVE"><a href="https://www.rottentomatoes.com/m/artificial_2026" class="unset" data-qa="thumbnail-link" slot="thumbnail"></a><a href="https://www.rottentomatoes.com/m/artificial_2026" class="unset" data-qa="info-name" slot="title">
    Artificial
</a></search-page-media-row>
<search-page-media-row skeleton="panel" cast="Haley Joel Osment,Jude Law,Frances O&#39;Connor" data-qa="data-row" end-year="" release-year="2001" start-year="" tomatometer-is-certified="true" tomatometer-score="76" tomatometer-sentiment="POSITIVE"><a href="https://www.rottentomatoes.com/m/ai_artificial_intelligence" class="unset" data-qa="info-name" slot="title">
    A.I.: Artificial Intelligence
</a></search-page-media-row>
<search-page-media-row skeleton="panel" cast="Nate Olson,Henriette Soderlind,Lance Karasti" data-qa="data-row" end-year="" release-year="2016" start-year="" tomatometer-is-certified="false" tomatometer-score="" tomatometer-sentiment=""><a href="https://www.rottentomatoes.com/m/artificial" class="unset" data-qa="info-name" slot="title">
    Artificial
</a></search-page-media-row>
</ul></search-page-result>
<search-page-result data-qa="search-result" skeleton="panel" type="tvSeries"><ul slot="list"><search-page-media-row release-year=""><a href="https://www.rottentomatoes.com/tv/artificial_intelligence" class="unset" data-qa="info-name" slot="title">Artificial Intelligence</a></search-page-media-row></ul></search-page-result>`;

// Trimmed from https://www.rottentomatoes.com/m/artificial_2026 (2026-12-02): the scorecard JSON (description, ticket
// button and image dropped) and the "vanity" JSON.
const PAGE = `<html><head><title>Artificial | Rotten Tomatoes</title></head><body><script id="media-scorecard-json" data-json="mediaScorecard" type="application/json">{"audienceScore": {"bandedRatingCount": "0 Verified Ratings", "certified": false, "title": "Popcornmeter"}, "criticsScore": {"averageRating": "7.70", "certified": false, "likedCount": 43, "notLikedCount": 3, "ratingCount": 46, "reviewCount": 46, "reviewsPageUrl": "/m/artificial_2026/reviews", "scorePercent": "93%", "sentiment": "POSITIVE", "title": "Tomatometer"}, "hideAudienceScore": false, "overlay": {"audienceAll": {"bandedRatingCount": "0 Ratings", "certified": false, "title": "Popcornmeter", "scoreLinkUrl": "/m/artificial_2026/reviews/all-audience"}, "audienceTitle": "Popcornmeter", "audienceVerified": {"bandedRatingCount": "0 Verified Ratings", "certified": false, "title": "Popcornmeter", "scoreLinkUrl": "/m/artificial_2026/reviews/verified-audience"}, "criticsAll": {"averageRating": "7.70", "certified": false, "likedCount": 43, "notLikedCount": 3, "ratingCount": 46, "reviewCount": 46, "reviewsPageUrl": "/m/artificial_2026/reviews", "scorePercent": "93%", "sentiment": "POSITIVE", "title": "Tomatometer", "scoreLinkUrl": "/m/artificial_2026/reviews/all-critics", "scoreLinkText": "46 Reviews"}, "criticsTitle": "Tomatometer", "criticsTop": {"certified": false, "likedCount": 17, "notLikedCount": 1, "ratingCount": 18, "reviewCount": 18, "scorePercent": "94%", "sentiment": "POSITIVE", "title": "Tomatometer"}, "hasAudienceAll": false, "hasAudienceVerified": false, "hasCriticsAll": true, "hasCriticsTop": true, "mediaType": "Movie"}}</script>
<script data-json="vanity" type="application/json">{"emsId":"8b6666bf-1c00-42a3-b9e7-33c722f8801b","href":"/m/artificial_2026","lifecycleWindow":{"date":"2026-12-25","lifecycle":"PRESALE_TICKETS"},"title":"Artificial","type":"movie","value":"artificial_2026","parents":[],"mediaType":"Movie"}</script></body></html>`;

const RULES = "This market will resolve to \"Yes\" if the displayed Rotten Tomatoes \"All Critics\" Tomatometer score for Artificial is at least equal to the specified number at 10:00 AM ET on January 11, 2027. Otherwise, this market will resolve to \"No\".";
const POP_RULES = "This market will resolve to \"Yes\" if the displayed Rotten Tomatoes \"Verified Audiences\" Popcornmeter score for Dune: Part Three is at least equal to the specified number at 10:00 AM ET on December 21, 2026.";
const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "\"Artificial\" Rotten Tomatoes Score?: 90+", category: "Movies", closesAt: "2027-01-11T15:00:00Z", rules: RULES,
  outcomes: [{ label: "90+", price: 0.305 }],
  ...over,
});

test("search page: movies only, with year and score", () => {
  const hits = parseSearch(SEARCH);
  assert.equal(hits.length, 3);
  assert.deepEqual(hits[0], { href: "/m/artificial_2026", name: "Artificial", year: 2026, score: 93 });
  assert.equal(hits[2].score, null);
  assert.ok(!hits.some((h) => h.href.startsWith("/tv/")));
  assert.deepEqual(parseSearch("<html>Just a moment...</html>"), []);
});

test("the film is picked by exact title and a year near the question's close", () => {
  const hits = parseSearch(SEARCH);
  assert.equal(pickFilm(hits, "Artificial", "2027-01-11T15:00:00Z", NOW)?.href, "/m/artificial_2026");
  // Same name, no film of a near year: nothing.
  assert.equal(pickFilm(hits, "Artificial", "2030-01-01T00:00:00Z", NOW), null);
  // A longer title that only contains the name is not the film.
  assert.equal(pickFilm(hits, "Artificial Intelligence", "2027-01-11T15:00:00Z", NOW), null);
  assert.equal(filmKey("The Conjuring: Last Rites"), "conjuring last rites");
  // From the search for "Behemoth!" (2026-12-02): a leading "The" tells two near-year films apart.
  const beh = [
    { href: "/m/behemoth_2026", name: "Behemoth!", year: 2026, score: 80 },
    { href: "/m/behemoth_2021", name: "Behemoth", year: 2021, score: 20 },
    { href: "/m/the_behemoth", name: "The Behemoth", year: 2025, score: null },
  ];
  assert.equal(pickFilm(beh, "Behemoth!", "2026-12-07T15:00:00Z", NOW)?.href, "/m/behemoth_2026");
  assert.equal(pickFilm(beh, "The Behemoth", "2026-12-07T15:00:00Z", NOW)?.href, "/m/the_behemoth");
  // Two films of the same name in the two near years: nothing.
  assert.equal(pickFilm([...beh, { href: "/m/behemoth_2025", name: "Behemoth", year: 2025, score: 50 }], "Behemoth!", "2026-12-07T15:00:00Z", NOW), null);
});

test("film page scores parse", () => {
  const s = parseFilmPage(PAGE, "/m/artificial_2026");
  assert.ok(s);
  assert.equal(s.name, "Artificial");
  assert.equal(s.released, "2026-12-25");
  assert.deepEqual(s.critics, { score: 93, reviews: 46, liked: 43, notLiked: 3 });
  assert.deepEqual(s.audienceVerified, { score: null, count: "0 Verified Ratings" });
  assert.equal(parseFilmPage("<html>Access denied</html>", "/m/x"), null);
  assert.equal(parseFilmPage(PAGE.replace("{\"audienceScore\"", "{oops"), "/m/x"), null);
});

test("matching: Polymarket ladder rungs, Kalshi titles and the Popcornmeter", () => {
  assert.deepEqual(matchRtQuestion(q()), { film: "Artificial", meter: "critics" });
  assert.deepEqual(matchRtQuestion({ title: "Anaconda Rotten Tomatoes score?", rules: "" }), { film: "Anaconda", meter: "critics" });
  assert.deepEqual(matchRtQuestion({ title: "Mission: Impossible – The Final Reckoning Rotten Tomatoes score?", rules: "" }), { film: "Mission: Impossible – The Final Reckoning", meter: "critics" });
  assert.deepEqual(matchRtQuestion({ title: "\"Dune: Part Three\" Popcornmeter Score?: 80+", rules: POP_RULES }), { film: "Dune: Part Three", meter: "audience-verified" });
});

test("read: score, review count, the range it is in, and no chance", () => {
  const read = buildRtRead(q(), matchRtQuestion(q())!, parseFilmPage(PAGE, "/m/artificial_2026")!, NOW)!;
  assert.equal(read.id, "rotten-tomatoes");
  assert.equal(read.chance, undefined);
  assert.equal(read.value, "93% from 46 reviews (43 positive, 3 negative)");
  assert.match(read.detail, /The score now is in "90\+"/);
  assert.match(read.detail, /about 2 points off/);
  assert.match(read.detail, /Exactly, 43 of 46 is 93\.5%, which the page shows rounded to 93%/);
  assert.match(read.detail, /starting point, not the result/);
  assert.equal(read.url, "https://www.rottentomatoes.com/m/artificial_2026");
  const above = buildRtRead(q({ outcomes: [{ label: "94+", price: 0.13 }] }), matchRtQuestion(q())!, parseFilmPage(PAGE, "/m/artificial_2026")!, NOW)!;
  assert.match(above.detail, /none of this question's ranges/);
  assert.deepEqual(rangesHolding(93, [{ label: "Above 90" }, { label: "85-89" }, { label: "Below 85" }]), { parsed: 3, holding: ["Above 90"] });
  // Popcornmeter with no ratings yet says so.
  const pop = q({ title: "\"Artificial\" Popcornmeter Score?: 80+", rules: POP_RULES.replace("Dune: Part Three", "Artificial") });
  const pr = buildRtRead(pop, matchRtQuestion(pop)!, parseFilmPage(PAGE, "/m/artificial_2026")!, NOW)!;
  assert.match(pr.value, /No Verified Audiences Popcornmeter yet/);
});

test("titles that must NOT match", () => {
  for (const over of [
    { title: "\"Avengers: Doomsday\" Opening Weekend Box Office", rules: "Resolves on The Numbers." },
    { title: "Which movie has the higher Rotten Tomatoes score?", rules: "Compares two films' Tomatometer." },
    { title: "\"Dune: Part Three\" vs \"Avengers: Doomsday\" Rotten Tomatoes score?", rules: "" },
    { title: "\"Stranger Things\" Season 5 Rotten Tomatoes Score?", rules: "Tomatometer for the season." },
    { title: "\"Artificial\" Rotten Tomatoes Score?: 90+", rules: "Resolves on the Top Critics Tomatometer." },
    { title: "Will Rotten Tomatoes be sold in 2026?", rules: "" },
    { title: "Highest grossing movie in 2026?", rules: "Box Office Mojo." },
    { title: "\"Alien: Earth\" Rotten Tomatoes score?", rules: "the Tomatometer for the TV series Alien: Earth Season 1" },
  ]) assert.equal(matchRtQuestion(over), null, over.title);
});
