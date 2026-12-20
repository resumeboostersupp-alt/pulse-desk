// "New here? Start with these five things" on Today (plain reading stage C, 2026-12-13; owner: "so a novice stock
// trade can understand it"). Five short steps, each one sentence on what to do and one on why, with the page it
// opens. None says what to buy. Each sentence is 25 words or fewer and the whole reads at about grade 8 (tested).
// Pure data.
import type { Tab } from "../nav.ts";

export type NewHereStep = { title: string; what: string; why: string; tab: Tab; link: string };

export const NEW_HERE_KEY = "pulse-desk-new-here";

export const NEW_HERE: readonly NewHereStep[] = [
  {
    title: "Read how much to trust it first",
    what: "Every reading ends with one of a few fixed phrases, such as Tested and passed or Not tested yet.",
    why: "Most readings on this site are not tested yet. Those describe today; they do not predict.",
    tab: "works",
    link: "See what passed a test",
  },
  {
    title: "Look up one stock you know",
    what: "Search for a company you follow and open its page.",
    why: "Each page shows what is unusual about that stock today, with the trust phrase beside each part.",
    tab: "markets",
    link: "Open a stock page",
  },
  {
    title: "Read a bet price as a chance",
    what: "On the bet pages a price of 42 cents means the market gives it about 42 in 100.",
    why: "A share pays $1 if it happens. The price is the crowd's guess, and it is hard to beat.",
    tab: "kalshi",
    link: "Open the bets",
  },
  {
    title: "Check the track record",
    what: "The site writes its calls down before the outcome and grades them later.",
    why: "Compare what it said with what happened before you trust any chance it shows.",
    tab: "record",
    link: "Open the track record",
  },
  {
    title: "Look up any word you do not know",
    what: "Underlined words open a short meaning when you point at them or tap them.",
    why: "The Glossary lists every special word on the site, with an example.",
    tab: "glossary",
    link: "Open the Glossary",
  },
];

/** Whether the guide shows: until the reader closes it in this browser. */
export const newHereShown = (stored: string | null | undefined): boolean => stored !== "closed";
/** The attribute the head script puts on <html> when the guide was closed: the stylesheet hides it before the first paint. */
export const NEW_HERE_CLOSED_ATTR = "data-new-here-closed";
/**
 * tabs15: runs in the head before the first paint. The guide is drawn by the server for everyone; a visitor who closed
 * it gets the attribute here, so it never appears and nothing under it moves. (It used to be drawn only after the
 * page's script read the stored choice, about 3 s in on a phone, pushing "Signals today" off the screen: shift 0.79.)
 */
export const NEW_HERE_HEAD_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(NEW_HERE_KEY)})==="closed")document.documentElement.setAttribute(${JSON.stringify(NEW_HERE_CLOSED_ATTR)},"")}catch(e){}`;
