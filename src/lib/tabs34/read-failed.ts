// tabs34: the words of the one failed-read line (ReadFailed in src/components/ui/states.tsx). A list whose read failed
// says that it failed and how to ask again; it never says the list "is not built yet" or that there is "no list".

/** "Today's 10" -> "Today's 10 could not be read just now; reloading the page asks again." */
export function readFailedText(what: string): string {
  const w = what.trim().replace(/[.\s]+$/, "");
  return `${w.charAt(0).toUpperCase()}${w.slice(1)} could not be read just now; reloading the page asks again.`;
}
