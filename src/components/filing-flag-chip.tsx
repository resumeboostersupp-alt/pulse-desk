import { useEffect, useState } from "react";
import { Pill } from "@/components/ui/pill";
import { loadFilingFlags } from "@/lib/filings/filings.functions";

type Flag = { arm: string; label: string; filed: string };

// One store read for every row on screen: rows ask within the same 60 ms and share the answer (kept for the visit).
const known = new Map<string, Flag[]>();
let waiting = new Map<string, Array<(f: Flag[]) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

function ask(symbol: string): Promise<Flag[]> {
  const s = symbol.toUpperCase();
  const have = known.get(s);
  if (have) return Promise.resolve(have);
  return new Promise((resolve) => {
    waiting.set(s, [...(waiting.get(s) ?? []), resolve]);
    if (timer) return;
    timer = setTimeout(async () => {
      const batch = waiting;
      waiting = new Map();
      timer = null;
      let got: Record<string, Flag[]> = {};
      try {
        got = await loadFilingFlags({ data: { symbols: [...batch.keys()] } });
      } catch {
        got = {};
      }
      for (const [sym, fns] of batch) {
        const flags = got[sym] ?? [];
        known.set(sym, flags);
        for (const fn of fns) fn(flags);
      }
    }, 60);
  });
}

const SHORT: Record<string, string> = { GC_NEW: "Going-concern doubt", MW_NEW: "Material weakness", RESTATE: "Restatement notice", LATE: "Late filing", AUD_RESIGN: "Auditor resigned" };
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * A row's filing warning (filings, 2026-12-14): the newest registered warning filed in the last 365 days, as a fact with
 * its "untested" mark (register 2026-12-14-filings-b1-event-flags); nothing when there is none.
 */
export function FilingFlagChip({ symbol }: { symbol: string }) {
  const [flags, setFlags] = useState<Flag[] | null>(() => known.get(symbol.toUpperCase()) ?? null);
  useEffect(() => {
    let alive = true;
    ask(symbol).then((f) => alive && setFlags(f));
    return () => {
      alive = false;
    };
  }, [symbol]);
  const top = flags?.[0];
  if (!top) return null;
  const more = (flags?.length ?? 1) - 1;
  return (
    <span className="ml-1 inline-block align-middle">
      <Pill tone="down" dot title={`From the company's SEC filings: ${flags!.map((f) => `${f.label} (${f.filed})`).join("; ")}. Untested: written down as a test before any result, not judged yet.`}>
        {SHORT[top.arm] ?? top.label} · {day(top.filed)}
        {more > 0 ? ` +${more}` : ""} · untested
      </Pill>
    </span>
  );
}
