// kpm182: why a request by name to Kalshi brought nothing: we never sent it, Kalshi said no, or no answer came. Told from the words that
// kalshi() in odds.functions.ts throws; why-failed.test.ts holds the two together. Pure.
export const WHY_FAILED = ["our own pause, nothing sent", "our own line full, nothing sent", "Kalshi refused", "Kalshi gave an error", "no answer in time", "other"] as const;
export type WhyFailed = (typeof WHY_FAILED)[number];
/** `paused`: a pause is running on this server now. The line also turns a request away when it finds a pause another server began. */
export function whyFailed(error: unknown, paused: boolean): WhyFailed {
  const said = error instanceof Error ? error.message : String(error), name = error instanceof Error ? error.name : "", status = Number(/^Kalshi (\d{3})$/.exec(said)?.[1] ?? NaN);
  if (/cooling off after a refusal/.test(said)) return "our own pause, nothing sent";
  if (/queue is full/.test(said)) return paused ? "our own pause, nothing sent" : "our own line full, nothing sent";
  if ([403, 418, 429, 451].includes(status)) return "Kalshi refused";
  if (Number.isFinite(status)) return "Kalshi gave an error";
  return name === "TimeoutError" || name === "AbortError" || /timed? ?out|fetch failed|network/i.test(said) ? "no answer in time" : "other";
}
