// card44: the two folds in a browser without a network: fits at phone width and large type, touch targets, filters, older cards, a
// failed read, and pictures. Made-up cards.   node research/card44/measure.mjs <folder of build.mjs> <path of a headless Chromium>
import { chromium } from "playwright";
const [S, exe] = process.argv.slice(2), b = await chromium.launch({ executablePath: exe }), rows = [], errors = [];
const say = (what, ok, note = "") => rows.push({ what, ok, note: String(note).slice(0, 110) });
async function open({ w = 390, q = "", scheme = "light", type = 1 } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: 844 }, offline: true, colorScheme: scheme }), p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`file://${S}/past.html?${q}`);
  await p.evaluate((k) => { document.documentElement.style.fontSize = `${k * 100}%`; }, type);
  for (const s of await p.locator("summary").all()) await s.click();
  await p.waitForTimeout(150);
  return p;
}
const cards = (p) => p.locator("[data-old-cards] > li");
for (const [w, type] of [[320, 1], [390, 1], [390, 2], [320, 2], [1280, 1]]) for (const q of ["", "day=1"]) {
  const p = await open({ w, type, q });
  await cards(p).nth(1).locator("summary").first().click();
  await cards(p).nth(1).locator("summary").nth(1).click();
  const bad = await p.evaluate(() => { const W = document.documentElement.clientWidth, out = document.documentElement.scrollWidth > W ? [`${document.documentElement.scrollWidth - W} px to the side`] : []; for (const e of document.querySelectorAll("p,dt,dd,li,select,input,button,summary,h4,h5")) { const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 1 || r.left < -1 || (e.scrollWidth > e.clientWidth + 1 && !/SELECT|INPUT/.test(e.tagName)))) out.push(`${e.tagName} ${e.textContent.slice(0, 40)}`); } return out; });
  const small = await p.evaluate(() => [...document.querySelectorAll("summary,button,select,input")].filter((e) => { const r = e.getBoundingClientRect(); return r.height && r.height < 44; }).map((e) => `${e.tagName} ${Math.round(e.getBoundingClientRect().height)} ${e.textContent.slice(0, 20)}`));
  say(`${w} px, type ${type * 100}%${q ? ", on hockey's day" : ""}: nothing cut`, !bad.length, bad.join(" | "));
  if (!q && type === 1) say(`${w} px: everything to press is 44 px high`, !small.length, small.join(" | "));
  if (type === 1 && w !== 320) await p.screenshot({ path: `${S}/../past-${w}${q ? "-day" : ""}.png`, fullPage: true });
  if (type === 1 && w === 390) await p.locator("[data-card-record]").screenshot({ path: `${S}/../record${q ? "-day" : ""}.png` });
  await p.context().close();
}
const p = await open();
say("ten cards, then a way to older ones", (await cards(p).count()) === 10);
await p.getByRole("button", { name: "Show older cards" }).click(); await p.waitForTimeout(80);
say("all fifteen, none twice, no button left", (await cards(p).count()) === 15 && !(await p.getByRole("button", { name: "Show older cards" }).count()));
await p.getByLabel("Kind").selectOption("coins"); await p.waitForTimeout(80);
say("by kind", (await cards(p).count()) === 1);
await p.getByLabel("Day it was first shown").fill("2027-01-02"); await p.waitForTimeout(80);
say("a day without one says so", (await p.getByText("No card fits.").count()) === 1);
await p.getByRole("button", { name: "Show all" }).click(); await p.waitForTimeout(80);
say("back to all", (await cards(p).count()) === 10);
await p.context().close();
const f = await open({ q: "fail=1" });
say("a failed read says so and shows no empty list", (await f.getByText("We cannot read this right now.").count()) === 1 && !(await f.getByText("No old card yet.").count()));
await f.context().close();
const d = await open({ scheme: "dark" }); await cards(d).nth(1).locator("summary").first().click(); await d.screenshot({ path: `${S}/../past-390-dark.png`, fullPage: true });
await b.close();
console.table(rows); console.log("errors", errors);
