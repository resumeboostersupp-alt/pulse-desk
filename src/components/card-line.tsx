// card45: one quiet line under the site's top bar while a practice card is open, on every page. It covers nothing by itself, makes no sound
// and counts nothing down; a tap goes to the card. Closed, tapped or seen, it does not come back for that card, and it can be turned off for
// good. Drawn in the browser only; what it may say and when stands in src/lib/card45/line.ts. Nothing is sent to anybody.
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pill } from "@/components/ui/pill";
import { clockGap } from "@/lib/card29/list";
import { readCards } from "@/lib/card45/held";
import { keep, keptNow, onKept } from "@/lib/card45/kept";
import { anchorOf, BADGE, CLOSE, LINE, LINE_LABEL, lineWords, mark, missedAsk, nextAsk, NONE, saidWords, SEE, toTell, TURN_OFF, type Kept, type LineCard } from "@/lib/card45/line";
import { loadCardLine } from "@/lib/card45/line.functions";
import { goTo, hrefOf } from "@/lib/go-event";
import { loadBetCards } from "@/lib/kpm157/cards.functions";
import { isQuietView } from "@/lib/quiet-view";

/** The line from what it is given; it asks for nothing. */
export function CardLineRow({ cards, onSee, onClose, onOff }: { cards: readonly LineCard[]; onSee: () => void; onClose: () => void; onOff: () => void }) {
  const to = { tab: "buy" as const, view: "bets", anchor: anchorOf(cards[0]) }, button = "inline-flex min-h-11 items-center rounded-md px-1 text-xs text-muted sm:px-2 sm:text-sm hover:text-fg";
  return (
    <section aria-label={LINE_LABEL} data-card-line="" className="max-h-[40dvh] overflow-y-auto border-t border-border bg-surface text-sm">
      <div className="mx-auto flex max-w-[var(--page-max)] flex-wrap items-center gap-x-3 px-3 py-1 [overflow-wrap:anywhere] sm:px-4 lg:px-8">
        <p className="min-w-0 flex-[1_1_16rem] pt-1 leading-snug sm:pb-1"><Pill tone="accent" dot>{BADGE}</Pill> {lineWords(cards)}</p>
        <div className="-mx-1 flex flex-wrap items-center gap-x-1 sm:-mx-2">
          <a href={hrefOf(to)} className={`${button} text-fg underline`} onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            goTo(to);
            onSee();
          }}>{SEE}</a>
          <button type="button" className={button} onClick={onClose}>{CLOSE}</button>
          <button type="button" className={button} onClick={onOff}>{TURN_OFF}</button>
        </div>
      </div>
    </section>
  );
}

/** After a tap the keyboard stands on the card: once it is drawn, and again if the whole page draws it anew in the first 12 seconds. */
function focusCard(id: string) {
  let n = 0, was = false;
  const t = window.setInterval(() => {
    const el = document.getElementById(id), at = document.activeElement, free = !at || at === document.body;
    if (++n > 60 || (was && !free && at !== el)) { window.clearInterval(t); return; }
    if (el && at !== el && (!was || free)) { el.focus({ preventScroll: true }); was = true; }
  }, 200);
}
const TOUCHES = ["pointerdown", "keydown", "wheel", "touchmove"] as const;

export function CardLine() {
  const ask = useServerFn(loadCardLine), cardsOf = useServerFn(loadBetCards);
  const [known, setKnown] = useState<LineCard[]>([]), [kept, setKept] = useState<Kept>(NONE), [now, setNow] = useState(0), [stands, setStands] = useState<ReadonlySet<string>>(() => new Set()), [said, setSaid] = useState("");
  const gap = useRef(0);
  useEffect(() => { const read = () => setKept(keptNow()); read(); return onKept(read); }, []);

  // When to ask: once a page has opened, beside its own reads; then just after each time the site has made its cards. Never while hidden or turned off.
  useEffect(() => {
    if (kept.off || isQuietView()) return;
    let live = true, timer = 0, last = Date.now();
    const spread = Math.random(), clock = () => Date.now() + gap.current;
    const plan = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void get(false), nextAsk(clock(), spread) - clock()); };
    const get = async (opening: boolean) => {
      if (document.visibilityState !== "visible") return;
      last = clock();
      const a = await ask({ data: { opening } }).catch(() => null);
      if (!live) return;
      if (a && !a.on) { setKnown([]); return; }
      if (a) gap.current = clockGap(a.now, Date.now());
      if (a?.cards) setKnown(a.cards);
      setNow(clock());
      plan();
    };
    timer = window.setTimeout(() => void get(true), LINE.openAfterMs);
    const shown = () => { if (document.visibilityState !== "visible") return; setNow(clock()); if (missedAsk(last, clock(), spread)) void get(false); else plan(); };
    document.addEventListener("visibilitychange", shown);
    return () => { live = false; window.clearTimeout(timer); document.removeEventListener("visibilitychange", shown); };
  }, [ask, kept.off]);

  const tell = now ? toTell(known, kept, now, stands) : [], keys = tell.map((c) => c.key).join(" "), lineUp = tell.length > 0 && tell.some((c) => stands.has(c.key));
  // Gone at the card's last minute, without a question.
  useEffect(() => {
    if (!tell.length) return;
    const t = window.setTimeout(() => setNow(Date.now() + gap.current), Math.max(250, Math.min(...tell.map((c) => Date.parse(c.until))) - Date.now() - gap.current + 50));
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, now]);
  // It comes in a still moment, so that nothing moves from under a finger: 1.5 seconds without a touch or a key.
  useEffect(() => {
    if (!keys) return;
    let t = 0;
    const come = () => {
      setStands(new Set(keys.split(" ")));
      const k = keptNow(), fresh = tell.filter((c) => !(c.key in k.said));
      if (fresh.length) { setSaid(saidWords(fresh)); keep((was) => mark(was, "said", fresh.map((c) => c.key), Date.now())); }
    };
    const wait = () => { window.clearTimeout(t); t = window.setTimeout(come, 1500); };
    wait();
    for (const e of TOUCHES) window.addEventListener(e, wait, { passive: true });
    const stop = () => { window.clearTimeout(t); for (const e of TOUCHES) window.removeEventListener(e, wait); };
    const done = window.setTimeout(() => { stop(); come(); }, 20_000);
    return () => { stop(); window.clearTimeout(done); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);
  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(""), 15_000);
    return () => window.clearTimeout(t);
  }, [said]);
  // card46: while the line stands, the page it leads to and its cards are fetched, so that a tap waits for neither.
  useEffect(() => {
    if (!lineUp) return;
    void import("@/components/top-picks").catch(() => undefined);
    void readCards(cardsOf, Date.now()).catch(() => undefined);
  }, [lineUp, cardsOf]);

  const over = () => keep((k) => mark(k, "over", tell.map((c) => c.key), Date.now()));
  const back = () => document.getElementById("main")?.focus({ preventScroll: true });
  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      {lineUp && <CardLineRow cards={tell} onSee={() => { focusCard(anchorOf(tell[0])); over(); }} onClose={() => { over(); back(); }} onOff={() => { keep((k) => ({ ...k, off: true })); back(); }} />}
    </>
  );
}
