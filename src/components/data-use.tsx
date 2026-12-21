// The Sources page's "Data use" table (sources round 4, owner 2026-12-08: "upgrade how we collect and use our data").
// Every series in the point-in-time store: collected since, rows, freshness, who reads it, and a plain flag when
// nothing does. Store only: one server read, no outside request.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadDataUseView, loadPersonalUseView, type DataUseView, type PersonalUseView } from "@/lib/sources4.functions";
import { PERSONAL_SENTENCE, personalSources, S4_SOURCES, type S4Source } from "@/lib/sources4/catalog";
import { Fold } from "@/components/ui/fold";

const STATE_STYLE: Record<string, string> = { used: "border-up/50 text-up", candidate: "border-primary/50 text-primary", "context only": "border-border text-muted", "collected but unused": "border-down/50 text-down" };
const VERDICT: Record<S4Source["verdict"], string> = { built: "Read", off: "Built, off until a key is saved", hold: "On hold", skipped: "Not built", already: "Already read" };

export function DataUseBlock() {
  const fetchView = useServerFn(loadDataUseView);
  const [view, setView] = useState<DataUseView | null | undefined>(undefined);
  const [only, setOnly] = useState<"all" | "unused">("all");
  useEffect(() => {
    let on = true;
    fetchView()
      .then((v) => on && setView(v))
      .catch(() => on && setView(null));
    return () => {
      on = false;
    };
  }, [fetchView]);
  // Unlock round (owner 2026-12-09: "Personal non commercial"). The sentence is shown from the catalog at once; the
  // server's answer replaces it only if the site has been marked commercial (SITE_NONCOMMERCIAL=0).
  const fetchPersonal = useServerFn(loadPersonalUseView);
  const [personal, setPersonal] = useState<PersonalUseView | null>(null);
  useEffect(() => {
    let on = true;
    fetchPersonal()
      .then((v) => on && setPersonal(v))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [fetchPersonal]);
  const personalList = personalSources();
  const rows = view ? view.rows.filter((r) => only === "all" || r.state === "collected but unused") : [];
  return (
    <section id="data-use" className="scroll-mt-28 rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Data use: what is stored, and what reads it</h2>
        <p className="mt-0.5 min-h-[5rem] text-xs text-muted sm:min-h-[2rem]">
          {view === undefined ? "Reading the store…" : view === null ? "The store could not be read just now." : `${view.total} stored series; ${view.unused} collected but read by nothing. A candidate feeds a model only after its registered test passes. ${view.features} computed features are stored and no live model reads them yet.`}
        </p>
      </div>
      {view === undefined && <div aria-hidden="true" className="min-h-[31.25rem]" data-use-hold="" />}
      {view && (
        <>
          <div className="flex flex-wrap gap-2 px-4 py-2">
            {(["all", "unused"] as const).map((id) => (
              <button key={id} type="button" onClick={() => setOnly(id)} aria-pressed={only === id} className={`min-h-9 rounded-full border px-3 text-xs ${only === id ? "border-primary text-primary" : "border-border text-muted"}`}>
                {id === "all" ? "Every series" : `Collected but unused (${view.unused})`}
              </button>
            ))}
          </div>
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full min-w-[44rem] text-left text-xs">
              <thead className="sticky top-0 bg-surface text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Series</th>
                  <th className="px-2 py-2 font-medium">Collected since</th>
                  <th className="px-2 py-2 text-right font-medium">Rows</th>
                  <th className="px-2 py-2 text-right font-medium">Revised</th>
                  <th className="px-2 py-2 text-right font-medium">Last known</th>
                  <th className="px-2 py-2 font-medium">Read by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {!rows.length && (
                  <tr>
                    <td colSpan={6} className="px-4 py-3 text-muted">{view.total ? "No series matches." : "Nothing is stored yet."}</td>
                  </tr>
                )}
                {rows.map((r) => (
                  <tr key={r.seriesId}>
                    <td className="px-4 py-1.5 font-mono">{r.seriesId}</td>
                    <td className="px-2 py-1.5 tabular-nums">{r.since ?? "n/a"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.rows.toLocaleString("en-US")}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.revised.toLocaleString("en-US")}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.ageDays == null ? "n/a" : r.ageDays < 1 ? "today" : `${Math.round(r.ageDays)} d ago`}</td>
                    <td className="px-2 py-1.5">
                      <span className={`mr-1 inline-block rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${STATE_STYLE[r.state]}`}>{r.state}</span>
                      {r.usedBy.join("; ")}
                      {r.note && <span className="block text-muted">{r.note}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div id="personal-use" className="scroll-mt-28 border-t border-border px-4 py-3">
        <h3 className="text-sm font-medium">Personal-use sources</h3>
        <p className="mt-1 text-sm">{personal ? personal.sentence : `${PERSONAL_SENTENCE}.`}</p>
        <ul className="mt-2 space-y-1 text-xs text-muted">
          {personalList.map((s) => (
            <li key={s.id} className="min-w-0 break-words">
              <span className="font-medium">{s.name}</span>: {s.verdict === "off" ? "built, waits for its key" : "read"}
              {s.display === "internal" ? "; kept for the site's own tests and models, shown on no page" : s.credit ? `; credit: ${s.credit}` : ""}
              {s.keep ? `; kept at most ${s.keep}` : ""}.
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">The site takes no payment, shows no advertising and has no paying users. If that ever changes, one switch turns all of these off together.</p>
      </div>
      <Fold summary="The free APIs asked for on 2026-12-08, one by one" hint={`${S4_SOURCES.length} providers: what each one's own terms allow`} className="m-3" inset>
        <ul className="-mx-4 -my-3 divide-y divide-border">
          {S4_SOURCES.map((s) => (
            <li key={s.id} className="min-w-0 break-words px-4 py-3 text-sm">
              <p className="font-medium">
                {s.name} <span className="ml-1 rounded-full border border-border px-2 py-0.5 text-[10px] uppercase tracking-wider text-muted">{VERDICT[s.verdict]}</span>
              </p>
              <p className="mt-0.5 text-xs text-muted">Terms: {s.terms}.</p>
              <p className="mt-0.5 text-xs text-muted">Limit: {s.limit}.</p>
              <p className="mt-0.5 text-xs">Adds: {s.adds}.</p>
              {s.why && <p className="mt-0.5 text-xs text-muted">{s.why}.</p>}
              {s.keep && <p className="mt-0.5 text-xs text-muted">Storage limit: {s.keep}.</p>}
              {s.credit && s.display !== "no" && <p className="mt-0.5 text-xs text-muted">Credit: {s.credit}</p>}
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}
