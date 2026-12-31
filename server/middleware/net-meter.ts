/**
 * The request tally (src/lib/net-meter.ts, apiaudit 2026-12-08): wraps the server's global fetch once, before any
 * page, server function or /api route of this instance runs, so every request to an outside host is counted.
 * Counting only; it never changes a request or a response, and it touches no database.
 *
 * infra-b (2026-12-14): the route being answered is kept for the length of the request (AsyncLocalStorage, as
 * no-outside.ts and fetch-memo.ts already do), so each outside request is also counted under its caller
 * (net-meter.ts callerOf: "tick", "jobs:universe=run", "page fn …").
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { callerName } from "../../src/lib/kpm175/check";
import { callerOf, installNetMeter, setCallerSource } from "../../src/lib/net-meter";

const route = new AsyncLocalStorage<string>();
setCallerSource(() => route.getStore() ?? null);

export default function netMeterMiddleware(event: { req?: Request } | undefined, next: () => unknown | Promise<unknown>): unknown | Promise<unknown> {
  installNetMeter();
  let caller = "page";
  try {
    // kpm175: a page load of our own live check is counted apart from a visitor's.
    caller = callerName(callerOf(event?.req?.url ?? ""), event?.req?.headers?.get("cookie"));
  } catch {
    /* counted as a page */
  }
  return route.run(caller, next);
}
