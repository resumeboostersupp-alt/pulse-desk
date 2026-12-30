// audit32: what each daily chart the site reads says about the moment of its closes, kept as the charts pass (no request
// of its own) and read by the Data status page. Rule and bars: 2026-12-30-audit32-price-clock-rule.
import type { Sql } from "../db.ts";
import { CLOCKS_KEY, clockOf, type OBar } from "./price-clock.ts";

export type ClockKept = { kind: string; says: "start" | "too few" | "end"; n: number; atOpen: number | null; before: number | null; own: number | null; at: string };

/** The finished bars of a Yahoo daily answer; its newest bar may still be running and is left out. */
export function barsOf(answer: unknown): { kind: string; bars: OBar[] } | null {
  const r = (answer as { chart?: { result?: Array<{ meta?: { instrumentType?: string }; timestamp?: number[]; indicators?: { quote?: Array<Record<"open" | "high" | "low" | "close", Array<number | null> | undefined>> } }> } } | null)?.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0];
  if (!r?.timestamp?.length || !q?.open || !q.close || !q.high || !q.low) return null;
  const no = (x: number | null | undefined) => (typeof x === "number" ? x : Number.NaN);
  const bars = r.timestamp.slice(0, -1).map((_, i) => ({ o: no(q.open?.[i]), h: no(q.high?.[i]), l: no(q.low?.[i]), c: no(q.close?.[i]) })).filter((b) => b.c > 0);
  return { kind: r.meta?.instrumentType ?? "unknown", bars };
}

/** Notes of one run: `see` each answer, then `keep` them together. A failure never stops the reader that called it. */
export function clockNotes(now: number) {
  const seen: Record<string, ClockKept> = {};
  return {
    see(answer: unknown, yahoo: string): void {
      try {
        const got = barsOf(answer);
        if (!got) return;
        const c = clockOf(got.bars);
        seen[yahoo] = { kind: got.kind, says: c.says, n: c.n, atOpen: c.atOpen, before: c.withYesterday, own: c.withToday, at: new Date(now).toISOString().slice(0, 16) + "Z" };
      } catch {
        // a chart in another form says nothing here
      }
    },
    async keep(sql: Sql): Promise<number> {
      const n = Object.keys(seen).length;
      if (n) await sql`insert into kv (key, value, at) values (${CLOCKS_KEY}, ${JSON.stringify(seen)}::jsonb, now()) on conflict (key) do update set value = kv.value || excluded.value, at = excluded.at`.catch(() => undefined);
      return n;
    },
  };
}

/** A fetcher that shows each good answer to `see` and hands it on unread. */
export function seeing<F extends (url: string, init: never) => Promise<Response>>(fetcher: F, see: (answer: unknown, yahoo: string) => void): F {
  return (async (url: string, init: never) => {
    const res = await fetcher(url, init);
    if (!res.ok || !/json/i.test(res.headers.get("content-type") ?? "")) return res;
    const body = await res.text();
    try {
      see(JSON.parse(body), decodeURIComponent(/\/chart\/([^?]+)/.exec(url)?.[1] ?? ""));
    } catch {
      // the caller meets the same fault and names it
    }
    return new Response(body, { status: res.status, headers: { "content-type": "application/json" } });
  }) as F;
}
