import { useEffect, useState } from 'react';

/** Re-renders every `ms` milliseconds, for "updated 3 s ago" labels. */
export function useIntervalTick(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
