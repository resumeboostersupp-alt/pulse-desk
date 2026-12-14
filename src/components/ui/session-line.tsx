import { useEffect, useState } from "react";
import { sessionLine } from "@/lib/asset-notes";

/** Where the US regular session stands (assets2-c), from the exchange calendar; redrawn each minute. */
export function SessionLine({ className = "" }: { className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  if (now == null) return null;
  return <p className={`text-xs font-medium text-fg ${className}`}>{sessionLine(now)}</p>;
}
