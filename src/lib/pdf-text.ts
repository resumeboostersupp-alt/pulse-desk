// A small text extractor for PDFs made by form-filling software (the House Clerk's e-filed Periodic Transaction
// Reports, written by "EO.Pdf"), with no dependency beyond node:zlib.
//
// WHAT IT READS. Uncompressed and Flate-compressed objects, object streams (PDF 1.5), pages and their Form
// XObjects, Type0/Identity-H fonts through their ToUnicode CMaps (bfchar and bfrange, both forms), simple fonts
// through ToUnicode or Latin-1, and the text operators Tj, TJ, ' and " under the text and graphics matrices.
// ENCRYPTED FILES. Most House e-filings carry the Standard security handler with an EMPTY user password: they open in
// any viewer with no password, and only permission flags are set. Those are opened the way every viewer opens them
// (PDF 1.7 Algorithms 2 and 5, RC4 or AES-128). A file that needs a real password throws PdfLocked.
// WHAT IT DOES NOT. Password-protected files, images (a scanned paper filing has no text, so `pages` comes back with no
// words: the caller shows it as "scanned, not read"), Type3 fonts, vertical writing, LZW/ASCII85 filters.
//
// OUTPUT. One entry per page: the words as positioned runs ({ x, y, text, size }) and the page's lines (runs whose
// baselines are within a third of the font size, left to right; a gap wider than about two spaces becomes a tab,
// so table cells stay apart). y grows downward from the top of the page, like reading order.
import { createDecipheriv, createHash } from "node:crypto";
import { inflateSync } from "node:zlib";

import { groupLines, joinRuns, toLines, type PdfLine, type PdfPage, type PdfRun } from "./pdf-lines.ts";

export { groupLines, joinRuns, toLines, type PdfLine, type PdfPage, type PdfRun };

type Ref = { ref: number };
type PdfName = { name: string };
type PdfValue = number | boolean | null | string | PdfName | Ref | PdfValue[] | PdfDict;
type PdfDict = { dict: Record<string, PdfValue> };
type PdfObject = { value: PdfValue; stream: Uint8Array | null };

const isRef = (v: PdfValue | undefined): v is Ref => typeof v === "object" && v !== null && "ref" in v;
const isName = (v: PdfValue | undefined): v is PdfName => typeof v === "object" && v !== null && "name" in v;
const isDict = (v: PdfValue | undefined): v is PdfDict => typeof v === "object" && v !== null && "dict" in v;

const WS = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

/** Strings are kept as Latin-1 "byte strings" (one char per byte), so fonts can decode them later. */
class Lexer {
  pos = 0;
  readonly b: Uint8Array;
  constructor(b: Uint8Array) {
    this.b = b;
  }
  skipSpace(): void {
    const b = this.b;
    while (this.pos < b.length) {
      const c = b[this.pos];
      if (WS.has(c)) this.pos++;
      else if (c === 0x25) {
        while (this.pos < b.length && b[this.pos] !== 0x0a && b[this.pos] !== 0x0d) this.pos++;
      } else break;
    }
  }
  /** The next token: a value, or an operator/keyword as { op }. null at the end. */
  next(): PdfValue | { op: string } | { open: "[" | "<<" } | { close: "]" | ">>" } | undefined {
    this.skipSpace();
    const b = this.b;
    if (this.pos >= b.length) return undefined;
    const c = b[this.pos];
    if (c === 0x28) return this.literal();
    if (c === 0x3c) {
      if (b[this.pos + 1] === 0x3c) {
        this.pos += 2;
        return { open: "<<" };
      }
      return this.hex();
    }
    if (c === 0x3e && b[this.pos + 1] === 0x3e) {
      this.pos += 2;
      return { close: ">>" };
    }
    if (c === 0x5b) {
      this.pos++;
      return { open: "[" };
    }
    if (c === 0x5d) {
      this.pos++;
      return { close: "]" };
    }
    if (c === 0x2f) {
      this.pos++;
      let s = "";
      while (this.pos < b.length && !WS.has(b[this.pos]) && !DELIM.has(b[this.pos])) s += String.fromCharCode(b[this.pos++]);
      return { name: s.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))) };
    }
    let s = "";
    while (this.pos < b.length && !WS.has(b[this.pos]) && !DELIM.has(b[this.pos])) s += String.fromCharCode(b[this.pos++]);
    if (s === "") {
      this.pos++;
      return { op: String.fromCharCode(c) };
    }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return Number(s);
    if (s === "true") return true;
    if (s === "false") return false;
    if (s === "null") return null;
    return { op: s };
  }
  private literal(): string {
    const b = this.b;
    this.pos++;
    let depth = 1;
    let out = "";
    while (this.pos < b.length) {
      const c = b[this.pos++];
      if (c === 0x5c) {
        const n = b[this.pos++];
        if (n >= 0x30 && n <= 0x37) {
          let oct = String.fromCharCode(n);
          for (let i = 0; i < 2 && b[this.pos] >= 0x30 && b[this.pos] <= 0x37; i++) oct += String.fromCharCode(b[this.pos++]);
          out += String.fromCharCode(parseInt(oct, 8) & 0xff);
        } else if (n === 0x6e) out += "\n";
        else if (n === 0x72) out += "\r";
        else if (n === 0x74) out += "\t";
        else if (n === 0x62) out += "\b";
        else if (n === 0x66) out += "\f";
        else if (n === 0x0d) {
          if (b[this.pos] === 0x0a) this.pos++;
        } else if (n === 0x0a) {
          /* line continuation */
        } else out += String.fromCharCode(n);
      } else if (c === 0x28) {
        depth++;
        out += "(";
      } else if (c === 0x29) {
        if (--depth === 0) break;
        out += ")";
      } else out += String.fromCharCode(c);
    }
    return out;
  }
  private hex(): string {
    const b = this.b;
    this.pos++;
    let h = "";
    while (this.pos < b.length && b[this.pos] !== 0x3e) {
      const ch = String.fromCharCode(b[this.pos++]);
      if (/[0-9a-fA-F]/.test(ch)) h += ch;
    }
    this.pos++;
    if (h.length % 2) h += "0";
    let out = "";
    for (let i = 0; i < h.length; i += 2) out += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
    return out;
  }
}

type Token = ReturnType<Lexer["next"]>;
const isOp = (t: Token): t is { op: string } => typeof t === "object" && t !== null && "op" in t;
const isOpen = (t: Token): t is { open: "[" | "<<" } => typeof t === "object" && t !== null && "open" in t;
const isClose = (t: Token): t is { close: "]" | ">>" } => typeof t === "object" && t !== null && "close" in t;

/** Reads one value (arrays and dicts whole; "n g R" as a reference). Returns undefined at an operator or the end. */
function readValue(lx: Lexer, first?: Token): PdfValue | undefined {
  const t = first === undefined ? lx.next() : first;
  if (t === undefined || isOp(t) || isClose(t)) return undefined;
  if (isOpen(t)) {
    if (t.open === "[") {
      const arr: PdfValue[] = [];
      for (;;) {
        const n = lx.next();
        if (n === undefined || (isClose(n) && n.close === "]")) break;
        if (isOp(n) && n.op === "R" && arr.length >= 2) {
          arr.pop();
          const num = arr.pop() as number;
          arr.push({ ref: num });
          continue;
        }
        const v = readValue(lx, n);
        if (v !== undefined) arr.push(v);
      }
      return arr;
    }
    const dict: Record<string, PdfValue> = {};
    let key: string | null = null;
    const vals: PdfValue[] = [];
    const flush = () => {
      if (key !== null && vals.length) dict[key] = vals[vals.length - 1];
    };
    for (;;) {
      const n = lx.next();
      if (n === undefined || (isClose(n) && n.close === ">>")) break;
      if (isOp(n) && n.op === "R" && vals.length >= 2) {
        vals.pop();
        const num = vals.pop() as number;
        vals.push({ ref: num });
        continue;
      }
      if (isName(n as PdfValue) && (key === null || vals.length > 0)) {
        flush();
        key = (n as PdfName).name;
        vals.length = 0;
        continue;
      }
      const v = readValue(lx, n);
      if (v !== undefined) vals.push(v);
    }
    flush();
    return { dict };
  }
  return t as PdfValue;
}

const latin1 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};

function inflate(data: Uint8Array): Uint8Array | null {
  try {
    return new Uint8Array(inflateSync(data));
  } catch {
    try {
      // A stream cut short of its end marker: keep what decodes.
      return new Uint8Array(inflateSync(data, { finishFlush: 2 }));
    } catch {
      return null;
    }
  }
}

function decodeStream(dict: Record<string, PdfValue>, raw: Uint8Array): Uint8Array | null {
  const f = dict.Filter;
  const filters = Array.isArray(f) ? f : f ? [f] : [];
  let data = raw;
  for (const x of filters) {
    if (!isName(x)) return null;
    if (x.name === "FlateDecode" || x.name === "Fl") {
      const inflated = inflate(data);
      if (!inflated) return null;
      data = inflated;
    } else return null;
  }
  return data;
}

/**
 * The Standard security handler with an EMPTY user password (revisions 2-4, RC4 or AES-128): the file opens in any
 * viewer without a password, and only its permission flags are set. Returns null when the file is not encrypted, and
 * throws PdfLocked when it needs a password or uses a handler this file does not know.
 */
export class PdfLocked extends Error {}

const PAD = Uint8Array.from([0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a]);
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const md5 = (...parts: Uint8Array[]) => {
  const h = createHash("md5");
  for (const p of parts) h.update(p);
  return new Uint8Array(h.digest());
};

export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + S[i] + key[i % key.length]) & 0xff;
    [S[i], S[j]] = [S[j], S[i]];
  }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 0xff;
    j = (j + S[i]) & 0xff;
    [S[i], S[j]] = [S[j], S[i]];
    out[k] = data[k] ^ S[(S[i] + S[j]) & 0xff];
  }
  return out;
}

type Decrypt = (num: number, gen: number, data: Uint8Array) => Uint8Array;

function standardDecrypt(enc: Record<string, PdfValue>, id0: string): Decrypt {
  const filter = enc.Filter;
  if (!isName(filter) || filter.name !== "Standard") throw new PdfLocked("an encryption handler other than Standard");
  const V = Number(enc.V ?? 0);
  const R = Number(enc.R ?? 0);
  if (R < 2 || R > 4) throw new PdfLocked(`Standard security revision ${R}`);
  let aes = false;
  if (V === 4) {
    const cf = isDict(enc.CF) ? enc.CF.dict : {};
    const stmf = isName(enc.StmF) ? enc.StmF.name : "Identity";
    const f = isDict(cf[stmf]) ? (cf[stmf] as PdfDict).dict : {};
    const cfm = isName(f.CFM) ? f.CFM.name : "None";
    if (stmf === "Identity" || cfm === "None") return (_n, _g, d) => d;
    if (cfm === "AESV2") aes = true;
    else if (cfm !== "V2") throw new PdfLocked(`crypt filter ${cfm}`);
  }
  const n = R === 2 ? 5 : Math.min(16, Math.max(5, Number(enc.Length ?? 40) / 8));
  const O = bytesOf(typeof enc.O === "string" ? enc.O : "").subarray(0, 32);
  const P = Number(enc.P ?? 0) | 0;
  const pBytes = Uint8Array.from([P & 0xff, (P >>> 8) & 0xff, (P >>> 16) & 0xff, (P >>> 24) & 0xff]);
  const extra = R >= 4 && enc.EncryptMetadata === false ? [Uint8Array.from([0xff, 0xff, 0xff, 0xff])] : [];
  let key = md5(PAD, O, pBytes, bytesOf(id0), ...extra).subarray(0, n);
  if (R >= 3) for (let i = 0; i < 50; i++) key = md5(key.subarray(0, n)).subarray(0, n);
  // Check the empty password against /U (Algorithms 4 and 5).
  const U = bytesOf(typeof enc.U === "string" ? enc.U : "");
  let check: Uint8Array;
  if (R === 2) check = rc4(key, PAD);
  else {
    check = rc4(key, md5(PAD, bytesOf(id0)));
    for (let i = 1; i <= 19; i++) check = rc4(key.map((b) => b ^ i), check);
  }
  const len = R === 2 ? 32 : 16;
  for (let i = 0; i < len; i++) if (check[i] !== U[i]) throw new PdfLocked("a password");
  return (num, gen, data) => {
    const k = md5(key, Uint8Array.from([num & 0xff, (num >> 8) & 0xff, (num >> 16) & 0xff, gen & 0xff, (gen >> 8) & 0xff]), aes ? bytesOf("sAlT") : new Uint8Array(0)).subarray(0, Math.min(16, n + 5));
    if (!aes) return rc4(k, data);
    if (data.length < 32) return new Uint8Array(0);
    try {
      const d = createDecipheriv("aes-128-cbc", k, data.subarray(0, 16));
      return new Uint8Array(Buffer.concat([d.update(data.subarray(16)), d.final()]));
    } catch {
      return new Uint8Array(0);
    }
  };
}

/** Every object in the file by number (the last definition wins, as incremental updates intend). */
export function readObjects(buf: Uint8Array): Map<number, PdfObject> {
  const text = latin1(buf);
  const objs = new Map<number, PdfObject>();
  const raws = new Map<number, { gen: number; dict: Record<string, PdfValue>; raw: Uint8Array }>();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const num = Number(m[1]);
    const gen = Number(m[2]);
    const lx = new Lexer(buf);
    lx.pos = m.index + m[0].length;
    const value = readValue(lx);
    if (value === undefined) continue;
    const after = lx.pos;
    const sm = /^\s*stream(\r\n|\n|\r)/.exec(text.slice(after, after + 20));
    if (sm && isDict(value)) {
      const start = after + sm[0].length;
      const len = value.dict.Length;
      let end = typeof len === "number" && text.slice(start + len, start + len + 30).includes("endstream") ? start + len : text.indexOf("endstream", start);
      if (end < 0) end = buf.length;
      let raw = buf.subarray(start, end);
      if (typeof len !== "number") while (raw.length && (raw[raw.length - 1] === 0x0a || raw[raw.length - 1] === 0x0d)) raw = raw.subarray(0, raw.length - 1);
      raws.set(num, { gen, dict: value.dict, raw });
      re.lastIndex = end;
    } else raws.delete(num);
    objs.set(num, { value, stream: null });
  }
  // The trailer (classic, or the cross-reference stream's dictionary) names the encryption dictionary and the file id.
  let trailer: Record<string, PdfValue> = {};
  const t = text.lastIndexOf("trailer");
  if (t >= 0) {
    const lx = new Lexer(buf);
    lx.pos = t + 7;
    const v = readValue(lx);
    if (isDict(v)) trailer = v.dict;
  }
  if (!trailer.Encrypt) {
    for (const o of objs.values()) if (isDict(o.value) && isName(o.value.dict.Type) && o.value.dict.Type.name === "XRef" && o.value.dict.Encrypt) trailer = o.value.dict;
  }
  let decrypt: Decrypt | null = null;
  let encNum = -1;
  if (trailer.Encrypt) {
    const e = trailer.Encrypt;
    if (isRef(e)) encNum = e.ref;
    const ev = isRef(e) ? objs.get(e.ref)?.value : e;
    const ids = trailer.ID;
    const id0 = Array.isArray(ids) && typeof ids[0] === "string" ? ids[0] : "";
    if (!isDict(ev)) throw new PdfLocked("an unreadable encryption dictionary");
    decrypt = standardDecrypt(ev.dict, id0);
  }
  for (const [num, r] of raws) {
    const isXref = isName(r.dict.Type) && r.dict.Type.name === "XRef";
    const data = decrypt && !isXref && num !== encNum ? decrypt(num, r.gen, r.raw) : r.raw;
    const o = objs.get(num);
    if (o) o.stream = decodeStream(r.dict, data);
  }
  // Object streams (PDF 1.5): objects packed inside a compressed stream.
  for (const [, o] of [...objs]) {
    if (!isDict(o.value) || !o.stream) continue;
    const t = o.value.dict.Type;
    if (!isName(t) || t.name !== "ObjStm") continue;
    const n = Number(o.value.dict.N);
    const first = Number(o.value.dict.First);
    const lx = new Lexer(o.stream);
    const pairs: number[] = [];
    for (let i = 0; i < n * 2; i++) pairs.push(Number(lx.next()));
    for (let i = 0; i < n; i++) {
      const num = pairs[i * 2];
      if (objs.has(num)) continue;
      const vl = new Lexer(o.stream);
      vl.pos = first + pairs[i * 2 + 1];
      const value = readValue(vl);
      if (value !== undefined) objs.set(num, { value, stream: null });
    }
  }
  return objs;
}

type CMap = { map: Map<number, string>; twoByte: boolean };

function utf16(hex: string): string {
  let out = "";
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const code = (hex.charCodeAt(i) << 8) | hex.charCodeAt(i + 1);
    out += String.fromCharCode(code);
  }
  return out;
}

const toNum = (s: string) => {
  let n = 0;
  for (let i = 0; i < s.length; i++) n = n * 256 + s.charCodeAt(i);
  return n;
};

/** A ToUnicode CMap: bfchar pairs and bfranges (start end dst | start end [dst...]). */
export function parseCMap(bytes: Uint8Array): CMap {
  const lx = new Lexer(bytes);
  const map = new Map<number, string>();
  let twoByte = false;
  const toks: Token[] = [];
  for (;;) {
    const t = lx.next();
    if (t === undefined) break;
    if (isOpen(t) && t.open === "[") {
      const arr = readValue(lx, t);
      toks.push(arr as PdfValue);
      continue;
    }
    if (isOp(t) && (t.op === "endbfchar" || t.op === "endbfrange" || t.op === "endcodespacerange")) {
      const vals = toks.splice(0);
      // Drop everything up to and including the "begin…" keyword's count.
      const start = vals.findIndex((v) => isOp(v) && /^begin/.test((v as { op: string }).op));
      const body = (start >= 0 ? vals.slice(start + 1) : vals).filter((v) => !isOp(v)) as PdfValue[];
      if (t.op === "endcodespacerange") {
        if (typeof body[0] === "string" && body[0].length >= 2) twoByte = true;
      } else if (t.op === "endbfchar") {
        for (let i = 0; i + 1 < body.length; i += 2) {
          const src = body[i];
          const dst = body[i + 1];
          if (typeof src === "string" && typeof dst === "string") {
            if (src.length >= 2) twoByte = true;
            map.set(toNum(src), utf16(dst));
          }
        }
      } else {
        for (let i = 0; i + 2 < body.length; i += 3) {
          const lo = body[i];
          const hi = body[i + 1];
          const dst = body[i + 2];
          if (typeof lo !== "string" || typeof hi !== "string") continue;
          if (lo.length >= 2) twoByte = true;
          const a = toNum(lo);
          const z = Math.min(toNum(hi), a + 65535);
          if (Array.isArray(dst)) {
            for (let c = a; c <= z; c++) {
              const d = dst[c - a];
              if (typeof d === "string") map.set(c, utf16(d));
            }
          } else if (typeof dst === "string") {
            const base = utf16(dst);
            const lastCode = base.charCodeAt(base.length - 1);
            for (let c = a; c <= z; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(lastCode + (c - a)));
          }
        }
      }
      continue;
    }
    toks.push(t);
  }
  return { map: repairCase(map), twoByte };
}

/**
 * Some 2021-2022 House reports (EO.Pdf, embedded Georgia) carry a ToUnicode map that sends the glyphs of capital
 * L, B, D, G, U... to the lower-case letter ("Tesla, Inc. (TSlA)", "FIlING STATuS"), so a viewer copies the same
 * wrong text. In those maps nearly every ASCII glyph sits at one fixed distance from its character (glyph id =
 * code point - 29, the TrueType standard order). A mapping that breaks that distance, where the character at the
 * distance is the same letter in the other case, is put back to the character at the distance. Nothing else changes.
 */
export function repairCase(map: Map<number, string>): Map<number, string> {
  const offsets = new Map<number, number>();
  let ascii = 0;
  for (const [code, dst] of map) {
    if (dst.length !== 1 || dst.charCodeAt(0) > 0x7e) continue;
    ascii++;
    const k = dst.charCodeAt(0) - code;
    offsets.set(k, (offsets.get(k) ?? 0) + 1);
  }
  const [k, n] = [...offsets].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  if (ascii < 20 || n < ascii * 0.8) return map;
  for (const [code, dst] of map) {
    if (dst.length !== 1 || code + k < 0x20 || code + k > 0x7e) continue;
    const want = String.fromCharCode(code + k);
    if (want !== dst && want.toLowerCase() === dst.toLowerCase()) map.set(code, want);
  }
  return map;
}

type Font = { decode: (s: string) => string; twoByte: boolean; widths: (code: number) => number };

const WIN_EXTRA: Record<number, string> = { 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x96: "–", 0x97: "—", 0x95: "•", 0x85: "…", 0x80: "€" };

/** Extract the text of every page. */
export function extractPdfText(input: Uint8Array): PdfPage[] {
  const objs = readObjects(input);
  const resolve = (v: PdfValue | undefined, depth = 0): PdfValue | undefined => (isRef(v) && depth < 20 ? resolve(objs.get(v.ref)?.value, depth + 1) : v);
  const dictOf = (v: PdfValue | undefined): Record<string, PdfValue> => {
    const r = resolve(v);
    return isDict(r) ? r.dict : {};
  };
  const fontCache = new Map<number | string, Font>();
  const fontFor = (v: PdfValue | undefined): Font => {
    const key = isRef(v) ? v.ref : JSON.stringify(v ?? null);
    const hit = fontCache.get(key);
    if (hit) return hit;
    const fd = dictOf(v);
    const enc = resolve(fd.Encoding);
    const identity = isName(enc) && /^Identity-/.test(enc.name);
    const tu = resolve(fd.ToUnicode) !== undefined && isRef(fd.ToUnicode) ? objs.get(fd.ToUnicode.ref)?.stream : null;
    const cmap = tu ? parseCMap(tu) : null;
    const twoByte = identity || (cmap?.twoByte ?? false);
    // Glyph widths, for the gap between runs. Type0: /W in the descendant; simple: /Widths from /FirstChar.
    const widthMap = new Map<number, number>();
    let dw = 1000;
    if (twoByte) {
      const desc = resolve(fd.DescendantFonts);
      const d0 = Array.isArray(desc) ? dictOf(desc[0]) : {};
      if (typeof d0.DW === "number") dw = d0.DW;
      const w = resolve(d0.W);
      if (Array.isArray(w)) {
        for (let i = 0; i < w.length; ) {
          const c = resolve(w[i]) as number;
          const nx = resolve(w[i + 1]);
          if (Array.isArray(nx)) {
            nx.forEach((x, j) => widthMap.set(c + j, Number(resolve(x))));
            i += 2;
          } else {
            const z = nx as number;
            const width = Number(resolve(w[i + 2]));
            for (let k = c; k <= z && k - c < 65536; k++) widthMap.set(k, width);
            i += 3;
          }
        }
      }
    } else {
      dw = 500;
      const first = Number(resolve(fd.FirstChar) ?? 0);
      const ws = resolve(fd.Widths);
      if (Array.isArray(ws)) ws.forEach((x, j) => widthMap.set(first + j, Number(resolve(x))));
    }
    const font: Font = {
      twoByte,
      widths: (code) => widthMap.get(code) ?? dw,
      decode: (s) => {
        let out = "";
        if (twoByte) {
          for (let i = 0; i + 1 < s.length; i += 2) {
            const code = (s.charCodeAt(i) << 8) | s.charCodeAt(i + 1);
            out += cmap?.map.get(code) ?? "";
          }
        } else {
          for (let i = 0; i < s.length; i++) {
            const code = s.charCodeAt(i);
            out += cmap?.map.get(code) ?? WIN_EXTRA[code] ?? String.fromCharCode(code);
          }
        }
        return out.split("\u0000").join("");
      },
    };
    fontCache.set(key, font);
    return font;
  };

  // Pages in order, from the page tree.
  const pages: Record<string, PdfValue>[] = [];
  const catalog = [...objs.values()].find((o) => isDict(o.value) && isName(o.value.dict.Type) && o.value.dict.Type.name === "Catalog");
  const walk = (node: PdfValue | undefined, inherited: Record<string, PdfValue>, depth: number) => {
    if (depth > 30) return;
    const d = dictOf(node);
    const res = d.Resources ?? inherited.Resources;
    const type = resolve(d.Type);
    if (isName(type) && type.name === "Pages") {
      const kids = resolve(d.Kids);
      if (Array.isArray(kids)) for (const k of kids) walk(k, { Resources: res as PdfValue }, depth + 1);
    } else if (Object.keys(d).length) pages.push({ ...d, Resources: res as PdfValue });
  };
  if (catalog && isDict(catalog.value)) walk(catalog.value.dict.Pages, {}, 0);
  else for (const o of objs.values()) if (isDict(o.value) && isName(o.value.dict.Type) && o.value.dict.Type.name === "Page") pages.push(o.value.dict);

  return pages.map((page) => {
    const runs: PdfRun[] = [];
    const media = resolve(page.MediaBox);
    const pageH = Array.isArray(media) && typeof media[3] === "number" ? (media[3] as number) : 792;
    const contents = resolve(page.Contents);
    const parts = (Array.isArray(contents) ? contents : [page.Contents]).map((c) => (isRef(c) ? objs.get(c.ref)?.stream : null)).filter((x): x is Uint8Array => !!x);
    const joined = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0));
    let off = 0;
    for (const p of parts) {
      joined.set(p, off);
      off += p.length;
      joined[off++] = 0x0a;
    }
    runContent(joined, dictOf(page.Resources), [1, 0, 0, 1, 0, 0], runs, 0);
    for (const r of runs) r.y = pageH - r.y;
    return { runs, lines: toLines(runs) };
  });

  function runContent(bytes: Uint8Array, resources: Record<string, PdfValue>, ctm0: number[], out: PdfRun[], depth: number): void {
    if (depth > 8) return;
    const fonts = dictOf(resources.Font);
    const xobjects = dictOf(resources.XObject);
    const lx = new Lexer(bytes);
    const stack: { ctm: number[] }[] = [];
    let ctm = ctm0.slice();
    let tm = [1, 0, 0, 1, 0, 0];
    let tlm = [1, 0, 0, 1, 0, 0];
    let font: Font | null = null;
    let size = 12;
    let leading = 0;
    let charSpace = 0;
    let wordSpace = 0;
    let hScale = 1;
    let rise = 0;
    const operands: PdfValue[] = [];
    const show = (s: string) => {
      if (!font) return;
      const m = mul([size * hScale, 0, 0, size, 0, rise], mul(tm, ctm));
      const text = font.decode(s);
      // Advance the text matrix by the string's width.
      let w = 0;
      const step = font.twoByte ? 2 : 1;
      for (let i = 0; i + step - 1 < s.length; i += step) {
        const code = step === 2 ? (s.charCodeAt(i) << 8) | s.charCodeAt(i + 1) : s.charCodeAt(i);
        w += (font.widths(code) / 1000) * size + charSpace + (step === 1 && code === 32 ? wordSpace : 0);
      }
      const fs = Math.hypot(m[2], m[3]);
      if (text) out.push({ x: m[4], y: m[5], text, size: fs, w: w * hScale * Math.hypot(ctm[0], ctm[1]) * Math.hypot(tm[0], tm[1]) } as PdfRun & { w: number });
      tm = mul([1, 0, 0, 1, w * hScale, 0], tm);
    };
    for (;;) {
      const t = lx.next();
      if (t === undefined) break;
      if (!isOp(t)) {
        const v = readValue(lx, t);
        if (v !== undefined) operands.push(v);
        continue;
      }
      const a = operands.splice(0);
      const n = (i: number) => (typeof a[i] === "number" ? (a[i] as number) : 0);
      switch (t.op) {
        case "q":
          stack.push({ ctm: ctm.slice() });
          break;
        case "Q":
          ctm = stack.pop()?.ctm ?? ctm;
          break;
        case "cm":
          ctm = mul([n(0), n(1), n(2), n(3), n(4), n(5)], ctm);
          break;
        case "BT":
          tm = [1, 0, 0, 1, 0, 0];
          tlm = tm.slice();
          break;
        case "Tf": {
          const nm = a[0];
          font = isName(nm) ? fontFor(fonts[nm.name]) : null;
          size = n(1);
          break;
        }
        case "Tc":
          charSpace = n(0);
          break;
        case "Tw":
          wordSpace = n(0);
          break;
        case "Tz":
          hScale = n(0) / 100;
          break;
        case "TL":
          leading = n(0);
          break;
        case "Ts":
          rise = n(0);
          break;
        case "Td":
          tlm = mul([1, 0, 0, 1, n(0), n(1)], tlm);
          tm = tlm.slice();
          break;
        case "TD":
          leading = -n(1);
          tlm = mul([1, 0, 0, 1, n(0), n(1)], tlm);
          tm = tlm.slice();
          break;
        case "Tm":
          tlm = [n(0), n(1), n(2), n(3), n(4), n(5)];
          tm = tlm.slice();
          break;
        case "T*":
          tlm = mul([1, 0, 0, 1, 0, -leading], tlm);
          tm = tlm.slice();
          break;
        case "Tj":
          if (typeof a[0] === "string") show(a[0]);
          break;
        case "'":
          tlm = mul([1, 0, 0, 1, 0, -leading], tlm);
          tm = tlm.slice();
          if (typeof a[0] === "string") show(a[0]);
          break;
        case '"':
          wordSpace = n(0);
          charSpace = n(1);
          tlm = mul([1, 0, 0, 1, 0, -leading], tlm);
          tm = tlm.slice();
          if (typeof a[2] === "string") show(a[2]);
          break;
        case "TJ": {
          const arr = a[0];
          if (!Array.isArray(arr)) break;
          for (const el of arr) {
            if (typeof el === "string") show(el);
            else if (typeof el === "number") tm = mul([1, 0, 0, 1, (-el / 1000) * size * hScale, 0], tm);
          }
          break;
        }
        case "Do": {
          const nm = a[0];
          if (!isName(nm)) break;
          const ref = xobjects[nm.name];
          const o = isRef(ref) ? objs.get(ref.ref) : null;
          if (!o || !o.stream || !isDict(o.value)) break;
          const st = resolve(o.value.dict.Subtype);
          if (!isName(st) || st.name !== "Form") break;
          const mx = resolve(o.value.dict.Matrix);
          const fm = Array.isArray(mx) && mx.length === 6 ? (mx.map((x) => Number(resolve(x))) as number[]) : [1, 0, 0, 1, 0, 0];
          const res = o.value.dict.Resources !== undefined ? dictOf(o.value.dict.Resources) : resources;
          runContent(o.stream, res, mul(fm, ctm), out, depth + 1);
          break;
        }
        case "BI": {
          // Inline image: skip to EI.
          const text = latin1(bytes.subarray(lx.pos, Math.min(bytes.length, lx.pos + 2_000_000)));
          const i = text.search(/\sEI(\s|$)/);
          lx.pos = i < 0 ? bytes.length : lx.pos + i + 3;
          break;
        }
        default:
          break;
      }
    }
  }
}

function mul(a: number[], b: number[]): number[] {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}
