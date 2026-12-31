import { BIG_MOVE_STOCKS_WHAT, testedOn } from "@/lib/sig24/tested-on";
import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadExplosive4, type E4Load } from "@/lib/explosive4.functions";
import { explosive4Assets, explosive4CoinsImplied, explosive4Stocks } from "@/lib/explosive4-results";
import { MOVES_TRADED } from "@/lib/tests3/round3c";
import { E4, STOCKS_ID, ASSETS_ID, COINS_IMPLIED_ID, FORWARD_ID, IMPLIED_FORWARD_ID, inHundred, type AssetClass, type E4Group, type E4Row, type GroupResult } from "@/lib/explosive4";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { dayCloseAt } from "@/lib/display-text";
import { LiveQuote } from "@/components/ui/live-quote";
import { EmptyState, ReadFailed, Skeleton } from "@/components/ui/states";
import { Day, Plain, TrustLine } from "@/components/plain/plain";
import { Terms } from "@/components/plain/term";
import { BIG_MOVE_WHAT, plainBigMove } from "@/lib/plain/say";
import { trustFor, trustKindOfLabel, type TrustKind } from "@/lib/plain/trust";
import { dayWords } from "@/lib/plain/dates";

// Explosive round 4 (2026-12-08): "Most likely to move big". One calibrated chance per row of a big move EITHER WAY
// (stocks: 25% within 10 sessions; coins and futures: two of their own yearly-typical moves within 10 bars), ranked.
// Register entries: 2026-12-08-explosive4-stocks-history, -assets-history, -coins-vs-implied-history (history, read from
// the generated results file) and -forward, -implied-forward (the record kept from 2026-12-09, read from the database).
// The registered display rule: a group's number shows only when its history test met bars A and C; otherwise the rows
// keep their rank with a "failed its test" chip and no number. No direction test was registered, so every row says
// "either way". Not advice: no buy or sell words, no sizing, no orders.

type OpenStock = (m: { id: string; name: string; kind: "equity" | "crypto" | "futures" }) => void;

const GROUP_WORDS: Record<E4Group, { title: string; move: string; ru: string }> = {
  stocks: { title: "Stocks", move: "a 25% move either way within 10 sessions", ru: "stocks" },
  coins: { title: "Coins", move: "a move of twice its usual 10-day size, either way, within 10 days", ru: "coins" },
  futures: { title: "Futures, currencies, indexes", move: "a move of twice its usual 10-day size, either way, within 10 sessions", ru: "futures" },
};

/** The move in the words the plain line uses: "25% or more", or the asset's own size with its percent. */
const moveWords = (row: Pick<E4Row, "group" | "movePct">) => (row.group === "stocks" ? "25% or more" : `twice its usual 10-day size (about ${row.movePct.toFixed(row.movePct < 10 ? 1 : 0)}%) or more`);
/** The group's chip, as one of the seven fixed trust kinds (plain reading, 2026-12-12). */
export const trustKindOfGroup = (group: E4Group): TrustKind => trustKindOfLabel(verdictOf(group).chip);

const CLS_WORDS: Record<"stock" | AssetClass, string> = { stock: "stock", coin: "coin", commodity: "commodity", currency: "currency", index: "index", rates: "rates" };

export function groupResultOf(group: E4Group): GroupResult | null {
  const src = group === "stocks" ? explosive4Stocks : explosive4Assets;
  return src.groups.find((g) => g.group === group) ?? null;
}

/** The verdict chip and whether the number may show, per the registered display rule. */
export function verdictOf(group: E4Group): { show: boolean; chip: string; tone: "up" | "down" | "muted"; title: string } {
  const src = group === "stocks" ? explosive4Stocks : explosive4Assets;
  const g = groupResultOf(group);
  const id = group === "stocks" ? STOCKS_ID : ASSETS_ID;
  if (src.status !== "scored" || !g) return { show: false, chip: "not yet scored", tone: "muted", title: `Register ${id}: written down in advance, not yet scored. Shown as a ranking only.` };
  const show = g.showNumber;
  const p = g.primary;
  const line = `Register ${id}, ${GROUP_WORDS[group].ru}: ${g.verdict.toUpperCase()}. Held-out months: Brier ${p.arms?.model?.brier?.toFixed(4) ?? "–"} vs the base rate ${p.arms?.base?.brier?.toFixed(4) ?? "–"}; ${p.judge?.big ?? "–"} big moves in ${p.judge?.rows ?? "–"} rows.`;
  if (show) return { show: true, chip: g.verdict === "passed" ? (group === "stocks" ? "size test passed on history, on all stocks · live check on picked ones pending" : "size test passed on history · live check pending") : "passed in part", tone: "up", title: `${line}${group === "stocks" ? ` ${testedOn("big-move").full}` : ""} Shown as a calibrated chance. The pass came after a fitting bug was fixed once the first result was known, so the live record that starts 2026-12-09 is the clean check.` };
  return { show: false, chip: "failed its test", tone: "down", title: `${line} Not better than the base rate on later history, so only the order is shown, not a chance.` };
}

function useE4() {
  const fetchE4 = useServerFn(loadExplosive4);
  const r = useStoredRead<E4Load>("explosive4", () => fetchE4().catch(() => ({ view: null, tally: null, unavailable: "The database did not answer." }) as E4Load), (load) => !!load.view && !load.unavailable);
  return { load: r.value, loading: r.loading && !r.value, copyAt: r.copyAt, failed: r.failed };
}

function ImpliedLine({ row, show }: { row: E4Row; show: boolean }) {
  if (!row.implied) return null;
  const tip = `${row.implied.detail} Source: ${row.implied.source}${row.implied.asOf ? `, as of ${row.implied.asOf}` : ""}. Register ${row.group === "coins" ? `${COINS_IMPLIED_ID} (history: ${explosive4CoinsImplied.verdict}) and ` : ""}${IMPLIED_FORWARD_ID} (forward, from ${E4_FIRST}).`;
  return (
    <span className="text-xs" title={tip}>
      Options price {inHundred(row.implied.p)}
      {show ? <>, we estimate <b>{inHundred(row.p)}</b></> : null}
      <span className="text-muted"> · comparison not proven{row.group === "coins" && explosive4CoinsImplied.status === "scored" ? ` (${explosive4CoinsImplied.verdict})` : ""}</span>
    </span>
  );
}

const E4_FIRST = "2026-12-09";

function Row({ row, rank, show, chip, graded, onOpenStock, onOpenBoard }: { row: E4Row; rank: number; show: boolean; chip: ReturnType<typeof verdictOf>; graded: number | null; onOpenStock?: OpenStock; onOpenBoard?: (id: string) => void }) {
  const kindOfTrust = trustKindOfLabel(chip.chip);
  const line = plainBigMove({ name: row.id.replace(/-USD$/, ""), p: row.p, showNumber: show, move: moveWords(row), days: 10, dayUnit: row.group === "coins" ? "days" : "trading days", reasons: row.reasons, kind: kindOfTrust, graded, testId: row.group === "stocks" ? STOCKS_ID : ASSETS_ID, ...(row.group === "stocks" ? { what: BIG_MOVE_STOCKS_WHAT } : {}) });
  const open = () => (row.group === "stocks" ? onOpenStock?.({ id: row.id, name: row.name, kind: "equity" }) : onOpenBoard?.(row.id));
  const kind = row.group === "stocks" ? "equity" : row.group === "coins" ? "crypto" : row.cls === "currency" ? "fx" : "futures";
  return (
    <li className="border-b border-border py-2 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="w-6 text-right text-xs tabular-nums text-muted">{rank}</span>
        <button type="button" onClick={open} className="min-h-11 text-left font-semibold hover:underline sm:min-h-0" title={`${row.name} (${CLS_WORDS[row.cls]}); bars to ${row.barDay}`}>
          {row.id.replace(/-USD$/, "")}
          <span className="ml-1.5 font-normal text-muted">{row.name !== row.id ? row.name : ""}</span>
        </button>
        <LiveQuote id={row.id} kind={kind} fallback={{ price: row.price, asOf: dayCloseAt(row.barDay, kind) }} prefix={row.group === "stocks" ? "$" : ""} digits={row.price < 1 ? 4 : 2} className="text-xs" />
        {show ? <b className="tabular-nums" title={`Calibrated chance of ${GROUP_WORDS[row.group].move}`}>{inHundred(row.p)}</b> : null}
        <Pill tone="muted" title="No up-or-down test has passed for this list, so it says only how big, not which way. The chance is for a move either way.">{row.group === "stocks" ? "direction not known" : "either way"}</Pill>
        <span className="text-xs text-muted" title={dayWords(GROUP_WORDS[row.group].move)}>±{row.movePct.toFixed(row.movePct < 10 ? 1 : 0)}%</span>
        <span className="detail-only text-xs" title={chip.title}><TrustLine trust={line.trust} compact /></span>
      </div>
      {/* Simple: the three-part plain line. Detailed: the row's own lines, as before. */}
      <Plain line={line} compact className="simple-only ml-9 mt-1" />
      <div className="detail-only ml-9 mt-1 space-y-0.5 text-xs">
        {row.catalyst ? (
          <div title={`Source: ${row.catalyst.source}`}>
            <span className="text-muted">Next: </span>
            {row.catalyst.what} <span className="text-muted">{row.catalyst.date}</span>
          </div>
        ) : null}
        {row.reasons.length ? <div><span className="text-muted">Why: </span>{row.reasons.slice(0, 3).join("; ")}</div> : null}
        <ImpliedLine row={row} show={show} />
        {row.context.length ? (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {row.context.map((c) => (
              <span key={c.label} className="rounded border border-border px-1.5 text-[11px] text-muted" title={`Source: ${c.source}${c.asOf ? `, as of ${c.asOf}` : ""}`}>
                <Terms text={`${c.label}: ${c.value}`} />
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The ranked list. Filters: `groups` (which lists), `classes` (asset classes inside futures), `band` (stocks price band),
 * `limit` (rows before "Show all"; every row stays reachable).
 */
export function BigMoveList({ groups = ["stocks", "coins", "futures"], classes, band, limit = 12, onOpenStock, onOpenBoard }: { groups?: E4Group[]; classes?: AssetClass[]; band?: "under10" | "10to50" | "50plus"; limit?: number; onOpenStock?: OpenStock; onOpenBoard?: (id: string) => void }) {
  const { load, loading, copyAt, failed } = useE4();
  const [all, setAll] = useState<Record<string, boolean>>({});
  const lists = useMemo(() => {
    const v = load?.view;
    if (!v) return [];
    return groups.map((g) => {
      const src = g === "stocks" ? v.stocks : v.assets;
      const rows = src.rows.filter((r) => r.group === g && (!band || r.band === band) && (!classes || (r.cls !== "stock" && classes.includes(r.cls))));
      return { g, day: src.day, note: src.note, rows };
    });
  }, [load, groups, classes, band]);
  if (loading) return <Skeleton rows={6} label="Loading the big-move list" />;
  // tabs34: a failed read said "The big-move list is not built yet" with the error as its reason.
  if (!load?.view && load?.unavailable) return <ReadFailed what="The big-move list" detail={load.unavailable} />;
  if (!load?.view) return <EmptyState title="The big-move list is not built yet" reason="The collector builds it after each session's reads." />;
  const tally = load.tally;
  return (
    <div className="space-y-4">
      <CopyNote at={copyAt} failed={failed} />
      {lists.map(({ g, day, note, rows }) => {
        const chip = verdictOf(g);
        const t = tally?.groups.find((x) => x.group === g);
        const shown = all[g] ? rows : rows.slice(0, limit);
        return (
          <section key={g} aria-label={`${GROUP_WORDS[g].title}: most likely to move big`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">{GROUP_WORDS[g].title}: most likely to move big</h3>
              <span className="text-xs text-muted" title={`Built ${load.view!.builtAt}`}>{day ? `bars to ${day}` : "no bars yet"}</span>
            </div>
            <p className="text-xs text-muted">
              {chip.show ? `Chance of ${dayWords(GROUP_WORDS[g].move)}.` : `Ranked by the model's score for ${dayWords(GROUP_WORDS[g].move)}; the score did not pass its test on past data, so no chance is shown.`}
            </p>
            <p className="mt-0.5 text-xs" title={chip.title} data-list-trust={g}>
              <TrustLine trust={trustFor(trustKindOfGroup(g), { what: g === "stocks" ? BIG_MOVE_STOCKS_WHAT : BIG_MOVE_WHAT, testId: g === "stocks" ? STOCKS_ID : ASSETS_ID })} />
            </p>
            {g === "stocks" ? <p className="mt-0.5 text-xs text-muted" data-tested-on="big-move">{testedOn("big-move").short}</p> : null}
            {note ? <p className="text-xs text-muted">{note}</p> : null}
            {rows.length ? (
              <ol className="mt-1">
                {shown.map((row, i) => <Row key={row.id} row={row} rank={i + 1} show={chip.show} chip={chip} graded={t ? t.graded : null} onOpenStock={onOpenStock} onOpenBoard={onOpenBoard} />)}
              </ol>
            ) : (
              <p className="mt-1 text-xs text-muted">No rows for this list yet.</p>
            )}
            {rows.length > limit ? (
              <button type="button" className="mt-1 min-h-11 text-xs text-primary hover:underline sm:min-h-0" onClick={() => setAll((a) => ({ ...a, [g]: !a[g] }))}>
                {all[g] ? "Show fewer" : `Show all ${rows.length}`}
              </button>
            ) : null}
            <p className="mt-1 text-[11px] text-muted" title={`Register ${FORWARD_ID}`}>
              Live record from <Day at={E4_FIRST} />: {t && t.graded ? `${t.graded} graded rows, ${t.big} big moves (${t.rate != null ? inHundred(t.rate) : "–"}), top-ranked ${t.topRate != null ? inHundred(t.topRate) : "–"} of ${t.topN}` : "nothing graded yet"}.
            </p>
          </section>
        );
      })}
      <Fold summary="How this list is made" hint="the model, the tests and what failed" className="rounded-xl border border-border bg-surface">
        <div className="space-y-2 text-xs">
          <p>
            One regularised logistic model per group (stocks; coins; futures, currencies and indexes), fitted month by month on earlier data only, its chances
            calibrated on the 12 months before. Judged on held-out months (stocks from {E4.judgeFromStocks}, others from {E4.judgeFromAssets}) against the base rate,
            the earlier explosive scores and, for Bitcoin and Ether, the options-implied chance. Written down before any result was read.
          </p>
          <ul className="list-disc space-y-0.5 pl-4">
            <li title={explosive4Stocks.answer}>Stocks: {explosive4Stocks.headline} {MOVES_TRADED}</li>
            <li title={explosive4Assets.answer}>Coins and futures: {explosive4Assets.headline}</li>
            <li title={explosive4CoinsImplied.answer}>Ours vs the options market (coins): {explosive4CoinsImplied.headline}</li>
          </ul>
          <p>Stocks: {testedOn("big-move", load.view!.stocks.rows.length).full}</p>
          <p className="text-muted">Size, not direction. A list of past patterns, not advice; no orders, no sizing.</p>
        </div>
      </Fold>
    </div>
  );
}

/** One line for a market page: this symbol's place on its big-move list, or nothing when it is not on one. */
export function BigMoveLine({ id }: { id: string }) {
  const { load } = useE4();
  const v = load?.view;
  if (!v) return null;
  const all = [...v.stocks.rows, ...v.assets.rows];
  const row = all.find((r) => r.id === id);
  if (!row) return null;
  const list = all.filter((r) => r.group === row.group);
  const rank = list.indexOf(row) + 1;
  const chip = verdictOf(row.group);
  return (
    <div className="rounded-xl border border-border bg-surface p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <b>Big-move list:</b>
        <span>
          #{rank} of {list.length} {GROUP_WORDS[row.group].ru}
          {chip.show ? `, ${inHundred(row.p)} chance` : ""} of {dayWords(GROUP_WORDS[row.group].move)}
        </span>
        <Pill tone="muted">either way</Pill>
      </div>
      <p className="mt-1 text-xs" title={chip.title}><TrustLine trust={trustFor(trustKindOfGroup(row.group), { what: row.group === "stocks" ? BIG_MOVE_STOCKS_WHAT : BIG_MOVE_WHAT, testId: row.group === "stocks" ? STOCKS_ID : ASSETS_ID })} /></p>
      {row.group === "stocks" ? <p className="mt-1 text-xs text-muted" data-tested-on="big-move">{testedOn("big-move").short}</p> : null}
      <div className="mt-1 space-y-0.5 text-xs">
        {row.catalyst ? <div title={`Source: ${row.catalyst.source}`}><span className="text-muted">Next: </span>{row.catalyst.what} <span className="text-muted">{row.catalyst.date}</span></div> : null}
        {row.reasons.length ? <div><span className="text-muted">Why: </span>{row.reasons.slice(0, 3).join("; ")}</div> : null}
        <ImpliedLine row={row} show={chip.show} />
      </div>
    </div>
  );
}
