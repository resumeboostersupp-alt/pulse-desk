// owneryes (register 2026-12-14-smalldeals-firm-machine-labels): machine labels written from the stored sample text and
// read by the firm gate, against an in-memory Postgres (PGlite) with every migration. SYNTHETIC filings only.
//   node --experimental-strip-types --test src/lib/smalldeals/machine-labels.server.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
const M = await import("./machine-labels.server.ts");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) await pg.exec(readFileSync(new URL(f, root), "utf8")).catch(() => undefined);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const FIN = "The Company entered into a Securities Purchase Agreement with institutional investors for a registered direct offering of common stock and pre-funded warrants; Example Securities acted as placement agent.";

test("machine labels: nothing before the sample is drawn; then every stored sample filing gets one label, source machine; the gate counts them", async () => {
  const sql = await memoryDb();
  const kv = (key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  assert.match((await M.runMachineLabels(sql)).note, /not drawn yet/);
  const accs = Array.from({ length: 12 }, (_, i) => `0000000009-26-${String(100 + i).padStart(6, "0")}`);
  await kv("smalldeals-sample-plan", { at: "2026-12-14T00:00:00Z", rows: accs.map((a) => ({ accession: a })) });
  await kv("smalldeals-sample", { items: accs.slice(0, 11).map((a) => ({ accession: a, form: "8-K", items: "1.01,3.02", docs: [{ name: "d.htm", type: "8-K", text: FIN }] })) });
  for (const a of accs) {
    await sql`insert into small_deals (accession, symbol, cik, form, filed, accepted_at, items, cls, confidence, prior_close, benchmark, rules)
      values (${a}, 'ZZQ', '9', '8-K', '2026-12-10', '2026-12-10T21:00:00Z', '1.01,3.02', 'financing', 'firm', 1.1, 'IWM', 'r1')`;
  }
  const r = await M.runMachineLabels(sql, Date.parse("2026-12-14T23:02:00Z"));
  assert.equal(r.labelled, 11);
  assert.deepEqual(r.byClass, { financing: 11 });
  const [row] = await sql<{ value: { at: string; labels: Array<{ source: string; rules: string }>; unlabelled: string[] } }>`select value from kv where key = 'smalldeals-labels-machine'`;
  const v = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
  assert.ok(v.labels.every((l: { source: string }) => l.source === "machine"));
  assert.deepEqual(v.unlabelled, [accs[11]]);
  // A second run keeps the first "at" (the register dates the gate change from it).
  await M.runMachineLabels(sql, Date.parse("2026-12-15T23:02:00Z"));
  const [again] = await sql<{ value: unknown }>`select value from kv where key = 'smalldeals-labels-machine'`;
  assert.equal((typeof again.value === "string" ? JSON.parse(again.value) : again.value as { at: string }).at, "2026-12-14T23:02:00.000Z");
  const g = await M.firmGateOf(sql);
  const fin = g.precision.find((p) => p.cls === "financing")!;
  assert.equal(fin.labelled, 11);
  assert.deepEqual(fin.bySource, { hand: 0, machine: 11 });
  assert.ok(g.firmOk("financing"), "11 agreeing labels over the bar of 10 at 80%");
  assert.ok(!g.firmOk("strategic"));
});
