// Runs a piece of work with outside requests refused: any fetch() made inside it (by this process, in its async
// context) throws without sending anything. The daily health check calls each tab's loader inside this, so the check
// itself never sends a request a page view would not, and never one at all. Other requests the same server is
// handling at the same time are not touched: the refusal follows only the work's own async context.
//
// Limits: a module that kept its own reference to fetch before install() ran is not covered, so install() is called
// as early as the check starts, before any loader module is imported.
import { AsyncLocalStorage } from "node:async_hooks";

type Scope = { refused: number };
const scope = new AsyncLocalStorage<Scope>();
const g = globalThis as typeof globalThis & { __noOutsideInstalled__?: boolean };

export class OutsideRefused extends Error {
  constructor() {
    super("not sent: the daily check sends no outside request");
    this.name = "OutsideRefused";
  }
}

/** Wraps the global fetch once; outside a refusing scope it passes every call straight through. */
export function install(): void {
  if (g.__noOutsideInstalled__ || typeof globalThis.fetch !== "function") return;
  const before = globalThis.fetch;
  const original = before.bind(globalThis);
  const wrapped = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const s = scope.getStore();
    if (s) {
      s.refused++;
      return Promise.reject(new OutsideRefused());
    }
    return original(input, init);
  }) as typeof fetch;
  // The request meter marks the fetch it wrapped (net-meter.ts). This wrapper sits on top of it, so it carries the mark
  // on: without it the meter saw an unmarked fetch, wrapped it a second time, and that instance counted every
  // request twice from then on (graderfix 2026-12-09).
  const METER = Symbol.for("pulse-desk.net-meter");
  if ((before as unknown as Record<symbol, unknown>)[METER]) (wrapped as unknown as Record<symbol, unknown>)[METER] = true;
  globalThis.fetch = wrapped;
  g.__noOutsideInstalled__ = true;
}

/** The work's result (or its error) and how many outside requests it tried to make. */
export async function withoutOutside<T>(work: () => Promise<T>): Promise<{ ok: true; value: T; refused: number } | { ok: false; error: unknown; refused: number }> {
  install();
  const s: Scope = { refused: 0 };
  try {
    const value = await scope.run(s, work);
    return { ok: true, value, refused: s.refused };
  } catch (error) {
    return { ok: false, error, refused: s.refused };
  }
}
