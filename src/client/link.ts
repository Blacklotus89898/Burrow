import { Game } from '../games/burrow/game.ts';
import { runLoop } from '../shared/loop.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import { generate } from '../games/burrow/worldgen.ts';

export interface Link {
  send(m: ClientMsg): void;
  onMessage: (m: ServerMsg) => void;
  onClose: (code: number) => void;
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
      game.join(name, (s) => link.onMessage(structuredClone(s)));
    },
    close() {
      stop();
      link.onClose(1000);
    },
  };
  return link;
}

/** The game on the server. Messages sent before the connection is open are kept. */
export function socketLink(url: string): Link {
  const ws = new WebSocket(url);
  const early: string[] = [];
  const link: Link = {
    onMessage: () => {},
    onClose: () => {},
    send(m) {
      const text = JSON.stringify(m);
      if (ws.readyState === WebSocket.OPEN) ws.send(text);
      else if (ws.readyState === WebSocket.CONNECTING) early.push(text);
    },
    close: () => ws.close(),
  };
  ws.onopen = () => early.forEach((text) => ws.send(text));
  ws.onmessage = (e) => link.onMessage(JSON.parse(e.data));
  ws.onclose = (e) => link.onClose(e.code);
  return link;
}
