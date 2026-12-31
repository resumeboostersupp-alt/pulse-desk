// Reads the SEC's own copy of the figures for the stocks the Under $10 price rules flagged, so the business notes can
// be checked against the company's filings instead of resting on one source. Runs only when SEC_CONTACT is set.
// kv: "sec-ciks" (ticker -> CIK for the cheap list, refreshed weekly), "sec-facts:<SYMBOL>" (one compact read per
// company, re-read after 7 days), "sec-pause" (after a 403 or 429: no SEC read for 24 hours, nothing else is tried),
// "sec-check-refused" (audit33: what a 403 was about, set aside for 7 days so it is not first in line after the pause).
import type { Sql } from "@/lib/db";
import { SecRefused, fetchCompanyFacts, fetchTickers, type SecFacts } from "@/lib/outside/sec-facts";
import { secContact, secContactUnusable } from "@/lib/outside/sec-contact";

export const SEC_FACTS = "sec-facts:";
const CIKS_KEY = "sec-ciks";
const PAUSE_KEY = "sec-pause";
export const REFUSED_KEY = "sec-check-refused";
const LIST = "the ticker list";
const WEEK = 7 * 86400_000;
const PER_PASS = 8;

export type StoredSec = { readAt: string; status: "ok" | "none" | "no-cik"; facts: SecFacts | null };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
async function readKv<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}
const writeKv = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;

export async function collectSecCheck(sql: Sql, symbols: string[], now: Date = new Date(), fetchImpl: typeof fetch = fetch): Promise<string> {
  if (!secContact()) return secContactUnusable() ? "sec check: the contact is set but holds no email address, so no request was made" : "sec check: no contact set (SEC_CONTACT)";
  const pause = (await readKv<{ until: string; status: number }>(sql, PAUSE_KEY))?.value;
  if (pause && Date.parse(pause.until) > now.getTime()) return `sec check: paused until ${pause.until.slice(0, 16)}Z after a ${pause.status}`;
  const until = Date.now() + 15_000;
  const refused = (await readKv<Record<string, number>>(sql, REFUSED_KEY))?.value ?? {};
  const setAside = (what: string) => now.getTime() - (refused[what] ?? 0) < WEEK;
  /** What the request under way is about. */
  let asking = LIST;
  try {
    let ciks = await readKv<Record<string, string>>(sql, CIKS_KEY);
    if ((!ciks || now.getTime() - Date.parse(ciks.at) > WEEK) && !setAside(LIST)) {
      const { cheapUniverse } = await import("@/lib/cheap-universe-data");
      const fresh = await fetchTickers(new Set(cheapUniverse.markets.map((m) => m.s.replace(/\./g, "-").toUpperCase())), fetchImpl);
      if (fresh && Object.keys(fresh).length) {
        await writeKv(sql, CIKS_KEY, fresh);
        ciks = { value: fresh, at: now.toISOString() };
      }
    }
    if (!ciks) return "sec check: the SEC's ticker list did not load";
    let read = 0;
    let none = 0;
    for (const symbol of symbols) {
      if (read + none >= PER_PASS || Date.now() >= until) break;
      const have = await readKv<StoredSec>(sql, `${SEC_FACTS}${symbol}`);
      if ((have && now.getTime() - Date.parse(have.value.readAt) < WEEK) || setAside(symbol)) continue;
      const cik = ciks.value[symbol.toUpperCase()];
      if (!cik) {
        await writeKv(sql, `${SEC_FACTS}${symbol}`, { readAt: now.toISOString(), status: "no-cik", facts: null } satisfies StoredSec);
        none++;
        continue;
      }
      asking = symbol;
      const facts = await fetchCompanyFacts(cik, fetchImpl);
      const usable = facts && facts.quarters.length ? facts : null;
      await writeKv(sql, `${SEC_FACTS}${symbol}`, { readAt: now.toISOString(), status: usable ? "ok" : "none", facts: usable } satisfies StoredSec);
      if (usable) read++;
      else none++;
      await new Promise((r) => setTimeout(r, 250));
    }
    return `sec check: ${read} read, ${none} with nothing usable`;
  } catch (error) {
    if (error instanceof SecRefused) {
      // A 429 is a limit and says nothing about one paper. What was stored of the company before stays as it is.
      if (error.status === 403) await writeKv(sql, REFUSED_KEY, { ...Object.fromEntries(Object.entries(refused).filter(([what]) => setAside(what))), [asking]: now.getTime() });
      await writeKv(sql, PAUSE_KEY, { status: error.status, until: new Date(now.getTime() + 86400_000).toISOString() });
      return `sec check: paused for a day, ${error.message}`;
    }
    throw error;
  }
}
