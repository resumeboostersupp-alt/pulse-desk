// tabs26: Economy and Macro answer at once with each section's kept copy while the server asks the late sources behind
// the answer. A page that got such an answer asks again, so the new figures arrive on this visit, not the next one.
import { useEffect, useRef, useState } from "react";
import type { MacroExtra } from "@/lib/macro-extra.functions";

export const ASK_AGAIN_MS = 15_000;
export const ASK_AGAIN_TIMES = 2;

/** Whether any section's source is still being asked behind this answer. */
export const stillAsking = (d: Pick<MacroExtra, "meta"> | null | undefined): boolean => d != null && Object.values(d.meta).some((m) => m.asking === true);

/** `value`, or a later answer once one came: asked again every 15 s, twice at most, only while a section is being asked. */
export function useAskedAgain(value: MacroExtra | null | undefined, read: () => Promise<MacroExtra | null>): MacroExtra | null | undefined {
  const [later, setLater] = useState<MacroExtra | null>(null);
  const tries = useRef(0);
  const readRef = useRef(read);
  readRef.current = read;
  const newest = later && (!value || later.at > value.at) ? later : value;
  const asking = stillAsking(newest);
  const at = newest?.at;
  useEffect(() => {
    if (!asking || tries.current >= ASK_AGAIN_TIMES) return;
    let live = true;
    const t = setTimeout(() => {
      tries.current += 1;
      readRef.current().then((d) => live && d && setLater(d)).catch(() => undefined);
    }, ASK_AGAIN_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [asking, at]);
  return newest;
}
