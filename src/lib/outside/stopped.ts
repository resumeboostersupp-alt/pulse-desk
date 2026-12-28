// Sources a question's page used to show and this site no longer reads (bp15, 2026-12-28). Each one is also on the
// refused-host gate (ingest/refused-hosts.ts), so no route can ask it. This list does the two things the gate cannot:
// it drops a figure stored before the stop, so no old one is shown, and it gives the page one plain sentence on the
// questions where the figure used to stand. Pure: no request is made here.
import type { OutsideQuestion, OutsideRead } from "./types.ts";
import { isMensGame } from "./college-hoops.ts";

export type StoppedSource = { /** OutsideRead.id of its old reads. */ id: string; host: string; name: string; since: string; applies: (q: OutsideQuestion) => boolean; text: string };

export const STOPPED_SOURCES: readonly StoppedSource[] = [
  {
    id: "torvik-trank",
    host: "barttorvik.com",
    name: "T-Rank",
    since: "2026-12-28",
    applies: isMensGame,
    text: "T-Rank, a college basketball rating, is no longer read here: its publisher asks programs not to read the file its win chances came from.",
  },
];

const onHost = (url: unknown, host: string): boolean => {
  try {
    const h = new URL(String(url)).hostname.toLowerCase();
    return h === host || h.endsWith(`.${host}`);
  } catch {
    return false;
  }
};

/** True when a read (perhaps one stored earlier) came from a source this site has stopped reading: it is not shown. */
export function fromStopped(r: Pick<OutsideRead, "id" | "url">): boolean {
  return STOPPED_SOURCES.some((s) => r.id === s.id || onHost(r.url, s.host));
}

/** The sentences a question's page shows for the stopped sources that used to speak on such a question. */
export function stoppedNotes(q: OutsideQuestion): string[] {
  return STOPPED_SOURCES.filter((s) => s.applies(q)).map((s) => s.text);
}
