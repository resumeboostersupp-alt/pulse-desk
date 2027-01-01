// read1: keeps one raw answer a source (wanted.ts), out of the answers the site's readers get anyway. Off until switched on
// (history/switches.ts "read-samples"); off, nothing looks at any answer. It never asks a host, never delays a reader and never
// throws. net-meter.ts calls turn() where it writes its counts and hands over answers while something is still wanted.
import { readSwitch } from "../history/switches.ts";
import { setSampler } from "../net-meter.ts";
import { plainAddress, sampleOf, WANTED } from "./wanted.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Kept = { source: string; address: string; at: string; bytes: number; body: unknown; cut: Record<string, number>; note: string };

const LOOK_MS = 10 * 60_000;
/** A longer answer is not copied: the copy would sit in memory beside the reader's own. */
const COPY_MAX = 12_000_000;
let lookedAt = 0;
let wanted = new Set<string>();
const ready: Kept[] = [];

/** One answer passing by. Returns the copy's work, for the tests; the site does not wait for it. */
export function offer(url: string, res: Response): Promise<void> | null {
  if (res.status !== 200 || !wanted.size) return null;
  const w = WANTED.find((x) => wanted.has(x.id) && x.url.test(url));
  if (!w || Number(res.headers.get("content-length") ?? 0) > COPY_MAX) return null;
  wanted.delete(w.id);
  const at = new Date().toISOString();
  return res.clone().text().then((t) => {
    const s = sampleOf(t);
    ready.push({ source: w.id, address: plainAddress(url), at, bytes: Buffer.byteLength(t), body: s?.body ?? null, cut: s?.cut ?? {}, note: s ? "" : "not kept: not a list of open questions, or too large" });
  }).catch(() => { wanted.add(w.id); });
}

/** Writes what was copied; at most every ten minutes reads the switch and which sources are still wanted. */
export async function turn(sql: Sql, now = Date.now()): Promise<void> {
  while (ready.length) {
    const k = ready[0];
    await sql.query(`insert into read_samples (source, address, taken_at, bytes, body, cut, note) values ($1, $2, $3::timestamptz, $4, $5::jsonb, $6::jsonb, $7) on conflict (source) do nothing`, [k.source, k.address, k.at, k.bytes, k.body == null ? null : JSON.stringify(k.body), JSON.stringify(k.cut), k.note]);
    ready.shift();
  }
  if (now - lookedAt < LOOK_MS) return;
  lookedAt = now;
  const on = await readSwitch(sql, "read-samples");
  const have = on ? new Set(((await sql.query(`select source from read_samples`)) as unknown as Array<{ source: string }>).map((r) => r.source)) : null;
  wanted = new Set(have ? WANTED.map((w) => w.id).filter((id) => !have.has(id)) : []);
  setSampler(wanted.size ? offer : null);
}

/** For /api/jobs: what is kept and what is still wanted; with a source's name, its answer. */
export async function readSamples(sql: Sql, source?: string | null): Promise<unknown> {
  if (source) return (await sql.query(`select source, address, taken_at, bytes, cut, note, body from read_samples where source = $1`, [source]))[0] ?? null;
  const kept = (await sql.query(`select source, address, taken_at, bytes, coalesce(pg_column_size(body), 0) as kept_bytes, cut, note from read_samples order by source`)) as unknown as Array<{ source: string }>;
  const have = new Set(kept.map((k) => k.source));
  return { on: await readSwitch(sql, "read-samples"), kept, wanted: WANTED.map((w) => w.id).filter((id) => !have.has(id)) };
}

/** For the tests: as in a process that has just started. */
export function forget(): void {
  lookedAt = 0;
  wanted = new Set();
  ready.length = 0;
  setSampler(null);
}
