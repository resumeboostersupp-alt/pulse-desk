// Kalshi category rules for the archive tests registered 2026-12-02
// (2026-12-02-archive-calibration-atlas, -discover-confirm, -same-question).
//
// FROZEN before any result was read. Input is only the series ticker (the part of
// event_ticker before the first '-') and the title of the series' first market in
// file order. No price, volume, close time, status or result is read here.
//
// Started from the scratchpad k_classify.mjs. Small slips fixed at the freeze
// (each was a series filed in the wrong top category by a prefix that was too loose):
//   - Rotten Tomatoes series (RT..., e.g. KXRTSNOWWHITE, KXRTHOWTOTRAINYOURDRAGON) and
//     KXUKRAINE... were filed as weather because 'SNOW'/'RAIN' matched anywhere in the
//     ticker. Weather ticker prefixes are now anchored at the start, and Rotten Tomatoes
//     is checked first.
//   - KXHIGHMOVKH / KXHIGHMOVDJT (state margins in the 2024 election) were weather: now politics.
//   - ADAMS / KXADAMS... (Eric Adams) were crypto via 'ADA'; KXSOLAR, KXSOLICITORGENERAL via
//     'SOL'; KXLINKEPERCENT via 'LINK'; KXDOTPLOT via 'DOT'; KXDOGESAVINGS/SELL/DONE (the
//     government office) via 'DOGE'. Coin ticker prefixes now need a known coin series shape.
//   - KXSECTREASURY (a cabinet confirmation) was financial via 'treasury': confirmations
//     ('confirmed as', 'Secretary of') are politics before any price rule.
//   - KXGASOSR, KXGASBAN (a primary, stove bans) were financial via 'GAS': gas prices now
//     need the AAA/GAS price-series shape.
//   - PMLA (air pollution) was politics via 'PM'; KXCANNES... (film awards) politics via
//     'CAN'; KXLIVENATIONUS golf via 'LIV'; KXCODINGMODEL and KXLOLLA esports via 'COD'/'LOL'.
//   - Player-prop ticker endings (REC, HR, KS, TD, INT, ...) count only when a league is
//     already known, so non-sports series ending in those letters are not sports.
//   - Metacritic, SAG awards, Cannes, Lollapalooza, TV season releases: entertainment.
//   - KXCBDECISION... (Bank of Canada, ECB, Bank of England, Bank of Korea, Bank of Mexico
//     decisions) fell to 'other': now economics, like FED/ECB/BOE.
//   - scheduledText() also treats 'become', 'in any' and 'any quarter' as path wording
//     (KXHURCAT 'Will Erin become a Category 3 hurricane?', KXGDPUSMAX 'in any quarter').
//
// scheduledText(): whether a market's own title reads as a fixed-time reading (a level
// on a date / at a time), as opposed to a path or deadline question ('how high', 'hit',
// 'reach', 'before', 'when will', 'out', 'leave', 'nominate'). Text only, written before
// trading. anchors.mjs uses it so that a deadline question inside a scheduled category
// never takes its anchor from a close that depends on the outcome.

const LEAGUES = [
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

export function classifyKalshiSeries(series, title0) {
  const t = String(title0 ?? "").replace(/\*/g, "");
  const s = String(series ?? "");
  const x = s.replace(/^KX/, "");
  if (/MENTION/.test(s) || /^What will .* say/i.test(t) || /^Will .{1,60} say\b/i.test(t)) return { cat: "mentions (what will X say)" };
  if (/^KXMVE/.test(s) || /^(yes|no) [^,]+,(yes|no) /.test(t)) return { cat: "sports", league: "multi-leg parlays", bet: "parlay" };
  if (/(HEADLINE|SBADS|SBPERFORM|SBSETLIST|HALFTIME)/.test(x)) return { cat: "entertainment and culture" };
  if (/^RT[A-Z]/.test(x) && /Rotten Tomatoes/i.test(t) || /Rotten Tomatoes|Metacritic/i.test(t)) return { cat: "entertainment and culture" };
  let league = null;
  for (const [name, re] of LEAGUES) if (re.test(x)) { league = name; break; }
  let bet = null;
  if (/SPREAD$/.test(x) || /wins by over/i.test(t)) bet = "spread";
  else if (/TOTAL$/.test(x) && league || /: Total (Points|Runs|Goals)|Total (Points|Runs|Goals)\??$/i.test(t)) bet = "total";
  else if ((league && PROP.test(x) && !/^LEADER/.test(x)) || /records \d+\+|Touchdown Scorer|\d+\+ (points|rebounds|assists|threes|strikeouts|hits|home runs|goals|shots)/i.test(t)) bet = "player prop";
  else if (/SERIES$/.test(x) && !/WORLDSERIES|AISTREAMSERIES/.test(x) || /Series Winner\?$/i.test(t)) bet = "playoff series winner";
  else if (/(GAME|MATCH|FIGHT|BOUT|MAP|GAMES)$/.test(x) && !/^(XAIGAME|AIGAME)/.test(x) || /^[^?]{3,80}\b(vs\.?|at)\b [^?]{2,60}Winner\?$/i.test(t) || /win the .+ vs\.? .+ (match|fight)/i.test(t)) bet = "game/match winner";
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

export function label(c) { return c.cat === "sports" ? `sports / ${c.league} / ${c.bet}` : c.cat; }

/** The four categories the corrected entry (F2) treats as scheduled. */
export const SCHEDULED_CATS = new Set(["weather", "economics and the Fed", "crypto", "financial prices (stocks, rates, FX, oil, gas)"]);

/** Top-level atlas category for a Kalshi series label (sports split as entry 1 says; the
 *  'fewer than 30 clusters -> other sports' pooling happens at stage B, not here). */
export function atlasCategory(c) {
  if (c.cat !== "sports") return c.cat;
  if (c.bet === "parlay") return "sports / parlays (excluded)";
  const GAME_LEAGUES = new Set(["NFL", "NCAA football", "NBA", "NHL", "MLB", "NCAA men's basketball", "tennis", "soccer"]);
  if (c.bet === "game/match winner") return `sports / game winner / ${GAME_LEAGUES.has(c.league) ? c.league : "other"}`;
  if (c.bet === "outrights: tournament, race, season, awards") return `sports / outrights / ${["golf", "NFL", "MLB"].includes(c.league) ? c.league : "other"}`;
  return `sports / ${c.bet}`;
}

/** Title-only test: does this market read as a level at a fixed time (true) or as a
 *  path / deadline / personnel question (false)? Used only inside SCHEDULED_CATS. */
export function scheduledText(title) {
  const t = String(title ?? "").replace(/\*/g, "");
  if (/\b(how high|how low|when will|hit|reach|reaches|touch|dip|before|out as|leave|leaves|nominate|nominated|announce|first to|all[- ]time high|\bATH\b|maximum|minimum|max(imum)? (value|price)|ever|any point|at any time|times\?|cut rates \d+ times|emergency|this year\?$|become|in any|any quarter|in \d{4}\?$|strike|resign|fall below .* (levels|in \d{4}))/i.test(t)) return false;
  if (/\bby (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d/i.test(t)) return false;
  return true;
}
