// Simple / Detailed (plain reading, 2026-12-12). One choice per browser, kept in localStorage and written to
// <html data-reading>, so what Simple hides is hidden by CSS (.detail-only) and nothing is taken out of the page.
// Rules in src/lib/plain/reading-mode.ts.
import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_READING_MODE, READING_KEY } from "@/lib/plain/config";
import { READING_MODES, READING_WORDS, readingModeOf, type ReadingMode } from "@/lib/plain/reading-mode";

const EVENT = "pulse-desk-reading";
const read = (): ReadingMode => {
  try {
    return readingModeOf(window.localStorage.getItem(READING_KEY));
  } catch {
    return DEFAULT_READING_MODE;
  }
};
const subscribe = (fn: () => void) => {
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", fn);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", fn);
  };
};

export function setReadingMode(mode: ReadingMode) {
  try {
    window.localStorage.setItem(READING_KEY, mode);
  } catch {
    // A browser that refuses storage still switches for this visit.
  }
  document.documentElement.dataset.reading = mode;
  window.dispatchEvent(new Event(EVENT));
}

/** The reader's mode. The server and the first paint use the default, so the two never disagree. */
export function useReadingMode(): ReadingMode {
  const mode = useSyncExternalStore(subscribe, () => (document.documentElement.dataset.reading === "detailed" || document.documentElement.dataset.reading === "simple" ? (document.documentElement.dataset.reading as ReadingMode) : read()), () => DEFAULT_READING_MODE);
  return mode;
}

/** Once, in the desk: puts the stored choice on <html> after the first paint. */
export function ReadingModeRoot() {
  useEffect(() => {
    document.documentElement.dataset.reading = read();
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return null;
}

/** The switch. Two real buttons with pressed states, so a keyboard and a screen reader both get it. */
export function ReadingSwitch({ className = "" }: { className?: string }) {
  const mode = useReadingMode();
  return (
    <span role="group" aria-label="How much detail to show" className={`inline-flex shrink-0 overflow-hidden rounded-md border border-border bg-surface text-xs ${className}`} data-reading-switch="">
      {READING_MODES.map((m) => (
        <button key={m} type="button" aria-pressed={mode === m} title={READING_WORDS[m].hint} onClick={() => setReadingMode(m)} className={`min-h-9 px-2.5 ${mode === m ? "bg-surface-3 font-semibold text-fg shadow-[inset_0_-2px_0_var(--color-primary)]" : "text-muted hover:text-fg"}`}>
          {READING_WORDS[m].label}
        </button>
      ))}
    </span>
  );
}
