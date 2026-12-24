import { useEffect, useMemo, useRef, useState } from "react";
import { UntestedChip } from "@/components/ui/untested-chip";
import { allBlank } from "@/lib/table-columns";
import { ingredientsOf, partsPresent, type Ingredient } from "@/lib/explosion-ingredients";
import { useServerFn } from "@tanstack/react-start";
import { loadBreakoutChecklistFor, loadBreakoutRadarBoard, type BreakoutRadarView, type ChecklistLoad, type RadarLoad } from "@/lib/breakout.functions";
import { shareRead } from "@/lib/share-read";
import { loadExploderForwardBoard, type ExploderForwardLoad } from "@/lib/exploder-forward.functions";
import { breakoutResults } from "@/lib/breakout-results";
import { passWord } from "@/lib/sig1/correction";
import { NOT_A_FORECAST, RULES, STAGE_WORDS, UNTESTED, dash, pctText, signedPct, timesText, type RuleId } from "@/lib/breakout-rules";
import { UNTESTED_FLAGS, UNTESTED_WORDS, VOLUME_NOTE, growthLine, growthWhy, type FlagId, type ListKind, type RadarRow } from "@/lib/breakout-forward";
import { KIND_WORDS, RULE_VERSION, breakoutCount, passedRules, ruleStatus, sharpWords, tripped, type RuleStatus } from "@/lib/breakout-status";
import { exploderResults } from "@/lib/exploder-results";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { NOW_HEADER_TITLE, NowCell } from "@/components/ui/now-cell";
import { Fold } from "@/components/ui/fold";
import { Day, Plain, TrustLine } from "@/components/plain/plain";
import { plainChecklist } from "@/lib/plain/say";
import { trustFor, type TrustKind } from "@/lib/plain/trust";

// Breakout checklist (each market page), Breakout watchlist (a preset) and Explosion radar (stocks, coins, futures):
// register entries 2026-12-05-breakout-rules-history and -forward. Every rate shown is read from
// src/lib/breakout-results.ts or the stored forward tally; none is typed in. The only fixed words are the rules'
// registered definitions. No buy or sell words, no sizing, no stops.

const count = (x: number) => x.toLocaleString("en-US");
const money = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? dash : `$${x >= 100 ? x.toFixed(2) : x >= 1 ? x.toFixed(2) : x.toPrecision(3)}`);

/** A rule's state as one of the seven fixed trust kinds (plain reading, 2026-12-12); "not read" is not a test result. */
const RULE_TRUST: Record<Exclude<RuleStatus["state"], "not-read">, TrustKind> = { pass: "passed-past", "no-edge": "failed", "too-few": "too-few", void: "void", untested: "untested" };
/** What a passed breakout rule passed for: coming before sharp rises, and whether it also beat the average return. */
const ruleWhat = (s: RuleStatus) => (s.beatAverage ? "for coming before sharp rises more often than similar stocks" : "for coming before sharp rises more often than similar stocks, not for beating the average return");

function StatusPill({ s }: { s: RuleStatus }) {
  if (s.state === "not-read") return <Pill tone="muted" title={s.statusText}>Not read here</Pill>;
  return <span className="text-xs" title={s.statusText}><TrustLine trust={trustFor(RULE_TRUST[s.state], { what: ruleWhat(s) })} compact /></span>;
}

/** "Before past sharp rises: 25% (any stock 7%); no sharp rise 75% of the time." */
function RatesLine({ s }: { s: RuleStatus }) {
  if (s.state === "untested") return <p className="text-xs text-muted">{UNTESTED}</p>;
  if (s.state === "not-read" || s.hitRate == null) return <p className="text-xs text-muted">{s.statusText}</p>;
  return (
    <p className="text-xs text-muted">
      On history, {sharpWords(s.kind)} followed {pctText(s.hitRate)} of the time (all {s.kind === "equity" ? "stocks" : KIND_WORDS[s.kind].toLowerCase()} on the same days: {pctText(s.baseRate)}); no sharp rise {pctText(s.falseAlarm)} of the time. A fall of 40% followed {pctText(s.collapseRate)} (all: {pctText(s.baseCollapseRate)}).
      {s.fakeoutShare != null ? ` ${pctText(s.fakeoutShare, 0)} of its breakouts closed back under the breakout level within 5 sessions.` : ""} {count(s.flagged)} cases.
    </p>
  );
}

// ------------------------------------------------------------------ checklist

const CHECK_ORDER: FlagId[] = [...RULES.map((r) => r.id), ...UNTESTED_FLAGS];

export function BreakoutChecklist({ id, kind, name }: { id: string; kind: string; name: string }) {
  const fetchCheck = useServerFn(loadBreakoutChecklistFor);
  const [load, setLoad] = useState<ChecklistLoad | null | undefined>(undefined);
  // tabs22: read once per market. The name is only the row's label on the server (readMarket), so the market's name
  // arriving (the symbol, then the company) no longer reads the daily bars a second time; the heading shows the name now.
  const nameRef = useRef(name);
  nameRef.current = name;
  useEffect(() => {
    let alive = true;
    setLoad(undefined);
    fetchCheck({ data: { id, kind, name: nameRef.current } })
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchCheck, id, kind]);
  if (kind === "fx") return null;
  const row = load?.view?.row ?? null;
  const k = (kind === "crypto" || kind === "futures" ? kind : "equity") as ListKind;
  const passed = passedRules(k);
  const bc = row ? breakoutCount(row) : null;
  return (
    <Panel label="Breakout checklist">
      <PanelHeader eyebrow="Breakout checklist" title={`Breakout conditions for ${name}`} aside={row ? <span className="text-xs text-muted">Prices to <Day at={row.barDay} /></span> : null}>
        Which breakout conditions this market meets now. Not a prediction, and no advice.
      </PanelHeader>
      <div className="space-y-3 px-4 py-3 text-sm sm:px-5">
        {load === undefined && <p className="text-muted">Reading the daily bars…</p>}
        {load === null && <p className="text-muted">The checklist did not load.</p>}
        {load?.unavailable && <p className="text-muted">{load.unavailable}</p>}
        {load?.view && !row && <p className="text-muted">{load.view.note ?? "Nothing could be read for this market."}</p>}
        {row && (() => {
          const shown = CHECK_ORDER.filter((fid) => !(row.flags[fid] == null && (ruleStatus(fid, k).state === "not-read" || fid === "episodicPivot")));
          const met = shown.filter((fid) => row.flags[fid]);
          const isPass = (fid: FlagId) => ruleStatus(fid, k).state === "pass";
          return <Plain line={plainChecklist({ symbol: name, total: shown.length, met: met.length, passedTotal: shown.filter(isPass).length, passedMet: met.filter(isPass).length })} className="rounded-md border border-border bg-surface px-3 py-2" />;
        })()}
        {row && (
          <>
            <p className="detail-only">
              <span className="font-medium">{row.stage ? STAGE_WORDS[row.stage] : `Stage: ${dash}`}</span>
              <span className="text-muted"> · relative strength {row.rsPercentile == null ? dash : `${Math.round(row.rsPercentile)} of 100`}{load?.view?.rankedAgainstList ? " (ranked against the board's list)" : ""} · {pctText(row.high252 && row.close ? row.close / row.high252 - 1 : null)} from the year's intraday high · daily range {pctText(row.atrPct)}{row.rvol != null ? ` · volume ${timesText(row.rvol)} its 50-session average` : ""}</span>
            </p>
            {passed.length ? (
              <p className="detail-only text-sm">
                <span className="font-medium">{RULE_VERSION}: </span>
                {bc?.count == null ? dash : `${bc.count} of ${bc.of}`} {passed.length === 1 ? "rule" : "rules"} that passed on history tripped now ({passWord(breakoutResults.registerId)}: the pass could be one of the chance passes across the site's tests). <span className="text-muted">Shown beside the frozen exploder score, never blended into it.</span>
              </p>
            ) : (
              <p className="text-xs text-muted">No breakout rule passed its history test for {KIND_WORDS[k].toLowerCase()}, so none counts toward any score here.</p>
            )}
            <ul className={`divide-y divide-border rounded-lg border border-border ${CHECK_ORDER.some((fid) => row.flags[fid]) ? "" : "detail-only"}`}>
              {CHECK_ORDER.map((fid) => {
                const v = row.flags[fid];
                const s = ruleStatus(fid, k);
                if (v == null && (s.state === "not-read" || fid === "episodicPivot")) return null;
                const setup = (row.setups as Record<string, boolean | null | undefined>)[fid];
                return (
                  <li key={fid} className={`space-y-1 px-3 py-2 ${v ? "" : "detail-only"}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span aria-hidden="true" className={v ? "text-primary" : "text-muted"}>{v == null ? "–" : v ? "●" : "○"}</span>
                      <span className="font-medium">{s.label}</span>
                      <span className="text-muted">{v == null ? "cannot be read" : v ? (row.fires[fid as RuleId] ? `tripped ${row.fires[fid as RuleId]?.day}` : "tripped now") : setup ? "base forming, no breakout yet" : "not now"}</span>
                      <StatusPill s={s} />
                    </div>
                    {v ? <RatesLine s={s} /> : null}
                  </li>
                );
              })}
            </ul>
            <p className="simple-only text-xs text-muted">Simple lists only the conditions met now. Detailed lists every condition with its own test result.</p>
            {k === "equity" && row.extras && (
              <p className="text-xs text-muted">
                {growthLine(row.extras, signedPct)} Days to cover {row.extras.daysToCover == null ? dash : row.extras.daysToCover.toFixed(1)}{row.extras.shortDate ? ` (FINRA, ${row.extras.shortDate})` : ""}. <UntestedChip />
              </p>
            )}
          </>
        )}
        <Fold summary="How this checklist works" hint="what it is and is not" inset>
          <div className="space-y-2 text-xs text-muted">
            <p>{NOT_A_FORECAST}</p>
            <p>{VOLUME_NOTE}</p>
          </div>
        </Fold>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ radar

function useRadar(): RadarLoad | null | undefined {
  const fetchRadar = useServerFn(loadBreakoutRadarBoard);
  const [load, setLoad] = useState<RadarLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    // Shared with the coins card on the Explosive tab (src/lib/share-read.ts).
    shareRead("breakout-radar", () => fetchRadar())
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchRadar]);
  return load;
}

function forwardLine(v: BreakoutRadarView): string {
  const parts = [`Forward test from ${v.firstDay}: ${count(v.daysWritten)} session${v.daysWritten === 1 ? "" : "s"} written, ${count(v.daysGraded)} graded (each 60 bars later), ${count(v.daysSkipped)} skipped.`];
  if (v.stage) parts.push(`Reading ${v.stage.day}: ${v.stage.read} of ${v.stage.of} markets.`);
  if (v.refusal) parts.push(`The price feed refused a request (${v.refusal.status}) at ${v.refusal.at.slice(0, 16).replace("T", " ")} UTC; reads are paused for a day.`);
  return parts.join(" ");
}

function ExploderProgress() {
  const fetchBoard = useServerFn(loadExploderForwardBoard);
  const [load, setLoad] = useState<ExploderForwardLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);
  const b = load?.board ?? null;
  const t = b?.tally ?? null;
  const score = exploderResults.score;
  return (
    <div className="rounded-lg border border-border p-3 text-sm">
      <p className="font-medium">The frozen exploder score's forward test (2026-12-02-exploder-score-forward)</p>
      {load === undefined && <p className="text-muted">Reading…</p>}
      {(load === null || load?.unavailable) && <p className="text-muted">{load?.unavailable ?? "Its record did not load."}</p>}
      {b && (
        <p className="text-muted">
          On later history its top tenth had a 50% rise within 60 sessions {pctText(score?.top.explodeRate)} of the time against {pctText(score?.base.explodeRate)} for all stocks, and a 40% fall {pctText(score?.top.collapseRate)} against {pctText(score?.base.collapseRate)} (study {exploderResults.registerId}, {score?.verdict ?? dash}). Forward: {count(b.weeksWritten)} week{b.weeksWritten === 1 ? "" : "s"} written, {count(b.weeksGraded)} graded, {count(b.weeksSkipped)} skipped
          {b.day ? `; the latest list (${b.day}) has ${count(b.picks.length)} of ${count(b.eligible)} eligible stocks` : ""}.
          {t && t.weeksUsed ? ` Graded so far: ${pctText(t.picks.explodeRate)} of picks rose 50% (all eligible: ${pctText(t.base.explodeRate)}); ${pctText(t.picks.collapseRate)} fell 40% (all: ${pctText(t.base.collapseRate)}).` : " No week is graded yet: each is graded 60 sessions after its list."}
          {" "}Judged on 26 graded weeks, or on 2028-01-31.
        </p>
      )}
    </div>
  );
}

const RADAR_KINDS: ListKind[] = ["equity", "crypto", "futures"];

/** Rows that trip at least one tested rule or untested flag, passed rules first. */
function radarList(rows: RadarRow[], kind: ListKind, tally: BreakoutRadarView["tally"]) {
  return rows
    .filter((r) => r.kind === kind)
    .map((r) => ({ r, trips: tripped(r, tally), bc: breakoutCount(r, tally) }))
    .filter((x) => x.trips.length)
    .sort((a, b) => (b.bc.count ?? -1) - (a.bc.count ?? -1) || b.trips.filter((t) => t.state !== "untested").length - a.trips.filter((t) => t.state !== "untested").length || a.r.id.localeCompare(b.r.id));
}

export function ExplosionRadar({ onOpen }: { onOpen?: (row: { id: string; name: string; kind: ListKind }) => void }) {
  const load = useRadar();
  const [kind, setKind] = useState<ListKind>("equity");
  const [onlyPassed, setOnlyPassed] = useState(false);
  const [byIngredients, setByIngredients] = useState(true);
  const v = load?.view ?? null;
  const list = useMemo(() => (v?.radar ? radarList(v.radar.rows, kind, v.tally).map((x) => ({ ...x, ing: ingredientsOf(x.r) })) : []), [v, kind]);
  const filtered = onlyPassed ? list.filter((x) => (x.bc.count ?? 0) > 0) : list;
  // "Most ingredients first": rows with fuel, spark and confirmation together lead; ties keep the radar's own order.
  const shown = byIngredients ? filtered.map((x, i) => ({ x, i, n: partsPresent(x.ing) })).sort((a, b) => b.n - a.n || a.i - b.i).map((y) => y.x) : filtered;
  return (
    <Panel label="Explosion radar">
      <PanelHeader eyebrow="Explosion radar" title="What trips the breakout rules today" aside={v?.radar ? <span className="text-xs text-muted">Session {v.radar.day}</span> : null}>
        Markets that trip a breakout rule this trading day. Not predictions, and no advice.
      </PanelHeader>
      <div className="space-y-3 px-4 py-3 text-sm sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {RADAR_KINDS.map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={`min-h-9 rounded-full border px-3 text-xs ${kind === k ? "border-primary text-primary" : "border-border text-muted"}`}>
              {KIND_WORDS[k]}
            </button>
          ))}
          <label className="ml-auto flex min-h-9 items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={onlyPassed} onChange={(e) => setOnlyPassed(e.target.checked)} /> Only rows with a passed rule
          </label>
          <label className="flex min-h-9 items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={byIngredients} onChange={(e) => setByIngredients(e.target.checked)} /> Most ingredients first
          </label>
        </div>
        {load === undefined && <p className="text-muted">Reading the stored trading day…</p>}
        {(load === null || load?.unavailable) && <p className="text-muted">{load?.unavailable ?? "The radar did not load."}</p>}
        {v && !v.radar && <p className="text-muted">No session has been written yet. The first is the session of {v.firstDay}, read after that day's close.</p>}
        {v?.radar && !shown.length && <p className="text-muted">Nothing on the list trips {onlyPassed ? "a passed rule" : "any rule"} for {KIND_WORDS[kind].toLowerCase()} this trading day.</p>}
        {shown.length > 0 && (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {shown.map(({ r, trips, bc, ing }) => (
              <li key={r.id} className="space-y-1 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className="cell-tap font-medium text-primary hover:underline" onClick={() => onOpen?.({ id: r.id, name: r.name, kind: r.kind })}>
                    {r.id}
                  </button>
                  <span className="min-w-0 truncate text-muted">{r.name}</span>
                  <span className="font-mono text-xs">{money(r.close)}</span>
                  {bc.of > 0 && <Pill tone={(bc.count ?? 0) > 0 ? "accent" : "muted"} title={`${RULE_VERSION}: passed rules tripped now`}>{bc.count == null ? dash : `${bc.count} of ${bc.of} passed on history`}</Pill>}
                </div>
                <IngredientLine list={ing} />
                <ul className="flex flex-wrap gap-1.5">
                  {trips.map((s) => (
                    <li key={s.id}>
                      <Pill tone={s.state === "pass" ? "accent" : "muted"} title={`${s.statusText}${s.hitRate != null ? ` On history: sharp rise ${pctText(s.hitRate)}, none ${pctText(s.falseAlarm)}, base ${pctText(s.baseRate)}.` : ""}`}>
                        {s.label}: {s.pill ?? (s.state === "pass" ? "passed" : s.state === "untested" ? "untested" : s.state === "too-few" ? "too few" : s.state === "not-read" ? "not tested" : "no edge")}
                        {s.hitRate != null ? ` · ${pctText(s.hitRate, 0)} vs ${pctText(s.baseRate, 0)}` : ""}
                      </Pill>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        <Fold summary="How this radar works" hint="tests, records and limits" inset>
          <div className="space-y-3">
            <p className="text-xs text-muted">Fuel, spark and confirmation follow the explosive-moves research: fuel is pressure already built up (heavy short interest, a tight setup), the spark is what sets it off (a breakout day, a new high), confirmation is the market joining in (heavy volume, strength against its kind, more buying days). They are descriptions of today's row, untested as a set and used in no score; the rule pills below them carry the tested results.</p>
            <p className="text-xs text-muted">{NOT_A_FORECAST}</p>
            {v && <p className="text-xs text-muted">{forwardLine(v)}</p>}
            <p className="text-xs text-muted">{VOLUME_NOTE} The list is the board's stocks and funds, the coins with Yahoo daily history and the futures; ranks are among the list's markets of the same kind. "x vs y" is how often a sharp rise followed on history against all of that kind on the same days.</p>
            <ExploderProgress />
            <HistorySummary />
          </div>
        </Fold>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ history summary (shared)

function HistorySummary() {
  const passed = breakoutResults.passed;
  return (
    <Fold summary="What the history test found" hint={passed.length ? `${passed.length} rule${passed.length === 1 ? "" : "s"} passed` : "no rule passed"} inset>
      <div className="space-y-2">
        {RADAR_KINDS.map((k) => {
          const c = breakoutResults.classes[k];
          if (!c) return null;
          return (
            <div key={k} className="space-y-1">
              <p className="font-medium">{KIND_WORDS[k]}: {count(c.rows)} cases from {count(c.assetsInSample ?? c.read)} {k === "equity" ? "stocks" : "markets"}; a sharp rise is {sharpWords(k)}.</p>
              <ul className="space-y-1">
                {c.rules.map((r) => {
                  const s = ruleStatus(r.id, k);
                  return (
                    <li key={r.id} className="flex flex-wrap items-baseline gap-2 text-xs">
                      <StatusPill s={s} />
                      <span className="font-medium">{s.label}</span>
                      <span className="text-muted">sharp rise {pctText(s.hitRate)} vs {pctText(s.baseRate)} for all; none {pctText(s.falseAlarm)}; fell 40% {pctText(s.collapseRate)} vs {pctText(s.baseCollapseRate)}{s.fakeoutShare != null ? `; fakeouts ${pctText(s.fakeoutShare, 0)}` : ""}.</span>
                    </li>
                  );
                })}
              </ul>
              {c.missing?.length ? <p className="text-xs text-muted">Not read (no daily history from the feed): {c.missing.join(", ")}.</p> : null}
            </div>
          );
        })}
        <p className="text-xs text-muted">
          Each rule had to come before sharp rises at least 1.5 times as often as everything else on the same days, by 3 standard errors for stocks (2 for coins and futures), in both halves of the history, and still 1.25 times as often as markets that swing as hard; and beat random picks of the same size. Rules that were close to earlier tests: near the year's high and price above its averages (no edge since 2001), a new 12-month high (no edge), volume spikes (no pattern).
        </p>
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">
          {breakoutResults.flaws.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </div>
    </Fold>
  );
}

// ------------------------------------------------------------------ watchlist preset

export function BreakoutWatchlist({ onOpen }: { onOpen?: (row: { id: string; name: string; kind: ListKind }) => void }) {
  const load = useRadar();
  const v = load?.view ?? null;
  const rows = useMemo(() => (v?.radar?.rows ?? []).filter((r) => r.kind === "equity" && r.flags.watchlist === true).sort((a, b) => (b.rsPercentile ?? -1) - (a.rsPercentile ?? -1)), [v]);
  const s = ruleStatus("watchlist", "equity", v?.tally ?? null);
  // The growth columns were a dash on all 34 rows live (2026-12-08): hidden when no row has the SEC figure.
  const noEps = allBlank(rows, (r) => r.extras?.growth?.epsYoy[0]);
  const noSales = allBlank(rows, (r) => r.extras?.growth?.salesYoy[0]);
  return (
    <Panel label="Breakout watchlist">
      <PanelHeader eyebrow="Preset" title="Breakout watchlist" aside={<StatusPill s={s} />}>
        {s.words} Growth leg: {UNTESTED_WORDS.canslim.toLowerCase()}.
      </PanelHeader>
      <div className="space-y-3 px-4 py-3 text-sm sm:px-5">
        {load === undefined && <p className="text-muted">Reading the stored trading day…</p>}
        {(load === null || load?.unavailable) && <p className="text-muted">{load?.unavailable ?? "The watchlist did not load."}</p>}
        {v && !v.radar && <p className="text-muted">No session has been written yet; the first is {v.firstDay}.</p>}
        {v?.radar && !rows.length && <p className="text-muted">No stock on the board passes the price part this trading day.</p>}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-3 font-medium">Stock</th>
                  <th className="py-1 pr-3 font-medium text-right">Close</th>
                  <th className="py-1 pr-3 font-medium text-right" title={NOW_HEADER_TITLE}>Now</th>
                  <th className="py-1 pr-3 font-medium text-right" title="Last close against the highest intraday high of the past 252 sessions">From year's intraday high</th>
                  <th className="py-1 pr-3 font-medium text-right">Strength rank</th>
                  {!noEps && <th className="py-1 pr-3 font-medium text-right">EPS on a year ago</th>}
                  {!noSales && <th className="py-1 pr-3 font-medium text-right">Sales on a year ago</th>}
                  <th className="py-1 pr-3 font-medium">Growth leg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="py-1 pr-3">
                      <button type="button" className="cell-tap font-medium text-primary hover:underline" onClick={() => onOpen?.({ id: r.id, name: r.name, kind: r.kind })}>
                        {r.id}
                      </button>
                    </td>
                    <td className="py-1 pr-3 font-mono text-right">{money(r.close)}</td>
                    <td className="py-1 pr-3 text-right"><NowCell id={r.id} kind={r.kind} /></td>
                    <td className="py-1 pr-3 text-right">{pctText(r.high252 && r.close ? r.close / r.high252 - 1 : null)}</td>
                    <td className="py-1 pr-3 text-right">{r.rsPercentile == null ? dash : Math.round(r.rsPercentile)}</td>
                    {!noEps && <td className="py-1 pr-3 text-right"><GrowthCell x={r.extras} v={r.extras?.growth?.epsYoy[0]} /></td>}
                    {!noSales && <td className="py-1 pr-3 text-right"><GrowthCell x={r.extras} v={r.extras?.growth?.salesYoy[0]} /></td>}
                    <td className="py-1 pr-3">{r.flags.canslim == null ? <GrowthCell x={r.extras} v={null} /> : r.flags.canslim ? "met (untested)" : "not met"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Fold summary="How this list works" hint="its record and what is untested" inset>
          <div className="space-y-2">
            <RatesLine s={s} />
            <p className="text-xs text-muted">The growth leg (sales up 20% or EPS up 25%) has no free history here. <UntestedChip /></p>
          </div>
        </Fold>
      </div>
    </Panel>
  );
}

/** tabs23: a growth figure, or the reason word for its absence (growthWhy). */
function GrowthCell({ x, v }: { x: Parameters<typeof growthWhy>[0]; v: number | null | undefined }) {
  const why = growthWhy(x, v);
  if (!why) return <>{signedPct(v)}</>;
  return <span className="text-xs text-muted" title={why.title} data-growth-why="">{why.word}</span>;
}

const PART_WORDS: Record<Ingredient["part"], string> = { fuel: "Fuel", spark: "Spark", confirmation: "Confirmation" };

/** Fuel, spark and confirmation for one radar row, each part shown only when something is present. */
function IngredientLine({ list }: { list: Ingredient[] }) {
  if (!list.length) return null;
  const parts = (["fuel", "spark", "confirmation"] as const).map((p) => ({ p, items: list.filter((i) => i.part === p) })).filter((x) => x.items.length);
  return (
    <p className="text-xs">
      {parts.map(({ p, items }, k) => (
        <span key={p}>
          {k > 0 && <span className="text-muted"> · </span>}
          <span className="font-medium">{PART_WORDS[p]}:</span> <span className="text-muted">{items.map((i) => i.text).join(", ")}</span>
        </span>
      ))}
      {parts.length === 3 && <span className="ml-1"><Pill tone="accent">all three</Pill></span>}
    </p>
  );
}
