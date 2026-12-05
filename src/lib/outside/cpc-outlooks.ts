// NOAA Climate Prediction Center 6-10 and 8-14 day outlooks (www.cpc.ncep.noaa.gov, no key, NOAA open data): the
// chance that temperature and precipitation over the period are above, near or below normal, read at each
// Weather-page station. Pure: no request is made here.
//
// Format relied on (confirmed with one live request on 2026-12-05 for 610temp_latest.kml, about 850 KB; the 8-14
// day file answered 200 to a HEAD request; the precipitation files share the layout): a KML Document named
// "6-10 Day Temperature Outlook - Created: 12/04/2026 - Valid: 12/10/2026 - 12/14/2026", holding one Placemark per
// probability band, named "50.0&#37; Chance of Above Normal Temperature", each a MultiGeometry of Polygons with an
// outer ring only (lon,lat,0 triples). Bands of one category nest (the 60% area lies inside the 50% area), so the
// band that applies at a point is the highest-probability one containing it. A point in no band is "equal chances".
// Context only; not used in any score.

export const CPC_PAGE_610 = "https://www.cpc.ncep.noaa.gov/products/predictions/610day/";
export const CPC_PAGE_814 = "https://www.cpc.ncep.noaa.gov/products/predictions/814day/";
export type CpcProduct = "610temp" | "610prcp" | "814temp" | "814prcp";
export const CPC_PRODUCTS: CpcProduct[] = ["610temp", "610prcp", "814temp", "814prcp"];
export const cpcUrl = (p: CpcProduct) => `https://www.cpc.ncep.noaa.gov/products/predictions/${p.slice(0, 3)}day/${p}_latest.kml`;

export type Category = "above" | "near" | "below";
export type Band = { category: Category; prob: number; rings: Array<Array<[number, number]>> };
export type CpcOutlook = { title: string | null; created: string | null; validFrom: string | null; validTo: string | null; bands: Band[] };
/** What one outlook says at one place. category null = equal chances (no tilt). */
export type CpcAt = { category: Category | null; prob: number | null };

const usDate = (s: string | undefined): string | null => {
  const m = s ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim()) : null;
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
};
const decode = (s: string) => s.replace(/&#37;/g, "%").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

/** One CPC outlook KML: its dates and its probability bands. Null when the text holds no outlook. Pure. */
export function parseCpcKml(text: string): CpcOutlook | null {
  if (typeof text !== "string" || !text.includes("<kml")) return null;
  const docName = /<Document[^>]*>\s*<name>([^<]*)<\/name>/.exec(text)?.[1];
  const title = docName ? decode(docName).trim() : null;
  const created = usDate(title ? /Created:\s*([\d/]+)/.exec(title)?.[1] : undefined);
  const valid = title ? /Valid:\s*([\d/]+)\s*-\s*([\d/]+)/.exec(title) : null;
  const bands: Band[] = [];
  const placemark = /<Placemark\b[\s\S]*?<\/Placemark>/g;
  let m: RegExpExecArray | null;
  while ((m = placemark.exec(text))) {
    const block = m[0];
    const name = decode(/<name>([^<]*)<\/name>/.exec(block)?.[1] ?? "");
    const lab = /([\d.]+)\s*%\s*Chance of (Above|Below|Near)\b/i.exec(name);
    let prob = lab ? Number(lab[1]) : NaN;
    let cat = lab ? lab[2].toLowerCase() : "";
    if (!lab) {
      // Fallback: the description table's "Probability" and "Category" rows.
      const p = /Probability<\/td>\s*<td>([\d.]+)</.exec(block)?.[1];
      const c = /Category<\/td>\s*<td>(\w+)</.exec(block)?.[1];
      prob = p ? Number(p) : NaN;
      cat = c ? (c.toLowerCase() === "normal" ? "near" : c.toLowerCase()) : "";
    }
    if (!Number.isFinite(prob) || prob <= 0 || prob > 100 || !["above", "near", "below"].includes(cat)) continue;
    const rings: Band["rings"] = [];
    const coords = /<outerBoundaryIs>\s*<LinearRing>\s*<coordinates>([^<]*)<\/coordinates>/g;
    let c: RegExpExecArray | null;
    while ((c = coords.exec(block))) {
      const ring: Array<[number, number]> = [];
      for (const triple of c[1].trim().split(/\s+/)) {
        const [lon, lat] = triple.split(",").map(Number);
        if (Number.isFinite(lon) && Number.isFinite(lat)) ring.push([lon, lat]);
      }
      if (ring.length >= 3) rings.push(ring);
    }
    if (rings.length) bands.push({ category: cat as Category, prob: prob / 100, rings });
  }
  if (!bands.length && !title) return null;
  return { title, created, validFrom: usDate(valid?.[1]), validTo: usDate(valid?.[2]), bands };
}

/** Whether a point lies inside a ring (ray casting; lon/lat treated as flat, fine at this scale). Pure. */
export function inRing(ring: Array<[number, number]>, lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The outlook at one place: the highest-probability band containing it, or equal chances. Pure. */
export function cpcAt(outlook: CpcOutlook, lat: number, lon: number): CpcAt {
  let best: Band | null = null;
  for (const b of outlook.bands) {
    if (best && b.prob <= best.prob) continue;
    if (b.rings.some((r) => inRing(r, lon, lat))) best = b;
  }
  return best ? { category: best.category, prob: best.prob } : { category: null, prob: null };
}
