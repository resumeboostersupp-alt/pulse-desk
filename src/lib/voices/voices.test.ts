// sent1: the voices readers. Every post, comment, name and number here is made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FEED_RULES } from "../feed-classes.ts";
import { FEED_MAX_AGE_HOURS } from "../source-watch.ts";
import { migratedDb } from "../test-pglite.ts";
import { bankOf, bankWriting, bisSpeeches, blank, clockOf, fedSpeeches, htmlWords, lemmyItems, markdownWords, mastodonItems, plain, toStore, type VoiceItem } from "./items.ts";
import { KNOWN } from "./known-names.ts";
import { makeMatcher, sentencePart, subjectsOf } from "./match.ts";
import { COMMUNITIES, TAGS, TAGS_A_RUN, turn } from "./places.ts";
import { loadWhere } from "./where.server.ts";
import { WHERE, whereRows } from "./where.ts";
import { CEILING, checkVoices, cleanVoices, dryVoices, FEEDS, KEY, setVoices, storeItems, voicesDue, voicesLot, warmVoices } from "./store.server.ts";

type Sql = Parameters<typeof storeItems>[0];
const T = (iso: string) => Date.parse(iso), NOW = T("2026-12-30T12:08:00Z"), HOUR = 3_600_000;
const matcher = makeMatcher([{ symbol: "NVDA", name: "NVIDIA Corporation" }, { symbol: "AAPL", name: "Apple Inc." }, { symbol: "RHI", name: "Robert Half Inc." }, { symbol: "WDC", name: "Western Digital Corporation" }, { symbol: "KEY", name: "KeyCorp" }, { symbol: "NGS", name: "Natural Gas Services Group Inc." }, { symbol: "AMZN", name: "Amazon.com Inc." }]);
const names = (words: string) => subjectsOf(matcher, words, "en").map((s) => s.subject).sort();

type Over = { bot?: boolean; at?: string; writer?: string; card?: string; visibility?: string; note?: string; noindex?: boolean };
const post = (id: string, content: string, o: Over = {}) => ({ id, uri: `https://made.example/p/${id}`, url: `https://made.example/@someone/${id}`, created_at: o.at ?? "2026-12-30T11:17:00.000Z", visibility: o.visibility ?? "public", reblog: null, language: "en", content, card: o.card ? { title: o.card } : null, account: { id: o.writer ?? "w1", uri: `https://made.example/u/${o.writer ?? "w1"}`, acct: "someone@made.example", username: "someone", display_name: "Some One", bot: o.bot ?? false, note: o.note ?? "", ...(o.noindex ? { noindex: true } : {}) } });
const mention = '<span class="h-card"><a href="https://made.example/@friend" class="u-url mention">@<span>friend</span></a></span>';
const tag = (w: string) => `<a href="https://made.example/tags/${w}" class="mention hashtag" rel="tag">#<span>${w}</span></a>`;

test("words keep what was said and lose handles, links and addresses", () => {
  assert.equal(htmlWords(`<p>${mention} I think ${tag("Nvidia")} is too dear &amp; I sold <a href="https://x.example/a"><span class="invisible">https://</span>x.example/a</a></p>`), "I think #Nvidia is too dear & I sold");
  assert.equal(markdownWords("> what another said\n\nI **disagree** with [this piece](https://x.example), u/somebody and @one@two.example"), "I disagree with this piece, and");
  assert.equal(blank("mail me at made.up@mail.example or www.x.example/y").replace(/\s+/g, " ").trim(), "mail me at or");
  assert.equal(plain("Nvidia is UP!! #stocks #nvda"), "nvidia is up");
});

test("only public posts by accounts that did not ask to be left alone; programs and passed-on links are marked", () => {
  const got = mastodonItems([
    post("1", "<p>Nvidia looks strong to me after that quarter</p>"),
    post("2", "<p>hidden</p>", { visibility: "unlisted" }),
    post("3", "<p>Please leave me out of it</p>", { note: "<p>#NoBot please</p>" }),
    post("4", "<p>Please leave me out too</p>", { noindex: true }),
    post("5", `<p>Apple rises on strong orders <a href="https://n.example/1">n.example</a></p>`, { card: "Apple rises on strong orders" }),
    post("6", "<p>BTC 48,000 up 1.4% in a day</p>", { bot: true }),
  ], "stocks")!;
  assert.deepEqual(got.map((i) => [i.number.at(-1), i.program, i.link]), [["1", false, false], ["5", false, true], ["6", true, false]]);
  assert.equal(mastodonItems({ error: "no" }, "stocks"), null);
  assert.equal(mastodonItems([{ something: "else" }], "stocks"), null, "another shape is a failed read, not an empty one");
  assert.deepEqual(mastodonItems([], "stocks"), []);
});

test("comments: deleted ones and programs", () => {
  const c = (id: number, content: string, extra = {}, bot = false) => ({ comment: { id, content, published: "2026-12-30T10:00:00.1Z", deleted: false, removed: false, ap_id: `https://l.example/c/${id}`, ...extra }, creator: { id: 7, actor_id: "https://l.example/u/x", name: "x", bot_account: bot } });
  const got = lemmyItems({ comments: [c(1, "I would not buy Apple at this price"), c(2, "gone", { deleted: true }), c(3, "I am a program that says things", {}, true), c(4, "> only a quote")] }, "stocks")!;
  assert.deepEqual(got.map((i) => [i.words, i.program]), [["I would not buy Apple at this price", false], ["I am a program that says things", true]]);
  assert.equal(lemmyItems({ posts: [] }, "stocks"), null);
});

test("what is stored holds no name, handle or link, and an impossible time is left out", () => {
  const raw = mastodonItems([post("1", `<p>${mention} Nvidia looks strong to me today</p>`), post("2", "<p>From tomorrow, it seems so</p>", { at: "2026-12-30T12:30:00Z" }), post("3", "<p>Far too old to be counted</p>", { at: "2026-12-20T12:00:00Z" })], "stocks")!;
  const { items, leftOut } = toStore(raw, "salt-a", NOW);
  assert.equal(leftOut, 2);
  assert.equal(items.length, 1);
  assert.doesNotMatch(JSON.stringify(items), /someone|friend|Some One|made\.example|https?:/);
  assert.notEqual(items[0].writer, toStore(raw, "salt-b", NOW).items[0].writer, "another day, another hash");
  assert.equal(items[0].id, toStore(raw, "salt-b", NOW).items[0].id, "the item stays itself");
});

test("the clock check tells a writer's minute from a batch and from a day", () => {
  const spread = Array.from({ length: 240 }, (_, i) => (i * 37) % 1440);
  assert.equal(clockOf(spread).verdict, "writer's own minute");
  assert.equal(clockOf(spread.map((m) => Math.floor(m / 60) * 60 + (m % 2 ? 32 : 2))).verdict, "a batch");
  assert.equal(clockOf(spread.map(() => 0)).verdict, "a day only");
  assert.equal(clockOf(spread.map((m, i) => (i % 3 ? m : Math.floor(m / 60) * 60 + 1))).verdict, "not clear, treated as a batch");
  assert.equal(clockOf(spread.slice(0, 99)).verdict, "not known yet, treated as a batch");
});

test("a post names a company by its known name, full name or ticker mark; a word is not a company", () => {
  assert.deepEqual(names("I think Nvidia is too dear after this run"), ["stock:NVDA"]);
  assert.deepEqual(names("Robert took a photograph of the harbour, it was the KEY to the day"), []);
  assert.deepEqual(names("Robert Half cut its forecast again"), ["stock:RHI"]);
  assert.deepEqual(names("My garden this morning #apple #photo #nature"), []);
  assert.deepEqual(names("Backlog is not a profit. $WDC $NVDA #stocks"), ["stock:WDC"]);
  assert.deepEqual(names("My new novel is available on Amazon and free this week"), []);
  assert.deepEqual(names("Another reason not to buy from #Amazon"), ["stock:AMZN"]);
});

test("coins, and commodities only beside a market's word", () => {
  assert.deepEqual(names("Bitcoin is going nowhere this month"), ["coin:BTC"]);
  assert.deepEqual(names("A good coffee at home in three minutes"), []);
  assert.deepEqual(names("Coffee futures jump after frost in Brazil"), ["commodity:KC=F"]);
  assert.deepEqual(names("Gas prices at my station are silly, up 10%"), []);
  assert.deepEqual(names("Wall Street slumps on chip worries"), ["index:ES=F"]);
  assert.deepEqual(names("The Nigerian stock market rallies again"), []);
  assert.equal(sentencePart("#AAA #BBB #CCC What an order tells us. #one #two"), ". What an order tells us.");
  assert.ok(Object.values(KNOWN).every((s) => /^[A-Z.]{1,5}$/.test(s)));
});

test("tags and communities are read in turn, none left out", () => {
  let next = 0; const seen: string[] = [];
  for (let i = 0; i < Math.ceil(TAGS.length / TAGS_A_RUN); i++) { const t = turn(TAGS, next, TAGS_A_RUN); seen.push(...t.read); next = t.next; }
  assert.deepEqual([...new Set(seen)].sort(), [...TAGS].sort());
  assert.deepEqual(turn(COMMUNITIES, COMMUNITIES.length - 1, 1), { read: [COMMUNITIES.at(-1)], next: 0 });
  assert.equal(turn(TAGS, NaN, 1).read[0], TAGS[0]);
});

const item = (id: string, words: string, o: Partial<VoiceItem> = {}): VoiceItem => ({ source: "mastodon", id, at: "2026-12-30T11:17:00.000Z", writer: "w1", words, same: plain(words), program: false, link: false, lang: "en", ...o });
const hourOf = async (sql: Sql, subject: string) => { const [r] = await sql<Record<string, number>>`select sum(items)::int as items, sum(voices)::int as voices, sum(links)::int as links, sum(programs)::int as programs, sum(doubles)::int as doubles from voice_hours where subject = ${subject}`; return [r.items, r.voices, r.links, r.programs, r.doubles].map(Number); };

test("counted once: the same item, the same words, the same writer in one hour, programs and links apart", async () => {
  const sql = (await migratedDb()) as Sql;
  const first = [item("a", "Nvidia looks strong to me today"), item("b", "Nvidia will beat again I am sure"), item("c", "Nvidia looks strong to me today", { writer: "w2" }), item("d", "Nvidia is down two percent", { program: true, writer: "w3" }), item("e", "Nvidia falls", { link: true, same: null, writer: "w4" })];
  assert.deepEqual(await storeItems(sql, "mastodon", first, matcher, NOW), { read: 5, added: 5, repeated: 1, named: 5 });
  assert.deepEqual(await hourOf(sql, "stock:NVDA"), [4, 1, 1, 1, 1], "two posts by one writer are one voice; the repeat is only a double");
  await storeItems(sql, "mastodon", first, matcher, NOW + 60_000);
  assert.deepEqual(await hourOf(sql, "stock:NVDA"), [4, 1, 1, 1, 1], "read again, nothing changes");
  await storeItems(sql, "mastodon", [item("f", "Nvidia is my largest holding by far"), item("g", "Nvidia scares me at this level", { writer: "w5" }), item("h", "Bitcoin is quiet, more to come", { writer: "w1" })], matcher, NOW + 30 * 60_000);
  assert.deepEqual(await hourOf(sql, "stock:NVDA"), [6, 2, 1, 1, 1], "a later read: the same writer is not a second voice, a new one is");
  assert.deepEqual(await hourOf(sql, "coin:BTC"), [1, 1, 0, 0, 0]);
  assert.deepEqual(await hourOf(sql, "all"), [7, 2, 1, 1, 1]);
  await storeItems(sql, "lemmy", [item("z", "Nvidia scares me at this level", { source: "lemmy", writer: "q" })], matcher, NOW + 31 * 60_000);
  assert.deepEqual(await hourOf(sql, "stock:NVDA"), [6, 2, 1, 1, 2], "the same words on the other network are a double too");
});

test("the cleaner: the writer's hash within two days, the words within three, the row after eight, reader on or off", async () => {
  const sql = (await migratedDb()) as Sql;
  await storeItems(sql, "mastodon", [item("a", "Nvidia looks strong to me today")], matcher, NOW);
  const left = async () => (await sql<Record<string, unknown>>`select writer, words, same from voice_items`).map((r) => [r.writer != null, r.words !== "", r.same != null]);
  assert.equal((await cleanVoices(sql, NOW + 40 * HOUR)).writers, 0);
  assert.equal(await voicesDue(sql, "mastodon", NOW + 47.5 * HOUR), true, "the cleaner is due though the reader is off");
  await warmVoices(sql, "mastodon", { now: NOW + 47.5 * HOUR, fetch: (async () => { throw new Error("nothing may be asked"); }) as typeof fetch });
  assert.deepEqual(await left(), [[false, true, true]]);
  await cleanVoices(sql, NOW + 71.5 * HOUR);
  assert.deepEqual(await left(), [[false, false, false]]);
  await cleanVoices(sql, NOW + 8.1 * 24 * HOUR);
  assert.deepEqual(await left(), []);
  assert.deepEqual(await hourOf(sql, "stock:NVDA"), [1, 1, 0, 0, 0], "the hour's sum stays");
});

const RSS = `<rdf><item rdf:about="x"><title>On prices</title><link>https://www.bis.org/speeches/20261218-on-prices</link><description>Speech by Ms Made Up, Governor of the Bank of Norland, at a school, 7 December 2026.</description><dc:date>2026-12-18T00:00:00Z</dc:date></item></rdf>`;
const FED = `<rss><item><title>Madeup, The Outlook</title><link><![CDATA[https://www.federalreserve.gov/newsevents/speech/madeup20261216a.htm]]></link><pubDate><![CDATA[Wed, 16 Dec 2026 14:00:00 GMT]]></pubDate></item></rss>`;
test("speeches keep the bank, the title and the day; the speaker's name goes", () => {
  assert.deepEqual(bisSpeeches(RSS)!.map((s) => [s.day, s.at, s.who, s.title]), [["2026-12-18", null, "Bank of Norland", "On prices"]]);
  assert.deepEqual(fedSpeeches(FED)!.map((s) => [s.day, s.at, s.who, s.title]), [["2026-12-16", "2026-12-16T14:00:00.000Z", "Federal Reserve Board", "The Outlook"]]);
  assert.equal(bankOf("Remarks by Mr A B, President of the Federal Reserve Bank of New York, at a college"), "Federal Reserve Bank of New York");
  assert.equal(bankOf("Speech by Ms C D, Member of the Board of Governors of the Federal Reserve System, at a hall"), "Federal Reserve Board");
  assert.equal(bankOf("Opening remarks by E F, Vice-President of the European Central Bank, for a panel"), "European Central Bank");
  assert.equal(bisSpeeches("<html>no</html>"), null);
});

const NOTE = (host: string, title: string, at: string) => `<rss><channel><item><title><![CDATA[${title}]]></title><link>https://${host}/a/one.html</link><pubDate>${at}</pubDate><description>By A. Writer</description></item></channel></rss>`;
test("the banks' economists: title, minute and link of an article from the bank's own host; no writer", () => {
  const got = bankWriting(NOTE("www.ecb.europa.eu", "Why do prices differ?", "Tue, 29 Dec 2026 09:03:00 GMT"), "ecb-blog")!;
  assert.deepEqual(got.map((s) => [s.source, s.at, s.day, s.who, s.title]), [["ecb-blog", "2026-12-29T09:03:00.000Z", "2026-12-29", "European Central Bank, its blog", "Why do prices differ?"]]);
  assert.doesNotMatch(JSON.stringify(got), /Writer/);
  assert.deepEqual(bankWriting(NOTE("elsewhere.example", "x", "Tue, 29 Dec 2026 09:03:00 GMT"), "liberty"), []);
  assert.equal(bankWriting("<html>no</html>", "liberty"), null);
});
test("one feed that does not answer leaves the other two; a refusal stops the run", async () => {
  const sql = (await migratedDb()) as Sql, page = (url: string) => new Response(NOTE(new URL(url).host, "A note", "Tue, 29 Dec 2026 09:03:00 GMT"));
  await setVoices(sql, "writing", true, NOW);
  await warmVoices(sql, "writing", { fetch: (async (u: RequestInfo | URL) => (String(u).includes("feds_notes") ? new Response("gone", { status: 404 }) : page(String(u)))) as typeof fetch, now: NOW });
  assert.equal(Number((await checkVoices(sql, NOW)).speeches.n), 2);
  let asked = 0;
  const d = (await dryVoices("writing", { fetch: (async () => { asked++; return new Response("no", { status: 403 }); }) as typeof fetch, now: NOW })) as { ok: boolean; refused?: number };
  assert.deepEqual([d.ok, d.refused, asked], [false, 403, 1]);
});

function net(over: (url: string) => Response | null = () => null) {
  const asked: string[] = [];
  const f = (async (u: RequestInfo | URL) => {
    const url = String(u); asked.push(url);
    const o = over(url); if (o) return o;
    if (url.includes("bis.org")) return new Response(RSS);
    if (url.includes("federalreserve")) return new Response(FED);
    if (url.includes("lemmy")) return Response.json({ comments: [] });
    return Response.json([post(asked.length.toString(), `<p>Nvidia looks strong, thought number ${asked.length} of mine</p>`, { writer: `w${asked.length}` })]);
  }) as typeof fetch;
  return { f, asked };
}
const quick = { sleep: async () => {}, matcher };

test("off: nothing asked and a marker kept; on: read in turn, counted, and due again only when old", async () => {
  const sql = (await migratedDb()) as Sql, n = net();
  for (const feed of FEEDS) {
    assert.equal(await voicesDue(sql, feed, NOW), true, "no marker yet");
    await warmVoices(sql, feed, { fetch: n.f, now: NOW, ...quick });
    assert.equal(await voicesDue(sql, feed, NOW + 60_000), false);
  }
  assert.equal(n.asked.length, 0);
  for (const feed of FEEDS) await setVoices(sql, feed, true, NOW);
  assert.equal(await voicesDue(sql, "mastodon", NOW + 60_000), true, "the first read after the switch is not put off");
  await warmVoices(sql, "mastodon", { fetch: n.f, now: NOW, ...quick });
  assert.equal(n.asked.length, TAGS_A_RUN);
  assert.equal(await voicesDue(sql, "mastodon", NOW + 10 * 60_000), false);
  assert.equal(await voicesDue(sql, "mastodon", NOW + 30 * 60_000), true);
  await warmVoices(sql, "mastodon", { fetch: n.f, now: NOW + 31 * 60_000, ...quick });
  assert.ok(n.asked[TAGS_A_RUN].includes(`/tag/${TAGS[TAGS_A_RUN]}?`), "the second read goes on where the first stopped");
  await warmVoices(sql, "speeches", { fetch: n.f, now: NOW, ...quick });
  await warmVoices(sql, "lemmy", { fetch: n.f, now: NOW, ...quick });
  assert.equal(n.asked.filter((u) => u.includes("lemmy.world")).length, 1, "one page a run");
  const c = await checkVoices(sql, NOW);
  assert.deepEqual([c.feeds.every((f) => f.on), Number(c.held.items), Number(c.speeches.n)], [true, 2 * TAGS_A_RUN, 2]);
});

test("a refusal pauses the feed for a day and stops the run at once", async () => {
  const sql = (await migratedDb()) as Sql, n = net(() => new Response("no", { status: 403 }));
  await setVoices(sql, "mastodon", true, NOW);
  await warmVoices(sql, "mastodon", { fetch: n.f, now: NOW, ...quick });
  assert.equal(n.asked.length, 1);
  assert.equal(await voicesDue(sql, "mastodon", NOW + 20 * HOUR), false);
});

test("the dry read prints counts and no words, and keeps nothing", async () => {
  const sql = (await migratedDb()) as Sql, n = net();
  const a = (await dryVoices("mastodon", { fetch: n.f, now: NOW, ...quick })) as { ok: boolean; items: number; subjects: Record<string, number> };
  assert.deepEqual([a.ok, a.items, a.subjects], [true, 3, { "stock:NVDA": 3 }]);
  assert.doesNotMatch(JSON.stringify(a), /thought number|someone/);
  assert.equal(((await dryVoices("speeches", { fetch: n.f, now: NOW, ...quick })) as { ok: boolean }).ok, true);
  const no = (await dryVoices("lemmy", { fetch: net(() => new Response("no", { status: 403 })).f, now: NOW, ...quick })) as { ok: boolean; refused?: number };
  assert.deepEqual([no.ok, no.refused], [false, 403]);
  assert.equal(Number((await checkVoices(sql, NOW)).held.items), 0);
});

test("the feeds stand in the feed rules on their own hosts, and the ceilings are set", () => {
  const of = (k: string) => FEED_RULES.find((r) => r.key === k)!.hosts;
  assert.deepEqual(FEEDS.map((f) => of(KEY[f])), [["mastodon.social"], ["lemmy.world"], ["www.bis.org", "www.federalreserve.gov"], ["libertystreeteconomics.newyorkfed.org", "www.federalreserve.gov", "www.ecb.europa.eu"]]);
  assert.ok(CEILING.voice_items <= 40_000 && CEILING.voice_hours <= 400_000);
});

test("the list of sources says on, late, paused or not on yet, from the kept copies' own times", async () => {
  const sql = (await migratedDb()) as Sql, put = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now())`;
  await put("feed:news-markets", { at: new Date(NOW - HOUR).toISOString() });
  await put("feed:sentiment-vix", { at: NOW - 100 * HOUR, data: {} });
  await put("feed:sentiment-mastodon", { at: NOW - HOUR, data: {}, pausedAt: NOW });
  await put("feed:voices-lemmy", { at: NOW, data: null, off: "off until" });
  await setVoices(sql, "mastodon", true, NOW);
  await put("feed:voices-mastodon", { at: NOW - HOUR, data: {} });
  const rows = await loadWhere(sql, NOW), of = (name: string) => { const r = rows.find((x) => x.name === name)!; return [r.state, r.at != null]; };
  assert.equal(rows.length, WHERE.length);
  assert.deepEqual([of("Market news"), of("Stock fear gauges (VIX)"), of("Mastodon counts"), of("Lemmy comments"), of("Mastodon posts"), of("Coin news")], [["on", true], ["late", true], ["resting", true], ["not on yet", false], ["on", true], ["late", false]]);
  assert.ok(whereRows([], NOW).every((r) => r.at === null && r.state !== "on"));
  const known = new Set([...FEED_RULES.map((r) => r.key), ...Object.keys(FEED_MAX_AGE_HOURS)]);
  assert.deepEqual(WHERE.map((w) => w.copy).filter((k) => !known.has(k)), [], "every source is a feed the site watches");
});

test("the lot for hand reading is drawn in a fixed order and shows no writer", async () => {
  const sql = (await migratedDb()) as Sql;
  await storeItems(sql, "mastodon", [item("a", "Nvidia looks strong to me today"), item("b", "Bitcoin and Nvidia both scare me now", { writer: "w2" }), item("c", "A quiet day without a name in it", { writer: "w3" })], matcher, NOW);
  const lot = await voicesLot(sql, "mastodon", "seed");
  assert.deepEqual([lot.held, lot.pairs.length, lot.pairs[0].n], [3, 3, 1]);
  assert.deepEqual(lot, await voicesLot(sql, "mastodon", "seed"));
  assert.doesNotMatch(JSON.stringify(lot), /w1|w2/);
});
