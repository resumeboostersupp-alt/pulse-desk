// earn13: the few sentences of a whole report that name another listed company, picked before the report's text is thrown away. Pure. Kept
// beside everything else and shown nowhere until their own test (register 2026-12-31-earn13-who-names-whom, part two; from 2027-04-15).
import { splitSentences } from "../filings/define.ts";
import { tieWith } from "./name-ties.ts";
import { namedIn, othersIn, tiesIn, type NameList } from "./who-names.ts";

export const CLIP = 400, MOST = Object.freeze({ K: 5, Q: 2 }), MOST_NAMES = 12;
export type ReportKind = keyof typeof MOST;
/** The first company the sentence names, as it is written there; every company it names; the sentence, cut around the name. */
export type NamedSentence = [name: string, symbols: string[], text: string];
export type NamesRow = { accession: string; cik: string; form: string; filed: string; /** how many sentences of the report name one */ found: number; said: NamedSentence[] };
export const kindOf = (form: string): ReportKind => (/^10-K/.test(form) ? "K" : "Q");

/** At most CLIP characters that hold the name: the start of the sentence, or what stands around the name. */
export function cutAround(sentence: string, at: number, length: number): string {
  const s = sentence.trimEnd();
  if (s.length <= CLIP || at + length <= CLIP - 60) return s.slice(0, CLIP);
  const from = Math.max(0, Math.min(at - Math.floor((CLIP - length) / 2), s.length - CLIP + 2)), space = s.indexOf(" ", from), start = space > 0 && space < at ? space + 1 : from;
  return `… ${s.slice(start, start + CLIP - 2)}`;
}
/** A person's earlier work and who holds shares name many companies and say no tie. */
const ASIDE = /\b(?:Mr|Ms|Mrs|Dr)\. [A-Z]|\b(?:served as|serves as|director of|board of directors of|prior to joining|worked (?:at|for)|beneficially own\w*|credit ratings?)\b/;

/** First one sentence of each tie the finder reads, then those beside a word for a tie, then the rest; in the report's own order. */
export function pickNames(text: string, list: NameList, self: string, form: string): Pick<NamesRow, "found" | "said"> {
  const had = new Set<string>(), all: Array<{ rank: number; place: number; tie: string; row: NamedSentence }> = [], ties = new Map<string, number>(); let found = 0;
  for (const s of splitSentences(text)) {
    const first = namedIn(s, list, self).filter((n) => n.sure);
    if (!first[0] || ASIDE.test(s)) continue;
    const cut = cutAround(s, first[0].at, first[0].name.length), names = first.map((n) => n.symbol).slice(0, MOST_NAMES), words = tiesIn(cut);
    if (!words.length && othersIn(s).length) continue;
    found++;
    const tie = tieWith(cut, first[0].name).tie ?? "", key = `${[...names].sort().join()}|${tie || words.join()}`;
    if (had.has(key)) continue;
    had.add(key);
    const nth = tie ? (ties.get(tie) ?? 0) : 0; if (tie) ties.set(tie, nth + 1);
    all.push({ rank: tie ? Math.min(nth, 1) : words.length ? 2 : 3, place: all.length, tie, row: [first[0].name, names, cut] });
  }
  return { found, said: all.sort((a, b) => a.rank - b.rank || a.place - b.place).slice(0, MOST[kindOf(form)]).map((x) => x.row) };
}
/** Rows as the store keeps them; anything malformed is dropped. */
export function cleanNames(rows: readonly unknown[]): NamesRow[] {
  return rows.flatMap((raw) => {
    const x = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof NamesRow, unknown>>, accession = String(x.accession ?? ""), cik = String(x.cik ?? ""), form = String(x.form ?? ""), filed = String(x.filed ?? ""), found = Number(x.found);
    if (!/^\d{10}-\d{2}-\d{6}$/.test(accession) || !/^\d{1,10}$/.test(cik) || !/^10-[KQ]/.test(form) || !/^\d{4}-\d{2}-\d{2}$/.test(filed) || !Number.isInteger(found) || found < 1 || !Array.isArray(x.said)) return [];
    const said = (x.said as unknown[]).flatMap((v): NamedSentence[] => {
      if (!Array.isArray(v) || typeof v[0] !== "string" || !Array.isArray(v[1]) || typeof v[2] !== "string") return [];
      const name = v[0].slice(0, 80), symbols = (v[1] as unknown[]).filter((t): t is string => typeof t === "string" && /^[A-Z0-9.]{1,10}$/.test(t)).slice(0, MOST_NAMES), text = v[2].slice(0, CLIP);
      return name && symbols.length && text.includes(name) ? [[name, symbols, text]] : [];
    }).slice(0, MOST[kindOf(form)]);
    return said.length ? [{ accession, cik: String(Number(cik)), form: form.slice(0, 12), filed, found, said }] : [];
  });
}
