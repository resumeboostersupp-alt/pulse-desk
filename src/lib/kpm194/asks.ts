// kpm194 (register 2027-01-01-kpm194-board-asks-once): the half-hourly run's reading of seven Kalshi series with fewer requests. Today each
// run asks twice a series: which questions are open, then the prices of the soonest. Here the soonest question's name is kept for up to
// three hours and the kept questions' prices are asked for in one request. Prices are never kept: every run reads them, for every contract
// open now. Whatever does not come back is asked for as today, so the run gets the answer it would have had. Pure: the reader, the clock and
// what was kept are passed in; asks.server.ts stores.

/** The series the board step reads this way (market.functions.ts buildBoardRead), in no order that matters. */
export const ASKS = { relistMs: 3 * 3600_000, /** contracts in one answer; Kalshi's own most */ limit: 1000, /** the pace of one process, ms between two requests */ gapMs: 400, /** the most a request stands back while saved time is left */ easeMs: 250, keep: 20, days: 8 } as const;

export type Kept = { /** when Kalshi last said this is the soonest open question (ms) */ at: number; event: string; /** its contracts, as the last request for it alone gave them */ order: string[]; firstClose: string | null };
/** Whether Kalshi takes several question names in one request: not tried yet, yes, or no. */
export type Joined = "untried" | "yes" | "no";
export type Day = { runs: number; /** requests sent for these series */ sent: number; /** what the same runs would have sent without this */ before: number; /** runs in which a series could not be read */ part: number };
export type Store = { v: 1; at: string; joined: Joined; kept: Record<string, Kept>; /** series the last run could not read: their kept names are as old as they say */ unread: string[]; days: Record<string, Day> };

type Market = { ticker?: string; event_ticker?: string; close_time?: string };
export type Ask<M> = { /** open questions of a series, soonest first */ events: (series: string) => Promise<string[]>; /** open contracts for a query */ markets: (query: string, limit?: number) => Promise<M[]> };
export type Soonest<M> = { event: string | null; markets: M[] };

export const emptyStore = (): Store => ({ v: 1, at: "", joined: "untried", kept: {}, unread: [], days: {} });
const text = (x: unknown): x is string => typeof x === "string" && x.length > 0;
/** The stored value, with anything malformed dropped. */
export function revive(raw: unknown): Store {
  const r = raw as Partial<Store> | null | undefined, out = emptyStore();
  if (!r || typeof r !== "object" || r.v !== 1) return out;
  if (r.joined === "yes" || r.joined === "no") out.joined = r.joined;
  for (const [series, k] of Object.entries(r.kept ?? {})) {
    if (!k || !Number.isFinite(k.at) || !text(k.event) || !k.event.startsWith(`${series}-`) || !Array.isArray(k.order)) continue;
    out.kept[series] = { at: k.at, event: k.event, order: k.order.filter(text), firstClose: text(k.firstClose) && Number.isFinite(Date.parse(k.firstClose)) ? k.firstClose : null };
  }
  for (const [day, d] of Object.entries(r.days ?? {})) if (/^\d{4}-\d\d-\d\d$/.test(day) && d && [d.runs, d.sent, d.before, d.part].every(Number.isFinite)) out.days[day] = { runs: d.runs, sent: d.sent, before: d.before, part: d.part };
  if (Array.isArray(r.unread)) out.unread = r.unread.filter(text);
  if (text(r.at)) out.at = r.at;
  return out;
}

const firstClose = (markets: readonly Market[]): string | null => markets.map((m) => m.close_time).filter((t): t is string => text(t) && Number.isFinite(Date.parse(t))).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
/** A kept name says nothing once a contract of it has closed, or when its closing time is not known. */
const over = (k: Kept, now: number) => k.firstClose == null || Date.parse(k.firstClose) <= now || !(now - k.at >= 0);
/** The contracts in the kept order; one Kalshi has added since stands last, as it came. */
export function inOrder<M extends Market>(markets: readonly M[], order: readonly string[]): M[] {
  const at = new Map(order.map((t, i) => [t, i]));
  return markets.map((m, i) => ({ m, i, n: at.get(m.ticker ?? "") ?? order.length })).sort((a, b) => a.n - b.n || a.i - b.i).map((x) => x.m);
}
/** An answer that says the request itself is wrong. A refusal (403, 418, 429, 451) and a fault of theirs are not that. */
const notTaken = (e: unknown) => { const n = Number(/\b(4\d\d)\b/.exec(e instanceof Error ? e.message : "")?.[1]); return n >= 400 && ![401, 403, 408, 418, 429, 451].includes(n); };

export type Reader<M> = { /** The soonest open question of a series and its open contracts. Throws when Kalshi did not answer, as the reads it stands for. */ soonest: (series: string) => Promise<Soonest<M>>; /** What to store after the run. */ done: () => Store; /** Requests sent, and what the same reads would have taken before. */ count: () => { sent: number; before: number; unread: string[] } };

export function reader<M extends Market>(was: Store, ask: Ask<M>, clock: () => number): Reader<M> {
  const kept: Record<string, Kept> = { ...was.kept }, start = clock(), unread: string[] = [];
  let joined = was.joined, sent = 0, before = 0, batch: Promise<Map<string, M[]> | null> | null = null;
  const events = (series: string) => { sent += 1; return ask.events(series); };
  const alone = (event: string) => { sent += 1; return ask.markets(`event_ticker=${event}`); };
  const names = [...new Set(Object.values(kept).filter((k) => !over(k, start)).map((k) => k.event))];

  /** All kept questions at once, sent the first time one is wanted; null when that is not done, or Kalshi did not answer it. */
  const all = () => (batch ??= (async () => {
    // Ten names are the most one request is given; the board has seven series.
    if (joined === "no" || names.length < 2 || names.length > 10) return null;
    sent += 1;
    try {
      const got = await ask.markets(`event_ticker=${names.join(",")}`, ASKS.limit);
      // Seven questions never fill an answer. A full one is not about our names, and nothing in it is taken for whole.
      if (got.length >= ASKS.limit) { joined = "no"; return null; }
      const by = new Map<string, M[]>();
      for (const m of got) if (text(m.event_ticker)) by.set(m.event_ticker, [...(by.get(m.event_ticker) ?? []), m]);
      if (names.filter((n) => by.has(n)).length > 1) joined = "yes";
      return by;
    } catch (e) {
      if (notTaken(e)) joined = "no";
      // After a refusal the next request is not sent at all (bets-guard.ts), so asking alone below adds none.
      return null;
    }
  })());

  const keep = (series: string, event: string, markets: M[], at: number, order = markets.map((m) => m.ticker).filter(text)) => {
    if (markets.length) kept[series] = { at, event, order, firstClose: firstClose(markets) };
    else delete kept[series];
  };
  /** As today: the list, unless it was just read, then the soonest question's contracts. */
  const asToday = async (series: string, listed?: string[]): Promise<Soonest<M>> => {
    const event = (listed ?? (await events(series)))[0] ?? null;
    if (!event) { delete kept[series]; return { event: null, markets: [] }; }
    const at = clock(), markets = await alone(event);
    keep(series, event, markets, at);
    return { event, markets };
  };
  async function read(series: string): Promise<Soonest<M>> {
    const k = kept[series];
    if (!k || over(k, start)) return asToday(series);
    let at = k.at, listed: string[] | undefined;
    if (start - k.at >= ASKS.relistMs) {
      listed = await events(series);
      if (listed[0] !== k.event) return asToday(series, listed);
      at = clock();
    }
    const answer = await all(), got = answer?.get(k.event) ?? [];
    if (got.length) { const markets = inOrder(got, k.order); keep(series, k.event, markets, at); return { event: k.event, markets }; }
    if (!answer || joined !== "yes") {
      // No answer for several names, or not known yet whether Kalshi takes them: this question alone, the second request of today.
      const markets = await alone(k.event);
      if (markets.length) {
        if (answer && joined === "untried") joined = "no";
        keep(series, k.event, markets, at);
        return { event: k.event, markets };
      }
      listed ??= await events(series);
      if (listed[0] === k.event) { delete kept[series]; return { event: k.event, markets: [] }; }
    }
    // None of its contracts seems open any more: as today.
    return asToday(series, listed);
  }

  return {
    async soonest(series) {
      try {
        const got = await read(series);
        before += got.event ? 2 : 1;
        return got;
      } catch (e) {
        unread.push(series);
        before += 1;
        throw e;
      }
    },
    count: () => ({ sent, before, unread: [...unread] }),
    done() {
      const now = clock(), day = new Date(now).toISOString().slice(0, 10), d = was.days[day] ?? { runs: 0, sent: 0, before: 0, part: 0 };
      const days = { ...was.days, [day]: { runs: d.runs + 1, sent: d.sent + sent, before: d.before + before, part: d.part + (unread.length ? 1 : 0) } };
      return { v: 1, at: new Date(now).toISOString(), joined, unread: [...unread], kept: Object.fromEntries(Object.entries(kept).sort((a, b) => b[1].at - a[1].at).slice(0, ASKS.keep)), days: Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, ASKS.days)) };
    },
  };
}

/** The saved seconds, handed back to the requests that follow in the same step: each stands back a little until they are used up. */
export type Ease = { owed: number; next: number };
export const ease = (): Ease => ({ owed: 0, next: 0 });
/** How long this request stands back (ms), taken from what is owed. Requests made at once stand behind each other, as in the queue after it. */
export function standBack(e: Ease, now: number): number {
  const more = Math.min(ASKS.easeMs, e.owed);
  if (more <= 0) return Math.max(0, e.next - now);
  e.owed -= more;
  e.next = Math.max(now, e.next) + more;
  return e.next - now;
}

/** One step's requests to Kalshi over the stored runs (job_runs.hosts). */
export type StepRow = { step: string; runs: number; requests: number; most: number; refusals: number };
export function stepTable(rows: ReadonlyArray<{ step: string; requests: number; refusals: number }>): StepRow[] {
  const by = new Map<string, StepRow>();
  for (const r of rows) {
    const s = by.get(r.step) ?? { step: r.step, runs: 0, requests: 0, most: 0, refusals: 0 };
    by.set(r.step, { step: r.step, runs: s.runs + 1, requests: s.requests + r.requests, most: Math.max(s.most, r.requests), refusals: s.refusals + r.refusals });
  }
  return [...by.values()].sort((a, b) => b.requests - a.requests || (a.step < b.step ? -1 : 1));
}
