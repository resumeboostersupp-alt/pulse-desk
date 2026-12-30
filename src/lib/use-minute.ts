import { useEffect, useState } from "react";

/** The time now, moved on once a minute, so an age worked out from it does not stand still while a page is open. */
export function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}
