// A quick first look, before any outside reader is asked: which readers could possibly say something about this
// question. Each reader already checks the question itself before it reads anything, but some read their source
// first (a whole market feed, a fixture list) and all of them cost a promise, a timer and a slot in the run. Here
// each reader that can be is given one cheap test on the question's words: the test is a necessary condition taken
// from that reader's own matching code, so a question that fails it is one the reader would have answered with
// nothing. A reader with no entry here is always asked.
//
// The proof that nothing a reader answers is filtered out is outside-prefilter.test.ts: it runs every reader's own
// test file, records every question a reader (or the check that reader starts with) accepted there, and requires
// each one to pass this table. A reader whose tests give no such question has no entry.

import type { OutsideQuestion, OutsideReader } from "./outside/types.ts";
import readCboe from "./outside/cboe.ts";
import readDeribit from "./outside/deribit.ts";
import readDeribitOptions from "./outside/deribit-options.ts";
import readCryptoFunding from "./outside/crypto-funding.ts";
import readBinance from "./outside/binance.ts";
import readFedFutures from "./outside/fed-futures.ts";
import readClevelandNowcast from "./outside/cleveland-nowcast.ts";
import readGdpNow from "./outside/gdpnow.ts";
import readOtherVenues from "./outside/other-venues.ts";
import readPolls from "./outside/polls-api.ts";
import readNyNowcast from "./outside/nowcast-ny.ts";
import readPerps from "./outside/perps.ts";
import readCryptoSentiment from "./outside/crypto-sentiment.ts";
import readModelUsage from "./outside/model-usage.ts";
import readAiReleases from "./outside/ai-releases.ts";
import rottenTomatoesReader from "./outside/rotten-tomatoes.ts";
import gasPricesReader from "./outside/gas-prices.ts";
import netflixTop10Reader from "./outside/netflix-top10.ts";
import cdcCountsReader from "./outside/cdc-counts.ts";
import joblessClaimsReader from "./outside/jobless-claims.ts";
import steamChartsReader from "./outside/steam-charts.ts";
import soccerOddsReader from "./outside/soccer-odds.ts";
import bookmakerLinesReader from "./outside/bookmaker-lines.ts";
import collegeHoopsReader from "./outside/college-hoops.ts";
import theOddsApiReader from "./outside/the-odds-api.ts";
import readAlphaVantageEarnings from "./outside/alpha-vantage.ts";
import readCoinGecko from "./outside/coingecko.ts";
import eiaEnergyReader from "./outside/eia-energy.ts";
import beaReleasesReader from "./outside/bea-releases.ts";
import congressBillsReader, { ACT_WORDS } from "./outside/congress-bills.ts";
import fecTotalsReader from "./outside/fec-totals.ts";
import readBls from "./outside/bls.ts";
import smarketsReader from "./outside/smarkets.ts";
import espnReader from "./outside/espn.ts";
import nwsReader from "./outside/nws.ts";
import weatherModelsReader from "./outside/weather-models.ts";
import weatherCorrectedReader from "./outside/weather-corrected.ts";
import climatologyReader from "./outside/climatology.ts";
import wikipediaPolls from "./outside/wikipedia-polls.ts";
import hackerNews from "./outside/hackernews.ts";
import clubEloReader from "./outside/clubelo.ts";
import tennisEloReader from "./outside/tennis-elo.ts";
import hockeyModelReader from "./outside/hockey-model.ts";
import readCentralBanks from "./outside/central-banks.ts";
import readTreasuryYields from "./outside/treasury-yields.ts";
import readMortgageRates from "./outside/mortgage-rates.ts";
import readTsa from "./outside/tsa.ts";
import usgsQuakesReader from "./outside/usgs-quakes.ts";
import launchesReader from "./outside/launches.ts";
import hurricanesReader from "./outside/hurricanes.ts";
import aiLeaderboardReader from "./outside/ai-leaderboard.ts";
import readPolymarketBook from "./outside/polymarket-book.ts";
import readPolymarketFlow from "./outside/polymarket-flow.ts";

type Words = { title: string; category: string; rules: string; venue: string };
export type Prefilter = { /** The reader's file in src/lib/outside, for the proof. */ file: string; reader: OutsideReader; /** True when the reader could say something. */ test: (w: Words) => boolean; /** Where the condition comes from. */ from: string };

const COIN = /\b(bitcoin|btc|ethereum|ether|eth)\b/i;
const TEMP = /\b(highest|high|maximum|max|lowest|low|minimum|min)\s+temp/i;

/** Reader → the cheapest test that every question it answers passes. */
export const PREFILTERS: Prefilter[] = [
  { file: "the-odds-api.ts", reader: theOddsApiReader, test: (w) => /sport|soccer|football|basketball|baseball|hockey/i.test(w.category), from: "theOddsApiReader: CATEGORY_RE on the category" },
  { file: "alpha-vantage.ts", reader: readAlphaVantageEarnings, test: (w) => /\b(earnings|eps|quarterly results)\b/i.test(w.title), from: "matchEarnings (earnings-calendar.ts)" },
  { file: "coingecko.ts", reader: readCoinGecko, test: (w) => /\b(dominance|market ?cap\w*|mcap|fdv|fully[- ]diluted|flip\w*|flippening|overtake\w*|ranks?|ranked|ranking|top \d+)\b|#\s?\d/i.test(w.title), from: "matchCapQuestion" },
  { file: "eia-energy.ts", reader: eiaEnergyReader, test: (w) => /\bgas(?:oline)?\b|\bdiesel\b|\bwti\b|\bwest texas\b|\bcrude\b|\boil\b|\bbrent\b|\bhenry hub\b/i.test(w.title), from: "matchEiaQuestion" },
  { file: "bea-releases.ts", reader: beaReleasesReader, test: (w) => /\bgdp\b|gross domestic product|\bpce\b|personal consumption expenditure/i.test(w.title), from: "matchBeaQuestion" },
  { file: "congress-bills.ts", reader: congressBillsReader, test: (w) => ACT_WORDS.test(w.title), from: "matchBillQuestion" },
  { file: "fec-totals.ts", reader: fecTotalsReader, test: (w) => /\b20[2-4]\d\b/.test(w.title) && (/senat|house|congress|district|presiden|white house/i.test(w.title) || /\b[A-Z]{2}-(?:\d{1,2}|AL)\b/.test(w.title)), from: "matchRace" },
  { file: "perps.ts", reader: readPerps, test: (w) => /\b(solana|sol|xrp|dogecoin|doge|hyperliquid|hype|zcash|zec|bnb|cardano|ada|litecoin|ltc|chainlink|avax|bitcoin cash|bch)\b/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchPerpCoin: every question it accepts has this in its title, rules or category" },
  { file: "crypto-sentiment.ts", reader: readCryptoSentiment, test: (w) => /fear\s*(and|&|\/)\s*greed/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchFngQuestion: every question it accepts has this in its title, rules or category" },
  { file: "model-usage.ts", reader: readModelUsage, test: (w) => /openrouter/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchUsageQuestion: every question it accepts has this in its title, rules or category" },
  { file: "ai-releases.ts", reader: readAiReleases, test: (w) => /releas/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchReleaseQuestion: every question it accepts has this in its title, rules or category" },
  { file: "rotten-tomatoes.ts", reader: rottenTomatoesReader, test: (w) => /rotten tomatoes|tomatometer|popcornmeter/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchRtQuestion: every question it accepts has this in its title, rules or category" },
  { file: "gas-prices.ts", reader: gasPricesReader, test: (w) => /gas/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchGasQuestion: every question it accepts has this in its title, rules or category" },
  { file: "netflix-top10.ts", reader: netflixTop10Reader, test: (w) => /netflix/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchNetflixQuestion: every question it accepts has this in its title, rules or category" },
  { file: "cdc-counts.ts", reader: cdcCountsReader, test: (w) => /measles|whooping cough|pertussis|mpox|monkeypox/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchCdcQuestion: every question it accepts has this in its title, rules or category" },
  { file: "jobless-claims.ts", reader: joblessClaimsReader, test: (w) => /jobless claims|initial (?:jobless |unemployment )?claims|unemployment claims/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchClaimsQuestion: every question it accepts has this in its title, rules or category" },
  { file: "steam-charts.ts", reader: steamChartsReader, test: (w) => /concurrent|simultaneous|peak|player|ccu|playing/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchSteamQuestion: every question it accepts has this in its title, rules or category" },
  { file: "soccer-odds.ts", reader: soccerOddsReader, test: (w) => /\s(?:vs\.?|v\.?|at|@)\s/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "mightApply: every question it accepts has this in its title, rules or category" },
  { file: "bookmaker-lines.ts", reader: bookmakerLinesReader, test: (w) => /\s(?:vs\.?|v\.?|at|@)\s/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchTwoWay: every question it accepts has this in its title, rules or category" },
  { file: "college-hoops.ts", reader: collegeHoopsReader, test: (w) => /\s(?:vs\.?|v\.?|at|@)\s/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "matchHoops: every question it accepts has this in its title, rules or category" },
  { file: "other-venues.ts", reader: readOtherVenues, test: (w) => /\s(vs\.?|v\.?|at|@)\s|premier league|\bepl\b|champions league|\bucl\b|super bowl|\bnfl\b|\bnba\b|\b(fed|fomc|federal reserve)\b/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "round four reviewer: every question the reader's own tests accept has this in its title, rules or category" },
  { file: "polls-api.ts", reader: readPolls, test: (w) => /approval|generic (congressional )?ballot|nominee|nomination|primary|senate|governor|gubernatorial/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "round four reviewer: every question the reader's own tests accept has this in its title, rules or category" },
  { file: "nowcast-ny.ts", reader: readNyNowcast, test: (w) => /\bgdp\b|gross domestic product/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "round four reviewer: every question the reader's own tests accept has this in its title, rules or category" },
  { file: "cboe.ts", reader: readCboe, test: (w) => /\bs\s*&\s*p|\bspx\b|\bsp500\b|\bnasdaq[- ]?100\b|\bndx\b/i.test(w.title), from: "matchIndex: the title names the S&P 500 or the Nasdaq-100" },
  { file: "deribit-options.ts", reader: readDeribitOptions, test: (w) => COIN.test(w.title), from: "shapeQuestion → matchCoin: the title names bitcoin or ether" },
  { file: "deribit.ts", reader: readDeribit, test: (w) => COIN.test(w.title), from: "matchCoin: the title names bitcoin or ether" },
  { file: "crypto-funding.ts", reader: readCryptoFunding, test: (w) => COIN.test(w.title), from: "matchCoin (deribit.ts): the title names bitcoin or ether" },
  { file: "binance.ts", reader: readBinance, test: (w) => /binance/i.test(w.rules), from: "matchBinancePair: the rules name Binance" },
  { file: "fed-futures.ts", reader: readFedFutures, test: (w) => /\b(hikes?|cuts?|raises?|lowers?|decision|bps|basis points?|rates?|hold|unchanged|pause)\b/i.test(w.title), from: "isFedDecisionQuestion: the title has a rate-decision word (DECISION_RE)" },
  { file: "espn.ts", reader: espnReader, test: (w) => /sport/i.test(w.category), from: "espnReader: the category is sports" },
  { file: "clubelo.ts", reader: clubEloReader, test: (w) => /sport|soccer|football/i.test(w.category), from: "mightApply: the category is sports, soccer or football" },
  { file: "tennis-elo.ts", reader: tennisEloReader, test: (w) => /\btennis\b|\bATP\b|\bWTA\b|\bITF\b/i.test(`${w.title}\n${w.rules}\n${w.category}`), from: "isSinglesMatch: tennis, ATP, WTA or ITF in the title, rules or category" },
  { file: "hockey-model.ts", reader: hockeyModelReader, test: (w) => /sport|hockey|nhl/i.test(w.category), from: "hockeyModelReader: the category is sports, hockey or NHL" },
  { file: "smarkets.ts", reader: smarketsReader, test: (w) => /politic|election|government|geopolit/i.test(w.category) || /\b(election|elected|nominee|nomination|prime minister|president|presidential|senate|parliament|chancellor|party leader|referendum|impeach\w*|resign\w*)\b/i.test(w.title), from: "isPolitics, word for word" },
  { file: "cleveland-nowcast.ts", reader: readClevelandNowcast, test: (w) => /\bpce\b|personal consumption|\bcpi(-u)?\b|consumer price|\binflation\b/i.test(w.title), from: "matchCpiQuestion: the title names CPI, PCE or inflation" },
  { file: "gdpnow.ts", reader: readGdpNow, test: (w) => /\bgdp\b|gross domestic product/i.test(w.title), from: "matchGdpQuestion: the title names GDP" },
  { file: "bls.ts", reader: readBls, test: (w) => /\bcpi(-u)?\b|consumer price index|\binflation\b|\bunemployment rate\b|\bjobless rate\b|payrolls?\b|\bjobs report\b|\bjobs added\b|\bnfp\b/i.test(w.title), from: "matchBlsQuestion: the title names CPI, inflation, the jobless rate or payrolls" },
  { file: "central-banks.ts", reader: readCentralBanks, test: (w) => /\bbank of canada\b|\bboc\b|\becb\b|\beuropean central bank\b|\bbank of england\b|\bboe\b/i.test(w.title), from: "matchBank: the title names one of the three banks (BANK_RE)" },
  { file: "treasury-yields.ts", reader: readTreasuryYields, test: (w) => /\byields?\b/i.test(w.title), from: "matchYield: the title says yield" },
  { file: "mortgage-rates.ts", reader: readMortgageRates, test: (w) => /\bmortgage\b/i.test(w.title), from: "matchMortgage: the title says mortgage" },
  { file: "tsa.ts", reader: readTsa, test: (w) => /\btsa\b/i.test(w.title), from: "matchTsa: the title says TSA" },
  { file: "nws.ts", reader: nwsReader, test: (w) => TEMP.test(w.title), from: "matchTempQuestion: the title asks a high or low temperature" },
  { file: "weather-corrected.ts", reader: weatherCorrectedReader, test: (w) => TEMP.test(w.title), from: "matchTempQuestion (nws.ts)" },
  { file: "weather-models.ts", reader: weatherModelsReader, test: (w) => TEMP.test(w.title), from: "matchTempQuestion (nws.ts)" },
  { file: "climatology.ts", reader: climatologyReader, test: (w) => TEMP.test(w.title), from: "matchTempQuestion (nws.ts)" },
  { file: "usgs-quakes.ts", reader: usgsQuakesReader, test: (w) => /\b(earthquakes?|megaquakes?|quakes?)\b/i.test(w.title), from: "matchQuakeQuestion: the title says earthquake" },
  { file: "hurricanes.ts", reader: hurricanesReader, test: (w) => /\bhurricanes?\b|\btropical storms?\b|\bnamed storms?\b|\btropical cyclones?\b|\bsubtropical storms?\b/i.test(w.title), from: "matchStormQuestion: the title names a hurricane or storm" },
  { file: "launches.ts", reader: launchesReader, test: (w) => /\blaunch|\blift ?off\b|\bflights?\b|\bfly\b|\bflies\b/i.test(w.title), from: "matchLaunchQuestion: the title says launch, lift-off, flight or fly" },
  { file: "ai-leaderboard.ts", reader: aiLeaderboardReader, test: (w) => /\bai\b|\bmodel\b|\blab\b|\barena\b/i.test(w.title), from: "matchArenaQuestion: the title says AI, model, lab or arena" },
  { file: "wikipedia-polls.ts", reader: wikipediaPolls, test: (w) => /\b20[2-4]\d\b/.test(w.title) && /\b(election|elections|primary|primaries|nomination|nominee|caucus(?:es)?|president|presidential|governor|gubernatorial|senate|senator|mayor|mayoral|prime minister|chancellor|parliament|parliamentary)\b/i.test(w.title), from: "pollsApply: a year and an election or office word in the title" },
  { file: "hackernews.ts", reader: hackerNews, test: (w) => /\b(tech|technology|science\s*(&|and)\s*tech\w*|ai|artificial intelligence|companies|company|business)\b/i.test(w.category), from: "hnApplies: a technology or business category (CATEGORY)" },
  { file: "polymarket-book.ts", reader: readPolymarketBook, test: (w) => w.venue === "polymarket", from: "readPolymarketBook: Polymarket questions only" },
  { file: "polymarket-flow.ts", reader: readPolymarketFlow, test: (w) => w.venue === "polymarket", from: "readPolymarketFlow: Polymarket questions only" },
];

const BY_READER = new Map<OutsideReader, Prefilter>(PREFILTERS.map((p) => [p.reader, p]));

function words(q: Partial<OutsideQuestion> | null | undefined): Words {
  const s = (x: unknown) => (typeof x === "string" ? x : "");
  return { title: s(q?.title), category: s(q?.category), rules: s(q?.rules), venue: s(q?.venue) };
}

/** Whether a reader could say anything about this question. True for any reader with no entry, and whenever the test itself fails. */
export function mayAnswer(reader: OutsideReader, question: Partial<OutsideQuestion> | null | undefined): boolean {
  const entry = BY_READER.get(reader);
  if (!entry) return true;
  try {
    return entry.test(words(question));
  } catch {
    return true;
  }
}

/** The readers worth asking about one question, in their own order. */
export function readersFor<R extends OutsideReader>(readers: readonly R[], question: Partial<OutsideQuestion> | null | undefined): R[] {
  return readers.filter((r) => mayAnswer(r, question));
}
