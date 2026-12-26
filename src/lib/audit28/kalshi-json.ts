// audit28 (G2, G4): the collector's own Kalshi request (ledger.server.ts getJson), used by the crowd grader ("grade
// crowd", every crowd row's settlement) and, since bp4, by the btc15 writer's one quote request a write ("btc quote").
// Before this file the collector took its turn in the shared pacer without naming itself and, on a refusal, paused the
// host for the fixed cooling-off time without counting the refusal: the health page's refusedByPath and refusedDay
// never held a grading or btc refusal, Kalshi's own Retry-After was ignored, and dayByCaller could not say how many
// quote requests the btc writer made (bp4's registered "one request per write"). Now the request is counted and its
// refusal written down the way every other Kalshi path does (bets-guard noteRefused: the host's pause, the wait Kalshi
// asks for, the shape and the caller). Same queue, same wait, same timeout, same answer. Not advice.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { hostTurn, hostOf, noteRefused, refusedSince } from "../bets-guard.ts";
import type { Caller, Share } from "../exchange-pacer.ts";

const UA = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
/** The longest a collector request waits for its turn in the shared queue (unchanged from ledger.server.ts). */
export const KALSHI_TURN_WAIT_MS = 8000;

/** One JSON request to Kalshi from the collector. Throws on a pause, a full queue, a refusal or any other non-2xx. */
export async function kalshiJson(url: string, ms = 15000, share: Extract<Share, "grading" | "other"> = "other", caller?: Caller): Promise<unknown> {
  if (refusedSince(hostOf(url)) != null) throw new Error("Upstream cooling off after a refusal");
  if (!(await hostTurn(url, KALSHI_TURN_WAIT_MS, share, caller))) throw new Error("Upstream queue is full");
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  // A 429 or 403: the host paused for what Kalshi asks in Retry-After (else the cooling-off time), counted by shape and caller.
  noteRefused(url, res.status, res.headers.get("retry-after"), share, Date.now(), caller);
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`Upstream ${res.status}`);
  }
  return res.json();
}
