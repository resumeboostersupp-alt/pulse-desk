import { createServerFn } from "@tanstack/react-start";
import type { MyDayView } from "@/lib/reach/myday.server";
import type { PrefsView } from "@/lib/reach/store.server";

// Server calls for My day, the bet tracker and alerts that reach a closed browser (reach, nextlevel bets 2, 3, 8).
// Every personal call runs for the family member signed in on this browser (the family cookie, src/lib/reach/
// who.server.ts) and reads or writes only their rows. With no one signed in (the lock off), nothing personal is kept
// on the server: My day then reads the browser's own list. No order, size or exchange account anywhere.

export type { MyDayView, PrefsView };
export type ReachState = { signedIn: boolean; person: string | null; prefs: PrefsView | null; pushKey: string | null; pushBrowsers: number; serverWatch: string[]; unavailable: string | null };

/** Runs a handler's body; a database failure gives the fallback instead of an error page. */
async function safe<T>(run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback;
  }
}

const fail = (e: unknown) => (e instanceof Error ? e.message.slice(0, 160) : "The database did not answer.");

async function ctx() {
  const [{ currentPerson }, { getSql }] = await Promise.all([import("@/lib/reach/who.server"), import("@/lib/db")]);
  return { person: await currentPerson(), sql: getSql };
}

/** Who is signed in here, their alert settings, the push key a browser needs to subscribe, and their server watchlist. */
export const loadReachState = createServerFn({ method: "GET" }).handler(async (): Promise<ReachState> => {
  const { person, sql } = await ctx();
  const { vapidKeys } = await import("@/lib/reach/push.server");
  const pushKey = vapidKeys()?.publicKey ?? null;
  if (!person) return { signedIn: false, person: null, prefs: null, pushKey, pushBrowsers: 0, serverWatch: [], unavailable: null };
  try {
    const s = await sql();
    const store = await import("@/lib/reach/store.server");
    const [prefs, pushBrowsers, serverWatch] = await Promise.all([store.readPrefs(s, person), store.countPushSubs(s, person), store.readWatchList(s, person)]);
    return { signedIn: true, person, prefs, pushKey, pushBrowsers, serverWatch, unavailable: null };
  } catch (e) {
    return { signedIn: true, person, prefs: null, pushKey, pushBrowsers: 0, serverWatch: [], unavailable: fail(e) };
  }
});

/**
 * The browser's watchlist to the server. `replace`: the person changed their list here, so it replaces the server copy
 * (even when empty). Without it (a page load), an empty browser list is not sent: the server copy is returned so a new
 * browser can take it.
 */
export const syncWatch = createServerFn({ method: "POST" })
  .validator((input: { symbols?: unknown; replace?: unknown }) => ({ symbols: Array.isArray(input?.symbols) ? input.symbols.slice(0, 400) : [], replace: input?.replace === true }))
  .handler(async ({ data }): Promise<{ signedIn: boolean; serverWatch: string[] }> => {
    return safe(async (): Promise<{ signedIn: boolean; serverWatch: string[] }> => {
      const { person, sql } = await ctx();
      if (!person) return { signedIn: false, serverWatch: [] };
      const store = await import("@/lib/reach/store.server");
      const s = await sql();
      if (!data.replace && !data.symbols.length) return { signedIn: true, serverWatch: await store.readWatchList(s, person) };
      return { signedIn: true, serverWatch: await store.replaceWatchList(s, person, data.symbols) };
    }, { signedIn: false, serverWatch: [] as string[] });
  });

export const saveAlertPrefs = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }): Promise<PrefsView | null> => {
    return safe(async () => {
      const { person, sql } = await ctx();
      if (!person) return null;
      return (await import("@/lib/reach/store.server")).writePrefs(await sql(), person, data);
    }, null);
  });

export const pushSubscribe = createServerFn({ method: "POST" })
  .validator((input: { endpoint?: unknown; off?: unknown }) => ({ endpoint: typeof input?.endpoint === "string" ? input.endpoint.slice(0, 1000) : "", off: input?.off === true }))
  .handler(async ({ data }): Promise<{ ok: boolean; pushBrowsers: number }> => {
    return safe(async () => {
      const { person, sql } = await ctx();
      if (!person) return { ok: false, pushBrowsers: 0 };
      const store = await import("@/lib/reach/store.server");
      const s = await sql();
      let ok = true;
      if (data.off) await store.removePushSub(s, person, data.endpoint);
      else ok = await store.addPushSub(s, person, data.endpoint);
      return { ok, pushBrowsers: await store.countPushSubs(s, person) };
    }, { ok: false, pushBrowsers: 0 });
  });

/** A new private feed address (shown once; the old one stops working), or `off` to end the feed. */
export const feedAddress = createServerFn({ method: "POST" })
  .validator((input: { off?: unknown }) => ({ off: input?.off === true }))
  .handler(async ({ data }): Promise<{ url: string | null }> => {
    return safe(async () => {
      const { person, sql } = await ctx();
      if (!person) return { url: null };
      const store = await import("@/lib/reach/store.server");
      const s = await sql();
      if (data.off) {
        await store.revokeFeed(s, person);
        return { url: null };
      }
      const [{ getRequest }, { siteOrigin }] = await Promise.all([import("@tanstack/react-start/server"), import("@/lib/family/guard.server")]);
      const request = getRequest();
      const origin = request ? siteOrigin(request) : "";
      return { url: `${origin}/api/alerts-feed?k=${await store.makeFeedToken(s, person)}` };
    }, { url: null as string | null });
  });

/** My day: the person's server copy when signed in, otherwise the list this browser sends. */
export const loadMyDayView = createServerFn({ method: "POST" })
  .validator((input: { symbols?: unknown }) => input ?? {})
  .handler(async ({ data }): Promise<MyDayView | null> => {
    try {
      const { person, sql } = await ctx();
      const [{ loadMyDay }, { cleanSymbols }] = await Promise.all([import("@/lib/reach/myday.server"), import("@/lib/reach/rules")]);
      return await loadMyDay(await sql(), { person, symbols: person ? undefined : cleanSymbols(data.symbols).slice(0, 60) });
    } catch {
      return null;
    }
  });

export type BetPick = { venue: string; id: string; event: string; outcome: string; price: number | null; closesAt: string | null };

/** Open bets in the stored list matching some words (or an exact id), for the tracker's "add" form. */
export const findBetsToTrack = createServerFn({ method: "POST" })
  .validator((input: { q?: unknown }) => ({ q: typeof input?.q === "string" ? input.q.replace(/[%_\\]/g, " ").trim().slice(0, 80) : "" }))
  .handler(async ({ data }): Promise<BetPick[]> => {
    return safe(async () => {
      if (data.q.length < 2) return [];
      const { person, sql } = await ctx();
      if (!person) return [];
      const s = await sql();
      const like = `%${data.q}%`;
      const rows = await s<{ venue: string; id: string; event: string; outcome: string; price: number | null; closes_at: unknown }>`
        select venue, id, event, outcome, price, closes_at from bets
        where (id = ${data.q} or event ilike ${like} or outcome ilike ${like}) and (closes_at is null or closes_at > now())
        order by (id = ${data.q}) desc, volume_day desc nulls last limit 20`;
      return rows.map((r) => ({ venue: r.venue, id: r.id, event: r.event, outcome: r.outcome, price: r.price == null ? null : Number(r.price), closesAt: r.closes_at ? new Date(r.closes_at as string).toISOString() : null }));
    }, [] as BetPick[]);
  });

export const trackBet = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }): Promise<{ ok: boolean; why?: string }> => {
    return safe(async (): Promise<{ ok: boolean; why?: string }> => {
      const { person, sql } = await ctx();
      if (!person) return { ok: false, why: "Sign in to keep tracked bets." };
      const [{ cleanTrackedBet }, store] = await Promise.all([import("@/lib/reach/rules"), import("@/lib/reach/store.server")]);
      const t = cleanTrackedBet(data);
      if (!t) return { ok: false, why: "Pick a bet, the side you hold, and your price between 0 and 1 (or leave it empty)." };
      return store.addTracked(await sql(), person, t);
    }, { ok: false, why: "Could not save just now." } as { ok: boolean; why?: string });
  });

export const untrackBet = createServerFn({ method: "POST" })
  .validator((input: { venue?: unknown; id?: unknown; side?: unknown }) => ({ venue: String(input?.venue ?? ""), id: String(input?.id ?? ""), side: String(input?.side ?? "") }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    return safe(async () => {
      const { person, sql } = await ctx();
      if (!person) return { ok: false };
      await (await import("@/lib/reach/store.server")).removeTracked(await sql(), person, data.venue, data.id, data.side);
      return { ok: true };
    }, { ok: false });
  });
