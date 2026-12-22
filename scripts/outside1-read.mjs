// outside1: one read of the three stored tables the base-rate history test needs (register
// 2026-12-22-outside1-ladder-history), through the site's read-only export route (/api/jobs?backup=page), inside the
// database window only (minutes :00-:09 and :30-:39; it stops at :09 and :39 and resumes from its saved cursor).
// Pages are kept OUTSIDE the repository (argv[2], a scratch folder): only aggregates are committed.
// Usage: node scripts/outside1-read.mjs <dir> <table> [<table> ...]   (bet_marks, bet_results, bet_mark_events)
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const [dir, ...tables] = process.argv.slice(2);
if (!dir || !tables.length) throw new Error("usage: outside1-read.mjs <dir> <table>...");
mkdirSync(dir, { recursive: true });
const site = "https://pulse-desk-kappa-two.vercel.app";
const secret = readFileSync(join(homedir(), ".config/pulse-desk/cron-secret"), "utf8").trim();
const open = () => {
  const m = new Date().getUTCMinutes() % 30;
  return m < 9;
};
for (const table of tables) {
  const state = join(dir, `${table}.cursor.json`);
  const out = join(dir, `${table}.ndjson`);
  let s = existsSync(state) ? JSON.parse(readFileSync(state, "utf8")) : { after: null, done: false, pages: 0, rows: 0 };
  while (!s.done) {
    if (!open()) {
      console.log(`${table}: outside the window after ${s.pages} pages (${s.rows} rows); run again in the next window`);
      process.exit(0);
    }
    const u = new URL(`${site}/api/jobs`);
    u.searchParams.set("backup", "page");
    u.searchParams.set("table", table);
    u.searchParams.set("limit", "5000");
    if (s.after) u.searchParams.set("after", JSON.stringify(s.after));
    const r = await fetch(u, { headers: { authorization: `Bearer ${secret}` } });
    if (!r.ok) {
      console.log(`${table}: HTTP ${r.status}; stopped (not retried)`);
      process.exit(1);
    }
    const j = await r.json();
    if (!j.ok) {
      console.log(`${table}: ${j.error ?? "not ok"}; stopped`);
      process.exit(1);
    }
    if (j.lines.length) appendFileSync(out, j.lines.join("\n") + "\n");
    s = { after: j.next, done: j.done, pages: s.pages + 1, rows: s.rows + j.lines.length };
    writeFileSync(state, JSON.stringify(s));
  }
  console.log(`${table}: done, ${s.pages} pages, ${s.rows} rows`);
}
