// National Weather Service (api.weather.gov, no key, open data free for any use): the watches, warnings and
// advisories in force at each Weather-page settlement station, and the forecast office's latest Area Forecast
// Discussion (AFD), cut to its key messages or synopsis. Pure: no request is made here.
//
// Shapes relied on (both confirmed with one live request each on 2026-12-05):
//  - /alerts/active?point={lat},{lon}: GeoJSON { features: [ { properties: { id, event, severity, headline, onset,
//    effective, ends, expires, senderName, areaDesc } } ] }; an empty list when nothing is in force.
//  - /products/types/AFD/locations/{wfo}/latest: { id, issuanceTime, issuingOffice, productText }. The text is the
//    plain bulletin, split into sections that start ".NAME..." and end "&&".
// Context only; not used in any score.

export const NWS_API = "https://api.weather.gov";

/** The forecast office (WFO) that writes the discussion for each Weather-page station, by climate-report code. */
export const STATION_WFO: Record<string, { wfo: string; office: string }> = {
  MDW: { wfo: "LOT", office: "Chicago" },
  MIA: { wfo: "MFL", office: "Miami" },
  AUS: { wfo: "EWX", office: "Austin/San Antonio" },
  BOS: { wfo: "BOX", office: "Boston" },
  DCA: { wfo: "LWX", office: "Baltimore/Washington" },
  LAX: { wfo: "LOX", office: "Los Angeles" },
  NYC: { wfo: "OKX", office: "New York" },
};

export const alertsUrl = (lat: number, lon: number) => `${NWS_API}/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`;
export const afdUrl = (wfo: string) => `${NWS_API}/products/types/AFD/locations/${encodeURIComponent(wfo)}/latest`;
export const afdPage = (wfo: string) => `https://forecast.weather.gov/product.php?site=${encodeURIComponent(wfo)}&issuedby=${encodeURIComponent(wfo)}&product=AFD&format=txt`;
export const alertsPage = (lat: number, lon: number) => `https://forecast.weather.gov/MapClick.php?lat=${lat}&lon=${lon}`;

export type Alert = { id: string; event: string; severity: string | null; headline: string | null; starts: string | null; ends: string | null; sender: string | null };

const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);
const iso = (x: unknown): string | null => {
  const s = str(x);
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** The alerts in force at one point, soonest-ending first. [] when none; null when the answer is not an alert list. Pure. */
export function parseAlerts(json: unknown): Alert[] | null {
  const feats = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(feats)) return null;
  const out: Alert[] = [];
  const seen = new Set<string>();
  for (const f of feats) {
    const p = (f as { properties?: Record<string, unknown> } | null)?.properties;
    if (!p || typeof p !== "object") continue;
    const event = str(p.event);
    if (!event) continue;
    const id = str(p.id) ?? `${event}|${str(p.onset) ?? str(p.effective) ?? ""}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, event, severity: str(p.severity), headline: str(p.headline), starts: iso(p.onset) ?? iso(p.effective), ends: iso(p.ends) ?? iso(p.expires), sender: str(p.senderName) });
  }
  return out.sort((a, b) => (a.ends ?? "9").localeCompare(b.ends ?? "9"));
}

export type Discussion = { wfo: string; issued: string | null; section: string; excerpt: string; truncated: boolean };

/** Sections of an AFD bulletin, by upper-case name, in order. Pure. */
export function afdSections(text: string): Array<{ name: string; body: string }> {
  const out: Array<{ name: string; body: string }> = [];
  const lines = text.replace(/\r/g, "").split("\n");
  let cur: { name: string; lines: string[] } | null = null;
  const flush = () => {
    if (cur) out.push({ name: cur.name, body: cur.lines.join("\n").trim() });
    cur = null;
  };
  for (const line of lines) {
    const head = /^\.([A-Z][A-Z0-9 /&()-]*?)\.\.\.\s*(.*)$/.exec(line);
    if (head) {
      flush();
      cur = { name: head[1].trim().toUpperCase(), lines: head[2] ? [head[2]] : [] };
      continue;
    }
    if (/^&&\s*$/.test(line) || /^\$\$\s*$/.test(line)) {
      flush();
      continue;
    }
    if (cur) cur.lines.push(line);
  }
  flush();
  return out.filter((s) => s.body);
}

/** Paragraphs of a bulletin section joined into plain sentences, cut near `max` characters at a sentence end. */
export function excerpt(body: string, max = 700): { text: string; truncated: boolean } {
  const paras = body
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const full = paras.join("\n");
  if (full.length <= max) return { text: full, truncated: false };
  const cut = full.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
  return { text: (end > max * 0.4 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "")).trim() + " …", truncated: true };
}

/** Sections tried in order: the office's key messages, then the synopsis, then the overview or discussion. */
const PREFERRED = ["KEY MESSAGES", "SYNOPSIS", "OVERVIEW", "DISCUSSION", "SHORT TERM", "NEAR TERM"];

/** The latest AFD for one office, cut to its key messages or synopsis. Null when the answer holds no bulletin. Pure. */
export function parseAfd(json: unknown, wfo: string, max = 700): Discussion | null {
  const o = json as { productText?: unknown; issuanceTime?: unknown } | null;
  const text = str(o?.productText);
  if (!text) return null;
  const sections = afdSections(text);
  let pick: { name: string; body: string } | undefined;
  for (const want of PREFERRED) {
    pick = sections.find((s) => s.name === want || s.name.startsWith(want));
    if (pick) break;
  }
  if (!pick) pick = sections.find((s) => !/WHAT HAS CHANGED|UPDATE|AVIATION|MARINE|FIRE WEATHER|CLIMATE|WARNINGS|PRELIMINARY/.test(s.name));
  if (!pick) return null;
  const e = excerpt(pick.body, max);
  if (!e.text) return null;
  return { wfo, issued: iso(o?.issuanceTime), section: pick.name.toLowerCase().replace(/^./, (c) => c.toUpperCase()), excerpt: e.text, truncated: e.truncated };
}
