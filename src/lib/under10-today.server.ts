// Under $10 "Today's 10" read (u10explode2 stage a). Three small reads, no outside host, no write:
//   1. the latest session's arm A and arm B flags the forward record wrote (estimates kinds cheap-a / cheap-b, at most
//      40 rows);
//   2. those names' rows of the wide list (kv under10-wide-view), picked inside the database so the 1.7 MB view is not
//      sent over the wire;
//   3. those names' compact setup inputs (kv under10-setup-view), picked the same way;
// plus arm B's kept forward tally (kv cheap-tally). Everything else is pure (under10-today.ts).
import type { Sql } from "./db.ts";
import { FORWARD_KINDS } from "./cheap-forward.ts";
import { SETUP_VIEW_KEY, type SetupCompact } from "./under10-setup.ts";
import { WIDE_VIEW_KEY, type WideRow } from "./under10-wide.ts";
import { buildToday, type ArmFlag, type ArmRecord, type U10Today } from "./under10-today.ts";

const TALLY_KEY = "cheap-tally";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function readUnder10Today(sql: Sql): Promise<U10Today> {
  const kinds = [FORWARD_KINDS.A, FORWARD_KINDS.B];
  const flagRows = await sql<{ kind: string; subject: string; slot: string; detail: unknown }>`
    select kind, subject, slot, detail from estimates
    where kind = any(${kinds}::text[]) and slot = (select max(slot) from estimates where kind = any(${kinds}::text[]))`;
  const day = flagRows[0]?.slot ?? null;
  const flags: ArmFlag[] = flagRows.map((r) => {
    const d = asJson<{ name?: string; close?: number; ret20?: number; volumeMultiple?: number; rank?: number }>(r.detail) ?? {};
    return { arm: r.kind === FORWARD_KINDS.A ? "A" : "B", symbol: r.subject, name: d.name ?? r.subject, close: Number(d.close), ret20: Number(d.ret20), volumeMultiple: Number(d.volumeMultiple), rank: Number(d.rank ?? 999) };
  });
  const symbols = [...new Set(flags.map((f) => f.symbol))];
  const [wideRows, setupRows, tallyRows] = symbols.length
    ? await Promise.all([
        sql<{ r: unknown }>`select r from kv, jsonb_array_elements(kv.value->'rows') as r where kv.key = ${WIDE_VIEW_KEY} and r->>'s' = any(${symbols}::text[])`,
        sql<{ k: string; v: unknown }>`select e.key as k, e.value as v from kv, jsonb_each(kv.value->'rows') as e where kv.key = ${SETUP_VIEW_KEY} and e.key = any(${symbols}::text[])`,
        sql<{ b: unknown }>`select value->'arms'->'B' as b from kv where key = ${TALLY_KEY}`,
      ])
    : [[], [], await sql<{ b: unknown }>`select value->'arms'->'B' as b from kv where key = ${TALLY_KEY}`];
  const wide = new Map<string, WideRow>();
  for (const x of wideRows) {
    const w = asJson<WideRow>(x.r);
    if (w?.s) wide.set(w.s, w);
  }
  const setup = new Map<string, SetupCompact>(setupRows.map((x) => [x.k, asJson<SetupCompact>(x.v)]));
  const t = tallyRows[0]?.b == null ? null : asJson<{ written?: number; graded?: number; jumps?: number; drops?: number; statusNote?: string }>(tallyRows[0].b);
  const record: ArmRecord = t ? { written: Number(t.written ?? 0), graded: Number(t.graded ?? 0), jumps: Number(t.jumps ?? 0), drops: Number(t.drops ?? 0), statusNote: t.statusNote ?? null } : null;
  return buildToday({ day, flags, wide, setup, record });
}
