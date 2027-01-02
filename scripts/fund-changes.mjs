// fund2 (2026-12-31; research/fund/round2.md): what managers bought and sold between the two newest quarter ends, on the
// GitHub Actions runner, right after the reader (fund-holdings.yml). It asks only the site, for the packs already stored.
// Two programs written apart (src/lib/funds/changes.ts and scripts/fund1-second.py) work on the same packs; nothing is
// posted unless they agree and the finished lists pass a last look (src/lib/funds/guard.ts). Splits and new stock numbers are
// seen by each program in its own way first ("see"), and only what both see is used (fund2b). With one quarter stored it makes the two lists that need no earlier one. It prints counts only.
//   CRON_SECRET=... node --max-old-space-size=10000 --experimental-strip-types scripts/fund-changes.mjs
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { apartFrom, basisBetween, changesOf, differences, noBasis, packBasis, quarterFromPacks, shapeChanges } from "../src/lib/funds/changes.ts";
import { refusals } from "../src/lib/funds/guard.ts";

const HALF = 1_800_000, ROWS = 2000, PEOPLE = 5000;
/** The second program on a folder of packs: what it sees, or, once the basis is settled, the changes. */
export const second = (dir, what = "packs") => new Promise((done, fail) => execFile("python3", [fileURLToPath(new URL("./fund1-second.py", import.meta.url)), what, dir], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024, timeout: 40 * 60_000 }, (e, out) => (e ? fail(new Error(`the second program failed (${e.code ?? e.signal ?? "?"})`)) : done(JSON.parse(out)))));

/** One run against the site; `get`, `post`, the clock and the second program are handed in for the test. */
export async function run({ get, post, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), say = console.log, other = second }) {
  const window = async () => { const into = now() % HALF; if (into >= 9.3 * 60_000) await sleep(HALF - into + 5000); };
  const ask = async (what, args) => { await window(); const r = await get(what, args); if (r.ok === false) throw new Error(`${what}: ${r.why ?? r.error ?? r.note ?? "no answer"}`); return r; };
  const plan = await ask("changes", {});
  if (!plan.go) return say(plan.why);
  const dir = mkdtempSync(join(tmpdir(), "fund2-"));
  try {
    const read = async (which, quarter) => {
      const refs = (await ask("refs", { quarter })).rows, reports = [];
      writeFileSync(join(dir, `refs-${which}.json`), JSON.stringify(refs));
      for (let after = "", n = 0; after != null; n++) {
        const p = await ask("part", { quarter, after });
        writeFileSync(join(dir, `${which}-${String(n).padStart(4, "0")}.json`), JSON.stringify(p));
        reports.push(...p.reports); after = p.next;
      }
      if (!reports.length || !refs.length) throw new Error(`${quarter}: no positions came`);
      return { q: quarterFromPacks(reports, refs), refs };
    };
    const b = await read("b", plan.quarter), a = plan.before ? await read("a", plan.before) : null, splits = plan.before ? (await ask("splits", { quarter: plan.quarter })).rows : [];
    const apart = apartFrom(b.q, b.refs);
    if (apart) throw new Error(`${apart} stocks have other holders in the packs than in the store; nothing is posted`);
    const basis = a ? basisBetween(a.q, b.q, await other(dir, "see"), new Map(splits)) : noBasis(), c = changesOf(a?.q ?? null, b.q, basis), unfit = { now: b.q.unfit, before: a?.q.unfit ?? [] };
    writeFileSync(join(dir, "basis.json"), JSON.stringify(packBasis(basis)));
    if (a) { const d = differences(c, await other(dir, "packs"), unfit); if (d.length) throw new Error(`the two programs do not agree: ${d.join("; ")}; nothing is posted`); }
    const { rows, blob } = shapeChanges(plan.quarter, plan.before, c, b.refs, a?.refs ?? [], splits.length, unfit), no = refusals(a?.q ?? null, b.q, c, blob);
    if (no.length) throw new Error(`the lists do not pass the last look: ${no.join("; ")}; nothing is posted`);
    const send = async (what, body) => { await window(); const r = await post(what, plan.quarter, gzipSync(JSON.stringify(body))); if (r.ok !== true) throw new Error(`${what}: ${r.why ?? r.error ?? r.note ?? "no answer"}`); };
    for (let i = 0; i < rows.length; i += ROWS) await send("changes", rows.slice(i, i + ROWS));
    for (let i = 0; i < c.turned.length; i += PEOPLE) await send("turned", c.turned.slice(i, i + PEOPLE));
    await send("lists", { print: plan.print, rows: rows.length, blob });
    const { lists: _, basis: __, unfit: ___, ...told } = blob;
    say(JSON.stringify({ ...told, unfit: unfit.now.length, unfitBefore: unfit.before.length, stockLines: rows.length, holderBytes: rows.reduce((n, r) => n + Buffer.byteLength(r.top, "base64"), 0), twoProgramsAgree: a ? true : "one quarter only: nothing to compare" }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const base = "https://pulse-desk-kappa-two.vercel.app/api/jobs", headers = { Authorization: `Bearer ${process.env.CRON_SECRET ?? ""}`, "User-Agent": "github-actions-fund-holdings" };
  const json = async (r) => { try { return await r.json(); } catch { return { ok: false, error: `HTTP ${r.status}` }; } };
  const call = async (q, init) => { try { return await fetch(`${base}?${new URLSearchParams(q)}`, { ...init, headers, signal: AbortSignal.timeout(120_000) }); } catch (e) { return new Response(JSON.stringify({ ok: false, error: `no answer (${e?.name ?? "error"})` })); } };
  const retry = async (f) => { for (let i = 0; ; i++) { const r = await f(); if (r.ok !== false || i === 2 || (r.note !== "outside the database window" && !/no answer|HTTP 5/.test(r.error ?? ""))) return r; await new Promise((x) => setTimeout(x, 20_000)); } };
  await run({
    get: (what, args) => retry(async () => { const r = await call({ fund: what, ...args }, {}); return r.headers.get("content-type") === "application/gzip" ? JSON.parse((await import("node:zlib")).gunzipSync(Buffer.from(await r.arrayBuffer())).toString("utf8")) : json(r); }),
    post: (what, quarter, body) => retry(async () => json(await call({ fund: what, quarter }, { method: "POST", body }))),
  }).catch((e) => { console.log(`::error::${e.message}`); process.exitCode = 1; });
}
