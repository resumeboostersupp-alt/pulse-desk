// tabs16: the chart's BUY / NOT A BUY band (use-verdict-band.ts) replayed off the page's main thread. The live check
// found the "BUY history in this window" line the last thing to change on every stock, fund and index page (683 -> 1,260
// days read 4-6 s after the bars had landed): the replay is about 0.2 s of arithmetic on a laptop, but in slices
// between frames it waited behind every other panel's drawing. Same function, same days, same answer; only where it runs.
import { replayBand, type BandJob } from "./verdict-band-replay.ts";

// tabs26: a job the page has given up on (its bars or its comparison were replaced by newer ones) is dropped if it has not
// begun, so the job the page is waiting for is not queued behind it.
const queue: BandJob[] = [];

function next(): void {
  const job = queue.shift();
  if (!job) return;
  (self as unknown as { postMessage: (x: unknown) => void }).postMessage({ id: job.id, points: replayBand(job) });
}

self.onmessage = (e: MessageEvent<BandJob | { drop: number }>) => {
  const m = e.data;
  if ("drop" in m) {
    const at = queue.findIndex((j) => j.id === m.drop);
    if (at >= 0) queue.splice(at, 1);
    return;
  }
  queue.push(m);
  setTimeout(next, 0);
};
