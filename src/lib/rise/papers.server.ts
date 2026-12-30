// rise7: the stored papers that no study has set beside a rise yet, by the session each could first move the price: a foreign
// company's 6-K and yearly report, takeover papers, quarterly and yearly reports, and the 8-K subjects the studies' own list
// (catalysts5/study.ts filingTypes) leaves out. For the project's own studies (/api/jobs?rise=papers&part=N, CRON_SECRET,
// database window). Store reads only; no text of a paper, no price, nothing written.
import { gzipSync } from "node:zlib";
import { exportPlan, foreignListing } from "../catalysts5/export.server.ts";
import type { Sql } from "../db.ts";
import { trueAcceptedSql } from "../filings/clock.ts";
import { reactionSession } from "../history/digest.ts";

export const PAPERS_PER_PART = 400;
const USED = new Set(["2.02", "1.01", "1.02", "2.01", "5.01", "1.03", "3.01", "3.02", "5.02", "5.03", "7.01", "8.01", "9.01"]);
const FORMS = /^(6-K|20-F|40-F|10-Q|10-K|NT 10-[QK]|425|S-4|F-4|(DEFM|PREM)14[AC]|SC TO-[ITC]|SC 14D9|SC 13E3|8-A12B|10-12B|15-12[BG]|25(-NSE)?)(\/A)?$/;
/** What a stored paper adds: its form, or an 8-K's subjects the studies do not use. Empty when they use it already or never will. */
export function paperKinds(form: string, items: string): string[] {
  const f = form.trim().toUpperCase();
  if (f === "8-K") return items.split(/[,\s]+/).map((x) => x.trim()).filter((x) => /^\d\.\d\d$/.test(x) && !USED.has(x)).map((x) => `8-K ${x}`);
  return FORMS.test(f) ? [f] : [];
}

/** One part, gzipped JSON: every US listing of it with [day number, kind]. Null past the last part. */
export async function papersPart(sql: Sql, part: number): Promise<Buffer | null> {
  const all = (await exportPlan(sql)).map((x) => x.s).filter((s) => !foreignListing(s)), parts = Math.ceil(all.length / PAPERS_PER_PART), symbols = all.slice(part * PAPERS_PER_PART, (part + 1) * PAPERS_PER_PART);
  if (!symbols.length) return null;
  const who = await sql<{ cik: string; s: string }>`select s.cik, i.value as s from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null where s.cik is not null and s.kind in ('s', 'a') and upper(i.value) = any(${symbols}::text[])`;
  const of = new Map<string, string[]>(), out = new Map<string, Array<[number, string]>>();
  for (const r of who) of.set(r.cik, [...(of.get(r.cik) ?? []), r.s.toUpperCase()]);
  // a failed read fails the part: an empty list would look like a company that files nothing
  const rows = of.size ? await sql.query<{ cik: string; form: string; items: string | null; filed: unknown; accepted_at: unknown }>(`select cik, form, items, filed, ${trueAcceptedSql("f")} as accepted_at from sec_filings f where cik = any($1::text[]) and form !~ '^(3|4|5|144|424B|SC 13|SCHEDULE 13)'`, [[...of.keys()]]) : [];
  for (const r of rows) {
    const kinds = paperKinds(r.form, r.items ?? "");
    if (!kinds.length) continue;
    const ms = r.accepted_at instanceof Date ? r.accepted_at.getTime() : r.accepted_at ? Date.parse(String(r.accepted_at)) : Number.NaN;
    const day = Number.isFinite(ms) ? reactionSession(ms) : String(r.filed instanceof Date ? r.filed.toISOString() : r.filed).slice(0, 10), n = Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
    for (const s of of.get(r.cik) ?? []) out.set(s, [...(out.get(s) ?? []), ...kinds.map((k): [number, string] => [n, k])]);
  }
  return gzipSync(Buffer.from(JSON.stringify({ v: 1, clock: "right", part, parts, symbols: symbols.map((s) => ({ s, papers: (out.get(s) ?? []).sort((p, q) => p[0] - q[0]) })) }), "utf8"));
}
