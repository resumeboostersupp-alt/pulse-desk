// buys9: "at the 2026-12-22 close", drawn beside a stock's BUY word only when the word is for another session than the
// price it stands by: the newest close is still being checked, or the page's own list stands on an older close.
export const WordDay = ({ day, className = "text-[10px]" }: { day: string; className?: string }) => <span className={`whitespace-nowrap text-muted ${className}`} data-word-day={day}>at the {day} close</span>;
