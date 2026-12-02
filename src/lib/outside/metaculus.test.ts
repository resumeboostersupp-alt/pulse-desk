import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ENV_NAME, DAILY_CALLS, matchPosts, metaculusReader, pageUrl, parsePosts, resetMetaculusState, toRead } from "./metaculus.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 2, 12);
const FAKE = "fixture-token-0000";

// Shaped as GET /api/posts/ in Metaculus's openapi.yml (github.com/Metaculus/metaculus, docs/openapi.yml).
const post = (id: number, title: string, over: Record<string, unknown> = {}, latest: unknown = undefined) => ({
  id, title, short_title: "", slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
  status: "open", scheduled_close_time: "2026-12-31T00:00:00Z", scheduled_resolve_time: "2027-01-01T00:00:00Z", nr_forecasters: 210,
  question: {
    id: id + 1, title, type: "binary", status: "open",
    scheduled_close_time: "2026-12-31T00:00:00Z", scheduled_resolve_time: "2027-01-01T00:00:00Z",
    aggregations: {
      recency_weighted: {
        history: null,
        latest: latest === undefined
          ? { start_time: 1796200000.5, end_time: null, forecaster_count: 205, interval_lower_bounds: [0.22], centers: [0.31], interval_upper_bounds: [0.4], means: null, histogram: null }
          : latest,
      },
    },
  },
  ...over,
});
const BODY = {
  next: null,
  previous: null,
  results: [
    post(41001, "Will SpaceX's Starship reach orbit before 2027?"),
    // A restricted account's answer: the same keys, the Community Prediction nulled.
    post(41002, "Will the US announce a recession in 2026?", {}, null),
    post(41003, "Will Starship explode on the pad in 2026?"),
    { id: "bad", title: 4 },
  ],
};

const q = (title: string, over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title, category: "Science", closesAt: "2026-12-31T05:00:00Z", rules: "",
  outcomes: [{ label: "Yes", price: 0.2 }, { label: "No", price: 0.8 }],
  ...over,
});

let calls: Array<{ url: string; headers: Record<string, string> }> = [];
const realFetch = globalThis.fetch;
function stub(status: number, body: unknown) {
  calls = [];
  globalThis.fetch = (async (input: unknown, init?: { headers?: Record<string, string> }) => {
    calls.push({ url: String(input), headers: { ...(init?.headers ?? {}) } });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

beforeEach(() => {
  resetMetaculusState();
  delete process.env[ENV_NAME];
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env[ENV_NAME];
});

test("parsing: binary Community Prediction, withheld figures and odd shapes", () => {
  const posts = parsePosts(BODY);
  assert.equal(posts.length, 3);
  assert.equal(posts[0].cp, 0.31);
  assert.equal(posts[0].forecasters, 205);
  assert.equal(posts[1].cp, null, "a null latest (restricted account) gives no figure");
  assert.equal(pageUrl(posts[0]), "https://www.metaculus.com/questions/41001/will-spacex-s-starship-reach-orbit-before-2027/");
  assert.deepEqual(parsePosts(null), []);
  assert.deepEqual(parsePosts({ results: "x" }), []);
  const numeric = parsePosts({ results: [post(5, "How many launches in 2026?", {}, { centers: [0.4, 0.5] })] });
  assert.equal(numeric[0].cp, null, "two centres is not a binary figure");
});

test("matching is strict on wording and dates", () => {
  const posts = parsePosts(BODY);
  const m = matchPosts(q("Will Starship reach orbit before 2027?"), posts);
  // "SpaceX" is an extra content word on Metaculus's side: the titles do not agree.
  assert.equal(m.length, 0);
  const same = matchPosts(q("Will SpaceX Starship reach orbit before 2027?"), posts);
  assert.equal(same.length, 1);
  assert.equal(same[0].datesAgree, true);
  const late = matchPosts(q("Will SpaceX Starship reach orbit before 2027?", { closesAt: "2026-06-30T00:00:00Z" }), posts);
  assert.equal(late[0].datesAgree, false);
  assert.equal(matchPosts(q("Will the US announce a recession in 2026?"), posts).length, 0, "no figure, no match");
});

test("must NOT match: a different year, the opposite direction, or a different event of the same names", () => {
  const posts = parsePosts(BODY);
  assert.equal(matchPosts(q("Will SpaceX Starship reach orbit before 2028?", { closesAt: "2027-12-31T05:00:00Z" }), posts).length, 0, "another year");
  assert.equal(matchPosts(q("Will SpaceX Starship not reach orbit before 2027?"), posts).length, 0, "negated");
  assert.equal(matchPosts(q("Will SpaceX Starship explode on the pad in 2026?"), posts).length, 0, "extra word SpaceX");
  assert.equal(matchPosts(q("Will Starship land on the Moon before 2027?"), posts).length, 0, "another event");
});

test("a chance only for a yes/no question whose dates agree", () => {
  const posts = parsePosts(BODY);
  const [hit] = matchPosts(q("Will SpaceX Starship reach orbit before 2027?"), posts);
  const read = toRead(q("Will SpaceX Starship reach orbit before 2027?"), hit, NOW);
  assert.equal(read.chance, 0.31);
  assert.equal(read.chanceFor, "Yes");
  assert.match(read.detail, /11 points higher/);
  const multi = q("Will SpaceX Starship reach orbit before 2027?", { outcomes: [{ label: "January", price: null }, { label: "February", price: null }] });
  const ctx = toRead(multi, matchPosts(multi, posts)[0], NOW);
  assert.equal(ctx.chance, undefined);
  assert.match(ctx.detail, /context only/);
  const lateQ = q("Will SpaceX Starship reach orbit before 2027?", { closesAt: "2026-06-30T00:00:00Z" });
  assert.equal(toRead(lateQ, matchPosts(lateQ, posts)[0], NOW).chance, undefined);
});

test("no token: nothing is asked", async () => {
  stub(200, BODY);
  assert.deepEqual(await metaculusReader(q("Will SpaceX Starship reach orbit before 2027?"), NOW), []);
  assert.equal(calls.length, 0);
});

test("with a token: header only, cached, and never in the read", async () => {
  process.env[ENV_NAME] = FAKE;
  stub(200, BODY);
  const reads = await metaculusReader(q("Will SpaceX Starship reach orbit before 2027?"), NOW);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.Authorization, `Token ${FAKE}`);
  assert.ok(!calls[0].url.includes(FAKE));
  assert.match(calls[0].url, /^https:\/\/www\.metaculus\.com\/api\/posts\/\?search=.+&statuses=open&forecast_type=binary&with_cp=true&limit=10$/);
  assert.equal(reads.length, 1);
  assert.equal(reads[0].chance, 0.31);
  assert.ok(!JSON.stringify(reads).includes(FAKE));
  assert.ok(!reads[0].url.includes("/api/"));
  await metaculusReader(q("Will SpaceX Starship reach orbit before 2027?"), NOW + 3600_000);
  assert.equal(calls.length, 1, "kept six hours");
  assert.deepEqual(await metaculusReader(q("Lakers vs. Celtics"), NOW), []);
  assert.equal(calls.length, 1);
});

test("a 403 or 429 stops the host; the daily cap holds", async () => {
  process.env[ENV_NAME] = FAKE;
  stub(403, { detail: "Authentication credentials were not provided." });
  assert.deepEqual(await metaculusReader(q("Will SpaceX Starship reach orbit before 2027?"), NOW), []);
  assert.deepEqual(await metaculusReader(q("Will Apple release a foldable iPhone in 2026?"), NOW), []);
  assert.equal(calls.length, 1);

  resetMetaculusState();
  stub(400, { detail: "malformed" });
  assert.deepEqual(await metaculusReader(q("Will SpaceX Starship reach orbit before 2027?"), NOW), []);
  assert.deepEqual(await metaculusReader(q("Will Apple release a foldable iPhone in 2026?"), NOW), []);
  assert.equal(calls.length, 1, "a 400 (the gateway refusing the request's form) stops it too");

  resetMetaculusState();
  stub(500, null);
  for (let i = 0; i < DAILY_CALLS + 3; i++) await metaculusReader(q(`Will SpaceX Starship reach orbit before ${2030 + i}?`), NOW);
  assert.equal(calls.length, DAILY_CALLS);
});
