// The SEC's fails-to-deliver files kept for the scan's stocks (datafound stage C; migration 0089; parser in digest.ts).
// The collector step "fails to deliver", OFF until the owner switches it on (switches.ts): one half-month file a run, newest first, the last FTD_MONTHS whole months,
// through the site's one SEC request helper (contact header; a 403 or 429 pauses every SEC reader for a day). Nothing
// is asked without the contact header. A file the SEC does not have yet (404) is asked again three days later.
import { FTD_URL, ftdFiles, parseFtd } from "./digest.ts";
import { toYahoo } from "../symbols.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const FTD_KEY = "ftd-state";
export const FTD_MONTHS = 12;
const MAX_ZIP_BYTES = 40 * 1024 * 1024;
const MISSING_AGAIN_MS = 3 * 86_400_000;
const CHUNK = 5000;

type State = { done: string[]; missing: Record<string, number> };
type Deps = { force?: boolean; download?: (url: string) => Promise<{ status: number; bytes: Uint8Array | null }>; now?: number; contact?: boolean };

export async function runFtd(sql: Sql, until: number, deps: Deps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const { OFF_WORDS, readSwitch } = await import("./switches.ts");
  if (!deps.force && !(await readSwitch(sql, "ftd"))) return `fails to deliver: ${OFF_WORDS} (switch: /api/jobs?mode=ftd-on)`;
  const { secHeaders } = await import("../outside/sec-contact.ts");
  if (!(deps.contact ?? secHeaders() != null)) return "fails to deliver: not asked (no SEC contact header set)";
  const { secPausedAt, noteSecRefusal } = await import("../company-fundamentals.server.ts");
  if ((await secPausedAt(sql, now)) != null) return "fails to deliver: the SEC paused reads after a refusal";
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${FTD_KEY}`;
  const raw = kept?.value;
  const state: State = { done: [], missing: {}, ...((typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<State> | null) };
  const today = new Date(now).toISOString().slice(0, 10);
  const name = ftdFiles(today, FTD_MONTHS).find((f) => !state.done.includes(f) && !(state.missing[f] && now - state.missing[f] < MISSING_AGAIN_MS));
  if (!name) return `fails to deliver: all ${FTD_MONTHS * 2} files of the last ${FTD_MONTHS} months stored`;
  if (until - Date.now() < 20_000) return "fails to deliver waits for a run with more time";
  const { SecRefused, secRequest } = await import("../outside/sec-facts.ts");
  const download =
    deps.download ??
    (async (url: string) => {
      const seen: { status?: number } = {};
      const res = await secRequest(url, fetch, 30_000, "application/zip, */*;q=0.5", seen);
      if (!res) return { status: seen.status ?? 0, bytes: null };
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > MAX_ZIP_BYTES) {
        await res.body?.cancel().catch(() => undefined);
        return { status: 413, bytes: null };
      }
      return { status: 200, bytes: new Uint8Array(await res.arrayBuffer()) };
    });
  let got: { status: number; bytes: Uint8Array | null };
  try {
    got = await download(FTD_URL(name));
  } catch (e) {
    if (e instanceof SecRefused) {
      await noteSecRefusal(sql, now, e.status);
      // audit32: set aside like a missing file, or the same first file would stop every SEC reader again each day.
      if (e.status === 403) {
        state.missing[name] = now;
        await sql`insert into kv (key, value, at) values (${FTD_KEY}, ${JSON.stringify(state)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
      }
      return `fails to deliver: the SEC refused (${e.status}); every SEC reader paused for a day`;
    }
    return `fails to deliver: ${name} did not answer`;
  }
  const save = async () => sql`insert into kv (key, value, at) values (${FTD_KEY}, ${JSON.stringify(state)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  if (!got.bytes) {
    state.missing[name] = now;
    await save();
    return `fails to deliver: ${name} not read (${got.status || "no answer"}); asked again in three days`;
  }
  const { unzipFirst } = await import("../outside/zip-first.ts");
  const text = got.bytes.length <= MAX_ZIP_BYTES ? unzipFirst(got.bytes, "latin1") : null;
  if (!text) {
    state.missing[name] = now;
    await save();
    return `fails to deliver: ${name} is not a readable zip`;
  }
  const ids = await sql<{ value: string }>`select value from security_ids where scheme = 'yahoo' and valid_to is null`;
  const known = new Set(ids.map((r) => r.value));
  const parsed = parseFtd(text, (s) => known.has(toYahoo(s)));
  const rows = parsed.rows.map((r) => ({ ...r, symbol: toYahoo(r.symbol), file: name }));
  for (let i = 0; i < rows.length; i += CHUNK)
    await sql.query(
      `insert into fails_to_deliver (settle_day, symbol, cusip, quantity, price, file)
       select settle_day, symbol, cusip, quantity, price, file from jsonb_to_recordset($1::jsonb) as x(settle_day date, symbol text, cusip text, quantity float8, price float8, file text)
       on conflict (settle_day, symbol, cusip) do nothing`,
      [JSON.stringify(rows.slice(i, i + CHUNK))],
    );
  if (parsed.lines > 10 && !parsed.rows.length && parsed.skipped >= parsed.lines - 2) {
    state.missing[name] = now;
    await save();
    return `fails to deliver: ${name} has no rows in the expected columns; nothing stored, kept for a look`;
  }
  state.done.push(name);
  delete state.missing[name];
  await save();
  return `fails to deliver: ${name} stored, ${rows.length} rows for the scan's stocks (${parsed.skipped} lines unreadable)`;
}
