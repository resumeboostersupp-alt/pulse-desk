import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { useScrollShadows } from "@/components/ui/scroll-shadows";

/**
 * One control for picking one of a few views (UI/UX round 3): a segmented row on a computer, a sideways-scrolling row
 * with edge shadows on a phone. Arrow keys move between options (a radio group to assistive tech). Replaces the
 * hand-made rows of rounded chips.
 *   <SegmentedControl label="Group" value={group} onChange={setGroup} options={[{ value: "All", label: "All" }, …]} />
 */
export function SegmentedControl<T extends string>({
  label,
  value,
  onChange,
  options,
  size = "md",
  className = "",
}: {
  /** What is being picked, for screen readers (and shown when `showLabel`). */
  label: string;
  value: T;
  onChange: (next: T) => void;
  options: ReadonlyArray<{ value: T; label: ReactNode; count?: number; title?: string }>;
  size?: "sm" | "md";
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const shadows = useScrollShadows(row);
  const move = (event: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = options[(i + step + options.length) % options.length];
    onChange(next.value);
    const buttons = row.current?.querySelectorAll<HTMLButtonElement>("button");
    buttons?.[(i + step + options.length) % options.length]?.focus();
  };
  return (
    <div className={`relative min-w-0 max-w-full ${className}`}>
      <div ref={row} role="radiogroup" aria-label={label} className={`seg no-scrollbar ${shadows}`}>
        {options.map((option, i) => {
          const on = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              title={option.title}
              onClick={() => onChange(option.value)}
              onKeyDown={(e) => move(e, i)}
              className={`seg-item ${size === "sm" ? "seg-sm" : ""}`}
            >
              {option.label}
              {option.count != null && <span className="num ml-1.5 text-muted">{option.count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
