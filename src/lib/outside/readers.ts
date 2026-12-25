import type { OutsideReader } from "./types.ts";
import readCboe from "./cboe.ts";
import readDeribit from "./deribit.ts";
import readCryptoFunding from "./crypto-funding.ts";
import readBinance from "./binance.ts";
import readFedFutures from "./fed-futures.ts";
import readClevelandNowcast from "./cleveland-nowcast.ts";
import readGdpNow from "./gdpnow.ts";
import readBls from "./bls.ts";
import manifoldReader from "./manifold.ts";
import smarketsReader from "./smarkets.ts";
import predictItReader from "./predictit.ts";
import espnReader from "./espn.ts";
import nwsReader from "./nws.ts";
import weatherModelsReader from "./weather-models.ts";
import weatherCorrectedReader from "./weather-corrected.ts";
import wikipediaPolls from "./wikipedia-polls.ts";
import edgarSearch from "./edgar-search.ts";
import hackerNews from "./hackernews.ts";
import readDeribitOptions from "./deribit-options.ts";
import clubEloReader from "./clubelo.ts";
import tennisEloReader from "./tennis-elo.ts";
import hockeyModelReader from "./hockey-model.ts";
import readCentralBanks from "./central-banks.ts";
import readTreasuryYields from "./treasury-yields.ts";
import readMortgageRates from "./mortgage-rates.ts";
import readTsa from "./tsa.ts";
import usgsQuakesReader from "./usgs-quakes.ts";
import launchesReader from "./launches.ts";
import hurricanesReader from "./hurricanes.ts";
import aiLeaderboardReader from "./ai-leaderboard.ts";
import climatologyReader from "./climatology.ts";
import readPolymarketBook from "./polymarket-book.ts";
import readPolymarketFlow from "./polymarket-flow.ts";
import postCounterReader from "./post-counter.ts";
import boxOfficeReader from "./box-office.ts";
import chartsReader from "./charts.ts";
import appRanksReader from "./app-ranks.ts";
import nflLinesReader from "./nfl-lines.ts";
import basketballModelReader from "./basketball-model.ts";
import baseballModelReader from "./baseball-model.ts";
import motorsportReader from "./motorsport.ts";
import mmaReader from "./mma.ts";
import readOisCurves from "./ois-curves.ts";
import readWorldData from "./world-data.ts";
import readReleaseCalendar from "./release-calendar.ts";
import readEarningsCalendar from "./earnings-calendar.ts";
import readPerps from "./perps.ts";
import readEtfFlows from "./etf-flows.ts";
import readCryptoSentiment from "./crypto-sentiment.ts";
import readModelUsage from "./model-usage.ts";
import readAiReleases from "./ai-releases.ts";
import rottenTomatoesReader from "./rotten-tomatoes.ts";
import gasPricesReader from "./gas-prices.ts";
import netflixTop10Reader from "./netflix-top10.ts";
import cdcCountsReader from "./cdc-counts.ts";
import joblessClaimsReader from "./jobless-claims.ts";
import steamChartsReader from "./steam-charts.ts";
import readOtherVenues from "./other-venues.ts";
import readPolls from "./polls-api.ts";
import readNyNowcast from "./nowcast-ny.ts";
import soccerOddsReader from "./soccer-odds.ts";
import bookmakerLinesReader from "./bookmaker-lines.ts";
import collegeHoopsReader from "./college-hoops.ts";
import theOddsApiReader from "./the-odds-api.ts";
import readAlphaVantageEarnings from "./alpha-vantage.ts";
import readCoinGecko from "./coingecko.ts";
import eiaEnergyReader from "./eia-energy.ts";
import beaReleasesReader from "./bea-releases.ts";
import congressBillsReader from "./congress-bills.ts";
import senateVotesReader from "./senate-votes.ts";
import houseVotesReader from "./house-votes.ts";
import fecTotalsReader from "./fec-totals.ts";
import govinfoReader from "../govinfo.server.ts";
import { blsDatesReader, mptReader, nbmTextReader, nhsnReader } from "./sources3-readers.ts";
import { cflmiReader, rocketLaunchReader } from "./src1-readers.ts";
import { mosReader } from "./src2-readers.ts";

/** Every outside reader, in the order their reads are shown: market-implied figures, other forecasters, official forecasts and models, then background. */
export const READERS: OutsideReader[] = [
  readCboe,
  readDeribitOptions,
  readDeribit,
  readFedFutures,
  mptReader,
  espnReader,
  theOddsApiReader,
  readOtherVenues,
  soccerOddsReader,
  bookmakerLinesReader,
  clubEloReader,
  tennisEloReader,
  hockeyModelReader,
  predictItReader,
  smarketsReader,
  manifoldReader,
  readClevelandNowcast,
  readGdpNow,
  beaReleasesReader,
  readNyNowcast,
  collegeHoopsReader,
  readBls,
  blsDatesReader,
  cflmiReader,
  readCentralBanks,
  readTreasuryYields,
  eiaEnergyReader,
  readMortgageRates,
  readTsa,
  nwsReader,
  weatherCorrectedReader,
  weatherModelsReader,
  nbmTextReader,
  mosReader,
  climatologyReader,
  usgsQuakesReader,
  hurricanesReader,
  launchesReader,
  rocketLaunchReader,
  aiLeaderboardReader,
  wikipediaPolls,
  fecTotalsReader,
  readCryptoFunding,
  readBinance,
  readCoinGecko,
  postCounterReader,
  boxOfficeReader,
  chartsReader,
  appRanksReader,
  nflLinesReader,
  basketballModelReader,
  baseballModelReader,
  motorsportReader,
  mmaReader,
  readOisCurves,
  readWorldData,
  readReleaseCalendar,
  congressBillsReader,
  senateVotesReader,
  houseVotesReader,
  govinfoReader,
  readEarningsCalendar,
  readAlphaVantageEarnings,
  readPolymarketBook,
  readPolymarketFlow,
  edgarSearch,
  readPerps,
  readEtfFlows,
  readCryptoSentiment,
  readModelUsage,
  readAiReleases,
  rottenTomatoesReader,
  gasPricesReader,
  netflixTop10Reader,
  cdcCountsReader,
  nhsnReader,
  joblessClaimsReader,
  steamChartsReader,
  readPolls,
  hackerNews,
];
