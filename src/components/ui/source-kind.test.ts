import { test } from "node:test";
import assert from "node:assert/strict";
import { kindOf } from "./source-kind.ts";

test("market-derived readers are markets", () => {
  for (const id of ["deribit-options-btc", "deribit-dvol-eth", "cboe-vix", "fed-futures", "boe-ois", "predictit", "smarkets", "manifold", "espn-moneyline"]) assert.equal(kindOf(id), "market", id);
});

test("rating and forecast models are models", () => {
  for (const id of ["espn-predictor", "clubelo", "tennis-elo", "moneypuck", "open-meteo-ensemble", "open-meteo-corrected", "nws-forecast", "cleveland-nowcast-cpi", "gdpnow"]) assert.equal(kindOf(id), "model", id);
});

test("how-often-before figures are base rates", () => {
  for (const id of ["acis-climatology", "xtracker-base-rate", "usgs-quakes", "treasury-par-yield-10y", "freddie-mac-pmms-30y", "tsa-checkpoint"]) assert.equal(kindOf(id), "base rate", id);
});

test("everything else is background, including order-book context", () => {
  for (const id of ["polymarket-book", "polymarket-flow", "hn-stories", "sec-8k-filing", "wikipedia-polls", "", "something-new"]) assert.equal(kindOf(id), "background", id);
});
