import { useEffect, useRef, useState } from "react";
import { BUILD_ID } from "@/lib/build-id";
import { AWAY_MS, TAB_SWITCH_EVENT, VERSION_CHECK_MS, versionAction, versionCheckDue, type CheckReason } from "@/lib/version-check";

/**
 * Tells an open page that the site has been updated (2026-12-07). It asks /api/version every five minutes and when
 * the page comes back into view. Coming back after a minute or more away, it reloads at once (nothing is being read
 * on screen); otherwise it shows a bar with a Reload button, so a reload never interrupts someone mid-read.
 * 2026-12-13: a switch to another tab inside the page asks too (at most once a minute) and reloads straight onto the
 * tab chosen when a newer build is out, before the old page asks for code the host no longer serves
 * (src/lib/version-check.ts).
 */
export function NewVersionNotice() {
  const [ready, setReady] = useState(false);
  const hiddenAt = useRef<number | null>(null);
  const lastCheckAt = useRef<number | null>(null);
  useEffect(() => {
    if (BUILD_ID === "dev") return;
    let stopped = false;
    const check = async (reason: CheckReason) => {
      if (!versionCheckDue(reason, lastCheckAt.current, Date.now())) return;
      lastCheckAt.current = Date.now();
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const { build } = (await res.json()) as { build?: unknown };
        if (stopped) return;
        const action = versionAction(BUILD_ID, build, reason);
        if (action === "reload") window.location.reload();
        else if (action === "notice") setReady(true);
      } catch {
        /* offline or the server is busy: try again at the next check */
      }
    };
    const timer = window.setInterval(() => void check("timer"), VERSION_CHECK_MS);
    const onTabSwitch = () => void check("tab-switch");
    window.addEventListener(TAB_SWITCH_EVENT, onTabSwitch);
    const onVisible = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current != null && Date.now() - hiddenAt.current >= AWAY_MS;
      hiddenAt.current = null;
      void check(away ? "back" : "visible");
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(TAB_SWITCH_EVENT, onTabSwitch);
    };
  }, []);
  if (!ready) return null;
  return (
    <div role="status" className="fixed inset-x-0 bottom-0 z-50 flex items-center justify-center gap-3 border-t border-primary/40 bg-surface px-4 py-3 text-sm shadow-lg">
      <span>Pulse Desk has been updated.</span>
      <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-lg border border-primary px-4 font-medium text-primary hover:bg-primary/10">
        Reload
      </button>
    </div>
  );
}
