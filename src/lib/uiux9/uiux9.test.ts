// uiux9 (UI/UX round 2 of 30, focus gap G3): the pure rules in lead.ts, with controls both ways, and source checks for
// each display change in the files this branch owns. The desk's wiring is checked by desk-wiring.test.ts, which ships
// with the desk.tsx patch (desk.tsx is changed by other builders this round).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FRAME_UNDER_HEADER, NOTHING_EARNED, WINDOWS_LINK, frameUnderHeader, leadRead, quietUntested, testStatus, todayLead } from "./lead.ts";
import { PAGE_VIEWS } from "../page-views.ts";

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

test("Today's lead: nothing earned says so plainly and points to the windows below", () => {
  const l = todayLead({ earned: [], head: "Nothing has earned a place yet" });
  assert.equal(l.earned, false);
  assert.equal(l.title, NOTHING_EARNED);
  assert.equal(l.title, "Nothing has earned a Best plays place today");
  assert.deepEqual(l.ids, []);
  assert.equal(l.windowsLink, WINDOWS_LINK);
  assert.match(l.windowsLink, /buying windows below/i);
});

test("Today's lead: an earned place shows the state's own head and only the earned ids (control)", () => {
  const l = todayLead({ earned: ["a-test"], head: "A signal has earned a place; its list waits on a registered composite" });
  assert.equal(l.earned, true);
  assert.equal(l.title, "A signal has earned a place; its list waits on a registered composite");
  assert.deepEqual(l.ids, ["a-test"]);
  assert.doesNotMatch(l.windowsLink, /none is a best play/);
});

test("an untested buy is quiet; a proven or tested-row buy, and every NOT A BUY, is not", () => {
  assert.equal(quietUntested(true, false), true);
  assert.equal(quietUntested(true, false, false), true);
  assert.equal(quietUntested(true, true), false);
  assert.equal(quietUntested(true, false, true), false);
  assert.equal(quietUntested(false, false), false);
  assert.equal(quietUntested(false, true), false);
});

test("market page: the tested read leads; with none tested, the rule's verdict (the header's) leads", () => {
  assert.deepEqual(leadRead(false, false), { lead: "rule", other: "model" });
  assert.deepEqual(leadRead(true, false), { lead: "rule", other: "model" });
  assert.deepEqual(leadRead(true, true), { lead: "rule", other: "model" });
  assert.deepEqual(leadRead(false, true), { lead: "model", other: "rule" });
  assert.equal(testStatus(false), "not tested yet");
  assert.equal(testStatus(true), "tested and passed");
});

test("the frame sits under the header on the market page (once open), Screener and Bets only", () => {
  for (const t of ["screener", "bets", "kalshi", "polymarket"]) assert.equal(frameUnderHeader(t, false), true, t);
  assert.equal(frameUnderHeader("markets", true), true);
  assert.equal(frameUnderHeader("markets", false), false);
  for (const t of ["today", "equity", "cheap", "exploder", "weather"]) assert.equal(frameUnderHeader(t, true), false, t);
  assert.equal(FRAME_UNDER_HEADER.size, 5);
});

test("Today's Start here holds the Best plays card above the open windows", () => {
  const cards = PAGE_VIEWS.today?.cards ?? {};
  assert.equal(cards.bestplays, "now");
  assert.equal(cards.windows, "now");
  const keys = Object.keys(cards);
  assert.ok(keys.indexOf("bestplays") < keys.indexOf("windows"));
});

test("the lead card draws Best plays only: no candidates, a link to the windows", () => {
  const src = read("components/uiux9/today-best-plays.tsx");
  assert.match(src, /todayLead\(state\)/);
  assert.doesNotMatch(src, /candidates\.map|Closest candidates/);
  assert.match(src, /\[data-card="today:windows"\]/);
  assert.match(src, /<PanelLink onClick=\{\(\) => toWindows\(onGo\)\}>\{lead\.windowsLink\}<\/PanelLink>/);
});

test("the verdict badge: quiet look and the one Untested tag for an untested buy; full look kept otherwise", () => {
  const src = read("components/signal-card.tsx");
  assert.match(src, /const quiet = quietUntested\(buy, w\.proven, tested\);/);
  assert.match(src, /quiet \? "border border-up\/40 text-up font-semibold" : "border-2 border-up bg-up\/10 text-up font-extrabold"/);
  assert.match(src, /\{quiet \? <UntestedTag big=\{big\} past=\{past\} \/> : null\}/);
  assert.match(src, /data-quiet=\{quiet \? "untested" : undefined\}/);
  // The shapes and the verdict classes the ux2 rule reads stay.
  assert.match(src, /`verdict \$\{buy \? "verdict-buy" : sell \? "verdict-sell" : "verdict-none"\}/);
  const tag = read("components/uiux9/untested-tag.tsx");
  assert.match(tag, /data-untested-badge=""/);
  assert.match(tag, /UNTESTED_TAG/);
});

test("Today's calls pass the row's tested state and sit under the tag; a phone starts with five", () => {
  const src = read("components/signals-today.tsx");
  assert.match(src, /sell=\{x\.r === "sell"\} tested=\{x\.tested && x\.kind !== "equity"\} tag="under" wordDay=\{x\.wordDay\} \/>/);
  assert.match(src, /<PhoneList first=\{CALLS_PHONE_FIRST\} total=\{rows\.strongest\.length\} noun="calls"/);
  assert.match(src, /const CALLS_PHONE_FIRST = 5;/);
  // The held place keeps the same cut and the button's height, so nothing moves when the calls land.
  assert.match(src, /phoneCut\(CALLS_PHONE_FIRST, 12, false\)/);
  assert.match(src, /<span className="block min-h-11 sm:hidden" \/>/);
});

test("Undervalued: an untested BUY carries the Untested tag and no fill", () => {
  const src = read("components/undervalued-tab.tsx");
  // buys6: the word is the stock BUY every page shows, not the value score's own.
  assert.match(src, /const quiet = quietUntested\(v\.buy, BUY_WORDS\.proven\);/);
  assert.match(src, /\{quiet \? <UntestedTag \/> : null\}/);
  assert.match(src, /quiet \? "border-up\/40 text-up" : "border-up\/50 bg-up\/10 text-up"/);
});

test("market page Signal card: no second large verdict; one lead read, the other under Other reads with its status", () => {
  const src = read("components/signal-card.tsx");
  const card = src.slice(src.indexOf("export function SignalCard("));
  // Every badge the card draws is the header's size: no large NOT A BUY under the header's.
  const badges = card.match(/<VerdictBadge [^>]*\/>/g) ?? [];
  assert.ok(badges.length >= 1);
  for (const b of badges) assert.match(b, /size="sm"/);
  assert.match(card, /leadRead\(ruleTested, modelTested\)/);
  assert.match(card, /data-other-reads=""/);
  assert.match(card, /Other reads<\/span> · \{reads\.other === "model" \? `Model rating, \$\{testStatus\(modelTested\)\}`/);
  // The header's badge is still drawn (the lead, unchanged words), with the tag beside it on its one line.
  const header = src.slice(src.indexOf("export function HeaderVerdict("), src.indexOf("export function SignalCard("));
  assert.match(header, /<VerdictBadge [^>]*size="sm"[^>]*tag="beside" wordDay=\{card\.wordDay\} \/>/);
});

test("Bets draws the desk's frame right under its own header", () => {
  const src = read("components/bets.tsx");
  assert.match(src, /<\/header>\n\s*\{frame\}\n/);
  assert.match(src, /frame\?: ReactNode;/);
});

test("heavy phone pages: Today's What changed, Under $10's running flags and checklist start folded on a phone only", () => {
  const wc = read("components/what-changed.tsx");
  assert.match(wc, /<PhoneList first=\{3\} total=\{changed\.groups\.length\} noun="kinds of change" className="mt-2">\{changed\.groups\.map\(\(g\) => <Group key=\{g\.id\} g=\{g\} \/>\)\}<\/PhoneList>/);
  const ctx = read("components/cheap-context.tsx");
  assert.match(ctx, /<PhoneFold holds=\{`the \$\{flags\.length\} running \$\{flags\.length === 1 \? "flag" : "flags"\}`\} className="mt-3 sm:hidden">/);
  // The computer's table is outside the fold, unchanged.
  assert.match(ctx, /<\/PhoneFold>\n\s*\{\/\* tabs39: about 200 running flags[\s\S]*?<div className="mt-3 hidden max-h-\[75vh\] overflow-auto sm:block"/);
  const bo = read("components/cheap-breakout.tsx");
  assert.match(bo, /<PhoneFold holds=\{`the checklist for \$\{list\.length\} \$\{list\.length === 1 \? "stock" : "stocks"\}`\} className="mt-3">/);
  // The warnings stay above the fold, always in view.
  assert.ok(bo.indexOf("Read these first") < bo.indexOf("<PhoneFold holds={`the checklist"));
});
