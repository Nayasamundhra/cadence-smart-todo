import { useCallback, useEffect, useState } from 'react';

/** A whole-seconds countdown (the 60 s resend cooldown). `start()` restarts it; it stops at 0. */
export function useCountdown(): { seconds: number; start: (from: number) => void } {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((s) => s - 1), 1_000);
    return () => clearTimeout(timer);
  }, [seconds]);
  const start = useCallback((from: number) => setSeconds(from), []);
  return { seconds, start };
}
