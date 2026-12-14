// The part of a headline that is about THIS asset (media6, 2026-12-14; register 2026-12-14-media6-scorer). Pure.
//
// "Nvidia rises while AMD falls" says something good about Nvidia and something bad about AMD; read whole, it is mixed
// for both. The headline is split at the joints where a second subject usually starts (';', ' while ', ' whereas ',
// ', but ', ' but ', ' as ', ' after ', ' - ', ' | ', ' vs '), and the parts kept are those that name the asset and
// those that name no other company. When no part, or every part, names the asset, the whole headline is kept: the
// targeting only ever REMOVES a part that is about someone else. The rule is frozen by the register entry; a change is
// a new TARGET_VERSION and a new entry.
import { COINS, COMPANY_ALIASES, tidy, type EntityProfile } from "../sentiment-core/index.ts";

export const TARGET_VERSION = 1;

const JOINTS = /;\s*|\s+while\s+|\s+whereas\s+|,\s+but\s+|\s+but\s+|\s+as\s+|\s+after\s+|\s+-\s+|\s+\|\s+|\s+vs\.?\s+|\s+versus\s+/i;

/** Every other company's or coin's name the site knows, as one matcher per name (built once). */
const OTHER_NAMES: ReadonlyArray<{ owner: string; re: RegExp }> = (() => {
  const out: Array<{ owner: string; re: RegExp }> = [];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const [sym, names] of Object.entries(COMPANY_ALIASES)) for (const n of names) out.push({ owner: sym, re: new RegExp(`(?<![A-Za-z0-9])${esc(n)}(?:'s)?(?![A-Za-z0-9])`, /^[A-Z0-9&.]{1,4}$/.test(n) ? "" : "i") });
  for (const [code, [name]] of Object.entries(COINS)) out.push({ owner: code, re: new RegExp(`(?<![A-Za-z0-9])${esc(name)}(?![A-Za-z0-9])`, "i") });
  return out;
})();

/** A company named by its listing ("(AMD)", "$AMD", "NASDAQ: AMD") or by a legal ending ("Acme Corp", "Beta Inc."). */
const LISTING = /\((?:(?:NASDAQ|Nasdaq|NYSE|NYSE American|AMEX|OTC|OTCQB|OTCQX|TSX)\s*:\s*)?[A-Z][A-Z0-9.]{0,5}\)|\$[A-Z][A-Z0-9.]{0,5}\b|\b(?:NASDAQ|NYSE|AMEX|OTC|TSX)\s*:\s*[A-Z][A-Z0-9.]{0,5}\b|\b[A-Z][A-Za-z0-9&.-]+(?: [A-Z][A-Za-z0-9&.-]+)? (?:Inc|Corp|Corporation|Ltd|plc|Holdings|Group|Co)\b\.?/;

export type Targeted = { text: string; targeted: boolean; parts: string[]; kept: string[] };

const names = (part: string, e: EntityProfile): boolean => e.res.some((re) => re.test(e.not ? part.replace(new RegExp(e.not.source, `${e.not.flags.replace("g", "")}g`), " ") : part));

/** Whether a part names a company or coin other than the asset itself. */
export function namesOther(part: string, e: EntityProfile): boolean {
  const self = e.id.toUpperCase();
  for (const o of OTHER_NAMES) if (o.owner !== self && o.re.test(part) && !e.res.some((re) => re.test(o.re.exec(part)?.[0] ?? ""))) return true;
  const m = LISTING.exec(part);
  return !!m && !e.res.some((re) => re.test(m[0]));
}

/** The headline cut down to the parts about the asset (see the header). Case is kept. */
export function targetText(title: string, e: EntityProfile): Targeted {
  const whole = tidy(title);
  const parts = whole.split(JOINTS).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return { text: whole, targeted: false, parts, kept: parts };
  const own = parts.map((p) => names(p, e));
  if (!own.some(Boolean) || own.every(Boolean)) return { text: whole, targeted: false, parts, kept: parts };
  const kept = parts.filter((p, i) => own[i] || !namesOther(p, e));
  if (kept.length === parts.length) return { text: whole, targeted: false, parts, kept };
  return { text: kept.join("; "), targeted: true, parts, kept };
}
