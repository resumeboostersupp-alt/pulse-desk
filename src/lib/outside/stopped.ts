// Sources a question's page used to show and this site no longer reads (bp15, 2026-12-28). Each one is also on the
// refused-host gate (ingest/refused-hosts.ts), so no route can ask it. This list does the two things the gate cannot:
// it drops a figure stored before the stop, so no old one is shown, and it gives the page one plain sentence on the
// questions where the figure used to stand. Pure: no request is made here.
import type { OutsideQuestion, OutsideRead } from "./types.ts";
import { isMensGame } from "./college-hoops.ts";
import { matchBeaQuestion } from "./bea-releases.ts";
import { matchBinancePair } from "./binance.ts";
import { matchBoxQuestion } from "./box-office.ts";
import { matchBank } from "./central-banks.ts";
import { matchChartQuestion } from "./charts.ts";

export type StoppedSource = { /** OutsideRead.id of its old reads. */ id: string; host: string; name: string; since: string; applies: (q: OutsideQuestion) => boolean; text: string };

export const STOPPED_SOURCES: readonly StoppedSource[] = [
  {
    id: "torvik-trank",
    host: "barttorvik.com",
    name: "T-Rank",
    since: "2026-12-28",
    applies: isMensGame,
    text: "T-Rank, a college basketball rating, is no longer read here: its publisher asks programs not to read the file its win chances came from.",
  },
  // src21: stopped by the owner on 2026-12-28. Reads from a replacement link to the replacement's own site, so they are
  // not dropped here; the old ids of the direct reads were central-bank-boc and bea-gdp/bea-pce on the old addresses.
  {
    id: "boxofficemojo", host: "boxofficemojo.com", name: "Box Office Mojo", since: "2026-12-28",
    applies: (q) => matchBoxQuestion(q) != null,
    text: "Box office totals from Box Office Mojo are no longer read here: its terms do not allow automated reading.",
  },
  {
    id: "billboard", host: "billboard.com", name: "Billboard", since: "2026-12-28",
    applies: (q) => { const c = matchChartQuestion(q)?.chart; return c === "hot-100" || c === "billboard-200"; },
    text: "Billboard's charts are no longer read here: its terms do not allow tools that collect or analyse them.",
  },
  {
    id: "bank-of-canada", host: "bankofcanada.ca", name: "Bank of Canada", since: "2026-12-28",
    applies: (q) => matchBank(q)?.bank === "boc",
    text: "The Bank of Canada's own site is no longer read here: its terms page refused our check, so we could not confirm that automated reading is allowed. Where its rate is shown, it comes from the Bank for International Settlements, whose table can be a week or two behind.",
  },
  {
    id: "bea", host: "bea.gov", name: "Bureau of Economic Analysis", since: "2026-12-28",
    applies: (q) => matchBeaQuestion(q) != null,
    text: "The Bureau of Economic Analysis's own site is no longer read here: it asks programs to stay out. Where its figures or release dates are shown, they come from the copy the St. Louis Fed publishes (FRED).",
  },
  {
    id: "binance-settling-price", host: "binance.vision", name: "Binance", since: "2026-12-28",
    applies: (q) => matchBinancePair(q) != null,
    text: "This question settles on Binance's own price, which is no longer read here: Binance refused this site's requests. A price from another exchange can differ from the one that settles it.",
  },
];

const onHost = (url: unknown, host: string): boolean => {
  try {
    const h = new URL(String(url)).hostname.toLowerCase();
    return h === host || h.endsWith(`.${host}`);
  } catch {
    return false;
  }
};

/** True when a read (perhaps one stored earlier) came from a source this site has stopped reading: it is not shown. */
export function fromStopped(r: Pick<OutsideRead, "id" | "url">): boolean {
  return STOPPED_SOURCES.some((s) => r.id === s.id || onHost(r.url, s.host));
}

/** The sentences a question's page shows for the stopped sources that used to speak on such a question. */
export function stoppedNotes(q: OutsideQuestion): string[] {
  return STOPPED_SOURCES.filter((s) => s.applies(q)).map((s) => s.text);
}
