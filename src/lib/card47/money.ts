// card47: an amount typed by a visitor. A loss limit that cannot be read must never count as no limit. Pure.
/** Dollars; null for an empty box; undefined for what cannot be read as an amount ("50 dollars", "-5", "12,50"). */
export function dollars(typed: string): number | null | undefined {
  const x = typed.trim().replace(/^\$\s*/, "");
  if (x === "") return null;
  return /^(\d{1,3}(,\d{3})+|\d+)?(\.\d*)?$/.test(x) && /\d/.test(x) ? Number(x.replace(/,/g, "")) : undefined;
}
/** What the amounts are held to: null is no limit, and only an empty box means that. Not readable: 0, so no amount is given. */
export const lossLimit = (typed: string): number | null => { const n = dollars(typed); return n === undefined ? 0 : n; };
export const CANNOT_READ = "We cannot read this number. Write it like this: 50";
