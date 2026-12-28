// The small "Likely laggard" mark beside a listed stock on Every stock, Undervalued, Swing setups, Under $10 and Picks
// (owner yes 2026-12-27). The Signal card keeps its longer warning (laggard-warning.tsx). buys6: the shown BUY leaves these stocks out (buys6/shown.ts).
import { useEffect, useState } from "react";
import { Pill } from "@/components/ui/pill";
import { loadLaggards } from "@/lib/learn/laggard.functions";
import { laggardMarks, oneSpelling, type LaggardMarkText } from "@/lib/learn/laggard-mark";

// One read for every row on the page, kept for the visit; a failed read is asked again by the next row that mounts.
let marks: ReadonlyMap<string, LaggardMarkText> | null = null;
let asking: Promise<ReadonlyMap<string, LaggardMarkText>> | null = null;

function read(): Promise<ReadonlyMap<string, LaggardMarkText>> {
  asking ??= loadLaggards()
    .then((a) => (marks = laggardMarks(a)))
    .catch(() => {
      asking = null;
      return new Map<string, LaggardMarkText>();
    });
  return asking;
}

export function LaggardMark({ symbol, className = "ml-1" }: { symbol: string; className?: string }) {
  const [all, setAll] = useState(marks);
  useEffect(() => {
    if (all) return;
    let alive = true;
    read().then((m) => alive && m.size && setAll(m));
    return () => {
      alive = false;
    };
  }, [all]);
  const mark = all?.get(oneSpelling(symbol));
  if (!mark) return null;
  return (
    <span className={`${className} inline-block align-middle`} data-laggard-mark={symbol}>
      <Pill tone="warn" dot title={mark.title}>{mark.label}</Pill>
    </span>
  );
}
