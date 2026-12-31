// earn12: the two later finders, on made-up sentences and on wordings every report uses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { statesWeak } from "./sign-words2.ts";
import { statesDoubt } from "./sign-words3.ts";
import { statesWeakness } from "./sign-words4.ts";

const all = (f: (s: string) => boolean, want: boolean, xs: readonly string[]) => assert.deepEqual(xs.filter((s) => f(s) !== want), []);

test("weak controls: a stated weakness is taken", () => all(statesWeak, true, [
  "Because of the material weakness in internal control over financial reporting described below, management concluded that the controls were not effective.",
  "Notwithstanding this material weakness, management believes that the financial statements are fairly presented.",
  "Notwithstanding such material weaknesses, our officers have concluded that the statements present fairly our results.",
  "See Item 9A for a discussion of the related material weakness in internal control over financial reporting.",
  "We have identified a material weakness in our internal control over financial reporting, and if we fail to remediate it, we may misstate our results.",
  "In connection with the audit, we and our auditor identified material weaknesses in our controls.",
  "Our disclosure controls and procedures were not effective due to a material weakness.",
  "We did not maintain effective controls over revenue constituting a material weakness that management identified in our controls and concluded that a material weakness existed.",
  "If we fail to remediate the material weaknesses in our controls, investors could lose confidence.",
  "The material weakness will not be considered remediated until the controls operate for a sufficient period of time.",
  "Our remediation of the material weaknesses is ongoing.",
  "There were material weaknesses in our controls as of year end.",
  "We previously identified a material weakness, which has not been remediated.",
]));
test("weak controls: standing words, risks, rules, the past and none at all are not taken", () => all(statesWeak, false, [
  "Our audit included assessing the risk that a material weakness exists, and testing the design of internal control.",
  "Undetected material weaknesses in our internal control over financial reporting could lead to restatements.",
  "Material weaknesses in our internal control over financial reporting could cause us to misstate our results.",
  "If we identify a material weakness and are unable to remediate the material weakness, our stock could fall.",
  "A material weakness is a deficiency, or a combination of deficiencies, in internal control over financial reporting.",
  "We have in the past and may in the future identify material weaknesses in our controls.",
  "The material weakness was remediated as of December 31, 2025.",
  "Our remediation of the material weakness was completed in the third quarter.",
  "We identified a deficiency that did not constitute a material weakness.",
  "Management did not identify any material weaknesses.",
  "There were no material weaknesses in our controls.",
  "Example Corporation disclosed that it had identified a material weakness in its controls.",
  "We must disclose any material weaknesses identified by our management.",
  "", "Our controls are effective.",
]));
test("doubt: a stated doubt is taken", () => all(statesDoubt, true, [
  "These factors raise substantial doubt about our ability to continue as a going concern.",
  "The Company evaluated whether there are conditions that raise doubt, and has concluded that there is substantial doubt about its ability to continue as a going concern.",
  "This gives rise to substantial doubt about our ability to continue as a going concern.",
  "A failure to raise money could force us to stop, and as a result, there is substantial doubt about our ability to continue as a going concern.",
  "We have identified substantial doubt about our ability to continue as a going concern.",
  "Accordingly, substantial doubt about the Company's ability to continue as a going concern remains.",
  "Management's plans do not alleviate the conditions, and there is substantial doubt about our ability to continue as a going concern.",
  "As previously disclosed, there is substantial doubt about our ability to continue as a going concern.",
  "losses from operations that raise substantial doubt about its ability to continue as a going concern.",
  "• the substantial doubt about our ability to continue as a going concern;",
  "We do not have cash for a year, which raises substantial doubt about our ability to continue as a going concern.",
  `${"Our cash will not last a year from the day of this report, as told in the notes. ".repeat(4)}Therefore the Company has concluded that there is sub`,
]));
test("doubt: checks, rules, others, the past and sentences cut at the front are not taken", () => all(statesDoubt, false, [
  "raise substantial doubt about the Company's ability to continue as a going concern.",
  "that raise substantial doubt about its ability to continue as a going concern.",
  "considered in the aggregate, that raise substantial doubt about its ability to continue as a going concern",
  "conditions or events that raise substantial doubt about its ability to continue as a going concern",
  "Management evaluated whether there are conditions that raise substantial doubt about our ability to continue as a going concern.",
  "Management determined that there are no conditions or events that raise substantial doubt about our ability to continue as a going concern.",
  "The auditor previously expressed substantial doubt about our ability to continue as a going concern.",
  "The conditions that historically raised substantial doubt about our ability to continue as a going concern.",
  "Our actions have resulted in the alleviation of the substantial doubt about our ability to continue as a going concern.",
  "We believe our plans will alleviate the substantial doubt about our ability to continue as a going concern.",
  "Substantial doubt about an entity's ability to continue as a going concern exists when conditions indicate that it cannot pay.",
  "Our tenant Example has disclosed a substantial doubt about its ability to continue as a going concern.",
  "Two of our tenants each expressed substantial doubt over their respective abilities to continue as a going concern.",
  "These conditions could raise substantial doubt about our ability to continue as a going concern.",
  "Substantial doubt about our ability to continue as a going concern does not exist.",
  "", "We are a going concern.",
]));
test("weak controls, the last version: what ws2 lost and what it took from an earlier year", () => {
  all(statesWeakness, true, [
    "We have identified a material weakness in our internal control over financial reporting and may identify additional material weaknesses in the future.",
    "The Company did not maintain effective internal control over financial reporting because a material weakness existed as of that date.",
    "Our controls did not work at the assurance level due to a material weakness in internal control over financial reporting.",
    "Notwithstanding this material weakness, management believes that the financial statements are fairly presented.",
    "We previously identified a material weakness, which has not been remediated.",
    "If we fail to remediate our existing material weakness, investors could lose confidence.",
    "We have a material weakness in our controls over inventory.",
  ]);
  all(statesWeakness, false, [
    "In 2016, we identified a material weakness in our controls, which caused a restatement.",
    "We previously identified material weaknesses in our controls, and if we fail to maintain effective controls, we may not be able to report on time.",
    "The material weakness described in our Annual Report on Form 10-K resulted from a lack of staff.",
    "Notwithstanding the material weaknesses occurring earlier in the year, management believes that the statements are right.",
    "Material weaknesses in our internal control over financial reporting could cause us to misstate our results.",
    "Our audit included assessing the risk that a material weakness exists.",
    "We cannot provide any assurance that material weaknesses will not be identified in the future.",
    "We identified a deficiency that did not constitute a material weakness.",
    "We have identified a material weakness, which we subsequently remediated.",
    "", null as unknown as string,
  ]);
});
