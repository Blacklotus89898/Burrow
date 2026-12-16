/** What every game gives to the page. */
export interface View {
  receive(m: any): void;
  /** null = not connected: the picture stays and the player stands still. */
  connect(send: ((m: object) => void) | null): void;
  /** Removes everything that the game put on the page. */
  stop(): void;
}

export type OpenView = (root: HTMLElement, name: string) => View;
