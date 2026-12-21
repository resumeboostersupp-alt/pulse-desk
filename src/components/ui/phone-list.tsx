import { useState, type ReactNode } from "react";

/**
 * tabs25: a long list that a phone starts with its first few rows of, and a "Show all" under it; a computer draws every
 * row as before. The rows stay in the page (hidden by a class), so nothing is read again and search still finds them.
 * The classes are written out whole because Tailwind reads them from the source.
 */
const CUT = {
  1: "max-sm:[&>*:nth-child(n+2)]:hidden",
  2: "max-sm:[&>*:nth-child(n+3)]:hidden",
  3: "max-sm:[&>*:nth-child(n+4)]:hidden",
  4: "max-sm:[&>*:nth-child(n+5)]:hidden",
  5: "max-sm:[&>*:nth-child(n+6)]:hidden",
  8: "max-sm:[&>*:nth-child(n+9)]:hidden",
  10: "max-sm:[&>*:nth-child(n+11)]:hidden",
} as const;
export type PhoneFirst = keyof typeof CUT;

/** The class that hides rows past `first` on a phone ("" once opened, or when the list is no longer than one more). */
export const phoneCut = (first: PhoneFirst, total: number, all: boolean): string => (all || total <= first + 1 ? "" : CUT[first]);

export function PhoneList({ first, total, noun, className = "", as: Tag = "ul", after, open = false, children }: { /** Draws every row whatever the reader has pressed (a link to one of them). */ open?: boolean; first: PhoneFirst; total: number; noun: string; className?: string; /** tabs27: a ranked list keeps its <ol>, a grid of cards its <div>. */ as?: "ul" | "ol" | "div"; /** The list's own "show more" for every width: a phone sees it once the rows here are open, never two buttons at once. */ after?: ReactNode; children: ReactNode }) {
  const [all, setAll] = useState(false);
  const cut = phoneCut(first, total, all || open);
  return (
    <>
      <Tag className={`${className} ${cut}`}>{children}</Tag>
      {cut && (
        <button type="button" onClick={() => setAll(true)} className="min-h-11 w-full px-3 text-left text-sm text-primary sm:hidden" data-phone-more="">
          Show all {total.toLocaleString("en-US")} {noun}
        </button>
      )}
      {after && <div className={cut ? "max-sm:hidden" : ""}>{after}</div>}
    </>
  );
}

/**
 * tabs26: the same for a table's rows, any number of them first: put `rowClass(i)` on row i and `more` under the table.
 * The class is styles.css's own `phone-cut`, not a Tailwind one: inside a WideTable the phone card's display rule beats
 * a layered utility, so a "hidden" class there hides nothing.
 */
export function usePhoneRows(first: number, total: number, noun: string): { rowClass: (i: number) => string; more: ReactNode } {
  const [all, setAll] = useState(false);
  const cut = !all && total > first + 1;
  return {
    rowClass: (i) => (cut && i >= first ? "phone-cut" : ""),
    more: cut ? (
      <button type="button" onClick={() => setAll(true)} className="min-h-11 w-full px-3 text-left text-sm text-primary sm:hidden" data-phone-more="">
        Show all {total.toLocaleString("en-US")} {noun}
      </button>
    ) : null,
  };
}

/**
 * tabs26: a part that a phone starts closed, as one line that says what it holds ("the table by chance said, 10 rows");
 * a computer draws it as before. The part stays in the page, hidden by a class.
 */
export function PhoneFold({ holds, className = "", children }: { holds: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="min-h-11 w-full text-left text-sm text-primary sm:hidden" data-phone-more="">
        {open ? "Hide" : "Show"} {holds}
      </button>
      <div className={open ? "" : "max-sm:hidden"}>{children}</div>
    </div>
  );
}
