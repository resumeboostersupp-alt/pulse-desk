// weak48 (register 2026-12-29-weak48-weather-forward-short-wait-amendment): how long the forward weather log stays off
// api.weather.gov after a refusal. Pure. Every other hold the log's record names keeps the entry's own rule: until a
// person clears it.
import { readHold } from "../audit17/weather-forward-clear.ts";

export const SHORT_WAIT_HOST = "api.weather.gov";
/** The amendment's registration: a refusal recorded before it is not let go by it. */
export const SHORT_WAIT_FROM = Date.parse("2026-12-29T21:46Z");
const HOUR = 3_600_000;

/** The record's line for a refusal at `now`. `gateUntil`: when the site-wide wait ends (ingest/stored-pauses.ts). */
export function refusalLine(host: string, status: number, bot: boolean, gateUntil: number | null, now: number): string {
  const line = `${new Date(now).toISOString()} status ${status}`;
  if (bot) return `${line} bot check`;
  if (host !== SHORT_WAIT_HOST || (status !== 403 && status !== 429)) return line;
  const least = status === 403 ? now + HOUR : 0;
  return `${line} until ${new Date(Math.max(least, gateUntil ?? now + HOUR)).toISOString()}`;
}

/** Whether a recorded refusal's wait has run out, by the amendment. A line with no "until" never does. */
export function waitOver(host: string, line: string, now: number, gateHeld: boolean): boolean {
  const { since, status } = readHold(host, line);
  const until = Date.parse(/ until (\S+)$/.exec(line)?.[1] ?? "");
  return host === SHORT_WAIT_HOST && !gateHeld && (status === 403 || status === 429) && since != null && Date.parse(since) >= SHORT_WAIT_FROM && Number.isFinite(until) && now >= until;
}
