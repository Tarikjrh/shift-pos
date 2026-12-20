import { useEffect } from 'react';

// ----------------------------------------------------------------------

const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'];

/**
 * Calls onIdle after `minutes` without a tap, click or key press (the till locks itself
 * so the next person signs in with their own PIN). Off when `enabled` is false.
 */
export function useIdleLock({ minutes = 5, enabled = true, onIdle }) {
  useEffect(() => {
    if (!enabled || !minutes) return undefined;

    let timer;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(onIdle, minutes * 60_000);
    };

    arm();
    EVENTS.forEach((e) => window.addEventListener(e, arm, { passive: true }));
    return () => {
      clearTimeout(timer);
      EVENTS.forEach((e) => window.removeEventListener(e, arm));
    };
  }, [minutes, enabled, onIdle]);
}
