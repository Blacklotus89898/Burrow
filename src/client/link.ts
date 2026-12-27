import { BackbeatRoom } from '../games/backbeat/room.ts';
import { Game } from '../games/burrow/game.ts';
import { BurrowRoom } from '../games/burrow/room.ts';
import { generate } from '../games/burrow/worldgen.ts';
import { Hub } from '../shared/hub.ts';
import { runLoop } from '../shared/loop.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import type { GameId, Room } from '../shared/room.ts';

export interface Link {
  send(m: ClientMsg): void;
  onMessage: (m: ServerMsg) => void;
  onClose: (code: number) => void;
  close(): void;
}

/** Runs one game in this page. Nothing is saved. */
export function soloLink(seed: number, game: GameId = 'burrow'): Link {
  const room: Room = game === 'backbeat' ? new BackbeatRoom() : new BurrowRoom(new Game(generate(seed)));
  const hub = new Hub({ [game]: room });
  let name = '';
  const stop = runLoop(() => hub.step());
  const link: Link = {
    onMessage: () => {},
    onClose: () => {},
    send(m) {
      if (m.t !== 'join') {
        queueMicrotask(() => hub.message(name, m)); // like a network: never answer inside the call
        return;
      }
      name = m.name;
      link.onMessage({ t: 'welcome', name, key: '' });
      hub.enter(name, (s) => link.onMessage(structuredClone(s)));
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
