// learn1 (owner 2026-12-14: "This needs to give accurate buy and sell ratings"; "I don't need to see the reporting just
// make sure it's factored into our buy and sell ratings"): the winners and losers model's rating on a stock's Signal
// card. The rating is prominent; the held-out figures behind it sit under one small "i". A call the held-out test did
// not support reads HOLD, no reliable call. Not advice: no orders, no sizes.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadModelRating, type ModelRatingAnswer } from "@/lib/learn/rating.functions";
import { agreement, type Rating } from "@/lib/learn/wl-model";
import { modelRatingWords } from "@/lib/rating-words";
import { ratingEvidence } from "@/lib/rating-evidence";
import { learn8Bases } from "@/lib/learn/learn8-arms";
/**
 * sig1: the chance's base rate. learn8's date-matched base (2026-12-21-learn8-rating-base-rates): the share of every
 * scan stock read on the same dates that beat SPY after costs over 20 sessions. A chance shown with no base reads like
 * a forecast; most stocks do not beat SPY after costs.
 */
const ANY_STOCK_20 = ((learn8Bases?.ratings ?? []) as Array<{ rating: string; h: number; base: number | null; from: string | null; to: string | null }>).filter((r) => r.rating === "Signal card BUY" && r.h === 20 && r.base != null && r.from && r.to).map((r) => ({ base: r.base!, from: r.from!, to: r.to! }))[0] ?? null;

const TONE: Record<string, string> = {
  "STRONG BUY": "border-up bg-up/15 text-up",
  BUY: "border-up/60 text-up",
  HOLD: "border-border text-muted",
  SELL: "border-down/60 text-down",
  "STRONG SELL": "border-down bg-down/15 text-down",
};

/** buys6: `shownBuy`: the stock is a BUY on the pages. A model BUY on a stock that is not reads HOLD, so the card never says both. */
export function ModelRating({ symbol, passingRuleBuy, shownBuy = true }: { symbol: string; passingRuleBuy: boolean; shownBuy?: boolean }) {
  const ask = useServerFn(loadModelRating);
  const [got, setGot] = useState<ModelRatingAnswer | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    setGot(null);
    ask({ data: { symbol } }).then((v) => alive && setGot(v)).catch(() => alive && setGot(null));
    return () => {
      alive = false;
    };
  }, [ask, symbol]);
  if (!got || !got.rating) {
    return got?.unavailable ? <p className="mt-2 text-[11px] text-muted" data-model-rating="none">Model rating: {got.unavailable}</p> : null;
  }
  const held = /BUY/.test(got.rating) && !shownBuy;
  const rating = (held ? "HOLD" : got.rating) as Rating;
  const agree = agreement(rating, passingRuleBuy);
  // learn5 item 2: a BUY or SELL band reads qualified until the model's live record passes (rating-words.ts).
  const words = modelRatingWords(rating);
  return (
    <div className="mt-2" data-model-rating={rating}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">Model rating:</span>
        <span className={`rounded border px-2 py-0.5 text-base font-bold tracking-wide ${TONE[rating] ?? TONE.HOLD}`} data-model-proven={words.note ? "0" : undefined}>{words.word}</span>
        {words.note ? <span className="text-xs text-muted" data-evidence="" title={ratingEvidence("stocks-model", /SELL/.test(rating) ? "sell" : "buy").line}>{words.note}</span> : null}
        {agree ? <span className={`text-xs font-semibold ${agree === "confirmed" ? "text-up" : "text-warn"}`}>{agree === "confirmed" ? "confirmed by a tested rule" : "mixed: a tested rule disagrees"}</span> : null}
        <button
          type="button"
          aria-expanded={open}
          aria-label="How this rating was tested"
          title={got.details.join("\n")}
          onClick={() => setOpen((x) => !x)}
          className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-border text-[11px] text-muted hover:bg-surface-2"
        >
          i
        </button>
      </div>
      {got.chance20 != null ? (
        <p className="mt-0.5 text-xs text-muted">
          {Math.round(got.chance20 * 100)}% chance to beat SPY over 20 sessions after costs{ANY_STOCK_20 ? ` (any stock read on the same dates did ${Math.round(ANY_STOCK_20.base * 100)}% of the time, ${ANY_STOCK_20.from.slice(0, 7)} to ${ANY_STOCK_20.to.slice(0, 7)})` : ""} · its history test did not pass; live record running · {got.day}
        </p>
      ) : null}
      {open ? (
        <ul className="mt-1 space-y-0.5 rounded border border-border bg-surface px-2 py-1 text-[11px] leading-snug text-muted">
          {held ? <li>The chance alone gives {got.rating}; shown as HOLD because the stock is not a BUY under the stricter rule.</li> : null}
          {got.heldBack ? <li>The chance alone gives {got.heldBack}; shown as HOLD because it {got.heldBackWhy ?? "was not supported in held-out tests"}.</li> : null}
          {got.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
