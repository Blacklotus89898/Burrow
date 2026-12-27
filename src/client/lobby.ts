import type { OpenView } from '../games/view.ts';
import { openBackbeat } from '../games/backbeat/view.ts';
import { openBurrow } from '../games/burrow/view.ts';
import { openFuse } from '../games/fuse/view.ts';
import type { LobbyMsg } from '../shared/protocol.ts';
import type { GameId } from '../shared/room.ts';

interface Card {
  title: string;
  text: string;
  open: OpenView;
}

/** The games that this page can show, in the order of the cards. */
export const CARDS: Partial<Record<GameId, Card>> = {
  burrow: { title: 'Burrow', text: 'Dig and build together in one world that stays.', open: openBurrow },
  fuse: { title: 'Short Fuse', text: 'Drop bombs, break blocks, be the last one left. 4 in a round; bots fill the free places.', open: openFuse },
  backbeat: { title: 'Backbeat', text: 'One band for everyone here: take a character, drop sounds on it and jam together.', open: openBackbeat },
};

/** The page where you choose a game. */
export class Lobby {
  private root = document.getElementById('lobby')!;
  private cards = new Map<GameId, { who: HTMLElement; button: HTMLButtonElement }>();

  constructor(play: (game: GameId) => void) {
    for (const [id, c] of Object.entries(CARDS) as [GameId, Card][]) {
      const card = document.createElement('article');
      card.innerHTML = `<h2></h2><p></p><p class="who"></p><button>Play</button>`;
      card.id = 'card-' + id;
      card.querySelector('h2')!.textContent = c.title;
      card.querySelector('p')!.textContent = c.text;
      const button = card.querySelector('button')!;
      button.setAttribute('aria-label', 'Play ' + c.title);
      button.addEventListener('click', () => play(id));
      this.root.querySelector('.cards')!.append(card);
      this.cards.set(id, { who: card.querySelector('.who')!, button });
    }
  }

  show(m: LobbyMsg): void {
    for (const [id, c] of this.cards) {
      const closed = m.closed.includes(id);
      c.who.textContent = closed ? 'Closed after a fault. Try again later.' : m.people[id].length ? 'Playing: ' + m.people[id].join(', ') : 'Nobody is playing.';
      c.button.disabled = closed;
    }
    if (m.why) this.say('Something broke in that game, so it stopped. Sorry!');
    this.root.hidden = false;
    document.body.classList.add('out');
  }

  say(text: string): void {
    this.root.querySelector('[role=alert]')!.textContent = text;
  }

  hide(): void {
    this.say('');
    this.root.hidden = true;
  }
}
