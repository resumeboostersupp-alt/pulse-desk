// The collector step "sec figures" and the lookup (pure parts and the reasons in sec-figures.ts).
//
// HOSTS. data.sec.gov (one companyfacts file per company) and www.sec.gov (the ticker list, once every 30 days), both
// through company-fundamentals.server.ts loadFundamentals: the same reader, the same kept copy
// ("sec-fundamentals:<SYMBOL>"), the same shared refusal record ("sec-refusal": a 403 or 429 stops every SEC read on
// the site for a day) and the same rule that nothing is asked without the declared contact (SEC_CONTACT, set on the
// deployed server only: owner decision D1; never from a builder's machine). No second reader, no second store.
// PACE. One company at a time, a 500 ms pause, at most 25 companies and 20 seconds a pass: at most 2 requests a
// second to data.sec.gov. The other SEC step in a run, "revgrowth history" (revgrowth-history.server.ts), asks
// www.sec.gov for one file at a time, at most one a second, and runs last in the run with time of its own, so the two
// never ask together inside a run and, at worst (a separate call), come to 3 requests a second against the SEC's 10.
//
// WHY A PASS CAN READ FEW (seen live 2026-12-08: 25 companies on the first pass, 3 on a later one). The pass gets
// min(20 s, what the run has left less 3 s), so late in a crowded run it has a few seconds; and one read could take the
// reader's whole 20 s timeout, which is the whole pass. Since 2026-12-09 each read's own limit is cut to what the pass
// has left (readTimeoutMs), and the note says how long the pass had and its slowest read, so the run log shows which.
//
// EVIDENCE FOR THE GROWTH CARDS (revgrowth2, 2026-12-09). The Under $10 companies go first (secFigsOrder CardsFirst),
// and the facts file this step fetches for one of them is also read for "evidence from the latest report"
// (revgrowth-evidence.ts, kv "revgrowth-evidence:<SYMBOL>"): no extra request. Before this the only writer was the
// Under $10 context's SEC read, which found this step's copy fresh, fetched nothing, and so wrote nothing.
//
// COMPANIES A VISITOR ASKED FOR (under10all, 2026-12-12). A growth card opened for a company whose SEC copy or
// evidence has not been read puts it in kv "growth-card-queue" (growth-card.server.ts). Those companies are read
// before everything else here, oldest ask first, with the same pace and limits, and are treated as cards for the
// evidence. An ask leaves the queue once the company has been read (or was found to need no read).
//
// THE WIDE UNDER $10 LIST (under10all stage B, 2026-12-12; rules in under10-wide.ts). This step also keeps "All stocks
// under $10": before its reads it moves the list on to the newest whole listing (store only), it reads the list's
// companies after the asks, the cards and the lists (most traded first), keeps their evidence from the same file, and
// after its reads rebuilds the table the page shows. While more companies are due than an ordinary pass reads, a pass
// takes up to 40 companies, 30 seconds and a 300 ms pause (about 3 requests a second against the SEC's 10); with no
// backlog the ordinary 25 / 20 s / 500 ms apply (sec-figures.ts passPlan).
import type { Sql } from "./db.ts";
import { EVIDENCE_TRIED_KEY, SEC_FIGS_BACKLOG_MS, newestQuarter, passPlan, passTiming, qualityFill, readTimeoutMs, secFigsOrder, storedFromKept, withDividendShare, type SecStoredFigs } from "./sec-figures.ts";
import { wideOrder, type WideState } from "./under10-wide.ts";
import { EVIDENCE_PREFIX, evidenceFromFacts } from "./revgrowth-evidence.ts";
import { CARD_QUEUE_KEY, cleanQueue, queueOrder, type CardQueue } from "./growth-card.ts";

const PREFIX = "sec-fundamentals:";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
/** The SEC's spelling of a symbol (BRK.B -> BRK-B), as company-fundamentals keeps it. */
const secSym = (s: string) => s.trim().toUpperCase().replace(/\./g, "-");

/** The kept SEC figures for each symbol (keyed by the symbol as asked), in the growth readers' stored shape. */
export async function secFiguresFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, SecStoredFigs>> {
  const out = new Map<string, SecStoredFigs>();
  const want = [...new Set(symbols)];
  if (!want.length) return out;
  const bySec = new Map(want.map((s) => [`${PREFIX}${secSym(s)}`, s]));
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[...bySec.keys()]}::text[])`;
  for (const r of rows) {
    const stored = storedFromKept(asJson(r.value));
    const s = bySec.get(r.key);
    if (stored && s) out.set(s, stored);
  }
  return out;
}

/**
 * jobs1: the companies the SEC reader should chase now: a report in kv "earnings-reported" within CHASE_DAYS names a
 * quarter newer than the newest one the kept SEC copy holds (financials-fresh.ts newerReported), or no copy is kept.
 * One kv read of the map and one of the matching kept copies; no outside request.
 */
export async function secChaseSet(sql: Sql, nowMs: number): Promise<Set<string>> {
  const [{ loadReported }, { CHASE_DAYS, newerReported, reportedOf }] = await Promise.all([import("./financials-fresh.server.ts"), import("./financials-fresh.ts")]);
  const map = await loadReported(sql);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const since = new Date(nowMs - CHASE_DAYS * 86_400_000).toISOString().slice(0, 10);
  const recent = Object.keys(map).filter((s) => (reportedOf(map, s)?.date ?? "") >= since);
  const kept = await secFiguresFor(sql, recent);
  const out = new Set<string>();
  for (const s of recent) {
    const k = kept.get(s);
    const q = k ? newestQuarter(k.figures) : null;
    if (q && newerReported(q, reportedOf(map, s), today)) out.add(s);
  }
  return out;
}

/** When the kept SEC copy was read, the newest period it holds, and the day that period's filing reached the SEC. */
export type SecFiling = { readAt: string; status: SecStoredFigs["status"]; newestEnd: string | null; filedEnd: string | null; filed: string | null };

/** For each symbol with a kept SEC copy: its read time and what it says about the newest filing (store only). */
export async function secFilingFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, SecFiling>> {
  const out = new Map<string, SecFiling>();
  const want = [...new Set(symbols)];
  if (!want.length) return out;
  const bySec = new Map(want.map((s) => [`${PREFIX}${secSym(s)}`, s]));
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[...bySec.keys()]}::text[])`;
  for (const r of rows) {
    const kept = asJson<{ at?: number; ok?: boolean; cik?: string | null; data?: { latest?: { end?: string } | null; filed?: string | null; held?: unknown; off?: { quarters?: Array<[end: string, revenue: number | null, grossProfit: number | null]> } } | null }>(r.value);
    const stored = storedFromKept(kept as never);
    const s = bySec.get(r.key);
    if (!stored || !s) continue;
    let newestEnd: string | null = null;
    for (const q of stored.figures?.quarters ?? []) if (q.revenue && (!newestEnd || q.end > newestEnd)) newestEnd = q.end;
    for (const [end, revenue] of kept?.data?.off?.quarters ?? []) if (revenue != null && (!newestEnd || end > newestEnd)) newestEnd = end;
    // sig19: revenue set aside does not make the filed quarter unread.
    if (!newestEnd && kept?.data?.held && typeof kept.data.latest?.end === "string") newestEnd = kept.data.latest.end;
    const filed = typeof kept?.data?.filed === "string" && /^\d{4}-\d{2}-\d{2}/.test(kept.data.filed) ? kept.data.filed.slice(0, 10) : null;
    out.set(s, { readAt: stored.readAt, status: stored.status, newestEnd, filedEnd: typeof kept?.data?.latest?.end === "string" ? kept.data.latest.end : null, filed });
  }
  return out;
}

export type SecFigsDeps = {
  /** jobs1: the companies to chase (tests); else secChaseSet. */
  chase?: ReadonlySet<string>;
  /** Reads one company (default: company-fundamentals loadFundamentals). Resolves to whether the SEC is paused, and the facts file when this read fetched it. */
  read?: (symbol: string, nowMs: number, timeoutMs: number) => Promise<{ paused: boolean; status: string; raw?: unknown }>;
  onLists?: readonly string[];
  /** The Under $10 companies (default: the newest Under $10 session's members). */
  cheap?: readonly string[];
  /** The wide Under $10 list, most traded first (default: kept by this step from the day's listing). null = none. */
  wide?: readonly string[] | null;
  /** The wide list's own inputs, for tests. */
  wideDeps?: import("./under10-wide.server.ts").WideDeps;
  /** Companies a visitor's card asked for (default: kv "growth-card-queue"), oldest ask first. */
  asked?: readonly string[];
  universe?: readonly string[];
  /** The Dividends tab's payers that have SEC filings, those with no SEC figures first (default: kv "dividends-view"). */
  payers?: readonly string[];
  pauseMs?: number;
  contact?: boolean;
  /** tabs13 stage b: the value figures' version a kept copy must hold (default VALUE_FACTS_VERSION); null = no fill. */
  valueVersion?: number | null;
};

async function listsNow(sql: Sql): Promise<{ all: string[]; cheap: string[] }> {
  const out: string[] = [];
  const cheap: string[] = [];
  try {
    const [board] = await sql<{ value: unknown }>`select value from kv where key = 'explosive-board'`;
    for (const r of asJson<{ rows?: Array<{ s?: string }> }>(board?.value ?? {})?.rows ?? []) if (typeof r.s === "string") out.push(r.s);
  } catch { /* no board yet */ }
  try {
    const [row] = await sql<{ detail: unknown }>`select detail from estimates where kind = 'cheap-base' order by slot desc limit 1`;
    for (const m of asJson<{ members?: Array<[string, number]> }>(row?.detail ?? {})?.members ?? []) { out.push(m[0]); cheap.push(m[0]); }
  } catch { /* no Under $10 session yet */ }
  return { all: out, cheap };
}

/** The Under $10 companies whose evidence is kept, or was tried in the last week and had none to keep. */
async function evidenceSettled(sql: Sql, cheap: readonly string[], now: number): Promise<{ settled: Set<string>; tried: Record<string, number> }> {
  const settled = new Set<string>();
  let tried: Record<string, number> = {};
  if (!cheap.length) return { settled, tried };
  try {
    const rows = await sql<{ key: string }>`select key from kv where key = any(${cheap.map((s) => EVIDENCE_PREFIX + s)}::text[])`;
    for (const r of rows) settled.add(r.key.slice(EVIDENCE_PREFIX.length));
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${EVIDENCE_TRIED_KEY}`;
    const kept = asJson<Record<string, number> | null>(row?.value ?? null) ?? {};
    // Tried in the last week: not first again until the ordinary re-read.
    tried = Object.fromEntries(Object.entries(kept).filter(([, at]) => typeof at === "number" && now - at < 7 * 86_400_000));
    for (const s of Object.keys(tried)) settled.add(s);
  } catch { /* nothing kept yet */ }
  return { settled, tried };
}

/**
 * The Dividends tab's payers that file with the SEC (stocks and ADRs; funds have no company figures), in the table's
 * order with those whose row has no SEC figures yet first. One stored read, no request.
 */
export async function dividendPayers(sql: Sql): Promise<string[]> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = 'dividends-view'`;
    const rows = asJson<{ rows?: Array<{ s?: unknown; kind?: unknown; secEnd?: unknown }> }>(row?.value ?? {})?.rows ?? [];
    const firms = rows.filter((r) => typeof r.s === "string" && r.kind !== "Fund");
    return [...firms.filter((r) => !r.secEnd), ...firms.filter((r) => r.secEnd)].map((r) => r.s as string);
  } catch { return []; }
}

async function siteUniverse(): Promise<string[]> {
  const [{ cheapUniverse }, { universe }] = await Promise.all([import("./cheap-universe-data.ts"), import("./universe-data.ts")]);
  const caps = new Map<string, number>();
  for (const m of [...cheapUniverse.markets, ...universe.markets]) caps.set(m.s, Math.max(caps.get(m.s) ?? 0, m.cap));
  return [...caps.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([s]) => s);
}

/** One pass of the SEC figures refresh. Returns one line for the run log. */
export async function collectSecFigures(sql: Sql, opts: { now?: number; budgetMs?: number; deps?: SecFigsDeps } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const deps = opts.deps ?? {};
  // The wide Under $10 list moves on from the stored listing first: no host is asked, so it does not wait for the SEC.
  let wideState: WideState | null = null;
  let wideMoved = false;
  let wideNoteFirst: string | null = null;
  if (deps.wide === undefined) {
    try {
      const w = await (await import("./under10-wide.server.ts")).advanceWideList(sql, new Date(now), deps.wideDeps);
      wideState = w.state;
      wideMoved = w.changed;
      wideNoteFirst = w.note;
    } catch { /* the reads below do not depend on the wide list */ }
  }
  const wide = deps.wide === undefined ? wideOrder(wideState) : deps.wide ?? [];
  const wideSet = new Set(wide);
  const stepUntil = Date.now() + Math.max(0, opts.budgetMs ?? SEC_FIGS_BACKLOG_MS) + 2_500;
  /** The wide list's table, rebuilt after the reads (or when the list moved), and its line for the run log. */
  const withWide = async (note: string, read: number): Promise<string> => {
    if (!wideState) return wideNoteFirst ? `${note}; ${wideNoteFirst}` : note;
    const line = await (await import("./under10-wide.server.ts")).refreshWideView(sql, wideState, { moved: wideMoved, read, nowMs: now, until: stepUntil, deps: deps.wideDeps }).catch(() => null);
    return [note, wideNoteFirst, line].filter(Boolean).join("; ");
  };
  // sig19: the kept copies are checked for part-only revenue from the store, so it does not wait for the SEC either.
  const swept = await (await import("./sig19/revenue.server.ts")).sweepCopies(sql).catch(() => null);
  if (swept) wideNoteFirst = [wideNoteFirst, swept].filter(Boolean).join("; ");
  const contact = deps.contact ?? (await import("./outside/sec-contact.ts")).secContact() != null;
  if (!contact) return withWide("sec figures not run: no SEC contact is declared on this server, so nothing is asked of the SEC", 0);
  const { loadFundamentals, secPausedAt } = await import("./company-fundamentals.server.ts");
  if (!deps.read && (await secPausedAt(sql, now)) != null) return withWide("sec figures paused: the SEC turned a request down in the last day", 0);
  const lists = deps.onLists && deps.cheap ? null : await listsNow(sql);
  // Asked-for companies first: they join the lists a visitor is looking at, and the cards whose evidence is wanted.
  let queue: CardQueue = {};
  if (!deps.asked) queue = cleanQueue(await sql<{ value: unknown }>`select value from kv where key = ${CARD_QUEUE_KEY}`.then((r) => (r[0] ? asJson<unknown>(r[0].value) : null)).catch(() => null), now);
  const asked = deps.asked ?? queueOrder(queue);
  const askedSet = new Set(asked);
  const onLists = [...asked, ...(deps.onLists ?? lists!.all)];
  const cheapList = [...new Set([...(deps.cheap ?? lists?.cheap ?? []), ...asked])];
  const cheap = new Set(cheapList);
  const { settled, tried } = await evidenceSettled(sql, [...new Set([...cheapList, ...wide])], now);
  const payers = deps.payers ?? (await dividendPayers(sql));
  // Payers join the end of the universe so a due one is in the order at all; withDividendShare gives them their slots.
  const universe = [...new Set([...(deps.universe ?? (await siteUniverse())), ...payers])];
  const rows = await sql<{ key: string; at: string | null; ok: string | null; vv: string | null; held: boolean }>`select key, value->>'at' as at, value->>'ok' as ok, value->'value'->>'v' as vv, coalesce(jsonb_typeof(value->'data'->'held') = 'object', false) as held from kv where key like ${`${PREFIX}%`}`;
  const readAt = new Map<string, { at: number; ok: boolean }>();
  const valueV = new Map<string, number | null>();
  const heldNow = new Set<string>();
  for (const r of rows) {
    if (!Number.isFinite(Number(r.at))) continue;
    if (r.held) heldNow.add(r.key.slice(PREFIX.length));
    readAt.set(r.key.slice(PREFIX.length), { at: Number(r.at), ok: r.ok !== "false" });
    valueV.set(r.key.slice(PREFIX.length), r.vv != null && Number.isFinite(Number(r.vv)) ? Number(r.vv) : null);
  }
  // The kept copies are keyed in the SEC's spelling; the lists use the site's.
  const seen = new Map<string, { at: number; ok: boolean }>();
  for (const s of new Set([...onLists, ...wide, ...universe])) {
    const e = readAt.get(secSym(s));
    if (e) seen.set(s, e);
  }
  // jobs1: companies whose kept SEC copy is older than a quarter they have since reported (chased daily for 30 days).
  const chase = deps.chase ?? (await secChaseSet(sql, now).catch(() => new Set<string>()));
  for (const s of chase) {
    const e = readAt.get(secSym(s));
    if (e && !seen.has(s)) seen.set(s, e);
  }
  const ordered = secFigsOrder(onLists, universe, seen, now, { cheap, settled }, askedSet, wide, chase);
  const firstNotAsked = ordered.findIndex((s) => !askedSet.has(s));
  const order = withDividendShare(ordered, payers, firstNotAsked < 0 ? ordered.length : firstNotAsked);
  // tabs13 stage b: the slots this pass leaves unused go to universe companies whose kept copy lacks the Undervalued
  // tab's current value figures (sec-figures.ts qualityFill); the pass's limits below come from `order` alone.
  const keptForValue = new Map<string, { at: number; ok: boolean; v: number | null; held: boolean }>();
  for (const s of universe) {
    const e = readAt.get(secSym(s));
    if (e) keptForValue.set(s, { ...e, v: valueV.get(secSym(s)) ?? null, held: heldNow.has(secSym(s)) });
  }
  const fill = deps.valueVersion === null ? [] : qualityFill(order, keptForValue, deps.valueVersion ?? (await import("./value/facts.ts")).VALUE_FACTS_VERSION, now);
  const fillSet = new Set(fill);
  let fillRead = 0;
  const payerSet = new Set(payers);
  let payersRead = 0;
  // An ask the order does not hold needs no read (its copy is fresh and its evidence settled): it leaves the queue.
  // (One whose copy is under a day old but whose evidence is still wanted stays asked until the reader will fetch again.)
  const inOrder = new Set(order);
  const served = new Set(asked.filter((s) => !inOrder.has(s) && (settled.has(s) || !seen.get(s)?.ok)));
  const read = deps.read ?? (async (symbol: string, t: number, timeoutMs: number) => {
    // The one reader, with the file it fetched handed back too (nothing is fetched twice).
    let raw: unknown = null;
    const { fetchCompanyFactsJson } = await import("./outside/sec-facts.ts");
    const v = await loadFundamentals(symbol, null, t, { sql, factsJson: async (cik) => { raw = await fetchCompanyFactsJson(cik, fetch, timeoutMs); return raw; } });
    return { paused: v.paused, status: v.status, raw };
  });
  // More due than an ordinary pass reads: the backlog limits (40 companies, 30 s, 300 ms); otherwise the ordinary ones.
  const plan = passPlan(order.length);
  const budget = Math.max(0, Math.min(opts.budgetMs ?? plan.maxMs, plan.maxMs));
  const until = Date.now() + budget;
  let ok = 0;
  let none = 0;
  let failed = 0;
  let slowest = 0;
  let evidenceKept = 0;
  let triedNew = 0;
  // earn6: the same downloaded file also gives the quarters' first-filed figures (trends/figures.ts): no request of its own, off by default.
  let figuresKept = 0;
  const keep = await import("./trends/store.server.ts").then(async (m) => ((await m.mayKeep(sql)) ? m.keepFigures : null)).catch(() => null);
  // earn8: and six more of them, behind a switch of their own (trends/figures-more.ts).
  const keepMore = await import("./trends/numbers.server.ts").then(async (m) => ((await m.mayKeepMore(sql)) ? m.keepMore : null)).catch(() => null);
  const done = async (note: string) => {
    if (triedNew) await sql`insert into kv (key, value, at) values (${EVIDENCE_TRIED_KEY}, ${JSON.stringify(tried)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
    // Served asks are taken out of the stored queue one by one, in the database, so an ask added while this pass ran is kept.
    if (!deps.asked && served.size) await sql`update kv set value = value - ${[...served]}::text[], at = now() where key = ${CARD_QUEUE_KEY}`.catch(() => undefined);
    const left = asked.length - served.size;
    return withWide(asked.length ? `${note}; ${served.size} asked-for compan${served.size === 1 ? "y" : "ies"} served, ${left} waiting` : note, ok + none);
  };
  for (const s of [...order, ...fill]) {
    if (Date.now() >= until || ok + none + failed >= plan.perPass) break;
    const t0 = Date.now();
    try {
      const got = await read(s, now, readTimeoutMs(until - t0));
      if (got.paused) return done(`sec figures stopped: the SEC turned a request down after ${ok + none} read; no SEC read for a day`);
      if (got.status === "ok") ok++;
      else if (got.status === "none") none++;
      else failed++;
      if (payerSet.has(s) && (got.status === "ok" || got.status === "none")) payersRead++;
      if (fillSet.has(s) && got.status === "ok") fillRead++;
      if (keep && got.raw != null && (await keep(sql, s, got.raw).catch(() => 0)) > 0) figuresKept++;
      if (keepMore && got.raw != null) await keepMore(sql, s, got.raw).catch(() => 0);
      // Read (with figures or with none to read): the ask is served. A read that did not answer stays asked.
      if (askedSet.has(s) && (got.status === "ok" || got.status === "none")) served.add(s);
      // A wide-list company's evidence is kept from the same file too (no extra request); it is not put first for it.
      if ((cheap.has(s) || wideSet.has(s)) && !settled.has(s) && (got.raw != null || got.status === "none")) {
        const evidence = got.raw != null ? evidenceFromFacts(got.raw) : null;
        if (evidence) {
          await sql`insert into kv (key, value, at) values (${EVIDENCE_PREFIX + s}, ${JSON.stringify({ ...evidence, notRead: [] })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
          evidenceKept++;
        } else {
          tried[s] = now;
          triedNew++;
        }
      }
    } catch {
      failed++;
    }
    slowest = Math.max(slowest, Date.now() - t0);
    await sleep(deps.pauseMs ?? plan.gapMs);
  }
  const reads = ok + none + failed;
  const left = Math.max(0, order.length - reads);
  const fillLeft = Math.max(0, fill.length - Math.max(0, reads - order.length));
  const waiting = [...cheap].filter((s) => !settled.has(s)).length - evidenceKept - triedNew;
  return done(`sec figures read ${ok} with figures, ${none} without${failed ? `, ${failed} not answered` : ""}; ${left} due${cheap.size ? `; evidence kept for ${evidenceKept} Under $10 card${evidenceKept === 1 ? "" : "s"}, ${Math.max(0, waiting)} still to read` : ""}${payers.length ? `; ${payersRead} dividend payer${payersRead === 1 ? "" : "s"} read` : ""}${fill.length ? `; ${fillRead} read for the Undervalued quality figures, ${fillLeft} still without them` : ""}${figuresKept ? `; first-filed quarters kept for ${figuresKept}` : ""} (${passTiming(budget, slowest, reads)})`);
}
