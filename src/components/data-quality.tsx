// The Sources tab's data-quality block: the daily cross-checks (data-quality.ts), shown amber when anything needs a look.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadDataQuality } from "@/lib/data-quality.functions";
import { AGREE_PCT, agreeText, judgeQuality, type QualityReport } from "@/lib/data-quality";
import { Fold } from "@/components/ui/fold";

export function DataQualityBlock({ className = "" }: { className?: string }) {
  const fetchReport = useServerFn(loadDataQuality);
  const [report, setReport] = useState<QualityReport | null | undefined | "failed">(undefined);
  useEffect(() => {
    let live = true;
    fetchReport()
      .then((r) => live && setReport(r))
      .catch(() => live && setReport("failed"));
    return () => {
      live = false;
    };
  }, [fetchReport]);
  const box = `rounded-lg border border-border bg-surface px-3 py-2 text-sm ${className}`;
  if (report === undefined) return <p className={`${box} text-muted`}>Reading the data-quality checks…</p>;
  if (report === "failed") return <p className={`${box} text-muted`}>The data-quality checks could not be read just now.</p>;
  const findings = judgeQuality(report, Date.now());
  const amber = findings.filter((f) => f.level === "amber");
  const rows = report?.agreement?.rows ?? [];
  const splits = report?.splits?.rows ?? [];
  return (
    <div className={box}>
      <p className="font-medium">
        {amber.length ? `Data quality: ${amber.length} thing${amber.length === 1 ? "" : "s"} to look at` : "Data quality: every cross-check agrees"}
        <span className="font-normal text-muted"> · checked {report?.at ? `${report.at.slice(0, 16).replace("T", " ")} UTC` : "–"}. Once a day the site reads the same numbers from two sources, checks announced splits in the price history, and counts companies whose figures are older than their last report. These are amber, never alarms.</span>
      </p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {findings.map((f) => (
          <li key={f.id} className={f.level === "amber" ? "text-primary" : "text-muted"}>
            {f.text}
          </li>
        ))}
      </ul>
      {(rows.length > 0 || splits.length > 0) && (
        <Fold summary="Every cross-check" hint={`${rows.length} pairs, ${splits.length} splits`} className="mt-2" inset>
          <ul className="space-y-0.5 text-xs">
            {rows.map((r) => (
              <li key={r.id} className={r.flagged ? "text-primary" : "text-muted"}>
                {agreeText(r)} {r.flagged ? `Over ${(AGREE_PCT * 100).toFixed(1)}%.` : "Agrees."}
              </li>
            ))}
            {splits.map((s) => (
              <li key={`${s.symbol}-${s.date}`} className={s.state === "not adjusted" || s.state === "unclear" ? "text-primary" : "text-muted"}>
                {s.text}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-muted">
            Coins: Coinbase's daily close against Yahoo's. Stocks: Alpaca's IEX close against Yahoo's (IEX's last trade can differ from the consolidated close by a few cents). Currencies: the ECB's 14:15 Frankfurt reference rate against Yahoo's traded range that day (the gap is how far the ECB rate falls outside it). Splits: the close before an announced split against the close on its day; an unadjusted history shows the split's own jump.
          </p>
        </Fold>
      )}
    </div>
  );
}
