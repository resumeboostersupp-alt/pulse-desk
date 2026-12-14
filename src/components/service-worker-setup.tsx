// Registers the service worker once the page has loaded (nextlevel bet 7; public/sw.js, src/lib/service-worker.ts).
// Nothing is registered in development or when the build is unknown; with SW_ON false every worker is removed.
// Draws nothing.
import { useEffect } from "react";
import { BUILD_ID } from "@/lib/build-id";
import { SW_ON, swUrl } from "@/lib/service-worker";

export function ServiceWorkerSetup() {
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    if (!SW_ON) {
      void sw.getRegistrations().then((regs) => Promise.all(regs.map((r) => r.unregister()))).catch(() => {});
      return;
    }
    const url = swUrl(BUILD_ID);
    if (!url) return;
    const go = () => void sw.register(url, { scope: "/" }).catch(() => {});
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    return () => window.removeEventListener("load", go);
  }, []);
  return null;
}
