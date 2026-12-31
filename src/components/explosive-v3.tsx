import { explosiveV3Results as R } from "@/lib/explosive-v3-results";
import { AnswerLine } from "@/components/ui/answer-line";
import { D_WORDS, R_WORDS, REGIME_WORDS, type Regime } from "@/lib/explosive-v3";
import { TRUST_WORDS, stockAnswer, stockReadingTrust, type Trust } from "@/lib/explosive-v3-plain";
import { V3_TRADED } from "@/lib/tests3/round3e";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { fmtSignedPct } from "@/components/ui/format";

// Explosive round 3 for stocks (register 2026-12-07-explosive-v3-history and -explosive-downside-history,
// 2026-12-07-pead-history), read from the generated results file. Leads with the owner's question (up or down?) and
// how far to trust the answer, then the detail in folds. History only; nothing here is a list to buy or sell.

const num = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
const in100 = (x: number | null | undefined) => (num(x) ? `${Math.round(x * 100)} in 100` : "–");
const in100p = (x: number | null | undefined) => (num(x) ? `${Math.round(x * 1000) / 10} in 100` : "–");
const pct = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, "–");
const TRUST_TONE: Record<Trust, string> = { passed: "border-up/50 text-up", "no edge": "border-border text-muted", untested: "border-border text-muted" };
const TARGET_WORDS: Record<string, string> = { UP25_10: "+25% within 2 weeks (10 sessions)", UP50_20: "+50% within 4 weeks (20 sessions)", EXPLODE60: "+50% within 3 months (60 sessions)" };
const VERDICT_WORDS: Record<string, string> = {
  PASSED: "passed",
  "NOT BETTER THAN V1": "no better than the old score",
  "NO NEW INGREDIENT": "nothing new carried",
  "TOO FEW TO TELL": "too few to tell",
  VOID: "void (a shuffled copy did as well)",
};

function Chip({ trust }: { trust: Trust }) {
  return <span className={`whitespace-nowrap rounded border px-1 text-[10px] ${TRUST_TONE[trust]}`}>{TRUST_WORDS[trust]}</span>;
}

function regimeLine(): string | null {
  const t = R.targets.find((x) => x.target === "UP25_10");
  if (!t) return null;
  const rough = t.top20ByRegime.filter((g) => g.regime === "stressed" || g.regime === "recovering");
  const calm = t.top20ByRegime.filter((g) => g.regime === "trending" || g.regime === "ranging");
  const avg = (gs: typeof rough, k: "v1" | "v1Down") => {
    const n = gs.reduce((a, g) => a + g.dates, 0);
    return n ? gs.reduce((a, g) => a + (g[k] ?? 0) * g.dates, 0) / n : null;
  };
  const rn = rough.reduce((a, g) => a + g.dates, 0);
  const cn = calm.reduce((a, g) => a + g.dates, 0);
  if (!rn || !cn) return null;
  return `Market mood mattered more than any signal: in calm markets (${cn} dates) the old score's top 20 rose 25% ${in100(avg(calm, "v1"))} and fell 25% ${in100(avg(calm, "v1Down"))}; in stressed or recovering markets (${rn} dates, few, so rough) ${in100(avg(rough, "v1"))} and ${in100(avg(rough, "v1Down"))}. Reported, not tested.`;
}

export function ExplosiveV3() {
  const a = stockAnswer();
  const up = R.targets.find((x) => x.target === "UP25_10");
  const trees = R.trees.find((x) => x.target === "UP25_10");
  const regime = regimeLine();
  const ingredients = R.ingredients;
  return (
    <Panel id="explosive-v3" label="Explosive round 3">
      <PanelHeader eyebrow="Stocks only · research round 3 (coins and futures are in the section above)" title="Stocks: going up or down?">
        <AnswerLine
          className="mt-2"
          trust={a.trust}
          sentence={<strong>{a.lead}</strong>}
          extra={
            <>
              <span className="block">{a.detail}</span>
              {regime ? <span className="mt-1 block">{regime}</span> : null}
            </>
          }
          source="registered held-out test (research round 3)"
          asOf={R.generatedAt ? String(R.generatedAt).slice(0, 10) : null}
        />
      </PanelHeader>
      <div className="space-y-3 px-4 py-3 text-xs sm:px-5">
        <ul className="space-y-1">
          {R.targets.map((t) => (
            <li key={t.target}>
              <b>{TARGET_WORDS[t.target] ?? t.target}</b>: {VERDICT_WORDS[t.verdict] ?? t.verdict}
              {t.uses.length ? ` — adding ${t.uses.map((id) => R_WORDS[id].name.toLowerCase()).join(", ")} to the old swing score` : ""}. Top 20 each date rose that far {in100(t.top20.v3)} (old score {in100(t.top20.v1)}, any stock {in100(t.top20.base)}); fell 25% in 2 weeks {in100(t.top20.v3Down)}.
              {" "}<Chip trust={t.verdict === "PASSED" ? "passed" : "no edge"} />
            </li>
          ))}
          <li>{V3_TRADED}</li>
          {trees ? (
            <li>
              <b>Boosted trees</b> (+25% within 2 weeks): {trees.verdict === "BEAT THE BASELINE" ? "beat the plain logistic model" : "did not beat the plain logistic model"} on held-out months (top 10 each date: trees {in100(trees.precisionAt10.trees)}, logistic {in100(trees.precisionAt10.baseline)}, old score {in100(trees.precisionAt10.v1)}). They rank big movers, not direction. History only; not used for a live list this round.
            </li>
          ) : null}
          <li>
            <b>Post-earnings drift</b>: {R.pead.verdict === "PASSED" ? "passed" : R.pead.verdict === "TOO FEW TO TELL" ? "too few to tell" : "did not pass"} — over {R.pead.months} months ({R.pead.events.toLocaleString("en-US")} reports from 600 large companies), the biggest profit beats did not beat SPY over the next 20 sessions by more than the biggest misses ({pct(R.pead.spread20.mean)} a month, t {R.pead.spread20.t ?? "–"}). Revenue confirmation could not be tested: no revenue history is stored. <Chip trust={R.pead.verdict === "PASSED" ? "passed" : "no edge"} />
          </li>
        </ul>

        <Fold summary={`The ${ingredients.length} signals tested (plain names; hover for the technical one)`} lazy>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px]">
              <thead className="text-left text-muted">
                <tr>
                  <th className="pr-2">Signal</th>
                  <th className="pr-2" title="Whether the signal carried on the early years, repeated on the middle ones and is in v3">How far to trust it</th>
                  <th className="pr-2" title="Held-out months: share that rose 25% within 10 sessions, with the signal on vs every stock that date">Rose 25% in 2 weeks</th>
                  <th className="pr-2" title="Held-out months: share that fell 25% within 10 sessions, with the signal on vs every stock">Fell 25% in 2 weeks</th>
                  <th className="text-right" title="Held-out stock-dates with the signal on">Cases</th>
                </tr>
              </thead>
              <tbody>
                {ingredients.map((ing) => {
                  const j = ing.perTarget[0]?.judge;
                  const d = ing.down.judge;
                  const trust = stockReadingTrust(ing.id);
                  return (
                    <tr key={ing.id} className="border-t border-border/60 align-top">
                      <td className="py-1 pr-2" title={`${ing.tech}: ${ing.line}`}>{ing.name}</td>
                      <td className="py-1 pr-2"><Chip trust={trust} />{trust === "passed" ? <span className="block text-[10px] text-muted">finds big moves both ways</span> : null}</td>
                      <td className="py-1 pr-2">{in100p(j?.rate)} <span className="text-muted">vs {in100p(j?.base)}</span></td>
                      <td className="py-1 pr-2">{in100p(d.rate)} <span className="text-muted">vs {in100p(d.base)}</span></td>
                      <td className="py-1 text-right tabular-nums">{j?.n?.toLocaleString("en-US") ?? "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-muted">Each signal had to beat stocks with the same old-score tenth on {R.stretches.search[0]}–{R.stretches.search[1]} and again on {R.stretches.check[0]}–{R.stretches.check[1]} before v3 could use it; held-out months from {R.stretches.judgeFrom}. Several that 'help' raise falls about as much as rises: they find movers, not direction.</p>
        </Fold>

        <Fold summary="Can anything tell the risers from the fallers? (the downside filter test)" lazy>
          <div className="overflow-x-auto">
            <table className="[&_th:nth-child(n+3)]:text-right [&_td:nth-child(n+3)]:text-right w-full min-w-[560px]">
              <thead className="text-left text-muted">
                <tr><th className="pr-2">Filter on the top tenth</th><th className="pr-2">How far to trust it</th><th className="pr-2" title="Early years, top tenth by the old score: with the filter on, rose 25% / fell 25% within 10 sessions">With it: rose / fell</th><th title="Same, filter off">Without: rose / fell</th></tr>
              </thead>
              <tbody>
                {R.downside.candidates.map((c) => (
                  <tr key={c.id} className="border-t border-border/60">
                    <td className="py-1 pr-2" title={D_WORDS[c.id].line}>{D_WORDS[c.id].name}</td>
                    <td className="py-1 pr-2">{c.verdict === "CONFIRMED" ? <Chip trust="passed" /> : c.verdict === "TOO FEW" ? <span className="text-muted">cannot be measured</span> : <Chip trust="no edge" />}</td>
                    <td className="py-1 pr-2">{in100p(c.search.flaggedUp)} / {in100p(c.search.flaggedDown)}</td>
                    <td>{in100p(c.search.unflaggedUp)} / {in100p(c.search.unflaggedDown)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-muted">Verdict: {R.downside.verdict === "NO FILTER" ? "no filter separated them; the page says so first" : R.downside.verdict.toLowerCase()}. On the held-out dates the old score's top 20 rose 25% {in100(R.downside.lists.aUp)} and fell 25% {in100(R.downside.lists.aDown)} within 10 sessions.</p>
        </Fold>

        <Fold summary="By market mood, by size, and the other horizons" lazy>
          <div className="space-y-2 overflow-x-auto">
            {up ? (
              <table className="[&_th:not(:first-child)]:text-right [&_td:not(:first-child)]:text-right w-full min-w-[520px]">
                <thead className="text-left text-muted"><tr><th className="pr-2">Market mood</th><th className="pr-2">Dates</th><th className="pr-2">v3 top 20 rose / fell 25%</th><th>Any stock rose / fell</th></tr></thead>
                <tbody>
                  {up.top20ByRegime.map((g) => (
                    <tr key={g.regime} className="border-t border-border/60">
                      <td className="py-1 pr-2" title={REGIME_WORDS[g.regime as Regime] ?? g.regime}>{g.regime}</td>
                      <td className="pr-2">{g.dates}</td>
                      <td className="pr-2">{in100(g.v3)} / {in100(g.v3Down)}</td>
                      <td>{in100p(g.base)} / {in100p(g.baseDown)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            <table className="[&_th:not(:first-child)]:text-right [&_td:not(:first-child)]:text-right w-full min-w-[520px]">
              <thead className="text-left text-muted"><tr><th className="pr-2">Size</th><th className="pr-2">Next day up / down</th><th>Within 90 sessions up / down</th></tr></thead>
              <tbody>
                {R.horizons.map((h) => (
                  <tr key={h.size} className="border-t border-border/60">
                    <td className="py-1 pr-2">{h.size === "large" ? `Large ($10B+; ±${h.moves.h1 * 100}% / ±${h.moves.h90 * 100}%)` : `Small (±${h.moves.h1 * 100}% / ±${h.moves.h90 * 100}%)`}</td>
                    <td className="pr-2">v3 top 20 {h.v3Top20.up1.n ? `${in100p(h.v3Top20.up1.rate)} / ${in100p(h.v3Top20.down1.rate)}` : "–"} · all {in100p(h.all.up1.rate)} / {in100p(h.all.down1.rate)}</td>
                    <td>v3 top 20 {h.v3Top20.up90.n ? `${in100(h.v3Top20.up90.rate)} / ${in100(h.v3Top20.down90.rate)}` : "–"} · all {in100(h.all.up90.rate)} / {in100(h.all.down90.rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-muted">The lists hold almost no large companies, so their large-cap cells are empty.</p>
          </div>
        </Fold>

        <Fold summary="Method, run notes and caveats" lazy>
          <div className="space-y-1 text-muted">
            <p>{R.headline}</p>
            <ul className="list-disc pl-4">{R.runNotes.map((n) => <li key={n}>{n}</li>)}</ul>
            <ul className="list-disc pl-4">{R.notTestable.map((x) => <li key={x.what}><b>{x.what}</b>: {x.why}</li>)}</ul>
            <ul className="list-disc pl-4">{R.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
            <p>No live v3 list yet: v3 passed on history only for the 2-week target, and the weekly list below still ranks by v2. Not advice.</p>
          </div>
        </Fold>
      </div>
    </Panel>
  );
}
