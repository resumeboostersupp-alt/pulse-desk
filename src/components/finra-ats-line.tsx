import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadFinraWeeksView } from "@/lib/keyed-sources.functions";
import { ATS_BASIS, FINRA_NOTICE, FINRA_SITE, atsSentence, atsShare, type DayVolume, type SymbolWeeks } from "@/lib/outside/finra-ats";

/**
 * One line on a stock's page: FINRA's ATS (dark pool) share of the stock's volume for FINRA's newest published week,
 * each week divided by the same sessions' volume from the page's own chart. Context only: no lean, no score.
 */
export function DarkPoolLine({ symbol, volumes, splitDays }: { symbol: string; volumes: DayVolume[] | null | undefined; splitDays?: string[] }) {
  const fetchWeeks = useServerFn(loadFinraWeeksView);
  const [weeks, setWeeks] = useState<SymbolWeeks | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setWeeks(undefined);
    fetchWeeks({ data: { symbols: [symbol] } })
      .then((v) => alive && setWeeks(v?.weeks?.[symbol.toUpperCase()] ?? null))
      .catch(() => alive && setWeeks(null));
    return () => {
      alive = false;
    };
  }, [fetchWeeks, symbol]);
  const share = useMemo(() => (weeks && volumes ? atsShare(weeks, volumes, splitDays ?? []) : null), [weeks, volumes, splitDays]);
  if (!share) return null;
  return (
    <li>
      {atsSentence(share)}{" "}
      <a className="text-xs text-muted underline" href={FINRA_SITE} target="_blank" rel="noreferrer">
        FINRA OTC Transparency ({share.tierWords})
      </a>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">How this is worked out</summary>
        {ATS_BASIS} {FINRA_NOTICE}
      </details>
    </li>
  );
}
