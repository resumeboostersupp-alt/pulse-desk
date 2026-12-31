// kpm182: which listings a kept set on one exchange is made of, by its row's key on Best bets. Pure.
type Kept = { kind: string; title: string; legs: readonly unknown[]; ids?: readonly string[]; pair?: unknown };
/** Only for rows of the list. Two sets that share a key but not their listings: neither is told, since the key does not say which one is shown. */
export function legsBySet(locks: readonly Kept[], keys: ReadonlySet<string>): Record<string, string[]> {
  const out = new Map<string, string[] | null>();
  for (const l of locks) {
    const key = `lock-in:set:${l.kind}:${l.title}`;
    if (l.pair || !keys.has(key)) continue;
    const ids = l.ids && l.ids.length === l.legs.length ? [...l.ids] : null, had = out.get(key);
    out.set(key, had === undefined || (had && ids && had.join("|") === ids.join("|")) ? ids : null);
  }
  return Object.fromEntries([...out].filter((x): x is [string, string[]] => x[1] != null));
}
