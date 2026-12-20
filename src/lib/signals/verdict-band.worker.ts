// tabs16: the chart's BUY / NOT A BUY band (use-verdict-band.ts) replayed off the page's main thread. The live check
// found the "BUY history in this window" line the last thing to change on every stock, fund and index page (683 -> 1,260
// days read 4-6 s after the bars had landed): the replay is about 0.2 s of arithmetic on a laptop, but in slices
// between frames it waited behind every other panel's drawing. Same function, same days, same answer; only where it runs.
import { replayBand, type BandJob } from "./verdict-band-replay.ts";

self.onmessage = (e: MessageEvent<BandJob>) => {
  (self as unknown as { postMessage: (x: unknown) => void }).postMessage({ id: e.data.id, points: replayBand(e.data) });
};
