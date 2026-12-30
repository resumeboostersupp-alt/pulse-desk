import { createServerFn } from "@tanstack/react-start";
import { cleanInput, type SearchAnswer } from "@/lib/filings/search";

// The same question asked again within five minutes gets the same answer; the store gains filings twice an hour.
const KEEP_MS = 300_000, KEEP = 100;
const answers = new Map<string, { at: number; v: SearchAnswer }>();

/** The filings search (the store only). `unavailable` when the store did not answer. */
export const searchFilingsFn = createServerFn({ method: "POST" })
  .validator((x: { company?: string; words?: string; kind?: string; days?: number }) => cleanInput(x))
  .handler(async ({ data }): Promise<{ answer: SearchAnswer | null; unavailable: string | null }> => {
    const key = JSON.stringify([data.company.toLowerCase(), data.words.toLowerCase(), data.kind, data.days]), now = Date.now(), had = answers.get(key);
    if (had && now - had.at < KEEP_MS) return { answer: had.v, unavailable: null };
    try {
      const [{ getSql }, { searchFilings }] = await Promise.all([import("@/lib/db"), import("@/lib/filings/search.server")]);
      const v = await searchFilings(await getSql(), data, now);
      answers.set(key, { at: now, v });
      if (answers.size > KEEP) answers.delete(answers.keys().next().value as string);
      return { answer: v, unavailable: null };
    } catch {
      return { answer: null, unavailable: "The stored filings did not answer just now. Search again in a moment." };
    }
  });
