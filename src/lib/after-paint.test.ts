// node --experimental-strip-types --test src/lib/after-paint.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterPaint, PAINT_FALLBACK_MS, type PaintClock } from "./after-paint.ts";

/** A clock the test moves by hand. `frames: false` is a hidden tab: frame requests are taken and never answered. */
function fakeClock(frames: boolean) {
  let now = 0;
  let id = 0;
  const timers = new Map<number, { at: number; cb: () => void }>();
  const rafs = new Map<number, () => void>();
  const clock: PaintClock = {
    requestAnimationFrame: (cb) => { rafs.set(++id, cb); return id; },
    cancelAnimationFrame: (n) => { rafs.delete(n); },
    setTimeout: (cb, ms) => { timers.set(++id, { at: now + ms, cb }); return id; },
    clearTimeout: (n) => { timers.delete(n as number); },
  };
  const advance = (ms: number) => {
    now += ms;
    if (frames) for (const [k, cb] of [...rafs]) { rafs.delete(k); cb(); }
    for (let pass = 0; pass < 3; pass++) for (const [k, t] of [...timers]) if (t.at <= now) { timers.delete(k); t.cb(); }
  };
  return { clock, advance, pending: () => timers.size + rafs.size };
}

test("a visible tab runs once, after its frame, well before the fallback", () => {
  const { clock, advance } = fakeClock(true);
  let runs = 0;
  afterPaint(() => runs++, clock);
  assert.equal(runs, 0, "nothing runs in the same task");
  advance(16);
  assert.equal(runs, 1);
  advance(PAINT_FALLBACK_MS * 2);
  assert.equal(runs, 1, "the fallback does not run it a second time");
});

test("a hidden tab gets no frame and still runs, when the fallback fires", () => {
  const { clock, advance } = fakeClock(false);
  let runs = 0;
  afterPaint(() => runs++, clock);
  advance(PAINT_FALLBACK_MS - 1);
  assert.equal(runs, 0);
  advance(1);
  assert.equal(runs, 1, "content arrives without any repaint");
});

test("no requestAnimationFrame at all (a server or a bare reader) still runs", () => {
  const { clock, advance } = fakeClock(false);
  delete clock.requestAnimationFrame;
  let runs = 0;
  afterPaint(() => runs++, clock);
  advance(PAINT_FALLBACK_MS);
  assert.equal(runs, 1);
});

test("cancel stops it, before or after the frame", () => {
  for (const frames of [true, false]) {
    const { clock, advance, pending } = fakeClock(frames);
    let runs = 0;
    const cancel = afterPaint(() => runs++, clock);
    cancel();
    assert.equal(pending(), 0, "nothing is left waiting");
    advance(PAINT_FALLBACK_MS * 2);
    assert.equal(runs, 0);
  }
});

test("the page shell uses it and no longer waits on a frame by itself", () => {
  const desk = readFileSync(new URL("../components/desk.tsx", import.meta.url), "utf8");
  assert.match(desk, /afterPaint\(\(\) => setPainted\(true\)\)/);
  assert.match(desk, /afterPaint\(\(\) => setBodyTab\(tab\)\)/);
  const shellPart = desk.slice(desk.indexOf("const [painted, setPainted]"), desk.indexOf("const shell ="));
  assert.ok(!/requestAnimationFrame/.test(shellPart), "the shell's own effects hold no frame request");
});
