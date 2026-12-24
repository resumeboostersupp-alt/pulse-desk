import { useEffect, useState, type ReactNode } from "react";
import ackFile from "../../scripts/health-alert-ack.json";
import { readHealthChip } from "@/lib/health-chip-client";
import { healthItems, type HealthItem } from "@/lib/site-health";
import { feedFix, statusGroups, type StatusRow } from "@/lib/site-status";
import type { HealthBody } from "@/lib/feed-chip";
import { Fold } from "@/components/ui/fold";

// tabs32 (owner 2026-12-22: "3 feeds late", "Health: 13 red", "2 to fix" on the header, and nowhere that said which,
// since when or what fixes it): every item behind the header's three chips on one page, Tests › Health. Each row says
// what it is, how long it has lasted in its own words, and what fixes it; items waiting on an owner decision
// (scripts/health-alert-ack.json, read as the Health alert reads it) are listed apart with the reason and the expiry day.
// The daily check's own list stays under this panel (HealthPanel, #daily-check). Reads the same shared header answer
// (health-chip-client.ts), so opening this page asks nothing new.

export const SITE_STATUS_ANCHOR = "site-status";
export const ACK_FILE: unknown = ackFile;
export const todayUtc = () => new Date().toISOString().slice(0, 10);

/** The header's shared health answer as items and the raw body (null while it is read). */
export function useHealthAnswer(): { items: HealthItem[]; body: HealthBody | null; status: number | null } | null {
  const [got, setGot] = useState<{ items: HealthItem[]; body: HealthBody | null; status: number | null } | null>(null);
  useEffect(() => {
    let alive = true;
    void readHealthChip().then(({ body, status }) => alive && setGot({ items: healthItems(body, status), body: body && typeof body === "object" ? (body as HealthBody) : null, status }));
    return () => {
      alive = false;
    };
  }, []);
  return got;
}

/** Rows each "what fixes it" group shows on a phone before its "Show N more" button (the class above hides the third on). */
export const PHONE_ROWS = 2;
/** A "what fixes it" line longer than this is cut to two lines on a phone until its group is opened. */
export const PHONE_FIX_CHARS = 90;

const DOT: Record<string, string> = { red: "bg-down", amber: "bg-primary", green: "bg-up" };

function Row({ r }: { r: StatusRow }) {
  // tabs33: an owner decision's reason (often six lines on a phone) is cut to two there until tapped.
  const [whole, setWhole] = useState(false);
  return (
    <li className="flex gap-2 py-1.5 text-sm" data-status-item={r.id}>
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[r.level] ?? "bg-muted"}`} aria-hidden="true" />
      <span className="min-w-0">
        <span className="sr-only">{r.level}: </span>
        {r.text || r.id}
        {r.since ? <span className="whitespace-nowrap text-xs text-muted"> · how long: {r.since}</span> : null}
        <span className="ml-1 font-mono text-[11px] text-muted">{r.id}</span>
        {r.ack ? (
          <>
            <span className={`mt-0.5 block text-xs ${whole ? "" : "max-sm:line-clamp-2"}`} data-status-ack="">
              <span className="text-muted">Owner decision (until {r.ack.expires}): </span>
              {r.ack.reason}
            </span>
            {whole ? null : (
              <button type="button" onClick={() => setWhole(true)} className="min-h-11 text-xs text-primary underline underline-offset-2 sm:hidden">
                Read the whole decision
              </button>
            )}
          </>
        ) : null}
      </span>
    </li>
  );
}

/** Rows that share what fixes them are listed under it once (five refusing sources share one line, not five). */
function ByFix<T>({ rows, fix, children }: { rows: readonly T[]; fix: (r: T) => string; children: (r: T) => ReactNode }) {
  const groups = new Map<string, T[]>();
  for (const r of rows) groups.set(fix(r), [...(groups.get(fix(r)) ?? []), r]);
  // tabs33: on a phone each group shows its first PHONE_ROWS rows and two lines of what fixes them, with a button for the rest (the panel was 3,176 px
  // tall at 360 px with the live answer of 2026-12-23 04:00 UTC); a computer shows every row.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  return (
    <div className="divide-y divide-border">
      {[...groups].map(([todo, list]) => (
        <div key={todo} className="py-1.5">
          <ul className={open.has(todo) ? undefined : "max-sm:[&>li:nth-child(n+3)]:hidden"} data-status-group="">{list.map(children)}</ul>
          {todo ? (
            <p className={`ml-4 text-xs ${open.has(todo) ? "" : "max-sm:line-clamp-2"}`}>
              <span className="text-muted">What fixes {list.length === 1 ? "it" : `these ${list.length}`}: </span>
              {todo}
            </p>
          ) : null}
          {(list.length > PHONE_ROWS || todo.length > PHONE_FIX_CHARS) && !open.has(todo) ? (
            <button type="button" onClick={() => setOpen((cur) => new Set([...cur, todo]))} className="ml-4 min-h-11 text-xs text-primary underline underline-offset-2 sm:hidden" data-status-more="">
              {list.length > PHONE_ROWS ? `Show ${list.length - PHONE_ROWS} more and what fixes them` : "Show what fixes it"}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function SiteStatusPanel({ className = "" }: { className?: string }) {
  const got = useHealthAnswer();
  const box = `rounded-lg border border-border bg-surface px-3 py-2 ${className}`;
  // tabs43: the panel lands about 1,140 px tall on a wide screen with the usual handful of reds (it held 160 px, and the
  // daily check under it was pushed off the screen: report/health 0.205 wide, live check 51649636461). It holds 36rem,
  // about half that, so an all-green answer does not leave a tall gap either.
  if (!got) return <p id={SITE_STATUS_ANCHOR} className={`${box} min-h-[36rem] scroll-mt-28 text-sm text-muted`}>Reading the site's health check…</p>;
  const g = statusGroups(got.items, ACK_FILE, todayUtc());
  const problems = got.body?.feeds?.problems ?? [];
  return (
    <section id={SITE_STATUS_ANCHOR} aria-label="Site status" className={`scroll-mt-28 ${box}`}>
      <h2 className="font-medium">What the header's chips count</h2>
      <p className="mt-1 text-xs text-muted">
        {g.toFix.length} red to fix, {g.waiting.length} waiting on an owner decision, {g.amber.length} amber, {problems.length} {problems.length === 1 ? "feed" : "feeds"} late or failing. Read from the site's health check (/api/health), the same answer the header reads. Red items not waiting on a decision fail the two-hourly Health alert, which emails the owner.
      </p>
      {g.toFix.length > 0 && (
        <div className="mt-2" id="status-red">
          <h3 className="t-label">Red: to fix ({g.toFix.length})</h3>
          <ByFix rows={g.toFix} fix={(r) => r.todo}>{(r) => <Row key={r.id} r={r} />}</ByFix>
        </div>
      )}
      {g.waiting.length > 0 && (
        <div className="mt-2" id="status-owner">
          <h3 className="t-label">Waiting on an owner decision ({g.waiting.length})</h3>
          <ul className="divide-y divide-border">{g.waiting.map((r) => <Row key={r.id} r={r} />)}</ul>
        </div>
      )}
      {g.expiredAcks.length > 0 && <p className="mt-2 text-xs text-warn">{g.expiredAcks.length === 1 ? "An owner decision's acknowledgement has" : `${g.expiredAcks.length} acknowledgements have`} expired, so {g.expiredAcks.length === 1 ? "its item counts" : "their items count"} as red again: {g.expiredAcks.map((a) => `${a.id} (expired ${a.expires})`).join(", ")}.</p>}
      {problems.length > 0 && (
        <div className="mt-2" id="status-feeds">
          <h3 className="t-label">Feeds late or failing ({problems.length})</h3>
          <ByFix rows={problems} fix={(p) => feedFix(p, got.items).fix}>
            {(p) => (
              <li key={p.key} className="flex gap-2 py-1 text-sm" data-status-feed={p.key}>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${p.state === "late" ? "bg-warn" : "bg-down"}`} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="sr-only">{p.state}: </span>
                  {p.text}
                </span>
              </li>
            )}
          </ByFix>
        </div>
      )}
      {g.amber.length > 0 && (
        <Fold summary="Amber" hint={`${g.amber.length}, reported, never failing`} className="mt-2" inset>
          <ByFix rows={g.amber} fix={(r) => r.todo}>{(r) => <Row key={r.id} r={r} />}</ByFix>
        </Fold>
      )}
      {!g.toFix.length && !g.waiting.length && !g.amber.length && !problems.length && <p className="mt-2 text-sm text-muted">Every check is green and every judged feed is on time.</p>}
      <p className="mt-2 text-xs text-muted">The daily check's own list, with the day each item turned red, is under this panel.</p>
    </section>
  );
}
