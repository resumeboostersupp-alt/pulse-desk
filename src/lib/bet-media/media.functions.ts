import { createServerFn } from "@tanstack/react-start";
import type { MediaRead } from "@/lib/bet-media/read";

export type Failed = { failed: string };

/** Kept per server instance for five minutes: the stored headlines the matcher reads. */
let kept: { at: number; value: Promise<import("@/lib/bet-media/read").Article[]> } | null = null;

/**
 * "What the media is saying" about one question, for its own page: the same matcher and quality rules as the event
 * cards, over the headlines the site already stores. Reads the database only; it never asks a news host on a page view
 * (this replaced the question page's live news search on 2026-12-08).
 */
export const loadBetReading = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }): Promise<MediaRead | Failed | null> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { betDetail } = await import("@/lib/bet-detail.server");
      const { storedArticles } = await import("@/lib/bet-media/media.server");
      const { readMedia } = await import("@/lib/bet-media/read");
      const { subjectOf } = await import("@/lib/bets-board");
      const sql = await getSql();
      const detail = await betDetail(sql, String(data?.venue ?? ""), String(data?.key ?? ""));
      if (!detail) return null;
      const now = Date.now();
      if (!kept || now - kept.at > 5 * 60_000) {
        const value = storedArticles(sql, now);
        kept = { at: now, value };
        value.catch(() => {
          if (kept?.value === value) kept = null;
        });
      }
      const outcomes = detail.outcomes.slice(0, 40).map((o, i) => ({ id: String(i), label: o.outcome }));
      const event = { eventId: String(data?.key ?? ""), title: detail.title, subject: subjectOf(detail.category, detail.title), closesAt: detail.closesAt, outcomes };
      const stored = await kept.value;
      // betsmedia4: a company question also reads the company's stored headlines, as the matching turn does.
      const { companyArticles } = await import("@/lib/bet-media/media.server");
      const extra = await companyArticles(sql, [event], stored, now).catch(() => []);
      const read = readMedia(event, extra.length ? [...stored, ...extra] : stored, now, outcomes.slice(0, 3));
      if (read.state === "coverage") {
        // media5: the same coverage mood the card shows, with its 24-hour and 7-day change.
        const { questionMood } = await import("@/lib/bet-media/media.server");
        const mood = await questionMood(sql, detail.venue, String(data?.key ?? ""), [...read.shown, ...read.more], now).catch(() => null);
        return mood ? { ...read, mood } : read;
      }
      // Nothing about the question itself: say what was searched and which sources would cover it.
      const { searchedFor, SUMMARY_KEY } = await import("@/lib/bet-media/media.server");
      const [row] = (await sql.query(`select value from kv where key = $1`, [SUMMARY_KEY]).catch(() => [])) as Array<{ value: unknown }>;
      const summary = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as import("@/lib/bet-media/media.server").MediaSummary) : null;
      return { ...read, searched: searchedFor(event, summary) };
    } catch {
      return { failed: "The stored coverage could not be read just now." };
    }
  });

/**
 * "What outside sources say" about one question, from stored rows: the same question on other venues, the other
 * exchange and the site's stored references, or why nothing prices it (bet-outside). Reads the database only.
 */
export const loadBetOutsideStored = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }): Promise<import("@/lib/bet-outside/outside-read").OutsideSummary | null> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { parseKey } = await import("@/lib/bets-guard");
      const { outsideForEvents } = await import("@/lib/bet-outside/outside.server");
      const { subjectOf } = await import("@/lib/bets-board");
      const sql = await getSql();
      const venue = data?.venue === "polymarket" ? "polymarket" : "kalshi";
      const parsed = parseKey(String(data?.key ?? ""));
      if (!parsed) return null;
      const rows = (await sql.query(`select id, event_id, event, outcome, category, closes_at from bets where venue = $1 and ${parsed.field ? "event_id" : "id"} = $2 order by price desc nulls last limit 1`, [venue, parsed.id])) as Array<{ id: string; event_id: string; event: string; outcome: string; category: string; closes_at: unknown }>;
      if (!rows.length) return null;
      const head = rows[0];
      const eventId = head.event_id || head.id;
      const all = (await sql.query(`select id, outcome, event from bets where venue = $1 and (event_id = $2 or id = $2) order by price desc nulls last limit 40`, [venue, eventId])) as Array<{ id: string; outcome: string; event: string }>;
      const closes = head.closes_at == null ? null : new Date(head.closes_at as string).toISOString();
      const event = { venue, eventId, title: head.event, subject: subjectOf(head.category, head.event), closesAt: closes, outcomes: all.map((o) => ({ id: o.id, label: o.outcome || o.event })) };
      return (await outsideForEvents(sql, [event]))[`${venue}|${eventId}`] ?? null;
    } catch {
      return null;
    }
  });

/**
 * "Does the outside view match the market?" for one question's own page (betsmedia3): the same reading as its event
 * card, from the same stored rows (the stored outside sources, the stored media reading, the stored price, bid and
 * ask). Reads the database only.
 */
export const loadBetView = createServerFn({ method: "POST" })
  .validator((input: { venue: string; key: string }) => input)
  .handler(async ({ data }): Promise<{ view: import("@/lib/bet-outside/outside-view").OutsideView; voices: import("@/lib/bet-outside/voices").Voices | null } | null> => {
    try {
      const { getSql } = await import("@/lib/db");
      const { parseKey } = await import("@/lib/bets-guard");
      const { outsideForEvents } = await import("@/lib/bet-outside/outside.server");
      const { viewFor, voicesFor } = await import("@/lib/bet-media/media.server");
      const { subjectOf } = await import("@/lib/bets-board");
      const sql = await getSql();
      const venue = data?.venue === "polymarket" ? "polymarket" : "kalshi";
      const parsed = parseKey(String(data?.key ?? ""));
      if (!parsed) return null;
      const rows = (await sql.query(`select id, event_id, event, category, closes_at from bets where venue = $1 and ${parsed.field ? "event_id" : "id"} = $2 order by price desc nulls last limit 1`, [venue, parsed.id])) as Array<{ id: string; event_id: string; event: string; category: string; closes_at: unknown }>;
      if (!rows.length) return null;
      const head = rows[0];
      const eventId = head.event_id || head.id;
      const all = (await sql.query(`select id, outcome, event, price, bid, ask from bets where venue = $1 and (event_id = $2 or id = $2) order by price desc nulls last, id limit 40`, [venue, eventId])) as Array<{ id: string; outcome: string; event: string; price: unknown; bid: unknown; ask: unknown }>;
      const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
      const closes = head.closes_at == null ? null : new Date(head.closes_at as string).toISOString();
      const subject = subjectOf(head.category, head.event);
      const outcomes = all.map((o) => ({ id: o.id, label: o.outcome || o.event, price: num(o.price), bid: num(o.bid), ask: num(o.ask) }));
      const now = Date.now();
      const [outside, stored] = await Promise.all([
        outsideForEvents(sql, [{ venue, eventId, title: head.event, subject, closesAt: closes, outcomes: outcomes.map((o) => ({ id: o.id, label: o.label })) }], now).then((m) => m[`${venue}|${eventId}`] ?? null),
        sql.query(`select read from bet_media where venue = $1 and event_id = $2`, [venue, eventId]).catch(() => []) as Promise<Array<{ read: unknown }>>,
      ]);
      const read = stored[0] ? ((typeof stored[0].read === "string" ? JSON.parse(stored[0].read) : stored[0].read) as MediaRead) : null;
      const card = { venue, title: head.event, subject, closesAt: closes, outcomes };
      const media = read && read.v === 1 ? read : null;
      const view = viewFor(card, media, outside, now);
      return view ? { view, voices: voicesFor(card, media, view, now) ?? null } : null;
    } catch {
      return null;
    }
  });
