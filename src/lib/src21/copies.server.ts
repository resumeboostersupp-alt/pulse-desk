// src21-c: the shared copies' store. An instance answers from its own memory, then the edge, then Yahoo (copies.ts says
// how long each may be used). Only on the site's own address: a preview, a developer's machine and the tests read as
// before. No database anywhere here.
import { boardUntil, btc15Until, chartUntil, COPY_NAME, copyPath, FX_CLOSES_MS, FX_GROUP, usable, VIX_MS, type BoardPart, type Copy } from "./copies.ts";
import type { Close } from "../tab-extras.server.ts";

const SITE_HOST = "pulse-desk-kappa-two.vercel.app";
const EDGE_TIMEOUT_MS = 6_000;
/** After the edge route says no (switched off, locked), this instance reads for itself this long. */
const EDGE_OFF_MS = 5 * 60_000;
const MAX_HELD = 80;

/** The site's own https address when that is where this request came in, else null. Never an address a caller made up. */
export function sharedOrigin(origin: string | null | undefined): string | null {
  if (!origin) return null;
  try {
    const u = new URL(origin);
    return u.protocol === "https:" && u.host === SITE_HOST ? u.origin : null;
  } catch {
    return null;
  }
}
/** The same for a page's server function, from the request being answered. */
export async function pageOrigin(): Promise<string | null> {
  try {
    const [{ getRequest }, { siteOrigin }] = await Promise.all([import("@tanstack/react-start/server"), import("../family/guard.server.ts")]);
    const request = getRequest();
    return request ? sharedOrigin(siteOrigin(request)) : null;
  } catch {
    return null;
  }
}

const held = new Map<string, Copy<unknown>>();
const reading = new Map<string, Promise<Copy<unknown>>>();
const asking = new Map<string, Promise<Copy<unknown>>>();
let edgeOffUntil = 0;

function keep(name: string, copy: Copy<unknown>, now: number): void {
  held.delete(name);
  held.set(name, copy);
  if (held.size <= MAX_HELD) return;
  for (const [k, c] of held) if (now >= c.until) held.delete(k);
  for (const k of held.keys()) if (held.size > MAX_HELD) held.delete(k);
}

/** One read of the source for a name; null when the name is not one the site uses. */
async function readSource(name: string): Promise<Copy<unknown> | null> {
  const at = Date.now();
  const make = (data: unknown, until: number): Copy<unknown> => ({ v: 1, at, until, data });
  const [kind, rest = ""] = [name.split(":")[0], name.slice(name.indexOf(":") + 1)];
  const market = await import("@/lib/market.functions");
  if (kind === "board") {
    const part = await market.boardPart(rest);
    return part && make(part, boardUntil(rest, at, part));
  }
  if (kind === "chart") {
    const bars = await market.yahooChart(rest);
    return bars && make(bars, chartUntil(rest, at));
  }
  if (kind === "vix") {
    const card = await market.vixCard();
    return card && make(card, at + VIX_MS);
  }
  if (kind === "btc15") {
    const pulse = await market.btcPulseNow();
    return pulse && make(pulse, btc15Until(at));
  }
  const closes = await (await import("../tab-extras.server.ts")).realClosesMany(rest.split(","));
  // A pair the source did not answer for is asked again in a minute, as before (tab-extras.server.ts memo).
  return closes.size ? make(Object.fromEntries(closes), at + (closes.size < rest.split(",").length ? 60_000 : FX_CLOSES_MS)) : null;
}

/** What ?copy= answers: this instance's copy, or one new read however many ask at once. Null: nothing to hand out. */
export async function copyAnswer(name: string, now: number = Date.now()): Promise<Copy<unknown> | null> {
  if (!COPY_NAME.test(name)) return null;
  const own = usable<unknown>(held.get(name), now);
  if (own) return own;
  let run = reading.get(name);
  if (!run) {
    run = readSource(name)
      .then((c) => {
        if (!c) throw new NoAnswer(name);
        keep(name, c, Date.now());
        return c;
      })
      .finally(() => reading.delete(name));
    reading.set(name, run);
  }
  return run.catch((e) => {
    if (e instanceof NoAnswer) return null;
    throw e;
  });
}

/** The source gave no answer. The caller shows what it shows when Yahoo is silent; it does not ask Yahoo a second time. */
export class NoAnswer extends Error {}

async function fromEdge(name: string, origin: string, fetcher: typeof fetch): Promise<Copy<unknown> | null> {
  if (Date.now() < edgeOffUntil) return null;
  let r: Response;
  try {
    r = await fetcher(origin + copyPath(name), { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(EDGE_TIMEOUT_MS) });
  } catch {
    return null;
  }
  if (r.status === 502) throw new NoAnswer(name);
  if (r.status === 504) throw new Error(`Upstream did not answer for ${name}`);
  if (!r.ok) {
    if (r.status !== 400 && r.status !== 429 && r.status < 500) edgeOffUntil = Date.now() + EDGE_OFF_MS;
    await r.body?.cancel().catch(() => undefined);
    return null;
  }
  return usable(await r.json().catch(() => null), Date.now());
}

/** A page's read of a shared copy: memory, the edge, else the source itself. Throws NoAnswer when the source is silent. */
export async function sharedCopy<T>(name: string, origin: string, fetcher: typeof fetch = fetch): Promise<Copy<T>> {
  const own = usable<T>(held.get(name), Date.now());
  if (own) return own;
  let run = asking.get(name);
  if (!run) {
    run = (async () => {
      const edge = await fromEdge(name, origin, fetcher);
      if (edge) {
        keep(name, edge, Date.now());
        return edge;
      }
      const direct = await copyAnswer(name);
      if (!direct) throw new NoAnswer(name);
      return direct;
    })().finally(() => asking.delete(name));
    asking.set(name, run);
  }
  return run as Promise<Copy<T>>;
}

/** The board's groups, each from its shared copy; a group with no answer is left out, as a failed batch was. */
export async function sharedBoard(groups: readonly string[], origin: string): Promise<Array<Copy<BoardPart>>> {
  const got = await Promise.all(groups.map((g) => sharedCopy<BoardPart>(`board:${g}`, origin).catch(() => null)));
  return got.filter((c): c is Copy<BoardPart> => c != null);
}

/** The Currencies tab's closes, in shared groups of ten pairs, each with the time it was read. */
export async function sharedFxCloses(feeds: readonly string[], origin: string): Promise<{ closes: Map<string, Close[]>; at: Map<string, number> }> {
  const list = [...new Set(feeds)].sort();
  const names: string[] = [];
  for (let i = 0; i < list.length; i += FX_GROUP) names.push(`fx:${list.slice(i, i + FX_GROUP).join(",")}`);
  const closes = new Map<string, Close[]>();
  const at = new Map<string, number>();
  await Promise.all(names.map(async (name) => {
    const c = await sharedCopy<Record<string, Close[]>>(name, origin).catch(() => null);
    for (const [feed, rows] of Object.entries(c?.data ?? {})) {
      closes.set(feed, rows);
      at.set(feed, c!.at);
    }
  }));
  return { closes, at };
}

export function forgetCopiesForTests(): void {
  held.clear();
  reading.clear();
  asking.clear();
  edgeOffUntil = 0;
}
