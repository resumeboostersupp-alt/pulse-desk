// The crypto developer reader on GitHub Actions (rt2 stage 0, owner 2026-12-19: "you have access to GitHub - make sure
// you have all activity for crypto"). Pure: what a pass from the Actions runner may carry, how it merges into the one
// store (kv "feed:crypto-dev", crypto-dev.server.ts), whether it was a full pass, and how many coins have whole rows.
//
// Why: the site read api.github.com from Vercel without a key (60 requests an hour per address, shared with every other
// Vercel customer on that address), so coins waited a day and a half for a figure and some reads were turned down.
// The Actions job (scripts/crypto-dev-actions.mjs, crypto-dev.yml) reads with the job's own GITHUB_TOKEN (named, never
// printed), paced under the limits GitHub sends back, and posts here inside the database's write window. While a full
// pass is under ACTIONS_FRESH_MS old, the collector's unauthenticated GitHub step stands down (it stays as the fallback
// if the Actions job stops); npm, the daily ranking and the forward record stay in the collector.
//
// IMPORTS: relative ".ts" paths only, so the runner's script and node --test read this file under plain Node.
import { REFRESH_DAYS, type DevStore, type Part, type RepoRead } from "./crypto-dev.ts";
import { ALL_REPOS, CRYPTO_PROJECTS } from "./crypto-repos.ts";

export const PASS_VERSION = "cd1";
/** A full Actions pass younger than this retires the unauthenticated Vercel GitHub step. */
export const ACTIONS_FRESH_MS = 48 * 3600_000;
/** At most this many bytes a POST. */
export const MAX_PASS_BYTES = 3_000_000;
export const PARTS: readonly Part[] = ["meta", "weeks", "commits", "contributors", "search", "releases"];
/** A coin's row is whole when every part of every listed repository is younger than twice its own refresh age (at least a day). */
export const wholeMs = (part: Part) => Math.max(1, 2 * REFRESH_DAYS[part]) * 86400_000;

export type PassRefusal = { host: string; status: number; at: string };
export type ActionsPass = {
  version: typeof PASS_VERSION;
  startedAt: string;
  finishedAt: string;
  repos: Record<string, RepoRead>;
  requests: { core: number; search: number };
  refused: PassRefusal | null;
  /** The runner stopped before the end because GitHub's own remaining count ran low (not a refusal). */
  stoppedLow: boolean;
};
export type ActionsMark = { at: string; fullAt: string | null; repos: number; parts: number; requests: { core: number; search: number }; refused: PassRefusal | null; stoppedLow: boolean };
export type StoreWithActions = DevStore & { actions?: ActionsMark };

const KNOWN = new Set(ALL_REPOS);
const isIso = (s: unknown): s is string => typeof s === "string" && s.length >= 20 && Number.isFinite(Date.parse(s));
const stampOk = (x: unknown) => x == null || (typeof x === "object" && isIso((x as { at?: unknown }).at) && "v" in (x as object));

/** The POST body checked: known repositories only, every part stamped, no unknown keys kept. Null when it is not a pass. */
export function cleanPass(json: unknown, nowMs: number): ActionsPass | null {
  const b = json as Partial<ActionsPass> | null;
  if (!b || typeof b !== "object" || b.version !== PASS_VERSION || !isIso(b.startedAt) || !isIso(b.finishedAt)) return null;
  if (Date.parse(b.finishedAt) > nowMs + 5 * 60_000 || Date.parse(b.startedAt) < nowMs - 36 * 3600_000) return null;
  if (!b.repos || typeof b.repos !== "object") return null;
  const repos: Record<string, RepoRead> = {};
  for (const [repo, r] of Object.entries(b.repos)) {
    if (!KNOWN.has(repo) || !r || typeof r !== "object") continue;
    const out: RepoRead = {};
    for (const p of PARTS) {
      const x = (r as Record<string, unknown>)[p];
      if (x != null && stampOk(x)) (out as Record<string, unknown>)[p] = x;
    }
    if (r.missing === null || isIso(r.missing)) out.missing = r.missing;
    if (r.pending && typeof r.pending === "object") {
      const pend: Record<string, string> = {};
      for (const [k, v] of Object.entries(r.pending)) if ((PARTS as readonly string[]).includes(k) && isIso(v)) pend[k] = v;
      if (Object.keys(pend).length) out.pending = pend;
    }
    repos[repo] = out;
  }
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
  const rf = b.refused as PassRefusal | null | undefined;
  const refused = rf && typeof rf.host === "string" && typeof rf.status === "number" && isIso(rf.at) ? { host: rf.host, status: rf.status, at: rf.at } : null;
  return { version: PASS_VERSION, startedAt: b.startedAt, finishedAt: b.finishedAt, repos, requests: { core: n(b.requests?.core), search: n(b.requests?.search) }, refused, stoppedLow: b.stoppedLow === true };
}

/** A full pass: no refusal, not stopped low, and every repository not missing has every part read in this pass (GitHub's two counted parts, commit weeks and contributors, may still be counting). */
export function isFullPass(p: ActionsPass): boolean {
  if (p.refused || p.stoppedLow) return false;
  const since = Date.parse(p.startedAt);
  for (const repo of ALL_REPOS) {
    const r = p.repos[repo];
    if (!r) return false;
    if (r.missing && Date.parse(r.missing) >= since) continue;
    for (const part of PARTS) {
      const x = r[part] as { at: string } | null | undefined;
      const fresh = !!x && Date.parse(x.at) >= since;
      if (!fresh && !((part === "weeks" || part === "contributors") && r.pending?.[part])) return false;
    }
  }
  return true;
}

/** Merges a pass into the kept store, part by part, the newer reading winning. Returns the parts taken. */
export function mergePass(store: StoreWithActions, p: ActionsPass, nowMs: number): number {
  store.repos ??= {};
  store.npm ??= {};
  let parts = 0;
  for (const [repo, inc] of Object.entries(p.repos)) {
    const r: RepoRead = (store.repos[repo] ??= {});
    for (const part of PARTS) {
      const a = inc[part] as { at: string } | null | undefined, b = r[part] as { at: string } | null | undefined;
      if (a && (!b || a.at > b.at)) {
        (r as Record<string, unknown>)[part] = a;
        if (r.pending) delete r.pending[part];
        parts++;
      }
    }
    if (inc.missing !== undefined && (inc.missing === null || !r.missing || inc.missing > r.missing)) r.missing = inc.missing;
    if (inc.pending) for (const [k, v] of Object.entries(inc.pending)) (r.pending ??= {})[k] = v;
  }
  const full = isFullPass(p);
  store.actions = {
    at: new Date(nowMs).toISOString(),
    fullAt: full ? p.finishedAt : (store.actions?.fullAt ?? null),
    repos: Object.keys(p.repos).length,
    parts,
    requests: p.requests,
    refused: p.refused,
    stoppedLow: p.stoppedLow,
  };
  return parts;
}

/** Whether the Actions job has written a full pass recently enough that the Vercel GitHub step stands down. */
export const actionsFresh = (store: StoreWithActions | null | undefined, nowMs: number) => !!store?.actions?.fullAt && nowMs - Date.parse(store.actions.fullAt) < ACTIONS_FRESH_MS;

export type Coverage = { coins: number; whole: number; partial: number; empty: number; oldestAt: string | null; wholeCoins: string[]; partialCoins: string[] };

/** Coins with public code whose every repository has all six parts read within wholeMs ("whole 30-day rows"). */
export function coverageOf(store: DevStore | null | undefined, nowMs: number): Coverage {
  const out: Coverage = { coins: 0, whole: 0, partial: 0, empty: 0, oldestAt: null, wholeCoins: [], partialCoins: [] };
  for (const p of CRYPTO_PROJECTS) {
    if (!p.repos.length) continue;
    out.coins++;
    let have = 0, need = 0, whole = true;
    for (const repo of p.repos) {
      const r = store?.repos?.[repo];
      if (r?.missing) continue;
      for (const part of PARTS) {
        need++;
        const x = r?.[part] as { at: string } | null | undefined;
        if (x) {
          have++;
          if (!out.oldestAt || x.at < out.oldestAt) out.oldestAt = x.at;
        }
        if (!x || nowMs - Date.parse(x.at) > wholeMs(part)) whole = false;
      }
    }
    if (need && whole) { out.whole++; out.wholeCoins.push(p.coin); }
    else if (have) { out.partial++; out.partialCoins.push(p.coin); }
    else out.empty++;
  }
  return out;
}

/**
 * The collector read the store, then an Actions pass landed before the collector wrote it back: the collector's write
 * keeps the newer of each part from both, so neither writer loses the other's readings.
 */
export function mergeStores(base: StoreWithActions, mine: StoreWithActions): StoreWithActions {
  const out: StoreWithActions = { ...base, repos: { ...(base.repos ?? {}) }, npm: { ...(base.npm ?? {}) }, hour: mine.hour ?? base.hour };
  for (const [repo, r] of Object.entries(mine.repos ?? {})) {
    const b: RepoRead = (out.repos[repo] = { ...(out.repos[repo] ?? {}) });
    for (const part of PARTS) {
      const x = r[part] as { at: string } | null | undefined, y = b[part] as { at: string } | null | undefined;
      if (x && (!y || x.at > y.at)) (b as Record<string, unknown>)[part] = x;
    }
    if (r.missing && (!b.missing || r.missing > b.missing)) b.missing = r.missing;
  }
  for (const [pkg, n] of Object.entries(mine.npm ?? {})) {
    const y = out.npm[pkg];
    if (n && (!y || n.at > y.at)) out.npm[pkg] = n;
  }
  return out;
}
