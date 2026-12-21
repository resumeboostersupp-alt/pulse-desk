// tabs23: run a list of reads a few at a time, keeping the list's order in the answer. Pure.

/** Runs `run` over `items` with at most `width` at once; the answers come back in the items' order. */
export async function inBatches<T, R>(items: readonly T[], width: number, run: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await run(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(Math.floor(width) || 1, items.length)) }, lane));
  return out;
}
