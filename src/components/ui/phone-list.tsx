import { useState, type ReactNode } from "react";

/**
 * tabs25: a long list that a phone starts with its first few rows of, and a "Show all" under it; a computer draws every
 * row as before. The rows stay in the page (hidden by a class), so nothing is read again and search still finds them.
 * The classes are written out whole because Tailwind reads them from the source.
 */
const CUT = {
  1: "max-sm:[&>*:nth-child(n+2)]:hidden",
  3: "max-sm:[&>*:nth-child(n+4)]:hidden",
  4: "max-sm:[&>*:nth-child(n+5)]:hidden",
  8: "max-sm:[&>*:nth-child(n+9)]:hidden",
  10: "max-sm:[&>*:nth-child(n+11)]:hidden",
} as const;
export type PhoneFirst = keyof typeof CUT;

/** The class that hides rows past `first` on a phone ("" once opened, or when the list is no longer than one more). */
export const phoneCut = (first: PhoneFirst, total: number, all: boolean): string => (all || total <= first + 1 ? "" : CUT[first]);

export function PhoneList({ first, total, noun, className = "", children }: { first: PhoneFirst; total: number; noun: string; className?: string; children: ReactNode }) {
  const [all, setAll] = useState(false);
  const cut = phoneCut(first, total, all);
  return (
    <>
      <ul className={`${className} ${cut}`}>{children}</ul>
      {cut && (
        <button type="button" onClick={() => setAll(true)} className="min-h-11 w-full px-3 text-left text-sm text-primary sm:hidden" data-phone-more="">
          Show all {total.toLocaleString("en-US")} {noun}
        </button>
      )}
    </>
  );
}
