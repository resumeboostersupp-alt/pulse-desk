// Kalshi's accuracy record for a live question: which shown cell of the archive atlas
// (src/lib/archive-atlas-results.ts, register entry 2026-12-02-archive-calibration-atlas) a live Kalshi bet
// belongs to. Pure: nothing here fetches, reads a file or keeps state.
//
// A cell is exchange x category x horizon x price band. The category comes from the frozen classifier
// scripts/atlas/kalshi-classify.mjs, ported below; the horizons and bands come from scripts/atlas/cells.mjs and
// the game-date rules from scripts/atlas/anchors.mjs. Those scripts live outside src and are not imported. The
// copies here MUST AGREE with them: atlas-lookup.test.ts checks the ported classifier against every series in
// scripts/atlas/kalshi-series.json, and a change to either side without the other is a bug.
//
// Whenever the match is not certain the answer is null, never a near miss:
// - not Kalshi (the archive gave Polymarket no record), or no ticker, title, close or price;
// - a category with no shown cell ('other', 'companies, tech and AI', parlays, outrights ...);
// - a sports question whose own league or bet type has no shown cell at that horizon and band. The atlas pooled a
//   league or bet type with fewer than 30 clusters in a cell into 'other sports', but the results file does not
//   say which ones were pooled in which cell (a cell can also be unshown for having under 100 markets), so a live
//   question is never matched to 'other sports';
// - a time left that fits none of the category's horizons (more than a factor of two from every horizon's window);
// - the nearest horizon has no shown cell at the price's band (no fall back to another horizon or band);
// - a price outside every band.

import { archiveAtlas, type ArchiveAtlasCell } from "./archive-atlas-results.ts";

// ------------------------------------------------------------------ the classifier (port of kalshi-classify.mjs)
// Copied rule for rule from scripts/atlas/kalshi-classify.mjs (frozen 2026-12-02). Do not edit one without the other.

const LEAGUES: Array<[string, RegExp]> = [
  ["other sports", /^(PICKLEBALL|MANTIS|NCAAMBACHAMP|INTERNETINVITATIONAL|[A-Z]*COACH|COACHOUT|NEXTTEAM|PMKICKING)/],
  ["NFL", /^(NFL|LEADERNFL|SB$|SB2|AFC$|NFC$|AFCCHAMP|NFCCHAMP)/],
  ["NCAA football", /^(NCAAF|HEISMAN|CFP)/],
  ["WNBA", /^WNBA/],
  ["NCAA men's basketball", /^(NCAAMB|MARMAD|MARCHMAD|NCAAB|NCAAM[A-Z])/],
  ["NCAA women's basketball", /^(NCAAWB|WMARMAD)/],
  ["NBA", /^(NBA|LEADERNBA)/],
  ["MLB", /^(MLB|LEADERMLB|WS$|WORLDSERIES)/],
  ["NHL", /^(NHL|LEADERNHL|STANLEY)/],
  ["soccer", /^(EPL|UCL|UEL|UECL|LALIGA|SERIEA|SERIEB|BUNDESLIGA|LIGUE1|MLS|FIFA|CLUBWC|BRASILEIRO|PREMIERLEAGUE|UEFA|EFL|SUPERLIG|EREDIVISIE|MENWORLDCUP|WOMENWORLDCUP|WORLDCUP|BALLONDOR|LIGAMX|SAUDIPL|SPL|SCOTTISH|PRIMEIRA|ARGPRIMERA|COPA|FACUP|CHAMPIONSLEAGUE|CONCACAF|EUROS?$|EURO20|DFB|COPPA|JLEAGUE|KLEAGUE|ALEAGUE|LIGAPORTUGAL|BELGIAN|EKSTRAKLASA|SUPERCOPA|CARABAO|INTERNATIONALFRIENDLY|NWSL|USL|CHAMPIONSHIP$|ECL)/],
  ["tennis", /^(ATP|WTA|DAVISCUP|BJKCUP|WMEN|WWOMEN|USOMEN|USOWOMEN|FOMEN|FOWOMEN|AOMEN|AOWOMEN|AUSOPEN|WIMBLEDON|LAVERCUP|UNITEDCUP|TENNIS|DDFWOMEN|DDFMEN)/],
  ["golf", /^(PGA|LPGA|LIV($|TOUR|GOLF)|MASTERS|USOPEN$|THEOPEN|GENESIS|RYDER|DPWORLD|BMWCHAMP|TOURCHAMP|ARNOLDPALMER|PLAYERSCHAMP|MEMORIAL|TRAVELERS|WMPHOENIX|GOLF)/],
  ["combat sports", /^(UFC|BOXING|MMA|PFL|ZUFFA|FIGHT)/],
  ["motor racing", /^(F1|NASCAR|INDY|MOTOGP|FORMULA)/],
  ["esports", /^(LOL(?!LA)|CSGO|CS2|LEAGUEWORLDS|VALORANT|DOTA|OVERWATCH|ROCKETLEAGUE|ESPORT|R6|COD($|GAME|MW|MAP))/],
  ["cricket", /^(CRICKET|IPL|T20|ODI|TEST$|TESTMATCH|ASIACUP)/],
  ["other basketball", /^(EUROLEAGUE|EUROCUP|BBL|ACB|NBL|FIBA|BASKETBALL)/],
];
const PROP = /(ANYTD|FIRSTTD|2TD|RECYDS|PASSYDS|RSHYDS|RUSHYDS|REC$|PTS$|REB$|AST$|3PT$|HR$|HITS$|KS$|SOG$|GOALSCORER|PASSTD|INT$|SACKS?$|TB$|RBI$|STRIKEOUTS|PLAYERPROP|BLK$|STL$|PRA$|DD$|TD$|POINTS$|ASSISTS$|REBOUNDS$|SAVES$|GOALS$)/;
const ENT_PREFIX = /^(RT[A-Z]|OSCAR|GRAM|EMMY|GOLDENGLOBE|SAG|SPOTIFY|BILLBOARD|TOP10BILLBOARD|SONG|ALBUM|TOPALBUM|NETFLIX|APPRANK|TIME$|TIMEPOTY|TIMEHUMAN|TIMEDECADE|GAMEAWARDS|TOPARTIST|RANKLIST|BOXOFFICE|MOVIE|TV|SNL|SURVIVOR|BACHELOR|GOLDENBACHELOR|BIGBROTHER|EUROVISION|MOSTSTREAM|NATHAN|YOUTUBE|MRBEAST|TIKTOK|TAYLOR|SWIFT|HOTDOG|DANCINGWITH|DWTS|WL$|WLKILL|MSUNIVERSE|MEDIARELEASE|KIMMEL|TWITCH|SBGUESTS|SBVIEWER|GTA6|WGA|CANNES|METACRITIC|MCCLAIR|LOLLA|GG[A-Z]|CRITICS|LOVEISLAND|THEVOICE)/;
const WEATHER_PREFIX = /^(HIGH(?!MOV)|LOW(?!EST)|RAIN|SNOW|TORNADO|HUR|HMONTH|TEMP|GTEMP|ARCTIC|TROPSTORM|NEXTHUR|NEXTCAT5HUR|WEATHER|HEAT|CITIESWEATHER|WARMING)/;
const COIN = "BTC|ETH|XRP|DOGE|SHIBA|SHIB|LTC|ADA|SOL|SOLANA|SOLE|BNB|AVAX|LINK|DOT|HYPE|XLM|TRUMPCOIN";
const COIN_SERIES = new RegExp(`^((BTC|ETH)[A-Z0-9]*|(${COIN})(D|E|EU|H|W|M|Y|MAX[A-Z0-9]*|MIN[A-Z0-9]*|ATH[A-Z0-9]*|RANGE)?|CRYPTO[A-Z0-9]*|COIN$|STABLECOIN[A-Z]*|STABLE(TOTAL|YIELD)[A-Z]*|USDT|USDC|AIRDROP[A-Z]*|SOL(DAT|STABLE|TX|TPS|FLIP|ETH|NASDAQ)[A-Z]*|NEXTCOIN[A-Z]*|NEWCOIN[A-Z]*)$`);
const GOV_DOGE = /^DOGE(SAVINGS|SELL|DONE|DIV|CUTS|[A-Z]*CUT)/;

export type KalshiClass = { cat: string; league?: string; bet?: string };

/** kalshi-classify.mjs classifyKalshiSeries(): the category of a Kalshi series from its ticker and a title. */
export function classifyKalshiSeries(series: string, title0: string): KalshiClass {
  const t = String(title0 ?? "").replace(/\*/g, "");
  const s = String(series ?? "");
  const x = s.replace(/^KX/, "");
  if (/MENTION/.test(s) || /^What will .* say/i.test(t) || /^Will .{1,60} say\b/i.test(t)) return { cat: "mentions (what will X say)" };
  if (/^KXMVE/.test(s) || /^(yes|no) [^,]+,(yes|no) /.test(t)) return { cat: "sports", league: "multi-leg parlays", bet: "parlay" };
  if (/(HEADLINE|SBADS|SBPERFORM|SBSETLIST|HALFTIME)/.test(x)) return { cat: "entertainment and culture" };
  if ((/^RT[A-Z]/.test(x) && /Rotten Tomatoes/i.test(t)) || /Rotten Tomatoes|Metacritic/i.test(t)) return { cat: "entertainment and culture" };
  let league: string | null = null;
  for (const [name, re] of LEAGUES) if (re.test(x)) { league = name; break; }
  let bet: string | null = null;
  if (/SPREAD$/.test(x) || /wins by over/i.test(t)) bet = "spread";
  else if ((/TOTAL$/.test(x) && league) || /: Total (Points|Runs|Goals)|Total (Points|Runs|Goals)\??$/i.test(t)) bet = "total";
  else if ((league && PROP.test(x) && !/^LEADER/.test(x)) || /records \d+\+|Touchdown Scorer|\d+\+ (points|rebounds|assists|threes|strikeouts|hits|home runs|goals|shots)/i.test(t)) bet = "player prop";
  else if ((/SERIES$/.test(x) && !/WORLDSERIES|AISTREAMSERIES/.test(x)) || /Series Winner\?$/i.test(t)) bet = "playoff series winner";
  else if ((/(GAME|MATCH|FIGHT|BOUT|MAP|GAMES)$/.test(x) && !/^(XAIGAME|AIGAME)/.test(x)) || /^[^?]{3,80}\b(vs\.?|at)\b [^?]{2,60}Winner\?$/i.test(t) || /win the .+ vs\.? .+ (match|fight)/i.test(t)) bet = "game/match winner";
  if (bet === "playoff series winner" && !league && !/Series Winner/i.test(t)) bet = null;
  if (bet === "game/match winner" && !league && !/Winner\?$|match|fight/i.test(t)) bet = null;
  if (league || bet) {
    if (!league) league = /tennis/i.test(t) ? "tennis" : /golf|PGA/i.test(t) ? "golf" : "other sports";
    if (!bet) bet = "outrights: tournament, race, season, awards";
    return { cat: "sports", league, bet };
  }
  if (/^HIGHMOV/.test(x)) return { cat: "politics, elections and government" };
  if (/confirmed as|\b(be|get|gets) confirmed\b|Secretary of (State|Defense|the Treasury|Treasury|Health|Labor|Commerce|Energy|Education|Agriculture|Transportation|Veterans|Homeland|the Interior|Interior|Housing)|Attorney General|Ambassador to/i.test(t) || /^SEC[A-Z]+$/.test(x)) return { cat: "politics, elections and government" };
  if (WEATHER_PREFIX.test(x) || /high temp|low temp|\brain\b|\bsnow|tornado|hurricane|hottest|coldest|temperature/i.test(t)) return { cat: "weather" };
  if (!GOV_DOGE.test(x) && (COIN_SERIES.test(x) || /bitcoin|ethereum|solana|dogecoin|\bXRP\b|ripple|shiba inu|\bcrypto|litecoin|cardano|stablecoin|airdrop|\bFDV\b|\bUSDC\b|\bUSDT\b|Tether/i.test(t))) return { cat: "crypto" };
  if (/^(DOTPLOT|CPI|ACPI|FED|RATECUT|RATEHIKE|GDP|PAYROLL|U3|UNEMP|JOBLESS|PCE|PPI|CPICORE|RECSSN|RECESSION|ISM|EGGS|TSAW|JOLTS|NFP|HOUSING|HOMESALES|RETAIL|ECB|BOE|BOC|BOJ|RBA|INFL|DEBT|DEFICIT|TARIFFREV|LAYOFF|CLAIMS|MORTGAGE|FRM|POWELL|LEAVEPOWELL|CBDECISION)/.test(x)) return { cat: "economics and the Fed" };
  if (/^(INX|NASDAQ|SPX|DOW$|DOWJ|DJI|RUT$|RUSSELL|TNOTE|TBILL|USDJPY|EURUSD|GBPUSD|GBP$|USDCAD|AUDUSD|WTI|BRENT|GOLD$|GOLDD|GOLDW|SILVER$|SILVERD|NATGAS|AAAGAS|GAS(D|M|W|MAX|MIN)?$|OIL$|OILW|OILRIGS|VIX|TSLA$|AAPL$|NVDA$|STOCK|SP500|NDX|TREASUR|YIELD|COPPER|DXY)/.test(x) || /S&P 500|Nasdaq|Dow Jones|treasury (note|bill|yield)|yield of|EUR\/USD|USD\/JPY|GBP\/USD|oil price|price of oil|WTI|gas prices|gold (open )?price|VIX|USD\/[A-Z]{3}|Treasury spread|price of wheat/i.test(t)) return { cat: "financial prices (stocks, rates, FX, oil, gas)" };
  if (/\bCPI\b|inflation|federal funds|Federal Reserve|\bFed\b|GDP|jobs be added|unemployment|jobless|\bPCE\b|recession|interest rate|central bank|egg prices|screened by the TSA|payrolls|Mortgage rate/i.test(t)) return { cat: "economics and the Fed" };
  if (ENT_PREFIX.test(x)) return { cat: "entertainment and culture" };
  if (/^(PRES|SENATE|HOUSE|GOV|MAYOR|POPVOTE|ECMOV|POWER|CONTROL|ELECTION|VOTE|CABINET|SEC[A-Z]+$|DNI|FBI|TRUMP|DJT|BIDEN|HARRIS|VANCE|EO|SCOTUS|WISCOTUS|ATTYGEN|CANADA|CAN(?!NES)|NEXT|PARLIAMENT|RSENATE|RHOUSE|DEM|GOP|REP|SHUTDOWN|GOVSHUT|DEBATE|TARIFF|IMPEACH|PARDON|EPSTEIN|OTE|LEADER|CAB|INAUG|SWINGSTATE|STATEDEEP|CLOSESTSTATE|NOMINEE|PRIMARY|RECNC|DOED|GREENLAND|EXPAND|FTA|ARREST|RUBIO|MUSK|DOGE[A-Z]|GOLDCARD|DEBTCEIL|DCEIL|LEAVEADMIN|WLEADER|CUOMO|MAMDANI|NYC|ZOHRAN|ADAMS|APPROVAL|POTUS|SPEAKER|SENMAJ|UK|GERMANY|FRANCE|JAPAN|ROMANIA|POLAND|KOREA|AUSTRALIA|NETHERLANDS|ISRAEL|UKRAINE|RUSSIA|IRAN|CHINA|TAIWAN|NATO|UN|WAR|CEASEFIRE|MIL)/.test(x) || /election|elect|President|Presidency|Senate|Senator|House|Congress|governor|gubernatorial|mayor|Republican|Democrat|Trump|Biden|Harris|Vance|cabinet|confirmed as|nominee|nominat|Supreme Court|executive order|shut down|shutdown|tariff|pardon|Prime Minist|parliament|Chancellor|ceasefire|Putin|Zelensky|Ukraine|Russia|Israel|Gaza|Iran|NATO|Pope|Khamenei|Epstein|popular vote|electoral|seats|Greenland/i.test(t)) return { cat: "politics, elections and government" };
  if (/Rotten Tomatoes|Oscar|Grammy|Emmy|Golden Globe|Spotify|Billboard|Netflix|iPhone app|App Store|box office|Time Person|Game of the Year|Album|song|movie|film|Year in Search|Nathan's|YouTube|TikTok|Survivor|Bachelor|Eurovision|halftime|Taylor Swift|streams|Critics Choice|Love Island|The Voice/i.test(t)) return { cat: "entertainment and culture" };
  if (/^(LLM|TOPMODEL|CODINGMODEL|MODELHIGH|ALPHAARENA|WAYMO|SYNTHETIX|CBVOLUME|WEALTHY|TOP3WEALTH|ELONTWEETS|AI|IPO|SPACEX|STARSHIP|TESLA|UFSD|APPLE|GOOGLE|OPENAI|OAI|META|NVIDIA|MSFT|AMZN|EARNINGS|GTA6|CEO|MUSKPACKAGE|COMPANY|MERGER|ACQ|ROBOTAXI|CYBERCAB|XAI|ANTHROPIC|TWITTER|X$)/.test(x) || /\bAI\b|IPO|SpaceX|Starship|Tesla|Apple|Google|OpenAI|Nvidia|Microsoft|Amazon|earnings|CEO|GTA|shareholders|market cap|launch|acquire|merger|company/i.test(t)) return { cat: "companies, tech and AI" };
  return { cat: "other" };
}

/** kalshi-classify.mjs SCHEDULED_CATS. */
const SCHEDULED_CATS = new Set(["weather", "economics and the Fed", "crypto", "financial prices (stocks, rates, FX, oil, gas)"]);

/** kalshi-classify.mjs atlasCategory(): the atlas category of a classified series (before any sports pooling). */
export function atlasCategory(c: KalshiClass): string {
  if (c.cat !== "sports") return c.cat;
  if (c.bet === "parlay") return "sports / parlays (excluded)";
  const GAME_LEAGUES = new Set(["NFL", "NCAA football", "NBA", "NHL", "MLB", "NCAA men's basketball", "tennis", "soccer"]);
  if (c.bet === "game/match winner") return `sports / game winner / ${GAME_LEAGUES.has(c.league ?? "") ? c.league : "other"}`;
  if (c.bet === "outrights: tournament, race, season, awards") return `sports / outrights / ${["golf", "NFL", "MLB"].includes(c.league ?? "") ? c.league : "other"}`;
  return `sports / ${c.bet}`;
}

/** kalshi-classify.mjs scheduledText(): the title reads as a level at a fixed time, not a path or deadline. */
export function scheduledText(title: string): boolean {
  const t = String(title ?? "").replace(/\*/g, "");
  if (/\b(how high|how low|when will|hit|reach|reaches|touch|dip|before|out as|leave|leaves|nominate|nominated|announce|first to|all[- ]time high|\bATH\b|maximum|minimum|max(imum)? (value|price)|ever|any point|at any time|times\?|cut rates \d+ times|emergency|this year\?$|become|in any|any quarter|in \d{4}\?$|strike|resign|fall below .* (levels|in \d{4}))/i.test(t)) return false;
  if (/\bby (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d/i.test(t)) return false;
  return true;
}

// ------------------------------------------------------------------ ticker dates and games (port of anchors.mjs)

const MONTHS: Record<string, number> = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** anchors.mjs parseTickerDate(): the date code after the first '-' of a Kalshi ticker. */
export function parseTickerDate(ticker: string): { y: number; m: number; d: number; precision: "day" | "month"; hour: number | null } | null {
  const code = String(ticker ?? "").split("-")[1] ?? "";
  const m = code.match(/^(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})?(?:H(\d{2})(\d{2})|(\d{2})(?![0-9]))?/);
  if (!m) return null;
  const y = 2000 + Number(m[1]);
  const mo = MONTHS[m[2]];
  if (!m[3]) return { y, m: mo, d: lastDay(y, mo), precision: "month", hour: null };
  const d = Number(m[3]);
  if (!(d >= 1 && d <= lastDay(y, mo))) return null;
  let hour: number | null = null;
  let minute = 0;
  if (m[4] != null) { hour = Number(m[4]); minute = Number(m[5]); } else if (m[6] != null) hour = Number(m[6]);
  if (hour != null && (hour > 23 || minute > 59)) return null;
  return { y, m: mo, d, precision: "day", hour: hour == null ? null : hour * 60 + minute };
}

/** anchors.mjs kalshiGameLeague(): the league of a Kalshi game-type series whose games may have a G horizon, or null. */
export function kalshiGameLeague(series: string): string | null {
  const m = String(series).match(/^KX(NFL|NCAAF|NBA|NHL|MLB|NCAAMB|WNBA)(?!.*(SERIES|CHAMP|MVP|WINS|DIV|CONF|ROTY|DRAFT|PLAYOFF|TITLE|LEADER|COACH))/);
  return m ? m[1] : null;
}

/**
 * anchors.mjs KALSHI_MIDNIGHT_G: the leagues whose games got G at 00:00 New York on the game date when no kickoff was
 * found. MLB is not among them: its G prices were all taken in the 24 hours before kickoff - 1h, and the kickoff is not
 * known here, so an MLB game never takes G.
 */
const KALSHI_MIDNIGHT_G = new Set(["NFL", "NCAAF", "NBA", "NHL", "NCAAMB", "WNBA"]);

/**
 * Series whose markets are hourly ladders: kalshi-series.json entries with `hourly: true` (build-tables.mjs: three
 * or more distinct close hours). Only these, in crypto or financial prices, have the S horizon (anchors.mjs sOk).
 * The test checks this list against the json.
 */
export const HOURLY_SERIES = new Set(["EURUSD", "EURUSDH", "INXI", "KXBTC", "KXBTCD", "KXDOGE", "KXDOGED", "KXETH", "KXETHD", "KXEURUSDH", "KXINXU", "KXNASDAQ100U", "KXUSDJPYH", "KXXRP", "KXXRPD", "NASDAQ100I", "USDJPYH"]);

/** Epoch ms of a New York wall-clock time (minutes after midnight) on a date. */
function nyWall(y: number, m: number, d: number, minutes: number): number {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const offset = (ms: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - ms;
  };
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let t = guess - offset(guess);
  const again = guess - offset(t);
  if (again !== t) t = again;
  return t;
}

// ------------------------------------------------------------------ horizons and bands (port of cells.mjs)

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * How long before the anchor (the close, or for a game 00:00 New York on its date) each horizon's prices were taken,
 * from cells.mjs horizonWindow(): 1d is the day before T = anchor - 24h; 7d the 72 hours before anchor - 7d; 30d the
 * 7 days before anchor - 30d; G (games) the 24 hours before 00:00 New York on the game date, or, where the archive
 * found the kickoff, the 24 hours before kickoff - 1h (taken here as the day before the game date, since the kickoff is
 * not known; MLB, whose G was kickoff-only, gets no G); S (hourly crypto and financial ladders, Kalshi) the 30 minutes before anchor - 30 min.
 */
const WINDOW: Record<string, [number, number]> = {
  "1d": [DAY, 2 * DAY],
  "7d": [7 * DAY, 10 * DAY],
  "30d": [30 * DAY, 37 * DAY],
  G: [0, DAY],
  S: [30 * MIN, 60 * MIN],
};
/** A time left more than this factor outside a horizon's window does not count as that horizon. */
const REACH = 2;

/** cells.mjs BANDS and bandOf(), with the price in cents. The last band is closed: [98,100]. */
const BANDS: Array<[number, number]> = [[0, 2], [2, 5], [5, 10], [10, 20], [20, 30], [30, 40], [40, 50], [50, 60], [60, 70], [70, 80], [80, 90], [90, 95], [95, 98], [98, 100]];
export function bandOf(cents: number): string | null {
  if (!(cents >= 0 && cents <= 100)) return null;
  for (const [lo, hi] of BANDS) if (cents >= lo && (cents < hi || (hi === 100 && cents <= 100))) return `[${lo},${hi}${hi === 100 ? "]" : ")"}`;
  return null;
}

// ------------------------------------------------------------------ the lookup

export type AtlasQuestion = {
  venue: string;
  /** The exchange's id for the bet: for Kalshi the market ticker, whose series is the part before the first '-'. */
  id: string;
  title: string;
  /** The exchange's own category. Not used: the atlas category comes from the ticker and title only, as in the archive. */
  category?: string;
  closesAt: string | null;
  /** The "yes" price, 0 to 1. */
  yesPrice: number | null;
  now: number;
};

const shownCells = archiveAtlas.cells.filter((c) => c.shown && c.exchange === "kalshi");

/** The shown atlas cell for a live Kalshi bet, or null whenever the match is not certain. */
export function atlasCell(q: AtlasQuestion, cells: ArchiveAtlasCell[] = shownCells): ArchiveAtlasCell | null {
  if (!q || q.venue !== "kalshi") return null;
  const id = typeof q.id === "string" ? q.id.trim() : "";
  const series = id.split("-")[0];
  const title = typeof q.title === "string" ? q.title : "";
  if (!series || !title || !Number.isFinite(q.now)) return null;
  const yes = typeof q.yesPrice === "number" && Number.isFinite(q.yesPrice) ? q.yesPrice : NaN;
  // Rounded so a decimal price such as 0.57 (56.99999... cents) lands in its own band.
  const band = bandOf(Math.round(yes * 100 * 1e6) / 1e6);
  if (!band) return null;

  const c = classifyKalshiSeries(series, title);
  const category = atlasCategory(c);
  if (!cells.some((x) => x.category === category)) return null;

  // The time left, and the horizons this kind of question can have (cells.mjs horizonsFor).
  let left: number;
  let allowed: string[];
  const game = c.cat === "sports" && ["game/match winner", "spread", "total", "player prop"].includes(c.bet ?? "");
  if (game) {
    // Games count back from their date in the ticker (anchors.mjs rule 3); one without a day code had no anchor.
    const td = parseTickerDate(id);
    if (!td || td.precision !== "day") return null;
    left = nyWall(td.y, td.m, td.d, 0) - q.now;
    // On the game's own date the kickoff, which is not known here, may already have passed: no record.
    if (!(left > 0)) return null;
    const league = kalshiGameLeague(series);
    allowed = !league ? ["1d"] : KALSHI_MIDNIGHT_G.has(league) ? ["1d", "7d", "30d", "G"] : ["1d", "7d", "30d"];
  } else {
    const closes = q.closesAt ? Date.parse(q.closesAt) : NaN;
    if (!Number.isFinite(closes)) return null;
    left = closes - q.now;
    if (!(left > 0)) return null;
    const td = parseTickerDate(id);
    const sOk = SCHEDULED_CATS.has(c.cat) && (c.cat === "crypto" || c.cat.startsWith("financial")) && HOURLY_SERIES.has(series) && td?.hour != null && scheduledText(title);
    allowed = sOk ? ["1d", "7d", "30d", "S"] : ["1d", "7d", "30d"];
  }

  // The nearest of the horizons this question can have, whether or not the category shows a cell there: a horizon
  // with no shown cell gives null, never the next-nearest horizon.
  let best: { h: string; d: number } | null = null;
  for (const h of allowed) {
    const [lo, hi] = WINDOW[h];
    const d = left < lo ? Math.log(lo / left) : left > hi ? Math.log(left / hi) : 0;
    if (!best || d < best.d) best = { h, d };
  }
  if (!best || best.d > Math.log(REACH) + 1e-12) return null;
  const horizon = best.h;
  return cells.find((x) => x.category === category && x.horizon === horizon && x.band === band) ?? null;
}
