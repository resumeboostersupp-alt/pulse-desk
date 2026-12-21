// pipeline8 (owner 2026-12-21: "We must ensure no staleness"): how old the figure INSIDE a kept feed is. Every other
// freshness check asks when a feed was last read. A source that answers on time with an old figure passes them all: on
// 2026-12-20 the Labor Department's claims database, read at 19:20 UTC and marked fresh, ended on the week of 21
// November, and the Treasury auction list's newest result was from 15 October.
//
// Each rule names a kept row, the place of its newest date and the most days that date may be behind today in the
// ordinary run of that source: its own cycle, plus its publishing lag, plus a holiday weekend. Past that, the feed
// monitors say so (amber: look at this; the figure stays, with its own date). Pure; feed-monitors.server.ts reads the dates.
export type ContentRule = { key: string; path: string; what: string; maxDays: number; why: string };

const r = (key: string, path: string, what: string, maxDays: number, why: string): ContentRule => ({ key, path, what, maxDays, why });

/** `path` is under the row's value, comma separated (Postgres `#>>`); a number is a place in a list, -1 the last. */
export const CONTENT_RULES: readonly ContentRule[] = [
  r("macro-extra:claims", "data,weeks,0,weekEnded", "Weekly jobless claims (Labor Department database)", 15, "a week is published the Thursday after it ends"),
  r("macro-extra:auctions", "data,newest", "Treasury auction results (Fiscal Data)", 8, "bills are sold every week"),
  r("macro-extra:mortgage", "data,0,date", "Mortgage rate (Freddie Mac)", 9, "published every Thursday"),
  r("macro-extra:yields", "data,date", "Treasury yields on the Macro card", 6, "every working day"),
  r("macro-extra:tsa", "data,0,date", "Air passengers (TSA)", 7, "every working day, a day or two behind"),
  r("feed:macro-tsy-curve", "data,date", "Treasury yield curve", 6, "every working day"),
  r("feed:macro-cftc-tff", "data,0,date", "Futures positions, financial (CFTC)", 14, "Tuesday's positions are published on Friday"),
  r("feed:commod-cftc", "data,0,date", "Futures positions, commodities (CFTC)", 14, "Tuesday's positions are published on Friday"),
  r("feed:sweep-h10", "data,dates,-1", "Fed noon exchange rates (H.10)", 13, "a week's rates are published the Monday after"),
  r("feed:sweep-treasury-fx", "data,date", "Treasury reporting rates of exchange", 115, "each quarter-end"),
  r("feed:sweep-dts-taxes", "data,date", "Daily Treasury Statement", 7, "every working day, a day behind"),
  r("feed:sweep-nyfed-pd", "data,0,latest,date", "Primary dealers' positions (New York Fed)", 18, "Wednesday's positions are published the Thursday of the week after"),
  r("feed:sweep-usdm", "data,latest,date", "Drought monitor", 11, "Tuesday's map is published on Thursday"),
  r("feed:sweep-eia930", "data,latest,date", "Power demand (EIA)", 6, "every day, a day or two behind"),
  r("feed:eia-weekly", "data,0,latest,period", "Weekly gas storage (EIA)", 15, "Friday's stocks are published the Thursday after"),
  r("feed:chicagofed", "data,nfci,latest,date", "Financial conditions (Chicago Fed)", 14, "Friday's index is published the Wednesday after"),
  r("feed:tftc-etf-flows", "data,updatedThrough", "Bitcoin fund flows", 6, "every trading day"),
  r("feed:atlanta-mpt", "data,asOf", "Rate probabilities (Atlanta Fed)", 7, "every working day"),
  r("feed:fed-path", "data,effrDate", "Effective fed funds rate", 7, "every working day, a day behind"),
  r("feed:commod-pink", "data,latest", "World Bank commodity prices", 70, "a month is published in the first days of the next"),
  r("feed:census-currentdata", "data,0,latest,month", "Retail sales (Census)", 85, "a month is published in the middle of the next"),
  r("feed:sweep-bls-extras", "data,2,period", "Hourly earnings (BLS)", 75, "a month is published early in the next"),
  r("feed:sweep2-umich", "data,latest,month", "Consumer sentiment (Michigan)", 48, "a first reading comes in the middle of its own month"),
  r("feed:sweep2-interest", "data,date", "Interest on the debt (Treasury)", 46, "a month is published in the first week of the next"),
  r("feed:oecd-macro", "data,cli,0,period", "Leading indicators (OECD)", 85, "a month is published in the middle of the next"),
  r("market-wide:ofr-fsi", "data,date", "Financial stress index", 8, "every working day, two days behind"),
  r("rates-extra:nyfed-secured", "data,sofr,0,date", "SOFR (New York Fed)", 7, "every working day, a day behind"),
];

/** `held`: the row has data. With data and no date at the rule's place, the check could not look, and says so. */
export type ContentRow = { key: string; date: string | null; held?: boolean };
export type ContentFinding = { key: string; level: "green" | "amber"; text: string; days: number | null };

/** A stored date as a day: YYYY-MM-DD (or longer), or YYYY-MM read as its first day. Null when it is neither. */
export function dayOf(x: string | null | undefined): string | null {
  const m = /^(\d{4}-\d\d)(-\d\d)?/.exec(x ?? "");
  const d = m ? `${m[1]}${m[2] ?? "-01"}` : null;
  return d && Number.isFinite(Date.parse(`${d}T00:00:00Z`)) ? d : null;
}

/** Each rule's newest inside date judged. A row not kept, or kept empty, is not judged; one with data but no date where the rule looks is named. */
export function contentFindings(rows: readonly ContentRow[], now: number, rules: readonly ContentRule[] = CONTENT_RULES): ContentFinding[] {
  const by = new Map(rows.map((x) => [x.key, dayOf(x.date)]));
  const held = new Set(rows.filter((x) => x.held).map((x) => x.key));
  const today = Math.floor(now / 86_400_000);
  return rules.flatMap((q): ContentFinding[] => {
    const d = by.get(q.key);
    if (!d) return held.has(q.key) ? [{ key: q.key, level: "amber", days: null, text: `${q.what}: kept data has no date where this check looks, so its age is not checked.` }] : [];
    const days = today - Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
    return [days > q.maxDays
      ? { key: q.key, level: "amber", days, text: `${q.what}: the source answers, but its newest figure is for ${d}, ${days} days ago (${q.why}, so ${q.maxDays} days at most).` }
      : { key: q.key, level: "green", days, text: `${q.what}: newest figure ${d}.` }];
  });
}

/** One read of every rule's date: no feed's data leaves the database. $1 keys, $2 paths. */
export const CONTENT_SQL = `select q.key, kv.value #>> string_to_array(q.path, ',') as date, coalesce(kv.value->'data', 'null'::jsonb) <> 'null'::jsonb as held
  from unnest($1::text[], $2::text[]) as q(key, path) join kv on kv.key = q.key`;
