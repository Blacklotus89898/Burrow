import { SLOTS } from './rules.ts';

const KEYS: Record<string, 'left' | 'right' | 'jump'> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'jump',
  ArrowUp: 'jump',
  Space: 'jump',
};

/** What the player holds down now. */
export class Controls {
  left = false;
  right = false;
  jump = false;
  dig = false;
  place = false;
  slot = 0;
  mouse: { x: number; y: number } | null = null;

  constructor(canvas: HTMLCanvasElement, onHelp: () => void, signal: AbortSignal) {
    // Keys by position, so that other keyboard layouts (AZERTY) use the same places.
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = KEYS[e.code];
      if (k) this[k] = true;
      const n = /^(?:Digit|Numpad)([1-8])$/.exec(e.code);
      if (n) this.slot = Number(n[1]) - 1;
      if (e.code === 'KeyH' && !e.repeat) onHelp();
      if (k) e.preventDefault();
    }, { signal });
    addEventListener('keyup', (e) => {
      const k = KEYS[e.code];
      if (k) this[k] = false;
    }, { signal });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return; // touch controls come in v1.1
      canvas.setPointerCapture(e.pointerId);
    }, { signal });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.dig = true;
      if (e.button === 2) this.place = true;
    }, { signal });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.dig = false;
      if (e.button === 2) this.place = false;
    }, { signal });
    addEventListener('mousemove', (e) => (this.mouse = { x: e.clientX, y: e.clientY }), { signal });
    addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    addEventListener(
      'wheel',
      (e) => {
        if (e.deltaY) this.slot = (this.slot + (e.deltaY > 0 ? 1 : SLOTS - 1)) % SLOTS;
      },
      { passive: true, signal },
    );
    addEventListener('blur', () => this.release(), { signal });
    document.addEventListener('visibilitychange', () => this.release(), { signal });
  }

  release(): void {
    this.left = this.right = this.jump = this.dig = this.place = false;
  }
}
