import type { Dir } from './walk.ts';

const KEYS: Record<string, Dir> = {
  KeyW: 1, ArrowUp: 1, KeyD: 2, ArrowRight: 2, KeyS: 3, ArrowDown: 3, KeyA: 4, ArrowLeft: 4,
};

/** Which way the player holds now. The key pressed last wins. */
export class Keys {
  private held: string[] = [];

  constructor(onSpace: () => void, signal: AbortSignal) {
    // Keys by position, so that other keyboard layouts (AZERTY) use the same places.
    addEventListener('keydown', (e) => {
      const el = e.target;
      if ((el instanceof HTMLInputElement && el.type !== 'checkbox') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault(); // also keeps Space from pressing a button
        if (!e.repeat) onSpace();
      }
      if (!KEYS[e.code]) return;
      e.preventDefault();
      if (!this.held.includes(e.code)) this.held.push(e.code);
    }, { signal });
    addEventListener('keyup', (e) => (this.held = this.held.filter((c) => c !== e.code)), { signal });
    addEventListener('blur', () => (this.held = []), { signal });
    document.addEventListener('visibilitychange', () => (this.held = []), { signal });
  }

  get dir(): Dir {
    const last = this.held.at(-1);
    return last ? KEYS[last] : 0;
  }
}
