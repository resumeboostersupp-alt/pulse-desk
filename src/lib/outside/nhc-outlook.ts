// National Hurricane Center Tropical Weather Outlooks (www.nhc.noaa.gov/xml/TWOAT.xml and TWOEP.xml, no key): the
// chance that a tropical cyclone forms in the next 48 hours and 7 days, per system, which CurrentStorms.json (read in
// hurricanes.ts) does not give: that file lists only storms that already exist. Pure: no request is made here.
//
// Format relied on: an RSS 2.0 channel with one item whose description is the bulletin as HTML-escaped text with
// <br /> line breaks (confirmed live on 2026-12-05 with the off-season outlook: "Tropical cyclone formation is not
// expected during the next 7 days."). In season each system is a numbered paragraph with two lines
// "* Formation chance through 48 hours...low...10 percent." and "* Formation chance through 7 days...medium...40
// percent." (NHC's published format since 2023; not seen live in this session).
// Context only; not used in any score.

export type TwoBasin = "at" | "ep";
export const TWO_BASINS: TwoBasin[] = ["at", "ep"];
export const TWO_NAME: Record<TwoBasin, string> = { at: "Atlantic", ep: "Eastern Pacific" };
export const twoUrl = (b: TwoBasin) => `https://www.nhc.noaa.gov/xml/TWO${b.toUpperCase()}.xml`;
export const twoPage = (b: TwoBasin) => `https://www.nhc.noaa.gov/gtwo.php?basin=${b === "at" ? "atlc" : "epac"}`;

export type TwoSystem = { title: string; chance48h: number | null; chance7d: number | null };
export type TwoOutlook = { basin: TwoBasin; issued: string | null; summary: string; systems: TwoSystem[]; offSeason: boolean };

const unescape = (s: string) =>
  s
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

/** The outlook's plain text from the RSS item. Pure. */
export function twoText(xml: string): { text: string; issued: string | null } | null {
  if (typeof xml !== "string" || !xml.includes("<item")) return null;
  const item = /<item>([\s\S]*?)<\/item>/.exec(xml)?.[1];
  if (!item) return null;
  const desc = /<description>([\s\S]*?)<\/description>/.exec(item)?.[1];
  if (!desc) return null;
  const text = unescape(desc)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\r/g, "")
    .trim();
  const pub = /<pubDate>([^<]*)<\/pubDate>/.exec(item)?.[1];
  const t = pub ? Date.parse(pub) : NaN;
  return text ? { text, issued: Number.isFinite(t) ? new Date(t).toISOString() : null } : null;
}

const pctOf = (s: string | undefined) => (s != null && Number.isFinite(Number(s)) ? Number(s) / 100 : null);

/** One basin's outlook: each system with its 48-hour and 7-day formation chances. Null when unreadable. Pure. */
export function parseTwo(xml: string, basin: TwoBasin): TwoOutlook | null {
  const got = twoText(xml);
  if (!got) return null;
  const lines = got.text.split("\n").map((l) => l.trim());
  // The body starts after "For the North Atlantic..." / "For the eastern and central North Pacific..." and ends at $$.
  const start = lines.findIndex((l) => /^For the /i.test(l));
  const end = lines.findIndex((l, i) => i > start && /^\$\$/.test(l));
  const body = lines.slice(start >= 0 ? start + 1 : 0, end > 0 ? end : undefined);
  const paras: string[] = [];
  let cur: string[] = [];
  for (const l of body) {
    if (!l) {
      if (cur.length) paras.push(cur.join(" "));
      cur = [];
    } else cur.push(l);
  }
  if (cur.length) paras.push(cur.join(" "));
  const systems: TwoSystem[] = [];
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    const c48 = /Formation chance through 48 hours\.+\s*\w+\.+\s*(?:near\s+)?(\d+)\s*percent/i.exec(p);
    const c7 = /Formation chance through 7 days\.+\s*\w+\.+\s*(?:near\s+)?(\d+)\s*percent/i.exec(p);
    if (!c48 && !c7) continue;
    // The system's words sit before the first "*" in the same paragraph, or in the paragraph before.
    let words = p.split("*")[0].trim();
    if (!words && i > 0) words = paras[i - 1];
    const title = words.replace(/^\d+\.\s*/, "").replace(/\s+/g, " ").trim();
    systems.push({ title: title.length > 240 ? `${title.slice(0, 237).replace(/\s+\S*$/, "")} …` : title, chance48h: pctOf(c48?.[1]), chance7d: pctOf(c7?.[1]) });
  }
  const summary = (paras.find((p) => !/Formation chance/i.test(p) && !/^\d+\./.test(p)) ?? "").replace(/\s+/g, " ").trim();
  return { basin, issued: got.issued, summary, systems, offSeason: /last regularly scheduled|off-season/i.test(got.text) };
}
