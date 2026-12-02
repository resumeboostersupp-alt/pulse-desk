// Polymarket category rules for the archive tests registered 2026-12-02. FROZEN before any
// result was read. Input: question, slug and the outcome LABELS (e.g. ["Yes","No"], ["Up","Down"])
// only. No price, volume, end date, closed flag or outcome price is read here.
//
// Started from the scratchpad classify.mjs. Small slips fixed at the freeze:
//   - 'Will X say "..."' questions were filed under economics, stocks/earnings, crypto or weather
//     when the quoted word was 'inflation', 'cash back', 'crypto' or 'hurricane'. The mentions
//     rule now runs right after sports.
//   - The crypto word list matched ordinary words and names ('near', 'op', 'uni', 'link', 'dot',
//     'ton', 'apt', 'arb', 'ada', 'tron' as in "Tron: Ares", 'terra', 'luna'). Short coin tickers
//     now count only in capitals (SOL, ADA, DOT, LINK, ...); 'cryptocurrency' now counts.
//   - Sports filed as 'other' or 'stocks/finance': WNBA, NCAA, UCL/UEFA, Ballon d'Or with a
//     curly apostrophe, 'win Gold/Silver/Bronze' (Olympic events), World Athletics, The
//     International, 'qualify from Group', 'v.' match-ups.
//   - Eurovision questions that name a country at war were filed as world/geopolitics.
// isSportsSlug(): a slug whose league prefix is a sports league and that carries a date. anchors.mjs
// sends such a market to the game rule even if the question text is filed elsewhere, so a game
// is never anchored on end_date.
const L = (s) => new Set(s.split(/\s+/).filter(Boolean));
const SOCCER = L("epl elc sea lal arg bun ere fl1 ucl uel uecl mex bra spl mls efa es2 tur itsb cde por aus scop fr2 bl2 uef cdr col1 fif caf den nor egy1 col rus rou1 ja2 chi1 per1 cze1 mar1 lib jap cof kor dfb itc ucol carabao efl sud bel sui gre aut swe pol cro sco ita ger fra esp eng uwcl afc concacaf conmebol copa euro worldcup fifa ligue laliga bundesliga seriea premier");
const LEAGUE = { nba:"NBA", wnba:"WNBA", nfl:"NFL", mlb:"MLB", nhl:"NHL", cbb:"college basketball", ncaab:"college basketball", march:"college basketball", cwbb:"college basketball", cfb:"college football", ncaaf:"college football", atp:"tennis", wta:"tennis", wimbledon:"tennis", french:"tennis", usopen:"tennis", ufc:"MMA/boxing", boxing:"MMA/boxing", f1:"F1", formula:"F1", ahl:"hockey other", khl:"hockey other", dehl:"hockey other", cehl:"hockey other", shl:"hockey other", snhl:"hockey other", euroleague:"basketball other", eurobasket:"basketball other", ipl:"cricket", cricket:"cricket", golf:"golf", pga:"golf", nascar:"motorsport", indycar:"motorsport" };
const ESPORT = L("cs2 cs dota2 dota lol val valorant hok mlbb sc2 r6siege codmw ow iem blasttv blast esl pubg rl apex fortnite");
const QPREFIX = { "NBA":"NBA","NFL":"NFL","MLB":"MLB","NHL":"NHL","WNBA":"WNBA","NCAAB":"college basketball","NCAAF":"college football","CFB":"college football","UFC":"MMA/boxing","F1":"F1","ATP":"tennis","WTA":"tennis","EPL":"soccer","MLS":"soccer","LoL":"esports","CS":"esports","CSGO":"esports","Dota 2":"esports","Valorant":"esports","Counter-Strike":"esports","Boxing":"MMA/boxing","IPL":"cricket","Cricket":"cricket","Formula One":"F1","Premier League":"soccer","Champions League":"soccer","La Liga":"soccer","Serie A":"soccer","Bundesliga":"soccer","Ligue 1":"soccer","Europa League":"soccer" };
const CRYPTO_I = /\b(bitcoin|btc|ethereum|eth|ether|solana|xrp|ripple|dogecoin|doge|bnb|cardano|hyperliquid|avax|avalanche|polygon|matic|shib|shiba|litecoin|ltc|chainlink|pepe|trx|aptos|arbitrum|uniswap|polkadot|ftx|usdt|usdc|tether|stablecoin|memecoin|crypto|cryptocurrency|cryptocurrencies|coinbase|binance|microstrategy|airdrop|fdv|token|nft|opensea|pump\.fun|blockchain|defi|altcoin|satoshi|halving|etf)\b/i;
const CRYPTO_CS = /\b(SOL|ADA|DOT|LINK|UNI|OP|ARB|APT|TON|NEAR|SUI|TRON|HYPE|LUNA)\b/;
const CRYPTO = { test: (x) => CRYPTO_I.test(x) || CRYPTO_CS.test(x) };
const COIN_PRICE_I = /\b(bitcoin|btc|ethereum|eth|solana|xrp|ripple|dogecoin|doge|bnb|cardano|hyperliquid|avax|shib|litecoin|matic|pepe|chainlink)\b/i;
const COIN_PRICE_CS = /\b(SOL|HYPE|SUI|LINK|TON|ADA)\b/;
const COIN_PRICE = { test: (x) => COIN_PRICE_I.test(x) || COIN_PRICE_CS.test(x) };
const FIN = /\b(s&p|spx|nasdaq|ndx|dow jones|dji|russell|rut|nikkei|dax|hang seng|hsi|ftse|ukx|nya|stock|shares|nvda|nvidia|tesla|tsla|apple|aapl|msft|microsoft|amzn|amazon|googl|google|meta|pltr|palantir|gold|silver|crude|oil|wti|brent|futures|treasury|yield|10-year|dollar index|dxy|ipo|market cap|largest company|earnings|beat quarterly)\b/i;
const ECON = /\b(fed|federal reserve|fomc|interest rates?|rate (cut|hike)|bps|basis points|cpi|inflation|pce|gdp|recession|unemployment|jobs report|nonfarm|payrolls|jobless claims|ecb|bank of england|boe|bank of japan|boj|debt ceiling|government shutdown|tariffs?|stimulus|powell|yellen|treasury secretary)\b/i;
const POL = /\b(election|elections|elected|president|presidential|presidency|senate|senator|governor|primary|primaries|nominee|nomination|nominate|parliament|prime minister|pm|chancellor|mayor|vote|votes|voting|ballot|referendum|electoral|congress|congressional|house of representatives|speaker|democrat|democrats|democratic|republican|republicans|gop|trump|biden|harris|kamala|vance|desantis|newsom|obama|pelosi|aoc|rfk|kennedy|cabinet|impeach|impeached|impeachment|supreme court|scotus|executive order|veto|indicted|indictment|pardon|approval rating|polls?|electoral college|macron|starmer|sunak|putin|zelensky|netanyahu|xi jinping|modi|erdogan|milei|lula|trudeau|carney|poilievre|merz|le pen|bolsonaro)\b/i;
const WORLD = /\b(war|ceasefire|invade|invasion|military|missile|strike|strikes|airstrike|nuclear|troops|nato|ukraine|russia|israel|hamas|hezbollah|gaza|iran|north korea|china|taiwan|venezuela|syria|houthi|yemen|sanctions|coup|assassinat\w*|un |united nations|annex|greenland|panama canal|hostages?)\b/i;
const WEATHER = /\b(temperature|°f|°c|weather|hurricane|tropical storm|named storm|snow|snowfall|rain|rainfall|precipitation|tornado|heat ?wave|earthquake|magnitude|wildfire|climate|hottest|coldest|arctic sea ice|global temperature|el ni[nñ]o|la ni[nñ]a|flood)\b/i;
const CULTURE = /\b(oscars?|academy awards?|grammys?|emmys?|golden globes?|box office|movie|film|album|song|billboard|spotify|netflix|youtube|tiktok|twitter|tweets?|post \d|x posts?|instagram|streams?|streamer|mrbeast|taylor swift|kanye|drake|beyonc[eé]|kardashian|celebrity|pregnant|married|divorce|rotten tomatoes|eurovision|super bowl halftime|time person of the year|person of the year|nobel|say ".*"|says ".*"|said ".*"|mention|mentions|announcers|#1 searched|google search|top search|wikipedia|reality|survivor|bachelor|big brother|love island|miss universe|chess|ballon d'or|game of the year|gta|video game|the game awards|met gala|pope|elon musk|musk|mr\.? beast|podcast|joe rogan|interview|speech)\b/i;
const TECH = /\b(openai|chatgpt|gpt-?\d|gemini|claude|anthropic|grok|xai|llm|ai model|artificial intelligence|agi|apple|iphone|spacex|starship|launch|tesla|robotaxi|neuralink|google|microsoft|nvidia|tiktok ban|deepseek|lmarena|benchmark)\b/i;

function sportsBetType(q, slug, outs){
  const s = q + " " + slug;
  if (/spread|by more than|by \d+(\.\d+)?\+? or more|\(-\d|handicap/i.test(s)) return "spread";
  if (/o\/u|over\/under|total-|combined|more or less than|\btotal (points|goals|runs|kills|maps|games|sets)|points scored|goals scored/i.test(s) || /^over/i.test(outs[0]||"")) return "total";
  if (/draw/i.test(s)) return "draw";
  if (/\b(win the|winner of the|to win the|champion|championship|mvp|award|trophy|make the playoffs|playoff|relegat|top \d|finish (in|ahead)|qualify|series winner|world series|super bowl|stanley cup|nba finals|title)\b/i.test(s) && !/\b(vs\.?|v\.)\b/i.test(q) && !/\d{4}-\d\d-\d\d/.test(slug.replace(/^(\w+)-\d{4}-\d\d-.*$/,""))) return "futures/awards";
  if (/game ?\d|map ?\d|1h|first half|set \d|round \d|quarter|inning|period/i.test(s) && /moneyline|winner|game\d|map/i.test(s)) return "moneyline (part of game)";
  if (/\b(vs\.?|v\.|beat|win on \d{4}|who will win|defeat)\b/i.test(q) || (outs.length===2 && !/^(yes|no)$/i.test(outs[0]))) return "moneyline";
  return "prop/other";
}

export function classify(question, slug, outcomes){
  const q = question || "", sl = (slug||"").toLowerCase(), outs = outcomes || [];
  const pre = sl.split("-")[0];
  const o0 = (outs[0]||"").toLowerCase();
  // 1. up-or-down short-interval markets
  if (o0 === "up" || /up or down/i.test(q)) {
    let iv = "daily";
    const m = sl.match(/-(5m|15m|30m|1h|4h)-/); if (m) iv = m[1];
    else if (/\d(:\d\d)?\s*(am|pm)\s*-\s*\d/i.test(q)) iv = "15m";
    else if (/\d(:\d\d)?\s*(am|pm) et\b/i.test(q)) iv = "1h";
    else if (/week/i.test(q)) iv = "weekly";
    if (COIN_PRICE.test(q) || COIN_PRICE_I.test(pre) || /^(sol|hype|sui|link|ton|ada)$/.test(pre)) return ["crypto up/down", iv];
    return ["stocks/index up/down", iv];
  }
  // 2. sports
  let league = null;
  if (ESPORT.has(pre)) league = "esports";
  else if (LEAGUE[pre]) league = LEAGUE[pre];
  else if (SOCCER.has(pre)) league = "soccer";
  else if (/^cr[a-z0-9]*$/.test(pre) && /\bvs\.?\b|\bwin\b/i.test(q) && pre !== "crypto") league = "cricket";
  else if (/^ru[a-z0-9]+$/.test(pre) && /win\?$/i.test(q) && pre !== "russia") league = "rugby";
  else if (/^bk[a-z]+$/.test(pre)) league = "basketball other";
  else { const m = q.match(/^([A-Za-z0-9 ]{2,20}):/); if (m && QPREFIX[m[1].trim()]) league = QPREFIX[m[1].trim()]; }
  if (league === "esports" || (!league && /^(Counter-Strike|Dota 2|LoL|League of Legends|Valorant|Honor of Kings|Mobile Legends|StarCraft|Rainbow Six|Call of Duty|Overwatch)\b/i.test(q))) return ["esports", sportsBetType(q, sl, outs)];
  if (!league && (/win on \d{4}-\d\d-\d\d|end in a draw|\bO\/U \d|^Spread:|\b1H Moneyline\b/i.test(q) || /^(over|favorite)/i.test(o0))) league = "sports other/unknown";
  if (!league && (/\bwin (gold|silver|bronze)\b|world athletics|the international 20\d\d|qualify from group|ballon d.or|\b(trail blazers|clippers|lakers|celtics|knicks|warriors)\b/i.test(q))) league = "sports other/unknown";
  if (!league && /\b(wnba|ncaa|ucl|uefa|nations league|nba|nfl|mlb|nhl|premier league|champions league|world cup|super bowl|stanley cup|world series|playoffs?|touchdowns?|quarterback|grand prix|grand slam|wimbledon|ufc|boxing|knockout|heisman|olympics?|gold medals?|medal|f1|formula 1|la liga|serie a|bundesliga|ligue 1|mvp|draft pick|no\. ?1 pick|tour de france|masters|pga|lpga|cricket|rugby|euro 202\d|copa am[eé]rica)\b/i.test(q)) league = "sports other/unknown";
  if (!league && /\bvs\.?\b/i.test(q) && outs.length === 2 && !/^(yes|no)$/i.test(o0) && !POL.test(q) && !CRYPTO.test(q)) league = "sports other/unknown";
  if (league) return ["sports: " + league, sportsBetType(q, sl, outs)];
  // 2b. mentions: what someone will say (before any topic rule, so the quoted word does not set the topic)
  if (/\bsay\b|\bsays\b|\bsaid\b/i.test(q) && /["\u201c\u201d\u2018\u2019']/.test(q)) return ["culture", "mentions & post counts"];
  if (/eurovision/i.test(q)) return ["culture", "entertainment/other"];
  // 3. crypto prices and other crypto
  if (COIN_PRICE.test(q) && /(\$\s?[\d,.]+k?|price|above|below|between|reach|hit|dip|ath|all[- ]time high|market cap|flip)/i.test(q)) {
    let sub = "other threshold";
    if (/between/i.test(q)) sub = "range bucket";
    else if (/multistrike|\b\d{1,2}(am|pm)\b.*et|at \d{1,2}(:\d\d)?\s*(am|pm)/i.test(sl + " " + q)) sub = "intraday strike";
    else if (/(above|below|greater than|less than|over|under)\s*\$/i.test(q) && /\bon\b/i.test(q)) sub = "close above/below on a date";
    else if (/reach|hit|dip|ath|all[- ]time high|by\b/i.test(q)) sub = "touch by a deadline";
    return ["crypto price", sub];
  }
  if (CRYPTO.test(q) || CRYPTO_I.test(pre)) return ["crypto other", ""];
  // 4. weather
  if (WEATHER.test(q) || pre === "highest") return ["weather/climate", /highest temperature|high temp/i.test(q) ? "daily city high" : "other"];
  // 5. economics and finance
  if (ECON.test(q)) return ["economics", /fed|federal reserve|fomc|interest rate|rate (cut|hike)|bps|basis points|ecb|bank of/i.test(q) ? "central bank rates" : "data/other"];
  if (FIN.test(q)) return ["stocks/finance", /earnings|beat quarterly|say .* earnings/i.test(q) ? "earnings" : "prices/other"];
  const AWARDS = /\b(oscars?|academy awards?|grammys?|emmys?|golden globes?|critics choice|sag awards?|independent spirit|golden lion|palme d'or|baftas?|tony awards?|nobel|person of the year|ballon d'or|game of the year|the game awards)\b/i;
  if (AWARDS.test(q)) return ["culture", "awards"];
  if (/\b(gross|opening weekend|box office|#\d (song|album|movie|show)|netflix|spotify|billboard|views on day 1)\b/i.test(q)) return ["culture", "entertainment/other"];
  if (/\bbank of [a-z]+\b.*\b(increase|decrease|cut|hike|rate)|\badd .* jobs\b/i.test(q)) return ["economics", "central bank rates"];
  if (/\b(dip to|pump to|zcash|aster|trading competition|public sale|tvl)\b/i.test(q)) return ["crypto other", ""];
  if (/\b(exchange rate|home value|mortgage|housing|gas price|egg prices?)\b/i.test(q)) return ["economics", "data/other"];
  // 6. culture (mentions, tweets, awards, entertainment) before politics, because "Will Trump say X" is a mention market
  if (/\bsay\b|\bsays\b|\bmention|\btweets?\b|\bpost \d|\bposts?\b/i.test(q)) return ["culture", "mentions & post counts"];
  // 7. politics and world
  if (POL.test(q)) return ["politics", /election|elected|primary|nominee|nomination|win .* (seat|state|district)|electoral|ballot|popular vote|runoff|caucus/i.test(q) ? "elections" : "government/other"];
  if (WORLD.test(q)) return ["world/geopolitics", ""];
  if (CULTURE.test(q)) return ["culture", /oscar|academy award|grammy|emmy|golden globe|award|nobel|person of the year|ballon/i.test(q) ? "awards" : "entertainment/other"];
  if (TECH.test(q)) return ["tech/AI", ""];
  if (/\b(beat|advance to|round of \d+|fantasy points|national championship|nfc|afc|conference|tournament|open|classic|grand prix|gp|constructor|make the cut|super bowl|championship|division|traded|transfer window|eliminated|win by|in round \d|worlds|world cup|ko|tko|win the \d{4}.*(league|cup|series|title))\b|^will [a-z .'-]+ win\?$/i.test(q)) return ["sports: sports other/unknown", sportsBetType(q, sl, outs)];
  return ["other", ""];
}

const SPORT_PREFIX = (pre) => ESPORT.has(pre) || !!LEAGUE[pre] || SOCCER.has(pre) || /^cr[a-z0-9]+$/.test(pre) && pre !== "crypto" || /^ru[a-z0-9]+$/.test(pre) && pre !== "russia" || /^bk[a-z]+$/.test(pre) || /^(ahl|khl|ufc|f1|lol|cs2|dota2|val|hok|mlbb|sc2|r6siege|codmw|rl|euroleague|cwbb|acn)$/.test(pre);
/** True when the slug's first token is a sports league prefix and the slug carries a YYYY-MM-DD date. */
export function isSportsSlug(slug) {
  const sl = String(slug || "").toLowerCase();
  return SPORT_PREFIX(sl.split("-")[0]) && /-\d{4}-\d{2}-\d{2}(-|$)/.test(sl);
}
