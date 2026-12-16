/** Seconds per step, for all games. */
export const STEP = 1 / 20;
const MS = STEP * 1000;
const MAX_AT_ONCE = 5;

/** Says how many steps are due. Timers are often late; counting from a clock keeps 20 per second. */
export function stepsDue(start: number): (now: number) => number {
  let last = start;
  return (now) => {
    const n = Math.floor((now - last) / MS);
    if (n > MAX_AT_ONCE) {
      last = now;
      return MAX_AT_ONCE;
    }
    last += n * MS;
    return n;
  };
}

/** Runs step 20 times per second. Returns a function that stops it. */
export function runLoop(step: () => void): () => void {
  const due = stepsDue(performance.now());
  const timer = setInterval(() => {
    for (let n = due(performance.now()); n > 0; n--) step();
  }, 10);
  return () => clearInterval(timer);
}
