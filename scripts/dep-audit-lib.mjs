// @ts-check
// The dependency audit's rules (enterprise1, 2026-12-19). CI fails on a known high or critical advisory in a package
// the site ships (npm audit, production dependencies), unless scripts/audit-allow.json excuses that advisory with a
// reason and an expiry day (at most 92 days out, so every excuse is weighed again). Pure.

export const FAIL_AT = new Set(["high", "critical"]);
export const MAX_ALLOW_DAYS = 92;
/**
 * weak5 (W6, 2026-12-24): an excuse this close to its end is warned about (never failed), so it is weighed again before
 * it lapses. All four excuses end on the same day (2027-03-19); unwarned, that day every branch's CI turns red at once,
 * as on 2026-12-22 when one new advisory turned main's and three builder branches' runs red (4 of the 13 CI reds of
 * 12-22/12-23).
 */
export const WARN_DAYS = 14;

/** GHSA-xxxx from an advisory URL. */
export const ghsaOf = (url) => /GHSA-[\w-]+/i.exec(String(url ?? ""))?.[0] ?? String(url ?? "");

/**
 * The advisories in `npm audit --json` output, one per advisory id and package.
 * @param {any} audit
 * @returns {Array<{ id: string, pkg: string, severity: string, title: string }>}
 */
export function advisoriesOf(audit) {
  const out = new Map();
  for (const [pkg, v] of Object.entries(audit?.vulnerabilities ?? {})) {
    for (const via of /** @type {any} */ (v)?.via ?? []) {
      if (!via || typeof via !== "object") continue;
      const id = ghsaOf(via.url);
      out.set(`${id}|${via.name ?? pkg}`, { id, pkg: via.name ?? pkg, severity: String(via.severity ?? "").toLowerCase(), title: String(via.title ?? "") });
    }
  }
  return [...out.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * @param {Array<{ id: string, pkg: string, severity: string, title: string }>} advisories
 * @param {Array<{ id: string, package: string, reason: string, until: string }>} allow
 * @param {string} today YYYY-MM-DD
 */
export function judgeAudit(advisories, allow, today) {
  const failing = [];
  const excused = [];
  const bad = [];
  const latest = new Date(Date.parse(`${today}T00:00:00Z`) + MAX_ALLOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const live = [];
  for (const a of allow ?? []) {
    if (!a?.id || !a?.package || !a?.reason || String(a.reason).length < 20 || !/^\d{4}-\d{2}-\d{2}$/.test(String(a?.until))) bad.push({ entry: a, why: "needs id, package, a reason of 20 characters or more and an until day" });
    else if (a.until < today) bad.push({ entry: a, why: `expired on ${a.until}: weigh it again` });
    else if (a.until > latest) bad.push({ entry: a, why: `until ${a.until} is more than ${MAX_ALLOW_DAYS} days out` });
    else live.push(a);
  }
  for (const adv of advisories) {
    if (!FAIL_AT.has(adv.severity)) continue;
    const a = live.find((x) => x.id === adv.id && x.package === adv.pkg);
    (a ? excused : failing).push({ ...adv, reason: a?.reason ?? null });
  }
  const used = new Set(excused.map((e) => `${e.id}|${e.pkg}`));
  const unused = live.filter((a) => !used.has(`${a.id}|${a.package}`));
  const warnFrom = new Date(Date.parse(`${today}T00:00:00Z`) + WARN_DAYS * 86_400_000).toISOString().slice(0, 10);
  const ending = live.filter((a) => a.until <= warnFrom).map((a) => ({ id: a.id, package: a.package, until: a.until }));
  return { ok: failing.length === 0 && bad.length === 0, failing, excused, bad, unused, ending };
}
