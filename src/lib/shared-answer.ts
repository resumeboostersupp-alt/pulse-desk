// One answer per server process for a page loader that reads many outside feeds (shared-answer.test.ts). Fresh for
// `freshMs`; after that the next page still gets the kept answer at once while one new read runs behind it, and the
// new answer replaces it when it arrives. Only a server with nothing kept yet makes a page wait. A failed read never
// replaces a kept answer, and a failed first read is not kept (the next page asks again).
export function sharedAnswer<T>(load: () => Promise<T>, freshMs: number, clock: () => number = Date.now): () => Promise<T> {
  let kept: { at: number; value: T } | null = null;
  let reading: Promise<T> | null = null;
  let readingAt = 0;
  const read = (): Promise<T> => {
    // A read still open after ten fresh spans is taken as lost (a frozen server process): the next page starts another.
    if (reading && clock() - readingAt < 10 * freshMs) return reading;
    readingAt = clock();
    const mine = load().then(
      (value) => {
        kept = { at: clock(), value };
        if (reading === mine) reading = null;
        return value;
      },
      (error: unknown) => {
        if (reading === mine) reading = null;
        throw error;
      },
    );
    reading = mine;
    return mine;
  };
  return () => {
    if (kept && clock() - kept.at < freshMs) return Promise.resolve(kept.value);
    if (kept) {
      const value = kept.value;
      read().catch(() => {});
      return Promise.resolve(value);
    }
    return read();
  };
}
