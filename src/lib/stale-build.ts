// A page left open across a deploy still asks for the old build's code chunks, which the host no longer serves, and
// the first tab that needs one ("Failed to fetch dynamically imported module") used to replace the whole page with
// "Something went wrong" (debug 2026-12-07, seen on the Exploder tab after a deploy). Vite announces each such failure
// as a "vite:preloadError" event; components/stale-build-reload.tsx answers it with one reload, which loads the new
// build on the same tab (the tab is in the address). Pure rule here, tested in stale-build.test.ts.

/** sessionStorage key holding when this tab last reloaded for a missing chunk. */
export const STALE_RELOAD_KEY = "pulse-desk-stale-reload-at";
/** No second reload inside this window, so a chunk that is missing for another reason cannot loop the page. */
export const STALE_RELOAD_GAP_MS = 60_000;

/** Whether to reload now, given when this tab last reloaded for a missing chunk (null or unreadable: never). */
export function shouldReloadForStaleChunk(now: number, lastAt: string | null): boolean {
  const last = lastAt == null ? NaN : Number(lastAt);
  return !Number.isFinite(last) || now - last > STALE_RELOAD_GAP_MS || last > now;
}

// 2026-12-12: the reload above only ran once React was running. During a deploy the page's FIRST script can be the one
// that is missing, and then nothing ran at all: the page sat on its "Loading…" shell with no message. The guard below
// is plain script text placed first in <head> (src/routes/__root.tsx), so it is listening before any site script is
// asked for. It answers three things: a <script> or preload link under /assets/ that failed to load, Vite's
// "vite:preloadError", and a rejected import() of a module. Each time it shows "The site was updated: reload" with a
// button; the first time inside the gap it also reloads by itself, to an address with a fresh `_r` figure so no kept
// copy of the page is reused. A second failure inside the gap only shows the bar: never a loop.

/** The query figure added to the reloaded address, and removed again once the page is up. */
export const STALE_RELOAD_PARAM = "_r";
/** What the bar says. */
export const STALE_NOTICE_TEXT = "The site was updated: reload";

/** The address to reload to: the same page with a fresh `_r`. */
export function staleReloadUrl(href: string, now: number): string {
  const url = new URL(href);
  url.searchParams.set(STALE_RELOAD_PARAM, String(now));
  return url.toString();
}

/** The address without `_r`, or null when it has none (nothing to tidy). */
export function withoutReloadParam(href: string): string | null {
  const url = new URL(href);
  if (!url.searchParams.has(STALE_RELOAD_PARAM)) return null;
  url.searchParams.delete(STALE_RELOAD_PARAM);
  return url.toString();
}

/** A rejected import() of a code chunk, as Chrome, Firefox and Safari word it. */
export function isChunkLoadMessage(message: unknown): boolean {
  return typeof message === "string" && /dynamically imported module|Importing a module script failed|Failed to load module script/i.test(message);
}

/** One of the site's own built files (the only ones a deploy replaces). */
export function isSiteAsset(url: unknown, origin: string): boolean {
  return typeof url === "string" && url.startsWith(`${origin}/assets/`);
}

/** The guard, as script text for an inline <script>. No imports, old-browser syntax, theme colours with plain fallbacks. */
export const STALE_BUILD_HEAD_SCRIPT = `(function(){
var K=${JSON.stringify(STALE_RELOAD_KEY)},G=${STALE_RELOAD_GAP_MS},P=${JSON.stringify(STALE_RELOAD_PARAM)},T=${JSON.stringify(STALE_NOTICE_TEXT)};
if(window.__pdStaleGuard)return;window.__pdStaleGuard=true;
function recent(){try{var v=Number(sessionStorage.getItem(K));var n=Date.now();return isFinite(v)&&v>0&&v<=n&&n-v<=G}catch(e){return true}}
function go(){try{sessionStorage.setItem(K,String(Date.now()))}catch(e){}var u=new URL(location.href);u.searchParams.set(P,String(Date.now()));location.replace(u.toString())}
function bar(){if(document.getElementById("pd-stale"))return;var d=document.createElement("div");d.id="pd-stale";d.setAttribute("role","alert");
d.style.cssText="position:fixed;left:0;right:0;bottom:0;z-index:2147483647;display:flex;gap:12px;align-items:center;justify-content:center;padding:12px 16px;font:14px/1.4 system-ui,sans-serif;background:var(--color-surface,Canvas);color:var(--color-fg,CanvasText);border-top:1px solid var(--color-primary,GrayText)";
var s=document.createElement("span");s.textContent=T;d.appendChild(s);
var b=document.createElement("button");b.type="button";b.textContent="Reload";b.style.cssText="min-height:44px;padding:0 16px;border-radius:8px;border:1px solid var(--color-primary,GrayText);background:transparent;color:inherit;font:inherit;cursor:pointer";b.onclick=go;d.appendChild(b);
(document.body||document.documentElement).appendChild(d)}
function fail(){var again=recent();if(document.body)bar();else document.addEventListener("DOMContentLoaded",bar);if(!again){var ok=true;try{sessionStorage.setItem(K,String(Date.now()))}catch(e){ok=false}if(ok)go()}}
window.addEventListener("error",function(e){var t=e&&e.target;if(!t||t===window||!t.tagName)return;var u=t.tagName==="SCRIPT"?t.src:(t.tagName==="LINK"&&/modulepreload|stylesheet/.test(t.rel||"")?t.href:"");if(u&&String(u).indexOf(location.origin+"/assets/")===0)fail()},true);
window.addEventListener("vite:preloadError",function(e){if(e&&e.preventDefault)e.preventDefault();fail()});
window.addEventListener("unhandledrejection",function(e){var r=e&&e.reason;var m=r&&(r.message||String(r))||"";if(/dynamically imported module|Importing a module script failed|Failed to load module script/i.test(m))fail()});
})();`;
