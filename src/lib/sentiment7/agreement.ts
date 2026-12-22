// sentiment7 item 2 (register 2026-12-22-sentiment7-no-lean-and-v3 rule 6): does the media score agree with the other
// readings the page already shows? Each reading is named with its own value and called AGREES or DISAGREES with the
// media score; nothing is averaged. Pure and client-safe. Display only: no record or test reads it.
import type { ExpertPart } from "../sentiment-core/aggregate.ts";
import type { S3View } from "../sentiment3.ts";
import { viewEvidence } from "../sentiment5/score.ts";

export type AgreeVerdict = "agrees" | "disagrees" | "no clear lean" | "not read";
export type AgreeRow = { key: string; label: string; /** -100..+100, or null when the reading is missing or stale. */ value: number | null; verdict: AgreeVerdict };
export type Agreement = { compared: boolean; media: number | null; rows: AgreeRow[]; agree: number; disagree: number; line: string };

/** A reading leans when it is 20 or more either way (the blend's and the boards' own line). */
export const AGREE_LEAN = 20;

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const named = (rows: readonly AgreeRow[]) => rows.map((r) => (r.value == null ? lower(r.label) : `${lower(r.label)} (${signed(r.value)})`)).join(", ");
const valueOf = (p: ExpertPart): number | null => (p.value == null || p.stale || !Number.isFinite(p.value) ? null : Math.round(Math.max(-1, Math.min(1, p.value)) * 100));

/**
 * The media score against every other reading. `shown`: the page shows the media tone (the no-lean rule, the stance
 * gate and the stale guard all pass); `why`: the sentence said when it does not.
 */
export function agreementOf(media: number | null, parts: readonly ExpertPart[], shown: boolean, why: string): Agreement {
  const compared = shown && media != null && Math.abs(media) >= AGREE_LEAN;
  const rows: AgreeRow[] = parts.map((p) => {
    const value = valueOf(p);
    const verdict: AgreeVerdict = value == null ? "not read" : Math.abs(value) < AGREE_LEAN || !compared ? "no clear lean" : Math.sign(value) === Math.sign(media!) ? "agrees" : "disagrees";
    return { key: p.key, label: p.label, value, verdict };
  });
  const live = rows.filter((r) => r.value != null);
  const own = live.length ? ` The other readings, each on its own: ${named(live)}.` : "";
  if (!shown || media == null) return { compared: false, media: null, rows, agree: 0, disagree: 0, line: `Not compared: ${why}.${own}` };
  if (!compared) return { compared: false, media, rows, agree: 0, disagree: 0, line: `The media score is mixed (${signed(media)}), so no reading is called agreeing or disagreeing.${own}` };
  const by = (v: AgreeVerdict) => rows.filter((r) => r.verdict === v);
  const out = [`Media lean ${media > 0 ? "positive" : "negative"} (${signed(media)}).`];
  if (by("agrees").length) out.push(`Agree: ${named(by("agrees"))}.`);
  if (by("disagrees").length) out.push(`Disagree: ${named(by("disagrees"))}.`);
  if (by("no clear lean").length) out.push(`No clear lean: ${named(by("no clear lean"))}.`);
  if (by("not read").length) out.push(`Not read: ${named(by("not read"))}.`);
  if (!by("agrees").length && !by("disagrees").length) out.push("No other reading leans either way.");
  return { compared: true, media, rows, agree: by("agrees").length, disagree: by("disagrees").length, line: out.join(" ") };
}

/** A market page's agreement line, from its stored view: the expert readings and any crowd price with a value. */
export function agreementForView(view: Pick<S3View, "kind" | "cls" | "at" | "media" | "experts"> & { tracks?: S3View["tracks"] }): Agreement {
  const m = view.media;
  const ev = viewEvidence(view, !!view.tracks);
  const stale = ev.n > 0 && ev.fresh.stale;
  const shown = m.gate.shown && m.score.score != null && !stale;
  const why = m.tone && !m.tone.shown ? m.tone.why : !m.gate.shown ? `the media lean is not worded for this kind of asset (${m.gate.why})` : m.score.score == null ? "the media side has too few counted stories to score" : "the media score is stale (its newest counted story is past the limit)";
  return agreementOf(m.score.score, [...view.experts.blend.parts, ...m.crowd.filter((c) => c.value != null)], shown, why);
}
