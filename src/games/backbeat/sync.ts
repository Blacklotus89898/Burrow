/** One ping: page time when sent and when the answer came back, and the server's time in it (seconds). */
export type Sample = { sent: number; got: number; server: number };

/** Server time minus page time, from the ping with the shortest round trip (least room for error). */
export function offset(samples: readonly Sample[]): number {
  if (!samples.length) return 0;
  const best = samples.reduce((a, b) => (b.got - b.sent < a.got - a.sent ? b : a));
  return best.server - (best.sent + best.got) / 2;
}

/** A server time on the audio clock, given the offset and the page and audio clocks read together. */
export function audioTime(server: number, off: number, pageNow: number, audioNow: number): number {
  return server - off - pageNow + audioNow;
}
