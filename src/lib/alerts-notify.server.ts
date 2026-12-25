// Optional e-mail digest of today's alert events for a fixed list of symbols. OFF BY DEFAULT: it does nothing unless
// the owner sets every one of these in the host's environment (see docs/alerts.md):
//   RESEND_API_KEY   a Resend API key (https://resend.com), the only host this file would ever contact;
//   ALERT_EMAIL      where the digest goes;
//   ALERT_FROM       the sender, on a domain verified with Resend;
//   ALERT_SYMBOLS    the symbols to watch, comma separated (the browser's watchlist lives in the browser only).
// Each event is mailed once (kv "alerts-sent" keeps the day's sent ids). A refusal stops mail for the day; nothing is
// retried and no other host or client is tried. No account or key is ever created here.
import type { Sql } from "./db.ts";
import type { AlertEvent } from "./board.ts";

export const SENT_KEY = "alerts-sent";
export const MAIL_HOST = "api.resend.com";
const MAX_LINES = 50;

export type MailEnv = { key: string; to: string; from: string; symbols: string[] };

/** The mail settings, or null when any is missing (the default: mail is off). */
export function mailEnv(env: Record<string, string | undefined> = process.env): MailEnv | null {
  const key = env.RESEND_API_KEY?.trim();
  const to = env.ALERT_EMAIL?.trim();
  const from = env.ALERT_FROM?.trim();
  const symbols = (env.ALERT_SYMBOLS ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  return key && to && from && symbols.length ? { key, to, from, symbols } : null;
}

/** The events to mail now: on the list, not sent before today. */
export function toMail(events: readonly AlertEvent[], symbols: readonly string[], sent: ReadonlySet<string>): AlertEvent[] {
  const w = new Set(symbols.map((s) => s.toUpperCase()));
  return events.filter((e) => w.has(e.symbol) && !sent.has(e.id));
}

export function digestText(events: readonly AlertEvent[]): string {
  const lines = events.slice(0, MAX_LINES).map((e) => `- ${e.title}. ${e.body}`);
  const more = events.length > MAX_LINES ? [`… and ${events.length - MAX_LINES} more on the site's Today's board tab.`] : [];
  return [...lines, ...more, "", "Pulse Desk. Only signals that passed a test are on the board; a pass on history is not a promise. Not advice; no orders are placed."].join("\n");
}

type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ status: number }>;

export async function notifyAlerts(sql: Sql, store: { day: string; events: AlertEvent[] }, env: Record<string, string | undefined> = process.env, fetcher: Fetcher = fetch as unknown as Fetcher): Promise<string> {
  const cfg = mailEnv(env);
  if (!cfg) return "";
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SENT_KEY}`;
  const kept = row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { day?: string; ids?: string[]; refused?: number }) : null;
  // e2e3: the board's day moved from the UTC date to New York's; on the evening of that change the kept day is a day
  // AHEAD of the store's, and its mailed ids still count, so nothing is mailed twice.
  const sameDay = kept?.day != null && (kept.day === store.day || kept.day > store.day);
  const today = sameDay ? kept! : { day: store.day, ids: [] as string[] };
  if (sameDay && kept!.refused) return "alert mail paused today (refused)";
  const fresh = toMail(store.events, cfg.symbols, new Set(today.ids ?? []));
  if (!fresh.length) return "no new alert mail";
  const res = await fetcher(`https://${MAIL_HOST}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: cfg.from, to: [cfg.to], subject: `Pulse Desk: ${fresh.length} alert${fresh.length === 1 ? "" : "s"} for your symbols`, text: digestText(fresh) }),
    signal: AbortSignal.timeout(8000),
  });
  const ok = res.status >= 200 && res.status < 300;
  const value = ok ? { day: store.day, ids: [...(today.ids ?? []), ...fresh.map((e) => e.id)] } : { day: store.day, ids: today.ids ?? [], refused: res.status };
  await sql`insert into kv (key, value, at) values (${SENT_KEY}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return ok ? `alert mail sent (${fresh.length})` : `alert mail refused (${res.status}); paused for the day`;
}
