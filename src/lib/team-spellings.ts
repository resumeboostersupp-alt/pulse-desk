// weak5 W3 (2026-12-24): the one place the site keeps how the exchange and the scoreboard spell the same NFL team.
// Before, three files kept their own copy (props.functions.ts, props-book-line.ts, weak4/props-injury.ts), and the two
// kinds had drifted: props-book-line.ts mapped both spellings of each pair, the other two only the scoreboard's. Both
// kinds are kept here with exactly their old answers (team-spellings.test.ts checks every abbreviation against the old
// maps), so no Props figure, registered test or challenger row changes: the Props board and the frozen inj-props-v1
// challenger keep the one-way lookup, the sportsbook-line matcher keeps the two-way one. Whether the one-way lookup
// misses a team the scoreboard spells WAS, LA or LVR is a question for stored data (weak5 audit), not a code change here.
// Pure. Relative imports only, so node's test runner loads it.

/** The pairs: each team's two spellings, the exchange's and the scoreboard's. */
export const TEAM_SPELLING_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["JAC", "JAX"],
  ["WAS", "WSH"],
  ["LA", "LAR"],
  ["LV", "LVR"],
];

/** The abbreviations the one-way lookup knows (the old props.functions.ts keys). */
const ONE_WAY_KEYS = new Set(["JAX", "WSH", "LAR", "LV"]);

const TWO_WAY: Record<string, string[]> = {};
const ONE_WAY: Record<string, string[]> = {};
for (const pair of TEAM_SPELLING_PAIRS) {
  for (const abbr of pair) {
    TWO_WAY[abbr] = [...pair];
    if (ONE_WAY_KEYS.has(abbr)) ONE_WAY[abbr] = [...pair];
  }
}

/** Every spelling of the team, from either spelling (the sportsbook-line matcher's lookup). */
export const spellingsBoth = (abbr: string): string[] => [...(TWO_WAY[abbr] ?? [abbr])];

/** Every spelling of the team from the scoreboard's spelling only (the Props board's and inj-props-v1's lookup). */
export const spellingsOneWay = (abbr: string): string[] => [...(ONE_WAY[abbr] ?? [abbr])];
