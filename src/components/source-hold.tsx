import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSecHold } from "@/lib/e2e15/holds.functions";
import { secHoldLine } from "@/lib/e2e15/holds";
import { sharedPageRead } from "@/lib/shared-read";

/**
 * e2e15: one sentence inside a page's own note about its SEC figures, only while the site leaves the SEC alone after a
 * refusal. Every place on a page shares one store read; nothing is drawn otherwise.
 */
export function SecHoldNote() {
  const read = useServerFn(loadSecHold);
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    sharedPageRead("sec-hold", () => read())
      .then((v) => alive && setLine(secHoldLine(v?.sec, Date.now())))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [read]);
  return line ? <span className="text-warn" data-source-hold="sec"> {line}</span> : null;
}
