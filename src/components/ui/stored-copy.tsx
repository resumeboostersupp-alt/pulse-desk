import { FEED_DEADLINE_MS, withDeadline } from "@/lib/deadline";
import { useEffect, useRef, useState } from "react";
import { browserStore, copyNote, readCopy, writeCopy } from "@/lib/stored-copy";

/**
 * Read a page's list with this browser's last copy shown first (stocks round 5, 2026-12-08). Returns the value (the
 * copy until the fresh read lands), the copy's time while the copy is what is shown (null once fresh), and whether the
 * fresh read is still out. `keep` decides whether a fresh answer is worth keeping (an empty or failed answer is not,
 * and does not replace a good copy on screen: the copy stays, marked with its time).
 */
export function useStoredRead<T>(key: string, ask: () => Promise<T>, keep: (value: T) => boolean = () => true): { value: T | null; copyAt: number | null; loading: boolean; failed: boolean } {
  const [value, setValue] = useState<T | null>(null);
  const [copyAt, setCopyAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const askRef = useRef(ask);
  askRef.current = ask;
  const keepRef = useRef(keep);
  keepRef.current = keep;
  useEffect(() => {
    let alive = true;
    let fresh = false;
    const copy = readCopy<T>(browserStore(), key, Date.now());
    if (copy) {
      setValue(copy.value);
      setCopyAt(copy.at);
    }
    setLoading(true);
    setFailed(false);
    // clientwatch: a read that never answers ends after 45 s (failed, with any kept copy still shown).
    withDeadline(askRef.current(), FEED_DEADLINE_MS, key)
      .then((got) => {
        if (!alive) return;
        fresh = true;
        if (keepRef.current(got)) {
          setValue(got);
          setCopyAt(null);
          writeCopy(browserStore(), key, got, Date.now());
        } else if (!copy) {
          setValue(got);
        }
      })
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
      void fresh;
    };
  }, [key]);
  return { value, copyAt, loading, failed };
}

/** The line under a list shown from this browser's copy. */
export function CopyNote({ at, failed }: { at: number | null; failed?: boolean }) {
  if (at == null) return null;
  return (
    <p role="status" className="text-xs text-muted" suppressHydrationWarning>
      <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-warn align-middle motion-safe:animate-pulse" />
      {failed ? copyNote(at).replace("while the fresh read loads", "; the fresh read failed") : copyNote(at)}
    </p>
  );
}
