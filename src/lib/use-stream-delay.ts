// The page's tick-to-screen delay, in words for the header, and its report to the server (stream-delay.ts).
import { useEffect, useState } from "react";
import { sharedStreamClient } from "@/lib/stream-client";
import { MIN_REPORT, REPORT_EVERY_MS, delayText } from "@/lib/stream-delay";
import { reportStreamDelay } from "@/lib/stream-delay.functions";

export function useStreamDelay(): string {
  const [text, setText] = useState("");
  useEffect(() => {
    const client = sharedStreamClient();
    if (!client) return;
    const paint = () => setText(delayText(client.delaySummary()));
    const report = () => {
      if (document.visibilityState !== "visible") return;
      const rows = client.delaySummary().filter((r) => r.samples >= MIN_REPORT);
      if (!rows.length) return;
      // Each report is its own window: the counts start again once the server has them.
      void reportStreamDelay({ data: { rows } }).then((r) => { if (r.kept) client.resetDelays(); }).catch(() => undefined);
    };
    paint();
    const a = window.setInterval(paint, 15_000);
    const b = window.setInterval(report, REPORT_EVERY_MS);
    return () => { window.clearInterval(a); window.clearInterval(b); };
  }, []);
  return text;
}
