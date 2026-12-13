// Every request budget on one list (datafound stage A, defect D9: "Budgets: QUOTA_RULES (22 providers, enforced) vs
// KEYED_SOURCES (17, shown)"). Two systems count requests: api-quotas.ts judges each keyed source's tally against the
// provider's published limit (shown on the health page, enforces nothing), and ingest/quota.ts holds the site's own caps,
// taken BEFORE each request (enforced). Marketstack's units are one of the enforced caps. This joins them by provider
// so the Data status view can say, per provider, the key names looked for (never a value), the published limit, the
// site's own cap and what was used. Pure.
import type { QuotaLine } from "../api-quotas.ts";
import { KEYED_SOURCES } from "../api-quotas.ts";
import { QUOTA_RULES, type QuotaRule } from "../ingest/quota.ts";

/** Enforced-rule ids that are the same provider as a shown line under another id. */
const SAME_PROVIDER: Readonly<Record<string, string>> = { "coingecko-demo": "coingecko", "alpha-vantage-reader": "alpha-vantage" };

export type BudgetRow = {
  id: string;
  name: string;
  /** Env names looked for, never a value; empty for a keyless cap. */
  keyNames: readonly string[];
  keySet: boolean | null;
  /** The provider's published limit, in words. */
  published: string | null;
  /** The site's own caps, in words; null when the site keeps none (the reader paces itself or the provider publishes none). */
  siteCap: string | null;
  enforced: boolean;
  /** Plain line of what was used, from whichever count exists. */
  used: string;
  level: "green" | "amber";
};

export type CapCount = { id: string; win: string; used: number; cap: number };

const fmt = (n: number) => n.toLocaleString("en-US");

function capWords(rule: QuotaRule): string {
  const parts = [rule.perMinute != null ? `${fmt(rule.perMinute)} a minute` : null, rule.perDay != null ? `${fmt(rule.perDay)} a day` : null, rule.perMonth != null ? `${fmt(rule.perMonth)} a month` : null].filter(Boolean);
  return parts.join(", ");
}

/** One row per provider, enforced caps and shown lines joined. Sorted: amber first, then by name. */
export function budgetRows(lines: readonly QuotaLine[], counts: readonly CapCount[]): BudgetRow[] {
  const rows = new Map<string, BudgetRow>();
  for (const s of KEYED_SOURCES) {
    const line = lines.find((l) => l.id === s.id);
    rows.set(s.id, { id: s.id, name: s.name, keyNames: s.env, keySet: line?.keySet ?? null, published: s.basis, siteCap: null, enforced: false, used: line ? line.text.replace(`${s.name}: `, "") : "not counted yet", level: line?.level ?? "green" });
  }
  for (const rule of Object.values(QUOTA_RULES)) {
    const into = SAME_PROVIDER[rule.id] ?? rule.id;
    const mine = counts.filter((c) => c.id === rule.id);
    const usedWords = mine.length ? mine.map((c) => `${fmt(c.used)} of ${fmt(c.cap)} ${c.win === "day" ? "today (UTC)" : c.win === "month" ? "this month" : `this ${c.win}`}`).join(", ") : "none used this period";
    const share = Math.max(0, ...mine.map((c) => (c.cap > 0 ? c.used / c.cap : 0)));
    const label = rule.id === into ? "" : `${rule.name}: `;
    const existing = rows.get(into);
    if (existing) {
      existing.siteCap = [existing.siteCap, `${label}${capWords(rule)}`].filter(Boolean).join("; ");
      existing.enforced = true;
      existing.used = `${existing.used} Site cap: ${label}${usedWords}.`;
      if (share >= 0.8) existing.level = "amber";
    } else {
      rows.set(into, { id: into, name: rule.name, keyNames: [], keySet: null, published: rule.providerLimit != null ? `${fmt(rule.providerLimit)} (the provider's figure the cap is set under)` : null, siteCap: capWords(rule), enforced: true, used: `Site cap: ${usedWords}.`, level: share >= 0.8 ? "amber" : "green" });
    }
  }
  return [...rows.values()].sort((a, b) => (a.level === b.level ? a.name.localeCompare(b.name) : a.level === "amber" ? -1 : 1));
}
