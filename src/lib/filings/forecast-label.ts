// earn7 (register 2026-12-31-earn7-forecast-label-lot): does a company's own sentence say that it raised, cut or kept its forecast
// of sales or profit? Version fw2, written on the first half of the lot only. The old label (guidance.ts, fl1) looked for the words
// anywhere in a sentence, so "lower costs" beside "outlook" was a cut; here the word must act on the forecast itself. Pure. No page
// uses it. It says what one sentence says, never what a whole release says.
export const FORECAST_VERSION = "fw2";
export type ForecastLabel = "raised" | "cut" | "kept" | "none";

const TOPIC = "(?:guidance|outlook|forecasts?)", GAP = "(?:(?!guidance|outlook|forecast|;|\\bwhile\\b|\\bbut\\b|\\bexceed|\\bconfidence\\b|\\bin line\\b|\\bfocus\\b|\\bfrom one\\b|\\bthan\\b|\\bcompared\\b)[^;]){0,170}?";
/** A few words may stand between the word and the forecast it acts on. */
const acts = (verb: string) => new RegExp(`\\b(?:${verb})(?!\\w)(${GAP})\\b${TOPIC}\\b(.{0,45})`, "gi"), acted = (verb: string) => new RegExp(`\\b${TOPIC}\\b(?:\\s+(?:for|ranges?|to|of|its|metrics|certain|financial|fiscal|full|year|\\d{4})){0,6}(?:,?\\s+(?:is|was|were|has been|have been|being|now))?\\s+(?:${verb})\\b(.{0,45})()`, "gi");
const UP = "rais(?:e|es|ed|ing)|increas(?:e|es|ed|ing)|lift(?:s|ed|ing)?|boost(?:s|ed|ing)?|hik(?:es|ed|ing)", DOWN = "lower(?:s|ed|ing)|lower(?= (?:our|its|the) )|reduc(?:e|es|ed|ing)|cut(?:s|ting)?|decreas(?:e|es|ed|ing)|trim(?:s|med|ming)|withdr(?:aw|aws|ew|awn|awing)|suspend(?:s|ed|ing)", SAME = "reaffirm(?:s|ed|ing)?|reiterat(?:e|es|ed|ing)|maintain(?:s|ed|ing)?|confirm(?:s|ed|ing)?";
/** A forecast of spending, tax or debt is not one of sales or profit, unless a word of those stands there too. */
const SPENDING = /\b(?:capital (?:expenditures?|spending)|capex|expenses?|costs?|tax(?:es)?|interest|G&A|GPT|dividends?|spend|investment)\b/i, EARNS = /\b(?:revenues?|sales|earnings|EPS|per share|EBITDA|FFO|NOI|income|profit|margins?|cash flow|full[- ]year|results|bookings|shipments?)\b/i;
const NOT_NOW = /\b(?:would have|could|may|might|does not undertake|no obligation|at any time|forward-looking|Fitch|Moody'?s|S&P Global Ratings|interest rate outlook|(?:macro)?economic (?:outlook|forecast)s?)\b/i;
const ends = /\b(?:lower|low|bottom) (?:end|half) of (?:its|our|the)?\s*(?:previous(?:ly)?|prior|initial|original|earlier|issued)?/i;

function hits(s: string, verb: string): boolean {
  for (const re of [acts(verb), acted(verb)]) for (const m of s.matchAll(re)) { const near = `${m[1]} ${m[2]}`; if (!SPENDING.test(near) || EARNS.test(m[1])) return true; }
  return false;
}
export function forecastLabel(text: string): ForecastLabel {
  const s = text.replace(/\s+/g, " ").trim();
  if (s.length > 800 || !new RegExp(`\\b${TOPIC}\\b`, "i").test(s) || NOT_NOW.test(s)) return "none";
  const up = hits(s, UP) || /\b(?:guidance|outlook)\b.{0,80}\b(?:raised|increased) (?:by|to)\b/i.test(s), down = hits(s, DOWN) || (/\b(?:now|expects?|believes?)\b.{0,140}/i.test(s) && ends.test(s) && /\b(?:previous|prior|initial|original)\b/i.test(s)), same = hits(s, SAME) || /\bno change to (?:our )?(?:previous |prior )?(?:guidance|outlook)\b/i.test(s);
  // a cut end of the range is still a raise when the verb is one; both at once has no one direction
  if (up && down) return "none";
  if (/\bno change to\b/i.test(s) && same) return "kept";
  return up ? "raised" : same && !hits(s, DOWN) ? "kept" : down ? "cut" : "none";
}
