/**
 * The request tally (src/lib/net-meter.ts, apiaudit 2026-12-08): wraps the server's global fetch once, before any
 * page, server function or /api route of this instance runs, so every request to an outside host is counted.
 * Counting only; it never changes a request or a response, and it touches no database.
 */
import { installNetMeter } from "../../src/lib/net-meter";

export default function netMeterMiddleware(_event: unknown, next: () => unknown | Promise<unknown>): unknown | Promise<unknown> {
  installNetMeter();
  return next();
}
