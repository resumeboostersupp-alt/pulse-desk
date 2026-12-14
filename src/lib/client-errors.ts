// Browser error reporting (clientwatch, owner 2026-12-14). On 12-14 the owner saw, on desktop Chrome, the Today page
// stuck on "Reading…", nothing clickable and "The site was updated: reload", and the live check (a headless browser
// with service workers blocked, signed out) could not reproduce it: the site recorded nothing from real browsers. This
// file is the rule for what a browser sends and what the server keeps:
//
//  - The reporter is plain script text first in <head> (src/routes/__root.tsx, before the stale-build guard), so it
//    hears errors before React loads. It sends window errors, unhandled rejections, failed /assets/ loads, the error
//    page's error (React's boundary), server-function failures and calls slower than SLOW_CALL_MS, the stale bar showing
//    and its reloads, and a page whose React never started (HYDRATION_WAIT_MS after load).
//  - Each report: the build id, the path and the tab name (no other query), a message and stack cut to 2 KB with every
//    address's query and fragment removed and anything shaped like an e-mail replaced, a user-agent family (never the
//    full string), whether a service worker controls the page, whether a family member is signed in (a yes/no only) and
//    the browser's own clock. No cookie, no name, no account id.
//  - A random id kept in this browser's localStorage counts "how many browsers" an error reached. It is never linked to
//    a person; the server keeps only a 16-hex hash of it.
//  - At most BROWSER_PER_MIN reports a minute from one browser (counted in the browser) and SERVER_PER_MIN a minute from
//    one address and one browser id (counted on the server). Rows are kept KEEP_DAYS days.
//  - /api/health and Sources › Data status show the last hour and day grouped by message and build, newest first;
//    health turns amber when AMBER_BROWSERS or more browsers sent the same error inside an hour (never part of "ok").
// Pure; tested in client-errors.test.ts.

export const CLIENT_ERRORS_PATH = "/api/client-errors";
export const TEXT_MAX = 2048;
export const BROWSER_PER_MIN = 20;
export const SERVER_PER_MIN = 20;
export const KEEP_DAYS = 30;
export const AMBER_BROWSERS = 5;
/** A server function slower than this is reported once (it is not cancelled). */
export const SLOW_CALL_MS = 20_000;
/** A page whose React has not started this long after load is reported. */
export const HYDRATION_WAIT_MS = 20_000;
/** The same kind and message at most this often per page view. */
export const SAME_PER_PAGE = 3;
export const BODY_MAX_BYTES = 8192;

export const KINDS = ["error", "rejection", "asset", "chunk", "boundary", "serverfn-failed", "serverfn-slow", "stale-bar", "stale-reload", "hydration", "section-timeout"] as const;
export type ClientErrorKind = (typeof KINDS)[number];

export const KIND_WORDS: Record<ClientErrorKind, string> = {
  error: "page error",
  rejection: "unhandled rejection",
  asset: "a site file did not load",
  chunk: "a code chunk did not load",
  boundary: "the error page was shown",
  "serverfn-failed": "a server call failed",
  "serverfn-slow": "a server call was slow",
  "stale-bar": "the 'site was updated' bar showed",
  "stale-reload": "a reload after a deploy",
  hydration: "the page did not start",
  "section-timeout": "a section's read timed out",
};

/** The user-agent family: browser and desktop/mobile, never the full string (no version, no device model). */
export function uaFamily(ua: unknown): string {
  if (typeof ua !== "string" || !ua) return "unknown";
  const mobile = /Mobi|Android|iPhone|iPad/i.test(ua) ? "mobile" : "desktop";
  const name = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung"
        : /Firefox\/|FxiOS/.test(ua)
          ? "Firefox"
          : /CriOS|Chrome\/|Chromium/.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : /HeadlessChrome/.test(ua)
                ? "Chrome"
                : "other";
  return `${/HeadlessChrome/.test(ua) ? "Headless " : ""}${name} ${mobile}`;
}

/** Text with every address's query and fragment removed, e-mail shapes replaced, cut to TEXT_MAX characters. */
export function scrubText(text: unknown, max = TEXT_MAX): string {
  if (typeof text !== "string") return "";
  return text
    // A query or fragment ends at a space, a quote, a bracket or the ":line:column" a stack puts after a file.
    .replace(/(https?:\/\/[^\s?#"'<>()]*)[?#][^\s"'<>():]*/gi, "$1")
    .replace(/(^|[\s("'])(\/[^\s?#"'<>()]*)\?[^\s"'<>():]*/g, "$1$2")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[e-mail]")
    .replace(/\u0000/g, "")
    .slice(0, max);
}

/** The path alone (no query, no fragment), at most 120 characters. */
export function cleanPath(path: unknown): string {
  if (typeof path !== "string" || !path.startsWith("/")) return "";
  return path.split(/[?#]/)[0].slice(0, 120);
}

const TAB_RE = /^[a-z0-9-]{1,32}$/;
const BUILD_RE = /^[A-Za-z0-9._-]{1,64}$/;
const CLIENT_RE = /^[A-Za-z0-9-]{8,64}$/;

export type CleanReport = {
  kind: ClientErrorKind;
  build: string;
  path: string;
  tab: string;
  message: string;
  stack: string;
  ua: string;
  sw: boolean;
  signedIn: boolean;
  client: string;
  clientAt: string | null;
};

/**
 * A browser's report, checked again on the server: unknown kinds and empty messages are dropped (null), every field is
 * cut and cleaned, the user agent is taken from the request (only its family is kept), the browser's clock is kept only
 * within a day of the server's.
 */
export function cleanReport(raw: unknown, ctx: { ua: string | null; now: number }): CleanReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.kind !== "string" || !(KINDS as readonly string[]).includes(r.kind)) return null;
  const message = scrubText(r.message).trim();
  if (!message) return null;
  const at = typeof r.at === "number" && Number.isFinite(r.at) && Math.abs(r.at - ctx.now) < 86_400_000 ? new Date(r.at).toISOString() : null;
  return {
    kind: r.kind as ClientErrorKind,
    build: typeof r.build === "string" && BUILD_RE.test(r.build) ? r.build : "unknown",
    path: cleanPath(r.path),
    tab: typeof r.tab === "string" && TAB_RE.test(r.tab) ? r.tab : "",
    message,
    stack: scrubText(r.stack),
    ua: uaFamily(ctx.ua),
    sw: r.sw === true,
    signedIn: r.signedIn === true,
    client: typeof r.client === "string" && CLIENT_RE.test(r.client) ? r.client : "none",
    clientAt: at,
  };
}

// ---------------------------------------------------------------- the summary health and Data status show

export type StoredError = { at: string; kind: string; build: string; message: string; browser: string; path: string; tab: string; ua: string; sw: boolean };

export type ErrorGroup = { kind: string; message: string; build: string; reports: number; browsers: number; newest: string; paths: string[]; uas: string[]; sw: number };

export type ClientErrorsSummary = {
  level: "green" | "amber";
  hour: { reports: number; browsers: number };
  day: { reports: number; browsers: number };
  /** Groups of the last day by kind, message and build, newest first (at most 40). */
  groups: ErrorGroup[];
  /** The groups that made the level amber: AMBER_BROWSERS or more browsers inside the last hour. */
  widespread: Array<{ kind: string; message: string; browsers: number }>;
  text: string;
};

const browsersOf = (rows: StoredError[]) => new Set(rows.map((r) => r.browser || `row:${r.at}`)).size;

/** The summary as health and Data status read it, with why it could not be read. */
export type ClientErrorsBlock = ClientErrorsSummary & { unavailable: string | null };

export function summarizeClientErrors(rows: readonly StoredError[], now: number): ClientErrorsSummary {
  const dayRows = rows.filter((r) => now - Date.parse(r.at) <= 86_400_000);
  const hourRows = dayRows.filter((r) => now - Date.parse(r.at) <= 3_600_000);
  const byGroup = new Map<string, StoredError[]>();
  for (const r of dayRows) {
    const k = `${r.kind}\u0001${r.message.slice(0, 300)}\u0001${r.build}`;
    const list = byGroup.get(k);
    if (list) list.push(r);
    else byGroup.set(k, [r]);
  }
  const groups: ErrorGroup[] = [...byGroup.values()]
    .map((list) => {
      const newest = list.reduce((a, b) => (Date.parse(b.at) > Date.parse(a) ? b.at : a), list[0].at);
      return {
        kind: list[0].kind,
        message: list[0].message.slice(0, 300),
        build: list[0].build,
        reports: list.length,
        browsers: browsersOf(list),
        newest,
        paths: [...new Set(list.map((r) => (r.tab ? `${r.path}?tab=${r.tab}` : r.path)))].slice(0, 5),
        uas: [...new Set(list.map((r) => r.ua))].slice(0, 5),
        sw: list.filter((r) => r.sw).length,
      };
    })
    .sort((a, b) => Date.parse(b.newest) - Date.parse(a.newest))
    .slice(0, 40);
  // "The same error" across builds: kind and message, whatever build sent it.
  const hourByMessage = new Map<string, StoredError[]>();
  for (const r of hourRows) {
    const k = `${r.kind}\u0001${r.message.slice(0, 300)}`;
    const list = hourByMessage.get(k);
    if (list) list.push(r);
    else hourByMessage.set(k, [r]);
  }
  const widespread = [...hourByMessage.values()]
    .map((list) => ({ kind: list[0].kind, message: list[0].message.slice(0, 300), browsers: browsersOf(list) }))
    .filter((g) => g.browsers >= AMBER_BROWSERS)
    .sort((a, b) => b.browsers - a.browsers);
  const level = widespread.length ? "amber" : "green";
  const hour = { reports: hourRows.length, browsers: browsersOf(hourRows) };
  const day = { reports: dayRows.length, browsers: browsersOf(dayRows) };
  const text = widespread.length
    ? `${widespread[0].browsers} browsers sent the same error in the last hour: ${widespread[0].message.slice(0, 120)}`
    : day.reports
      ? `${hour.reports} browser error report${hour.reports === 1 ? "" : "s"} in the last hour, ${day.reports} in the last day (${day.browsers} browser${day.browsers === 1 ? "" : "s"}); none reached ${AMBER_BROWSERS} browsers in an hour.`
      : "No browser error reports in the last day.";
  return { level, hour, day, groups, widespread, text };
}

// ---------------------------------------------------------------- the reporter, as script text for <head>

/** localStorage key of this browser's random id (not linked to any account). */
export const CLIENT_ID_KEY = "pulse-desk-client-id";
/** localStorage key of the last minute's send times (the browser's own limit). */
export const SENT_TIMES_KEY = "pulse-desk-client-errors-sent";

/**
 * The reporter as script text for an inline <script>, first in <head>. No imports, old-browser syntax. It defines
 * window.__pdReport(kind, message, stack), which the stale-build guard and React's error page call too. React sets
 * window.__pdHydrated once it runs and window.__pdSignedIn when the family badge finds a signed-in name.
 */
export function clientErrorHeadScript(build: string): string {
  const b = BUILD_RE.test(build) ? build : "unknown";
  return `(function(){
if(window.__pdReport)return;
var U=${JSON.stringify(CLIENT_ERRORS_PATH)},B=${JSON.stringify(b)},IK=${JSON.stringify(CLIENT_ID_KEY)},SK=${JSON.stringify(SENT_TIMES_KEY)},MAX=${BROWSER_PER_MIN},SAME=${SAME_PER_PAGE},SLOW=${SLOW_CALL_MS},HW=${HYDRATION_WAIT_MS};
var mem=[],seen={},idMem="";
function cid(){try{var v=localStorage.getItem(IK);if(!v||!/^[A-Za-z0-9-]{8,64}$/.test(v)){v=(typeof crypto!=="undefined"&&crypto.randomUUID)?crypto.randomUUID():(Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,12));localStorage.setItem(IK,v)}return v}catch(e){if(!idMem)idMem="m-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,10);return idMem}}
function allow(){var n=Date.now(),list=mem;try{list=JSON.parse(localStorage.getItem(SK)||"[]")}catch(e){}if(!Array.isArray(list))list=[];var keep=[];for(var i=0;i<list.length;i++)if(typeof list[i]==="number"&&n-list[i]<60000&&list[i]<=n)keep.push(list[i]);if(keep.length>=MAX)return false;keep.push(n);mem=keep;try{localStorage.setItem(SK,JSON.stringify(keep))}catch(e){}return true}
function tab(){try{var t=new URLSearchParams(location.search).get("tab");return t&&/^[a-z0-9-]{1,32}$/.test(t)?t:""}catch(e){return ""}}
function cut(s){s=s==null?"":String(s);return s.length>2048?s.slice(0,2048):s}
var of=window.fetch;
function send(kind,msg,stack){try{msg=cut(msg);if(!msg)return;var k=kind+"|"+msg.slice(0,200);seen[k]=(seen[k]||0)+1;if(seen[k]>SAME)return;if(!allow())return;
var body=JSON.stringify({kind:kind,build:B,path:location.pathname,tab:tab(),message:msg,stack:cut(stack),sw:!!(navigator.serviceWorker&&navigator.serviceWorker.controller),signedIn:window.__pdSignedIn===true,client:cid(),at:Date.now()});
var ok=false;try{if(navigator.sendBeacon)ok=navigator.sendBeacon(U,new Blob([body],{type:"text/plain"}))}catch(e){ok=false}
if(!ok&&of)of.call(window,U,{method:"POST",body:body,headers:{"content-type":"text/plain"},keepalive:true,credentials:"same-origin"}).catch(function(){})}catch(e){}}
window.__pdReport=send;
var CH=/dynamically imported module|Importing a module script failed|Failed to load module script/i;
window.addEventListener("error",function(e){var t=e&&e.target;if(t&&t!==window&&t.tagName){var u=t.tagName==="SCRIPT"?t.src:(t.tagName==="LINK"?t.href:"");if(u&&String(u).indexOf(location.origin+"/assets/")===0)send("asset","failed to load "+t.tagName.toLowerCase()+" "+String(u).slice(location.origin.length).split("?")[0],"");return}
var m=e&&(e.message||(e.error&&e.error.message))||"";if(!m)return;var where=e.filename?(" at "+String(e.filename).split("?")[0].replace(location.origin,"")+":"+(e.lineno||0)):"";send(/hydrat/i.test(m)?"hydration":(CH.test(m)?"chunk":"error"),m+where,e.error&&e.error.stack)},true);
window.addEventListener("unhandledrejection",function(e){var r=e&&e.reason;var m=r&&(r.message||String(r))||"unhandled rejection";send(CH.test(m)?"chunk":"rejection",m,r&&r.stack)});
if(of){window.fetch=function(input,init){var p=of.apply(this,arguments);try{var u=typeof input==="string"?input:(input&&input.url)||"";var path=u.indexOf(location.origin)===0?u.slice(location.origin.length):u;if(path.indexOf("/_serverFn")===0){var fn=path.split("?")[0].slice(0,160),done=false;var t=setTimeout(function(){if(!done)send("serverfn-slow",fn+" had not answered after "+Math.round(SLOW/1000)+" s","")},SLOW);
p.then(function(r){done=true;clearTimeout(t);if(r&&r.status>=500)send("serverfn-failed",fn+" answered HTTP "+r.status,"")},function(err){done=true;clearTimeout(t);var m=err&&(err.message||String(err))||"failed";if(!/abort/i.test(m))send("serverfn-failed",fn+" failed: "+m,"")})}}catch(e){}return p}}
function watch(){setTimeout(function(){if(!window.__pdHydrated)send("hydration","the page had not started "+Math.round(HW/1000)+" s after it loaded (nothing on it can be pressed)","readyState="+document.readyState+" visible="+(document.visibilityState||""))},HW)}
if(document.readyState==="complete")watch();else window.addEventListener("load",watch);
})();`;
}
