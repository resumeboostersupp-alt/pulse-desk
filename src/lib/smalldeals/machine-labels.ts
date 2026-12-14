// Small-company deals: machine-made labels for the drawn labelling sample (owneryes, 2026-12-14; register
// 2026-12-14-smalldeals-firm-machine-labels). Pure.
//
// Owner, 2026-12-14: "This is just for me it's not commercial. Yes to anything that adds capabilities to the platform".
// Once the sample is drawn (labels.ts planLabelSet, before any label), each drawn filing may be labelled by machine. These
// rules read the filing's own stored sentences (the sample keeps up to 12,000 characters per document) and NEVER the
// reader's class (classify.ts works from the extracted terms; this file does not import it). Every label carries
// source "machine", the rules version and a one-line reason. A hand label in labels.ts LABELS always wins.
//
// The definition is the plan's (research/smalldeals-plan.md section 4, quoted in classify.ts): strategic = an operating
// company (or its venture arm) buys equity, or a licence / collaboration / supply / JV comes with equity; financing =
// money from a buyer whose business is funding small issuers (placement agent, registered direct, ATM, equity line,
// discounted convertible, warrant inducement, underwritten offering); insider = officers, directors or affiliates buy;
// commercial = a material agreement with no equity; otherwise not a deal (or other).
import type { LabelClass } from "./labels.ts";

export const MACHINE_RULES = "ml1";

export type MachineDoc = { accession: string; form: string; items: string; docs: ReadonlyArray<{ name?: string; type?: string; text: string }> };
export type MachineLabel = { accession: string; cls: LabelClass; source: "machine"; why: string; rules: string };

const FIN: Array<[RegExp, string]> = [
  [/\bplacement agent\b/i, "a placement agent"],
  [/\bregistered direct offering\b/i, "a registered direct offering"],
  [/\bat[- ]the[- ]market\b|\bATM (?:offering|program|agreement)\b|\bequity distribution agreement\b|\bsales agreement\b/i, "at-the-market sales"],
  [/\b(?:equity line|purchase agreement[^.]{0,80}\bcommitment shares\b|committed equity facility|standby equity purchase)\b/i, "an equity line"],
  [/\bpre-?funded warrants?\b/i, "pre-funded warrants"],
  [/\b(?:inducement|induce)[^.]{0,60}\bwarrants?\b|\bwarrant (?:exercise )?inducement\b/i, "a warrant inducement"],
  [/\bunderwriting agreement\b|\bunderwritten (?:public )?offering\b|\bpublic offering\b/i, "an underwritten or public offering"],
  [/\bconvertible (?:promissory )?notes?\b[^.]{0,160}\b(?:discount|lowest (?:daily )?(?:VWAP|trading price)|variable conversion)\b/i, "a convertible priced off the market"],
  [/\binstitutional (?:and accredited )?investors?\b/i, "institutional investors"],
  [/\b(?:Lincoln Park|Yorkville|YA II|White Lion|Alumni Capital|Streeterville|Armistice|Sabby|Iroquois|Intracoastal|Alpha Capital|Hudson Bay|Anson|Lind Global|Wainwright|Maxim Group|ThinkEquity|Aegis Capital|EF Hutton|Univest|Dawson James|Alliance Global|Ladenburg|Spartan Capital|Boustead|Roth Capital|Titan Partners)\b/, "a buyer or agent that funds small issuers"],
];
const STRAT: Array<[RegExp, string]> = [
  [/\bstrategic (?:investment|investor|partner(?:ship)?|alliance|equity)\b/i, "the papers call it a strategic investment or partner"],
  [/\b(?:collaboration|co-development|joint development)(?: and license)? agreement\b/i, "a collaboration agreement"],
  [/\blicen[cs]e agreement\b/i, "a licence agreement"],
  [/\bjoint venture\b/i, "a joint venture"],
  [/\b(?:supply|distribution|offtake|commercial(?:ization)?) agreement\b/i, "a supply, distribution or offtake agreement"],
  [/\bpremium to (?:the )?(?:market|closing price|last (?:reported )?(?:sale|closing) price)\b/i, "priced at a premium to the market"],
];
const EQUITY = /\b(?:shares of (?:its |the Company's )?(?:common|preferred) stock|common stock|preferred stock|warrants?|convertible|subscription agreement|securities purchase agreement|stock purchase agreement|private placement|unregistered (?:sale|securities))\b/i;
const INSIDER = /\b(?:to|by|with|from) (?:(?:its|the Company's|our|certain of (?:its|the Company's)) )?(?:Chief Executive Officer|Chief Financial Officer|Chairman|President|officers?|directors?|(?:a )?member of (?:its|the) Board(?: of Directors)?|executive officers?|affiliates?)\b|\brelated part(?:y|ies)\b/i;
const OPERATING_BUYER = /\b[A-Z][A-Za-z&.-]+(?: [A-Z][A-Za-z&.-]+){0,3},? (?:Inc\.?|Corporation|Corp\.?|Ltd\.?|Limited|PLC|AG|GmbH|S\.A\.|N\.V\.|Co\., Ltd\.)\b(?![^.]{0,40}\b(?:Fund|Capital|Partners|Securities|Investments?|LLC)\b)/;

const sentenceOf = (text: string, re: RegExp): string => {
  const m = re.exec(text);
  if (!m) return "";
  const start = Math.max(0, text.lastIndexOf(".", m.index) + 1);
  const end = text.indexOf(".", m.index + m[0].length);
  return text.slice(start, end < 0 ? undefined : end + 1).replace(/\s+/g, " ").trim().slice(0, 200);
};

/** One drawn filing's machine label, or null when its text was not stored. */
export function machineLabel(d: MachineDoc): MachineLabel | null {
  const text = (d.docs ?? []).map((x) => x.text ?? "").join("\n").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const out = (cls: LabelClass, why: string): MachineLabel => ({ accession: d.accession, cls, source: "machine", why: why.slice(0, 300), rules: MACHINE_RULES });
  const form = String(d.form ?? "").toUpperCase().replace(/\/A$/, "");
  const equity = EQUITY.test(text) || /\b3\.02\b/.test(d.items ?? "") || form === "D";
  const fin = FIN.filter(([re]) => re.test(text)).map(([, w]) => w);
  const strat = STRAT.filter(([re]) => re.test(text)).map(([, w]) => w);
  const operating = OPERATING_BUYER.test(text) && strat.length > 0;
  if (!equity) {
    if (strat.length || /\b1\.01\b/.test(d.items ?? "")) return out(strat.length ? "commercial" : "not a deal", strat.length ? `no shares, warrants or convertible in the papers; ${strat.join(", ")}` : "an agreement with no shares, warrants or convertible in the papers");
    return out("not a deal", "no sale of securities and no agreement in the papers");
  }
  const insider = INSIDER.test(text);
  if (insider && !fin.length && !strat.length) return out("insider", `buyers include insiders: "${sentenceOf(text, INSIDER)}"`);
  const finScore = fin.length;
  const stratScore = strat.length + (operating ? 1 : 0);
  if (stratScore > finScore && stratScore >= 2) return out("strategic", `${strat.join(", ")}${operating ? ", an operating company named as party" : ""}${fin.length ? `; but also ${fin.join(", ")}` : ""}`);
  if (finScore > 0 && finScore >= stratScore) return out("financing", `${fin.join(", ")}${strat.length ? `; but also ${strat.join(", ")}` : ""}`);
  if (insider) return out("insider", `buyers include insiders: "${sentenceOf(text, INSIDER)}"`);
  return out("other", strat.length ? `only weak strategic wording (${strat.join(", ")})` : "a sale of securities with no financing or strategic marks in the papers");
}

/** Machine labels for every stored sample filing with text. */
export function machineLabels(docs: readonly MachineDoc[]): MachineLabel[] {
  return docs.map(machineLabel).filter((x): x is MachineLabel => x != null);
}
