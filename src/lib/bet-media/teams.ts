// Team names as headlines write them, by league (betsmedia2, 2026-12-09). Checked in, so a change is reviewed.
//
// The exchanges list a game by city ("Houston vs Memphis") or by nickname ("Pacers vs. Wizards"); a headline uses
// whichever it likes ("Rockets edge Grizzlies"). A game's two sides are looked up here TOGETHER: the league is the one
// in which both sides are teams, so "Houston vs Memphis" is the Rockets and the Grizzlies and never the Texans. When
// the two sides fit more than one league (New York vs Boston) or none (colleges, football clubs), the sides are left
// exactly as the exchange wrote them.
// Each row: city or region as the exchanges write it, nickname, the league's usual abbreviation.

export type League = "NFL" | "NBA" | "MLB" | "NHL";
export type Team = { league: League; city: string; nick: string; abbr: string };

const t = (league: League, rows: string): Team[] => rows.split(";").map((r) => r.trim().split("|")).map(([city, nick, abbr]) => ({ league, city, nick, abbr }));

export const TEAMS: readonly Team[] = [
  ...t("NFL", "Arizona|Cardinals|ARI;Atlanta|Falcons|ATL;Baltimore|Ravens|BAL;Buffalo|Bills|BUF;Carolina|Panthers|CAR;Chicago|Bears|CHI;Cincinnati|Bengals|CIN;Cleveland|Browns|CLE;Dallas|Cowboys|DAL;Denver|Broncos|DEN;Detroit|Lions|DET;Green Bay|Packers|GB;Houston|Texans|HOU;Indianapolis|Colts|IND;Jacksonville|Jaguars|JAX;Kansas City|Chiefs|KC;Las Vegas|Raiders|LV;Los Angeles C|Chargers|LAC;Los Angeles R|Rams|LAR;Miami|Dolphins|MIA;Minnesota|Vikings|MIN;New England|Patriots|NE;New Orleans|Saints|NO;New York G|Giants|NYG;New York J|Jets|NYJ;Philadelphia|Eagles|PHI;Pittsburgh|Steelers|PIT;San Francisco|49ers|SF;Seattle|Seahawks|SEA;Tampa Bay|Buccaneers|TB;Tennessee|Titans|TEN;Washington|Commanders|WAS"),
  ...t("NBA", "Atlanta|Hawks|ATL;Boston|Celtics|BOS;Brooklyn|Nets|BKN;Charlotte|Hornets|CHA;Chicago|Bulls|CHI;Cleveland|Cavaliers|CLE;Dallas|Mavericks|DAL;Denver|Nuggets|DEN;Detroit|Pistons|DET;Golden State|Warriors|GSW;Houston|Rockets|HOU;Indiana|Pacers|IND;Los Angeles C|Clippers|LAC;Los Angeles L|Lakers|LAL;Memphis|Grizzlies|MEM;Miami|Heat|MIA;Milwaukee|Bucks|MIL;Minnesota|Timberwolves|MIN;New Orleans|Pelicans|NOP;New York|Knicks|NYK;Oklahoma City|Thunder|OKC;Orlando|Magic|ORL;Philadelphia|76ers|PHI;Phoenix|Suns|PHX;Portland|Trail Blazers|POR;Sacramento|Kings|SAC;San Antonio|Spurs|SAS;Toronto|Raptors|TOR;Utah|Jazz|UTA;Washington|Wizards|WAS"),
  ...t("MLB", "Arizona|Diamondbacks|ARI;Atlanta|Braves|ATL;Baltimore|Orioles|BAL;Boston|Red Sox|BOS;Chicago C|Cubs|CHC;Chicago WS|White Sox|CWS;Cincinnati|Reds|CIN;Cleveland|Guardians|CLE;Colorado|Rockies|COL;Detroit|Tigers|DET;Houston|Astros|HOU;Kansas City|Royals|KC;Los Angeles A|Angels|LAA;Los Angeles D|Dodgers|LAD;Miami|Marlins|MIA;Milwaukee|Brewers|MIL;Minnesota|Twins|MIN;New York M|Mets|NYM;New York Y|Yankees|NYY;Athletics|Athletics|ATH;Philadelphia|Phillies|PHI;Pittsburgh|Pirates|PIT;San Diego|Padres|SD;San Francisco|Giants|SF;Seattle|Mariners|SEA;St. Louis|Cardinals|STL;Tampa Bay|Rays|TB;Texas|Rangers|TEX;Toronto|Blue Jays|TOR;Washington|Nationals|WSH"),
  ...t("NHL", "Anaheim|Ducks|ANA;Boston|Bruins|BOS;Buffalo|Sabres|BUF;Calgary|Flames|CGY;Carolina|Hurricanes|CAR;Chicago|Blackhawks|CHI;Colorado|Avalanche|COL;Columbus|Blue Jackets|CBJ;Dallas|Stars|DAL;Detroit|Red Wings|DET;Edmonton|Oilers|EDM;Florida|Panthers|FLA;Los Angeles|Kings|LAK;Minnesota|Wild|MIN;Montreal|Canadiens|MTL;Nashville|Predators|NSH;New Jersey|Devils|NJD;New York I|Islanders|NYI;New York R|Rangers|NYR;Ottawa|Senators|OTT;Philadelphia|Flyers|PHI;Pittsburgh|Penguins|PIT;San Jose|Sharks|SJS;Seattle|Kraken|SEA;St. Louis|Blues|STL;Tampa Bay|Lightning|TBL;Toronto|Maple Leafs|TOR;Utah|Mammoth|UTA;Vancouver|Canucks|VAN;Vegas|Golden Knights|VGK;Washington|Capitals|WSH;Winnipeg|Jets|WPG"),
];

const flat = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** The exchange's one-letter tail on a shared city ("Los Angeles L", "New York G") is part of the city here. */
const cityKey = (city: string) => flat(city);
const bareCity = (city: string) => flat(city).replace(/ (?:[a-z]|ws)$/, "");

/** Every spelling that names a team outright, worked out once: the step looks up tens of thousands of outcome labels a run. */
const BY_KEY = new Map<string, Team[]>();
const NICK_TAILS: Array<{ tail: string; team: Team }> = [];
for (const x of TEAMS) {
  const nick = flat(x.nick);
  const city = bareCity(x.city);
  for (const k of new Set([nick, `${city} ${nick}`, cityKey(x.city), city])) BY_KEY.set(k, [...(BY_KEY.get(k) ?? []), x]);
  NICK_TAILS.push({ tail: ` ${nick}`, team: x });
}

/** The teams one side's text could be: by nickname, by full name, by the exchange's city spelling, or by a bare shared city. */
export function teamsFor(side: string): Team[] {
  const s = flat(side);
  if (!s) return [];
  const exact = BY_KEY.get(s) ?? [];
  const tails = NICK_TAILS.filter((x) => s.endsWith(x.tail) && !exact.includes(x.team)).map((x) => x.team);
  return tails.length ? [...exact, ...tails] : exact;
}

/**
 * The spellings a headline may use for each side of a game, when the two sides are teams of exactly one league:
 * nickname, "city nickname", and the city only when no other team of that league shares it. Null when the league
 * cannot be told.
 */
export function gameSides(a: string, b: string, only?: League | null): { league: League; a: { team: Team; alts: string[] }; b: { team: Team; alts: string[] } } | null {
  const ta = teamsFor(a);
  const tb = teamsFor(b);
  // The league the exchange named (its event id, or "Pro Football" in the title) settles a pair that fits two (betsmedia4).
  const leagues = [...new Set(ta.map((x) => x.league))].filter((l) => tb.some((y) => y.league === l) && (!only || l === only));
  if (leagues.length !== 1) return null;
  const league = leagues[0];
  const pa = ta.filter((x) => x.league === league);
  const pb = tb.filter((x) => x.league === league);
  if (pa.length !== 1 || pb.length !== 1 || pa[0] === pb[0]) return null;
  const alts = (x: Team) => {
    const nick = flat(x.nick);
    const city = bareCity(x.city);
    const out = [nick, `${city} ${nick}`];
    if (city !== nick && TEAMS.filter((y) => y.league === league && bareCity(y.city) === city).length === 1) out.push(city);
    return [...new Set(out)];
  };
  return { league, a: { team: pa[0], alts: alts(pa[0]) }, b: { team: pb[0], alts: alts(pb[0]) } };
}

/** True for a city (or region) that more than one team carries: alone it names none of them (betsmedia4). */
export const sharedCity = (w: string): boolean => TEAMS.filter((x) => bareCity(x.city) === flat(w)).length > 1;

/** The spellings a headline may use for one team of a known league: nickname and "city nickname" (a city alone is shared across leagues). */
export function teamAlts(label: string, league: League): { team: Team; alts: string[] } | null {
  const ts = teamsFor(label).filter((x) => x.league === league);
  if (ts.length !== 1) return null;
  const nick = flat(ts[0].nick);
  return { team: ts[0], alts: [...new Set([nick, `${bareCity(ts[0].city)} ${nick}`])] };
}

/**
 * The league an event belongs to, from the exchange's event id (Kalshi: KXNFLGAME-..., KXNBATOTAL-...) or the words
 * the exchange uses for it in the title ("Pro Football", "Pro Basketball"). Null when neither says (betsmedia4).
 */
export function leagueOf(eventId: string | null | undefined, title: string): League | null {
  const id = String(eventId ?? "").toUpperCase();
  const m = /^KX(NFL|NBA|NHL|MLB)/.exec(id);
  if (m) return m[1] as League;
  if (/\b(pro football|nfl|afc|nfc)\b/i.test(title)) return "NFL";
  if (/\b(pro basketball|nba)\b/i.test(title)) return "NBA";
  if (/\b(pro hockey|nhl)\b/i.test(title)) return "NHL";
  if (/\b(pro baseball|mlb)\b/i.test(title)) return "MLB";
  return null;
}

/** Each league's shortened cities with their pattern and full name, worked out once: the Bets boards spell 20,000 rows twice each a read. */
const SHORT_CITIES = new Map<League, Array<{ city: string; re: RegExp; full: string }>>();
for (const x of TEAMS) {
  if (flat(x.city) === bareCity(x.city)) continue;
  const esc = x.city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const list = SHORT_CITIES.get(x.league) ?? [];
  list.push({ city: x.city, re: new RegExp(`(^|[^A-Za-z])${esc}(?![A-Za-z])`, "g"), full: `${x.city.replace(/ (?:[A-Z]|WS)$/, "")} ${x.nick}` });
  SHORT_CITIES.set(x.league, list);
}

/**
 * The exchange's shortened city for a team that shares its city ("Los Angeles C", "New York G", "Chicago WS") spelled
 * out with the team's name ("Los Angeles Clippers"), for display only (betsnext 2026-12-14, betsread2 item 2). The
 * stored text, its match key and the media matcher keep the exchange's own spelling. Only teams of the league the
 * event id or title names are touched; text of any other event comes back unchanged.
 */
export function spellCities(text: string, eventId: string | null | undefined, title = text): string {
  if (!text) return text;
  const league = leagueOf(eventId, title);
  if (!league) return text;
  let out = text;
  for (const x of SHORT_CITIES.get(league) ?? []) if (out.includes(x.city)) out = out.replace(x.re, (_m, pre: string) => `${pre}${x.full}`);
  return out;
}
