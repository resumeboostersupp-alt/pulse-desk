// Who asks /api/health (pipeline3, 2026-12-20: about 23 calls a minute and nobody could say whose). Pure parts: the
// kind of caller from the request headers alone, and the hour. Counts only (migration 0286 health_callers): no
// address, no browser id, no user-agent text is kept, only one of a few words.
export type CallerKind = "site page" | "github job" | "robot" | "command line" | "other browser" | "unknown";
export type AnswerKind = "chip" | "plain" | "detail";

const ROBOT = /bot\b|bot\/|crawl|spider|slurp|bingpreview|facebookexternalhit|headless|lighthouse|pingdom|uptime|monitor|statuscake|datadog|newrelic|checkly/i;

export function callerKind(headers: { get(name: string): string | null }): CallerKind {
  const ua = headers.get("user-agent") ?? "";
  if (/github-actions|GitHub-Hookshot/i.test(ua)) return "github job";
  if (ROBOT.test(ua)) return "robot";
  if (/^(curl|wget|python-requests|python-urllib|node-fetch|undici|axios|go-http-client|okhttp|java\/)/i.test(ua) || /\bnode\b/i.test(ua) && !/mozilla/i.test(ua)) return "command line";
  const site = headers.get("sec-fetch-site");
  if (/mozilla/i.test(ua)) return site === "same-origin" ? "site page" : "other browser";
  return ua ? "unknown" : "unknown";
}

export function answerKind(url: URL): AnswerKind {
  return url.searchParams.get("chip") === "1" ? "chip" : url.searchParams.get("detail") === "1" ? "detail" : "plain";
}

export const hourOf = (ms: number): string => new Date(Math.floor(ms / 3_600_000) * 3_600_000).toISOString();
