// The spot-metal backup on the page (sources3): asked only while `active` (Pyth has sent no spot price), every five
// minutes, which is how long the server keeps its answer.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSpotsFn, type SpotTick } from "@/lib/spot-metals.functions";

export function useSpotBackup(active: boolean): Record<string, SpotTick> {
  const load = useServerFn(loadSpotsFn);
  const [spots, setSpots] = useState<Record<string, SpotTick>>({});
  useEffect(() => {
    if (!active) return;
    let live = true;
    const ask = () => load().then((a) => live && setSpots(a.spots)).catch(() => undefined);
    void ask();
    const t = window.setInterval(ask, 5 * 60_000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, [active, load]);
  return spots;
}
