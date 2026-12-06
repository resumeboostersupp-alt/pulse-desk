// The Live tab's second-round store read, shared by the top blocks: once on open and every five minutes after (never
// faster: the rule for anything that reads Postgres), plus the symbols those blocks need streamed.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadLiveNowFn, type LiveNow } from "@/lib/live-now.functions";

export const NOW_EVERY_MS = 5 * 60_000;

/** The ids LiveTopBlocks should stream for these blocks: VIX3M and the strip's symbols. */
export function liveNowIds(data: LiveNow | null): string[] {
  const strip = [...(data?.explosive?.rows ?? []).map((r) => r.symbol), ...(data?.under10?.rows ?? []).map((r) => r.symbol)];
  return ["^VIX3M", ...new Set(strip.map((s) => s.toUpperCase()))].slice(0, 80);
}

/** The stored figures, read once now and every five minutes while the page is open. */
export function useLiveNow(): { now: LiveNow | null; unavailable: string | null } | null {
  const fetchNow = useServerFn(loadLiveNowFn);
  const [got, setGot] = useState<{ now: LiveNow | null; unavailable: string | null } | null>(null);
  useEffect(() => {
    let cancel = false;
    const go = () => fetchNow().then((r) => !cancel && setGot(r)).catch(() => !cancel && setGot({ now: null, unavailable: "The site's store could not be read." }));
    void go();
    const id = window.setInterval(go, NOW_EVERY_MS);
    return () => {
      cancel = true;
      window.clearInterval(id);
    };
  }, [fetchNow]);
  return got;
}

