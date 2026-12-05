// Who may use the site: the family list in FAMILY_ACCESS ("name:code,name:code") and the signing key in AUTH_SECRET.
// Everything here is pure (no database, no request), so the cookie gate, the OAuth server and the MCP endpoint all
// judge a person the same way, and a person removed from the list, or given a new code, is cut off on the next request.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export type Person = { name: string; code: string };

/** What the gate needs from the environment, read once per request so a changed setting applies at once. */
export type AccessConfig = {
  /** null when FAMILY_ACCESS or AUTH_SECRET is missing or unusable: the site then stays locked (fail closed). */
  people: Person[] | null;
  secret: string | null;
  /** True only outside production with PULSE_AUTH_DISABLED=1: local development and tests. */
  disabled: boolean;
  /** Why the site is not set up, for the owner's log; never shown with any value in it. */
  problem: string | null;
};

const NAME_RE = /^[a-z0-9][a-z0-9 _.-]{0,39}$/;
/** Codes shorter than this are ignored, so a typo like "dad:1234" cannot open the site. */
export const MIN_CODE_CHARS = 12;
/** AUTH_SECRET must be at least this long. */
export const MIN_SECRET_CHARS = 32;

/** A typed code compared without case, spaces or dashes: "ABCD-efgh 1234" is "abcdefgh1234". */
export function normalizeCode(raw: string): string {
  return String(raw ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function normalizeName(raw: string): string {
  return String(raw ?? "").trim().toLowerCase();
}

/** Parses FAMILY_ACCESS. Bad entries are dropped (and counted), never guessed at. */
export function parseFamilyAccess(raw: string | undefined): { people: Person[]; dropped: number } {
  const people: Person[] = [];
  let dropped = 0;
  const seenNames = new Set<string>();
  const seenCodes = new Set<string>();
  for (const part of String(raw ?? "").split(/[,\n]/)) {
    if (!part.trim()) continue;
    const at = part.indexOf(":");
    if (at < 0) { dropped++; continue; }
    const name = normalizeName(part.slice(0, at));
    const code = normalizeCode(part.slice(at + 1));
    if (!NAME_RE.test(name) || code.length < MIN_CODE_CHARS || seenNames.has(name) || seenCodes.has(code)) { dropped++; continue; }
    seenNames.add(name);
    seenCodes.add(code);
    people.push({ name, code });
  }
  return { people, dropped };
}

export function readAccessConfig(env: Record<string, string | undefined> = process.env): AccessConfig {
  const production = env.NODE_ENV === "production";
  const disabled = !production && env.PULSE_AUTH_DISABLED === "1";
  const secret = (env.AUTH_SECRET ?? "").trim();
  const { people, dropped } = parseFamilyAccess(env.FAMILY_ACCESS);
  let problem: string | null = null;
  if (!people.length) problem = dropped ? `FAMILY_ACCESS has no usable entry (${dropped} dropped)` : "FAMILY_ACCESS is not set";
  else if (secret.length < MIN_SECRET_CHARS) problem = `AUTH_SECRET is missing or shorter than ${MIN_SECRET_CHARS} characters`;
  return { people: problem ? null : people, secret: problem ? null : secret, disabled, problem };
}

function sha256(text: string): Buffer {
  return createHash("sha256").update(text, "utf8").digest();
}

export function sha256Hex(text: string): string {
  return sha256(text).toString("hex");
}

/** Constant-time string comparison (both sides hashed first, so length leaks nothing either). */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

/**
 * The person a typed code belongs to, or null. Every entry is compared, in constant time, with no early exit, so the
 * time taken says nothing about which name or how much of a code matched.
 */
export function personForCode(config: AccessConfig, typed: string): Person | null {
  if (!config.people) return null;
  const want = sha256(normalizeCode(typed));
  let found: Person | null = null;
  for (const person of config.people) {
    const match = timingSafeEqual(want, sha256(person.code));
    if (match && !found) found = person;
  }
  return normalizeCode(typed).length >= MIN_CODE_CHARS ? found : null;
}

/**
 * A short keyed fingerprint of a person's current code. Stored in cookies and OAuth tokens, so a changed code (or a
 * changed AUTH_SECRET) no longer matches and the old cookie or token stops working. Keyed, so it cannot be used to
 * test guesses at a code offline.
 */
export function codeBinding(secret: string, person: Person): string {
  return createHmac("sha256", secret).update(`code-binding|v1|${person.name}|${person.code}`).digest("base64url").slice(0, 32);
}

/** The person by name whose current code still matches a stored binding; null when removed or re-coded. */
export function personStillValid(config: AccessConfig, name: string, binding: string): Person | null {
  if (!config.people || !config.secret) return null;
  const person = config.people.find((p) => p.name === name) ?? null;
  if (!person) return null;
  return safeEqual(codeBinding(config.secret, person), String(binding ?? "")) ? person : null;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function hmac(secret: string, text: string): string {
  return createHmac("sha256", secret).update(text, "utf8").digest("base64url");
}
