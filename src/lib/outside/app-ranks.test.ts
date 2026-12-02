import { test } from "node:test";
import assert from "node:assert/strict";
import { baseName, buildAppRead, findApp, matchAppQuestion, parseFeed } from "./app-ranks.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from rss.marketingtools.apple.com/api/v2/us/apps/top-free/50/apps.json (2026-12-02T02:24Z): the first 20
// apps, artwork and genre fields dropped.
const FEED = {"feed": {"title": "Top Free Apps", "country": "us", "updated": "Wed, 2 Dec 2026 02:24:31 +0000", "results": [{"artistName": "TikTok Ltd.", "id": "6741796873", "name": "TikTok Pro - Events", "releaseDate": "2026-06-03", "kind": "apps", "url": "https://apps.apple.com/us/app/tiktok-pro-events/id6741796873"}, {"artistName": "U.S. Department of the Treasury", "id": "6767364919", "name": "Trump Accounts: Official App", "releaseDate": "2026-05-27", "kind": "apps", "url": "https://apps.apple.com/us/app/trump-accounts-official-app/id6767364919"}, {"artistName": "Meta Platforms, Inc.", "id": "6760173601", "name": "Muse from Meta", "releaseDate": "2026-09-08", "kind": "apps", "url": "https://apps.apple.com/us/app/muse-from-meta/id6760173601"}, {"artistName": "OpenAI OpCo, LLC", "id": "6448311069", "name": "ChatGPT", "releaseDate": "2023-05-18", "kind": "apps", "url": "https://apps.apple.com/us/app/chatgpt/id6448311069"}, {"artistName": "Vinted Limited", "id": "632064380", "name": "Vinted: Pre-loved marketplace", "releaseDate": "2013-04-11", "kind": "apps", "url": "https://apps.apple.com/us/app/vinted-pre-loved-marketplace/id632064380"}, {"artistName": "Shopify Inc.", "id": "1223471316", "name": "Shop: Track, Pay, Discover", "releaseDate": "2017-11-16", "kind": "apps", "url": "https://apps.apple.com/us/app/shop-track-pay-discover/id1223471316"}, {"artistName": "Anthropic PBC", "id": "6473753684", "name": "Claude by Anthropic", "releaseDate": "2024-05-01", "kind": "apps", "url": "https://apps.apple.com/us/app/claude-by-anthropic/id6473753684"}, {"artistName": "Whatnot Inc.", "id": "1488269261", "name": "Whatnot: Shop, Sell, Connect", "releaseDate": "2019-12-06", "kind": "apps", "url": "https://apps.apple.com/us/app/whatnot-shop-sell-connect/id1488269261"}, {"artistName": "Google", "id": "6477489729", "name": "Google Gemini", "releaseDate": "2024-11-13", "kind": "apps", "url": "https://apps.apple.com/us/app/google-gemini/id6477489729"}, {"artistName": "TikTok Ltd.", "id": "6754134922", "name": "PineDrama - Short Dramas", "releaseDate": "2025-12-23", "kind": "apps", "url": "https://apps.apple.com/us/app/pinedrama-short-dramas/id6754134922"}, {"artistName": "Microsoft Corporation", "id": "983156458", "name": "Microsoft Authenticator", "releaseDate": "2015-05-30", "kind": "apps", "url": "https://apps.apple.com/us/app/microsoft-authenticator/id983156458"}, {"artistName": "Google", "id": "284815942", "name": "Google", "releaseDate": "2019-02-12", "kind": "apps", "url": "https://apps.apple.com/us/app/google/id284815942"}, {"artistName": "Onskeskyen ApS", "id": "1605170923", "name": "GoWish - Your Digital Wishlist", "releaseDate": "2023-04-03", "kind": "apps", "url": "https://apps.apple.com/us/app/gowish-your-digital-wishlist/id1605170923"}, {"artistName": "KalshiEX LLC", "id": "1632713844", "name": "Kalshi: Trade Sports & Events", "releaseDate": "2022-09-16", "kind": "apps", "url": "https://apps.apple.com/us/app/kalshi-trade-sports-events/id1632713844"}, {"artistName": "Wikibuy, LLC", "id": "1089294040", "name": "Capital One Shopping: Save Now", "releaseDate": "2016-09-04", "kind": "apps", "url": "https://apps.apple.com/us/app/capital-one-shopping-save-now/id1089294040"}, {"artistName": "Bytedance Pte. Ltd", "id": "1500855883", "name": "CapCut: Video & Photo Editor", "releaseDate": "2020-04-14", "kind": "apps", "url": "https://apps.apple.com/us/app/capcut-video-photo-editor/id1500855883"}, {"artistName": "Temu", "id": "1641486558", "name": "Temu: Shop Like a Billionaire", "releaseDate": "2022-08-31", "kind": "apps", "url": "https://apps.apple.com/us/app/temu-shop-like-a-billionaire/id1641486558"}, {"artistName": "Instagram, Inc.", "id": "6446901002", "name": "Threads", "releaseDate": "2023-07-05", "kind": "apps", "url": "https://apps.apple.com/us/app/threads/id6446901002"}, {"artistName": "Fire Apps Ltd", "id": "6753807741", "name": "frenzy - friends only", "releaseDate": "2025-12-12", "kind": "apps", "url": "https://apps.apple.com/us/app/frenzy-friends-only/id6753807741"}, {"artistName": "Best Buy Co., Inc.", "id": "314855255", "name": "Best Buy: Tech Deals & Savings", "releaseDate": "2009-05-16", "kind": "apps", "url": "https://apps.apple.com/us/app/best-buy-tech-deals-savings/id314855255"}]}};

const NOW = Date.parse("2026-12-02T02:30:00Z");
// No App Store question was open on Polymarket in the lists read on 2026-12-02; this follows the form such questions use.
const RULES = "This market will resolve according to the app ranked #1 on the Top Free Apps chart of the US Apple App Store (https://apps.apple.com/us/charts/iphone/top-free-apps/36) when checked on December 5, 2026, 12:00 PM ET.";
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "#1 free app in the US App Store on December 5?", category: "Tech", closesAt: "2026-12-05T17:00:00Z", rules: RULES,
  outcomes: [{ label: "ChatGPT", price: 0.4 }, { label: "TikTok", price: 0.2 }, { label: "Claude", price: 0.1 }, { label: "Threads", price: 0.05 }, { label: "Sora", price: 0.02 }], ...over,
});

test("the feed parses and names match apps", () => {
  const feed = parseFeed(FEED)!;
  assert.equal(feed.apps.length, 20);
  assert.deepEqual(feed.apps[3], { rank: 4, name: "ChatGPT", publisher: "OpenAI OpCo, LLC", url: "https://apps.apple.com/us/app/chatgpt/id6448311069" });
  assert.equal(parseFeed({ status: 502 }), null);
  assert.equal(baseName("Claude by Anthropic"), "claude");
  assert.equal(baseName("Temu: Shop Like a Billionaire"), "temu");
  assert.equal(baseName("TikTok Pro - Events"), "tiktok pro");
  assert.equal(findApp(feed.apps, "Claude")?.rank, 7);
  assert.equal(findApp(feed.apps, "ChatGPT")?.rank, 4);
  assert.equal(findApp(feed.apps, "Google Gemini")?.rank, 9);
  assert.equal(findApp(feed.apps, "Google")?.rank, 12, "the exact name wins over names that start with it");
  assert.equal(findApp(feed.apps, "Threads")?.rank, 18);
  assert.equal(findApp(feed.apps, "Sora"), null);
});

test("app chart questions match", () => {
  assert.deepEqual(matchAppQuestion(q()), { place: 1 });
  assert.deepEqual(matchAppQuestion(q({ title: "#2 free app in the US App Store on December 5?" })), { place: 2 });
  assert.deepEqual(matchAppQuestion(q({ title: "Top free app on the App Store on December 31?" })), { place: 1 });
});

test("questions that must not match", () => {
  for (const over of [
    { title: "#1 paid app in the US App Store on December 5?" },
    { title: "#1 free app on Google Play on December 5?", rules: "Resolves per the Google Play top free chart." },
    { title: "#1 free app in the UK App Store on December 5?", rules: "Resolves per the UK App Store Top Free chart (https://apps.apple.com/gb/charts/iphone/top-free-apps/36)." },
    { title: "Will ChatGPT be the #1 app by downloads in 2026?", rules: "Resolves per Appfigures." },
    { title: "Will OpenAI release a new app before 2027?", rules: "Resolves on an announcement in the App Store." },
  ]) assert.equal(matchAppQuestion(q(over)), null, over.title);
});

test("the read gives the leader, the top ten and the named apps' places", () => {
  const read = buildAppRead(q(), matchAppQuestion(q())!, parseFeed(FEED)!, NOW)!;
  assert.equal(read.id, "apple-top-free");
  assert.equal(read.url, "https://apps.apple.com/us/charts/iphone/top-free-apps/36");
  assert.equal(read.value, "TikTok Pro - Events (TikTok Ltd.)");
  assert.match(read.detail, /^Top ten now: 1\. TikTok Pro - Events; 2\. Trump Accounts: Official App; 3\. Muse from Meta; 4\. ChatGPT;/);
  assert.match(read.detail, /This question's apps: ChatGPT #4; TikTok not in the top 20; Claude #7; Threads #18; Sora not in the top 20\./);
  assert.equal(read.asOf, "2026-12-02T02:24:31.000Z");
  assert.equal(read.chance, undefined);
  assert.equal(buildAppRead(q(), { place: 1 }, { apps: parseFeed(FEED)!.apps.slice(0, 5), updated: "" }, NOW), null);
});

test("review: the US store must be named, other stores do not match, and Yes/No are not apps", () => {
  assert.equal(matchAppQuestion({ title: "#1 free app on the App Store on December 5?", rules: "Resolves per the App Store's Top Free chart." }), null, "no country named");
  assert.equal(matchAppQuestion({ title: "#1 free app in the Spanish App Store?", rules: "Resolves per https://apps.apple.com/es/charts/iphone/top-free-apps/36." }), null);
  assert.equal(matchAppQuestion({ title: "Let us know: #1 free app on Google Play", rules: "Google Play." }), null);
  const binary = q({ title: "Will ChatGPT be the #1 free app in the US App Store on December 5?", outcomes: [{ label: "Yes", price: 0.4 }, { label: "No", price: 0.6 }] });
  const read = buildAppRead(binary, matchAppQuestion(binary)!, parseFeed(FEED)!, NOW)!;
  assert.doesNotMatch(read.detail, /Yes not in|No not in/);
});
