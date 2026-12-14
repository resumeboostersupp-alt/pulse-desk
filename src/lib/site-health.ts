// The site's health in one list (watch stage B, owner 2026-12-13: "Yes, queue both"): every item /api/health answers
// with, as green, amber or red, each with what to do in plain words. Read by the header's Health pill and by the
// health alert (scripts/health-alert.mjs, .github/workflows/health-alert.yml, every two hours), which fails, so GitHub
// emails the repository's owner, when any item is red or an item has been amber for more than a day.
// Pure: tested in site-health.test.ts.

export type HealthLevel = "green" | "amber" | "red";
export type HealthGroup = "site" | "jobs" | "bets" | "quality" | "live-check";
export type HealthItem = { id: string; group: HealthGroup; level: HealthLevel; text: string; todo: string };

/** An item amber this long fails the alert. */
export const AMBER_LIMIT_HOURS = 24;

const TODO: Record<string, string> = {
  collector: "The collector has stopped: look at the Watch workflow's last runs in GitHub Actions and the deployment on Vercel.",
  steps: "A collector step failed: the step and its error are on Track record › Collector.",
  "standing-refusals": "A source refused the site: Sources › Data status names it; leave it unless the owner clears it.",
  prices: "Prices have stopped arriving: look at the Watch workflow's last runs and the collector's price step.",
  scan: "The stock sessions are behind: look at the collector's scan step on Track record › Collector.",
  ranking: "The monthly ranking was not rebuilt: look at the collector's ranking step.",
  bets: "An exchange's list is not being read: look at the bets lane in the Watch workflow's last run.",
  database: "The database did not answer: look at the database's status and the Vercel deployment.",
  unreachable: "The site did not answer: open it; if it does not load, look at the Vercel deployment.",
};
const GROUP_TODO: Record<HealthGroup, string> = {
  site: "Sources › Data status and the Watch workflow's last run say more.",
  jobs: "A scheduled job has missed its run: open its workflow in GitHub Actions and read the last run's log.",
  bets: "See the exchange's tab, Record and proof sub-tab, for its status.",
  quality: "A data-quality cross-check found something: Sources › Data status lists it; usually a source is lagging.",
  "live-check": "Open the Live check workflow's last run: its report names each failing page; fix it, or add it to scripts/smoke-allowlist.json with a reason and an expiry day.",
};

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const arr = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.map(obj).filter((v): v is Record<string, unknown> => v !== null) : []);
const text = (x: unknown): string => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, 400) : "");
const asLevel = (x: unknown): HealthLevel | null => (x === "green" || x === "amber" || x === "red" ? x : null);

/**
 * Every item of an /api/health answer (the body is kept on a 503). No body at all is one red item. The yes-or-no
 * checks are red when not ok; the scheduled jobs' ages and the data-quality findings amber at worst; an exchange's
 * finding red when "broken" and amber when "watch"; the live check as it says (liveCheck block, live-check.ts).
 */
export function healthItems(body: unknown, httpStatus: number | null = null): HealthItem[] {
  const b = obj(body);
  if (!b || !Array.isArray(b.checks)) {
    return [{ id: "unreachable", group: "site", level: "red", text: `The site's health check gave no readable answer${httpStatus ? ` (HTTP ${httpStatus})` : ""}.`, todo: TODO.unreachable }];
  }
  const out: HealthItem[] = [];
  for (const c of arr(b.checks)) {
    const id = text(c.id) || "check";
    const base = id.startsWith("bets") ? "bets" : id;
    out.push({ id: `check:${id}`, group: "site", level: c.ok === false ? "red" : "green", text: text(c.text), todo: TODO[base] ?? GROUP_TODO.site });
  }
  for (const c of arr(obj(b.daily)?.checks)) {
    const level = asLevel(c.level) ?? (c.ok === false ? "amber" : "green");
    out.push({ id: `job:${text(c.id)}`, group: "jobs", level: level === "red" ? "amber" : level, text: text(c.text), todo: GROUP_TODO.jobs });
  }
  for (const f of arr(obj(b.bets)?.findings)) {
    const level: HealthLevel = f.level === "broken" ? "red" : f.level === "watch" ? "amber" : "green";
    out.push({ id: `bets:${text(f.id)}`, group: "bets", level, text: text(f.text), todo: GROUP_TODO.bets });
  }
  for (const f of arr(obj(b.quality)?.findings)) {
    const level = asLevel(f.level) ?? "amber";
    out.push({ id: `quality:${text(f.id)}`, group: "quality", level: level === "red" ? "amber" : level, text: text(f.text), todo: GROUP_TODO.quality });
  }
  const live = obj(b.liveCheck);
  if (live) out.push({ id: "live-check", group: "live-check", level: asLevel(live.level) ?? "amber", text: text(live.text), todo: GROUP_TODO["live-check"] });
  return out;
}

const RANK: Record<HealthLevel, number> = { green: 0, amber: 1, red: 2 };
/** The worst level among the items (green when there are none). */
export function worstLevel(items: readonly { level: HealthLevel }[]): HealthLevel {
  return items.reduce<HealthLevel>((w, i) => (RANK[i.level] > RANK[w] ? i.level : w), "green");
}

/** When each item not green first turned so, carried from the last run: green items are forgotten. */
export function nextSince(prev: unknown, items: readonly HealthItem[], nowIso: string): Record<string, string> {
  const p = obj(prev) ?? {};
  const out: Record<string, string> = {};
  for (const i of items) {
    if (i.level === "green") continue;
    const was = p[i.id];
    out[i.id] = typeof was === "string" && Number.isFinite(Date.parse(was)) && Date.parse(was) <= Date.parse(nowIso) ? was : nowIso;
  }
  return out;
}

export type Ack = { id: string; reason: string; expires: string };
/** Acknowledged amber items (scripts/health-alert-ack.json): an id, a reason and an expiry day. Red is never acknowledged. */
export function parseAcks(raw: unknown, today: string): { active: Ack[]; expired: Ack[]; bad: unknown[] } {
  const list = Array.isArray(raw) ? raw : Array.isArray(obj(raw)?.items) ? (obj(raw)!.items as unknown[]) : [];
  const active: Ack[] = [];
  const expired: Ack[] = [];
  const bad: unknown[] = [];
  for (const e of list) {
    const o = obj(e);
    if (!o || typeof o.id !== "string" || !o.id || typeof o.reason !== "string" || o.reason.trim().length < 8 || typeof o.expires !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.expires)) {
      bad.push(e);
      continue;
    }
    const a = { id: o.id, reason: o.reason, expires: o.expires };
    (a.expires < today ? expired : active).push(a);
  }
  return { active, expired, bad };
}

export type AlertRow = HealthItem & { since: string | null; hours: number | null; ack?: Ack };
export type AlertVerdict = { fail: boolean; failing: AlertRow[]; waiting: AlertRow[]; acknowledged: AlertRow[]; level: HealthLevel };

/**
 * The alert's verdict: fail on any red item, and on any amber item older than AMBER_LIMIT_HOURS that no active
 * acknowledgement covers. Amber items younger than that are listed as waiting.
 */
export function judgeAlert(items: readonly HealthItem[], since: Readonly<Record<string, string>>, nowMs: number, acks: readonly Ack[] = []): AlertVerdict {
  const failing: AlertRow[] = [];
  const waiting: AlertRow[] = [];
  const acknowledged: AlertRow[] = [];
  for (const i of items) {
    if (i.level === "green") continue;
    const s = since[i.id] ?? null;
    const hours = s ? Math.max(0, (nowMs - Date.parse(s)) / 3_600_000) : null;
    const row: AlertRow = { ...i, since: s, hours };
    if (i.level === "red") failing.push(row);
    else if (hours != null && hours > AMBER_LIMIT_HOURS) {
      const ack = acks.find((a) => a.id === i.id);
      if (ack) acknowledged.push({ ...row, ack });
      else failing.push(row);
    } else waiting.push(row);
  }
  return { fail: failing.length > 0, failing, waiting, acknowledged, level: worstLevel(items) };
}

const span = (h: number | null) => (h == null ? "just now" : h < 1 ? "under an hour" : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);

/** The run's summary in plain words: each failing item, how long, and what to do. */
export function alertMarkdown(v: AlertVerdict, at: string): string {
  const lines: string[] = [];
  lines.push(`# Site health: ${v.fail ? "NEEDS A PERSON" : v.level === "amber" ? "amber, not yet a day" : "all green"}`, "", `Checked ${at}.`);
  const block = (title: string, rows: AlertRow[], extra?: (r: AlertRow) => string) => {
    if (!rows.length) return;
    lines.push("", `## ${title} (${rows.length})`, "");
    for (const r of rows) lines.push(`- **${r.level.toUpperCase()}** for ${span(r.hours)} (\`${r.id}\`): ${r.text || r.id} What to do: ${r.todo}${extra ? ` ${extra(r)}` : ""}`);
  };
  block("Failing", v.failing);
  block(`Amber for less than ${AMBER_LIMIT_HOURS} hours`, v.waiting);
  block("Amber past the limit but acknowledged", v.acknowledged, (r) => (r.ack ? `Acknowledged until ${r.ack.expires}: ${r.ack.reason}` : ""));
  if (!v.failing.length && !v.waiting.length && !v.acknowledged.length) lines.push("", "Every item is green.");
  return lines.join("\n") + "\n";
}
