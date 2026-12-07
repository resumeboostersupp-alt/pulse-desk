// The small PDF text reader (pdf-text.ts) against a hand-written PDF and saved House reports. No network.
//   node --experimental-strip-types --test src/lib/pdf-text.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { extractPdfText, parseCMap, rc4, repairCase, toLines } from "./pdf-text.ts";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../data/fixtures/congress/${name}`, import.meta.url)));
const enc = (s: string) => new TextEncoder().encode(s);
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

/** A one-page PDF with the given content stream (optionally deflated); offsets in the xref are not needed by the reader. */
function tinyPdf(content: string, deflate = false): Uint8Array {
  const body = deflate ? deflateSync(Buffer.from(content, "latin1")) : Buffer.from(content, "latin1");
  const parts: Buffer[] = [
    Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"),
    Buffer.from("3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >> endobj\n"),
    Buffer.from(`4 0 obj << /Length ${body.length}${deflate ? " /Filter /FlateDecode" : ""} >> stream\n`),
    body,
    Buffer.from("\nendstream endobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n"),
  ];
  return new Uint8Array(Buffer.concat(parts));
}

test("rc4 matches the published test vector", () => {
  assert.equal(hex(rc4(enc("Key"), enc("Plaintext"))), "bbf316e8d940af0ad3");
  assert.equal(hex(rc4(enc("Wiki"), enc("pedia"))), "1021bf0420");
});

test("parseCMap reads bfchar and bfrange (incremented and array forms), two-byte codes", () => {
  const cmap = parseCMap(
    enc(`begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange
2 beginbfchar <0003> <0020> <0024> <0041> endbfchar
2 beginbfrange <0044> <0046> <0061> <0050> <0051> [<0078> <0079>] endbfrange endcmap`),
  );
  assert.equal(cmap.twoByte, true);
  assert.equal(cmap.map.get(3), " ");
  assert.equal(cmap.map.get(0x24), "A");
  assert.equal(cmap.map.get(0x44), "a");
  assert.equal(cmap.map.get(0x46), "c");
  assert.equal(cmap.map.get(0x50), "x");
  assert.equal(cmap.map.get(0x51), "y");
});

test("a hand-written page: lines top to bottom, wide gaps become tabs, TJ kerning and T* line moves", () => {
  for (const deflate of [false, true]) {
    const pages = extractPdfText(
      tinyPdf("BT /F1 10 Tf 12 TL 72 700 Td (Hello) Tj 200 0 Td (World) Tj -200 -14 Td [(Ke) -20 (rned)] TJ T* (Third \\(line\\)) Tj ET", deflate),
    );
    assert.equal(pages.length, 1);
    assert.deepEqual(toLines(pages[0].runs), ["Hello\tWorld", "Kerned", "Third (line)"]);
  }
});

test("an encrypted House report (RC4, empty user password) reads like any viewer would", () => {
  const raw = fixture("20034384.pdf");
  assert.ok(Buffer.from(raw).toString("latin1").includes("/Encrypt"), "the fixture is encrypted");
  const lines = extractPdfText(raw).flatMap((p) => toLines(p.runs));
  assert.ok(lines.some((l) => l.includes("Terri A. Sewell")));
  assert.ok(lines.some((l) => /GE HealthCare Technologies Inc\./.test(l)));
  assert.ok(lines.some((l) => /03\/25\/2026 03\/26\/2026/.test(l)));
});

test("an unencrypted House report reads too", () => {
  const raw = fixture("20024921.pdf");
  assert.ok(!Buffer.from(raw).toString("latin1").includes("/Encrypt"), "the fixture is not encrypted");
  const lines = extractPdfText(raw).flatMap((p) => toLines(p.runs));
  assert.ok(lines.some((l) => l.includes("David Kustoff")));
  assert.ok(lines.some((l) => l.includes("Warner Bros. Discovery")));
});

test("a scanned report gives pages with no text", () => {
  const pages = extractPdfText(fixture("9116391.pdf"));
  assert.ok(pages.length >= 1);
  assert.equal(pages.flatMap((p) => toLines(p.runs)).length, 0);
});

test("bytes that are not a PDF give no pages or throw, never hang", () => {
  let pages: unknown[] = [];
  try {
    pages = extractPdfText(enc("<!doctype html><html>not a pdf</html>"));
  } catch {
    pages = [];
  }
  assert.equal(pages.length, 0);
});

test("repairCase puts back capitals a 2022 report's ToUnicode map sent to lower case, and nothing else", () => {
  // Glyph id = code point - 29 for every ASCII letter, except L and U, which the file maps to "l" and "u".
  const map = new Map<number, string>();
  for (let c = 0x41; c <= 0x5a; c++) map.set(c - 29, String.fromCharCode(c));
  for (let c = 0x61; c <= 0x7a; c++) map.set(c - 29, String.fromCharCode(c));
  map.set(0x4c - 29, "l");
  map.set(0x55 - 29, "u");
  map.set(0x87, "\u2022");
  const fixed = repairCase(new Map(map));
  assert.equal(fixed.get(0x4c - 29), "L");
  assert.equal(fixed.get(0x55 - 29), "U");
  assert.equal(fixed.get(0x6c - 29), "l");
  assert.equal(fixed.get(0x87), "\u2022");
  // A map with no common distance is left alone.
  const odd = new Map<number, string>([[1, "a"], [7, "B"], [30, "c"]]);
  assert.deepEqual([...repairCase(new Map(odd))], [...odd]);
  // The real file: the ticker reads TSLA, the label FILING STATUS.
  const lines = extractPdfText(fixture("20020121.pdf")).flatMap((p) => toLines(p.runs));
  assert.ok(lines.some((l) => l.includes("Tesla, Inc. (TSLA) [ST]")));
  assert.ok(lines.some((l) => l.includes("FILING STATUS: New")));
});
