// strat3: what the gap between two central banks' rates pays or costs someone who holds the pair for a year. The rates are the ones the
// Currencies tab keeps, read when the block is opened. Words from src/lib/strat3/said.ts.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadFxExtraView } from "@/lib/tab-extras.functions";
import { interestWords } from "@/lib/strat3/said";

export function InterestGap({ id, feed }: { id: string; feed?: string }) {
  const ask = useServerFn(loadFxExtraView);
  const [words, setWords] = useState<string>("Reading the two central bank rates…");
  useEffect(() => {
    let gone = false, timer: ReturnType<typeof setTimeout> | undefined;
    // a cold server answers before the rates are in: asked once more after 20 seconds
    const read = async (again: boolean) => {
      const got = await ask({ data: { items: [{ id, symbol: id, name: id, feed: feed ?? `${id}=X` }] } }).catch(() => null);
      if (gone) return;
      if (again && !got?.rates && got?.late?.includes("rates")) { timer = setTimeout(() => void read(false), 20_000); return; }
      setWords(got?.rates ? interestWords(got.rows[0]?.gap, got.rates.value) : "The central bank rates did not load just now.");
    };
    void read(true);
    return () => { gone = true; if (timer) clearTimeout(timer); };
  }, [ask, id, feed]);
  return <p className="border-t border-border px-4 py-3 text-sm" data-interest-gap="">{words}</p>;
}
