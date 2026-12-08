import { toCsv } from "@/lib/daily-tabs";

/**
 * "Download these N (CSV)": the rows as shown (filters and sort applied), written in this browser; nothing is sent
 * anywhere (stocks round 5, 2026-12-08). Fields that a spreadsheet would run as a formula are made plain (csvField).
 */
export function CsvButton({ name, header, rows, className = "" }: { name: string; header: readonly string[]; rows: ReadonlyArray<ReadonlyArray<unknown>>; className?: string }) {
  const download = () => {
    const blob = new Blob([toCsv(header, rows)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <button type="button" onClick={download} disabled={!rows.length} className={`min-h-9 shrink-0 rounded-md border border-border px-3 text-xs text-muted hover:border-primary hover:text-primary disabled:opacity-50 ${className}`}>
      Download {rows.length.toLocaleString("en-US")} (CSV)
    </button>
  );
}
