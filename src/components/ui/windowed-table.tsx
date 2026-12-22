import type { ReactNode } from "react";
import { useRowWindow } from "@/components/ui/use-row-window";
import { usePageView } from "@/components/ui/page-views";

/**
 * A table whose body is windowed past 300 rows (see useRowWindow). The box scrolls inside itself with the header pinned
 * (the thead given should be sticky at top 0). Under 300 rows it is a plain table; on a phone a short list runs the
 * page's length as before, a long one scrolls in its box so the page is not 140,000 px tall.
 */
export function WindowedTable<R>({ rows, head, renderRow, colSpan, tableClass = "w-full text-sm", boxClass = "overflow-x-auto md:max-h-[80vh] md:overflow-y-auto", label }: { rows: readonly R[]; head: ReactNode; renderRow: (row: R, index: number) => ReactNode; colSpan: number; tableClass?: string; boxClass?: string; label?: string }) {
  const win = useRowWindow(rows.length);
  // nav2b: in a sub-tab a list of more than 25 rows scrolls inside its box on a phone too (the Futures, Currencies and
  // Crypto price lists ran 11 to 17 screens); "Everything" keeps the page-length list.
  const pageView = usePageView(); // called on every render (debugall C2)
  const boxed = !win.on && rows.length > 25 && !pageView.all;
  // tabs31: on "Everything" a phone boxes it too (Currencies › Everything was 15,495 px tall on a phone, Crypto 13,514);
  // a computer keeps the page-length list there.
  const phoneBoxed = !win.on && rows.length > 25 && pageView.all;
  return (
    <div ref={win.box} className={win.on ? "max-h-[80vh] overflow-auto" : boxed ? "max-h-[72vh] overflow-auto" : phoneBoxed ? `${boxClass} max-sm:max-h-[72vh] max-sm:overflow-auto` : boxClass} tabIndex={win.on || boxed || phoneBoxed ? 0 : undefined} aria-label={win.on ? `${label ?? "Table"}: ${rows.length.toLocaleString("en-US")} rows, scrolls` : undefined}>
      <table className={tableClass}>
        {head}
        <tbody>
          {win.on && win.padTop > 0 && (
            <tr data-spacer="" aria-hidden="true" style={{ height: win.padTop }}>
              <td colSpan={colSpan} />
            </tr>
          )}
          {rows.slice(win.start, win.end).map((row, i) => renderRow(row, win.start + i))}
          {win.on && win.padBottom > 0 && (
            <tr data-spacer="" aria-hidden="true" style={{ height: win.padBottom }}>
              <td colSpan={colSpan} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
