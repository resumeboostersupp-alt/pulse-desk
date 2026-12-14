// FRED series for the repository's scripts, read through the deployed server (/api/jobs?macro=fred), which uses the
// official FRED API with its own key. fred.stlouisfed.org's CSV host is on the refused list (src/lib/ingest/refused-hosts.ts,
// scope "everywhere"), so no script asks it (dataaudit9 F1).
//
// Needs CRON_SECRET in the environment (the Actions secret of the same name). PULSE_SITE overrides the address.
export const PULSE_SITE = process.env.PULSE_SITE || "https://pulse-desk-kappa-two.vercel.app";

/** { series: { id: [{ d, v }] oldest first }, missing: [ids], takenAt }. Throws when the server cannot be asked. */
export async function fredViaSite(ids, { full = false } = {}) {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new Error("CRON_SECRET is not set: FRED series are read through the deployed server, never from the refused CSV host.");
  const out = { series: {}, missing: [], takenAt: null };
  // Small groups keep one call well inside the server's time limit.
  for (let i = 0; i < ids.length; i += full ? 3 : 10) {
    const group = ids.slice(i, i + (full ? 3 : 10));
    const res = await fetch(`${PULSE_SITE}/api/jobs?macro=fred&ids=${group.map(encodeURIComponent).join(",")}${full ? "&full=1" : ""}`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new Error(`the site answered ${res.status} for ${group.join(",")}`);
    const body = await res.json();
    Object.assign(out.series, body.series ?? {});
    out.missing.push(...(body.missing ?? []), ...(body.refused ?? []));
    out.takenAt = body.takenAt ?? out.takenAt;
  }
  return out;
}
