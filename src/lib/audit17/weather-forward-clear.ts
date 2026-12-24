// audit17 (owner decision 2026-12-24: "yes" to running the weather forward record again). The record's hold is the kv
// row "weather-forward-refusals" (weather-forward.server.ts): a host that refused (403, 429 or a page that was not JSON)
// is written there and not asked again "until someone clears it by hand". This is that hand: a plan of what a clear
// would remove, pure, so the route can print it before anything is written (dry) and the write removes exactly it.
// The stop-on-refusal rule itself is unchanged: a new refusal after the clear writes the host down again and holds it.
// The same row also holds the NFL weather reader off api.open-meteo.com (nfl-data.server.ts), so a clear frees both.

export const WEATHER_FORWARD_KEY = "weather-forward-refusals";
/** The hosts the weather forward record reads (weather-forward.server.ts header); a clear names only these. */
export const WEATHER_FORWARD_HOSTS = ["api.weather.gov", "api.open-meteo.com"] as const;

export type ForwardHold = { host: string; since: string | null; status: number | null; raw: string };
export type ClearPlan = {
  /** The holds the row has now, one per host. */
  holds: ForwardHold[];
  /** The holds a clear removes (every listed host, or the one asked for). */
  clear: ForwardHold[];
  /** What the row holds after the clear ({} deletes nothing else: other keys are kept as they are). */
  after: Record<string, string>;
  text: string;
};

/** One stored hold ("2026-12-14T17:03:11.000Z status 429") read into its parts; a value in another shape is kept raw. */
export function readHold(host: string, value: unknown): ForwardHold {
  const raw = typeof value === "string" ? value : JSON.stringify(value ?? null);
  const m = /^(\d{4}-\d{2}-\d{2}T[0-9:.]+Z)(?:\s+status\s+(\d{3}))?/.exec(raw);
  return { host, since: m ? m[1] : null, status: m?.[2] ? Number(m[2]) : null, raw };
}

/** The stored row's value as an object of host to note (a string value is parsed; anything else is no hold). */
export function holdsOf(value: unknown): Record<string, string> {
  let v = value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, typeof x === "string" ? x : JSON.stringify(x)]));
}

/**
 * What a clear removes. `host` names one host (it must be one the record reads); null clears every hold the row has.
 * Keys that are not the record's hosts are kept untouched and named in the text, so a clear never drops what it does not know.
 */
export function clearPlan(value: unknown, host: string | null): ClearPlan | { error: string } {
  if (host != null && !(WEATHER_FORWARD_HOSTS as readonly string[]).includes(host)) return { error: `host is one of ${WEATHER_FORWARD_HOSTS.join(", ")}` };
  const now = holdsOf(value);
  const holds = Object.entries(now).map(([h, v]) => readHold(h, v)).sort((a, b) => a.host.localeCompare(b.host));
  const clearable = (h: string) => (WEATHER_FORWARD_HOSTS as readonly string[]).includes(h) && (host == null || h === host);
  const clear = holds.filter((h) => clearable(h.host));
  const after = Object.fromEntries(Object.entries(now).filter(([h]) => !clearable(h)));
  const kept = Object.keys(after);
  const said = (h: ForwardHold) => `${h.host} (held since ${h.since ? h.since.slice(0, 16).replace("T", " ") + " UTC" : "an unstated time"}${h.status ? `, status ${h.status}` : ""})`;
  const text = !holds.length
    ? "nothing is held: the weather forward record is not paused by a refusal"
    : !clear.length
      ? `nothing to clear for ${host}; held: ${holds.map(said).join(", ")}`
      : `clears ${clear.map(said).join(", ")}; the record asks ${clear.length === 1 ? "that host" : "those hosts"} again at its next run (write 17:00-19:00 UTC, settle after the day), and a new refusal holds it again${kept.length ? `; kept: ${kept.join(", ")}` : ""}`;
  return { holds, clear, after, text };
}
