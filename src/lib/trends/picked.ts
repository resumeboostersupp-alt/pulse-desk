// earn12, part two of register 2026-12-31-earn12-weak-controls-ws2: the first sentence of a whole report that states doubt about going on
// (ws3) or a weakness in controls (ws4). It stands beside the registered events of 2026-12-14, which keep the first sentence that only
// holds the words, and changes nothing of them. Pure. Shown nowhere until its own test (from 2027-04-15).
import { splitSentences } from "../filings/define.ts";
import { statesDoubt } from "./sign-words3.ts";
import { statesWeakness } from "./sign-words4.ts";

export type Picked = { gc: string | null; mw: string | null };
export type PickedRow = Picked & { accession: string; cik: string; form: string; filed: string };
export const CLIP = 400;

/** The finders read what is kept: the sentence as it is cut, so a reader sees the same words. */
export function pickSaid(text: string): Picked {
  let gc: string | null = null, mw: string | null = null;
  for (const s of splitSentences(text)) {
    if (gc && mw) break;
    const cut = s.slice(0, CLIP);
    if (!gc && /substantial doubt/i.test(cut) && statesDoubt(cut)) gc = cut;
    if (!mw && /material weakness/i.test(cut) && statesWeakness(cut)) mw = cut;
  }
  return { gc, mw };
}
const clip = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.slice(0, CLIP) : null);
/** Rows as the store keeps them; anything malformed is dropped. */
export function cleanPicked(rows: readonly unknown[]): PickedRow[] {
  return rows.flatMap((raw) => {
    const x = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof PickedRow, unknown>>, accession = String(x.accession ?? ""), cik = String(x.cik ?? ""), form = String(x.form ?? ""), filed = String(x.filed ?? "");
    return /^\d{10}-\d{2}-\d{6}$/.test(accession) && /^\d{1,10}$/.test(cik) && /^10-[KQ]/.test(form) && /^\d{4}-\d{2}-\d{2}$/.test(filed) ? [{ accession, cik: String(Number(cik)), form: form.slice(0, 12), filed, gc: clip(x.gc), mw: clip(x.mw) }] : [];
  });
}
