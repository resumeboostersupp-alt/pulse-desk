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
export function gameSides(a: string, b: string): { league: League; a: { team: Team; alts: string[] }; b: { team: Team; alts: string[] } } | null {
  const ta = teamsFor(a);
  const tb = teamsFor(b);
  const leagues = [...new Set(ta.map((x) => x.league))].filter((l) => tb.some((y) => y.league === l));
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
