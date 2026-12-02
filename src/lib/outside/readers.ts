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

/** Every outside reader, in the order their reads are shown: market-implied figures, other forecasters, official forecasts and models, then background. */
export const READERS: OutsideReader[] = [
  readCboe,
  readDeribit,
  readFedFutures,
  espnReader,
  predictItReader,
  smarketsReader,
  manifoldReader,
  readClevelandNowcast,
  readGdpNow,
  readBls,
  nwsReader,
  weatherCorrectedReader,
  weatherModelsReader,
  wikipediaPolls,
  readCryptoFunding,
  edgarSearch,
  hackerNews,
];
