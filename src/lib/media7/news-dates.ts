// Catalyst dates read from stored headlines (media7, 2026-12-20). Pure: no database, no clock.
//
// Two kinds the Catalysts calendar could not show before, read from what the news store already holds (no new host):
//   fda-decision  a PDUFA date the company states in its own release ("PDUFA target action date of March 15, 2027").
//                 The company's own word, so "declared"; the FDA can act earlier or extend the date.
//   index-change  an S&P Dow Jones Indices release that a company is set to join (or leave) the S&P 500, MidCap 400 or
//                 SmallCap 600, with the day the change takes effect ("prior to the open of trading on Monday,
//                 December 22"). Index funds trade on that day.
// A date is kept only when it is written out (month and day; the year from the text or, when left out, the next such
// day after the story). "First quarter of 2027" and other loose dates are not dates and are dropped. Each date carries
// the time the story was published, its as-of.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\\.?";
const DATE_WORDS = new RegExp(`${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d\\d))?`, "i");
const DATE_NUM = /(\d{1,2})\/(\d{1,2})\/(20\d\d)/;

const pad = (n: number) => String(n).padStart(2, "0");
const isoDay = (y: number, m: number, d: number): string | null => {
  const t = Date.UTC(y, m - 1, d);
  const x = new Date(t);
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};

/** The first written-out date in `text`, the year taken as the next such day on or after `fromDay` when it is left out. */
export function dateIn(text: string, fromDay: string): string | null {
  const w = DATE_WORDS.exec(text);
  const n = DATE_NUM.exec(text);
  if (n && (!w || n.index < w.index)) return isoDay(Number(n[3]), Number(n[1]), Number(n[2]));
  if (!w) return null;
  const name = w[1].toLowerCase().replace(/\.$/, "");
  const m = MONTHS.findIndex((x) => x.startsWith(name.slice(0, 3))) + 1;
  const d = Number(w[2]);
  if (!m || d < 1 || d > 31) return null;
  if (w[3]) return isoDay(Number(w[3]), m, d);
  const y0 = Number(fromDay.slice(0, 4));
  const same = isoDay(y0, m, d);
  return same && same >= fromDay ? same : isoDay(y0 + 1, m, d);
}

export type NewsDate = { kind: "fda-decision" | "index-change"; date: string; title: string; asOf: string; url: string; symbols: string[]; detail: string };
export type DatedStory = { title: string; snippet: string | null; url: string; at: string; source: string; tickers: readonly string[] };

const PDUFA = /\bpdufa\b|prescription drug user fee act/i;
/** The words after "PDUFA ... date" up to the date: "target action date of", "goal date is", "date set for". */
const PDUFA_DATE = /(?:pdufa|prescription drug user fee act(?: \(pdufa\))?)[^.;]{0,60}?\b(?:target action |action |goal |target )?date(?:\s+\(pdufa\))?\s*(?:of|is|was set for|set for|on|:)?\s*([^.;]{4,40})/i;
/** A company's own release (the wire lanes and the newsroom reader), the only voice a PDUFA date is taken from. */
const OWN_VOICE = new Set(["prnewswire", "globenewswire", "newswire-ca", "newsroom"]);

/** A PDUFA date stated in a company's own release, or null. */
export function pdufaOf(s: DatedStory): NewsDate | null {
  if (!OWN_VOICE.has(s.source) || !s.tickers.length) return null;
  const text = `${s.title}. ${s.snippet ?? ""}`;
  if (!PDUFA.test(text)) return null;
  const m = PDUFA_DATE.exec(text);
  if (!m) return null;
  const date = dateIn(m[1], s.at.slice(0, 10));
  if (!date) return null;
  return { kind: "fda-decision", date, title: s.title.slice(0, 160), asOf: s.at, url: s.url, symbols: [...s.tickers], detail: `PDUFA date stated in the company's own release: "${m[0].slice(0, 120).trim()}"` };
}

const SP_INDEX = /s&p (?:500|midcap 400|smallcap 600)/i;
const SP_MOVE = /\b(?:set to join|to join|will join|will replace|to replace|set to replace|will be added|to be added|added to|removed from|will be removed|moving to|to move to)\b/i;
const SP_WHEN = /(?:prior to the open(?:ing)? of trading on|effective (?:prior to the open(?:ing)? of trading )?(?:on )?|before the open on)\s*(?:(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s*)?([^.;]{4,30})/i;
const SPDJI = /s&p dow jones indices|spglobal\.com|prnewswire\.com/i;

/** An S&P index change with its effective day, from an S&P Dow Jones Indices release, or null. */
export function indexChangeOf(s: DatedStory): NewsDate | null {
  if (!s.tickers.length) return null;
  const text = `${s.title}. ${s.snippet ?? ""}`;
  if (!SP_INDEX.test(s.title) || !SP_MOVE.test(s.title)) return null;
  if (!SPDJI.test(`${s.url} ${s.snippet ?? ""}`) && s.source !== "prnewswire") return null;
  const w = SP_WHEN.exec(text);
  if (!w) return null;
  const date = dateIn(w[1], s.at.slice(0, 10));
  if (!date) return null;
  return { kind: "index-change", date, title: s.title.slice(0, 160), asOf: s.at, url: s.url, symbols: [...s.tickers], detail: `S&P Dow Jones Indices: ${s.title.slice(0, 100)}; effective ${w[0].slice(0, 80).trim()}` };
}

/** Every dated catalyst in the stories, one per kind, symbol and date (the earliest story stands), dates on or after `today` only. */
export function newsDates(stories: readonly DatedStory[], today: string): NewsDate[] {
  const out = new Map<string, NewsDate>();
  const sorted = [...stories].sort((a, b) => a.at.localeCompare(b.at));
  for (const s of sorted) {
    for (const d of [pdufaOf(s), indexChangeOf(s)]) {
      if (!d || d.date < today) continue;
      for (const sym of d.symbols) {
        const k = `${d.kind}|${sym}|${d.date}`;
        if (!out.has(k)) out.set(k, { ...d, symbols: [sym] });
      }
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.symbols[0].localeCompare(b.symbols[0]));
}
