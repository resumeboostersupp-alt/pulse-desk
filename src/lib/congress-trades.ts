// Politicians' stock trades (House side): the pure parts. The House Clerk's yearly index, each Periodic Transaction
// Report's rows, the match to a member's Bioguide id, committee seats, the site's own committee-to-sector map, and the
// sums a page shows. No request is made here; congress-trades.server.ts reads and stores.
//
// THE LAW (read before changing anything that shows or sends these rows). The Ethics in Government Act, 5 U.S.C.
// § 13107(c) (formerly 5 U.S.C. app. § 105(c)), makes it unlawful to obtain or use a financial disclosure report
// (A) for any unlawful purpose, (B) for any commercial purpose other than by news and communications media for
// dissemination to the general public, (C) to determine or establish anyone's credit rating, or (D) directly or
// indirectly to solicit money for any political, charitable or other purpose. The House search page quotes the same
// notice. So this feature stays NON-COMMERCIAL: no paid access to it, no resale of its rows, no export for others to
// sell, nothing that contacts or solicits the filers. Pulse Desk is a private research site; an owner note records
// that a commercial turn would need counsel first.
//
// SOURCES. disclosures-clerk.house.gov: /public_disc/financial-pdfs/{YEAR}FD.zip (a TXT and an XML index; FilingType
// "P" = Periodic Transaction Report) and /public_disc/ptr-pdfs/{YEAR}/{DocID}.pdf. No robots.txt (404 on 2026-12-07)
// and no terms page to accept. E-filed reports (DocID 2xxxxxxx) are text PDFs made by "EO.Pdf"; paper filings
// (DocID 8xxxxxxx/9xxxxxxx) are scans with no text, shown as "scanned, not read" with the link.
// The Senate's eFD site asks a visitor to tick an agreement before searching; the owner accepted it on 2026-12-14 and the
// Senate is read by senate-trades.ts / senate-trades.server.ts into its own tables (see SENATE_LINE below).
import { groupLines, joinRuns, type PdfLine, type PdfPage, type PdfRun } from "./pdf-lines.ts";

// ------------------------------------------------------------------ the index zip

export type IndexFiling = {
  docId: string;
  last: string;
  first: string;
  prefix: string;
  suffix: string;
  /** P = Periodic Transaction Report; others (annual, candidate, amendment...) are kept out by the caller. */
  filingType: string;
  /** "GA12"; at-large districts are "AK00" or "AKAL" depending on the year. */
  stateDst: string;
  year: number;
  /** yyyy-mm-dd. */
  filingDate: string;
};

/** m/d/yyyy -> yyyy-mm-dd; null when not a date. */
export function usDate(s: string): string | null {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(s);
  if (!m) return null;
  const [mo, d, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The yearly index's TXT (tab-separated, header row first). */
export function parseHouseIndex(txt: string): IndexFiling[] {
  const lines = txt.replace(/^\uFEFF/, "").split(/\r?\n/);
  const head = (lines.shift() ?? "").split("\t").map((h) => h.trim());
  const col = (n: string) => head.indexOf(n);
  const c = { prefix: col("Prefix"), last: col("Last"), first: col("First"), suffix: col("Suffix"), type: col("FilingType"), sd: col("StateDst"), year: col("Year"), date: col("FilingDate"), doc: col("DocID") };
  if (c.last < 0 || c.doc < 0 || c.type < 0) return [];
  const out: IndexFiling[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const f = line.split("\t");
    const docId = (f[c.doc] ?? "").trim();
    const filingDate = usDate(f[c.date] ?? "");
    if (!/^\d+$/.test(docId) || !filingDate) continue;
    out.push({
      docId,
      last: (f[c.last] ?? "").trim(),
      first: (f[c.first] ?? "").trim(),
      prefix: (f[c.prefix] ?? "").trim(),
      suffix: (f[c.suffix] ?? "").trim(),
      filingType: (f[c.type] ?? "").trim(),
      stateDst: (f[c.sd] ?? "").trim().toUpperCase(),
      year: Number(f[c.year]) || Number(filingDate.slice(0, 4)),
      filingDate,
    });
  }
  return out;
}

export const HOUSE_HOST = "disclosures-clerk.house.gov";
export const indexUrl = (year: number) => `https://${HOUSE_HOST}/public_disc/financial-pdfs/${year}FD.zip`;
export const ptrUrl = (year: number, docId: string) => `https://${HOUSE_HOST}/public_disc/ptr-pdfs/${year}/${docId}.pdf`;
/** Paper filings are scanned; their DocIDs start with 8 or 9 (e-filed ones with 2). Only a hint: the PDF decides. */
export const looksScanned = (docId: string) => /^[89]/.test(docId);

// ------------------------------------------------------------------ one Periodic Transaction Report

export type Owner = "self" | "spouse" | "joint" | "dependent";
export type AssetType = "stock" | "option" | "fund" | "bond" | "crypto" | "other";
export type TxType = "buy" | "sell" | "partial sale" | "exchange";

export type PtrRow = {
  /** 0-based position in the report, so a row has a stable key (docId:n). */
  n: number;
  owner: Owner;
  /** The asset as written, without the ticker and the type code. */
  asset: string;
  /** From the report's "(TICKER)" only; null when the report gives none (the matcher may fill it later). */
  ticker: string | null;
  /** The House asset-type code, e.g. "ST", "OP", "GS". */
  code: string | null;
  assetType: AssetType;
  tx: TxType;
  /** yyyy-mm-dd, or null when not written. */
  txDate: string | null;
  notifiedDate: string | null;
  /** "$1,001 - $15,000" as written, and its bounds (hi null for "Over ..."). */
  amount: string;
  amountLo: number | null;
  amountHi: number | null;
  /** Capital gains over $200: true/false when the report's box could be read, null when not. */
  capGains: boolean | null;
  filingStatus: string | null;
  subholdingOf: string | null;
  description: string | null;
  comments: string | null;
};

export type ParsedPtr = {
  /** "text": rows read; "scanned": no text at all (a paper filing's scan); "unreadable": text but no table found. */
  status: "text" | "scanned" | "unreadable";
  filingId: string | null;
  name: string | null;
  memberStatus: string | null;
  stateDst: string | null;
  /** yyyy-mm-dd from "Digitally Signed: ..., mm/dd/yyyy". */
  signed: string | null;
  rows: PtrRow[];
  /** Transaction anchors found but not turned into rows (a layout this parser does not know). */
  skipped: number;
};

/** House asset-type codes (fd.house.gov/reference/asset-type-codes.aspx) -> the brief's kinds. */
export const ASSET_CODES: Record<string, AssetType> = {
  ST: "stock", // Stocks (including ADRs)
  PS: "stock", // Stock (not publicly traded)
  RS: "stock", // Restricted stock units
  OP: "option", // Stock options
  OI: "other", // Ownership interest (holding investment)
  MF: "fund", // Mutual funds
  EF: "fund", // Exchange traded funds
  ET: "fund", // Exchange traded notes/funds (older code)
  IH: "fund", // IRA (held in cash) / held investments
  HN: "fund", // Hedge funds and private equity
  PE: "fund", // Private equity
  "5F": "fund", // 529 plan funds
  "5P": "fund", // 529 prepaid tuition
  GS: "bond", // Government securities and agency debt
  CS: "bond", // Corporate securities (bonds and notes)
  AB: "bond", // Asset-backed securities
  CT: "crypto", // Cryptocurrency
};

export const OWNER_CODES: Record<string, Owner> = { "": "self", SP: "spouse", JT: "joint", DC: "dependent" };

const DATE_RE = /^\d{2}\/\d{2}\/\d{4}$/;
const TICKER_RE = /^[A-Z]{1,5}(?:[.\-/][A-Z]{1,2})?$/;

/** "$15,001 - $50,000" -> bounds; "Over $50,000,000" -> lo only; anything else -> nulls. */
export function amountBounds(s: string): { lo: number | null; hi: number | null } {
  const nums = [...s.matchAll(/\$\s?([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => Number.isFinite(n));
  if (/over/i.test(s) && nums.length) return { lo: nums[0] + 1, hi: null };
  if (nums.length >= 2) return { lo: nums[0], hi: nums[1] };
  if (nums.length === 1) return { lo: nums[0], hi: null };
  return { lo: null, hi: null };
}

/** The asset cell: "Lam Research Corporation - Common Stock (LRCX) [ST]" -> name, ticker, code. */
export function splitAsset(text: string): { asset: string; ticker: string | null; code: string | null } {
  let t = text.replace(/\s+/g, " ").trim();
  let code: string | null = null;
  const cm = /\s*\[([A-Z0-9]{2})\]\s*$/.exec(t);
  if (cm) {
    code = cm[1];
    t = t.slice(0, cm.index).trim();
  }
  let ticker: string | null = null;
  const all = [...t.matchAll(/\(([^()]{1,12})\)/g)];
  const last = all[all.length - 1];
  if (last && TICKER_RE.test(last[1].trim()) && last.index! + last[0].length >= t.length - 1) {
    ticker = last[1].trim().replace("/", ".");
    t = (t.slice(0, last.index) + t.slice(last.index! + last[0].length)).trim();
  }
  return { asset: t.replace(/\s+-\s*$/, "").trim(), ticker, code };
}

export function txOf(s: string): TxType | null {
  const t = s.replace(/\s+/g, " ").trim();
  if (/^P$/i.test(t)) return "buy";
  if (/^S\s*\(partial\)$/i.test(t)) return "partial sale";
  if (/^S$/i.test(t)) return "sell";
  if (/^E$/i.test(t)) return "exchange";
  return null;
}

type Col = "id" | "owner" | "asset" | "type" | "date" | "notified" | "amount" | "cap";
const COL_WORDS: Array<[Col, RegExp]> = [
  ["id", /^ID$/i],
  ["owner", /^Owner$/i],
  ["asset", /^Asset$/i],
  ["type", /^Transaction$/i],
  ["date", /^Date$/i],
  ["notified", /^Notification$/i],
  ["amount", /^Amount$/i],
  ["cap", /^Cap\.?$/i],
];

/** Column starts from the header line's runs: clusters of touching runs, named by their words. */
function columnsFrom(line: PdfLine): Array<{ col: Col; x: number }> | null {
  const clusters: Array<{ x: number; end: number; text: string }> = [];
  for (const r of line.runs) {
    const last = clusters[clusters.length - 1];
    const end = r.x + (r.w ?? r.text.length * r.size * 0.5);
    if (last && r.x - last.end < 3) {
      last.text += r.text;
      last.end = end;
    } else clusters.push({ x: r.x, end, text: r.text });
  }
  const out: Array<{ col: Col; x: number }> = [];
  for (const c of clusters) {
    const word = c.text.replace(/\s+/g, "");
    const hit = COL_WORDS.find(([, re]) => re.test(word));
    if (hit && !out.some((o) => o.col === hit[0])) out.push({ col: hit[0], x: c.x });
  }
  const need: Col[] = ["owner", "asset", "type", "date", "notified", "amount"];
  return need.every((n) => out.some((o) => o.col === n)) ? out.sort((a, b) => a.x - b.x) : null;
}

function colAt(cols: Array<{ col: Col; x: number }>, x: number): Col {
  let c: Col = cols[0].col;
  for (const k of cols) if (x >= k.x - 3) c = k.col;
  return c;
}

const END_RE = /^\*\s*For the complete list of asset type|asset-type-codes/i;
// Small-capital labels: from 2023 the lower-case letters carry no text ("F S:"), in 2021-2022 reports they do ("FILING STATUS:").
const LABELS: Record<string, "filingStatus" | "subholdingOf" | "description" | "comments"> = { FS: "filingStatus", SO: "subholdingOf", D: "description", C: "comments", FILINGSTATUS: "filingStatus", SUBHOLDINGOF: "subholdingOf", DESCRIPTION: "description", COMMENTS: "comments" };

/**
 * One report's rows from its pages. Layout (EO.Pdf, every e-filed PTR seen 2022-2026): a header block with Name,
 * Status and State/District; a table whose header row names the columns (repeated on each page); each transaction
 * starts on the line that holds its dates, its asset and amount cells may wrap onto following lines, and smaller
 * label lines follow ("FILING STATUS", "SUBHOLDING OF", "DESCRIPTION", "COMMENTS", in small capitals whose lower-case
 * letters carry no text, so they read "F S:", "S O:", "D:", "C:"). The table ends at the asset-code footnote.
 * Reports filed until about mid-2022 use an older look of the same layout: lower-case header words ("iD", "owner"),
 * labels written out in full ("FILING STATUS:") and a cap-gains box drawn as ZapfDingbats letters, which is read.
 * Checked on every kept report 2022-2026: rows found = lines holding a date pair, for all 2,170 text reports.
 */
export function parsePtr(pages: PdfPage[]): ParsedPtr {
  const out: ParsedPtr = { status: "text", filingId: null, name: null, memberStatus: null, stateDst: null, signed: null, rows: [], skipped: 0 };
  const allLines = pages.map((p) => groupLines(p.runs.filter((r) => r.text.trim() !== "")));
  if (!allLines.some((ls) => ls.length)) return { ...out, status: "scanned" };
  for (const ls of allLines)
    for (const l of ls) {
      const t = joinRuns(l.runs);
      let m: RegExpExecArray | null;
      if (!out.filingId && (m = /Filing ID #\s*(\d+)/.exec(t))) out.filingId = m[1];
      if (!out.name && (m = /^Name:\s*(.+)$/i.exec(t))) out.name = m[1].trim();
      if (!out.memberStatus && (m = /^Status:\s*(.+)$/i.exec(t))) out.memberStatus = m[1].trim();
      if (!out.stateDst && (m = /^State\/District:\s*([A-Z]{2}\s?\d{0,2}|[A-Z]{2}AL)\b/.exec(t))) out.stateDst = m[1].replace(/\s/g, "");
      if ((m = /Digitally Signed:.*?(\d{2}\/\d{2}\/\d{4})\s*$/.exec(t))) out.signed = usDate(m[1]);
    }

  let cols: Array<{ col: Col; x: number }> | null = null;
  let inTable = false;
  // Lines of the table, across pages, with the page's header cleared.
  const table: PdfLine[] = [];
  for (const ls of allLines) {
    let headerY = -Infinity;
    for (const l of ls) {
      const t = joinRuns(l.runs, false);
      if (/\bID\b/i.test(t) && /Owner/i.test(t) && /Asset/i.test(t)) {
        const c = columnsFrom(l);
        if (c) {
          cols = c;
          inTable = true;
          headerY = l.y;
          continue;
        }
      }
      if (!inTable) continue;
      if (END_RE.test(t)) {
        inTable = false;
        continue;
      }
      // The header's second and third lines ("Type Date Gains >", "$200?").
      if (l.y - headerY < 30 && (/^(Type|\$200\?)/i.test(t) || /Gains/i.test(t))) continue;
      table.push(l);
    }
  }
  if (!cols) return { ...out, status: out.rows.length ? "text" : "unreadable" };
  const C = cols;
  const xOf = (c: Col) => C.find((k) => k.col === c)?.x ?? NaN;
  const dateX = xOf("date");
  const notifiedX = xOf("notified");
  const isAnchor = (l: PdfLine) => l.runs.some((r) => DATE_RE.test(r.text.trim()) && r.x >= dateX - 3 && r.x < notifiedX + 40);

  // Split the table into transactions at each anchor line.
  const blocks: PdfLine[][] = [];
  for (const l of table) {
    if (isAnchor(l)) blocks.push([l]);
    else if (blocks.length) blocks[blocks.length - 1].push(l);
  }
  blocks.forEach((block) => {
    const anchor = block[0];
    const cellSize = Math.max(...anchor.runs.map((r) => r.size));
    const cells: Record<Col, string[]> = { id: [], owner: [], asset: [], type: [], date: [], notified: [], amount: [], cap: [] };
    const labels: Partial<Record<"filingStatus" | "subholdingOf" | "description" | "comments", string>> = {};
    let lastLabel: keyof typeof labels | null = null;
    for (const l of block) {
      const small = l.size < cellSize - 0.25 && l.runs.every((r) => r.size < cellSize - 0.25);
      if (!small) {
        const per: Partial<Record<Col, PdfRun[]>> = {};
        for (const r of l.runs) (per[colAt(C, r.x)] ??= []).push(r);
        for (const [c, rs] of Object.entries(per) as Array<[Col, PdfRun[]]>) cells[c].push(joinRuns(rs, false));
        continue;
      }
      const colon = l.runs.findIndex((r) => r.text.trimStart().startsWith(":"));
      const key = colon >= 0 ? l.runs.slice(0, colon).map((r) => r.text).join("").replace(/[^A-Za-z]/g, "") : "";
      const name = colon >= 0 && colon <= 4 ? LABELS[key] : undefined;
      if (name) {
        const rest = l.runs.slice(colon);
        const value = joinRuns(rest, false).replace(/^:\s*/, "").trim();
        labels[name] = value;
        lastLabel = name;
      } else if (lastLabel) labels[lastLabel] = `${labels[lastLabel]} ${joinRuns(l.runs, false)}`.trim();
    }
    const tx = txOf(cells.type.join(" "));
    const dates = [...cells.date, ...cells.notified].join(" ").match(/\d{2}\/\d{2}\/\d{4}/g) ?? [];
    const assetText = cells.asset.join(" ");
    if (!tx || !assetText) {
      out.skipped++;
      return;
    }
    const { asset, ticker, code } = splitAsset(assetText);
    const amount = cells.amount.join(" ").replace(/\s+/g, " ").replace(/\s*-\s*/, " - ").trim();
    const b = amountBounds(amount);
    const capText = cells.cap.join(" ").trim();
    const ownerCode = cells.owner.join("").trim().toUpperCase();
    out.rows.push({
      n: out.rows.length,
      owner: OWNER_CODES[ownerCode] ?? "self",
      asset,
      ticker,
      code,
      assetType: code ? (ASSET_CODES[code] ?? "other") : "other",
      tx,
      txDate: dates[0] ? usDate(dates[0]) : null,
      notifiedDate: dates[1] ? usDate(dates[1]) : null,
      amount,
      amountLo: b.lo,
      amountHi: b.hi,
      // 2021-2022 reports draw the box as ZapfDingbats letters: "gfedcb" ticked, "gfedc" not. Later reports draw it as a
      // picture with no text, so it stays null (never guessed).
      capGains: /^(yes|x|✓|✔)$/i.test(capText) || /^gfedcb$/.test(capText.replace(/\s/g, "")) ? true : /^gfedc$/.test(capText.replace(/\s/g, "")) ? false : null,
      filingStatus: labels.filingStatus ?? null,
      subholdingOf: labels.subholdingOf ?? null,
      description: labels.description ?? null,
      comments: labels.comments ?? null,
    });
  });
  if (!out.rows.length && !blocks.length) out.status = "unreadable";
  return out;
}

// ------------------------------------------------------------------ the page's rows

/** The register entries this section answers to; until the history test passes a part, everything is context. */
export const HISTORY_ID = "2026-12-07-congress-trades-history";
export const FORWARD_ID = "2026-12-07-congress-trades-forward";
export const UNTESTED_LINE = "Untested — shown as context. Not used in any score, pick or buying window.";
export const LAW_LINE =
  "Under 5 U.S.C. § 13107(c) these reports may not be used for any commercial purpose (other than by news media for the public), to set anyone's credit rating, or to solicit money. This section is non-commercial: it is not sold, its rows are not resold, and nothing here contacts the filers.";
/** owneryes (2026-12-14): the owner accepted the eFD agreement; the Senate reader is senate-trades.server.ts. */
export const SENATE_LINE =
  "Senate trades: the owner accepted the Senate eFD site's agreement (2026-12-14). Its e-filed Periodic Transaction Reports are read on the deployed server once a day into their own store, shown in the Senate section below; paper filings are scans, listed with their links and not read.";

/** Seats as stored: bioguide -> [code, title or null][]. */
export type SeatSnapshot = { day: string; seats: Record<string, Array<[string, string | null]>> };

/** The stored snapshot that stood on `date`: the latest on or before it; else the earliest one when it is in the same Congress. */
export function snapshotAt(snaps: SeatSnapshot[], date: string, congressOf: (d: string) => number): { snap: SeatSnapshot; exact: boolean } | null {
  const sorted = snaps.slice().sort((a, b) => (a.day < b.day ? -1 : 1));
  let hit: SeatSnapshot | null = null;
  for (const s of sorted) if (s.day <= date) hit = s;
  if (hit) return { snap: hit, exact: true };
  const first = sorted[0];
  return first && congressOf(first.day) === congressOf(date) ? { snap: first, exact: false } : null;
}

/** Whole days from a to b (yyyy-mm-dd), or null. */
export function daysBetween(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const d = (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(d) ? Math.round(d) : null;
}

/** A change as a fraction: (now / then) - 1; null when either is missing. */
export const changeSince = (then: number | null | undefined, now: number | null | undefined) => (then != null && now != null && then > 0 && now > 0 ? now / then - 1 : null);

/**
 * tabs7: a ranked list's line under it: of the stocks with a stored close after their first disclosure and a price now,
 * how many have done better than the S&P 500 (SPY) over the same span, and the median gap (stock minus SPY, as a share;
 * an even count takes the mean of the middle two). What happened, not a forecast; no cost taken off.
 */
export function aheadOfSpy(items: ReadonlyArray<{ pxFirst: number | null | undefined; now: number | null | undefined; spyFirst: number | null | undefined }>, spyNow: number | null | undefined): { n: number; ahead: number; median: number | null } {
  const gaps: number[] = [];
  for (const it of items) {
    const a = changeSince(it.pxFirst, it.now);
    const b = changeSince(it.spyFirst, spyNow);
    if (a != null && b != null) gaps.push(a - b);
  }
  if (!gaps.length) return { n: 0, ahead: 0, median: null };
  gaps.sort((x, y) => x - y);
  const mid = gaps.length >> 1;
  const median = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  return { n: gaps.length, ahead: gaps.filter((g) => g > 0).length, median };
}

export type MemberTally = { buys: number; priced: number; beatSpy: number; meanExcess: number | null };

/**
 * How a member's disclosed buys did after disclosure: from the first close after the disclosure to `nowPrice`,
 * less SPY over the same span. Context only; no cost is taken off (the history test does that).
 */
export function tallyBuys(rows: Array<{ tx: string; ticker: string | null; pxDisclosed: number | null; spyDisclosed: number | null }>, price: (ticker: string) => number | null, spyNow: number | null): MemberTally {
  const buys = rows.filter((r) => r.tx === "buy" && r.ticker);
  const ex: number[] = [];
  for (const r of buys) {
    const s = changeSince(r.pxDisclosed, price(r.ticker!));
    const m = changeSince(r.spyDisclosed, spyNow);
    if (s != null && m != null) ex.push(s - m);
  }
  return { buys: buys.length, priced: ex.length, beatSpy: ex.filter((x) => x > 0).length, meanExcess: ex.length ? ex.reduce((a, b) => a + b, 0) / ex.length : null };
}

/** Exact-name ticker lookup in the site's listing file: "Apple Inc. - Common Stock" -> AAPL. Only an exact (case-blind) name. */
export function nameIndex(rows: ReadonlyArray<readonly [string, string, ...unknown[]]>): Map<string, string> {
  const out = new Map<string, string>();
  const dup = new Set<string>();
  for (const [sym, name] of rows) {
    const k = String(name).trim().toLowerCase();
    if (!k) continue;
    if (out.has(k) && out.get(k) !== sym) dup.add(k);
    else out.set(k, sym);
  }
  for (const k of dup) out.delete(k);
  return out;
}
