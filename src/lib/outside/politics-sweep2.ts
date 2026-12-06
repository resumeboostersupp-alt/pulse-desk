// Free-data sweep 2 (2026-12-06), Politics tab. Pure parser, no request here.
//
// The House floor schedule for the week (docs.house.gov/floor/Download.aspx?file=/billsthisweek/{Monday}/{Monday}.xml,
// no key): every bill the Majority Leader lists for floor action, grouped by how it will be taken up. The file states
// it is public domain (17 U.S.C. 105). Shape confirmed with one live request on 2026-12-05 (week of 2026-12-07).
// A week's file appears the Friday before; on a weekend the next week's is asked first, then the week just ended.
// Context only; not used in any score.

export const houseFloorUrl = (monday: string) => {
  const d = monday.replace(/-/g, "");
  return `https://docs.house.gov/floor/Download.aspx?file=/billsthisweek/${d}/${d}.xml`;
};
export const houseFloorPage = (monday: string) => `https://docs.house.gov/floor/Default.aspx?date=${monday}`;

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Mondays to try, newest first: on Saturday or Sunday the coming Monday, then the one just past; else this week's. */
export function floorWeeks(nowMs: number): string[] {
  const d = new Date(nowMs);
  const dow = d.getUTCDay();
  const thisMonday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((dow + 6) % 7));
  return dow === 6 || dow === 0 ? [iso(thisMonday + 7 * 86400_000), iso(thisMonday)] : [iso(thisMonday)];
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

export type FloorView = {
  week: string;
  updated: string | null;
  count: number;
  groups: Array<{ name: string; items: Array<{ bill: string; title: string }> }>;
};

/** Bills on the House floor for one week, by category. Null when the file has no floor schedule. Pure. */
export function parseHouseFloor(xml: unknown): FloorView | null {
  if (typeof xml !== "string") return null;
  const root = /<floorschedule\b([^>]*)>/.exec(xml);
  if (!root) return null;
  const week = /week-date="([\d-]+)"/.exec(root[1])?.[1];
  if (!week) return null;
  const updated = /update-date="([^"]+)"/.exec(root[1])?.[1] ?? null;
  const groups: FloorView["groups"] = [];
  const catRe = /<category\b[^>]*type="([^"]*)"[^>]*>([\s\S]*?)<\/category>/g;
  for (let m = catRe.exec(xml); m; m = catRe.exec(xml)) {
    const items: FloorView["groups"][number]["items"] = [];
    const itemRe = /<floor-item\b([^>]*)>([\s\S]*?)<\/floor-item>/g;
    for (let it = itemRe.exec(m[2]); it; it = itemRe.exec(m[2])) {
      if (/remove-date="[^"]+"/.test(it[1])) continue;
      const bill = decode(/<legis-num>([\s\S]*?)<\/legis-num>/.exec(it[2])?.[1] ?? "");
      const title = decode(/<floor-text>([\s\S]*?)<\/floor-text>/.exec(it[2])?.[1] ?? "");
      if (bill || title) items.push({ bill, title });
    }
    if (items.length) groups.push({ name: decode(m[1]), items });
  }
  return { week, updated: updated ? updated.slice(0, 19) : null, count: groups.reduce((s, g) => s + g.items.length, 0), groups };
}
