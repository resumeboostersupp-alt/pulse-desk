// A regex with a lookbehind ("(?<=" / "(?<!") is a syntax error on Safari before iOS 16.4, and as a literal it stops
// the whole file (and every page that loads it) from running. Patterns that need one are built here at run time; where
// the browser cannot build one, the pattern never matches, so only that one reading is lost (2026-12-14).
const NEVER = /(?!)/;

/** The pattern, or one that never matches where this browser has no lookbehind. */
export function lookbehindRegex(source: string, flags = ""): RegExp {
  try {
    return new RegExp(source, flags);
  } catch {
    return new RegExp(NEVER.source, flags);
  }
}
