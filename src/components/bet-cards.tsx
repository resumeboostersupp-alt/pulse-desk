// kpm159: "What to bet on", the one part at the top of the Kalshi, Polymarket, Both and Best bets pages. The cards and their
// words come from src/lib/kpm157; this file only draws them. Nothing is drawn while the switch is off. No link or button here places
// a bet. A budget and a loss limit stay on this device: no request carries them.
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill, type PillTone } from "@/components/ui/pill";
import { TestLink } from "@/components/ui/site-link";
import { loadBetCards } from "@/lib/kpm157/cards.functions";
import { bigPayouts, type Card, type Practice, type State } from "@/lib/kpm157/card";
import { CARDS_ID, isNba } from "@/lib/kpm157/kinds";
import { COIN_CARDS_ID } from "@/lib/card1/ids";
import { NBA_CARDS_ID } from "@/lib/card7/ids";
import { LINE_CARDS_ID } from "@/lib/card2/ids";
import { WX_CARDS_ID } from "@/lib/card13/ids";
import { KNOW_LABEL, knowOf, knowWords } from "@/lib/card15/know";
import { madeUpRun, RUN_LABEL, runCaption, runChance, togetherWords, WINTER_LABEL, winterWords } from "@/lib/card18/winter";
import { endsAt, oneOpenEasy, partsOf, runEasy, togetherEasy, winterEasy } from "@/lib/card20/card-words";
import { BOOK_KEY, dayAmounts, mergeBooks, readBook, shownToday, type DayBook } from "@/lib/card20/day";
import { coinPage } from "@/lib/card1/words";
import type { CardsView } from "@/lib/kpm157/store.server";
import { ABOUT, buyWords, lookLine, lookTitle, oneOpen, soonestFirst } from "@/lib/card11/look";
import { asOf, clockGap, elsewhereWords, firstWords, isOpen, noneWords, oneWords, openByEnd, rowOf, titleOf, toLeave, LOOK, WHY_NONE } from "@/lib/card29/list";
import { FOLD_FROM } from "@/lib/card29/owner";
import { doneNote, LEAVE_IT, payEasy, PAYS_BIG, withEnd } from "@/lib/card33/ends";
import { WhenKnow } from "@/components/when-know";
import { closedCard, FOOT, HELP, moreOf, NOTHING, TITLE, usd } from "@/lib/kpm157/words";

const TONE: Record<State, PillTone> = { BET: "up", "PRACTICE ONLY": "accent", PASS: "warn", DONE: "muted" };
const MINE_KEY = "pd-bet-cards-mine", SEEN_KEY = "pd-bet-cards-on";
type Mine = { budget: string; loss: string };
const amount = (x: string): number | null => { const n = Number(x.replace(/[$,\s]/g, "")); return x.trim() === "" || !Number.isFinite(n) || n < 0 ? null : n; };

function Line({ label, children }: { label: string; children: string }) {
  return (
    <div className="grid grid-cols-[4.75rem_1fr] gap-x-2 sm:grid-cols-[5.5rem_1fr] text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

const anchorOf = (c: Card) => `bet-card-${c.key.replace(/[^\w-]+/g, "-")}`;
/** card11: the open cards in one look; a tap goes to the card. The address bar stays as it is, since the page reads its own links from there. */
function OneLook({ cards, now, easy }: { cards: readonly Card[]; now: number; easy?: boolean }) {
  const buy = buyWords(cards);
  const go = (e: MouseEvent, id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ block: "start" });
    el.focus({ preventScroll: true });
  };
  return (
    <div className="space-y-2 text-sm" data-one-look="">
      <p className="text-muted">{ABOUT}</p>
      <h3 className="font-medium">{cards.length > 1 ? lookTitle(cards) : easy ? oneOpenEasy(cards[0], now) : oneOpen(cards[0], now)}</h3>
      {cards.length > 1 && <ul className="divide-y divide-border rounded-xl border border-border">
        {cards.map((c) => { const l = lookLine(c, now), id = anchorOf(c); return (
          <li key={c.key}>
            <a href={`#${id}`} onClick={(e) => go(e, id)} className="grid min-h-11 grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-3 py-2 no-underline hover:bg-surface-2 sm:grid-cols-[8.75rem_1fr_auto]">
              <span><Pill tone={TONE[c.state]} dot>{l.state}</Pill></span>
              <span className="text-right text-muted sm:order-last">{easy ? endsAt(c, now) : l.ends}</span>
              <span className="col-span-2 min-w-0 break-words text-fg sm:col-span-1">{l.pick} <span className="whitespace-nowrap font-medium">{l.pay}</span></span>
            </a>
          </li>
        ); })}
      </ul>}
      {buy && <p>{buy}</p>}
    </div>
  );
}

/** card29: the same in the order the bets end, with the amount, a mark on what ends within three hours, and below them the cards to leave alone. */
function OneList({ open, leave, amounts, now, go, ends }: { /** card33 */ ends?: boolean; open: readonly Card[]; leave: readonly Card[]; amounts: ReadonlyMap<string, Practice> | null; now: number; go: (id: string) => void }) {
  const buy = buyWords(open), rows = [...open, ...leave.slice(0, LOOK.leaveShown)], more = leave.length - LOOK.leaveShown;
  return (
    <div className="space-y-2 text-sm" data-one-look="" data-one-list="">
      <p className="text-muted">{firstWords(open)}</p>
      <h3 className="font-medium">{rows.length > 1 ? titleOf(open.length, leave.length) : oneWords(open[0], now)}</h3>
      {rows.length > 1 && <ul className="divide-y divide-border rounded-xl border border-border">
        {rows.map((c) => { const r = rowOf(c, now, c.state === "BET" ? (amounts?.get(c.key) ?? null) : null), id = anchorOf(c); return (
          <li key={c.key}>
            <a href={`#${id}`} onClick={(e) => { e.preventDefault(); go(id); }} className="block min-h-11 space-y-1 px-3 py-2 no-underline hover:bg-surface-2">
              <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="flex items-center gap-2"><Pill tone={TONE[r.state]} dot>{r.state}</Pill>{ends && r.state === "PASS" && <span>{LEAVE_IT}</span>}</span>
                <span className={r.soon ? "font-medium text-warn" : "text-muted"} data-soon={r.soon ? "" : undefined}>{r.ends}</span>
              </span>
              <span className={`block min-w-0 break-words ${r.pay ? "text-fg" : "text-muted"}`}>{r.pick}</span>
              {r.pay && <span className="block font-medium text-fg">{ends ? payEasy(r.pay) : r.pay}</span>}
              {r.note && <span className="block text-muted">{r.note}</span>}
            </a>
          </li>
        ); })}
      </ul>}
      {more > 0 && <p className="text-muted">{more} more not to pick now {more === 1 ? "stands" : "stand"} under "Shown earlier".</p>}
      {buy && <p>{buy}</p>}
    </div>
  );
}

/** card18: one made-up run of 50 bets, in order: a full box is a loss. */
function RunPicture({ card, easy }: { card: Card; easy?: boolean }) {
  const run = madeUpRun(runChance(card));
  return run && (
    <div className="space-y-1 pt-1" data-run-picture="">
      <div className="grid w-fit grid-cols-[repeat(25,0.5rem)] gap-0.5" aria-hidden="true">
        {run.won.map((w, i) => <span key={i} className={`size-2 rounded-[2px] border border-muted ${w ? "" : "bg-muted"}`} />)}
      </div>
      <p>{easy ? runEasy(runCaption(run), card) : runCaption(run)}</p>
    </div>
  );
}

/** What stands behind "Show me more"; built when the fold is first opened. card20: in five parts, in the order people ask, while that switch is on. */
export function CardMore({ card, view, mine, now }: { card: Card; view: CardsView; mine: Practice | null; now: number }) {
  const all = moreOf(card, now, card.coin ? (view.coinsSoFar ?? null) : isNba(card.kind) ? (view.nbaSoFar ?? null) : card.weather ? (view.wxSoFar ?? null) : card.line ? (view.linesSoFar ?? null) : view.soFar, mine);
  const end = view.ends ? withEnd(card, all, view.rules, now) : null, more = end?.rest ?? all;
  const line = (m: { label: string; text: string }) => (
    <div key={m.label}>
      <dt className="font-medium">{m.label}</dt>
      <dd className="text-muted">{m.text}{view.winter && m.label === RUN_LABEL && <RunPicture card={card} easy={view.easy} />}</dd>
    </div>
  );
  const winter = view.winter && (
    <div data-winter="">
      <dt className="font-medium">{WINTER_LABEL}</dt>
      <dd className="text-muted">{view.easy ? winterEasy(card.kind) : winterWords(card.kind)}</dd>
    </div>
  );
  const know = view.know && (
    <div data-know="">
      <dt className="font-medium">{KNOW_LABEL}</dt>
      <dd className="text-muted">{knowWords(knowOf(card.kind))}</dd>
    </div>
  );
  const test = <TestLink id={card.coin ? COIN_CARDS_ID : isNba(card.kind) ? NBA_CARDS_ID : card.weather ? WX_CARDS_ID : card.line ? LINE_CARDS_ID : CARDS_ID}>How these cards are tested</TestLink>;
  if (view.easy) return (
    <div className="space-y-4 px-3 pb-3 text-sm" data-easy="">
      {end && <dl className="space-y-2" data-ends="">{[...end.first, ...(card.state === "DONE" ? [end.rule] : [])].map(line)}</dl>}
      {partsOf(card, more, view.rules, now).map((p) => (end && card.state === "DONE" ? { ...p, lines: p.lines.filter((m) => m.label !== end.rule.label) } : end ? { ...p, lines: p.lines.map((m) => (m.label === end.rule.label ? end.rule : m)) } : p)).filter((p) => !end || p.lines.length > 0).map((p) => (
        <section key={p.group}>
          <h4 className="font-semibold">{p.group}</h4>
          <dl className="mt-1 space-y-2">
            {p.lines.map(line)}
            {p.group === "What could go wrong" && winter}
            {p.group === "When we check" && know}
          </dl>
          {p.group === "When we check" && <p className="mt-2">{test}</p>}
        </section>
      ))}
    </div>
  );
  return (
    <dl className="space-y-2 px-3 pb-3 text-sm" data-ends={end ? "" : undefined}>
      {end && [...end.first, end.rule].map(line)}
      {more.map(line)}
      {winter}
      {know}
      <div>{test}</div>
    </dl>
  );
}

export function BetCard({ card, view, mine, now }: { card: Card; view: CardsView; mine: Practice | null; now: number }) {
  const w = closedCard(card, mine), note = (view.ends ? doneNote(card, now) : null) ?? w.note;
  return (
    <li id={anchorOf(card)} tabIndex={-1} className="min-w-0 scroll-mt-28 rounded-xl border border-border bg-bg" data-bet-card={card.state}>
      <div className="space-y-2 px-3 py-3">
        <p className="flex flex-wrap items-center gap-2 text-sm"><Pill tone={TONE[card.state]} dot>{w.state}</Pill>{note && <span className="font-medium">{note}</span>}</p>
        {card.coin && (card.state === "BET" || card.state === "PRACTICE ONLY") && <p className="text-sm"><a className="inline-flex min-h-11 items-center underline sm:min-h-0" href={coinPage(card.coin)} data-coin-price="">See the {card.coin.name} price now</a></p>}
        <dl className="space-y-1.5">
          <Line label="What">{w.what}</Line>
          <Line label="Pay up to">{w.pay}</Line>
          <Line label="How much">{w.amount}</Line>
          <Line label="Why">{w.why}</Line>
        </dl>
      </div>
      <Fold lazy summary="Show me more" className="border-t border-border">
        <CardMore card={card} view={view} mine={mine} now={now} />
      </Fold>
    </li>
  );
}

/** The whole part from one picture; it reads nothing itself. */
export function BetCardsPart({ view, venue, now, foldFrom = FOLD_FROM }: { view: CardsView; venue?: "kalshi" | "polymarket"; now: number; /** card29: from how many open cards on they stand folded */ foldFrom?: number }) {
  const [big, setBig] = useState(false), [mine, setMine] = useState<Mine>({ budget: "", loss: "" }), [settled, setSettled] = useState<Mine>({ budget: "", loss: "" });
  useEffect(() => {
    try {
      const v = JSON.parse(window.localStorage.getItem(MINE_KEY) ?? "null") as Partial<Mine> | null;
      const was = { budget: String(v?.budget ?? ""), loss: String(v?.loss ?? "") };
      if (v) { setMine(was); setSettled(was); }
    } catch { /* a private window keeps nothing */ }
  }, []);
  // card20: an amount is shown only for what stands in the boxes a moment, since every amount shown counts for the day.
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(mine), 1200);
    return () => window.clearTimeout(t);
  }, [mine]);
  const keep = (next: Mine) => {
    setMine(next);
    try { window.localStorage.setItem(MINE_KEY, JSON.stringify(next)); } catch { /* not kept past this visit */ }
  };
  // card29: with the one list on, a card that has run out since the page was read ends here too, and the list follows the end of each bet.
  const look = view.look, asNow = look ? view.cards.map((c) => asOf(c, now)) : view.cards, stand = look ? asNow.filter(isOpen) : asNow;
  const here = stand.filter((c) => !venue || c.venue === venue), elsewhere = stand.length - here.length, open = look ? openByEnd(here) : soonestFirst(here), list = big ? bigPayouts(here) : open;
  const past = (look ? [...asNow.filter((c) => !isOpen(c)), ...view.past] : view.past).filter((c) => !venue || c.venue === venue), budget = amount(settled.budget), loss = amount(settled.loss), bets = view.cards.some((c) => c.state === "BET");
  // Worked out over every card, so that the limits for one game and one day hold across both exchanges. card20: and together with what
  // this device was shown before today, so that a card that is over still counts. The book stays on the device.
  const cards = view.cards, held = useRef<DayBook>({}), [given, setGiven] = useState<{ amounts: Map<string, Practice>; today: number } | null>(null);
  useEffect(() => {
    if (budget == null) { setGiven(null); return; }
    const at = Date.now();
    let kept: string | null = null;
    try { kept = window.localStorage.getItem(BOOK_KEY); } catch { /* a private window keeps nothing: this visit's own book is used */ }
    const { amounts, book } = dayAmounts(cards, budget, loss, readBook(JSON.stringify(mergeBooks(held.current, readBook(kept, at))), at), at);
    held.current = book;
    try { if (Object.keys(book).length) window.localStorage.setItem(BOOK_KEY, JSON.stringify(book)); } catch { /* not kept past this visit */ }
    setGiven({ amounts, today: shownToday(book, at) });
  }, [cards, budget, loss]);
  // card29: a tap on a row goes to its card; a fold it stands in is opened first.
  const [folds, setFolds] = useState({ cards: false, past: false }), [to, setTo] = useState<string | null>(null), folded = look != null && list.length >= foldFrom;
  useEffect(() => {
    const el = to == null ? null : document.getElementById(to);
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    el.focus({ preventScroll: true });
    setTo(null);
  }, [to, folds]);
  const go = (id: string) => {
    const gone = past.some((c) => anchorOf(c) === id);
    setFolds((f) => ({ cards: f.cards || !gone, past: f.past || gone }));
    setTo(id);
  };
  const other = venue === "kalshi" ? "Polymarket" : "Kalshi", together = view.winter ? (view.easy ? togetherEasy(open) : togetherWords(open)) : null;
  const cardList = (
    <ul className="grid items-start gap-3 md:grid-cols-2">
      {list.map((c) => <BetCard key={c.key} card={c} view={view} mine={c.state === "BET" ? (given?.amounts.get(c.key) ?? null) : null} now={now} />)}
    </ul>
  );
  return (
    <Panel label={TITLE}>
      <PanelHeader title={TITLE} />
      <div className="space-y-3 px-4 py-3 sm:px-5">
        {look && list.length > 0 && <OneList open={openByEnd(list)} leave={big ? [] : toLeave(past, now)} amounts={given?.amounts ?? null} now={now} go={go} ends={view.ends} />}
        {!look && list.length > 0 && <OneLook cards={soonestFirst(list)} now={now} easy={view.easy} />}
        {here.length > 0 && <div className="flex flex-wrap gap-2" role="group" aria-label="Which cards">
          {([[false, "All cards"], [true, view.ends ? PAYS_BIG : "Big payouts"]] as const).map(([v, name]) => (
            <button key={name} type="button" aria-pressed={big === v} onClick={() => setBig(v)} className={`min-h-11 rounded-full border px-4 text-sm ${big === v ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`}>{name}</button>
          ))}
        </div>}
        {list.length ? (folded ? <Fold summary={`The ${list.length} cards`} open={folds.cards} onToggle={(v) => setFolds((f) => ({ ...f, cards: v }))}>{cardList}</Fold> : cardList) : look && !(big && here.length) ? (
          <div className="space-y-2 text-sm" data-bet-cards-none="">
            <p className="font-medium">{noneWords(look)}</p>
            {elsewhere > 0 && <p className="text-muted">{elsewhereWords(elsewhere, other)}</p>}
            {elsewhere === 0 && view.why && <Fold summary={WHY_NONE}><p className="text-muted">{view.why}</p></Fold>}
          </div>
        ) : (
          <div className="space-y-2 text-sm" data-bet-cards-none="">
            <p className="font-medium">{big && here.length ? "No big payout is worth it right now" : NOTHING}</p>
            <p className="text-muted">{big && here.length ? "None of the cards pays three times its cost or more." : elsewhere > 0 ? `No card here. There ${elsewhere === 1 ? "is 1" : `are ${elsewhere}`} on ${other}.` : view.why}</p>
            <p className="text-muted">{view.when}</p>
          </div>
        )}
        {together && list.length > 0 && <p className="text-sm text-muted" data-together="">{together}</p>}
        {past.length > 0 && (
          <Fold lazy summary={`Shown earlier (${past.length})`} open={folds.past} onToggle={(v) => setFolds((f) => ({ ...f, past: v }))}>
            <ul className="grid items-start gap-3 pt-2 md:grid-cols-2">{past.map((c) => <BetCard key={c.key} card={c} view={view} mine={null} now={now} />)}</ul>
          </Fold>
        )}
        {view.whenKnow && <WhenKnow view={view.whenKnow} />}
        <Fold summary="Your budget and loss limit">
          <div className="space-y-2 pt-1 text-sm">
            <p className="text-muted">Used only for cards that say BET. {bets ? "" : "There are none today. "}What you type stays on this device. We never see it.</p>
            <div className="flex flex-wrap gap-3">
              {([["budget", "Budget in dollars"], ["loss", "Most you can lose in a day"]] as const).map(([k, name]) => (
                <label key={k} className="flex flex-col gap-1">
                  <span>{name}</span>
                  <input inputMode="decimal" autoComplete="off" value={mine[k]} onChange={(e) => keep({ ...mine, [k]: e.target.value })} onBlur={() => setSettled(mine)} className="min-h-11 w-44 rounded-lg border border-border bg-bg px-3" />
                </label>
              ))}
            </div>
            {given && given.today > 0 && <p className="text-muted" data-shown-today="">Shown to you today: {usd(given.today)} in all. It counts until midnight in New York, also when a card is over.</p>}
          </div>
        </Fold>
        <p className="text-xs text-muted">
          {FOOT} Is betting no longer fun? Get help: <a className="underline" href={HELP.url} target="_blank" rel="noreferrer">{HELP.name}</a>, <a className="underline" href={HELP.tel}>{HELP.phone}</a>.
        </p>
      </div>
    </Panel>
  );
}

export function BetCards({ venue }: { venue?: "kalshi" | "polymarket" }) {
  const read = useServerFn(loadBetCards);
  // The room is kept while loading only where this device saw the part last time, so a page without it never jumps.
  const [state, setState] = useState<{ view: CardsView | null; now: number; loading: boolean }>({ view: null, now: 0, loading: false });
  const gap = useRef(0), ticks = state.view?.look != null;
  useEffect(() => {
    let live = true;
    try { if (window.localStorage.getItem(SEEN_KEY) === "1") setState((s) => ({ ...s, loading: true })); } catch { /* none kept */ }
    const get = () => read().then((view) => {
      if (!live) return;
      gap.current = view?.look ? clockGap(view.look.now, Date.now()) : 0;
      setState({ view, now: Date.now() + gap.current, loading: false });
      try { if (view) window.localStorage.setItem(SEEN_KEY, "1"); else window.localStorage.removeItem(SEEN_KEY); } catch { /* none kept */ }
    }).catch(() => live && setState((s) => ({ ...s, view: null, loading: false })));
    void get();
    // A card goes stale within minutes: the picture is read again while the page is in front.
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void get(); }, 3 * 60_000);
    return () => { live = false; window.clearInterval(t); };
  }, [read]);
  // card29: "ends in 2 hours" and "too old" go on by themselves, and at once when a page left open comes to the front.
  useEffect(() => {
    if (!ticks) return;
    const tick = () => { if (document.visibilityState === "visible") setState((s) => ({ ...s, now: Date.now() + gap.current })); };
    const t = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [ticks]);
  if (state.view) return <BetCardsPart view={state.view} venue={venue} now={state.now} />;
  return state.loading ? <div className="min-h-64 rounded-xl border border-border bg-surface" role="status" aria-label="Reading the cards" /> : null;
}
