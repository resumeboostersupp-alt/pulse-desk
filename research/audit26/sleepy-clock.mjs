// audit26 failing-first harness (not a test, not loaded by any suite): node --import this file makes Date.now() move
// SLEEPY_MS further on every call (default 60,000 ms), as a loaded machine or a Mac asleep mid-run does to the wall
// clock. A test that reads a budget on the wall clock fails under it; one on its own virtual clock does not.
const step = Number(process.env.SLEEPY_MS ?? 60_000);
const real = Date.now;
let k = 0;
Date.now = () => real() + step * ++k;
