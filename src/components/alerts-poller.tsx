// While any page of the desk is open, asks the server every five minutes for today's alert events on the watched
// symbols (one read of one kv row, filtered in the database) and shows a browser notification for each new one.
// It only asks while the page is visible, or while notifications are allowed (a background tab can then still alert).
// Nothing is asked when the watchlist is empty. Events already shown are remembered in this browser only.
import { useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadAlertsView } from "@/lib/board.functions";
import { kindOn, toNotify, type AlertKind } from "@/lib/board";
import { BADGE_EVENT, type AlertsToday } from "@/lib/nav-badges";
import { readWatch, WATCH_EVENT } from "@/components/watch-star";
import { loadAssetSignal } from "@/lib/signals/signal.functions";
import { FLIP_EVERY_MS, FLIP_KEY, FLIP_MAX, buyFlips, flipNotice, readFlipState, verdictFromAnswer } from "@/lib/buy-flip";
import { boardOfListing, type Board } from "@/lib/rating-words";

export const SHOWN_KEY = "pulse-desk-alerts-shown";
/** Which alert kinds this browser switched on (the squeeze kinds start off) or off (the others start on). */
export const KINDS_KEY = "pulse-desk-alert-kinds";
export const KINDS_EVENT = "pulse-desk-alert-kinds-changed";

export function readKinds(): { on: Set<string>; off: Set<string> } {
  try {
    const v = JSON.parse(window.localStorage.getItem(KINDS_KEY) ?? "null") as { on?: unknown; off?: unknown } | null;
    const set = (x: unknown) => new Set(Array.isArray(x) ? x.filter((k): k is string => typeof k === "string") : []);
    return { on: set(v?.on), off: set(v?.off) };
  } catch {
    return { on: new Set(), off: new Set() };
  }
}

/** Switch one kind on or off in this browser only. */
export function setKind(kind: AlertKind, enabled: boolean): void {
  const k = readKinds();
  k.on.delete(kind);
  k.off.delete(kind);
  if (enabled) k.on.add(kind);
  else k.off.add(kind);
  try {
    window.localStorage.setItem(KINDS_KEY, JSON.stringify({ on: [...k.on], off: [...k.off] }));
    window.dispatchEvent(new Event(KINDS_EVENT));
  } catch {
    /* private mode: the choice lasts this page only */
  }
}
export const POLL_MS = 5 * 60_000;

function readShown(): { day: string; ids: string[] } {
  try {
    const v = JSON.parse(window.localStorage.getItem(SHOWN_KEY) ?? "null") as { day?: unknown; ids?: unknown } | null;
    return v && typeof v.day === "string" && Array.isArray(v.ids) ? { day: v.day, ids: v.ids.filter((x): x is string => typeof x === "string") } : { day: "", ids: [] };
  } catch {
    return { day: "", ids: [] };
  }
}

export function AlertsPoller() {
  const fetchAlerts = useServerFn(loadAlertsView);
  const busy = useRef(false);
  useEffect(() => {
    const look = async () => {
      if (busy.current) return;
      const allowed = typeof Notification !== "undefined" && Notification.permission === "granted";
      if (document.visibilityState !== "visible" && !allowed) return;
      const symbols = readWatch().map((x) => x.symbol.toUpperCase());
      if (!symbols.length) return;
      busy.current = true;
      try {
        const view = await fetchAlerts({ data: { symbols, others: 0 } });
        if (!view?.day) return;
        // nav2c: the sidebar marks the tabs that list these stored events (only while the list's session is today in New York).
        window.dispatchEvent(new CustomEvent<AlertsToday>(BADGE_EVENT, { detail: { day: view.day, kinds: view.watched.map((e) => e.kind) } }));
        const before = readShown();
        // The first look of a day only notes what is already there when notifications are off; with them on, it alerts.
        const shown = new Set(before.day === view.day ? before.ids : []);
        const kinds = readKinds();
        const fresh = toNotify(view.watched, symbols, shown).filter((e) => kindOn(e.kind, kinds.on, kinds.off));
        const next = { day: view.day, ids: [...shown, ...view.watched.map((e) => e.id)].slice(-2000) };
        try {
          window.localStorage.setItem(SHOWN_KEY, JSON.stringify(next));
        } catch {
          /* it may alert again next time */
        }
        if (!allowed || !fresh.length) return;
        if (fresh.length > 3) new Notification(`Pulse Desk: ${fresh.length} alerts for your watchlist`, { body: fresh.slice(0, 3).map((e) => e.title).join(" · ") });
        else for (const e of fresh) new Notification(`Pulse Desk: ${e.title}`, { body: e.body, tag: e.id });
      } catch {
        /* the next look tries again */
      } finally {
        busy.current = false;
      }
    };
    void look();
    const timer = window.setInterval(() => void look(), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void look();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(WATCH_EVENT, onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(WATCH_EVENT, onVisible);
    };
  }, [fetchAlerts]);
  return null;
}

/**
 * ux2 B3: a notification when a starred stock or fund turns BUY (opt-in: the "buy-flip" alert kind starts off). While a
 * page of the desk is open, about once an hour, it reads each starred stock's answer (the same one its page reads, kept
 * five minutes on the server) one after another, works out the page's BUY / NOT A BUY, and notifies the ones that
 * turned BUY since the last look. The verdicts are remembered in this browser only; nothing new is stored anywhere.
 */
export function BuyFlipWatcher() {
  const ask = useServerFn(loadAssetSignal);
  const busy = useRef(false);
  useEffect(() => {
    const look = async () => {
      if (busy.current || document.visibilityState !== "visible") return;
      const kinds = readKinds();
      if (!kindOn("buy-flip", kinds.on, kinds.off)) return;
      const before = readFlipState(window.localStorage.getItem(FLIP_KEY));
      if (Date.now() - before.at < FLIP_EVERY_MS) return;
      const stocks = readWatch().filter((x) => x.kind === "equity").slice(0, FLIP_MAX);
      if (!stocks.length) return;
      busy.current = true;
      try {
        const now: Record<string, "BUY" | "NOT A BUY" | null> = {};
        const boards = new Map<string, Board>();
        for (const s of stocks) {
          const sym = s.symbol.toUpperCase();
          const got = await ask({ data: { kind: "equity", id: sym } }).catch(() => null);
          now[sym] = verdictFromAnswer(got, "equity", sym);
          boards.set(sym, boardOfListing("stocks-indicator", got?.strict?.kind));
        }
        const { flipped, next } = buyFlips(before.verdicts, now);
        try {
          window.localStorage.setItem(FLIP_KEY, JSON.stringify({ at: Date.now(), verdicts: next }));
        } catch {
          /* private mode: it reads again next time */
        }
        const allowed = typeof Notification !== "undefined" && Notification.permission === "granted";
        if (!allowed) return;
        for (const sym of flipped) { const t = flipNotice(sym, boards.get(sym)); new Notification(t.title, { body: t.body, tag: `buy-flip|${sym}` }); }
      } finally {
        busy.current = false;
      }
    };
    void look();
    const timer = window.setInterval(() => void look(), 10 * 60_000);
    const again = () => void look();
    document.addEventListener("visibilitychange", again);
    window.addEventListener(KINDS_EVENT, again);
    window.addEventListener(WATCH_EVENT, again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener(KINDS_EVENT, again);
      window.removeEventListener(WATCH_EVENT, again);
    };
  }, [ask]);
  return null;
}
