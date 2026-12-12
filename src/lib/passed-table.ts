// "What passed a test" leads with the list itself (insights round, stage B): every registered test whose verdict is
// "passed" or "passed in part", in the results files' own words. Pure: the rows come from loadRegister (the register
// and each test's results file); nothing is typed in here and no verdict is decided here.

export type TestLite = { id: string; date: string; name?: string | null; claim: string; verdict: string; said: string | null; parts: { passed: string[]; not: Array<{ verdict: string; items: string[] }> } | null };
export type PassedRow = { id: string; date: string; title: string; verdict: "passed" | "passed in part"; found: string; passedParts: string[]; notParts: number };
export type PassedTable = { passed: PassedRow[]; part: PassedRow[]; total: number; counts: Record<string, number> };

/** The first `n` sentences of a results file's own words, cut at a sentence end; at most `max` characters. */
export function lead(text: string | null | undefined, n = 2, max = 320): string {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  // A sentence ends at ". " followed by a capital or a digit; decimals ("0.66%") and "t 4.12" are not ends.
  const ends: number[] = [];
  const re = /[.!?](?=\s+[A-Z0-9(])/g;
  for (let m = re.exec(t); m && ends.length < n; m = re.exec(t)) ends.push(m.index + 1);
  const cut = ends.length >= n ? t.slice(0, ends[n - 1]) : t;
  if (cut.length <= max) return cut;
  const first = ends.length && ends[0] <= max ? t.slice(0, ends[0]) : null;
  return first ?? `${t.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

export function passedTable(tests: readonly TestLite[]): PassedTable {
  const counts: Record<string, number> = {};
  for (const t of tests) counts[t.verdict] = (counts[t.verdict] ?? 0) + 1;
  const row = (t: TestLite): PassedRow => ({
    id: t.id,
    date: t.date,
    title: (t.name && t.name.trim()) || t.claim,
    verdict: t.verdict as PassedRow["verdict"],
    // A results file that writes only "PASS" has no sentence of its own: the registered claim is what passed.
    found: /^(pass|passed)\.?$/i.test(String(t.said ?? "").trim()) || !t.said ? lead(t.claim) : lead(t.said),
    passedParts: t.parts?.passed ?? [],
    notParts: (t.parts?.not ?? []).reduce((s, g) => s + g.items.length, 0),
  });
  const newest = (a: PassedRow, b: PassedRow) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id);
  return {
    passed: tests.filter((t) => t.verdict === "passed").map(row).sort(newest),
    part: tests.filter((t) => t.verdict === "passed in part").map(row).sort(newest),
    total: tests.length,
    counts,
  };
}

export function passedHeadline(t: PassedTable): string {
  const failed = t.counts["did not pass"] ?? 0;
  return `${t.passed.length} of ${t.total} registered tests passed and ${t.part.length} passed in part; ${failed} did not pass. A pass is a pass of that test's own question on its own data: most are about how far prices move or how well a chance is set, not about which way to trade. Whether anything holds after trading costs is the edge ledger's question, below.`;
}
