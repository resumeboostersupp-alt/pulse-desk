// NFL role news: what a head coach, coordinator, position coach, general manager or a reporter said about a player's
// role (bigger, smaller, an injury, a new position or package), read from free headlines. Pure: parsing, the frozen
// claim and speaker rules (role-v1), the store's merge, the page's lists and chips, and the arithmetic of the two
// registered tests (2026-12-07-nfl-role-news-history and -forward). The collector step is nfl-role-news.server.ts.
//
// HONESTY: role news is NOT tested as moving a prop's outcome. Until the history or forward entry passes, everything
// built from here is context only: no model number and no Up/Down lean changes because of it.
//
// TEXT: the site keeps a headline, the link, and its own short paraphrase (made from the claim and speaker, never
// copied from the article). An item page's first paragraph is read only to find who said it, then dropped.
//
// IMPORTS: none, so node tests and the backtest script run this file directly.

export const ROLE_VERSION = "role-v1";
export const HISTORY_ID = "2026-12-07-nfl-role-news-history";
export const FORWARD_ID = "2026-12-07-nfl-role-news-forward";
/** Games kicking off from this time count for the forward record. */
export const FORWARD_FROM = Date.parse("2026-12-08T12:00:00Z");

export type Claim = "bigger" | "smaller" | "injury" | "position" | "neutral";
export const CLAIMS: Claim[] = ["bigger", "smaller", "injury", "position", "neutral"];
export type Speaker = "head coach" | "offensive coordinator" | "defensive coordinator" | "position coach" | "general manager" | "team" | "reporter" | "unknown";
export const SPEAKERS: Speaker[] = ["head coach", "offensive coordinator", "defensive coordinator", "position coach", "general manager", "team", "reporter", "unknown"];
/** The speakers whose words the forward test judges; reporters and unknown speakers are a comparison group. */
export const COACH_SPEAKERS: ReadonlySet<Speaker> = new Set<Speaker>(["head coach", "offensive coordinator", "defensive coordinator", "position coach", "general manager"]);
export const isCoach = (s: Speaker | null | undefined) => !!s && COACH_SPEAKERS.has(s);

// ---------------------------------------------------------------- teams

/** Nickname -> nflverse code (nflverse spells the Rams LA and Washington WAS). */
export const TEAM_BY_NICK: Record<string, string> = {
  Cardinals: "ARI", Falcons: "ATL", Ravens: "BAL", Bills: "BUF", Panthers: "CAR", Bears: "CHI", Bengals: "CIN", Browns: "CLE",
  Cowboys: "DAL", Broncos: "DEN", Lions: "DET", Packers: "GB", Texans: "HOU", Colts: "IND", Jaguars: "JAX", Chiefs: "KC",
  Raiders: "LV", Chargers: "LAC", Rams: "LA", Dolphins: "MIA", Vikings: "MIN", Patriots: "NE", Saints: "NO", Giants: "NYG",
  Jets: "NYJ", Eagles: "PHI", Steelers: "PIT", "49ers": "SF", Seahawks: "SEA", Buccaneers: "TB", Titans: "TEN", Commanders: "WAS",
};
/** Full team names, for Google News searches and CBS's keywords. */
export const TEAM_FULL: Record<string, string> = {
  ARI: "Arizona Cardinals", ATL: "Atlanta Falcons", BAL: "Baltimore Ravens", BUF: "Buffalo Bills", CAR: "Carolina Panthers", CHI: "Chicago Bears",
  CIN: "Cincinnati Bengals", CLE: "Cleveland Browns", DAL: "Dallas Cowboys", DEN: "Denver Broncos", DET: "Detroit Lions", GB: "Green Bay Packers",
  HOU: "Houston Texans", IND: "Indianapolis Colts", JAX: "Jacksonville Jaguars", KC: "Kansas City Chiefs", LV: "Las Vegas Raiders", LAC: "Los Angeles Chargers",
  LA: "Los Angeles Rams", MIA: "Miami Dolphins", MIN: "Minnesota Vikings", NE: "New England Patriots", NO: "New Orleans Saints", NYG: "New York Giants",
  NYJ: "New York Jets", PHI: "Philadelphia Eagles", PIT: "Pittsburgh Steelers", SF: "San Francisco 49ers", SEA: "Seattle Seahawks", TB: "Tampa Bay Buccaneers",
  TEN: "Tennessee Titans", WAS: "Washington Commanders",
};
export const TEAMS = Object.keys(TEAM_FULL).sort();
const TEAM_BY_FULL: Record<string, string> = Object.fromEntries(Object.entries(TEAM_FULL).map(([k, v]) => [v.toLowerCase(), k]));

/** "Seattle Seahawks" or "Seahawks" to "SEA"; null when it names no NFL team. */
export function teamCode(name: string | null | undefined): string | null {
  const s = String(name ?? "").trim();
  if (!s) return null;
  if (TEAM_FULL[s.toUpperCase()]) return s.toUpperCase();
  return TEAM_BY_FULL[s.toLowerCase()] ?? TEAM_BY_NICK[s] ?? TEAM_BY_NICK[s.split(/\s+/).at(-1) ?? ""] ?? null;
}

// ---------------------------------------------------------------- text

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decode(s: string): string {
  return String(s ?? "")
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[’‘]/g, "'");
}
const strip = (s: string) => decode(String(s ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Same rule as the props page's playerKey: "Marvin Mims Jr." and "Marvin Mims" are one player. */
export const nameKey = (name: string | null | undefined) =>
  String(name ?? "").toLowerCase().replace(/[.'’`,]/g, "").replace(/-/g, " ").replace(/\s+(jr|sr|ii|iii|iv|v)$/i, "").replace(/\s+/g, " ").trim();

/** A CBS/RotoWire headline "Seahawks' Tory Horton: Set for bigger role per OC" into its team, player and claim text. */
export function splitHeadline(title: string): { team: string | null; player: string | null; text: string } {
  const t = decode(title).trim();
  const m = t.match(/^(?:([A-Z0-9][\w.]*(?:\s[A-Z][\w.]*)?)'s?\s+)?([A-Z][^:]{1,48}?):\s+(.+)$/);
  if (!m) return { team: null, player: null, text: t };
  const team = m[1] ? teamCode(m[1]) : null;
  // A column ("Heath Cummings Week 14 Fantasy risers...") has no colon; a player's name has at most five words.
  const player = m[2].split(/\s+/).length <= 5 && !/\b(week|fantasy|rankings|waiver)\b/i.test(m[2]) ? m[2].trim() : null;
  if (m[1] && !team) return { team: null, player: null, text: t };
  return { team, player, text: player ? m[3].trim() : t };
}

// ---------------------------------------------------------------- the claim rules (role-v1, frozen)

// A recap of a game already played: a stat count, or "in win/loss", or "against <opponent>" with a stat word.
const NUM = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|zero|no)";
const OPPONENTS = "cardinals|falcons|ravens|bills|panthers|bears|bengals|browns|cowboys|broncos|lions|packers|texans|colts|jaguars|jags|chiefs|raiders|chargers|bolts|rams|dolphins|vikings|vikes|patriots|pats|saints|giants|jets|eagles|steelers|49ers|niners|seahawks|buccaneers|bucs|titans|commanders|arizona|atlanta|baltimore|buffalo|carolina|chicago|cincinnati|cleveland|dallas|denver|detroit|green bay|houston|indianapolis|indy|jacksonville|kansas city|las vegas|los angeles|miami|minnesota|new england|new orleans|new york|philadelphia|pittsburgh|san francisco|seattle|tampa bay|tennessee|washington";
// A game against a named opponent with no status word ("Clear top back against Bears") is a recap too.
const VS_OPPONENT = new RegExp(String.raw`\b(?:against|vs\.?|versus|over) (?:the )?(?:${OPPONENTS})\b`, "i");
const RECAP = new RegExp(String.raw`\b${NUM}\s*(?:-yard|yards?|yds|touches|carries|rushes|catches|catch|grabs|grab|snags|snag|receptions|targets|tds?|touchdowns?|passes|scrimmage)\b|\b(?:in|during|despite)\s+(?:the\s+)?(?:week \d+\s+|sunday'?s?\s+|monday'?s?\s+|thursday'?s?\s+|tnf\s+|snf\s+|mnf\s+)?(?:win|loss|victory|defeat|rout|blowout|shutout|opener)\b|\b(?:in|during)\s+(?:snf|mnf|tnf)\b|\bin (?:his )?return\b(?! to practice| from)|\b(?:thrives|holds (?:his|her) own|in (?:his )?first (?:career )?start|in debut|team debut)\b|\bleads team to\b|\b(?:box score|goose egg|dud|career-(?:best|high)|season-high|century mark|end zone|pay ?dirt|touchdown|td|scores?|scoring)\b|\b(?:held (?:to|in check|under)|bottled up|quiet (?:day|in)|tough day|awful day|miserable|crisp|stellar|efficient|impresses|productive|solid (?:showing|performance)|limited production|sparse output|vast output|massive volume|little output|step back|produces|totals|posts|racks up|piles up|paces|leads (?:team|backfield)|team-high|reels in|hauls in|secures|notches|logs|handles \w+ touches)\b`, "i");
const GAME_INJURY = /\b(?:injur\w*|exits?|exited|leaves (?:\w+'?s? )?(?:game|contest)|carted|concussion|ruled out|won'?t return|questionable to return|before exit|hurt)\b/i;
// Roster moves (signed, elevated, brought up, cut) say nothing about a role or an injury.
const TRANSACTION = /\b(?:practice squad|active roster|53-man roster|elevated|brought up|moved up|signed|signs|lands with|cut|released|waived|let go|tryout|claimed|joins (?:\w+'? )?(?:53|practice|roster)|draft pool)\b/i;
const SMALLER = /\b(?:healthy (?:scratch|inactive)|coach'?s decision|bench(?:ed|ing)?|demot\w*|loses? (?:\w+ )?(?:job|role|starting|work|snaps|touches)|losing (?:\w+ )?(?:job|role|work|snaps|touches)|smaller role|reduced (?:role|workload|snaps)|decreased role|diminished role|lesser role|role (?:shrinks|shrinking|reduced|could shrink)|rotation(?:al)?\b|timeshare|time share|split (?:work|carries|backfield)|committee|(?:workload|snaps?) (?:to be |expected to be |will be |could be )?(?:managed|limited|monitored|capped|cut|reduced)|have (?:his |a )?workload (?:managed|limited|monitored)|(?:remain\w*|back to|sticking|stick|locked in|opening (?:the )?season|stays?) (?:in |as |at )?(?:the )?no\. ?2|no\. ?2 (?:quarterback|qb)|backup (?:role|job|duties)|back(?:s)? up \w+|sharing (?:the )?backfield|shares? (?:the )?backfield|(?:more )?competition for (?:work|snaps|touches|targets)|backfield mate (?:cleared|returns?|back|activated)|ced(?:es|ing) (?:\w+ )?(?:starting|job|role)|pitch count|fewer (?:snaps|touches|targets|carries|reps)|out of (?:the )?starting lineup|lose (?:his )?starting|falls? (?:down|on) (?:the )?depth chart|slides? down|relegated|backup role|no longer (?:the )?(?:starter|starting|lead)|won'?t start|will not start|not (?:expected to |going to )?start(?:ing)?\b)/i;
const BIGGER = /\b(?:bigger|larger|increased|expanded|enhanced|elevated|greater|more prominent|significant|featured|prominent|full-time|every-down|workhorse) (?:role|workload|snaps|usage|opportunit\w*)|\bmore (?:snaps|targets|touches|work|carries|reps|playing time|opportunit\w*|involved|volume|run)\b|\bincreased (?:snaps|work|usage|involvement|opportunit\w*)|\b(?:getting|get) more\b|\bmore involved\b|\buptick\b|\b(?:moving|moves|move|step|steps|stepping|thrust|slides?|sliding|slots?|vaults?|elevated|promoted) (?:in)?to (?:the )?(?:starting|top|lead|no\. ?[12]|rb1|wr1|te1|first-team|lineup|starter)|\bpromot\w*|\bstarting (?:lineup|role|job|nod|gig|spot|duties)\b|\bnamed (?:the )?(?:starter|starting)|\b(?:will|to|set to|slated to|poised to|in line to|expected to|could|likely to|projected to|tabbed to|tapped to|line up to|on track to) (?:start|lead|handle|be (?:the )?(?:starter|lead|featured|top))\b|\b(?:week \d+|sunday|monday|thursday) start\b|\b(?:confirmed|named|tabbed|announced|set|slated|expected|locked in|in line|installed) (?:as|to be) (?:the )?(?:week \d+ )?starter\b|\bnew starting\b|\bstarting (?:sunday|monday|thursday|saturday|friday|in week|week \d+|vs\.?|against)\b|\bnamed (?:\w+'?s? )?(?:new )?starting\b|\breplace\b.{0,30}\bas (?:the )?starter\b|\b(?:another|next) start\b|\bshould benefit\b|\bbenefit (?:sans|with)\b|\b(?:big|full|heavy|increased|larger|bigger) workload\b|\bclimbs? (?:up )?(?:the )?depth chart\b|\batop (?:the )?depth chart\b|\bprominent (?:\w+ ){0,2}role\b|\blead[- ]back\b|\bstart (?:rest of|again|in week|week|vs\.?|against|sunday|monday|thursday)\b|\b(?:entrenched|stick|sticks|remain|remains|staying|stays|installed|locked in|cemented|confirmed) as (?:the )?(?:starter|lead|rb1|wr1|no\. ?1)|\b(?:lead|top|primary|featured) (?:back|role|option|receiver|target|runner)\b|\bno\. ?[12] (?:role|back|receiver|option|wideout)\b|\b(?:rb1|wr1|te1|bell ?cow)\b|\bpositioned for\b|\b(?:more|bigger|larger) (?:piece|share) of\b|\bwork(?:load)? (?:to|will|should|could) (?:increase|grow|rise|climb)/i;
const POSITION = /\b(?:slot|return (?:man|duties|specialist|role|job)|(?:kick|punt|kickoff) return(?:er|s|ing)?|red[- ]zone (?:role|work|package|usage|back|target)|goal[- ]line (?:role|work|back|duties|package)|wildcat|fullback|two-way|lining up (?:at|in|as)|(?:moving|moves|move|switch\w*|transition\w*|shift\w*|convert\w*) to (?:tight end|wide receiver|receiver|running back|fullback|quarterback|safety|cornerback|linebacker|edge|the slot|outside)|package|gadget|trick play|third-down (?:role|back|duties)|passing-down (?:role|back|duties)|short-yardage (?:role|back|duties))\b/i;
const INJURY = /\b(?:injur\w*|ruled out|\bout\b|questionable|doubtful|probable|day-to-day|concussion|protocol|\bir\b|injured reserve|practic\w*|\blimited\b|sidelined|surgery|mri|x-?rays?|cleared|carted|exits?|leaves (?:\w+'?s? )?(?:game|contest)|won'?t (?:play|return|suit)|will not play|not (?:cleared|available|ready|on track|expected to (?:play|return))|unavailable|\binactive\b|\bactive\b|good to go|green light|game-time|suit(?:s|ing)? up|ready (?:for|to)|set (?:for|to play)|on track|expected (?:back|to (?:play|be available|return|miss))|availability|return(?:s|ing)? (?:to|from)|back (?:in|for|at)|activated|recover\w*|hamstring|ankle|knee|shoulder|groin|calf|quad|foot|toe|hip|back issue|neck|wrist|hand|finger|elbow|ribs?|chest|illness|sick|walking boot|checked|evaluat\w*|tweak\w*|hurt|sore|pain|status|done for|sprain\w*|mcl|acl|fracture|locker room|hospital|unlikely for|available|chance to return|returns? (?:sunday|monday|thursday|saturday)|playing (?:sunday|monday|thursday|week)|will play|to play|miss(?:es|ing)? (?:time|week|game)|likely to miss|trending|iffy|placed on|lands on|back to work|reps (?:capped|limited)|dnp|non-contact|listed as full|full (?:on )?(?:monday|tuesday|wednesday|thursday|friday)|looking good for|shut down|will return)\b/i;
const NOT_INJURY = /\bdespite \w+ injury\b|\bwith \w+ under center\b/i;

/**
 * The claim a headline makes about the player (role-v1). Order: a recap of a game already played is neutral unless it
 * reports an in-game injury; then smaller, bigger, a new position or package, injury; else neutral.
 */
export function classifyRole(text: string): Claim {
  const t = decode(text).replace(/\s+/g, " ").trim();
  if (!t) return "neutral";
  const lower = t.toLowerCase();
  // Question headlines ("More targets in the coming weeks?") still say which way the writer leans.
  const recap = RECAP.test(lower) || (VS_OPPONENT.test(lower) && !INJURY.test(lower));
  if (recap && !SMALLER.test(lower) && !/\b(?:will|set to|set for|headed for|in line (?:to|for)|on tap|expected to|could|likely to|should|slated to|poised to|going to)\b/.test(lower)) {
    return GAME_INJURY.test(lower) && !NOT_INJURY.test(lower) ? "injury" : "neutral";
  }
  if (SMALLER.test(lower)) return "smaller";
  if (TRANSACTION.test(lower) && !/\b(?:injured reserve|\bir\b|activated)\b/.test(lower)) return "neutral";
  if (BIGGER.test(lower)) return "bigger";
  if (POSITION.test(lower)) return "position";
  if (INJURY.test(lower) && !NOT_INJURY.test(lower)) return "injury";
  return "neutral";
}

/** An injury claim's kind, for the chip: out, limited or questionable, or returning. */
export function injuryKind(text: string): "out" | "limited" | "returning" | null {
  const t = decode(text).toLowerCase();
  if (/\b(?:ruled out|won'?t (?:play|return|suit)|will not play|\bout\b|sidelined|unavailable|inactive|injured reserve|\bir\b|season-ending|miss)/.test(t) && !/\b(?:activated|return(?:s|ing)? from|back from)\b/.test(t)) return "out";
  if (/\b(?:activated|return(?:s|ing)?|back (?:in|for|at)|cleared|good to go|green light|will play|set (?:for|to play)|ready|active|on track|expected (?:back|to (?:play|be available|return)))\b/.test(t)) return "returning";
  if (/\b(?:limited|questionable|doubtful|probable|day-to-day|game-time|iffy|trending|status|practic|protocol)/.test(t)) return "limited";
  return null;
}

// ---------------------------------------------------------------- who said it (role-v1, frozen)

const SAY = /\b(?:said|says|saying|told|tells|indicated|indicates|noted|notes|announced|announces|revealed|reveals|confirmed|confirms|stated|states|added|adds|relayed|relays|explained|explains|suggested|suggests|acknowledged|acknowledges|hinted|hints|insisted|insists|declared|declares|expects|expected|plans|intends|wants|stressed|praised|labeled|called|named|disclosed|according to|per\b)/i;
const ROLE_WORDS: Array<[Speaker, RegExp]> = [
  ["offensive coordinator", /\b(?:[Oo]ffensive coordinator|[Oo]ffensive play-?caller|OC)\b/],
  ["defensive coordinator", /\b(?:[Dd]efensive coordinator|DC)\b/],
  ["position coach", /\b(?:(?:running backs?|wide receivers?|receivers?|tight ends?|quarterbacks?|position|special teams|passing game|run game|assistant|associate head) coach|special teams coordinator|passing game coordinator|run game coordinator)\b/i],
  ["general manager", /\b(?:[Gg]eneral [Mm]anager|GM|[Ee]xecutive vice president|[Tt]eam president|[Ff]ront office)\b/],
  ["head coach", /\b(?:[Hh]ead coach|[Cc]oach [A-Z]|HC|[Cc]oach (?:said|says|told|indicated|noted|confirmed|announced))/],
];
const REPORTER = /\b(?:reports?|reported|reporting|according to|per [A-Z]|of (?:ESPN|NFL Network|The Athletic|the [A-Z]\w+ (?:Times|Post|Star|Tribune|Herald|Journal|News|Globe|Chronicle|Gazette|Inquirer|Sun|Dispatch|Courier|Register|Bee|Democrat|Free Press|Enquirer|Republic))|beat writer|insider|sources?\b|league sources|newsday|nfl network|espn)/;
const TEAM_MOVE = /\b(?:placed\b.{0,40}?\bon|signed|released|waived|activated|elevated|designated|promoted (?:\w+ )?from|claimed|traded|re-?signed|cut|officially|announced|listed (?:him )?as|ruled (?:\w+ )?out|official injury report|team's (?:website|official))\b/i;

/** The speaker named in a sentence of text: a coach or executive who says something, a reporter, an official move. */
export function speakerOf(paragraph: string | null | undefined, headline: string | null | undefined): { speaker: Speaker; from: "page" | "headline" | "none" } {
  const p = strip(paragraph ?? "");
  if (p) {
    // The first sentence carries the attribution in RotoWire's updates; the second is the writer's own reading.
    const first = (p.match(/^.*?[.!?](?:\s|$)(?=[A-Z"']|$)/)?.[0] ?? p).slice(0, 600);
    for (const [who, re] of ROLE_WORDS) if (re.test(first) && SAY.test(first)) return { speaker: who, from: "page" };
    if (REPORTER.test(first)) return { speaker: "reporter", from: "page" };
    if (TEAM_MOVE.test(first)) return { speaker: "team", from: "page" };
    return { speaker: "unknown", from: "page" };
  }
  const h = decode(headline ?? "");
  const per = h.match(/\b(?:per|says|said|according to)\s+(.{0,40})$/i)?.[1] ?? "";
  const scope = `${per} ${h}`;
  if (/\bper (?:OC|offensive coordinator)\b/i.test(h) || /\boffensive coordinator\b/i.test(scope)) return { speaker: "offensive coordinator", from: "headline" };
  if (/\bper (?:DC|defensive coordinator)\b/i.test(h) || /\bdefensive coordinator\b/i.test(scope)) return { speaker: "defensive coordinator", from: "headline" };
  if (/\bper (?:GM|general manager)\b/i.test(h) || /\bgeneral manager\b/i.test(scope)) return { speaker: "general manager", from: "headline" };
  if (/\b(?:position|running backs|receivers|tight ends|quarterbacks) coach\b/i.test(scope)) return { speaker: "position coach", from: "headline" };
  if (/\bper (?:coach|HC|head coach)\b/i.test(h) || /\b(?:head )?coach (?:says|said|confirms|indicates|expects)\b/i.test(h) || /\bcoach [A-Z][a-z]+ (?:says|said)\b/.test(h)) return { speaker: "head coach", from: "headline" };
  if (/\b(?:per report|reportedly|report:|sources)\b/i.test(h)) return { speaker: "reporter", from: "headline" };
  return { speaker: "unknown", from: "none" };
}

// ---------------------------------------------------------------- items

export type RoleSource = "cbs" | "google-news";

export type RoleItem = {
  /** The link, the item's identity. */
  url: string;
  source: RoleSource;
  outlet: string;
  /** The headline as published (no article text). */
  title: string;
  player: string | null;
  /** nameKey(player). */
  key: string | null;
  team: string | null;
  /** RB, WR, TE or QB where matched to nflverse's usage record; else null. */
  pos: string | null;
  published: string;
  storedAt: string;
  claim: Claim;
  /** For an injury claim: out, limited or returning. */
  injury: "out" | "limited" | "returning" | null;
  speaker: Speaker;
  speakerFrom: "page" | "headline" | "none";
  /** Whether the item page has been read for the speaker (CBS items only). */
  pageRead: boolean;
};

const SPEAKER_WORDS: Record<Speaker, string> = {
  "head coach": "His head coach",
  "offensive coordinator": "His offensive coordinator",
  "defensive coordinator": "His defensive coordinator",
  "position coach": "A position coach",
  "general manager": "The general manager",
  team: "The team",
  reporter: "A reporter",
  unknown: "The report",
};
/** Short labels for chips and lists. */
export const SPEAKER_SHORT: Record<Speaker, string> = {
  "head coach": "head coach",
  "offensive coordinator": "OC",
  "defensive coordinator": "DC",
  "position coach": "position coach",
  "general manager": "GM",
  team: "team",
  reporter: "reporter",
  unknown: "source not named",
};

/** The site's own short paraphrase of an item: who and which way, never the article's words. */
export function paraphrase(it: Pick<RoleItem, "claim" | "speaker" | "injury">): string {
  const who = SPEAKER_WORDS[it.speaker];
  switch (it.claim) {
    case "bigger":
      return `${who} ${it.speaker === "unknown" ? "says" : it.speaker === "reporter" ? "says" : "points to"} a bigger role (more snaps or touches, or starting).`;
    case "smaller":
      return `${who} ${it.speaker === "reporter" || it.speaker === "unknown" ? "says" : "points to"} a smaller role (fewer snaps, a rotation, or not starting).`;
    case "position":
      return `${who} points to a new position or package (slot, returns, red zone or similar).`;
    case "injury":
      return it.injury === "out" ? `Injury news: expected to miss time. Source: ${SPEAKER_SHORT[it.speaker]}.` : it.injury === "returning" ? `Injury news: returning or cleared. Source: ${SPEAKER_SHORT[it.speaker]}.` : `Injury news: status uncertain or limited. Source: ${SPEAKER_SHORT[it.speaker]}.`;
    default:
      return "No role claim.";
  }
}

/** The football items of CBS Sports' fantasy news sitemap (url, headline, publish time), newest first. */
export function parseSitemap(xml: string): Array<{ url: string; title: string; published: string }> {
  const out: Array<{ url: string; title: string; published: string }> = [];
  for (const m of String(xml ?? "").matchAll(/<url>(.*?)<\/url>/gs)) {
    const loc = m[1].match(/<loc>\s*(.*?)\s*<\/loc>/s)?.[1] ?? "";
    if (!/^https:\/\/www\.cbssports\.com\/fantasy\/football\/news\/[^/?#]+\/$/.test(loc)) continue;
    const title = decode(m[1].match(/<news:title>(.*?)<\/news:title>/s)?.[1] ?? "").trim();
    const when = Date.parse(m[1].match(/<news:publication_date>(.*?)<\/news:publication_date>/s)?.[1] ?? "");
    if (!title || !Number.isFinite(when)) continue;
    out.push({ url: loc, title, published: new Date(when).toISOString() });
  }
  return out.sort((a, b) => b.published.localeCompare(a.published));
}

/** An item page: its team (from the article's keywords) and the first paragraph, read only to find the speaker. */
export function parseItemPage(html: string): { team: string | null; firstParagraph: string | null; headline: string | null } {
  const h = String(html ?? "");
  let team: string | null = null;
  let headline: string | null = null;
  for (const m of h.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
    try {
      const j = JSON.parse(m[1]) as { "@type"?: string; keywords?: unknown; headline?: unknown };
      if (j["@type"] !== "NewsArticle") continue;
      headline = typeof j.headline === "string" ? decode(j.headline) : null;
      for (const k of Array.isArray(j.keywords) ? j.keywords : []) team ??= typeof k === "string" ? teamCode(k) : null;
    } catch {
      // A block that is not JSON says nothing.
    }
  }
  const body = h.match(/<div class="Article-bodyContent">(.*?)<\/(?:div|article)>/s)?.[1] ?? "";
  const first = body.match(/<p>(.*?)<\/p>/s)?.[1];
  return { team, firstParagraph: first ? strip(first) : null, headline };
}

/** Builds an item from a CBS sitemap row (speaker from the headline until the page is read). */
export function itemFromCbs(row: { url: string; title: string; published: string }, storedAt: string): RoleItem {
  const sp = splitHeadline(row.title);
  const claim = classifyRole(sp.text);
  const who = speakerOf(null, row.title);
  return {
    url: row.url,
    source: "cbs",
    outlet: "CBS Sports (RotoWire)",
    title: row.title,
    player: sp.player,
    key: sp.player ? nameKey(sp.player) : null,
    team: sp.team,
    pos: null,
    published: row.published,
    storedAt,
    claim,
    injury: claim === "injury" ? injuryKind(sp.text) : null,
    speaker: who.speaker,
    speakerFrom: who.from,
    pageRead: false,
  };
}

/** A roster for name matching in Google News titles: by team, the players the site's usage record knows. */
export type Roster = Array<{ name: string; team: string; pos: string }>;

/** The roster player a free-form title names: his full name, or a surname unique on a team the title names. */
export function matchPlayer(title: string, roster: Roster, team: string | null): { name: string; team: string; pos: string } | null {
  const t = ` ${nameKey(decode(title))} `;
  const full = roster.filter((p) => (!team || p.team === team) && t.includes(` ${nameKey(p.name)} `));
  if (full.length === 1) return full[0];
  if (full.length > 1) return null;
  if (!team) return null;
  const mates = roster.filter((p) => p.team === team);
  const sur = mates.filter((p) => {
    const last = nameKey(p.name).split(" ").at(-1) ?? "";
    return last.length >= 4 && t.includes(` ${last} `);
  });
  if (sur.length !== 1) return null;
  const last = nameKey(sur[0].name).split(" ").at(-1)!;
  return mates.filter((p) => nameKey(p.name).split(" ").at(-1) === last).length === 1 ? sur[0] : null;
}

/**
 * Fixed Google News searches: ONE a team (media5, 2026-12-14: the three topics joined with OR, so the 32 searches fit the
 * NFL share of the site's shared Google News budget; before, three a team made 96 a day).
 */
export function googleQueries(): Array<{ id: string; team: string; query: string }> {
  return TEAMS.map((team) => ({ id: `${team}-role`, team, query: `"${TEAM_FULL[team]}" ("offensive coordinator" OR "snap count" OR "depth chart" OR "bigger role")` }));
}

/** The searches due now: never asked, or asked longest ago and more than `everyHours` ago; at most `n`. */
export function dueQueries(last: Record<string, string>, now: number, n: number, everyHours = 24): Array<{ id: string; team: string; query: string }> {
  if (n <= 0) return [];
  return googleQueries()
    .map((q) => ({ q, at: last[q.id] ? Date.parse(last[q.id]) : 0 }))
    .filter((x) => !Number.isFinite(x.at) || now - x.at >= everyHours * 3600_000)
    .sort((a, b) => a.at - b.at || a.q.id.localeCompare(b.q.id))
    .slice(0, n)
    .map((x) => x.q);
}

/** A Google News result as an item, when it names one roster player of the searched team; else null. */
export function itemFromGoogle(raw: { title: string; outlet: string; url: string; date: string }, team: string, roster: Roster, storedAt: string): RoleItem | null {
  const who = matchPlayer(raw.title, roster, team);
  if (!who) return null;
  const claim = classifyRole(raw.title);
  const sp = speakerOf(null, raw.title);
  return {
    url: raw.url,
    source: "google-news",
    outlet: raw.outlet,
    title: decode(raw.title),
    player: who.name,
    key: nameKey(who.name),
    team: who.team,
    pos: who.pos,
    published: new Date(Date.parse(raw.date)).toISOString(),
    storedAt,
    claim,
    injury: claim === "injury" ? injuryKind(raw.title) : null,
    speaker: sp.speaker,
    speakerFrom: sp.from,
    pageRead: false,
  };
}

/**
 * Adds new items to the store: one per link; a second outlet's copy of the same player, claim and day is dropped.
 * Neutral items are not kept (they are counted). Items older than `keepDays` go. Newest first, at most `max`.
 */
export function mergeItems(kept: RoleItem[], fresh: RoleItem[], now: number, keepDays = 28, max = 4000): { items: RoleItem[]; added: RoleItem[] } {
  const since = now - keepDays * 86400_000;
  const byUrl = new Map(kept.map((i) => [i.url, i]));
  const dayKey = (i: RoleItem) => `${i.key}|${i.team}|${i.claim}|${i.published.slice(0, 10)}`;
  const days = new Set(kept.map(dayKey));
  const added: RoleItem[] = [];
  for (const it of fresh) {
    if (it.claim === "neutral" || !it.key || byUrl.has(it.url) || Date.parse(it.published) < since) continue;
    if (it.source === "google-news" && days.has(dayKey(it))) continue;
    byUrl.set(it.url, it);
    days.add(dayKey(it));
    added.push(it);
  }
  const items = [...byUrl.values()].filter((i) => Date.parse(i.published) >= since).sort((a, b) => b.published.localeCompare(a.published) || a.url.localeCompare(b.url)).slice(0, max);
  return { items, added };
}

/** The role claims (not injuries) worth a chip or a line: bigger, smaller, new position. */
export const isRoleClaim = (c: Claim) => c === "bigger" || c === "smaller" || c === "position";

/** The newest item for a player (by name and team) in the last `days`; a coach's word beats a reporter's on the same day. */
export function chipFor(items: RoleItem[], name: string, team: string | null, now: number, days = 7): RoleItem | null {
  const key = nameKey(name);
  const since = now - days * 86400_000;
  const mine = items.filter((i) => i.key === key && (!team || !i.team || i.team === team) && i.claim !== "neutral" && Date.parse(i.published) >= since && Date.parse(i.published) <= now + 3600_000);
  if (!mine.length) return null;
  const rank = (i: RoleItem) => (isRoleClaim(i.claim) ? 2 : 0) + (isCoach(i.speaker) ? 1 : 0);
  return [...mine].sort((a, b) => b.published.slice(0, 10).localeCompare(a.published.slice(0, 10)) || rank(b) - rank(a) || b.published.localeCompare(a.published))[0];
}

/** This week's list for the NFL tab: role claims (not injuries) of the last `days`, by team, coaches first. */
export function weekList(items: RoleItem[], now: number, days = 7): Array<{ team: string; items: RoleItem[] }> {
  const since = now - days * 86400_000;
  const by = new Map<string, RoleItem[]>();
  const seen = new Set<string>();
  for (const it of [...items].sort((a, b) => Number(isCoach(b.speaker)) - Number(isCoach(a.speaker)) || b.published.localeCompare(a.published))) {
    if (!isRoleClaim(it.claim) || !it.team || Date.parse(it.published) < since) continue;
    const k = `${it.key}|${it.claim}`;
    if (seen.has(k)) continue;
    seen.add(k);
    by.set(it.team, [...(by.get(it.team) ?? []), it]);
  }
  return [...by.entries()].map(([team, list]) => ({ team, items: list.sort((a, b) => b.published.localeCompare(a.published)) })).sort((a, b) => a.team.localeCompare(b.team));
}

// ---------------------------------------------------------------- the tests' arithmetic (shared by the script and the grader)

export type UsageGame = { w: number; snap: number | null; opp: number };

/** The mean snap share and opportunities of a player's last three games before week `before` (at least two). */
export function baselineOf(games: UsageGame[], before: number): { snap: number; opp: number; n: number } | null {
  const prior = games.filter((g) => g.w < before && g.snap != null).sort((a, b) => a.w - b.w).slice(-3);
  if (prior.length < 2) return null;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return { snap: mean(prior.map((g) => g.snap!)), opp: mean(prior.map((g) => g.opp)), n: prior.length };
}

/** Signed change: next minus baseline for "bigger", baseline minus next for "smaller". */
export const signed = (claim: "bigger" | "smaller", next: number, base: number) => (claim === "bigger" ? next - base : base - next);

/** Mean and t with a standard error clustered by `cluster` (CR1: CR0 with the small-sample factor G/(G-1)). */
export function clusteredT(values: number[], clusters: Array<string | number>): { mean: number | null; se: number | null; t: number | null; n: number; groups: number } {
  const n = values.length;
  if (!n) return { mean: null, se: null, t: null, n: 0, groups: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sums = new Map<string | number, number>();
  values.forEach((v, i) => sums.set(clusters[i], (sums.get(clusters[i]) ?? 0) + (v - mean)));
  const g = sums.size;
  if (g < 2) return { mean, se: null, t: null, n, groups: g };
  const v = ([...sums.values()].reduce((a, s) => a + s * s, 0) / (n * n)) * (g / (g - 1));
  const se = Math.sqrt(v);
  return { mean, se, t: se > 0 ? mean / se : null, n, groups: g };
}

/** Exact two-sided binomial p for k successes in n at p = 0.5. */
export function binomialP(k: number, n: number): number {
  if (n <= 0) return 1;
  const logC = (a: number, b: number) => lgamma(a + 1) - lgamma(b + 1) - lgamma(a - b + 1);
  const pmf = (i: number) => Math.exp(logC(n, i) - n * Math.LN2);
  const pk = pmf(k);
  let p = 0;
  for (let i = 0; i <= n; i++) {
    const q = pmf(i);
    if (q <= pk * (1 + 1e-9)) p += q;
  }
  return Math.min(1, p);
}
function lgamma(x: number): number {
  // Lanczos approximation, enough for factorials up to a few thousand.
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** The register's seeded random numbers. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The history and forward pass rule on excesses (week clusters): mean above 0, t at least 1.96, binomial p below 0.05 with more than half positive. */
export function passes(excess: number[], weeks: Array<string | number>): boolean {
  const c = clusteredT(excess, weeks);
  const pos = excess.filter((x) => x > 0).length;
  return c.mean != null && c.mean > 0 && c.t != null && c.t >= 1.96 && pos * 2 > excess.length && binomialP(pos, excess.length) < 0.05;
}
