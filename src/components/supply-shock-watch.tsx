import { useServerFn } from "@tanstack/react-start";
import { useFeed, when, day, dash } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { loadSupplyShockFn, type PhysicalLine, type SupplyShockView } from "@/lib/supply-shock.functions";
import { ruleLabel, type ShockGroup, type WatchRow } from "@/lib/supply-shock";
import { signedFixed } from "@/lib/signed-text";

// The Commodities tab's "Supply-shock watch" (2026-12-07): a row per commodity with how many headlines this week use
// supply-disruption words, against that commodity's own usual count once there is one, the leading headlines and the
// physical figures beside it. It leads with the plain answer to "will the price go up or down?" from the registered
// test 2026-12-07-commodity-shock-headlines-forward, which is not judged yet. Headline counts, not a forecast.

const ext = { target: "_blank", rel: "noreferrer", className: "underline underline-offset-2" } as const;

/** The plain answer and how far to trust it, from the test's state. */
function Answer({ v }: { v: SupplyShockView }) {
  const r = v.record;
  let lead: string;
  let trust: string;
  if (!r.judged) {
    lead = "Will these headlines tell you if a price goes up or down? Not yet: nobody knows.";
    trust = `Untested. Whether a burst of supply-shock headlines comes before a rise or fall in the commodity's price is a test written down before any result; it starts with the ${day(v.collecting.since)} news day and has not been judged (${r.surges} burst${r.surges === 1 ? "" : "s"} recorded so far).`;
  } else if (r.verdict === "did not pass" || r.verdict === "too few to tell") {
    lead = "These headlines cannot tell you which way a price goes.";
    trust = r.verdict === "did not pass" ? "Tested, no edge: after a burst of shock headlines, prices moved about as they usually do." : "Tested, too few bursts to tell.";
  } else {
    lead = r.said;
    trust = r.verdict === "passed" ? "Passed its registered test." : "Passed part of its registered test; the parts that did not pass are listed below.";
  }
  return (
    <div className="space-y-1">
      <p className="text-base font-semibold">{lead}</p>
      <p className="text-sm text-muted">{trust}</p>
      <p className="text-sm font-medium">Headline counts, not a forecast.</p>
    </div>
  );
}

/** A bar from calm to busy: today's count against the usual once there is a usual, else this week's count. */
function Heat({ row }: { row: WatchRow }) {
  const pct = Math.round(row.heat * 100);
  const color = row.heat >= 0.5 ? "bg-down" : row.heat >= 0.2 ? "bg-warn" : "bg-muted/50";
  const tip = row.base.z != null ? `Today ${row.today} shock headlines; usually ${row.base.mean?.toFixed(1)} a day over the last ${row.base.days} days (${signedFixed(row.base.z, 1)} spreads above usual). Full bar = 4 spreads above.` : `This week ${row.week} shock headlines. Until 30 days of counts exist the bar shows the week's count (full bar = 20).`;
  return (
    <div className="h-2 w-full rounded-full bg-surface-2" title={tip} aria-label={tip}>
      <div className={`h-2 rounded-full ${color}`} style={{ width: `${Math.max(pct, row.week || row.relief7 ? 3 : 0)}%` }} />
    </div>
  );
}

const KIND_WORD = { shock: "disruption", relief: "relief", mixed: "both", none: "" } as const;
const KIND_CLASS = { shock: "text-down", relief: "text-up", mixed: "text-muted", none: "text-muted" } as const;

function Physical({ lines }: { lines: PhysicalLine[] | undefined }) {
  if (!lines?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-bg px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Does the physical side agree?</p>
      <ul className="mt-1 space-y-1 text-xs">
        {lines.map((l, i) => (
          <li key={i}>
            <a href={`#${l.anchor}`} className="underline underline-offset-2">{l.label}</a>: <span className="font-mono">{l.value}</span> <span className="text-muted">{l.compare}</span>
            <span className="text-muted"> · {l.source}, {l.asOf ? day(l.asOf.length > 10 ? l.asOf.slice(0, 10) : l.asOf.length === 7 ? `${l.asOf}-15` : l.asOf) : dash}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ row, collecting }: { row: WatchRow; collecting: SupplyShockView["collecting"] }) {
  return (
    <li className="space-y-2 rounded-lg border border-border px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <a href={row.yahoo ? `#commod-${row.id}` : undefined} className="font-medium">{row.name}</a>
        <span className="text-xs text-muted">
          <span title="Distinct headlines using supply-disruption words that name this commodity, New York days.">Shock headlines: today {row.today}, this week {row.week}</span>
          {row.relief7 > 0 && <span title="Headlines using relief words (resumes, restarts, ban lifted, bumper crop, glut)."> · relief {row.relief7}</span>}
          {row.mixed7 > 0 && <span title="Headlines with both kinds of words; not counted either way."> · both {row.mixed7}</span>}
        </span>
      </div>
      <Heat row={row} />
      <p className="text-xs text-muted">
        <span title="Compared with this commodity's own count on each of its previous days (up to 90), once 30 days exist.">
          Against its usual: {row.base.z != null ? `${row.base.z >= 0 ? "+" : "−"}${Math.abs(row.base.z).toFixed(1)} spreads (usual ${row.base.mean?.toFixed(1)} a day)${row.base.surge ? " · a burst" : ""}` : `collecting since ${day(collecting.since)} (${row.base.days} of ${collecting.need} days)`}
        </span>
        {row.toneLabel !== "–" && (
          <span title="Shock headlines against relief headlines this week: mostly disruption, mixed, or mostly relief. Describes the words, not the price."> · words this week: {row.toneLabel}</span>
        )}
        {row.regions.length > 0 && <span> · where: {row.regions.map((r) => r.id).join(", ")}</span>}
      </p>
      {row.headlines.length > 0 && (
        <ul className="space-y-1 text-sm">
          {row.headlines.map((h, i) => (
            <li key={i}>
              <span className={`text-[11px] ${KIND_CLASS[h.kind]}`}>{KIND_WORD[h.kind]}</span>{" "}
              <a href={h.url} {...ext}>{h.title}</a>
              <span className="block text-[11px] text-muted">
                {h.outlet}, {when(h.at)} · {h.rules.map(ruleLabel).join(", ")}
                {h.alsoUnder?.length ? ` · also listed under ${h.alsoUnder.join(", ")}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The Commodities tab's group chips name groups differently; this maps each chip to the watch's groups. */
export const CHIP_TO_SHOCK: Record<string, ShockGroup[]> = {
  Energy: ["Crude and products", "Natural gas and LNG"],
  Metals: ["Metals"],
  "Grains & oilseeds": ["Grains and oilseeds", "Fertilizer"],
  Softs: ["Softs"],
  "Livestock & dairy": ["Livestock and dairy"],
  Lumber: ["Lumber"],
};

export function SupplyShockWatch({ only }: { only?: string } = {}) {
  const v0 = useFeed(useServerFn(loadSupplyShockFn), 10 * 60_000);
  const keep = only ? CHIP_TO_SHOCK[only] : undefined;
  const v = v0 && keep ? { ...v0, rows: v0.rows.filter((r) => keep.includes(r.group)) } : v0;
  if (v === undefined) return <section className="min-h-[56rem] rounded-xl border border-border bg-surface p-4 text-sm text-muted">Reading the supply-shock watch…</section>;
  if (v === null) return <section className="rounded-xl border border-border bg-surface p-4 text-sm text-muted">The supply-shock watch could not be read just now.</section>;
  const active = v.rows.filter((r) => r.week + r.relief7 + r.mixed7 > 0);
  const quiet = v.rows.filter((r) => r.week + r.relief7 + r.mixed7 === 0);
  const groups = [...new Set(active.map((r) => r.group))] as ShockGroup[];
  return (
    <section id="supply-shock" className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <div>
        <h3 className="text-base font-semibold">Supply-shock watch{only ? ` · ${only}` : ""}</h3>
        <p className="text-xs text-muted">What the news says about supply this week: headlines that use words for a strike, outage, fire, export ban, sanctions, output cut, drought, frost, flood, storm, a shipping chokepoint, a mine accident or a disease, and headlines that say supply is coming back.</p>
      </div>
      <Answer v={v} />
      {v.paused && <p className="text-xs text-down">Google News search is paused since {when(v.paused.at)} ({v.paused.why}); only the site&apos;s own news feeds are read until {v.paused.off ? "a person lifts it" : when(v.paused.until)}.</p>}
      {active.length === 0 ? (
        <p className="text-sm text-muted">No headline this week names {only ? `a ${only.toLowerCase()} commodity` : "a commodity"} with supply-shock or relief words{v.headlines.stored === 0 ? " — nothing has been collected yet; the collector starts with its next run" : ""}.</p>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => (
            <div key={g} className="grid gap-2 lg:grid-cols-[2fr_1fr]">
              <div>
                <h4 className="text-xs font-medium uppercase tracking-wide text-muted">{g}</h4>
                <ul className="mt-1 space-y-2">
                  {active.filter((r) => r.group === g).map((r) => (
                    <Row key={r.id} row={r} collecting={v.collecting} />
                  ))}
                </ul>
              </div>
              <Physical lines={v.physical[g]} />
            </div>
          ))}
        </div>
      )}
      {quiet.length > 0 && <p className="text-xs text-muted">No supply-shock or relief headline this week: {quiet.map((r) => r.name).join(", ")}.</p>}
      <p className="text-[11px] text-muted">
        {v.headlines.stored} headlines kept (last 21 days): {v.headlines.fromGoogle} from Google News search, {v.headlines.fromPipeline} from the site&apos;s own news feeds. Searches this week: {v.headlines.google7d.asked} ({v.headlines.google7d.answered} answered). Last read {when(v.lastRun)}.
      </p>
      <Fold summary="How the watch is made, and how far to trust it" className="rounded-lg border border-border bg-bg">
        <div className="space-y-2 text-xs text-muted">
          <p>
            Headlines come from two places the site already reads: Google News search (sixteen fixed searches, one per commodity group, each at most every six hours, three at most each run, the last two days each) and the site&apos;s own news feeds (Benzinga, CNBC, Nasdaq, press-release and regulator feeds). A headline counts for a commodity when it names it and uses fixed words for a disruption or for relief; copies of the same story count once, on the New York day it was published. A headline with both kinds of words (&quot;exports pick up after pipeline attack&quot;) is shown as &quot;both&quot; and counted neither way. Stories about an incident&apos;s aftermath (insurance, fines, lawsuits) and local accidents (gallons spilled on a road) are left out.
          </p>
          <p>
            Hand check, 2026-12-07: 117 of 134 headlines the final word rules flagged as a supply shock, read by hand on a set not used to write them, really were about a supply disruption or the threat of one (87%). Earlier drafts scored 76% and 69%; the misses (a company named Strike, drilling &quot;strike length&quot;, insurance payouts, supply coming back read as a shock) changed the rules. Relief words: 62 of 76 right (82%). The list is in research/supply-shock-lexicon-check-2026-12-07.json.
          </p>
          <p>
            &quot;Against its usual&quot; compares today&apos;s count with the same commodity&apos;s count on each of its previous days, up to 90, from {day(v.collecting.since)}; it needs 30 days ({v.collecting.days} so far). A burst is 2 spreads above usual with at least 3 headlines. The words line compares this week&apos;s shock and relief headlines; it describes the news, not the price.
          </p>
          <p>
            The test (registered 2026-12-07, before any result): each news day from {day(v.collecting.since)} every commodity&apos;s count is written down after the day ends, before the next price; 5 and 20 trading sessions later its front future&apos;s move is compared with the same commodity&apos;s moves after ordinary days, both which way and how far. Judged at 100 graded bursts or on 2027-12-31. {v.record.said}
          </p>
          {v.record.judged && (
            <ul className="list-disc pl-4">
              {v.record.units.map((u) => (
                <li key={u.label}>
                  {u.label}: {u.verdict.toLowerCase()} ({u.surgeDays} burst days{u.t != null ? `, t ${u.t.toFixed(2)}` : ""})
                </li>
              ))}
            </ul>
          )}
          <p>Not read: paid news wires and terminals (Reuters, Bloomberg, Argus, Platts), which would be the owner&apos;s decision. Nothing here is advice.</p>
        </div>
      </Fold>
    </section>
  );
}
