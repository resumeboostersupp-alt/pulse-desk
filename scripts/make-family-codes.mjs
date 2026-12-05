#!/usr/bin/env node
/**
 * Makes the family access codes and the signing key for the private site (docs/family-access.md).
 *
 *   node scripts/make-family-codes.mjs dad mum gran      first time: a code for each name and a new AUTH_SECRET
 *   node scripts/make-family-codes.mjs nan               later: adds a name, keeping everyone else's codes and the key
 *   node scripts/make-family-codes.mjs --new dad mum     start over: new codes for everyone and a new key
 *                                                        (signs everyone out of the site and Claude)
 *
 * Everything secret goes ONLY into ~/.config/pulse-desk/family-access.txt (permissions 600). Nothing secret is printed:
 * the output is the file's path and the names in it. Codes are 20 random characters (about 100 bits), shown in groups
 * of four; case, spaces and dashes do not matter when typing them.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DIR = join(homedir(), ".config", "pulse-desk");
const FILE = join(DIR, "family-access.txt");
// 32 letters and digits with the look-alikes 0, o, 1 and l left out, so every character is exactly 5 random bits.
const ALPHA32 = "abcdefghijkmnpqrstuvwxyz23456789";
if (ALPHA32.length !== 32) throw new Error("alphabet must have 32 characters");
const NAME_RE = /^[a-z0-9][a-z0-9 _.-]{0,39}$/;

function code() {
  const bytes = randomBytes(20);
  let out = "";
  for (let i = 0; i < 20; i++) out += ALPHA32[bytes[i] & 31];
  return out.match(/.{4}/g).join("-");
}

function readExisting() {
  if (!existsSync(FILE)) return null;
  const text = readFileSync(FILE, "utf8");
  const access = /^FAMILY_ACCESS=(.*)$/m.exec(text)?.[1] ?? "";
  const secret = /^AUTH_SECRET=(.*)$/m.exec(text)?.[1] ?? "";
  const people = access
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => ({ name: p.slice(0, p.indexOf(":")), code: p.slice(p.indexOf(":") + 1) }));
  return { people, secret };
}

const args = process.argv.slice(2);
const fresh = args.includes("--new");
const names = args.filter((a) => !a.startsWith("--")).map((n) => n.trim().toLowerCase());
if (!names.length) {
  console.error("Give one or more names, e.g.: node scripts/make-family-codes.mjs dad mum");
  process.exit(2);
}
for (const n of names) {
  if (!NAME_RE.test(n)) {
    console.error(`"${n}" is not a usable name: use letters, digits, space, dot, dash or underscore, up to 40 characters.`);
    process.exit(2);
  }
}
if (new Set(names).size !== names.length) {
  console.error("A name is given twice.");
  process.exit(2);
}

const existing = fresh ? null : readExisting();
const people = existing ? [...existing.people] : [];
for (const n of names) {
  if (people.some((p) => p.name === n)) {
    console.error(`${n} already has a code in ${FILE}. To give ${n} a new code, remove that entry from the file first (or use --new to redo everyone).`);
    process.exit(2);
  }
  people.push({ name: n, code: code() });
}
const secret = existing?.secret && existing.secret.length >= 32 ? existing.secret : randomBytes(48).toString("base64url");
const keptSecret = !!(existing?.secret && existing.secret === secret);

const body = [
  "# Pulse Desk family access. Private: do not commit, share or paste this file anywhere.",
  "# Copy the two lines below into Vercel -> Project -> Settings -> Environment Variables (Production), then redeploy.",
  `FAMILY_ACCESS=${people.map((p) => `${p.name}:${p.code}`).join(",")}`,
  `AUTH_SECRET=${secret}`,
  "",
  "# Each person's code, to give to them privately (in person, or a private message):",
  ...people.map((p) => `#   ${p.name}: ${p.code}`),
  "",
].join("\n");

mkdirSync(DIR, { recursive: true, mode: 0o700 });
writeFileSync(FILE, body, { mode: 0o600 });
chmodSync(FILE, 0o600);

console.log(`Wrote ${FILE} (readable only by you).`);
console.log(`Names in it: ${people.map((p) => p.name).join(", ")}${names.length < people.length ? ` (new: ${names.join(", ")})` : ""}.`);
console.log(keptSecret ? "AUTH_SECRET was kept, so nobody already signed in is signed out." : "A new AUTH_SECRET was made: setting it signs everyone out once.");
console.log("Next: copy FAMILY_ACCESS and AUTH_SECRET from the file into Vercel's environment variables and redeploy.");
