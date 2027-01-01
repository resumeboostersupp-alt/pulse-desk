// card34: what a browser says of the bet cards: large type, contrast, state without colour, names for a screen reader, focus, live
// changes, touch targets, less motion. Static files of made-up cards, no network. Prints one table and writes <folder>/<name>.json.
//   node research/card34/measure.mjs <folder of build.mjs> <path of a headless Chromium> [name] [first]
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
const [S, exe, name = "result", first] = process.argv.slice(2), b = await chromium.launch({ executablePath: exe }), rows = [], errors = [];
const say = (what, fails, of, eg = []) => rows.push({ what, ok: fails === 0, fails, of, eg: [...new Set(eg)].slice(0, 6) });
async function open(page, o = {}) {
  const c = await b.newContext({ viewport: { width: o.w ?? 390, height: 844 }, offline: true, colorScheme: o.scheme ?? "light", hasTouch: !!o.touch, isMobile: !!o.touch, reducedMotion: o.still ? "reduce" : "no-preference" }), p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`file://${S}/index.html?p=${page}${first ? "&first=1" : ""}`);
  await p.waitForSelector("section");
  await p.evaluate(lib);
  if (o.all !== false) for (let i = 0; i < 4; i++) { await p.evaluate(() => { for (const d of document.querySelectorAll("details:not([open])")) d.querySelector("summary").click(); }); await p.waitForTimeout(60); }
  return p;
}
function lib() {
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (s) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = s; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const on = (a, u) => [0, 1, 2].map((i) => a[i] * a[3] + u[i] * (1 - a[3]));
  const lum = (c) => { const [r, g, l] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * l; };
  const T = (window.T = {});
  T.back = (el) => { const up = []; for (let e = el; e; e = e.parentElement) up.push(rgba(getComputedStyle(e).backgroundColor)); return up.reverse().reduce((u, a) => on(a, u), [255, 255, 255]); };
  T.ratio = (color, under) => { const [x, y] = [lum(on(rgba(color), under)), lum(under)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  T.hidden = (el) => !!el.closest(".sr-only") || getComputedStyle(el).visibility === "hidden" || (el.checkVisibility && !el.checkVisibility());
  T.texts = () => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), out = []; for (let n; (n = w.nextNode()); ) { const el = n.parentElement; if (!n.textContent.trim() || /SCRIPT|STYLE/.test(el.tagName) || T.hidden(el) || el.closest('[aria-hidden="true"]')) continue; const r = document.createRange(); r.selectNodeContents(n); out.push({ el, t: n.textContent.trim().slice(0, 40), rects: [...r.getClientRects()].filter((x) => x.width > 0.5) }); } return out; };
  T.clip = (el) => { const out = []; for (let e = el; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (s.overflowX !== "visible" || parseFloat(s.borderRightWidth) > 0) out.push(e.getBoundingClientRect()); } return out; };
  T.say = (el) => { const c = el.cloneNode(true); for (const x of c.querySelectorAll('[aria-hidden="true"]')) x.remove(); return (el.getAttribute("aria-label") ?? c.textContent).replace(/\s+/g, " ").trim(); };
}
/** Large type: the browser's own setting (every rem grows) and a phone's that grows only the letters. */
const grow = (p, mode, by) => p.evaluate(([m, k]) => {
  if (m === "all") { document.documentElement.style.fontSize = `${k * 100}%`; return; }
  const was = [...document.querySelectorAll("body, body *")].map((e) => [e, getComputedStyle(e)]).map(([e, s]) => [e, parseFloat(s.fontSize), parseFloat(s.lineHeight)]);
  for (const [e, f, l] of was) { e.style.fontSize = `${f * k}px`; if (l) e.style.lineHeight = `${l * k}px`; }
}, [mode, by]);
const fits = (p) => p.evaluate(() => {
  const bad = [], t = T.texts(), W = document.documentElement.clientWidth, side = document.documentElement.scrollWidth - W;
  for (const x of t) { const boxes = T.clip(x.el); for (const r of x.rects) if (r.right > W + 1 || r.left < -1 || boxes.some((c) => r.right > c.right + 1 || r.left < c.left - 1)) { bad.push(`cut: ${x.t}`); break; } }
  for (const el of document.querySelectorAll("input, button, summary, a")) { const r = el.getBoundingClientRect(); if (r.width && !T.hidden(el) && [...T.clip(el.parentElement), { right: W, left: 0 }].some((c) => r.right > c.right + 1 || r.left < c.left - 1)) bad.push(`cut: <${el.tagName.toLowerCase()}> ${el.textContent.slice(0, 30)}`); }
  const all = t.flatMap((x, i) => x.rects.map((r) => ({ i, r, t: x.t }))).sort((a, c) => a.r.top - c.r.top);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length && all[j].r.top < all[i].r.bottom; j++) { const a = all[i].r, c = all[j].r; if (all[i].i !== all[j].i && Math.min(a.right, c.right) - Math.max(a.left, c.left) > 3 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 0.4 * Math.min(a.height, c.height)) bad.push(`over each other: ${all[i].t} / ${all[j].t}`); }
  return { side, bad, of: t.length };
});
const PAGES = ["full", "plain", "none"];
for (const [label, mode, by] of [["as it comes", "all", 1], ["200%, the browser's setting", "all", 2], ["200%, letters only", "letters", 2], ["300%, the largest", "all", 3], ["300%, letters only", "letters", 3]]) for (const w of [320, 390]) {
  let fails = 0, of = 0; const eg = [];
  for (const page of PAGES) { const p = await open(page, { w }); await grow(p, mode, by); await p.waitForTimeout(80); const f = await fits(p); fails += f.bad.length + (f.side > 0 ? 1 : 0); of += f.of; if (f.side > 0) eg.push(`${page}: ${f.side} px to the side`); eg.push(...f.bad.map((x) => `${page}: ${x}`)); await p.context().close(); }
  say(`Text ${label}, ${w} px wide: nothing cut, nothing to the side`, fails, of, eg);
}
for (const scheme of ["dark", "light"]) {
  let of = 0, low = 99; const eg = [], edge = [];
  for (const page of PAGES) {
    const p = await open(page, { scheme }), r = await p.evaluate(() => ({
      words: T.texts().map((x) => { const s = getComputedStyle(x.el), size = parseFloat(s.fontSize), large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700); return { t: x.t, c: T.ratio(s.color, T.back(x.el)), need: large ? 3 : 4.5 }; }),
      boxes: [...document.querySelectorAll("input")].map((e) => T.ratio(getComputedStyle(e).borderTopColor, T.back(e.parentElement))) }));
    of += r.words.length; for (const x of r.words) { low = Math.min(low, x.c); if (x.c < x.need) eg.push(`${x.c.toFixed(2)}: ${x.t}`); } edge.push(...r.boxes); await p.context().close();
  }
  say(`Contrast of every word, ${scheme} (lowest ${low.toFixed(2)} to 1)`, eg.length, of, eg);
  say(`Edge of a box to type in, ${scheme}, 3 to 1 (${Math.min(...edge).toFixed(2)})`, edge.filter((x) => x < 3).length, edge.length);
}
{
  const p = await open("full"), r = await p.evaluate(() => {
    const look = (e) => { const s = getComputedStyle(e); return [T.say(e) && e.innerText.replace(/\w+/g, "w"), e.innerText.includes("✓"), s.fontWeight, s.textDecorationLine, s.borderTopWidth].join("|").replace(/^[^|]*\|/, ""); };
    const colour = []; let of = 0;
    for (const e of document.querySelectorAll(".pill")) { of++; if (!/[A-Z]{3}/.test(e.textContent)) colour.push(`a state without a word: ${e.textContent}`); }
    for (const e of document.querySelectorAll("[data-soon]")) { of++; if (!/soon/i.test(e.textContent)) colour.push("soon without the word"); }
    for (const g of document.querySelectorAll('[role="group"]')) { of++; const [a, c] = ["true", "false"].map((v) => g.querySelector(`[aria-pressed="${v}"]`)); if (a && c && look(a) === look(c)) colour.push("which of the two buttons is on"); }
    for (const a of document.querySelectorAll("p a, dd a, dl a")) { of++; if (!getComputedStyle(a).textDecorationLine.includes("underline")) colour.push(`a link without a line: ${a.textContent}`); }
    const cards = [...document.querySelectorAll("[data-bet-card]")], heads = [], names = [], own = (c) => [...c.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter((x) => x.closest("details, [data-bet-card]") === c), badCard = [];
    for (const c of cards) { const hs = own(c), dts = [...c.querySelectorAll("dl")].find((x) => x.closest("details, [data-bet-card]") === c)?.querySelectorAll("dt").length; if (hs.length !== 1) badCard.push(`a card with ${hs.length} headings`); if (dts !== 4) badCard.push(`a card with ${dts} lines`); heads.push(hs[0] ? T.say(hs[0]) : ""); names.push(T.say(c.querySelector("summary"))); }
    const same = names.filter((x, i) => names.indexOf(x) !== i).map((x) => `two buttons called "${x}"`), sameHead = heads.filter((x, i) => x && heads.indexOf(x) !== i);
    const hs = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter((x) => x.checkVisibility()).map((x) => Number(x.tagName[1])), skip = hs.filter((x, i) => i && x - hs[i - 1] > 1);
    const t = T.texts().filter((x) => x.rects.length && !x.el.closest("[data-run-picture]")), order = []; for (let i = 1; i < t.length; i++) if (t[i].rects[0].top < t[i - 1].rects.at(-1).top - 6) order.push(`${t[i - 1].t} > ${t[i].t}`);
    return { colour, of, cards: cards.length, badCard, sameHead, same, heads, names, hs: hs.length, skip, order, t: t.length, fields: [...document.querySelectorAll("input")].filter((x) => !x.labels?.length && !x.getAttribute("aria-label")).length, inputs: document.querySelectorAll("input").length };
  });
  say("A state never by colour alone", r.colour.length, r.of, r.colour);
  say("A card: one heading of its own, four lines", r.badCard.length + r.sameHead.length, r.cards, [...r.badCard, ...r.sameHead]);
  say("The button of a card says which bet", r.same.length, r.cards, r.same);
  say("Headings go down one step at a time", r.skip.length, r.hs);
  say("Read in the order it is seen (390 px)", r.order.length, r.t, r.order);
  say("Every box to type in has a name", r.fields, r.inputs);
  writeFileSync(`${S}/${name}-reader.txt`, await p.locator("main").ariaSnapshot());
  await p.context().close();
}
{
  let of = 0; const eg = [];
  for (const page of PAGES) { const p = await open(page), r = await p.evaluate(() => { const dls = [...document.querySelectorAll("dl")]; return { of: dls.length, bad: dls.flatMap((d) => [...d.children].filter((x) => !/^(DT|DD)$/.test(x.tagName) && !(x.tagName === "DIV" && x.querySelector(":scope > dt") && x.querySelector(":scope > dd") && [...x.children].every((y) => /^(DT|DD)$/.test(y.tagName)))).map((x) => `no term: ${x.textContent.slice(0, 40)}`)) }; }); of += r.of; eg.push(...r.bad); await p.context().close(); }
  say("Lists of terms are built right", eg.length, of, eg);
}
for (const scheme of ["dark", "light"]) {
  const p = await open("full", { scheme, w: 390, all: false }), want = await p.evaluate(() => [...document.querySelectorAll("a[href],button,summary,input")].filter((x) => x.checkVisibility()).length), eg = []; let n = 0;
  for (let i = 0; i < want + 3; i++) {
    await p.keyboard.press("Tab");
    const r = await p.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; if (e.dataset.seen) return "again"; e.dataset.seen = "1"; const s = getComputedStyle(e), q = e.getBoundingClientRect(), o = parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth), clips = []; for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).overflowX !== "visible") clips.push(x.getBoundingClientRect()); const under = T.back(e.parentElement), c = T.ratio(s.outlineColor, under); return { t: e.textContent.slice(0, 30) || e.tagName, ok: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2 && c >= 3 && clips.every((k) => q.left - o >= k.left - 1 && q.right + o <= k.right + 1 && q.top - o >= k.top - 1 && q.bottom + o <= k.bottom + 1) }; });
    if (!r || r === "again") break; n++; if (!r.ok) eg.push(r.t);
  }
  say(`Focus is seen on every control, ${scheme}`, eg.length + Math.max(0, want - n), want, eg); await p.context().close();
}
{
  // The list changes under a visitor: the card that has the focus stays (same read), or runs out (moves to "Shown earlier"); and the list's row.
  const eg = []; let of = 0;
  for (const where of ["card", "row", "link inside"]) for (const change of ["same", "minute", "ends", "gone"]) {
    of++; const p = await open("full", { all: false });
    const kept = await p.evaluate(async ([w, ch]) => {
      const c = STATE.view.cards[1], id = `bet-card-${c.key.replace(/[^\w-]+/g, "-")}`, li = document.getElementById(id), e = w === "row" ? document.querySelector(`a[href="#${id}"]`) : li.querySelector("summary");
      if (w === "link inside") { e.click(); await new Promise((r) => setTimeout(r, 60)); }
      const f = w === "link inside" ? li.querySelector("details a") : e; f.focus();
      const v = JSON.parse(JSON.stringify(STATE.view)), left = v.cards.filter((x) => x.key !== c.key), over = { ...c, state: "DONE", stateWhy: "Over. On July 1, 2027 we will show how these cards did." };
      setCards(ch === "same" ? { view: v } : ch === "minute" ? { now: STATE.now + 60_000 } : { view: { ...v, cards: left, past: ch === "ends" ? [over, ...v.past] : v.past } });
      await new Promise((r) => setTimeout(r, 60));
      return document.activeElement !== document.body && (ch === "ends" || ch === "gone" || document.activeElement === f) && document.activeElement.checkVisibility();
    }, [where, change]);
    if (!kept) eg.push(`lost: ${where}, ${change}`); await p.context().close();
  }
  say("Focus is kept when the list changes", eg.length, of, eg);
}
{
  const p = await open("full", { all: false }), r = await p.evaluate(async () => {
    const said = [], live = () => [...document.querySelectorAll('[role="status"],[role="alert"],[aria-live]')], wait = () => new Promise((x) => setTimeout(x, 80)); let n = 0, last = "";
    const o = new MutationObserver(() => { const t = live().map((x) => x.textContent.trim()).join(" ").trim(); if (t && t !== last) { n++; said.push(t); } last = t; }); o.observe(document.body, { subtree: true, childList: true, characterData: true });
    const count = async (f) => { n = 0; f(); await wait(); return n; }, v0 = STATE.view;
    const quiet = []; for (let i = 1; i <= 5; i++) quiet.push(await count(() => setCards({ now: STATE.now + 60_000 }))); for (let i = 0; i < 3; i++) quiet.push(await count(() => setCards({ view: JSON.parse(JSON.stringify(v0)) })));
    const ends = await count(() => setCards({ view: { ...v0, cards: v0.cards.slice(1) } })), then = await count(() => setCards({ view: JSON.parse(JSON.stringify({ ...v0, cards: v0.cards.slice(1) })) })), back = await count(() => setCards({ view: v0 }));
    return { quiet, ends, then, back, said };
  });
  const eg = [...(r.quiet.some(Boolean) ? [`read out with no change: ${r.quiet}`] : []), ...(r.ends !== 1 ? [`a card that ends is read out ${r.ends} times`] : []), ...(r.then ? ["read out again at the next read"] : []), ...(r.back !== 1 ? [`a new card is read out ${r.back} times`] : [])];
  say("A live change is read out once", eg.length, 4, [...eg, ...r.said.map((x) => `said: ${x}`)]); await p.context().close();
}
for (const w of [390, 820]) {
  let of = 0; const eg = [], inText = [];
  for (const page of PAGES) { const p = await open(page, { w, touch: true }), r = await p.evaluate(() => [...document.querySelectorAll("a[href],button,summary,input")].filter((x) => x.checkVisibility()).map((x) => { const q = x.getBoundingClientRect(), own = [...x.parentElement.childNodes].filter((y) => y.nodeType === 3).map((y) => y.textContent.trim()).join(""); return { t: `${x.textContent.slice(0, 40) || x.tagName} ${Math.round(q.width)}x${Math.round(q.height)}`, small: q.height < 43.5 || q.width < 43.5, sentence: x.tagName === "A" && own.length > 5 }; })); of += r.length; for (const x of r) if (x.small) (x.sentence ? inText : eg).push(x.t); await p.context().close(); }
  say(`Touch targets of 44 px, ${w} px wide (links inside a sentence: ${new Set(inText).size} smaller)`, eg.length, of, [...eg, ...[...new Set(inText)].map((x) => `in a sentence: ${x}`)]);
}
{
  const p = await open("full", { still: true }), r = await p.evaluate(() => { const all = [...document.querySelectorAll("main *")]; return { bad: all.filter((e) => { const s = getComputedStyle(e); return [...s.transitionDuration.split(","), ...s.animationDuration.split(",")].some((x) => parseFloat(x) > 0.001) || s.scrollBehavior === "smooth"; }).length, of: all.length, run: document.getAnimations().length }; });
  say("Less motion: nothing moves", r.bad + r.run, r.of); await p.context().close();
}
await b.close();
writeFileSync(`${S}/${name}.json`, JSON.stringify({ rows, errors }, null, 1));
for (const r of rows) console.log(`${r.ok ? "pass" : "FAIL"}  ${r.what}: ${r.fails} of ${r.of}${r.ok && !/live change|inside a sentence/.test(r.what) ? "" : `\n        ${r.eg.join("\n        ")}`}`);
console.log(`page errors: ${errors.length} ${errors[0] ?? ""}`);
