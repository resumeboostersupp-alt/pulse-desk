// When an open page asks the server which build it is running (/api/version), and what it does with the answer.
//
// 2026-12-13 (tabs1-0): the check used to run only every five minutes and when the page came back into view. A page
// left open across a deploy and then used without leaving it (a click on another tab in the menu) went on asking for
// the old build's code chunks, which the host no longer serves. Now a switch to another tab inside the page also asks,
// at most once a minute, and when a newer build is out the page reloads at once: the address already names the tab
// just chosen and nothing is being read yet, so the reload loses nothing. Pure rules here, tested in
// version-check.test.ts; components/new-version-notice.tsx does the asking.
import { isNewerBuild } from "./build-id.ts";

/** Sent by the page (components/desk.tsx) each time the open tab changes inside it. */
export const TAB_SWITCH_EVENT = "pulse-desk:tab-switch";
/** The regular check. */
export const VERSION_CHECK_MS = 5 * 60_000;
/** A tab switch asks no more often than this. */
export const TAB_SWITCH_CHECK_GAP_MS = 60_000;
/** Back after this long in another browser tab or app: reload straight away instead of asking. */
export const AWAY_MS = 60_000;

export type CheckReason = "timer" | "visible" | "back" | "tab-switch";

/** Whether a check for this reason is due, given when the last one started (null: never). */
export function versionCheckDue(reason: CheckReason, lastAt: number | null, now: number): boolean {
  if (reason !== "tab-switch") return true;
  return lastAt == null || now - lastAt >= TAB_SWITCH_CHECK_GAP_MS || lastAt > now;
}

/**
 * What to do with the server's answer. A newer build reloads at once when nothing is being read (back from away, or a
 * tab just switched); otherwise it shows the "updated" bar, so a reload never interrupts someone mid-read.
 */
export function versionAction(mine: string, server: unknown, reason: CheckReason): "none" | "notice" | "reload" {
  if (!isNewerBuild(mine, server)) return "none";
  return reason === "back" || reason === "tab-switch" ? "reload" : "notice";
}
