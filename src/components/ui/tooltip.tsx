import { useId, type ReactNode } from "react";

/**
 * A small tooltip (UI/UX round 3) that shows on hover and on keyboard focus, in the site's tooltip style. The trigger
 * is described by the tip for screen readers. For a longer explanation that a phone can open by tapping, use InfoPop.
 *   <Tooltip tip="Every registered test and its verdict"><button>Tests</button></Tooltip>
 */
export function Tooltip({ tip, side = "bottom", children, className = "" }: { tip: ReactNode; side?: "top" | "bottom" | "right"; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <span className={`tip-wrap ${className}`} aria-describedby={id}>
      {children}
      <span role="tooltip" id={id} className={`tip tip-${side}`}>
        {tip}
      </span>
    </span>
  );
}
