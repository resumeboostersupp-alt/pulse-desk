import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acceptArticle,
  averageLatest,
  candidateLabels,
  cellText,
  endDate,
  firstTable,
  matchColumns,
  pollReads,
  pollSection,
  pollsApply,
  preclean,
  readPolls,
  share,
  tableGrid,
} from "./wikipedia-polls.ts";

// Trimmed from section "2026" of "Nationwide opinion polling for the 2028 Democratic Party presidential primaries".
const WIKITEXT = `== 2026 ==
{| class="wikitable sortable sticky-header mw-datatable" style="font-size:90%;text-align:center;"
|- valign="bottom" style="font-size:90%;"
! Poll source
! Date(s) administered
! Sample size{{efn|name="Key"|Key:<br />A – all adults<br />RV – registered voters}}
! Pete<br />Buttigieg
! Kamala<br />Harris
! Gavin<br />Newsom
! Alexandria<br />Ocasio-Cortez
!Jon Ossoff
! Other
|-
|rowspan="2"|[[Emerson College]]<ref>{{cite web|date=November 19, 2026|title=National Poll: Rubio Leads|url=https://example.org/a}}</ref>
|rowspan="2"|November 14–16, 2026
|rowspan="2"|499 (RV)
|6%
|6.1%
|8.4%
|12.1%
|{{Party shading/Democratic}} |'''16.5%'''
|21.3%{{efn|James Talarico with 1.1%, "Other" with 18.3%}}
|-
|13.8%
|15.5%
|11.3%
|15%
|{{Party shading/Democratic}} |'''17%'''
|2.7%
|-
| [[Echelon Insights]]<ref>{{cite web|date=November 17, 2026|title=November 2026 Verified Voter Omnibus|url=https://example.org/b}}</ref>
|November 12–16, 2026
|531 (LV)
|15%
|{{Party shading/Democratic}} |'''19%'''
|11%
|10%
|10%
|5%
|-
|[[Strength in Numbers (website)|Strength in Numbers]]/[[Verasight]]<ref>{{cite web|last=Morris|title=Poll: No clear leader
|date=November 19, 2026|website=Strength in Numbers}}</ref>
|November 11–13, 2026
|726 (A)
|15%
|{{Party shading/Democratic}} |'''18%'''
|10%
|17%
|12%
|5%
|-
|- style="background:lightyellow;"
| style="border-right-style:hidden; background:lightyellow;" |
| style="border-right-style:hidden; " |November 3, 2026
| colspan="6" | [[2026 United States elections]] held.
|-
|[[McLaughlin & Associates]]
|October 30 – November 5, 2026
|471 (LV)
|9%
|{{Party shading/Democratic}} |'''28%'''
|16%
|9%
|7%
|5%
|-
|[[Harvard CAPS]]/[[The Harris Poll|Harris]]
|September 26–28, 2026
| 2,200 (RV)
|11%
|{{party shading/Democratic}} | '''38%'''
|17%
|12%
|6%
|4%
|}
`;
const NOW = Date.parse("2026-12-01T20:00:00Z");
const LABELS = ["Gavin Newsom", "Kamala Harris", "Alexandria Ocasio-Cortez", "Jon Ossoff", "Pete Buttigieg", "Other"];
const QUESTION = {
  title: "Who will win the 2028 Democratic presidential nomination?",
  outcomes: LABELS.map((label) => ({ label, price: null })),
};

test("pollsApply needs a year, an election word or office, and candidate outcomes", () => {
  assert.equal(pollsApply(QUESTION), true);
  assert.equal(pollsApply({ title: "Will Newsom win the 2028 Democratic nomination?", outcomes: [{ label: "Yes", price: 0.3 }, { label: "No", price: 0.7 }] }), false);
  assert.equal(pollsApply({ title: "Who will win the Super Bowl in 2027?", outcomes: [{ label: "Chiefs", price: 0.2 }, { label: "Eagles", price: 0.2 }] }), false);
  assert.equal(pollsApply({ title: "Who will win the Democratic nomination?", outcomes: QUESTION.outcomes }), false);
});

test("candidateLabels drops yes/no/other", () => {
  assert.deepEqual(candidateLabels([{ label: "Other", price: null }, { label: "Yes", price: null }, { label: "JD Vance", price: null }]), ["JD Vance"]);
});

test("acceptArticle takes the primaries polling article for a nomination question", () => {
  assert.equal(acceptArticle("Nationwide opinion polling for the 2028 Democratic Party presidential primaries", QUESTION.title, "2028"), true);
});

test("acceptArticle rejects the wrong party, statewide pages, the general election, other years and non-polling pages", () => {
  assert.equal(acceptArticle("Nationwide opinion polling for the 2028 Republican Party presidential primaries", QUESTION.title, "2028"), false);
  assert.equal(acceptArticle("Statewide opinion polling for the 2028 Democratic Party presidential primaries", QUESTION.title, "2028"), false);
  assert.equal(acceptArticle("Nationwide opinion polling for the 2028 United States presidential election", QUESTION.title, "2028"), false);
  assert.equal(acceptArticle("Opinion polling for the 2024 Democratic Party presidential primaries", QUESTION.title, "2028"), false);
  assert.equal(acceptArticle("2028 Democratic Party presidential primaries", QUESTION.title, "2028"), false);
  assert.equal(acceptArticle("Opinion polling for the 2026 Brazilian general election", "Who will win the 2026 Colombian presidential election?", "2026"), false);
});

test("acceptArticle takes a general election article for a general election question", () => {
  assert.equal(acceptArticle("Opinion polling for the 2026 Brazilian general election", "Who will win the 2026 Brazil presidential election?", "2026"), true);
  assert.equal(acceptArticle("Nationwide opinion polling for the 2028 United States presidential election", "Who will win the 2028 US presidential election?", "2028"), true);
});

test("pollSection skips the chart and the aggregators' averages", () => {
  const s = [
    { index: "1", level: "2", line: "Graphical summary" },
    { index: "2", level: "2", line: "Polling aggregation" },
    { index: "3", level: "2", line: "2026" },
  ];
  assert.equal(pollSection(s), "3");
});

test("cellText, share and endDate read messy cells", () => {
  assert.equal(cellText("[[Strength in Numbers (website)|Strength in Numbers]]/[[Verasight]]"), "Strength in Numbers/Verasight");
  assert.equal(share("16.5%"), 16.5);
  assert.equal(share("<1%"), null);
  assert.equal(share("—"), null);
  assert.equal(endDate("November 14–16, 2026"), "2026-11-16");
  assert.equal(endDate("October 30 – November 5, 2026"), "2026-11-05");
  assert.equal(endDate("28 Nov – 2 Dec 2026"), "2026-12-02");
  assert.equal(endDate("Dec 30, 2025 – Jan 3, 2026"), "2026-01-03");
  assert.equal(endDate("14–16 November", "2026"), "2026-11-16");
  assert.equal(endDate("14–16 November"), null);
});

test("tableGrid carries row spans into the next row", () => {
  const grid = tableGrid(firstTable(preclean(WIKITEXT))!);
  assert.equal(grid[0].header, true);
  assert.equal(grid[0].cells[3], "Pete Buttigieg");
  assert.deepEqual(grid[2].cells.slice(0, 4), ["Emerson College", "November 14–16, 2026", "499 (RV)", "13.8%"]);
});

test("matchColumns matches whole names and surnames, refusing ambiguity", () => {
  const m = matchColumns(["Poll source", "Date", "Gavin Newsom", "Harris", "Jon Ossoff"], ["Gavin Newsom", "Kamala Harris", "Ossoff", "J. Smith"]);
  assert.deepEqual([...m.entries()], [["Gavin Newsom", 2], ["Kamala Harris", 3], ["Ossoff", 4]]);
  assert.equal(matchColumns(["Mark Kelly", "Laura Kelly"], ["Kelly"]).size, 0);
  assert.equal(matchColumns(["Gavin Newsom"], ["Kathleen Newsom"]).size, 0);
});

test("readPolls and averageLatest average the five newest polls in the last 60 days", () => {
  const r = readPolls(firstTable(preclean(WIKITEXT))!, LABELS, "2026")!;
  assert.deepEqual(new Set(r.matched), new Set(["Gavin Newsom", "Kamala Harris", "Alexandria Ocasio-Cortez", "Jon Ossoff", "Pete Buttigieg"]));
  assert.equal(r.polls.length, 5); // Emerson's second (closed-ended) row shares its date and is folded into the first
  const avg = averageLatest(r.polls, NOW)!;
  assert.equal(avg.count, 4); // Harvard CAPS (Sept 28) is outside the 60-day window
  assert.equal(avg.from, "2026-11-05");
  assert.equal(avg.to, "2026-11-16");
  const harris = avg.averages.find((a) => a.label === "Kamala Harris")!;
  assert.equal(harris.average, Math.round(((6.1 + 19 + 18 + 28) / 4) * 10) / 10);
  assert.equal(avg.averages[0].label, "Kamala Harris");
  const reads = pollReads(avg, "Nationwide opinion polling for the 2028 Democratic Party presidential primaries", NOW);
  assert.ok(reads.every((x) => x.chance === undefined && x.url.startsWith("https://en.wikipedia.org/wiki/")));
  assert.match(reads[0].detail, /not a chance of winning/);
  assert.equal(harris.average, 17.8); // (6.1 + 19 + 18 + 28) / 4 = 17.775, worked by hand
  assert.doesNotMatch(reads[0].detail, /table "/); // a year heading is not named
  const h2h = pollReads(avg, "Opinion polling for the 2028 United States presidential election", NOW, "JD Vance vs. Gavin Newsom");
  assert.match(h2h[0].detail, /table "JD Vance vs\. Gavin Newsom"/);
});

test("averageLatest refuses stale tables and too few polls", () => {
  const r = readPolls(firstTable(preclean(WIKITEXT))!, LABELS, "2026")!;
  assert.equal(averageLatest(r.polls, Date.parse("2027-03-01T00:00:00Z")), null);
  assert.equal(averageLatest(r.polls.slice(0, 2), NOW), null);
});

test("readPolls finds nothing to match in an unrelated table", () => {
  const r = readPolls(firstTable(preclean(WIKITEXT))!, ["Kansas City Chiefs", "Philadelphia Eagles"], "2026")!;
  assert.equal(r.matched.length, 0);
});

test("audit 2026-12-01: a question about one state does not take nationwide polls", () => {
  assert.equal(acceptArticle("Nationwide opinion polling for the 2028 Republican Party presidential primaries", "Who will win the 2028 Iowa Republican caucus?", "2028"), false);
  assert.equal(acceptArticle("Nationwide opinion polling for the 2028 United States presidential election", "Who will win the 2028 presidential election in Georgia?", "2028"), false);
  assert.equal(acceptArticle("Opinion polling for the 2028 United States presidential election in Georgia", "Who will win the 2028 presidential election in Georgia?", "2028"), true);
  assert.equal(acceptArticle("Opinion polling for the 2025 New York City mayoral election", "Who will win the 2025 New York City mayoral election?", "2025"), true);
  // Verifier 2026-12-01: the country Georgia's article is titled "Georgian"; the state guard must not refuse it.
  assert.equal(acceptArticle("Opinion polling for the 2028 Georgian parliamentary election", "Georgia parliamentary election 2028 winner", "2028"), true);
});
