/** Games by their id. The order is the order on the game page. */
export const GAMES = ['burrow', 'fuse', 'backbeat'] as const;
export type GameId = (typeof GAMES)[number];

export type Send = (m: object) => void;

/** What every game gives to the server. A third game only needs this. */
export interface Room {
  join(name: string, send: Send): void;
  /** lost: the connection broke, so the player may come back. Otherwise the player chose to leave. */
  leave(name: string, lost: boolean): void;
  /** false = not a message that this game's page can send. */
  input(name: string, m: unknown): boolean;
  step(): void;
  /** Set by the hub. A game calls it to send people back to the game page after a fault. */
  eject?: (names: string[]) => void;
}
