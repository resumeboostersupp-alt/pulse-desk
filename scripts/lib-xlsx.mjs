// A small reader for the .xlsx files exchanges publish (an xlsx is a zip of XML parts). Enough for plain tables:
// shared strings, inline strings and numbers, one sheet at a time. No formulas are evaluated (a formula cell gives its
// cached value). Node's own zlib does the unzipping, so no package is needed.
import { inflateRawSync } from "node:zlib";

/** The files inside a zip, by name: { name: Buffer }. Stored (0) and deflated (8) entries only. */
export function unzip(buf) {
  const out = {};
  // The end-of-central-directory record is in the last 64 KB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad zip directory");
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    if (method === 0) out[name] = raw;
    else if (method === 8) out[name] = inflateRawSync(raw);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, "&");
const textOf = (xml) => unescape([...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(""));
const colIndex = (ref) => {
  const letters = ref.replace(/\d+/g, "");
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** The sheet names in workbook order, with their part paths. */
export function sheets(files) {
  const wb = files["xl/workbook.xml"]?.toString("utf8") ?? "";
  const rels = files["xl/_rels/workbook.xml.rels"]?.toString("utf8") ?? "";
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [m[0].match(/Id="([^"]+)"/)?.[1], m[0].match(/Target="([^"]+)"/)?.[1]]));
  return [...wb.matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)].map((m) => {
    const name = unescape(m[0].match(/name="([^"]*)"/)?.[1] ?? "");
    const rid = m[0].match(/r:id="([^"]+)"/)?.[1];
    const t = String(target.get(rid) ?? "").replace(/^\/?xl\//, "");
    return { name, path: `xl/${t}` };
  });
}

/** Every row of one sheet (by name or index) as an array of cell values (string or number; null for empty). */
export function readSheet(buf, which = 0) {
  const files = unzip(buf);
  const shared = [...(files["xl/sharedStrings.xml"]?.toString("utf8") ?? "").matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textOf(m[1]));
  const list = sheets(files);
  const sheet = typeof which === "number" ? list[which] : list.find((s) => s.name === which);
  if (!sheet || !files[sheet.path]) throw new Error(`no sheet ${which}`);
  const xml = files[sheet.path].toString("utf8");
  const rows = [];
  for (const rm of xml.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const attrs = cm[1];
      const body = cm[2] ?? "";
      const ref = attrs.match(/r="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/t="([^"]+)"/)?.[1];
      const v = body.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
      let value = null;
      if (type === "s" && v != null) value = shared[Number(v)] ?? null;
      else if (type === "inlineStr") value = textOf(body);
      else if (type === "str" && v != null) value = unescape(v);
      else if (v != null) value = Number.isFinite(Number(v)) ? Number(v) : unescape(v);
      const i = ref ? colIndex(ref) : row.length;
      while (row.length < i) row.push(null);
      row[i] = value;
    }
    rows.push(row);
  }
  return rows;
}
