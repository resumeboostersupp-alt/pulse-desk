// One display spec for a figure in a table cell (pipeline4 item 6, owner 2026-12-20). Pure, no imports. Every tab's
// tables are read by the live check (scripts/live-check.mjs keeps each table's headers and rows in its report); this is
// the one rule list they are judged by, so a formatter that writes "-0.0%" or "-17,907" on one tab is found the same
// way as on every other. The rules are the ones the display rounds settled one formatter at a time (dataaudit5 D9,
// dataaudit6 G7, dataaudit8 A1, the display round of 2026-12-08):
//   - a negative figure starts with the true minus "−", never a hyphen;
//   - a figure written as zero has no sign;
//   - no "NaN", "undefined", "Infinity", "null" or "[object …]" where a figure belongs;
//   - no raw float (five or more decimals on a figure of 1 or more).

export type CellRule = "hyphen-minus" | "signed-zero" | "not-a-number" | "raw-float";
export type CellProblem = { rule: CellRule; text: string };

/** The cell's leading figure, if it starts with one: an optional sign, an optional "$", digits. */
const FIGURE = /^([+\-−]?)(\$?)(\d[\d,]*(?:\.\d+)?)(%|¢| ?pts?\b| ?bp\b|[kKMBT]\b)?/;

export const RULE_WORDS: Record<CellRule, string> = {
  "hyphen-minus": "a hyphen where the true minus belongs",
  "signed-zero": "a sign on a figure written as zero",
  "not-a-number": "a raw non-number where a figure belongs",
  "raw-float": "a raw float (five or more decimals on a figure of 1 or more)",
};

export function cellProblems(text: string): CellProblem[] {
  const t = text.trim();
  const out: CellProblem[] = [];
  if (/(^|[\s(])(NaN|undefined|-?Infinity|null|\[object [A-Za-z]+\])(?=$|[\s),.%])/.test(t)) out.push({ rule: "not-a-number", text: t });
  if (/^\$-\d/.test(t)) out.push({ rule: "hyphen-minus", text: t });
  const m = FIGURE.exec(t);
  if (m) {
    const [, sign, , digits] = m;
    // A figure that runs straight into letters ("3M Company", "10-K") is a name, not a figure.
    const rest = t.slice(m[0].length);
    const isFigure = rest === "" || /^[\s·,;(/]/.test(rest);
    if (isFigure) {
      if (sign === "-") out.push({ rule: "hyphen-minus", text: t });
      if ((sign === "+" || sign === "-" || sign === "−") && Number(digits.replace(/,/g, "")) === 0) out.push({ rule: "signed-zero", text: t });
      if (/^[1-9][\d,]*\.\d{5,}$/.test(digits)) out.push({ rule: "raw-float", text: t });
    }
  }
  return out;
}

export type TableLike = { section?: string; headers: string[]; rows: string[][] };
export type SpecFinding = { page: string; section: string; column: string; rule: CellRule; text: string };

/** Every cell of every table on a page judged by the spec; at most `keep` findings per page and rule. */
export function tableFindings(page: string, tables: readonly TableLike[], keep = 5): SpecFinding[] {
  const out: SpecFinding[] = [];
  const seen = new Map<string, number>();
  for (const t of tables) {
    for (const row of t.rows) {
      row.forEach((cell, i) => {
        for (const p of cellProblems(cell ?? "")) {
          const k = `${p.rule}`;
          const n = seen.get(k) ?? 0;
          seen.set(k, n + 1);
          if (n < keep) out.push({ page, section: t.section ?? "", column: t.headers[i] ?? "", rule: p.rule, text: p.text });
        }
      });
    }
  }
  return out;
}
