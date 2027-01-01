// read1: the sources whose next normal answer is kept once, because no true answer of theirs is at hand for the second reader.
// Only open, keyless lists of prices and questions stand here: no news, no posts, no people, nothing a licence covers, and no
// address that asks for what is over. The id is the card's (src/lib/read/sources/), or the one it will have.

export const WANTED: ReadonlyArray<{ id: string; url: RegExp }> = [
  { id: "kalshi-events", url: /^https:\/\/api\.elections\.kalshi\.com\/trade-api\/v2\/events\?status=open&/ },
  { id: "kalshi-markets", url: /^https:\/\/api\.elections\.kalshi\.com\/trade-api\/v2\/markets\?(?!.*status=)(?=.*tickers=)/ },
  { id: "kalshi-book", url: /^https:\/\/api\.elections\.kalshi\.com\/trade-api\/v2\/markets\/[^/?]+\/orderbook\?/ },
  { id: "kalshi-trades", url: /^https:\/\/api\.elections\.kalshi\.com\/trade-api\/v2\/markets\/trades\?/ },
  { id: "kalshi-series", url: /^https:\/\/api\.elections\.kalshi\.com\/trade-api\/v2\/series\/[^/?]+$/ },
  { id: "kalshi-candles", url: /^https:\/\/api\.elections\.kalshi\.com\/trade-api\/v2\/series\/[^/?]+\/markets\/[^/?]+\/candlesticks\?/ },
  { id: "polymarket-events", url: /^https:\/\/gamma-api\.polymarket\.com\/events\?(?!.*closed=true)(?=.*closed=false)/ },
  { id: "polymarket-book", url: /^https:\/\/clob\.polymarket\.com\/books?(\?|$)/ },
];

/** At most this much of one answer is kept; all of them together are then under 2 MB, once. */
export const SAMPLE_MAX = 200_000;

/** How a question ended, and who someone is: never kept. */
const LEFT_OUT = /^(result|settlement_value(_dollars)?|expiration_value|settlement_ts|winner|uma_?resolution.*|automaticallyResolved|(proxy_?)?wallet|pseudonym|bio|profile_?image.*|.*_address|.*Address|owner|created_by|createdBy|updatedBy|submitted_by|.*(secret|token|api_?key|signature)|comments?|user(_?id|name)?|email)$/i;
/** A token id says which outcome a book is of: it is no secret. */
const KEPT = /^(token_?id|clobTokenIds|tokens?)$/i;
const OVER = new Set(["closed", "settled", "finalized", "determined", "resolved", "inactive"]);
const isOver = (x: unknown) => x != null && typeof x === "object" && ((x as { closed?: unknown }).closed === true || OVER.has(String((x as { status?: unknown }).status ?? "")));

/** The answer cut short: lists keep their first and last entries (side by side lists stay side by side), long text its start. */
export function thin(x: unknown, keep: number, cut: Record<string, number> = {}, path = ""): unknown {
  if (Array.isArray(x)) {
    const live = x.filter((v) => !isOver(v));
    if (live.length !== x.length) cut[`${path} (over, left out)`] = x.length - live.length;
    if (live.length > keep) cut[path] = live.length;
    const short = live.length > keep ? [...live.slice(0, Math.ceil(keep / 2)), ...live.slice(live.length - Math.floor(keep / 2))] : live;
    return short.map((v) => thin(v, keep, cut, `${path}[]`));
  }
  if (x != null && typeof x === "object") {
    return Object.fromEntries(Object.entries(x).filter(([k]) => KEPT.test(k) || !LEFT_OUT.test(k)).map(([k, v]) => [k, thin(v, keep, cut, path ? `${path}.${k}` : k)]));
  }
  return typeof x === "string" && x.length > 3000 ? `${x.slice(0, 3000)}…` : x;
}

/** One answer as it will be kept; null when it is not JSON, is over as a whole, or is too large even cut to two entries a list. */
export function sampleOf(text: string): { body: unknown; cut: Record<string, number> } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (raw == null || typeof raw !== "object" || isOver(raw)) return null;
  for (const keep of [12, 6, 2]) {
    const cut: Record<string, number> = {}, body = thin(raw, keep, cut);
    if (Buffer.byteLength(JSON.stringify(body)) <= SAMPLE_MAX) return { body, cut };
  }
  return null;
}

/** The address as it is written down: without anything that could be a key. */
export function plainAddress(url: string): string {
  const u = new URL(url);
  for (const k of [...u.searchParams.keys()]) if (!KEPT.test(k) && /key|secret|token|sig|auth|crumb|user|mail/i.test(k)) u.searchParams.delete(k);
  return `${u.host}${u.pathname}${u.search}`.slice(0, 400);
}
