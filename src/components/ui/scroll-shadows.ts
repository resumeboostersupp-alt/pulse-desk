import { useEffect, useState, type RefObject } from "react";

/**
 * Edge shadows for a row that scrolls sideways (UI/UX round 3): a fade on the side that has more to show, so a row cut
 * off at the screen's edge reads as "there is more" instead of as the end. Returns the class names for the row
 * (styles.css: .fade-l / .fade-r / .fade-lr).
 */
/** `when`: re-attach when this changes (a row that mounts later, after an early return). */
export function useScrollShadows(ref: RefObject<HTMLElement | null>, when?: unknown): string {
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setEdges((was) => (was.left === left && was.right === right ? was : { left, right }));
    };
    read();
    el.addEventListener("scroll", read, { passive: true });
    const size = new ResizeObserver(read);
    size.observe(el);
    const kids = new MutationObserver(read);
    kids.observe(el, { childList: true, subtree: true });
    return () => {
      el.removeEventListener("scroll", read);
      size.disconnect();
      kids.disconnect();
    };
  }, [ref, when]);
  return edges.left && edges.right ? "fade-lr" : edges.left ? "fade-l" : edges.right ? "fade-r" : "";
}

/** Scroll a sideways row by most of its width, for the ‹ › buttons beside it. */
export function scrollRow(el: HTMLElement | null, dir: 1 | -1) {
  if (!el) return;
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.7), behavior: reduce ? "auto" : "smooth" });
}
