// One shared, light poll per question per browser tab (fresh1, owner 2026-12-14: "updating in real time"). Every
// component that asks the same key shares one timer and one answer; the poll is paused while the tab is hidden and
// catches up at once when it is shown again if a read fell due meanwhile. A failed read keeps the last answer.
//
// The timers, the clock and the page's visibility are injected, so the rules are tested without a browser
// (visible-poll.test.ts). use-visible-poll.ts is the React side.

export type PollDeps = {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  /** Whether the page is shown now. */
  visible: () => boolean;
  /** Calls fn whenever the page is shown or hidden; returns a function that stops listening. */
  onVisibility: (fn: () => void) => () => void;
};

/** The answer a subscriber sees: undefined while the first read is out, null when it failed with nothing kept. */
export type PollValue<T> = T | null | undefined;

/**
 * Stored lists change only when the collector writes them, inside the database window (the first ten minutes of each
 * half hour, tick-window.ts). A page that re-read them on its own clock would wake the database between windows (paid
 * compute), so their poll is aligned: it reads at WINDOW_READ_MINUTE past each half hour, when the database has just
 * been awake for the collector and the window's writes are in. Price polls (server memory, edge-cached) are not aligned.
 */
export const WINDOW_READ_MINUTE = 11;
const HALF_HOUR = 30 * 60_000;

/** The first moment at or after `t` that is WINDOW_READ_MINUTE past a half hour (UTC). Pure. */
export function alignToWindow(t: number): number {
  const base = Math.floor(t / HALF_HOUR) * HALF_HOUR + WINDOW_READ_MINUTE * 60_000;
  return base >= t ? base : base + HALF_HOUR;
}

/** When a key's next read falls due: a cadence after the last read, aligned to the window when asked. Pure. */
export function nextDueAt(lastAt: number | null, everyMs: number, aligned: boolean): number {
  if (lastAt == null) return -Infinity;
  const t = lastAt + everyMs;
  return aligned ? alignToWindow(t) : t;
}

type Job = {
  read: () => Promise<unknown>;
  everyMs: number;
  aligned: boolean;
  value: unknown;
  /** When the last read finished (ok or failed), ms; null before the first. */
  lastAt: number | null;
  inflight: boolean;
  timer: unknown;
  subs: Set<(v: unknown) => void>;
};

/** Whether a read is due: never read, or its next due moment has come. Pure. */
export function readDue(lastAt: number | null, now: number, everyMs: number, aligned = false): boolean {
  return now >= nextDueAt(lastAt, everyMs, aligned);
}

export type Poller = {
  /** Watch `key`, read by `read` every `everyMs` while shown. Returns the stop function. */
  subscribe<T>(key: string, read: () => Promise<T | null>, everyMs: number, onValue: (v: PollValue<T>) => void, opts?: { aligned?: boolean; /** The answer already on screen (read by the page on load): no first read. */ seededAt?: number | null }): () => void;
  /** The current answer for a key (for a component's first paint). */
  peek<T>(key: string): PollValue<T>;
  /** How many timers are running (tests). */
  running(): number;
  /** Read every watched key now (the page's refresh button). */
  refreshAll(): void;
};

export function createPoller(deps: PollDeps): Poller {
  const jobs = new Map<string, Job>();

  const schedule = (key: string, job: Job) => {
    if (job.timer != null) deps.clearTimer(job.timer);
    job.timer = null;
    if (!job.subs.size || !deps.visible()) return;
    const wait = Math.max(0, nextDueAt(job.lastAt, job.everyMs, job.aligned) - deps.now());
    job.timer = deps.setTimer(() => {
      job.timer = null;
      void run(key, job);
    }, wait);
  };

  const run = async (key: string, job: Job) => {
    if (job.inflight || !job.subs.size || !deps.visible()) return;
    job.inflight = true;
    let got: unknown = undefined;
    try {
      got = await job.read();
    } catch {
      got = null;
    }
    job.inflight = false;
    job.lastAt = deps.now();
    // A failed or empty read keeps what is on screen; null only when nothing was ever read.
    job.value = got ?? job.value ?? null;
    for (const s of job.subs) s(job.value);
    schedule(key, job);
  };

  const stopVisibility = deps.onVisibility(() => {
    for (const [key, job] of jobs) {
      if (!job.subs.size) continue;
      if (!deps.visible()) {
        if (job.timer != null) deps.clearTimer(job.timer);
        job.timer = null;
      } else if (readDue(job.lastAt, deps.now(), job.everyMs, job.aligned)) {
        void run(key, job);
      } else {
        schedule(key, job);
      }
    }
  });
  void stopVisibility;

  return {
    subscribe(key, read, everyMs, onValue, opts) {
      let job = jobs.get(key);
      if (!job) {
        job = { read, everyMs, aligned: !!opts?.aligned, value: undefined, lastAt: opts?.seededAt ?? null, inflight: false, timer: null, subs: new Set() };
        jobs.set(key, job);
      }
      // The shortest cadence any watcher asks for wins; the newest read function is used.
      job.read = read;
      job.everyMs = job.subs.size ? Math.min(job.everyMs, everyMs) : everyMs;
      const cb = onValue as (v: unknown) => void;
      job.subs.add(cb);
      if (job.value !== undefined) cb(job.value);
      if (readDue(job.lastAt, deps.now(), job.everyMs, job.aligned) && deps.visible()) void run(key, job);
      else schedule(key, job);
      const j = job;
      return () => {
        j.subs.delete(cb);
        if (!j.subs.size && j.timer != null) {
          deps.clearTimer(j.timer);
          j.timer = null;
        }
      };
    },
    peek<T>(key: string) {
      return jobs.get(key)?.value as PollValue<T>;
    },
    running() {
      let n = 0;
      for (const j of jobs.values()) if (j.timer != null) n++;
      return n;
    },
    refreshAll() {
      for (const [key, job] of jobs) if (job.subs.size) void run(key, job);
    },
  };
}

let shared: Poller | null = null;

/** The browser tab's one poller; null on the server. */
export function sharedPoller(): Poller | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  if (!shared) {
    shared = createPoller({
      now: () => Date.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (h) => window.clearTimeout(h as number),
      visible: () => document.visibilityState !== "hidden",
      onVisibility: (fn) => {
        document.addEventListener("visibilitychange", fn);
        return () => document.removeEventListener("visibilitychange", fn);
      },
    });
  }
  return shared;
}
