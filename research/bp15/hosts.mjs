// bp15 item 2: every outside host the deployed code can ask, and whether the repo records a terms or robots check of it.
// From the source only: no request is made. Optional: a file of "H host requests refusals failures" lines (the site's own
// request tally, printed by the builder/bp15-run workflow) orders the table by use.
//   node --experimental-strip-types research/bp15/hosts.mjs [tally.txt [table]]
// ASKABLE = declared by a connection, a collector step, the sources catalog or the bet news list, or written as an address
// in the code and counted in the tally. RECORD = a line of a note or a source comment that names the host (or its parent
// domain) together with a word for a check: robots, terms, licence, public domain, open data, permits, allows. That is a
// record that somebody looked, found by words; it does not say that the answer was yes.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { CONNECTIONS } from "../../src/lib/connections.ts";
import { READER_HOSTS, SPORT_READER_HOSTS, STEP_PLAN } from "../../src/lib/jobs/lanes.ts";
import { S4_SOURCES } from "../../src/lib/sources4/catalog.ts";
import { gatedHost } from "../../src/lib/ingest/refused-hosts.ts";
import * as news from "../../src/lib/bet-media/sources.ts";

const files = execFileSync("git", ["ls-files", "src", "server", "research", "docs"], { encoding: "utf8", maxBuffer: 1e8 }).split("\n");
const code = files.filter((f) => /^(src|server)\/.*\.(ts|tsx|mjs)$/.test(f) && !/\.test\.|__fixtures__|changelog|site-map|archive-atlas|fixture/.test(f));
const notes = [...files.filter((f) => /\.md$/.test(f) && !/^research\/bp15\//.test(f)), ...code];
const from = new Map();
const add = (h, why) => { const k = String(h ?? "").toLowerCase(); if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(k)) from.set(k, (from.get(k) ?? new Set()).add(why)); };
for (const c of CONNECTIONS) add(c.host, "connection");
for (const [step, p] of Object.entries(STEP_PLAN)) for (const h of p.hosts) if (!h.startsWith("@")) add(h, `step ${step}`);
for (const h of [...READER_HOSTS, ...SPORT_READER_HOSTS]) add(h, "question readers");
for (const s of S4_SOURCES) if (s.verdict === "built") add(s.host, "sources catalog");
for (const list of Object.values(news)) if (Array.isArray(list)) for (const s of list) if (s?.host && !s.status && s.state !== "off") add(s.host, "bet news");
const rejected = Object.values(news).flatMap((l) => (Array.isArray(l) ? l.filter((s) => s?.status && s.host) : []));

const tally = new Map();
if (process.argv[2]) for (const m of readFileSync(process.argv[2], "utf8").matchAll(/\bH (\S+) (\d+) (\d+) (\d+)/g)) tally.set(m[1].toLowerCase(), { req: +m[2], refused: +m[3] });
const literal = new Set();
const text = new Map(notes.map((f) => [f, readFileSync(f, "utf8")]));
for (const f of code) for (const m of text.get(f).matchAll(/https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) literal.add(m[1].toLowerCase());
const OURS = /vercel\.app$|^news\.ycombinator\.com$|^www\.ioneer\.com$/; // this site itself, and links whose requests are the newsroom job's
for (const h of literal) if (tally.has(h) && !OURS.test(h)) add(h, "address in the code");

const CHECK = /robots|\bterms\b(?! of (?:the|a) )|licen[cs]e|public domain|open data|government work|personal[- ]use|\bcc[- ]by\b/i;
const lines = [...text].flatMap(([f, t]) => t.split("\n").map((l, i, all) => (/^\s*(\/\/|\*)/.test(l) ? all.slice(i, i + 3).filter((x) => /^\s*(\/\/|\*)/.test(x)).join(" ") : l)).flatMap((l) => (CHECK.test(l) ? [{ f, l: l.toLowerCase() }] : [])));
const UNREAD = /terms(?: of service)?(?: page)? (?:not|un)-?\s?read|no terms page read|terms unread|not re-read|licen[cs]e (?:variant )?u\b/i; // a note that nobody has looked
const NEAR = 260; // the word must stand within this many characters of the host's name
const esc = (s) => s.replace(/[.]/g, "\\.");
// Read by hand: the line the search found is about something else (Polymarket: a Substack newsletter; OKX: another venue; GitHub: another
// publisher's files kept there; the Commission: another EU agency).
const NOT_A_RECORD = new Set(["clob.polymarket.com", "data-api.polymarket.com", "gamma-api.polymarket.com", "xtracker.polymarket.com", "api.github.com", "github.com", "ec.europa.eu", "www.okx.com"]);
// Found by hand: the record does not name the host on the same line.
const BY_HAND = { "www.gov.uk": "research/media7-sources.md", "www.dailyfantasyfuel.com": "src/lib/dfs.server.ts", "api.collegebasketballdata.com": "research/bp14/audit.md", "www.courtlistener.com": "src/lib/sources5/catalog.ts", "api.steampowered.com": "research/free-data-sources-2026-12.md" };
// Read by hand: the recorded check says the address may not be read by programs, or the publisher refused, and code still asks.
const SAYS_NO = {
  "query1.finance.yahoo.com": ["research/options2-sources.md", "robots.txt disallows every path"],
  "query2.finance.yahoo.com": ["research/options2-sources.md", "robots.txt disallows every path"],
  "search.cnbc.com": ["research/betsmedia-sources.md", "robots.txt disallows every path but for Googlebot"],
  "apps.bea.gov": ["research/betsmedia-sources.md", "robots.txt disallows every path"],
  "feeds.bbci.co.uk": ["src/lib/bet-media/sources.ts", "terms: business use needs permission, no computer analysis"],
  "www.billboard.com": ["src/lib/bet-media/sources.ts", "terms: no tools that aggregate or analyse"],
  "www.cbssports.com": ["src/lib/bet-media/sources.ts", "publisher's terms forbid automated gathering (its robots.txt allows the file read)"],
  "api.llama.fi": ["research/free-data-sources-2026-12.md", "terms forbid republishing without permission"],
  "stablecoins.llama.fi": ["research/free-data-sources-2026-12.md", "terms forbid republishing without permission"],
  "www.boxofficemojo.com": ["research/free-data-sources-2026-12.md", "terms forbid robots and screen scraping"],
  "www.nasdaqtrader.com": ["research/free-data-sources-2026-12.md", "showing its content needs written consent"],
  "www.nasdaq.com": ["research/free-data-sources-2026-12.md", "terms bar automated capture (robots.txt allows the feed)"],
  "www.sca.isr.umich.edu": ["research/free-data-sources-2026-12.md", "reuse needs written consent; four-week embargo on the public site"],
  "www.bankofcanada.ca": ["research/media5-sources.md", "terms page answered 403 to a builder; host marked refused there"],
  "www.federalregister.gov": ["research/free-data-sources-2026-12.md", "showed a bot check to a builder; marked not to be used"],
};
const parent = (h) => { const p = h.split("."); const n = /\.(gov|co|org|ac|gc|go)\.[a-z]{2}$|\.europa\.eu$/.test(h) ? 3 : 2; return p.slice(-n).join("."); };
const shown = new Map();
function record(h) {
  if (SAYS_NO[h]) return { kind: "says no", files: [SAYS_NO[h][0]], why: SAYS_NO[h][1] };
  if (NOT_A_RECORD.has(h)) return { kind: "none", files: [] };
  const find = (re) => lines.filter((x) => [...x.l.matchAll(new RegExp(re, "g"))].some((m) => { const at = x.l.slice(Math.max(0, m.index - NEAR), m.index + NEAR); if (!CHECK.test(at) || UNREAD.test(at)) return false; shown.set(h, shown.get(h) ?? `${x.f}: ${at.slice(Math.max(0, at.search(CHECK) - 90), at.search(CHECK) + 110)}`); return true; })).map((x) => x.f);
  const rank = (fs) => [...new Set(fs)].sort((a, b) => Number(b.endsWith(".md")) - Number(a.endsWith(".md")) || a.localeCompare(b));
  if (BY_HAND[h]) return { kind: "host", files: [BY_HAND[h]] };
  const exact = rank(find(new RegExp(`(^|[^a-z0-9.-])${esc(h)}(?![a-z0-9-]|\\.[a-z])`)));
  if (exact.length) return { kind: "host", files: exact };
  const near = rank(find(new RegExp(`(^|[^a-z0-9-])${esc(parent(h))}(?![a-z0-9-]|\\.[a-z])`)));
  return near.length ? { kind: "domain", files: near } : { kind: "none", files: [] };
}
const rows = [...from].map(([h, why]) => ({ h, why: [...why], use: tally.get(h)?.req ?? 0, refused: tally.get(h)?.refused ?? 0, gated: gatedHost(h) != null, rec: record(h) })).sort((a, b) => b.use - a.use || b.why.length - a.why.length || a.h.localeCompare(b.h));
const live = rows.filter((r) => !r.gated);
const n = (k) => live.filter((r) => r.rec.kind === k).length;
if (process.argv[3] !== "table") console.log(JSON.stringify({ askable: rows.length, gated: rows.length - live.length, open: live.length, recordForHost: n("host"), recordForDomainOnly: n("domain"), saysNo: n("says no"), noRecord: n("none"), tallyHosts: tally.size, tallyNotInSource: [...tally.keys()].filter((h) => !from.has(h)).length }));
const out = (r) => `${r.h} | ${r.use} | ${r.rec.kind} | ${r.rec.files.slice(0, 2).join(", ")} | ${r.why.length} ${r.why[0]}`;
const SAID = { host: "yes", domain: "yes, for another address of the publisher", none: "**none**" };
if (process.argv[3] === "table") {
  console.log("| Host | Requests, 24 h | Terms or robots check on record | Where |\n|---|---|---|---|");
  for (const r of live) console.log(`| ${r.h} | ${r.use} | ${r.rec.why ? `**says no**: ${r.rec.why}` : SAID[r.rec.kind]} | ${r.rec.files.slice(0, 1).map((f) => `\`${f}\``).join("")} |`);
  process.exit(0);
}
console.log(live.map(out).join("\n"));
console.log("ASKED IN THE DAY " + JSON.stringify(Object.fromEntries(["host", "domain", "says no", "none"].map((k) => [k, live.filter((r) => r.use > 0 && r.rec.kind === k).length]))));
const rest = [...tally].filter(([h]) => !from.has(h) && !OURS.test(h));
console.log(`OTHER HOSTS ${rest.length}, requests ${rest.reduce((n, [, t]) => n + t.req, 0)}`);
if (process.argv[3] === "show") console.log(live.filter((r) => r.rec.kind !== "none").map((r) => `S ${r.h} [${r.rec.kind}] ${shown.get(r.h)}`).join("\n"));
console.log("NOTE AGAINST, STILL ASKED " + rejected.filter((x) => live.some((r) => r.h === x.host)).map((x) => `${x.host}: ${x.status}: ${x.why}`).join("\n  "));
console.log("GATED " + rows.filter((r) => r.gated).map((r) => r.h).join(" "));
console.log("ADDRESS ONLY " + [...literal].filter((h) => !from.has(h)).sort().join(" "));
console.log("TALLY ONLY " + [...tally].filter(([h]) => !from.has(h)).sort((a, b) => b[1].req - a[1].req).slice(0, 60).map(([h, t]) => `${h} ${t.req}`).join(", "));
