// fund2b (research/fund/round2b.md): 20 reports of a quarter by lot, each laid beside the SEC's own page of it. The site asks
// the SEC, in this reader's turn and under its counters (store.server.ts inTurn): one page a report, never one twice, nothing
// at all without `go`. What came of it stays in one row of the general store; the page itself is not kept. An address is made
// from a report we hold, never taken from the caller, and no answer holds a stock number (CUSIP).
import { createHash } from "node:crypto";
import type { Sql } from "../db.ts";
import { compare, readPage, type Compared } from "./compare.ts";
import { unpackHeld } from "./pack.ts";
import { isOpen } from "./quarters.ts";
import { inTurn, readState, turn, type Deps } from "./store.server.ts";
import { fullNumber } from "./tables.ts";

export const COMPARE_KEY = "fund-compare", COMPARE_SEED = "fund2b reports 2027-01-02", COMPARE_LOT = 20, MOST_PAGE = 40_000_000;
/** No further page is begun after this long in one call: the SEC readers' shared lease is held for 40 seconds and a page may take 25. Call again in the same turn. */
export const BEGIN_MS = 12_000;
type Row = Compared | { accession: string; manager: string; filed: string; right: null; why: string[] };
type Kept = Record<string, Record<string, Row & { at: string }>>;
const readKept = async (sql: Sql): Promise<Kept> => { const [r] = await sql<{ value: unknown }>`select value from kv where key = ${COMPARE_KEY}`, v = typeof r?.value === "string" ? JSON.parse(r.value) : r?.value; return v && typeof v === "object" ? (v as Kept) : {}; };
const keep = (sql: Sql, k: Kept) => sql`insert into kv (key, value, at) values (${COMPARE_KEY}, ${JSON.stringify(k)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
/** The order of the lot: the SHA-256 of the seed and the report's number. */
export const lotOf = (all: readonly string[], n = COMPARE_LOT): string[] => all.map((a) => [createHash("sha256").update(`${COMPARE_SEED}|${a}`).digest("hex"), a] as const).sort((x, y) => (x[0] < y[0] ? -1 : 1)).slice(0, n).map(([, a]) => a);
export const pageUrl = (cik: string, accession: string): string => `https://www.sec.gov/Archives/edgar/data/${cik}/${accession}.txt`;

type Ours = { accession: string; cik: string; quarter: string; filed: string; name: string; lines: number; unit: number; unit_why: string; value: number | null; held: string };
/** Without `go`: the lot, what is known of it, and why the SEC may not be asked now. With it: as many of the pages still missing as this turn allows. `report`: one report we hold beside the lot. */
export async function compareReports(sql: Sql, quarter: string, opt: { go?: boolean; report?: string } = {}, deps: Deps = {}) {
  if (!isOpen(quarter)) return { ok: false as const, why: "not an open quarter" };
  const now = (deps.now ?? Date.now)(), all = (await sql<{ accession: string }>`select accession from fund_reports where quarter = ${quarter}::date and role = 'first' and held is not null order by accession`).map((r) => r.accession);
  if (opt.report && !all.includes(opt.report)) return { ok: false as const, why: "no first report of that quarter under that number" };
  const lot = opt.report ? [opt.report] : lotOf(all), kept = await readKept(sql), mine = (kept[quarter] ??= {});
  const left = () => lot.filter((a) => !mine[a]);
  let stopped: string | null = null;
  if (opt.go && left().length) {
    const r = await inTurn(sql, deps, async (ask) => {
      const from = (deps.now ?? Date.now)();
      for (const a of left()) {
        if ((deps.now ?? Date.now)() - from > BEGIN_MS) return "call again: more pages are left than one call may ask for";
        const [o] = await sql<Ours>`select r.accession, r.cik, r.quarter::text as quarter, r.filed::text as filed, m.name, r.lines, r.unit, r.unit_why, r.value, encode(r.held, 'base64') as held from fund_reports r join fund_managers m on m.cik = r.cik where r.accession = ${a}`;
        const g = await ask(pageUrl(o.cik, a), undefined, MOST_PAGE);
        if (g.status !== 200 && g.status !== 404) return `no page came for one report (${g.status || "no answer"})`;
        const page = g.status === 200 && g.bytes.length ? readPage(new TextDecoder().decode(g.bytes)) : null, head = { accession: a, manager: o.name, filed: o.filed };
        let row: Row = { ...head, right: null, why: [g.status === 404 ? "the SEC has no page at that address" : g.bytes.length ? "the page is not in the expected shape" : "the page is too big to read here"] };
        if (page) {
          const numbers = [...new Set(page.lines.flatMap((l) => fullNumber(l.number) ?? []))], no = new Map((await sql.query<{ cusip: string; s: number }>(`select cusip, s from fund_stocks where cusip = any($1::text[])`, [numbers])).map((x) => [x.cusip, Number(x.s)]));
          row = compare(page, { accession: a, quarter: o.quarter, filed: o.filed, name: o.name, lines: Number(o.lines), unit: Number(o.unit), unitWhy: o.unit_why, value: o.value == null ? null : Number(o.value), held: unpackHeld(Buffer.from(o.held, "base64")) }, no);
        }
        mine[a] = { ...row, at: new Date((deps.now ?? Date.now)()).toISOString() };
        await keep(sql, kept);
      }
      return null;
    });
    stopped = "got" in r ? r.got : r.why;
  }
  const ids = [...new Set(lot.flatMap((a) => { const r = mine[a]; return r && "shown" in r ? r.shown.flatMap((x) => x.s ?? []) : []; }))], names = new Map((await sql.query<{ s: number; name: string }>(`select s, name from fund_stocks where s = any($1::int[])`, [ids])).map((r) => [Number(r.s), r.name]));
  const rows = lot.map((a) => { const r = mine[a]; return !r ? { accession: a, right: null, why: ["not read yet"] } : "shown" in r ? { ...r, shown: r.shown.map((x) => ({ ...x, name: x.s == null ? null : names.get(x.s) ?? null })) } : r; });
  return { ok: true as const, dry: !opt.go, quarter, seed: COMPARE_SEED, lot: lot.length, read: lot.length - left().length, right: rows.filter((r) => r.right === true).length, wrong: rows.filter((r) => r.right === false).length, stopped, mayAskNow: opt.go ? null : (await turn(sql, now, await readState(sql))) ?? "yes, with go=1", rows };
}
