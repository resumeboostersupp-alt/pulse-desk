// earn13: which tie a sentence states between a company and another one it names. All sentences here are made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { tieWith } from "./name-ties.ts";

const CASES: ReadonlyArray<readonly [name: string, tie: string | null, turn: string | null, sentence: string]> = [
  ["Walmart", "customer", null, "Walmart Inc. accounted for 24% of our net sales in fiscal 2026."],
  ["Walmart", "customer", null, "Our largest customers, including Walmart, Costco and Kroger, may change their buying terms."],
  ["Apple", "customer", null, "Net sales to Apple represented 31% of our total revenue for the year."],
  ["Walgreens", "customer", null, "Our largest tenant, Walgreens, accounted for 6% of our rental revenue."],
  ["Boeing", "customer", "worse", "Sales to Boeing decreased by $14 million because of lower production rates."],
  ["Ford", "customer", "better", "Revenues from Ford increased 18% as new vehicle programs were launched."],
  ["Chevron", "customer", "worse", "The decrease in revenue was due to lower gas gathering volumes from Chevron."],
  ["Home Depot", "customer", null, "We sell our products to Home Depot, Lowe's and other retailers."],
  ["Amazon", "supplier", null, "We rely on Amazon Web Services to host our platform."],
  ["Taiwan Semiconductor", "supplier", null, "We depend on Taiwan Semiconductor Manufacturing Company to make all of our chips."],
  ["Intel", "supplier", null, "We purchase processors for our servers from Intel Corporation and one other company."],
  ["Lonza", "supplier", null, "Our product is manufactured by Lonza under a long-term agreement."],
  ["Cardinal Health", "supplier", "worse", "Our supplier, Cardinal Health, terminated the supply contract in March 2026."],
  ["Pfizer", "partner", "better", "In May 2026 we entered into a collaboration agreement with Pfizer to develop two new vaccines."],
  ["Merck", "partner", "worse", "In June 2026 our collaboration with Merck was terminated."],
  ["Novartis", "partner", null, "Under the license agreement with Novartis, we receive royalties on net sales."],
  ["Shell", "partner", null, "We own the terminal through a joint venture with Shell."],
  ["Google", "rival", null, "We compete with Google, Microsoft and many smaller companies."],
  ["Medtronic", "rival", null, "Our primary competitors include Medtronic, Abbott and Boston Scientific."],
  ["AbbVie", "rival", null, "Other companies are developing similar drugs, such as AbbVie and Amgen."],
  ["Adobe", "rival", null, "Adobe is our main competitor in this market."],
  ["Lockheed Martin", "customer", "better", "In August 2026 we were awarded a new contract to deliver parts to Lockheed Martin."],
  ["McKesson", "customer", null, "Three wholesalers, McKesson, Cencora and Cardinal Health, accounted for 92% of our gross product revenue."],
  ["Verizon", "customer", "worse", "The decline was driven by lower orders from Verizon and other carriers."],
  ["Meta Platforms", "customer", null, "We lease two data centers to Meta Platforms under leases that end in 2034."],
  ["Target", "customer", null, "Our products are sold to retailers such as Target Corporation and Best Buy."],
  ["Nvidia", "supplier", null, "We buy most of the graphics processors in our data centers from Nvidia."],
  ["Microsoft", "supplier", null, "Our service is hosted on Microsoft Azure."],
  ["Corning", "supplier", null, "Corning is our only supplier of the glass we use."],
  ["Thermo Fisher Scientific", "supplier", null, "We obtain key raw materials from a small number of vendors, including Thermo Fisher Scientific."],
  ["Eli Lilly", "partner", null, "Eli Lilly and Company, our collaboration partner, pays half of the costs of the trial."],
  ["Exelixis", "partner", null, "We granted an exclusive license to Exelixis for the use of our antibody."],
  ["Toyota", "partner", "better", "In 2026 we signed a joint development agreement and formed a partnership with Toyota."],
  ["Gilead Sciences", "partner", null, "We received an upfront payment from Gilead Sciences in 2025."],
  ["ExxonMobil", "partner", null, "ExxonMobil operates the field, in which we hold a 30% interest through a joint venture with ExxonMobil."],
  ["Snowflake", "rival", null, "We face competition from large cloud companies, including Snowflake, and from many start-ups."],
  ["Lowe's", "rival", null, "Competitors in this market include Home Depot, Lowe's and Menards."],
  ["Salesforce", "rival", null, "Salesforce competes with us in several markets."],
  // none of the four
  ["BlackRock", null, null, "BlackRock beneficially owned 8.1% of our shares at the end of the year."],
  ["Moody's", null, null, "In June 2026 our credit rating was raised by Moody's."],
  ["Wells Fargo", null, null, "We lease our head office from a fund managed by a trustee, Wells Fargo."],
  ["Nike", null, null, "Fashion changes quickly, as the case of Nike shows."],
  ["JPMorgan Chase", null, null, "We entered into a credit agreement with JPMorgan Chase Bank, N.A., as administrative agent."],
  ["Goldman Sachs", null, null, "Mr. Smith worked at Goldman Sachs before he joined our company."],
  ["Oracle", null, null, "Ms. Jones served as vice president of Oracle, where she led partnerships with customers."],
  ["Broadcom", null, null, "In 2026 we completed the merger with Broadcom, and our customers became customers of the combined company."],
  ["Samsung", null, null, "On May 4, 2026 we filed a complaint against Samsung for patent infringement in a court in Texas."],
  ["FedEx", null, null, "The growth is due to certain of the USPS' largest customers, including FedEx."],
  ["Morgan Stanley", null, null, "We may sell shares through Morgan Stanley as sales agent."],
  ["Tesla", null, null, "The price of lithium rose after Tesla spoke about its plans."],
  ["Comcast", "customer", null, "For the year ended June 30, 2026, two customers, Comcast and Charter, each represented more than 10% of revenue."],
  ["General Motors", "customer", "worse", "General Motors cancelled its orders for our battery cells in the third quarter."],
  ["Best Buy", "customer", null, "A large part of our receivables is due from Best Buy."],
  ["Honeywell", "supplier", null, "The engines are supplied to us by Honeywell under a contract that ends in 2030."],
  ["Stripe Holdings", "supplier", null, "Payments on our site are processed by Stripe Holdings."],
  ["Regeneron", "partner", "worse", "In April 2026 Regeneron ended our collaboration on the second program."],
  ["Roche", "partner", "better", "In March 2026 we expanded our partnership with Roche to include three more targets."],
  ["Uber", "partner", null, "Riders can book our cars in the Uber app under a commercial partnership with Uber."],
  ["Zoom", "rival", null, "Our main competitors are Zoom, Cisco and RingCentral."],
  ["Deere", "rival", null, "Large makers such as Deere and Caterpillar offer products that compete with ours."],
  ["Citigroup", null, null, "The notes were sold to a group of banks led by Citigroup as underwriter."],
  ["Exxon Mobil", null, null, "Oil prices rose in 2026, and companies such as Exxon Mobil raised their spending."],
  ["Vertex Pharmaceuticals", null, null, "In 2026 the FDA approved a drug of Vertex Pharmaceuticals for sickle cell disease."],
  ["Pfizer", null, null, "Before she founded our company, Dr. Lee led research at Pfizer."],
];
test("what the sentence says the named company is", () => {
  for (const [name, tie, turn, s] of CASES) assert.deepEqual(tieWith(s, name), { tie, turn }, s);
});
test("what only could happen is no turn, and a name that is not there is nothing", () => {
  assert.deepEqual(tieWith("If our collaboration with Merck were terminated, our sales would fall.", "Merck"), { tie: "partner", turn: null });
  assert.deepEqual(tieWith("We compete with Google.", "Merck"), { tie: null, turn: null });
});
test("curly marks and line breaks change nothing", () => {
  assert.equal(tieWith("The growth is due to certain of the USPS’ largest\ncustomers, including FedEx.", "FedEx").tie, null);
  assert.equal(tieWith("Our  product is manufactured\nby Lonza.", "Lonza").tie, "supplier");
});
