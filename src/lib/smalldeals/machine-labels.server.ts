// Small-company deals: the machine labels' store side and the firm gate both the tab and the forward test read
// (owneryes, 2026-12-14; register 2026-12-14-smalldeals-firm-machine-labels). Store only: no outside host is asked.
type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
import type { DealClass } from "./classify.ts";
import type { ClassPrecision, LabelClass } from "./labels.ts";
import type { MachineLabel } from "./machine-labels.ts";

type Stored = { at: string; updatedAt: string; rules: string; labels: MachineLabel[]; unlabelled: string[] };

async function kvValue<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  const v = row?.value;
  if (v == null) return null;
  try {
    return (typeof v === "string" ? JSON.parse(v) : v) as T;
  } catch {
    return null;
  }
}

/**
 * /api/jobs?mode=smalldeals-label: labels every stored sample filing that has text with machine-labels.ts and writes kv
 * smalldeals-labels-machine. Its "at" is the first time machine labels were stored and is never moved (the register
 * entry dates the gate change from it). Nothing is done before the sample is drawn.
 */
export async function runMachineLabels(sql: Sql, now = Date.now()): Promise<{ ok: boolean; note: string; labelled: number; byClass: Record<string, number> }> {
  const { SAMPLE_KEY, SAMPLE_PLAN_KEY } = await import("./reader.server.ts");
  const { MACHINE_LABELS_KEY } = await import("./labels.ts");
  const { MACHINE_RULES, machineLabels } = await import("./machine-labels.ts");
  const plan = await kvValue<{ rows: Array<{ accession: string }> }>(sql, SAMPLE_PLAN_KEY);
  if (!plan?.rows?.length) return { ok: true, note: "the labelling sample is not drawn yet: no machine label", labelled: 0, byClass: {} };
  const kept = (await kvValue<{ items: Array<{ accession: string; form: string; items: string; docs: Array<{ name: string; type: string; text: string }> }> }>(sql, SAMPLE_KEY))?.items ?? [];
  const drawn = new Set(plan.rows.map((r) => r.accession));
  const docs = kept.filter((d) => drawn.has(d.accession));
  const labels = machineLabels(docs);
  const got = new Set(labels.map((l) => l.accession));
  const unlabelled = plan.rows.map((r) => r.accession).filter((a) => !got.has(a));
  const before = await kvValue<Stored>(sql, MACHINE_LABELS_KEY);
  const iso = new Date(now).toISOString();
  if (!labels.length) return { ok: true, note: `no sample filing's text is stored yet (${plan.rows.length} drawn): no machine label`, labelled: 0, byClass: {} };
  const value: Stored = { at: before?.at ?? iso, updatedAt: iso, rules: MACHINE_RULES, labels, unlabelled };
  await sql`insert into kv (key, value, at) values (${MACHINE_LABELS_KEY}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const byClass: Record<string, number> = {};
  for (const l of labels) byClass[l.cls] = (byClass[l.cls] ?? 0) + 1;
  return { ok: true, note: `${labels.length} of ${plan.rows.length} sample filings labelled by machine (rules ${MACHINE_RULES}; ${unlabelled.length} without stored text)`, labelled: labels.length, byClass };
}

/** The stored machine labels (empty before the first run). */
export async function storedMachineLabels(sql: Sql): Promise<Array<{ accession: string; cls: LabelClass }>> {
  const { MACHINE_LABELS_KEY } = await import("./labels.ts");
  return (await kvValue<Stored>(sql, MACHINE_LABELS_KEY))?.labels ?? [];
}

/** Precision per class over hand + machine labels (hand wins), and the gate: a class's "firm" is allowed once earned. */
export async function firmGateOf(sql: Sql): Promise<{ precision: ClassPrecision[]; labelled: number; firmOk: (cls: string) => boolean }> {
  const { LABELS, combinedLabels, precisionOf } = await import("./labels.ts");
  const all = combinedLabels(LABELS, await storedMachineLabels(sql).catch(() => []));
  const accs = all.map((l) => l.accession);
  const rows = accs.length ? await sql<{ accession: string; cls: string }>`select accession, cls from small_deals where accession in (select jsonb_array_elements_text(${JSON.stringify(accs)}::jsonb))` : [];
  const precision = precisionOf(all, new Map(rows.map((r) => [r.accession, r.cls as DealClass])));
  const ok = new Set(precision.filter((p) => p.earned).map((p) => p.cls as string));
  return { precision, labelled: rows.length, firmOk: (cls) => ok.has(cls) };
}
