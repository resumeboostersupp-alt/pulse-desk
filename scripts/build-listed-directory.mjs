// Builds src/lib/listed-directory-data.ts: every US-listed stock and fund, from Nasdaq Trader's two symbol files.
//
//   node scripts/build-listed-directory.mjs              downloads both files (one request each)
//   node scripts/build-listed-directory.mjs --from DIR   reads DIR/nasdaqlisted.txt and DIR/otherlisted.txt instead
//
// nasdaqlisted.txt covers Nasdaq's own listings; otherlisted.txt covers NYSE, NYSE American, NYSE Arca, Cboe BZX,
// IEX, NYSE Texas and the Texas Stock Exchange. Both are pipe-delimited with a header line and a closing
// "File Creation Time" line. Test issues are dropped. Each row is kept as a short tuple:
//   [symbol, name, exchange code, kind code, ETF flag]
// The symbol is the exchange's own (ACT) form, e.g. BRK.B or ABR$D; src/lib/listed-directory.ts turns it into the
// form the price pages use (BRK-B, ABR-PD). This directory is for browsing and search only: it feeds no scan,
// screen, model or rule.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const SOURCES = {
  nasdaq: "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt",
  other: "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt",
};
const OUT = fileURLToPath(new URL("../src/lib/listed-directory-data.ts", import.meta.url));
const UA = "PulseDesk/1.0 (personal research)";
const MAX_NAME = 72;

/** Share-type words at the end of a name that say nothing the kind column does not. Longest first. */
const BOILERPLATE = [
  /\s*\(\$?[\d.]+ par value\)\.?$/i,
  /\s*[-–,]?\s*(class [a-z] )?(common|ordinary|subordinate voting|voting|non-voting) (stock|shares?)( \(\w+\))?\.?$/i,
  /\s*[-–,]?\s*american deposit[ao]ry (shares?|receipts?)\b.*$/i,
  /\s+[-–,]?\s*ADSs?(,.*)?$/,
  /\s*[-–,]?\s*(new york )?registry shares\.?$/i,
  /\s*[-–,]?\s*(common |limited partnership |limited partner )?units( representing .*)?\.?$/i,
  /\s*[-–,]?\s*(common )?shares of beneficial interest\.?$/i,
  /\s*[-–,]?\s*class [a-z] (stock|shares?)\.?$/i,
  /\s*[-–,]?\s*series [a-z] (common stock|ordinary shares)\.?$/i,
  /\s*[-–,]?\s*(new )?(common|ordinary) shares?\.?$/i,
  /\s*[-–,]?\s*common stock\.?$/i,
];

/** Strips share-type boilerplate; a warrant, unit or right keeps only the issuer's name (the kind column says what it is). */
export function cleanName(raw, kind) {
  let name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (kind === "warrant" || kind === "unit" || kind === "right") {
    const cut = name.search(/\s*[-–]?\s*\b(warrants?|units?|rights?)\b/i);
    if (cut > 0) name = name.slice(0, cut);
    // "... Redeemable Warrants" and Nasdaq's "- one-half of one redeemable warrant" leave a dangling qualifier.
    name = name.replace(/\s*[-–]\s*[^-–]*\bredeemable\s*$/i, "").replace(/\s+(redeemable|each|one|whole)\s*$/i, "");
  } else if (kind !== "preferred" && kind !== "note") {
    // Nasdaq writes "Company - Class A Common Stock"; drop a share-type tail after the last " - ".
    const dash = name.lastIndexOf(" - ");
    if (dash > 0 && /(stock|shares?|ADS|units representing|interests?)\b/i.test(name.slice(dash + 3))) name = name.slice(0, dash);
    for (const re of BOILERPLATE) name = name.replace(re, "");
  }
  // "Berkshire Hathaway Inc. New Common Stock" leaves a dangling "New".
  if (kind === "stock") name = name.replace(/\s+new$/i, "");
  name = name.replace(/[\s,;:-]+$/, "").trim();
  if (name.length > MAX_NAME) name = `${name.slice(0, MAX_NAME - 1).trimEnd()}…`;
  return name || String(raw ?? "").trim().slice(0, MAX_NAME);
}

/**
 * The kind of security, from the symbol's suffix where the exchange gives one and from the name otherwise.
 * stock, fund, preferred, warrant, unit, right, note.
 */
export function kindOf(symbol, rawName, etf) {
  const name = String(rawName ?? "");
  // Nasdaq's own file says what a line is after its last " - "; the other file's names run on.
  const dash = name.lastIndexOf(" - ");
  const tail = dash > 0 ? name.slice(dash + 3) : name;
  if (/\bETNs?\b|exchange[- ]traded notes?/i.test(name)) return "note";
  if (etf) return "fund";
  if (/\.U$/.test(symbol) || /^(units?|tangible equity units?)\b/i.test(tail) || /\bunits?,? each (consisting|representing)\b/i.test(name)) return "unit";
  if (/\.W$/.test(symbol) || /^warrants?\b/i.test(tail) || (/\bwarrants?\b/i.test(name) && !/\bunits?\b/i.test(name) && !/\b(common|ordinary) (stock|shares?)\b/i.test(name))) return "warrant";
  if (/\.R$/.test(symbol) || /^rights?\b/i.test(tail) || /\brights?,? each (entitling|to receive)\b/i.test(name)) return "right";
  if (/\b(notes?|debentures|bonds?) due\b|\bsenior notes\b|\bsubordinated (notes|debentures)\b|\bmortgage bonds\b|\bSTRATS\b|synthetic fixed-income/i.test(name)) return "note";
  if (symbol.includes("$") || /\b(preferred|preference)\b/i.test(name) || /^depositary shares\b/i.test(tail)) return "preferred";
  if (/\b(fund|ETF)\b/i.test(name) || /^closed end fund\b/i.test(tail)) return "fund";
  // Closed-end funds and commodity trusts carry no ETF flag; these are the names they go by. A guess from the name,
  // so a REIT called "... Trust" stays a stock unless a fund sponsor's name is on it.
  if (/\b(gold|silver|platinum|palladium|precious metals|bitcoin|ether|ethereum|solana|xrp|commodity|oil) trust\b/i.test(name)) return "fund";
  if (/\b(trust|portfolio)\b/i.test(name) && FUND_SPONSOR.test(name)) return "fund";
  return "stock";
}

/** Sponsors whose listed trusts are closed-end funds. */
const FUND_SPONSOR = /\b(blackrock|gamco|eaton vance|pimco|calamos|gabelli|cohen & steers|western asset|invesco|abrdn|aberdeen|templeton|franklin|john hancock|allspring|doubleline|pioneer|tekla|kayne anderson|tortoise|virtus|clearbridge|flaherty|duff & phelps|mfs|putnam|neuberger|bny mellon|liberty all-star|royce|highland|saba|ellsworth|bancroft|guggenheim|first trust|ares dynamic|apollo|blackstone|barings|kkr|oxford lane|eagle point|xai|voya|federated|dws|nuveen|lazard|macquarie|miller\/howard|ecofin|reaves|clough|cornerstone|swiss helvetia|herzfeld|central securities|tri-continental|general american|adams|source capital|special opportunities|destra|rivernorth|angel oak|thornburg|eagle capital|pgim|principal|wells fargo|morgan stanley|goldman sachs|brookfield real assets|cbre|nexpoint|osprey|grayscale|ishares|sprott|abrdn)\b/i;

const KIND_CODE = { stock: "s", fund: "f", preferred: "p", warrant: "w", unit: "u", right: "r", note: "n" };

/** Lines of a pipe file as objects keyed by its header; the closing "File Creation Time" line is left out. */
function readPipe(text) {
  const lines = String(text).replace(/\r/g, "").split("\n").filter((line) => line.trim());
  const head = (lines.shift() ?? "").split("|");
  const out = [];
  for (const line of lines) {
    if (/^File Creation Time/i.test(line)) continue;
    const cells = line.split("|");
    out.push(Object.fromEntries(head.map((h, i) => [h.trim(), (cells[i] ?? "").trim()])));
  }
  return out;
}

/** nasdaqlisted.txt to rows. */
export function parseNasdaqListed(text) {
  const rows = [];
  for (const r of readPipe(text)) {
    const symbol = r["Symbol"];
    if (!symbol || r["Test Issue"] !== "N") continue;
    const etf = r["ETF"] === "Y";
    const kind = kindOf(symbol, r["Security Name"], etf);
    rows.push([symbol, cleanName(r["Security Name"], kind), "Q", KIND_CODE[kind], etf ? 1 : 0]);
  }
  return rows;
}

/** otherlisted.txt to rows. */
export function parseOtherListed(text) {
  const rows = [];
  for (const r of readPipe(text)) {
    const symbol = r["ACT Symbol"];
    if (!symbol || r["Test Issue"] !== "N" || !r["Exchange"]) continue;
    const etf = r["ETF"] === "Y";
    const kind = kindOf(symbol, r["Security Name"], etf);
    rows.push([symbol, cleanName(r["Security Name"], kind), r["Exchange"], KIND_CODE[kind], etf ? 1 : 0]);
  }
  return rows;
}

/** Both files' rows, one per symbol (Nasdaq's own file first), sorted by symbol, with counts. */
export function buildDirectory(nasdaqText, otherText, builtAt) {
  const seen = new Set();
  const rows = [];
  for (const row of [...parseNasdaqListed(nasdaqText), ...parseOtherListed(otherText)]) {
    if (seen.has(row[0])) continue;
    seen.add(row[0]);
    rows.push(row);
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const byKind = {};
  const byExchange = {};
  for (const row of rows) {
    byKind[row[3]] = (byKind[row[3]] ?? 0) + 1;
    byExchange[row[2]] = (byExchange[row[2]] ?? 0) + 1;
  }
  return { builtAt, total: rows.length, byKind, byExchange, rows };
}

async function download(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30_000) });
  if (res.status === 403 || res.status === 429) throw new Error(`${new URL(url).host} refused (${res.status}); stopped`);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const text = await res.text();
  if (!/^(Symbol|ACT Symbol)\|/.test(text)) throw new Error(`${url} did not return the symbol file`);
  return text;
}

function render(dir) {
  const head = [
    "// Generated by `node scripts/build-listed-directory.mjs` from Nasdaq Trader's nasdaqlisted.txt and otherlisted.txt.",
    "// Do not edit by hand. Rows: [symbol (exchange form), name, exchange code, kind code, ETF flag].",
    "// Exchange codes: Q Nasdaq, N NYSE, A NYSE American, P NYSE Arca, Z Cboe BZX, V IEX, M NYSE Texas, F Texas Stock Exchange.",
    "// Kind codes: s stock, f fund, p preferred, w warrant, u unit, r right, n note.",
    "// For browsing and search only: nothing that scans, screens, ranks or scores reads this file.",
    "",
    "export type ListedRow = [symbol: string, name: string, exchange: string, kind: string, etf: 0 | 1];",
    "",
    `export const listedDirectory: { builtAt: string; total: number; byKind: Record<string, number>; byExchange: Record<string, number>; rows: ListedRow[] } = {`,
    `  builtAt: ${JSON.stringify(dir.builtAt)},`,
    `  total: ${dir.total},`,
    `  byKind: ${JSON.stringify(dir.byKind)},`,
    `  byExchange: ${JSON.stringify(dir.byExchange)},`,
    "  rows: [",
  ];
  const body = dir.rows.map((row) => `    ${JSON.stringify(row)},`);
  return `${[...head, ...body, "  ],", "};", ""].join("\n")}`;
}

async function main() {
  const at = process.argv.indexOf("--from");
  let nasdaq;
  let other;
  if (at > 0 && process.argv[at + 1]) {
    nasdaq = readFileSync(`${process.argv[at + 1]}/nasdaqlisted.txt`, "utf8");
    other = readFileSync(`${process.argv[at + 1]}/otherlisted.txt`, "utf8");
  } else {
    nasdaq = await download(SOURCES.nasdaq);
    other = await download(SOURCES.other);
  }
  const dir = buildDirectory(nasdaq, other, new Date().toISOString());
  if (dir.total < 5000) throw new Error(`only ${dir.total} rows; the files look incomplete, nothing written`);
  writeFileSync(OUT, render(dir));
  console.log(`wrote ${OUT}: ${dir.total} rows`, JSON.stringify(dir.byKind), JSON.stringify(dir.byExchange));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
