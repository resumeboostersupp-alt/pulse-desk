// Politicians' trades, Senate side (owneryes, 2026-12-14): the reader and the page's read. Runs ONLY on the deployed
// server, called by .github/workflows/senate-ptr.yml through /api/jobs?mode=senate-ptr inside the database window.
// Never run from a builder's machine.
//
// Politeness (binding): this is the site's ONE reader of efdsearch.senate.gov. Every request waits GAP_MS after the
// one before; a run makes at most LIST_PAGES list requests and READS_PER_RUN report pages. A 403, 418, 429 or 451, or a
// page that is a bot check / block page, writes kv senate-refusal and the reader asks nothing more until a PERSON
// clears that key: it never retries, never switches client, never tries another address.
import { EFD_HOST, LANDING_URL, PTR_TYPE, REPORTS_URL, SEARCH_URL, SENATE_LINE_READ, csrfFromHtml, efdDateTime, isChallenge, parsePtrPage, parseReportList, ptrPageUrl } from "./senate-trades.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export const SENATE_REFUSAL_KEY = "senate-refusal";
export const SENATE_STATE_KEY = "senate-ptr-state";
export const GAP_MS = 2_000;
export const LIST_PAGES = 3;
export const LIST_LENGTH = 100;
export const READS_PER_RUN = 8;
/** The first run lists reports filed from here (about two years); later runs from the last listing minus 14 days. */
export const BACKFILL_FROM = "2025-01-01";
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0; personal non-commercial research)";
const REQUEST_MS = 20_000;

export class SenateRefused extends Error {
  readonly status: number | "challenge";
  constructor(status: number | "challenge", why: string) {
    super(`${EFD_HOST} refused (${status}): ${why}`);
    this.status = status;
  }
}

type State = { since: string; offset: number; listedAt: string | null; total: number | null };

async function kvGet<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: unknown }>`select value, at from kv where key = ${key}`;
  if (!row) return null;
  const v = row.value;
  return { value: (typeof v === "string" ? JSON.parse(v) : v) as T, at: row.at instanceof Date ? row.at.toISOString() : String(row.at) };
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** A session with eFD: cookies kept by hand (redirects not followed, so a Set-Cookie on a 302 is not lost). */
function session(fetchImpl: Fetcher) {
  const jar = new Map<string, string>();
  const keep = (res: Response) => {
    const h = res.headers as Headers & { getSetCookie?: () => string[] };
    const list = typeof h.getSetCookie === "function" ? h.getSetCookie() : (res.headers.get("set-cookie") ?? "").split(/,(?=\s*[A-Za-z0-9_-]+=)/).filter(Boolean);
    for (const c of list) {
      const m = /^\s*([^=;\s]+)=([^;]*)/.exec(c);
      if (m) jar.set(m[1], m[2]);
    }
  };
  const ask = async (url: string, init: RequestInit = {}): Promise<{ status: number; text: string; type: string; location: string | null }> => {
    const headers: Record<string, string> = { "User-Agent": UA, Accept: "text/html,application/json;q=0.9,*/*;q=0.8", ...(init.headers as Record<string, string> | undefined) };
    if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetchImpl(url, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(REQUEST_MS) });
    keep(res);
    const text = await res.text().catch(() => "");
    if ([403, 418, 429, 451].includes(res.status)) throw new SenateRefused(res.status, `answered ${res.status}`);
    if (isChallenge(text)) throw new SenateRefused("challenge", "a bot check or block page");
    return { status: res.status, text, type: res.headers.get("content-type") ?? "", location: res.headers.get("location") };
  };
  return { ask, cookie: (k: string) => jar.get(k) ?? null };
}

const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type SenateRun = { ok: boolean; ran: boolean; note: string; listed: number; read: number; trades: number; refused: boolean };

/** /api/jobs?mode=senate-ptr: list new reports, then read the newest unread e-filed ones. */
export async function runSenateJob(sql: Sql, opts: { fetchImpl?: Fetcher; now?: number; gapMs?: number; budgetMs?: number } = {}): Promise<SenateRun> {
  const now = opts.now ?? Date.now();
  const gap = opts.gapMs ?? GAP_MS;
  const until = Date.now() + (opts.budgetMs ?? 45_000);
  const held = await kvGet<{ status: number | "challenge"; at: string; why: string }>(sql, SENATE_REFUSAL_KEY);
  if (held) return { ok: true, ran: false, note: `held: eFD refused on ${held.value.at} (${held.value.status}); nothing is asked until a person clears kv ${SENATE_REFUSAL_KEY}`, listed: 0, read: 0, trades: 0, refused: true };
  const s = session(opts.fetchImpl ?? (fetch as Fetcher));
  let listed = 0;
  let read = 0;
  let trades = 0;
  const notes: string[] = [];
  try {
    // 1. The agreement (owner accepted, 2026-12-14).
    const landing = await s.ask(LANDING_URL);
    const token = csrfFromHtml(landing.text);
    if (!token) return { ok: false, ran: true, note: "the eFD start page has no agreement form (layout changed?): nothing read", listed, read, trades, refused: false };
    await sleep(gap);
    const agreed = await s.ask(LANDING_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: LANDING_URL }, body: form({ csrfmiddlewaretoken: token, prohibition_agreement: "1" }) });
    if (agreed.status >= 400) return { ok: false, ran: true, note: `the agreement was not accepted (HTTP ${agreed.status}): nothing read`, listed, read, trades, refused: false };

    // 2. The list of PTRs filed since the last listing (paged; a long backfill continues next run).
    const st: State = (await kvGet<State>(sql, SENATE_STATE_KEY))?.value ?? { since: BACKFILL_FROM, offset: 0, listedAt: null, total: null };
    let offset = st.offset;
    let done = false;
    for (let page = 0; page < LIST_PAGES && Date.now() + gap + 5_000 < until; page++) {
      await sleep(gap);
      const csrf = s.cookie("csrftoken") ?? token;
      const res = await s.ask(REPORTS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: SEARCH_URL, "X-CSRFToken": csrf, "X-Requested-With": "XMLHttpRequest" },
        body: form({ start: String(offset), length: String(LIST_LENGTH), report_types: `[${PTR_TYPE}]`, filer_types: "[]", submitted_start_date: efdDateTime(st.since), submitted_end_date: "", candidate_state: "", senator_state: "", office_id: "", first_name: "", last_name: "", csrfmiddlewaretoken: csrf }),
      });
      if (res.status >= 300 || !/json/i.test(res.type)) return { ok: false, ran: true, note: `the report list did not answer JSON (HTTP ${res.status}${res.location ? `, sent to ${res.location}` : ""}): the agreement session did not hold; nothing more asked`, listed, read, trades, refused: false };
      const list = parseReportList(JSON.parse(res.text));
      for (const r of list.rows) {
        const got = await sql`insert into senate_filings (id, kind, first_name, last_name, office, filed, title, status)
          values (${r.id}, ${r.kind}, ${r.first}, ${r.last}, ${r.office}, ${r.filed}, ${r.title}, ${r.kind === "paper" ? "paper" : "pending"}) on conflict (id) do nothing returning id`;
        listed += got.length;
      }
      offset += list.rows.length;
      st.total = list.total;
      if (list.rows.length < LIST_LENGTH || offset >= list.total) {
        done = true;
        break;
      }
    }
    const today = new Date(now).toISOString().slice(0, 10);
    const next: State = done ? { since: new Date(now - 14 * 86_400_000).toISOString().slice(0, 10), offset: 0, listedAt: new Date(now).toISOString(), total: st.total } : { ...st, offset };
    if (done && st.since === BACKFILL_FROM && st.listedAt == null) notes.push(`backfill listed from ${BACKFILL_FROM} to ${today}`);
    await kvSet(sql, SENATE_STATE_KEY, next);
    notes.push(`${listed} new reports listed${done ? "" : ` (listing continues next run from ${offset} of ${st.total ?? "?"})`}`);

    // 3. The newest unread e-filed reports.
    const pending = await sql<{ id: string; first_name: string; last_name: string; filed: unknown }>`
      select id, first_name, last_name, filed from senate_filings where status = 'pending' and kind = 'ptr' order by filed desc, id limit ${READS_PER_RUN}`;
    for (const f of pending) {
      if (Date.now() + gap + 5_000 > until) break;
      await sleep(gap);
      const page = await s.ask(ptrPageUrl("ptr", f.id), { headers: { Referer: SEARCH_URL } });
      if (page.status !== 200) {
        notes.push(`${f.id} answered ${page.status}`);
        if (page.status >= 300 && page.status < 400) break; // sent back to the agreement: stop this run
        continue;
      }
      const rows = parsePtrPage(page.text);
      const filed = f.filed instanceof Date ? f.filed.toISOString().slice(0, 10) : String(f.filed).slice(0, 10);
      const filer = `${f.first_name} ${f.last_name}`.trim();
      for (const r of rows) {
        await sql`insert into senate_trades (id, n, filer, filed, tx_date, owner, ticker, asset, asset_type, tx, amount, amount_lo, amount_hi, comment)
          values (${f.id}, ${r.n}, ${filer}, ${filed}, ${r.txDate}, ${r.owner}, ${r.ticker}, ${r.asset}, ${r.assetType}, ${r.tx}, ${r.amount}, ${r.amountLo}, ${r.amountHi}, ${r.comment}) on conflict (id, n) do nothing`;
      }
      await sql`update senate_filings set status = ${rows.length ? "read" : "no rows"}, rows = ${rows.length}, read_at = now() where id = ${f.id}`;
      read++;
      trades += rows.length;
    }
    notes.push(`${read} of ${pending.length} reports read, ${trades} transactions`);
    return { ok: true, ran: true, note: `senate trades: ${notes.join("; ")}`, listed, read, trades, refused: false };
  } catch (e) {
    if (e instanceof SenateRefused) {
      await kvSet(sql, SENATE_REFUSAL_KEY, { status: e.status, at: new Date(now).toISOString(), why: e.message });
      return { ok: false, ran: true, note: `senate trades: ${e.message}; the reader is held until a person clears kv ${SENATE_REFUSAL_KEY}${notes.length ? ` (${notes.join("; ")})` : ""}`, listed, read, trades, refused: true };
    }
    return { ok: false, ran: true, note: `senate trades: stopped: ${e instanceof Error ? e.message.slice(0, 160) : "error"}${notes.length ? ` (${notes.join("; ")})` : ""}`, listed, read, trades, refused: false };
  }
}

export type SenateTradeView = { id: string; filer: string; filed: string; txDate: string | null; owner: string; ticker: string | null; asset: string; assetType: string; tx: string | null; amount: string | null; link: string };
export type SenatePage = { line: string; held: string | null; filings: { listed: number; read: number; pending: number; paper: number }; listedAt: string | null; trades: SenateTradeView[]; papers: Array<{ filer: string; filed: string; link: string }> };

/** The page's read: store only, no host is asked. */
export async function loadSenatePage(sql: Sql, limit = 150): Promise<SenatePage> {
  const day = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
  const [c] = await sql<{ listed: number; read: number; pending: number; paper: number }>`
    select count(*)::int as listed, count(*) filter (where status in ('read', 'no rows'))::int as read, count(*) filter (where status = 'pending')::int as pending, count(*) filter (where kind = 'paper')::int as paper from senate_filings`;
  const rows = await sql<{ id: string; filer: string; filed: unknown; tx_date: unknown; owner: string; ticker: string | null; asset: string; asset_type: string; tx: string | null; amount: string | null }>`
    select id, filer, filed, tx_date, owner, ticker, asset, asset_type, tx, amount from senate_trades order by filed desc, id, n limit ${limit}`;
  const papers = await sql<{ id: string; first_name: string; last_name: string; filed: unknown }>`select id, first_name, last_name, filed from senate_filings where kind = 'paper' order by filed desc limit 20`;
  const held = await kvGet<{ at: string; status: unknown }>(sql, SENATE_REFUSAL_KEY);
  const st = await kvGet<State>(sql, SENATE_STATE_KEY);
  return {
    line: SENATE_LINE_READ,
    held: held ? `The reader is held: eFD refused on ${held.value.at.slice(0, 10)} (${String(held.value.status)}); a person must clear it.` : null,
    filings: { listed: Number(c?.listed ?? 0), read: Number(c?.read ?? 0), pending: Number(c?.pending ?? 0), paper: Number(c?.paper ?? 0) },
    listedAt: st?.value.listedAt ?? null,
    trades: rows.map((r) => ({ id: r.id, filer: r.filer, filed: day(r.filed)!, txDate: day(r.tx_date), owner: r.owner, ticker: r.ticker, asset: r.asset, assetType: r.asset_type, tx: r.tx, amount: r.amount, link: ptrPageUrl("ptr", r.id) })),
    papers: papers.map((p) => ({ filer: `${p.first_name} ${p.last_name}`.trim(), filed: day(p.filed)!, link: ptrPageUrl("paper", p.id) })),
  };
}
