import { BLOCKS } from '../shared/blocks.ts';
import { type Slot, SLOTS } from '../shared/rules.ts';
import { type Atlas, T } from './art.ts';

const el = (id: string) => document.getElementById(id)!;

export class Hud {
  private shown = '';
  private cells: { box: HTMLButtonElement; icon: CanvasRenderingContext2D; n: HTMLElement }[] = [];

  constructor(
    private atlas: Atlas,
    choose: (slot: number) => void,
  ) {
    for (let i = 0; i < SLOTS; i++) {
      const box = document.createElement('button');
      box.className = 'slot';
      box.tabIndex = -1; // Space must jump, not press a button
      box.innerHTML = `<canvas width="${T}" height="${T}"></canvas><span class="key">${i + 1}</span><span class="n"></span>`;
      box.addEventListener('click', () => {
        choose(i);
        box.blur();
      });
      el('hotbar').append(box);
      this.cells.push({ box, icon: box.querySelector('canvas')!.getContext('2d')!, n: box.querySelector('.n')! });
    }
    if (localStorage.getItem('burrow-help') === 'off') el('help').hidden = true;
  }

  toggleHelp(): void {
    el('help').hidden = !el('help').hidden;
    localStorage.setItem('burrow-help', el('help').hidden ? 'off' : 'on');
  }

  update(slots: Slot[], selected: number, players: string[]): void {
    const now = JSON.stringify([slots, selected, players]);
    if (now === this.shown) return;
    this.shown = now;
    this.cells.forEach((c, i) => {
      const s = slots[i];
      c.box.classList.toggle('on', i === selected);
      c.icon.clearRect(0, 0, T, T);
      if (s) c.icon.drawImage(this.atlas, 0, s.b * T, T, T, 0, 0, T, T);
      c.n.textContent = s ? String(s.n) : '';
      c.box.title = s ? BLOCKS[s.b].name : 'Empty';
    });
    el('item').textContent = slots[selected] ? BLOCKS[slots[selected]!.b].name : '';
    el('players').textContent = players.join(', ');
  }
}
