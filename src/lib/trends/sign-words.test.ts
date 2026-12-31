// earn11: the finder of a stated doubt or weakness, on made-up sentences and on wordings every report uses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { states } from "./sign-words.ts";

test("doubt: taken only when the company states it", () => {
  for (const s of [
    "These conditions raise substantial doubt about the Company's ability to continue as a going concern.",
    "raise substantial doubt about the Company's ability to continue as a going concern.",
    "The Company has concluded that there is substantial doubt about its ability to continue as a going concern within one year.",
    "management's conclusion that there is substantial doubt about our ability to continue as a going concern;",
    "Our auditor's report includes an explanatory paragraph expressing substantial doubt about our ability to continue as a going concern.",
    "• our ability to continue as a going concern, including the substantial doubt regarding such ability, if we are unable to obtain financing;",
    "Substantial doubt exists about our ability to continue as a going concern, which our plans have not alleviated.",
  ]) assert.equal(states("doubt", s), true, s);
  for (const s of [
    "If we cannot raise money, our auditor may express substantial doubt about our ability to continue as a going concern.",
    "Management evaluates whether there are conditions that raise substantial doubt about our ability to continue as a going concern.",
    "In August, Example Corporation disclosed that these conditions raise substantial doubt about its ability to continue as a going concern.",
    "The conditions that raised substantial doubt about our ability to continue as a going concern have been alleviated by the sale of shares.",
    "These conditions do not raise substantial doubt about our ability to continue as a going concern.",
    "There is no substantial doubt about our ability to continue as a going concern.",
    "", null, "We are a going concern.",
  ]) assert.equal(states("doubt", s), false, String(s));
});

test("weak controls: the auditor's standing words, risks and definitions are not taken", () => {
  for (const s of [
    "We have identified material weaknesses in our internal control over financial reporting and, if we fail to remediate them, we may misstate our results.",
    "Our disclosure controls were not effective because of the material weakness described below.",
    "The following material weakness has been identified and included in management's assessment.",
    "If we fail to remediate our existing material weakness, investors could lose confidence.",
    "We are taking steps to remediate the material weakness, which has not been remediated.",
  ]) assert.equal(states("weak", s), true, s);
  for (const s of [
    "Our audit included obtaining an understanding of internal control over financial reporting, assessing the risk that a material weakness exists, and testing its design.",
    "If we identify one or more material weaknesses, investors could lose confidence.",
    "A material weakness is a deficiency, or a combination of deficiencies, in internal control over financial reporting.",
    "The material weakness we identified in 2024 has been remediated.",
    "We previously identified a material weakness in our controls.",
    "We may identify material weaknesses in May 2027.",
    "Management did not identify any material weakness.",
    "Section 404 requires that management identify any material weaknesses in our controls.",
  ]) assert.equal(states("weak", s), false, s);
});
