import type { ReactNode } from "react";
import { usePolledFeed } from "@/lib/use-visible-poll";
import type { FeedView } from "@/lib/feed-cache.server";
import { usePhoneRows } from "@/components/ui/phone-list";
import { ReadAt } from "@/components/ui/read-at";

// Shared pieces for the free-feed panels added 2026-12-05 (crypto-derivatives, bitcoin-network, polymarket-history,
// ai-attention, health-signals, keyed-sources). Every figure that is missing shows "–", never NaN or undefined.

export const UNTESTED = "Untested — shown as context, not used in any score.";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
export const dash = "–";
/**
 * A fraction as a percent: the true minus (−) like every other figure on the site (a hyphen wrote "-7.2%" beside
 * "−0.79¢" on 2026-12-08), and a value that rounds to zero carries no sign ("0.0%", never "-0.0%").
 */
export const pct = (x: number | null | undefined, d = 1, sign = true) => {
  if (!ok(x)) return dash;
  const text = Math.abs(x * 100).toFixed(d);
  if (Number(text) === 0) return `${(0).toFixed(d)}%`;
  return `${x < 0 ? "−" : sign ? "+" : ""}${text}%`;
};
export const num = (x: number | null | undefined, d = 0) => (ok(x) ? x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : dash);
export const usd = (x: number | null | undefined) => {
  if (!ok(x)) return dash;
  const a = Math.abs(x);
  const sgn = x < 0 ? "−" : "";
  // tabs13: trillions as T ("$20.00T", not "$19999.98B" with no thousands separator; Economy › Fed and money).
  if (a >= 1e12) return `${sgn}$${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${sgn}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sgn}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sgn}$${(a / 1e3).toFixed(0)}K`;
  return `${sgn}$${a.toFixed(0)}`;
};
/** Up or down colour; `digits` = the places of a percent the figure is written with, so a figure written "0.0%" is not coloured (math audit 3). */
export const tone = (x: number | null | undefined, digits = 1) => (!ok(x) || Math.round(Math.abs(x) * 100 * 10 ** digits) === 0 ? "" : x > 0 ? "text-up" : "text-down");
export const when = (iso: string | null | undefined) => {
  if (!iso) return dash;
  const t = Date.parse(iso);
  // In the reader's own zone, with the zone named ("Dec 5, 3:04 PM EST"): a bare clock time reads as Eastern elsewhere on the site.
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : dash;
};
/** A full timestamp's New York date ("Dec 8, 2026"): a US market closing at 11:59 p.m. Eastern is 04:59 UTC the next day. */
export const nyDay = (iso: string | null | undefined) => {
  if (!iso) return dash;
  if (iso.length === 10) return day(iso);
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : dash;
};
export const day = (iso: string | null | undefined) => {
  if (!iso) return dash;
  const t = Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : dash;
};

/** Reads once on mount and every `everyMs`; a failed re-read keeps what is on screen. undefined = still loading, null = failed with nothing kept. */
export function useFeed<T>(read: () => Promise<T | null>, everyMs = 5 * 60_000): T | null | undefined {
  return usePolledFeed(read, everyMs);
}

export function Panel({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="text-xs text-muted">{intro}</p>
        <p className="mt-1 text-xs text-muted">{UNTESTED}</p>
      </div>
      <div className="space-y-4 px-4 py-3">{children}</div>
    </section>
  );
}

/** One source block: heading, source and read time, any note or switched-off text, then the body when there is data. */
export function FeedBlock<T>({ title, feed, href, children, extra, hold }: { title: string; feed: FeedView<T> | null | undefined; href?: string; children: (data: T) => ReactNode; extra?: ReactNode; /** bets10: classes holding the block's height while it reads (a long block pushed what follows when it arrived). */ hold?: string }) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-sm font-medium">{title}</h3>
        <span className="text-xs text-muted">
          Source: {href ? <a href={href} className="underline underline-offset-2" target="_blank" rel="noreferrer">{feed?.source ?? title}</a> : feed?.source ?? title}
          {feed?.readAt ? <> · <ReadAt at={feed.readAt} every={feed.everyMs} /></> : ""}
        </span>
      </div>
      {feed === undefined && <p className={`text-sm text-muted ${hold ?? ""}`}>Reading…</p>}
      {feed === null && <p className="text-sm text-muted">Could not be read just now.</p>}
      {feed?.off && <p className="mt-1 text-sm text-muted">{feed.off}</p>}
      {feed?.note && <p className="mt-1 text-xs text-muted">{feed.note}</p>}
      {feed?.data != null && (Array.isArray(feed.data) && feed.data.length === 0 ? <p className="mt-2 text-sm text-muted">– The source answered with nothing to list{feed.readAt ? ` (read ${when(feed.readAt)})` : ""}.</p> : <div className="mt-2">{children(feed.data)}</div>)}
      {extra}
    </div>
  );
}

export function Table({ head, rows, min = 520 }: { head: string[]; rows: ReactNode[][]; min?: number }) {
  // tabs26: a phone starts a long table with its first ten rows (futures/context stood at 17,196 px there).
  const { rowClass, more } = usePhoneRows(10, rows.length, "rows");
  return (
    <>
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs" style={{ minWidth: min }}>
        <thead className="text-muted">
          <tr>
            {head.map((h, i) => (
              <th key={i} className={`py-1 pr-2 font-normal ${i > 0 ? "text-right" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={`border-t border-border ${rowClass(i)}`}>
              {r.map((c, j) => (
                <td key={j} className={`py-1 pr-2 ${j > 0 ? "text-right font-mono" : ""}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {more}
    </>
  );
}
