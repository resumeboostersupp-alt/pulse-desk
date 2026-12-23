import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { loadInsiderFilingsView, type InsiderView as View } from "@/lib/insider-filings.functions";
import { FORM4_CODES, codeGloss, type Form4Filing, type Form4Owner, type InsiderSide } from "@/lib/outside/sec-form4";

const DASH = "–";
const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : DASH);
const dollars = (x: number | null | undefined) => (ok(x) ? `$${Math.round(x).toLocaleString("en-US")}` : DASH);
const priceText = (x: number | null | undefined) => (ok(x) && x > 0 ? `$${x.toFixed(2)}` : DASH);
const day = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : DASH);

/** "Chief Executive Officer, director" from the boxes the filing ticks. */
const role = (o: Form4Owner): string => {
  const parts: string[] = [];
  if (o.isOfficer) parts.push(o.officerTitle ?? "officer");
  if (o.isDirector) parts.push("director");
  if (o.isTenPercentOwner) parts.push("owns over 10%");
  return parts.join(", ");
};
const who = (f: Form4Filing): string => (f.owners.length ? f.owners.map((o) => o.name).join("; ") : "Name not given");
const roles = (f: Form4Filing): string => f.owners.map(role).filter(Boolean).join("; ");

function Side({ label, s }: { label: string; s: InsiderSide }) {
  return (
    <td className="py-1 pl-2 text-right align-top font-mono">
      <span className="sr-only">{label}: </span>
      {s.trades === 0 ? (
        "none"
      ) : (
        <>
          {whole(s.shares)} shares
          <span className="block text-xs">
            {s.unpriced === s.trades ? "no price given" : dollars(s.dollars)}
            {s.unpriced > 0 && s.unpriced < s.trades ? ` (${s.unpriced} with no price left out)` : ""}
          </span>
          <span className="block text-xs text-muted">
            {s.trades} {s.trades === 1 ? "trade" : "trades"}
          </span>
        </>
      )}
    </td>
  );
}

/** One company's newest insider filings (SEC Form 4): totals bought and sold, then every transaction. Facts only. */
export function InsiderFilings({ symbol }: { symbol: string }) {
  const fetchView = useServerFn(loadInsiderFilingsView);
  const [state, setState] = useState<{ symbol: string; view: View | null } | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    // A read that fails keeps what is already on screen for the same company.
    const keep = (prev: { symbol: string; view: View | null } | undefined) => (prev && prev.symbol === symbol && prev.view ? prev : { symbol, view: null });
    fetchView({ data: { symbol } })
      .then((v) => alive && setState((prev) => (v ? { symbol, view: v } : keep(prev))))
      .catch(() => alive && setState(keep));
    return () => {
      alive = false;
    };
  }, [fetchView, symbol]);
  const view = state && state.symbol === symbol ? state.view : undefined;
  const c = view?.coverage ?? null;
  const rows = (view?.filings ?? []).flatMap((f) => f.transactions.map((t, i) => ({ f, t, key: `${f.accession}-${i}` })));
  const codesShown = [...new Set(rows.map((r) => r.t.code))].sort();
  const partial12 = !!c && c.filedIn12 > c.read;
  const partial3 = !!c && c.filedIn3 > c.read;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Insider filings (Form 4)</h2>
        <Pill tone="muted">Facts, not a forecast</Pill>
      </div>
      <p className="mt-1 text-xs text-muted">Form 4 is the report a company's officers, directors and owners of over 10% must file with the SEC within two business days of a change in the shares they hold.</p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading the insider filings…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The insider filings did not load.</p>}
      {view && view.note && <p className="mt-2 text-sm text-muted">{view.note}</p>}
      {view && view.status === "ok" && c && c.listed === 0 && <p className="mt-2 text-sm text-muted">The SEC's list of this company's recent filings holds no Form 4.</p>}
      {view && view.status === "ok" && c && c.listed > 0 && (
        <>
          <p className="mt-2 text-sm">
            From the newest {c.read} Form 4 {c.read === 1 ? "filing" : "filings"}
            {c.oldest ? `, going back to ${day(c.oldest)}` : ""}. Purchases and sales here are the ones filed under the codes for buying (P) and selling (S); awards, option exercises, tax withholding and gifts are not counted in these totals.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Period</th>
                  <th className="py-1 pl-2 text-right font-normal">Bought</th>
                  <th className="py-1 pl-2 text-right font-normal">Sold</th>
                </tr>
              </thead>
              <tbody>
                {([["Last 3 months", view.totals.m3, partial3], ["Last 12 months", view.totals.m12, partial12]] as const).map(([label, w, partial]) => (
                  <tr key={label} className="border-t border-border">
                    <td className="py-1 pr-2 align-top">
                      {label}
                      {partial && <span className="block text-xs text-muted">incomplete: see below</span>}
                    </td>
                    <Side label="Bought" s={w.bought} />
                    <Side label="Sold" s={w.sold} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(partial12 || c.unreadable > 0 || c.waiting > 0) && (
            <p className="mt-2 text-xs text-muted">
              The site reads only the newest {c.listed} Form 4 filings.
              {partial12 ? ` The company's list shows ${c.filedIn12} in the last 12 months${c.filedIn3 > c.read ? ` and ${c.filedIn3} in the last 3` : ""}, so the totals above leave out the older ones and understate what was bought and sold.` : ""}
              {c.unreadable > 0 ? ` ${c.unreadable} of them could not be read and ${c.unreadable === 1 ? "is" : "are"} left out.` : ""}
              {c.waiting > 0 ? ` ${c.waiting} ${c.waiting === 1 ? "has" : "have"} not been read yet.` : ""}
            </p>
          )}
          {rows.length > 0 ? (
            <Fold lazy summary={`Every transaction in these filings (${rows.length})`} hint="who, what, how many shares, at what price" className="mt-3" inset>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="py-1 pr-2 font-normal">Date</th>
                      <th className="py-1 pr-2 font-normal">Who</th>
                      <th className="py-1 pr-2 font-normal">What happened</th>
                      <th className="py-1 pr-2 text-right font-normal">Shares</th>
                      <th className="py-1 pr-2 text-right font-normal">Price</th>
                      <th className="py-1 pr-2 text-right font-normal">Value</th>
                      <th className="py-1 text-right font-normal">Held after</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ f, t, key }) => (
                      <tr key={key} className="border-t border-border align-top">
                        <td className="whitespace-nowrap py-1 pr-2">
                          {day(t.date ?? f.filed)}
                          {f.page && (
                            <a className="block text-xs text-muted underline" href={f.page} target="_blank" rel="noreferrer noopener">
                              filing
                            </a>
                          )}
                        </td>
                        <td className="py-1 pr-2">
                          {who(f)}
                          {roles(f) && <span className="block text-xs text-muted">{roles(f)}</span>}
                        </td>
                        <td className="py-1 pr-2">
                          {codeGloss(t.code)} <span className="text-muted">(code {t.code})</span>
                          <span className="block text-xs text-muted">
                            {t.acquired === true ? "shares gained" : t.acquired === false ? "shares given up" : ""}
                            {t.acquired != null && t.direct === false ? ", held through someone else such as a trust or fund" : t.direct === false ? "held through someone else such as a trust or fund" : ""}
                            {f.plan === true ? `${t.acquired != null || t.direct === false ? "; " : ""}the filing says a plan set up in advance covers it` : ""}
                          </span>
                        </td>
                        <td className="py-1 pr-2 text-right font-mono">{whole(t.shares)}</td>
                        <td className="py-1 pr-2 text-right font-mono">{priceText(t.price)}</td>
                        <td className="py-1 pr-2 text-right font-mono">{ok(t.shares) && ok(t.price) && t.price > 0 ? dollars(t.shares * t.price) : DASH}</td>
                        <td className="py-1 text-right font-mono">{whole(t.ownedAfter)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-2 space-y-0.5 text-xs text-muted">
                <p>What the codes mean:</p>
                {codesShown.map((code) => (
                  <p key={code}>
                    <span className="font-mono">{code}</span>: {FORM4_CODES[code] ?? "Other: see the filing"}.
                  </p>
                ))}
                <p>{DASH} means the filing gives no figure. Only ordinary shares are listed; options and other rights reported in the same filings are not.</p>
              </div>
            </Fold>
          ) : (
            c.read > 0 && <p className="mt-2 text-sm text-muted">These filings report no transactions in ordinary shares.</p>
          )}
          <p className="mt-2 text-xs text-muted">
            Read from the SEC {view.readAt ? new Date(view.readAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "today"}; the site looks for new filings at most once a day. Source: SEC EDGAR, Form 4.
          </p>
        </>
      )}
      <div className="mt-3 space-y-1 text-xs text-muted">
        <p>Many officer sales are scheduled long in advance under a trading plan, or are shares handed back to cover tax when an award pays out. Neither says anything about what the officer thinks of the price.</p>
        <p>Figures are as filed and can be corrected by a later amended filing; amended filings (Form 4/A) are not read here. A trade reported by two related filers can be counted twice.</p>
        <p>No test on this site has shown that insider trades predict the price. Two or more insiders buying in the open market adds one point to a stock&apos;s order in the Screener&apos;s Opportunities and Best buys; that reading is untested.</p>
        <p>Not advice.</p>
      </div>
    </section>
  );
}
