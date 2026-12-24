// The Sources tab's "Data status" view (datafound stage A, owner 2026-12-12: "Let's also continue upgrading our data and
// how we use it. This is the foundation."). One row per stored dataset in plain words: fresh, late, stopped, waiting;
// its newest date; how much of the market it covers; what on the site depends on it; what to do. Then the jobs the site
// runs on itself (dead-man checks), every request budget on one list, and what is stored and read by nothing. Store
// only: one server read, no outside request.
import { useEffect, useState } from "react";
import { msText } from "@/lib/freshness-chain";
import { useServerFn } from "@tanstack/react-start";
import { loadDataStatusView, loadSystemView, type DataStatusView, type StatusViewRow, type SystemView } from "@/lib/data-status/status.functions";
import { Fold } from "@/components/ui/fold";
import { PhoneList } from "@/components/ui/phone-list";
import { LiveCheckLine } from "@/components/live-check-line";
import { SloPanel } from "@/components/slo-panel";
import { ActionsRunsLine } from "@/components/actions-runs-line";
import { AccuracyCheckLine } from "@/components/accuracy-check-line";
import { TabOpensLine } from "@/components/tab-opens-line";
import { ClientErrorsLine } from "@/components/client-errors-line";
import { ModelHealthBlock } from "@/components/model-health";
import { loadEveryCounts } from "@/lib/screener-every.functions";
import { loadFeedSchedule, type FeedScheduleView } from "@/lib/feeds-live.functions";
import { reconcileSentence } from "@/lib/reconcile/reconcile";

const STATE_STYLE: Record<string, string> = {
  fresh: "border-up/50 text-up",
  late: "border-primary/50 text-primary",
  stopped: "border-down/50 text-down",
  waiting: "border-border text-muted",
  empty: "border-border text-muted",
  unread: "border-down/50 text-down",
};
const ORDER = ["stopped", "unread", "late", "empty", "waiting", "fresh"];

const when = (iso: string | null) => (iso ? `${iso.slice(0, 16).replace("T", " ")} UTC` : "–");
const age = (h: number | null) => (h == null ? "" : h < 1 ? "under an hour ago" : h < 48 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`);

/**
 * How collection runs, in one paragraph. Facts as of 2026-12-13: GitHub Actions starts runs again since the repository
 * went public (2026-12-12); from 2026-12-08 to 2026-12-12 no Actions run started because of a GitHub billing failure.
 */
function CollectionLine({ lanes }: { lanes: boolean | null }) {
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
      <p className="font-medium">How the data is collected</p>
      <p className="mt-1 text-muted">
        Everything is collected by one collector, <code>/api/tick</code>, which takes every step in turn inside the database's ten-minute window each half hour. GitHub Actions nudges it twice an hour (collect.yml, at 7 and 37 minutes past each hour), any open page nudges it too, and Vercel's own schedule calls it (<code>/api/collect</code>) at 12:15 and 21:45 UTC as a backstop.{" "}
        {lanes === true ? "The five lanes are switched on: each lane runs its own steps in the same window." : lanes === false ? "The five lanes are switched off, so the single collector runs every step." : ""}
      </p>
      <p className="mt-1 text-muted">
        GitHub Actions runs again since the repository went public on 12 December 2026. From 8 to 12 December no Actions run started, because of a billing failure on GitHub, so the daily health check, the source watch, the saved copies and the macro snapshot all stopped while the site still said it was healthy. The checks below now show that kind of stop within hours. The collector also runs the daily health check itself when GitHub has not run it for 26 hours, and keeps its own saved copies of the Under $10 lists and the Explosive board in the database.
      </p>
    </div>
  );
}

function Row({ r }: { r: StatusViewRow }) {
  return (
    <li className="min-w-0 break-words px-4 py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wider ${STATE_STYLE[r.state] ?? "border-border text-muted"}`}>{r.stateWords}</span>
        <span className="font-medium">{r.name}</span>
        <span className="text-xs text-muted">
          newest {r.newestAt ? `${when(r.newestAt)}${r.ageHours != null ? `, ${age(r.ageHours)}` : ""}` : "none"}
          {r.lag != null ? `; ${r.lag} session${r.lag === 1 ? "" : "s"} behind` : ""}
          {r.lateAt ? <span className={Date.parse(r.lateAt) <= Date.now() ? "text-down" : ""} data-late-at={r.lateAt}>{Date.parse(r.lateAt) <= Date.now() ? `; late since ${when(r.lateAt)}` : `; next due by ${when(r.lateAt)}`}</span> : null}
        </span>
      </div>
      <p className="mt-0.5 text-muted">{r.what}</p>
      <p className="mt-0.5 text-xs text-muted">
        Rule: {r.rule}. {r.coverage ? `Covers ${r.coverage}. ` : ""}Read by: {r.usedBy}. From: {r.source}.
      </p>
      {r.waiting && <p className="mt-0.5 text-xs text-muted">Waiting for: {r.waiting}.</p>}
      {r.nulls && <p className="mt-0.5 text-xs text-muted">{r.nulls}.</p>}
      {r.findings.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-xs">
          {r.findings.map((f) => (
            <li key={f.id} className={f.level === "amber" ? "text-primary" : "text-down"}>{f.text}</li>
          ))}
        </ul>
      )}
      {r.state !== "fresh" && <p className="mt-0.5 text-xs">What to do: {r.action}.</p>}
    </li>
  );
}

/**
 * tabs17: every feed the collector keeps on a schedule, with its last read and when it is due; late ones first, in red,
 * with when they turned late. Feeds read only when a page asks have no due time and are counted, not listed.
 */
function FeedScheduleFold() {
  const fetchSchedule = useServerFn(loadFeedSchedule);
  const [v, setV] = useState<FeedScheduleView | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    fetchSchedule()
      .then((x) => on && setV(x))
      .catch(() => on && setV(null));
    return () => {
      on = false;
    };
  }, [fetchSchedule]);
  const late = v ? v.rows.filter((r) => r.late).length : 0;
  return (
    <Fold summary="Every scheduled feed: last read and when it is due" hint={v === undefined ? "reading…" : v === null ? "could not be read just now" : late ? `${late} late of ${v.rows.length}` : `all ${v.rows.length} on time`} className="rounded-xl border border-border bg-surface">
      {v && (
        <>
          <p className="mb-2 text-xs text-muted">Read by the collector on its own cadence (due one cadence after the last read, late past two) or written by a collector step (due and late at its limit). {v.onView} more are read only when a page asks, so they have no due time.</p>
          <ul className="space-y-0.5 text-xs">
            {v.rows.map((r) => (
              <li key={r.key} className={r.late ? "text-down" : r.dueAt && Date.parse(r.dueAt) <= Date.now() ? "text-primary" : "text-muted"}>
                <span className="font-medium">{r.key}</span>: {r.lastRead ? `read ${when(r.lastRead)}` : "never read"}
                {r.state === "paused" ? `; paused after a refusal, asked again ${when(r.dueAt)}` : r.late ? `; late${r.lateAt ? ` since ${when(r.lateAt)}` : ""}` : r.dueAt ? `; ${Date.parse(r.dueAt) <= Date.now() ? "overdue since" : "due"} ${when(r.dueAt)}${r.lateAt && r.lateAt !== r.dueAt ? `, late after ${when(r.lateAt)}` : ""}` : ""}
              </li>
            ))}
          </ul>
        </>
      )}
    </Fold>
  );
}

const LINE_STYLE: Record<string, string> = { red: "text-down", amber: "text-primary", green: "text-muted" };

/**
 * The System section (infra-b, 2026-12-14): the database's size and health from the last daily check, the busiest
 * outside hosts with the part of the site that asked them, quotas past their watch line, Marketstack's pace and the
 * every-stock step, on one list. Store reads only.
 */
function SystemBlock() {
  const fetchSystem = useServerFn(loadSystemView);
  const [sys, setSys] = useState<SystemView | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    fetchSystem()
      .then((v) => on && setSys(v))
      .catch(() => on && setSys(null));
    return () => {
      on = false;
    };
  }, [fetchSystem]);
  const look = sys ? sys.lines.filter((l) => l.level !== "green").length : 0;
  return (
    <Fold summary="System: database, request load, Marketstack" hint={sys === undefined ? "reading…" : sys === null ? "could not be read just now" : look ? `${look} to look at` : "nothing to look at"} className="rounded-xl border border-border bg-surface">
      {sys && (
        <>
          <p className="mb-2 text-xs text-muted">
            Database figures are from the daily database check{sys.databaseAt ? ` (${when(sys.databaseAt)})` : ""}; request counts are what the site's servers wrote down in the last 24 hours, a floor. A caller is the part of the site that was running when a request left: a page (by its server function's id), the collector's tick, or a scheduled job.
          </p>
          <ul className="space-y-1 text-xs">
            {sys.lines.map((l) => (
              <li key={l.id} className={LINE_STYLE[l.level] ?? "text-muted"}>
                {l.text}
              </li>
            ))}
          </ul>
        </>
      )}
    </Fold>
  );
}

export function DataStatusBlock() {
  const fetchView = useServerFn(loadDataStatusView);
  const [view, setView] = useState<DataStatusView | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let on = true;
    setView(undefined);
    fetchView()
      .then((v) => on && setView(v))
      .catch(() => on && setView(null));
    return () => {
      on = false;
    };
  }, [fetchView, attempt]);
  const rows = view ? [...view.rows].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)) : [];
  const needs = rows.filter((r) => r.state !== "fresh" || r.findings.length > 0);
  const fine = rows.filter((r) => r.state === "fresh" && r.findings.length === 0);
  const lateMen = view ? view.deadMen.filter((c) => !c.ok) : [];
  return (
    <section id="data-status" className="scroll-mt-28 space-y-3">
      <div className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">Data status: is each store fresh, complete and sane?</h2>
          <p className="mt-0.5 text-xs text-muted">
            {view === undefined ? "Reading the store…" : view === null ? "The data status could not be read just now." : `${view.sentence} Checked ${when(view.at)}.`}
            {view === null && (
              <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-2 inline-flex min-h-9 items-center rounded-md border border-border px-3 text-primary hover:bg-surface-2">
                Try again
              </button>
            )}
          </p>
        </div>
        {view && view.stuck && view.stuck.items.length > 0 && (
          <div className="border-b border-border px-4 py-2 text-sm">
            <p className="font-medium text-down">Stuck: {view.stuck.items.length} (newest copy past twice its expected cadence, or due with nothing scheduled to rebuild it)</p>
            <ul className="mt-1 space-y-0.5 text-xs">
              {view.stuck.items.map((s) => (
                <li key={`${s.kind}:${s.id}`}>{s.text}</li>
              ))}
            </ul>
          </div>
        )}
        {/* tabs24: the stores needing a look (about 1,740 px wide, 3,550 px on a phone) arrived under the heading and
            pushed the coverage, live-check and feed lines off the screen (sources/status 0.42 wide, live check
            50734319098); while the store is read, a screen's height is held for them. */}
        {view === undefined && <div className="min-h-[100dvh]" data-status-held aria-hidden="true" />}
        {view && (
          <>
            {needs.length > 0 ? (
              // tabs34: sources/status was 13,722 px on a phone (live check 04:42); a phone starts with the five
              // stores most in need (the list is sorted worst first) and the rest a tap away; a computer draws all.
              <PhoneList first={5} total={needs.length} noun="stores that need a look" className="divide-y divide-border">
                {needs.map((r) => (
                  <Row key={r.id} r={r} />
                ))}
              </PhoneList>
            ) : (
              <p className="px-4 py-3 text-sm text-muted">Every dataset is fresh and no validity rule found anything.</p>
            )}
            {fine.length > 0 && (
              <Fold summary="Fresh, nothing found" hint={`${fine.length} datasets`} className="border-t border-border" inset>
                <ul className="-mx-4 divide-y divide-border">
                  {fine.map((r) => (
                    <Row key={r.id} r={r} />
                  ))}
                </ul>
              </Fold>
            )}
            {view.changes.length > 0 && (
              <Fold summary="Changes in the last week" hint={`${view.changes.length} times a store changed state`} className="border-t border-border" inset>
                <ul className="space-y-0.5 text-xs text-muted">
                  {view.changes.map((c) => (
                    <li key={`${c.dataset}-${c.at}`}>
                      {when(c.at)}: {view.rows.find((r) => r.id === c.dataset)?.name ?? c.dataset} went from {c.from} to {c.to}.
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
          </>
        )}
      </div>

      <FeedScheduleFold />

      <ModelHealthBlock />

      <ScreenerCoverageLine />

      {view && <CollectionLine lanes={view.lanes} />}

      <LiveCheckLine />
      <SloPanel />
      <AccuracyCheckLine />

      <ActionsRunsLine />

      <ClientErrorsLine />

      <TabOpensLine />

      <SystemBlock />

      {view && (
        <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
          <p className="font-medium">
            The site's checks on itself: {lateMen.length ? `${lateMen.length} late` : "all on time"}
          </p>
          <p className="mt-0.5 text-xs text-muted">Each job that writes a verdict or a saved copy on a schedule, and how old its last one is. A late one shows amber on the health check; it never turns the site's status red, because a job that runs elsewhere cannot be mended by the collector.</p>
          {/* tabs34: the late ones first and alone; the jobs on time (most of the list, every day) wait behind one line. */}
          {lateMen.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs" data-late-checks="">
              {lateMen.map((c) => (
                <li key={c.id} className="text-primary">
                  {c.text}
                </li>
              ))}
            </ul>
          )}
          {view.deadMen.length > lateMen.length && (
            <Fold summary="On time" hint={`${view.deadMen.length - lateMen.length} checks`} className="mt-1">
              <ul className="space-y-0.5 text-xs">
                {view.deadMen.filter((c) => c.ok).map((c) => (
                  <li key={c.id} className="text-muted">
                    {c.text}
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </div>
      )}

      {view && (
        <Fold summary="Every request budget, on one list" hint={`${view.budgets.length} providers; ${view.budgets.filter((b) => b.level === "amber").length} past 80%`} className="rounded-xl border border-border bg-surface">
          <p className="mb-2 text-xs text-muted">
            Two counts are kept. The provider's published limit is checked against what the site counted (this enforces nothing). The site's own cap is taken before each request, so a request past it is never sent. Key names are the names looked for, never a key's value.
          </p>
          <div className="max-h-[28rem] overflow-auto">
            {/* tabs37: the provider stays in view while its key, limits and use scroll sideways on a phone. */}
            <table className="first-frozen w-full min-w-[40rem] text-left text-xs">
              {/* z-10: the header stays over the frozen provider cells when the list scrolls up inside its box. */}
              <thead className="sticky top-0 z-10 bg-surface text-muted">
                <tr>
                  <th className="py-1 pr-2 font-medium">Provider</th>
                  <th className="py-1 pr-2 font-medium">Key</th>
                  <th className="py-1 pr-2 font-medium">Published limit</th>
                  <th className="py-1 pr-2 font-medium">Site's cap</th>
                  <th className="py-1 text-right font-medium">Used</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {view.budgets.map((b) => (
                  <tr key={b.id} className={b.level === "amber" ? "text-primary" : ""}>
                    <td className="py-1 pr-2 align-top">{b.name}</td>
                    <td className="py-1 pr-2 align-top">{b.keyNames.length ? `${b.keyNames.join(" or ")}: ${b.keySet == null ? "–" : b.keySet ? "found" : "not set"}` : "no key"}</td>
                    <td className="py-1 pr-2 align-top">{b.published ?? "–"}</td>
                    <td className="py-1 pr-2 align-top">{b.siteCap ?? "none kept (the reader paces itself)"}</td>
                    <td className="py-1 text-right align-top font-mono tabular-nums">{b.used}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      )}

      {view && view.quarantine && (
        <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
          <p className="font-medium">
            Turned away at the door, last 7 days: {view.quarantine.length ? `${view.quarantine.reduce((a, q) => a + q.n, 0).toLocaleString("en-US")} rows` : "none"}
          </p>
          <p className="mt-0.5 text-xs text-muted">Rows a source sent that broke its store's declared shape or a guard (a missing field, an impossible price or share count, a special dividend read as regular, a date in the future). They were never stored in the live tables; each is kept with its reason. For the bet lists, a row kept with one field emptied (a price that cannot be a chance) is counted here too, marked "kept". A whole feed read turned away by its checks shows as feed:name (the last good copy stayed).</p>
          {view.guards && view.guards.some((g) => g.guard !== "door") && (
            <p className="mt-1 text-xs">
              By check: {view.guards.map((g) => `${g.guard === "door" ? "store shape" : g.guard} ${g.n.toLocaleString("en-US")}`).join(", ")}
            </p>
          )}
          {view.quarantine.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs">
              {view.quarantine.map((g) => (
                <li key={g.source}>
                  <span className="font-medium">{g.source}</span>: {g.n.toLocaleString("en-US")}, newest {g.newest} UTC
                  <ul className="ml-3 text-muted">
                    {g.stores.map((q) => (
                      <li key={q.dataset}>
                        into {q.dataset}: {q.n.toLocaleString("en-US")} ({q.reasons.join("; ")})
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {view && view.reconcile && (
        <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
          <p className="font-medium">The same figure in every store, compared each night</p>
          <p className="mt-0.5 text-xs text-muted">{reconcileSentence(view.reconcile)}</p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {view.reconcile.kinds.map((k) => (
              <li key={k.kind} className={k.apart > 0 ? "text-down" : undefined}>
                {k.label} ({k.tolerance}): {k.compared.toLocaleString("en-US")} compared, {k.apart} apart
                {k.top.length > 0 && <span className="text-muted">; widest: {k.top.slice(0, 3).map((a) => `${a.subject} (${a.copies.map((c) => `${c.where} ${c.value}`).join(", ")})`).join("; ")}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {view && view.repoFiles && (
        <Fold summary="Files built in the repo: when each was last built" hint={`${view.repoFiles.files.filter((f) => f.state === "stuck").length} stuck of ${view.repoFiles.files.length}`} className="rounded-xl border border-border bg-surface">
          <ul className="space-y-0.5 px-4 py-2 text-xs">
            {view.repoFiles.files.map((f) => (
              <li key={f.id} className={f.state === "stuck" ? "text-down" : f.state === "due" ? "text-primary" : undefined}>
                {f.state}: {f.text}
              </li>
            ))}
          </ul>
        </Fold>
      )}

      {view && view.freshness && (
        <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
          <p className="font-medium">Freshness, source to page</p>
          <p className="mt-0.5 text-xs text-muted">
            For each tab: how old the source's own figure was when it was stored (measured at each write, median of the last day), how long since the store was last written (now), and the longest the page's read path may hold a copy (declared from the code). "Slowest" is the slower of the two delay hops.
          </p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {view.freshness.tabs
              .filter((t) => t.sources.some((s) => s.toStoreMs != null) || t.pageHoldMs > 0)
              .map((t) => (
                <li key={t.tab}>
                  <span className="font-medium">{t.tab}</span>:{" "}
                  {t.sources
                    .filter((s) => s.toStoreMs != null || s.storeAgeMs != null)
                    .map((s) => `${s.label}: source → store ${msText(s.toStoreMs)}${s.toStoreMaxMs != null ? ` (at most ${msText(s.toStoreMaxMs)})` : ""}, stored ${msText(s.storeAgeMs)} ago`)
                    .join("; ")}
                  {`; store → page ${t.pageHoldMs ? `up to ${msText(t.pageHoldMs)}` : "none (read on open)"}`}
                  {t.slowest && <span className="text-muted">{` · slowest: ${t.slowest.hop}, ${msText(t.slowest.ms)}`}</span>}
                </li>
              ))}
          </ul>
          {view.freshness.hops.length === 0 && <p className="mt-1 text-xs text-muted">No source → store lag recorded yet: the first figures arrive with the next collector run after this release.</p>}
        </div>
      )}

      {view && view.healthCallers && view.healthCallers.length > 0 && (
        <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
          <p className="font-medium">Who asked the health check, last 24 hours</p>
          <p className="mt-0.5 text-xs text-muted">Counted by kind only (no address or browser id). "chip" is the header's shared one-minute answer; "detail" runs every check.</p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {view.healthCallers.map((c) => (
              <li key={`${c.caller}|${c.kind}`}>
                {c.caller}, {c.kind}: {c.n.toLocaleString("en-US")}
              </li>
            ))}
          </ul>
        </div>
      )}

      {view && view.switches.length > 0 && (
        <div className="rounded-xl border border-border bg-surface p-3 text-sm">
          <div className="mb-1 font-medium">Steps waiting for the owner</div>
          <ul className="space-y-1">
            {view.switches.map((w) => (
              <li key={w.name}>
                <span className="font-medium">{w.name}</span>: <span className="text-muted">{w.words}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {view && view.sizes.length > 0 && (
        <Fold summary="Size of each store, and how long it is kept" hint={`${view.sizes.filter((r) => r.bytes > 0).length} stores measured`} className="rounded-xl border border-border bg-surface">
          <p className="mb-2 text-xs text-muted">
            Sizes are measured from the database itself when this page loads. Nothing is deleted by this list: a proposed rule changes only when the owner agrees, in a change of its own.
          </p>
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full min-w-[40rem] text-left text-xs">
              <thead className="sticky top-0 bg-surface text-muted">
                <tr>
                  <th className="py-1 pr-2 font-medium">Store</th>
                  <th className="py-1 pr-2 font-medium text-right">Size</th>
                  <th className="py-1 pr-2 font-medium">Kept today</th>
                  <th className="py-1 pr-2 font-medium">Proposed</th>
                </tr>
              </thead>
              <tbody>
                {view.sizes.map((r) => (
                  <tr key={r.name} className="border-t border-border align-top">
                    <td className="py-1 pr-2">{r.name}</td>
                    <td className="py-1 pr-2 tabular-nums text-right">
                      {r.size}
                      {r.projected && <div className="text-muted">{r.projected}</div>}
                    </td>
                    <td className="py-1 pr-2 text-muted">{r.now}</td>
                    <td className="py-1 pr-2 text-muted">{r.proposed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      )}

      {view && view.unused.length > 0 && (
        <Fold summary="Stored and read by nothing yet" hint={`${view.unused.length} datasets`} className="rounded-xl border border-border bg-surface">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {view.unused.map((u) => (
              <li key={u.name}>
                <span className="font-medium">{u.name}</span>: <span className="text-muted">{u.usedBy}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </section>
  );
}

/**
 * screener2 stage B (owner 2026-12-20: "make sure the screener covers every single stock we have"): every store holding
 * a US price against the Screener's rows, with what was left out and why. One kv read.
 */
function ScreenerCoverageLine() {
  const fetchCounts = useServerFn(loadEveryCounts);
  const [got, setGot] = useState<Awaited<ReturnType<typeof loadEveryCounts>> | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    fetchCounts().then((v) => on && setGot(v)).catch(() => on && setGot(null));
    return () => {
      on = false;
    };
  }, [fetchCounts]);
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3" data-screener-coverage>
      <h2 className="text-sm font-medium">Screener coverage: every US stock the site holds a price for</h2>
      <p className="mt-0.5 text-xs text-muted">
        {got === undefined ? "Reading the store…" : got?.recon ?? "Not checked yet: the check runs at the end of the Screener's next full pass, at most every six hours."}
      </p>
      {got?.reconBefore && <p className="mt-0.5 text-xs text-muted">The first check: {got.reconBefore}</p>}
    </div>
  );
}
