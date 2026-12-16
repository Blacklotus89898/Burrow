const MAX = 10;

/**
 * Inputs of one player, one per step. When inputs are late, the server waits up to 10 steps
 * and then catches up by at most the steps it waited, so that nobody can run faster.
 */
export class InputQueue<I extends { seq: number }> {
  /** Number of the last input that was used. */
  ack = 0;
  private waiting: I[] = [];
  /** Steps in a row without input. */
  private waited = 0;
  private owed = 0;

  push(i: I): void {
    this.waiting.push(i);
    if (this.waiting.length > MAX) this.waiting.shift();
  }

  /** The inputs to use in this step; idle when the player is silent for too long. */
  next(idle: Omit<I, 'seq'>): I[] {
    const now = this.waiting.splice(0, 1);
    if (now.length) {
      this.waited = 0;
      if (this.owed > 0 && this.waiting.length > 0) {
        now.push(this.waiting.shift()!);
        this.owed--;
      }
      this.ack = now.at(-1)!.seq;
      return now;
    }
    if (++this.waited <= MAX) {
      this.owed = Math.min(MAX, this.owed + 1);
      return [];
    }
    // What is owed stays: the late inputs may still come, and must not wait here forever.
    return [{ ...idle, seq: this.ack } as I];
  }
}
