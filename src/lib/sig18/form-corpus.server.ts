// sig18 (register 2026-12-27-sig18-blank-check-form-label): the near-$10 corpus labelled from its stored SEC form
// history. Store reads only: the SEC is not asked and nothing is written. Reached through the secret-guarded
// /api/collect (?only=audit1&family=sig12&step=corpus-forms) by a person inside the database window. The rows are sig15's
// corpus read (same session, band, directory siblings and SIC copies); the filings are sec_filings under each row's CIK.
// While a gate fails, only the learn half's labels are listed and no score of either half is worked out (form-label.ts).
import type { Sql } from "../db.ts";
import { corpusRead } from "../sig15/corpus.server.ts";
import { halfOf } from "../sig15/corpus.ts";
import { FORM_LABEL_ID, formLabel, judgeForms, type Filing, type FormRow } from "./form-label.ts";

type CorpusAnswer = { ok?: boolean; error?: string; day?: string; columns?: string[]; rows?: unknown[][]; more?: number };

export async function corpusForms(sql: Sql, deps: Parameters<typeof corpusRead>[2] = {}): Promise<Record<string, unknown>> {
  const got = (await corpusRead(sql, 5000, deps)) as CorpusAnswer;
  if (got.ok === false || !got.rows || !got.columns) return { ok: false, error: got.error ?? "the corpus could not be read" };
  if (got.more) return { ok: false, error: `${got.more} corpus rows were not read` };
  const at = (name: string) => got.columns!.indexOf(name);
  const [S, N, C, R, V, B, I] = ["symbol", "name", "close", "ret20", "verdict", "siblings", "sic"].map(at);
  const symbols = got.rows.map((r) => String(r[S]));
  const cikOf = new Map<string, string>();
  const byCik = new Map<string, Filing[]>();
  if (symbols.length) {
    for (const r of await sql<{ s: string; cik: string }>`select upper(i.value) as s, min(sc.cik) as cik from security_ids i join securities sc on sc.security_id = i.security_id
      where i.scheme = 'yahoo' and i.valid_to is null and sc.cik is not null and upper(i.value) = any(${symbols}::text[]) group by 1`) cikOf.set(String(r.s), String(Number(r.cik)));
    const ciks = [...new Set(cikOf.values())];
    // Every company with any stored filing, then only the forms the label reads.
    for (const r of await sql<{ cik: string }>`select distinct cik from sec_filings where cik = any(${ciks}::text[])`) byCik.set(String(r.cik), []);
    for (const r of await sql<{ cik: string; form: string; filed: string; items: string }>`select cik, form, filed::text as filed, items from sec_filings
      where cik = any(${ciks}::text[]) and form in ('8-K', 'S-1', 'S-1/A', 'F-1', 'F-1/A', '424B1', '424B3', '424B4', '424B8') order by filed, accession`)
      byCik.get(String(r.cik))?.push({ form: r.form, filed: String(r.filed).slice(0, 10), items: r.items ?? "" });
  }
  // A company whose stored list holds none of the forms above still has a list: a 10-K stands in so it is not "no stored list".
  const filingsOf = (s: string): Filing[] | null => {
    const cik = cikOf.get(s);
    if (!cik) return null;
    const list = byCik.get(cik);
    return list == null ? [] : list.length ? list : [{ form: "other", filed: "", items: "" }];
  };
  const rows: FormRow[] = got.rows.map((r) => ({
    symbol: String(r[S]), name: String(r[N] ?? ""), kind: "stock", close: r[C] as number | null, ret20: r[R] as number | null, verdict: r[V] as number | null,
    siblings: r[B] as string | null, sic: r[I] as string | null, revenue: null, filings: filingsOf(String(r[S])),
  }));
  const j = judgeForms(rows);
  const listed = j.judged ? rows : rows.filter((r) => halfOf(r.symbol) === "learn");
  return {
    ok: true,
    registerId: FORM_LABEL_ID,
    at: new Date().toISOString(),
    day: got.day,
    ...j,
    listedHalves: j.judged ? "both" : "learn only (a gate failed, so the held-out half is not listed or scored)",
    columns: ["symbol", "name", "label", "reason", "listed", "sic", "half"],
    rows: listed.map((r) => {
      const l = formLabel(r.filings);
      return [r.symbol, r.name, l.label, l.reason, l.listed, r.sic, halfOf(r.symbol)];
    }),
  };
}
