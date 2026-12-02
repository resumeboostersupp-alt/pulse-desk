// The short list of outside figures shown on an events card: what official and market sources say about the
// card's question, each with its name, its figure and a page to open. Presentation only: nothing here is a
// forecast of this site's, and none of it moves a pick.
export type CardRead = { id: string; source: string; url: string; label: string; value: string; asOf: string };

type ReadLike = { id: string; source: string; url: string; label: string; value: string; asOf: string };

/** Up to `max` reads, one per source id and label, with a link a person can open. Order kept. */
export function cardReads(reads: ReadLike[], max = 4): CardRead[] {
  const seen = new Set<string>();
  const out: CardRead[] = [];
  for (const r of reads) {
    if (!r || typeof r.label !== "string" || typeof r.value !== "string" || !r.label.trim() || !r.value.trim()) continue;
    if (!/^https:\/\//.test(r.url ?? "")) continue;
    const key = `${r.id}|${r.label.trim().toLowerCase()}`;
    if (seen.has(key) || [...seen].filter((k) => k.startsWith(`${r.id}|`)).length >= 2) continue;
    seen.add(key);
    out.push({ id: r.id, source: r.source, url: r.url, label: r.label.trim().slice(0, 120), value: r.value.trim().slice(0, 80), asOf: r.asOf });
    if (out.length >= max) break;
  }
  return out;
}
