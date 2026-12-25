// sig4 (brief item 2): the read-only check of the Best buys report card's first grades (5 sessions; the first is due
// about 2026-12-30), for the integrator inside the window. Reads only; nothing is written or graded here.
//   per recorded session: its 5-session day, whether that close is stored, the grade if written (n, unlabelled, the
//   split-left names, the last-close reads), the top's tiers, its liquidity basis (sig3's columns: every recorded top
//   name should read 'usual'), the list sessions it read (sig4's valueAsOf/laggardAsOf, from the deploy on), and the
//   own-cost re-read of the grade (sig3's line), and the tradable pool's size (12-23's was 59 against 12-22's 269: the
//   packs held 4 volumes, under sig2's five). For a session not graded yet: how many of its top names have both
//   closes stored now (the 95% wait).
// sig9: `paths` adds the five buy records' grade paths (Best buys, Opportunities, Undervalued, model portfolio, Picks).
import type { Sql } from "../db.ts";
import { sessionAfter } from "../signals/forward.ts";
import { reread } from "../sig3/own-cost.ts";
import { decidedShare } from "../sig2/pack-splits.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
type Top = [string, string, number, number, (number | null)?, (string | null)?];

/** Pure: one session's row of the check. */
export function firstGradeRow(day: string, detail: { top?: Top[]; pool?: unknown[]; valueAsOf?: string | null; laggardAsOf?: string | null }, outcome: { top?: { n: number; mean: number | null }; unlabelled?: number; names?: Array<[string, number]>; splitUnlabelled?: string[]; unlabelledLast?: unknown[] } | null, stored: string | null, decided: number | null) {
  const top = detail.top ?? [];
  const h5 = sessionAfter(day, 5);
  const tiers: Record<string, number> = {};
  const basis: Record<string, number> = {};
  for (const t of top) {
    tiers[t[1]] = (tiers[t[1]] ?? 0) + 1;
    const b = t.length > 5 ? String(t[5] ?? "none") : "not kept (written before sig3)";
    basis[b] = (basis[b] ?? 0) + 1;
  }
  const closes = new Map(top.map((t) => [t[0], Number(t[3])]));
  return {
    day, horizon5: h5, closeStored: !!stored && h5 <= stored, top: top.length, pool: detail.pool?.length ?? 0, under10: top.filter((t) => Number(t[3]) < 10).length, tiers, basis,
    notUsual: top.filter((t) => t.length > 5 && t[5] !== "usual").map((t) => t[0]),
    valueAsOf: detail.valueAsOf ?? null, laggardAsOf: detail.laggardAsOf ?? null,
    graded: outcome
      ? { n: outcome.top?.n ?? 0, mean: outcome.top?.mean ?? null, unlabelled: outcome.unlabelled ?? 0, split: outcome.splitUnlabelled ?? [], lastClose: (outcome.unlabelledLast ?? []).length, ownCost: reread(outcome.names ?? [], closes) }
      : null,
    decidedNow: outcome ? null : decided,
  };
}

export async function bestFirstGrade(sql: Sql, now: number = Date.now()) {
  const [spy] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = spy?.day ? String(spy.day).slice(0, 10) : null;
  // audit19 (sig5 found it): the NEWEST ten recorded sessions, shown oldest first. "order by slot limit 10" read the first
  // ten ever written, so from the eleventh session on the check stopped showing the sessions whose grades come due.
  const days = (await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = 'screener4-best-day' and subject = 'stocks' order by slot desc limit 10`).reverse();
  const outs = new Map((await sql<{ slot: string; outcome: unknown }>`select slot::text as slot, outcome from estimates where kind = 'screener4-best-5' and subject = 'stocks' and outcome is not null`).map((r) => [String(r.slot).slice(0, 10), asJson<Parameters<typeof firstGradeRow>[2]>(r.outcome)]));
  const { labelCloses } = await import("../screener-forward.server.ts");
  const rows = [];
  for (const r of days) {
    const day = String(r.slot).slice(0, 10);
    const d = asJson<{ top?: Top[] }>(r.detail);
    const o = outs.get(day) ?? null;
    let decided: number | null = null;
    const h5 = sessionAfter(day, 5);
    if (!o && stored && h5 <= stored && d.top?.length) {
      const c = await labelCloses(sql, d.top.map((t) => t[0]), day, h5);
      decided = Math.round(decidedShare(d.top.map((t) => t[0]), c, (c as { split?: string[] }).split ?? []) * 1000) / 1000;
    }
    rows.push(firstGradeRow(day, d, o, stored, decided));
  }
  const [card] = await sql<{ value: unknown }>`select value from kv where key = 'screener4-best-card'`;
  const c = card ? asJson<{ cells?: Record<string, { sessions: number }>; ownCost?: unknown }>(card.value) : null;
  // sig11 (G2): each session whose 5-session close is stored, as its first grade reads (sig11/first-read.ts): the grade,
  // the placebo, the pool's base rate, and the card's words. Read-only.
  const firstRead = await (async () => {
    const fr = await import("../sig11/first-read.ts");
    const { spyOn } = await import("../screener-forward.server.ts");
    const reads = [];
    for (const r of days) {
      const day = String(r.slot).slice(0, 10);
      const h5 = sessionAfter(day, 5);
      const d = asJson<import("../screener-best.ts").BestDetail>(r.detail);
      if (!stored || h5 > stored || !d.top?.length) continue;
      const closes = await labelCloses(sql, [...new Set([...d.top.map((t) => t[0]), ...(d.pool ?? []).map((p) => p[0])])], day, h5);
      const spy = await spyOn(sql, [day, h5]);
      reads.push(fr.firstReadOf({ ...d, day, pool: d.pool ?? [] }, h5, closes, [spy.get(day) ?? null, spy.get(h5) ?? null], (outs.get(day) as import("../screener-best.ts").BestOutcome | undefined) ?? null));
    }
    const sessions = Object.fromEntries(Object.entries(c?.cells ?? {}).map(([h, x]) => [h, x.sessions]));
    return { sessions: reads, card: fr.cardRead(sessions, new Date(now).toISOString().slice(0, 10)) };
  })().catch((e: unknown) => ({ error: e instanceof Error ? e.message.slice(0, 120) : "unknown" }));
  // sig9 (G2): every buy record's grade path, read-only (sig9/grade-paths.server.ts): its next grade day and state.
  const paths = await (await import("../sig9/grade-paths.server.ts")).gradePaths(sql).catch((e: unknown) => ({ error: e instanceof Error ? e.message.slice(0, 120) : "unknown" }));
  return {
    ok: true as const, registerId: "2026-12-21-screener4-best-buys-forward", stored, rows, paths, firstRead,
    card: c ? { sessions: Object.fromEntries(Object.entries(c.cells ?? {}).map(([h, x]) => [h, x.sessions])), ownCost: c.ownCost ?? null } : null,
    note: `${rows.length} recorded sessions read, ${rows.filter((x) => x.graded).length} graded at 5 sessions; SPY stored through ${stored ?? "none"}. Read-only.`,
  };
}
