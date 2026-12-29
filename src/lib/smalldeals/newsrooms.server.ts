// Small-company deals, companies' own newsrooms: the job (owneryes, owner 2026-12-14: "https://wallbox.com/en/newsroom/
// wallbox-45m-strategic-investment - look for articles this and put them in the small company deals tab"). Pure parts
// in newsrooms.ts. Runs on the deployed server only (mode=smalldeals-newsrooms, write window).
//
// Politeness, per company host:
//   - robots.txt is read first (a 404 means no rules) and honoured for every path asked; read again with each
//     re-discovery (every 7 days);
//   - one request at a time per host (politeFetch), DISCOVER_PER_RUN new sites and READS_PER_RUN reads a call, a second
//     apart; each newsroom is read at most every READ_EVERY_H hours (three times a day);
//   - a 403, 418, 429, 451 or a bot check marks the company "refused" with its status: that host is never asked again
//     by this job (any company on it) until a person clears the row, and no other host is tried in its place;
//   - hosts on the site's refused list are never asked;
//   - a redirect to another site is not followed further (status off-site).
import { isHostPaused } from "../ingest/stored-pauses.ts";
import { SITE_OVERRIDES, UA, feedLinks, isRefusal, listLink, newsroomDeals, parseFeed, parseListPage, robotsAllows, sameSite, siteFromSubmissions, siteFromText } from "./newsrooms.ts";

export { siteFromSubmissions, siteFromText };

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const DISCOVER_PER_RUN = 8;
export const READS_PER_RUN = 25;
export const READ_EVERY_H = 8;
const REDISCOVER_DAYS = 7;
/** Reads in a row with no answer after which a newsroom rests REDISCOVER_DAYS days. */
export const FAILS_TO_REST = 3;
const GAP_MS = 1_000;
const BODY_MAX = 1_500_000;

/** A company's website, kept the first time one is known (the SEC record, then its own release, then the owner's list). */
export async function noteSite(sql: Sql, cik: string, site: string | null, from: "sec" | "release" | "owner", symbol: string | null = null): Promise<void> {
  if (!site) return;
  const c = String(Number(cik));
  if (!c || c === "NaN") return;
  await sql`insert into company_newsrooms (cik, symbol, site, site_from) values (${c}, ${symbol}, ${site}, ${from}) on conflict (cik) do nothing`;
}

type Row = { cik: string; symbol: string | null; site: string; site_from: string; feed_url: string | null; list_url: string | null; kind: string | null; status: string; checked_at: string | null; last_read_at: string | null; note?: string | null };

export type NewsroomDeps = { fetchImpl?: typeof fetch; clock?: () => number; sleep?: (ms: number) => Promise<void>; until?: number; maxDiscover?: number; maxReads?: number };
export type NewsroomRun = { ok: boolean; note: string; summary: { discovered: number; found: number; reads: number; hits: number; refused: number } };

class Refused extends Error {
  status: number;
  host: string;
  constructor(status: number, host: string) {
    super(status ? `refused (${status}) by ${host}` : `${host} is held (refused before, or on the site's refused list)`);
    this.status = status;
    this.host = host;
  }
}

export async function runNewsroomJob(sql: Sql, now = Date.now(), deps: NewsroomDeps = {}): Promise<NewsroomRun> {
  const clock = deps.clock ?? Date.now;
  const until = deps.until ?? now + 40_000;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const summary = { discovered: 0, found: 0, reads: 0, hits: 0, refused: 0 };
  const { bandByCik } = await import("./reader.server.ts");
  const band = await bandByCik(sql);
  const symbolOf = new Map<string, string>([...band.byCik].map(([c, r]) => [c, r.symbol]));
  const cikOf = new Map<string, string>([...band.byCik].map(([c, r]) => [r.symbol, c]));
  for (const [sym, o] of Object.entries(SITE_OVERRIDES)) {
    const c = cikOf.get(sym);
    if (!c) continue;
    await sql`insert into company_newsrooms (cik, symbol, site, site_from, list_url) values (${c}, ${sym}, ${o.site}, 'owner', ${o.list ?? null})
      on conflict (cik) do update set list_url = coalesce(company_newsrooms.list_url, excluded.list_url) where company_newsrooms.status in ('pending', 'none')`;
  }
  const ciks = [...symbolOf.keys()];
  if (!ciks.length) return { ok: true, note: `newsrooms: ${band.note ?? "no band company"}; nothing asked`, summary };
  await sql`update company_newsrooms set symbol = x.symbol from (select key as cik, value #>> '{}' as symbol from jsonb_each(${JSON.stringify(Object.fromEntries(symbolOf))}::jsonb)) x where company_newsrooms.cik = x.cik and company_newsrooms.symbol is distinct from x.symbol`;
  const { refusedHost } = await import("../ingest/refused-hosts.ts");
  const held = new Set((await sql<{ site: string }>`select site from company_newsrooms where status = 'refused'`).map((r) => new URL(r.site).hostname));
  const robotsCache = new Map<string, string>();
  const fetchImpl = deps.fetchImpl ?? null;
  let first = true;
  const get = async (url: string): Promise<{ status: number; body: string; finalUrl: string }> => {
    const host = new URL(url).hostname;
    if (held.has(host) || refusedHost(host) != null) throw new Refused(0, host);
    if (!first) await sleep(GAP_MS);
    first = false;
    const init = { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/atom+xml, text/html;q=0.9, */*;q=0.5" }, timeoutMs: 10_000 };
    const res = fetchImpl ? await fetchImpl(url, { headers: init.headers, signal: AbortSignal.timeout(10_000) }) : await (await import("../polite-fetch.ts")).politeFetch(url, init);
    const body = res.status === 200 ? (await res.text()).slice(0, BODY_MAX) : (await res.body?.cancel().catch(() => undefined), "");
    if (isRefusal(res.status, body)) {
      held.add(host);
      throw new Refused(res.status, host);
    }
    return { status: res.status, body, finalUrl: res.url || url };
  };
  const allowed = async (url: string): Promise<boolean> => {
    const u = new URL(url);
    if (!robotsCache.has(u.hostname)) {
      const r = await get(`${u.protocol}//${u.hostname}/robots.txt`);
      robotsCache.set(u.hostname, r.status === 200 ? r.body : "");
    }
    return robotsAllows(robotsCache.get(u.hostname)!, u.pathname + u.search);
  };
  const refuse = async (cik: string, e: Refused) => {
    summary.refused++;
    await sql`update company_newsrooms set status = 'refused', refused_status = ${e.status || null}, note = ${e.message.slice(0, 200)}, checked_at = ${new Date(now).toISOString()}::timestamptz where cik = ${cik}`;
  };
  const leadsFrom = async (row: Row, body: string, base: string, kind: string): Promise<number> => {
    const items = kind === "feed" ? parseFeed(body) : parseListPage(body, base);
    const hits = newsroomDeals(items, now);
    const host = new URL(base).hostname;
    let n = 0;
    for (const h of hits) {
      const got = await sql<{ id: string }>`
        insert into small_deal_leads (id, kind, symbol, cik, day, phrase, url, title, source)
        values (${`r:${row.cik}:${h.url.slice(0, 300)}`}, 'news', ${row.symbol ?? symbolOf.get(row.cik) ?? ""}, ${row.cik}, ${h.day}::date, ${h.phrase}, ${h.url}, ${h.title}, ${`newsroom:${host}`})
        on conflict (id) do nothing returning id`;
      n += got.length;
    }
    await sql`update company_newsrooms set last_read_at = ${new Date(now).toISOString()}::timestamptz, items_seen = items_seen + ${items.length}, hits = hits + ${n} where cik = ${row.cik}`;
    // media6: every recent item is also a stored headline of the company's own voice (news_items, source "newsroom"),
    // so its stock's news block and the entity sentiment features see it. Same body, no new request; never fails the read.
    try {
      const [{ newsroomNewsRows }, { storeRows }] = await Promise.all([import("../media6/newsroom-rows.ts"), import("../news-pipeline.server.ts")]);
      kept += (await storeRows(sql, newsroomNewsRows(items, row.symbol ?? symbolOf.get(row.cik) ?? null, now))).length;
    } catch {
      // the deals hit above is the step's own job; a headline copy that could not be stored is left for the next read
    }
    return n;
  };
  let kept = 0;
  const time = () => until - clock() > 6_000;

  // ---------- discovery: robots.txt, then the feed (or the listing) on the home page or the given listing
  const stale = new Date(now - REDISCOVER_DAYS * 86_400_000).toISOString();
  const pending = await sql<Row>`
    select cik, symbol, site, site_from, feed_url, list_url, kind, status, checked_at::text as checked_at, last_read_at::text as last_read_at from company_newsrooms
    where cik in (select jsonb_array_elements_text(${JSON.stringify(ciks)}::jsonb))
      and (status = 'pending' or (status in ('found', 'none') and checked_at < ${stale}::timestamptz))
    order by (site_from = 'owner') desc, checked_at nulls first, cik limit ${deps.maxDiscover ?? DISCOVER_PER_RUN}`;
  for (const row of pending) {
    if (!time()) break;
    summary.discovered++;
    const at = new Date(now).toISOString();
    try {
      const start = row.list_url ?? row.site;
      if (!(await allowed(start))) {
        await sql`update company_newsrooms set status = 'robots', note = ${`robots.txt disallows ${new URL(start).pathname}`}, checked_at = ${at}::timestamptz where cik = ${row.cik}`;
        continue;
      }
      const page = await get(start);
      if (page.status !== 200) {
        await sql`update company_newsrooms set status = 'none', note = ${`the page answered ${page.status}`}, checked_at = ${at}::timestamptz where cik = ${row.cik}`;
        continue;
      }
      if (!sameSite(new URL(page.finalUrl).hostname, new URL(start).hostname)) {
        await sql`update company_newsrooms set status = 'off-site', note = ${`redirected to ${new URL(page.finalUrl).hostname}`}, checked_at = ${at}::timestamptz where cik = ${row.cik}`;
        continue;
      }
      let feed: string | null = feedLinks(page.body, page.finalUrl)[0] ?? null;
      let list: string | null = row.list_url ?? listLink(page.body, page.finalUrl);
      let listBody: string | null = row.list_url ? page.body : null;
      if (!feed && list && !listBody && (await allowed(list)) && time()) {
        const lp = await get(list);
        if (lp.status === 200 && sameSite(new URL(lp.finalUrl).hostname, new URL(list).hostname)) {
          listBody = lp.body;
          feed = feedLinks(lp.body, lp.finalUrl)[0] ?? null;
        } else list = null;
      }
      if (feed && !(await allowed(feed))) feed = null;
      if (list && !(await allowed(list))) list = null;
      if (!feed && !list) {
        await sql`update company_newsrooms set status = 'none', note = 'no newsroom feed or press-release listing found on the site', checked_at = ${at}::timestamptz where cik = ${row.cik}`;
        continue;
      }
      const kind = feed ? "feed" : "page";
      await sql`update company_newsrooms set status = 'found', kind = ${kind}, feed_url = ${feed}, list_url = ${list}, note = null, checked_at = ${at}::timestamptz where cik = ${row.cik}`;
      summary.found++;
      // The listing already read is read for deals now; a feed is read in the step below.
      if (!feed && listBody != null) {
        summary.reads++;
        summary.hits += await leadsFrom({ ...row, kind }, listBody, list!, "page");
      }
    } catch (e) {
      if (e instanceof Refused) await refuse(row.cik, e);
      else await sql`update company_newsrooms set note = ${`not read: ${e instanceof Error ? e.message.slice(0, 120) : "error"}`}, checked_at = ${at}::timestamptz where cik = ${row.cik}`;
    }
  }

  // ---------- reads: each found newsroom at most every READ_EVERY_H hours, one per host a call
  const due = new Date(now - READ_EVERY_H * 3_600_000).toISOString();
  const toRead = await sql<Row>`
    select cik, symbol, site, site_from, feed_url, list_url, kind, status, checked_at::text as checked_at, last_read_at::text as last_read_at, note from company_newsrooms
    where status = 'found' and cik in (select jsonb_array_elements_text(${JSON.stringify(ciks)}::jsonb))
      and (last_read_at is null or last_read_at < ${due}::timestamptz)
    order by last_read_at nulls first, cik limit ${deps.maxReads ?? READS_PER_RUN}`;
  const hostsRead = new Set<string>();
  for (const row of toRead) {
    if (!time()) break;
    const target = row.feed_url ?? row.list_url;
    if (!target) continue;
    const host = new URL(target).hostname;
    if (hostsRead.has(host)) continue;
    hostsRead.add(host);
    try {
      if (!(await allowed(target))) {
        await sql`update company_newsrooms set status = 'robots', note = ${`robots.txt disallows ${new URL(target).pathname}`} where cik = ${row.cik}`;
        continue;
      }
      const r = await get(target);
      summary.reads++;
      if (r.status !== 200) {
        await sql`update company_newsrooms set last_read_at = ${new Date(now).toISOString()}::timestamptz, note = ${`the newsroom answered ${r.status}`} where cik = ${row.cik}`;
        continue;
      }
      summary.hits += await leadsFrom(row, r.body, r.finalUrl, row.feed_url ? "feed" : "page");
      if (row.note) await sql`update company_newsrooms set note = null where cik = ${row.cik}`;
    } catch (e) {
      if (e instanceof Refused) await refuse(row.cik, e);
      else if (!isHostPaused(e)) {
        // weak47: a read with no answer left last_read_at alone, so the row stayed first in line and was asked on every
        // run (ir.pnsmartenergy.com, 37 times on 2026-12-28, 35 with no answer). It now waits its READ_EVERY_H hours as
        // any other, and after FAILS_TO_REST in a row it rests REDISCOVER_DAYS days (status none, found again after).
        const fails = 1 + Number(/\((\d+) in a row\)/.exec(row.note ?? "")?.[1] ?? 0);
        const at = new Date(now).toISOString();
        await sql`update company_newsrooms set last_read_at = ${at}::timestamptz, note = ${`the newsroom did not answer (${fails} in a row)`},
          status = ${fails >= FAILS_TO_REST ? "none" : "found"}, checked_at = case when ${fails >= FAILS_TO_REST} then ${at}::timestamptz else checked_at end where cik = ${row.cik}`;
      }
    }
  }
  const note = `newsrooms: ${summary.discovered} site${summary.discovered === 1 ? "" : "s"} looked at (${summary.found} newsroom${summary.found === 1 ? "" : "s"} found), ${summary.reads} read, ${summary.hits} new newsroom hit${summary.hits === 1 ? "" : "s"}${summary.refused ? `; ${summary.refused} refused (held until a person clears them)` : ""}${kept ? `; ${kept} release${kept === 1 ? "" : "s"} kept as headlines` : ""}`;
  return { ok: true, note, summary };
}

export type NewsroomCounts = { sites: number; found: number; none: number; robots: number; refused: number; hits: number };

export async function newsroomCounts(sql: Sql): Promise<NewsroomCounts> {
  const rows = await sql<{ status: string; n: number; hits: number }>`select status, count(*)::int as n, coalesce(sum(hits), 0)::int as hits from company_newsrooms group by status`;
  const n = (s: string) => rows.find((r) => r.status === s)?.n ?? 0;
  return { sites: rows.reduce((a, r) => a + r.n, 0), found: n("found"), none: n("none") + n("off-site"), robots: n("robots"), refused: n("refused"), hits: rows.reduce((a, r) => a + r.hits, 0) };
}
