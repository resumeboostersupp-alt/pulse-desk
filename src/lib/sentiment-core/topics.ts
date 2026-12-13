// sentiment-core / topics: what a headline is about, as fixed tags (sentiment3, 2026-12-12). Pure.
// A headline can carry several. "price move" marks a headline that reports the asset's own price going up or down;
// such a headline is never read as a positive or negative view by itself (stance.ts), so a score is not an echo of
// the chart.
import { norm } from "./text.ts";

export type Topic = "earnings" | "guidance" | "analyst" | "legal" | "product" | "deal" | "financing" | "management" | "macro" | "supply" | "security" | "holders" | "price move";
export const TOPIC_WORD: Record<Topic, string> = { earnings: "Earnings", guidance: "Guidance", analyst: "Analyst action", legal: "Legal or regulatory", product: "Product", deal: "Deal or contract", financing: "Financing or dilution", management: "Management", macro: "Macro", supply: "Supply", security: "Security", holders: "Holders and flows", "price move": "Price move" };

const RULES: Array<[Topic, RegExp]> = [
  ["earnings", /\b(?:earnings|results|quarter(?:ly)?|q[1-4]\b|revenue|sales|profit|loss|eps|margins?|comps?|comparable sales|beats?|misses?)\b/],
  ["guidance", /\b(?:guidance|outlook|forecasts?|full[- ]year|expects|targets? \$?[\d.]+ ?(?:m|b|million|billion)\w* (?:ebitda|revenue|sales))\b/],
  ["analyst", /\b(?:analysts?|upgrade[sd]?|downgrade[sd]?|price targets?|target (?:price|from|to)|initiat\w+ coverage|rating|overweight|underweight|outperform|underperform|wedbush|stifel|goldman sachs (?:says|sees|cuts|raises|downgrade|upgrade)|morgan stanley sees|citi says|bofa|piper|btig|canaccord|mizuho|jefferies|barclays|\d+% upside)\b/],
  ["legal", /\b(?:lawsuit|sues?|sued|class action|securities fraud|fraud|probe[sd]?|investigation|subpoena|indict\w+|fines?|settle[sd]?|settlement|antitrust|recall\w*|fda|ema|chmp|sec\b|faa|ftc|doj|court|ruling|regulat\w+|approv\w+|clearance|lawmakers|hearing|export curbs?|sanctions|tariffs?|airworthiness|plaintiff)\b/],
  ["product", /\b(?:launch\w*|unveil\w*|debuts?|rolls? out|phase [1-3i]+b?|trial|study|data|endpoint|drug|vaccine|therapy|platform|model|chips?|upgrade nears|testnet|mainnet)\b/],
  ["deal", /\b(?:acqui\w+|merger|takeover|buyout|deal|contract|awarded|partnership|collaborat\w+|tie-up|joint venture|stake|divest\w+|sell(?:ing)? .{0,30}asset|patent)\b/],
  ["financing", /\b(?:offering|dilut\w+|new shares|buyback|repurchase|dividends?|debt|notes|convertible|raise[sd]? \$|capital raise|atm program|reverse split|stock split|lenders|cash burn|going concern|bankruptcy|chapter 11)\b/],
  ["management", /\b(?:ceo|cfo|chief|chair(?:man|woman)?|board|director|resigns?|steps? down|appoint\w+|names? .{0,40}(?:head|president|officer)|elects?|layoffs?|job cuts|leadership|executive)\b/],
  ["macro", /\b(?:fed|federal reserve|fomc|inflation|cpi|rates?|rate hikes?|hawkish|dovish|recession|economy|jobs report|tariffs?|shutdown|treasury|yields?)\b/],
  ["supply", /\b(?:drought|el ni[nñ]o|crop|harvest|shortages?|supply|supplies|output|production|refiner\w+|pipeline|tanker|strike|attack|outage|embargo|sanctions|quarantine|disease|swine fever|screwworm|opec\+?|export ban|restart|resum\w+)\b/],
  ["security", /\b(?:hack\w*|exploit\w*|stolen|flaw|vulnerab\w+|breach|quantum|security|cybersecurity|encryption)\b/],
  ["holders", /\b(?:insiders?|director (?:just )?bought|13f|etfs? (?:in|out)flows?|inflows?|outflows?|whales?|treasury|holdings|buys? .{0,20}(?:bitcoin|btc|eth|ether|sol|coins?)|short interest|short sellers?|institutional)\b/],
];
const PRICE_MOVE = /\b(?:stock|shares|price|prices)\b.{0,40}\b(?:rises?|rose|falls?|fell|sinks?|sank|jumps?|surges?|soars?|tumbles?|drops?|slides?|plunges?|gains?|climbs?|rall(?:y|ies|ied)|slumps?|dips?|swoon\w*|up|down|higher|lower)\b|\b(?:rises?|falls?|sinks?|jumps?|surges?|soars?|tumbles?|drops?|slides?|plunges?|gains?|climbs?|down|up) (?:nearly |more than |over |about |around )?\d+(?:\.\d+)?%|\b52-week (?:low|high)\b|\ball-time high\b/;

/** The topics of a headline (and, when given, the start of its summary), in the table's order. */
export function topicsOf(title: string, snippet = ""): Topic[] {
  const t = norm(title);
  const s = `${t} ${norm(snippet).slice(0, 200)}`;
  const out: Topic[] = [];
  for (const [topic, re] of RULES) if (re.test(t) || (out.length === 0 && re.test(s))) out.push(topic);
  if (PRICE_MOVE.test(t)) out.push("price move");
  return out;
}
