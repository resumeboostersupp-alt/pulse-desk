// Reads one registered test's own results file whole, for the page's "all figures" fold. Server only. Read-only:
// the file is imported and copied; nothing is computed, re-scored or written.
import { LEDGER } from "./test-ledger.ts";
import { registerFields, trimFigures, type RegisterField, type Trimmed } from "./test-figures.ts";
// The only files this can open (a test checks every file the ledger names is there).
import { RESULTS_FILES as FILES } from "./results-files.ts";

/** Generated files that are not a registered test's results but are still the site's own figures. */
export const EXTRA_FILES: Record<string, { file: string; exportName: string }> = {
  "check:picks": { file: "src/lib/picks-check-results.ts", exportName: "picksCheck" },
};

export type TestDetail = {
  /** The register entry's own fields beyond its id, date and claim. */
  registered: RegisterField[];
  /** The generated file the figures were read from, or null when the test has none. */
  file: string | null;
  /** The whole exported object, with long lists shortened for the page; null when there is no file or it could not be read. */
  figures: Trimmed | null;
  /** The most rows any list was allowed to keep. */
  rowCap: number;
  cutHard: boolean;
};

/** The results files this build can open, by their path from the project root. For the test. */
export const openableFiles = (): string[] => Object.keys(FILES);

/** One results file's module, opened only through the list above; null for a file not on it. Read-only. */
export async function openResultsFile(file: string): Promise<Record<string, unknown> | null> {
  const load = Object.hasOwn(FILES, file) ? FILES[file] : null;
  return load ? load() : null;
}

async function figuresOf(file: string | null, exportName: string | null): Promise<Pick<TestDetail, "figures" | "rowCap" | "cutHard">> {
  const none = { figures: null, rowCap: 0, cutHard: false };
  if (!file || !exportName) return none;
  const load = Object.hasOwn(FILES, file) ? FILES[file] : null;
  if (!load) return none;
  try {
    const mod = await load();
    if (!(exportName in mod) || mod[exportName] == null) return none;
    return trimFigures(mod[exportName]);
  } catch {
    return none;
  }
}

/**
 * One register id's registered fields and its results file's figures; null for an id that is neither in the register
 * (`entries`, the register's own list) nor listed above.
 */
export async function testDetail(id: string, entries: Array<Record<string, unknown>>): Promise<TestDetail | null> {
  const extra = Object.hasOwn(EXTRA_FILES, id) ? EXTRA_FILES[id] : null;
  if (extra) return { registered: [], file: extra.file, ...(await figuresOf(extra.file, extra.exportName)) };
  const entry = entries.find((e) => e?.id === id);
  if (!entry) return null;
  const src = Object.hasOwn(LEDGER, id) ? LEDGER[id] : null;
  return { registered: registerFields(entry), file: src?.file ?? null, ...(await figuresOf(src?.file ?? null, src?.exportName ?? null)) };
}
