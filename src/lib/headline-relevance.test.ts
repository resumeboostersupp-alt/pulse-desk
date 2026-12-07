import { test } from "node:test";
import assert from "node:assert/strict";
import { inList, nameForms, readHeadline, summarise, summaryWords } from "./headline-relevance.ts";

const rel = (t: string, s: string, n: string) => readHeadline(t, s, n).relevance;

test("the CRON screenshot: other companies' stories are not about Cronos", () => {
  const n = "Cronos Group Inc. Common Share";
  assert.equal(rel("Altria (MO) Stock: Is It a Better Buy Than Philip Morris?", "CRON", n), "unrelated");
  assert.equal(rel("Aura Biosciences Reports Third Quarter Results", "CRON", n), "unrelated");
  assert.equal(rel("Macmahon Holdings And 2 Other Penny Stocks To Watch", "CRON", n), "unrelated");
  assert.equal(rel("Cronos Group Reports Record Third Quarter Revenue", "CRON", n), "about");
  // Share-class words and "Group" are dropped from the listing name.
  assert.deepEqual(nameForms("CRON", n).names, ["Cronos"]);
});

test("a share offering reads bad; a recap of a past move reads neutral", () => {
  const r = readHeadline("Duos Technologies Group Announces Pricing of $40 Million Public Offering of Common Stock", "DUOT", "Duos Technologies Group, Inc.");
  assert.equal(r.relevance, "about");
  assert.equal(r.lean, "bad");
  assert.ok(r.drivers.includes("share offering -2"));
  const m = readHeadline("Missed Gray Media's Rally? Here Is What Holders Saw", "GTN", "Gray Media, Inc.");
  assert.equal(m.relevance, "about");
  assert.equal(m.lean, "neutral");
});

test("roundups, comparisons and lists only mention the company", () => {
  assert.equal(rel("Archer Aviation vs. Joby Aviation: Which Electric Aircraft Stock Is a Better Buy for 2027?", "JOBY", "Joby Aviation, Inc."), "mention");
  assert.equal(rel("Nuvation Bio And 2 Penny Stocks To Watch", "NUVB", "Nuvation Bio Inc."), "mention");
  assert.equal(rel("The Zacks Analyst Blog Highlights IonQ, Rigetti and Quantum Computing", "QUBT", "Quantum Computing Inc."), "mention");
  assert.equal(rel("Red Cat Sinks 9%, Unusual Machines Slides 7%, Ondas Drops 4%: Is the Pentagon Push a Threat?", "ONDS", "Ondas Holdings Inc."), "mention");
  // "Top 10 automaker" is not a list of stocks; a comma before the name is not a list either.
  assert.equal(rel("Factorial Signs Joint Development Agreement with Top 10 Global Automaker", "FAC", "Factorial Inc."), "about");
  assert.equal(rel("To clear debt, Trump Media borrows $450M against Bitcoin", "DJT", "Trump Media & Technology Group Corp."), "about");
  assert.equal(inList("Down 75%, "), false);
  assert.equal(inList("Oklo and NuScale Power Climb 6%, "), true);
});

test("look-alikes are not the company: another exchange's listing, the industry, a person", () => {
  assert.equal(rel("Sensirion (SWX:SENS) Stock Could Be 43% Above Fair Value", "SENS", "Senseonics Holdings, Inc."), "unrelated");
  assert.equal(rel("Nvidia and AMD Send Quantum Computing Stocks Higher With New Deal", "QUBT", "Quantum Computing Inc."), "unrelated");
  assert.equal(rel("Trump Diehards Lose $2.6 Billion On President's Ailing Stock", "DJT", "Trump Media & Technology Group Corp."), "unrelated");
  assert.equal(rel("Oil jumps as WTI tops $80", "WTI", "W&T Offshore, Inc."), "unrelated");
});

test("the forms a real headline uses still count", () => {
  assert.equal(rel("Fubo to Participate in December Investor Conferences", "FUBO", "FuboTV Inc."), "about");
  assert.equal(rel("NN, Inc. Announces Participation in the Upcoming Oppenheimer Winter Industrials Summit", "NNBR", "NN, Inc."), "about");
  assert.equal(rel("Solésence Regains Compliance with Nasdaq Minimum Bid Price Requirement", "SLSN", "Solesence, Inc."), "about");
  assert.equal(rel("One Stop: 3 Key Takeaways for Long-Term Investors", "OSS", "One Stop Systems, Inc."), "about");
  assert.equal(rel("NNE Stock Slumps Nearly 4% Overnight On Q4 Revenue Miss", "NNE", "Nano Nuclear Energy Inc."), "about");
  assert.equal(readHeadline("Solésence Regains Compliance with Nasdaq Minimum Bid Price Requirement", "SLSN", "Solesence, Inc.").lean, "good");
});

test("summary words", () => {
  const reads = [
    readHeadline("Altria Stock: Is It a Better Buy?", "CRON", "Cronos Group Inc."),
    readHeadline("Macmahon And 2 Other Penny Stocks To Watch", "CRON", "Cronos Group Inc."),
  ];
  assert.equal(summaryWords(summarise(reads), "Cronos"), "none about Cronos · 2 hidden (only mention it or don't name it)");
  const s = summarise([readHeadline("Cronos Group Reports Record Revenue", "CRON", "Cronos Group Inc.")]);
  assert.equal(s.about, 1);
  assert.equal(s.good, 1);
});
