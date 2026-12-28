// src21 (2026-12-28, register 2026-12-28-src21-federal-register-source-amendment): Federal Register documents for the
// stored news, from the daily issue the GovInfo reader already downloads (govinfo.server.ts), in place of
// federalregister.gov, which showed a builder a bot check (owner stop, 2026-12-28). No new request: the same record,
// read once more for the two things the old source gave: documents that name a listed company, and rules of the market
// agencies. Same tagging, event and dating rules (news-pipeline.ts normalise). Pure.
import { parseFrMods, unescapeXml } from "../govinfo.ts";
import { GOVINFO_FR_SOURCE, MARKET_AGENCIES, normalise, type NameIndex, type NewsRow, type RawItem } from "../news-pipeline.ts";

/** Only an issue dated this recently becomes news, so switching it on brings in no backlog. */
export const FR_NEWS_DAYS = 2;
export const isFrNews = (issueDate: string, now: number): boolean => /^\d{4}-\d{2}-\d{2}$/.test(issueDate) && issueDate >= new Date(now - FR_NEWS_DAYS * 86_400_000).toISOString().slice(0, 10);

/** Each document's own summary, by document number (parseFrMods drops it to keep the GovInfo store small). */
function abstracts(xml: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of xml.split('<relatedItem type="constituent"').slice(1)) {
    const id = /<frDocNumber>([^<]+)<\/frDocNumber>/.exec(b)?.[1];
    const text = /<abstract>([^<]*)<\/abstract>/.exec(b)?.[1];
    if (id && text) out.set(unescapeXml(id), unescapeXml(text));
  }
  return out;
}

export function frNewsItems(xml: string, packageId: string): Array<RawItem & { keepAlways: boolean }> {
  const about = abstracts(xml);
  return parseFrMods(xml, packageId).map((d) => ({
    title: d.title,
    url: d.url,
    published: `${d.date}T12:00:00.000Z`,
    body: about.get(d.id) ?? "",
    feedTickers: [],
    keepAlways: (d.cls === "RULE" || d.cls === "PRORULE") && MARKET_AGENCIES.test(d.agencies.join(" ")),
  }));
}

/** The news rows of one issue: what the old source would have kept. */
export function frNewsRows(xml: string, packageId: string, index: NameIndex | null, now: number): NewsRow[] {
  return frNewsItems(xml, packageId).map((r) => normalise(r, GOVINFO_FR_SOURCE, index, now)).filter((r): r is NewsRow => r != null);
}
