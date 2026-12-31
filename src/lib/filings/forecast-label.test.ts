// earn7: the second version of the forecast label, on made-up sentences. How often it is right on real ones is in the lot's stored
// result (src/lib/trends/earn7-results.ts), not here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { forecastLabel } from "./forecast-label.ts";
import { guidanceClass } from "./guidance.ts";

test("the word must act on the company's own forecast of sales or profit", () => {
  const is = (s: string, w: string) => assert.equal(forecastLabel(s), w, s);
  is("Acme raises full-year revenue guidance to $5 billion.", "raised"); is("Full-year outlook raised", "raised"); is("We are raising the lower end of our earnings guidance.", "raised");
  is("Acme is reducing its revenue outlook to $1 billion.", "cut"); is("Acme withdraws full-year guidance", "cut"); is("Acme now expects sales at the low end of its previous guidance range.", "cut");
  is("We reaffirm our full-year guidance.", "kept"); is("We lowered our capital expenditure guidance.", "none"); is("Lower costs helped us to reach our guidance.", "none"); is("The Company may update or withdraw its outlook at any time.", "none"); is("Revenue rose 12%.", "none"); is("Our revenue exceeded guidance.", "none");
  assert.equal(guidanceClass("Lower costs helped us to reach our guidance.").cls, "CUT", "the old rule stays as it was: a running record keeps it");
});
