import type { OutsideReader } from "./types.ts";
import readCboe from "./cboe.ts";
import readDeribit from "./deribit.ts";
import readCryptoFunding from "./crypto-funding.ts";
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

/** Every outside reader, in the order their reads are shown: market-implied figures, other forecasters, official forecasts and models, then background. */
export const READERS: OutsideReader[] = [
  readCboe,
  readDeribitOptions,
  readDeribit,
  readFedFutures,
  espnReader,
  clubEloReader,
  tennisEloReader,
  hockeyModelReader,
  predictItReader,
  smarketsReader,
  manifoldReader,
  readClevelandNowcast,
  readGdpNow,
  readBls,
  readCentralBanks,
  readTreasuryYields,
  readMortgageRates,
  readTsa,
  nwsReader,
  weatherCorrectedReader,
  weatherModelsReader,
  climatologyReader,
  usgsQuakesReader,
  hurricanesReader,
  launchesReader,
  aiLeaderboardReader,
  wikipediaPolls,
  readCryptoFunding,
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
  readEarningsCalendar,
  readPolymarketBook,
  readPolymarketFlow,
  edgarSearch,
  hackerNews,
];
