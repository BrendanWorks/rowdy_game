const STEP_MS = 1000 / 60;
// Frames never arrive exactly on time. Allowing a step this early stops a
// 60 Hz screen from alternating between no movement and a double move.
const EARLY_MS = 2;
// After a long pause (a hidden tab, a stalled phone), carry on from where the
// game was rather than replaying everything that was missed
const MAX_STEPS = 5;

/**
 * Keeps a per-frame game running at 60 steps a second on every screen.
 * Call the returned function once per animation frame with the frame's
 * timestamp; it says how many steps to run before drawing.
 */
export function createFixedStep(): (now: number) => number {
  let last: number | null = null;
  let owed = 0;

  return (now) => {
    owed += last === null ? STEP_MS : Math.max(0, now - last);
    last = now;

    const steps = Math.max(0, Math.floor((owed + EARLY_MS) / STEP_MS));
    if (steps > MAX_STEPS) {
      owed = 0;
      return MAX_STEPS;
    }
    owed -= steps * STEP_MS;
    return steps;
  };
}
