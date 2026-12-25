// uiux9 item 1 (owner yes 2026-12-25: Today's lead card shows Best plays only): the card above Today's open buying
// windows. It shows only signals that earned a Best plays place (best-plays.ts, read the way the Best plays card and
// e2e2's windows card read it); while none has, it says so in one line and points to the windows list below it. No
// candidates here (they stay on the Buying windows tab's Best plays card, labelled "not best plays"). No sizing, no orders.
import { Panel, PanelHeader, PanelLink } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { TestLink } from "@/components/ui/site-link";
import { useVerdicts } from "@/components/verdict-line";
import { bestPlaysState, SURVIVOR_FREE_TESTS } from "@/lib/best-plays";
import { m6RegisterFdr } from "@/lib/m6-register-fdr-results";
import { m6NextOpenResults } from "@/lib/m6-next-open-results";
import { m7VolMatchedResults } from "@/lib/m7-vol-matched-results";
import { todayLead } from "@/lib/uiux9/lead";

/** Brings Today's open-windows card into view (the desk card "today:windows"); `onGo` opens its tab when it is not drawn. */
function toWindows(onGo: () => void) {
  const el = typeof document === "undefined" ? null : document.querySelector<HTMLElement>('[data-card="today:windows"]');
  if (el && !el.hidden) el.scrollIntoView({ block: "start", behavior: "smooth" });
  else onGo();
}

export function TodayBestPlays({ onGo }: { onGo: () => void }) {
  const v = useVerdicts([...SURVIVOR_FREE_TESTS]);
  const state = bestPlaysState(m6RegisterFdr, m6NextOpenResults, SURVIVOR_FREE_TESTS.map((id) => ({ registerId: id, verdict: v[id]?.verdict ?? "not yet run" })), m7VolMatchedResults);
  const lead = todayLead(state);
  return (
    <Panel tone="accent" label="Best plays" className="today-best-plays">
      <PanelHeader tone="accent" eyebrow="Best plays · not advice" title={lead.title}>
        {lead.earned ? null : "A place needs a pass on companies that later failed and a pass that survives the correction across every idea the register tried."}
      </PanelHeader>
      {lead.earned ? (
        <ul className="divide-y divide-border px-4 text-sm sm:px-5" data-best-plays-earned={lead.ids.length}>
          {lead.ids.map((id) => (
            <li key={id} className="py-2"><TestLink id={id}>{id}</TestLink></li>
          ))}
        </ul>
      ) : null}
      <Fold summary={lead.earned ? "How a place is earned" : "Why nothing has earned a place"} hint="the register's correction">
        <p className="text-muted">{state.reason} <TestLink id={m6RegisterFdr.registerId}>How the correction counts</TestLink></p>
      </Fold>
      <PanelLink onClick={() => toWindows(onGo)}>{lead.windowsLink}</PanelLink>
    </Panel>
  );
}
