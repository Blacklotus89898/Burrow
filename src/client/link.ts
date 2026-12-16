import { Game } from '../shared/game.ts';
import { runLoop } from '../shared/loop.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import { generate } from '../shared/worldgen.ts';

export interface Link {
  send(m: ClientMsg): void;
  onMessage: (m: ServerMsg) => void;
  onClose: () => void;
  close(): void;
}

/** Runs the whole game in this page. Nothing is saved. */
export function soloLink(seed: number): Link {
  const world = generate(seed);
  const game = new Game(world);
  let name = '';
  const stop = runLoop(() => game.step());
  const link: Link = {
    onMessage: () => {},
    onClose: () => {},
    send(m) {
      if (m.t === 'input') {
        game.input(name, m.i);
        return;
      }
      name = m.name;
      link.onMessage({ t: 'welcome', name, key: '', w: world.w, h: world.h });
      game.join(name, '', (s) => link.onMessage(structuredClone(s)));
    },
    close() {
      stop();
      link.onClose();
    },
  };
  return link;
}
