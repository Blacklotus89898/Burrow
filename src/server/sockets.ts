import type { IncomingMessage, Server } from 'node:http';
import { type WebSocket, WebSocketServer } from 'ws';
import { type JoinMsg, parseClient, type ServerMsg } from '../shared/protocol.ts';
import type { Auth } from './auth.ts';
import type { Hub } from '../shared/hub.ts';
import type { Names } from './names.ts';

const MAX_PLAYERS = 8;
const MAX_SOCKETS = 50;
const JOIN_WITHIN = 10_000;
const PER_SECOND = 60;
const MAX_BEHIND = 1_000_000; // bytes waiting for a slow browser
const PING = 10_000;

/** Close codes that the page understands. */
export const REPLACED = 4001;

/** Connects browsers to the hub. A bad message only ever closes its own connection. */
export function attachSockets(http: Server, hub: Hub, names: Names, auth: Auth, addressOf: (r: IncomingMessage) => string) {
  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 4096 });
  const playing = new Map<string, WebSocket>();
  const alive = new WeakSet<WebSocket>();

  wss.on('connection', (ws, request) => {
    ws.on('error', () => ws.terminate());
    if (wss.clients.size > MAX_SOCKETS) return ws.close(1013);
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));

    const address = addressOf(request);
    const late = setTimeout(() => ws.terminate(), JOIN_WITHIN);
    let name: string | null = null;
    let left = PER_SECOND;
    let at = Date.now();

    const send = (m: ServerMsg) => {
      if (ws.readyState !== ws.OPEN) return;
      if (ws.bufferedAmount > MAX_BEHIND) ws.terminate();
      else ws.send(JSON.stringify(m));
    };

    const join = (m: JoinMsg) => {
      const r = auth.check(m, address, (n) => names.find(n));
      const full = r.ok && !playing.has(r.name) && playing.size >= MAX_PLAYERS;
      if (!r.ok || full) {
        const why = r.ok ? 'full' : r.why;
        console.log(`refused (${why}) from ${address}`);
        send({ t: 'refused', why });
        ws.close(1000);
        return;
      }
      clearTimeout(late);
      name = r.name;
      const old = playing.get(name);
      playing.set(name, ws);
      old?.close(REPLACED);
      hub.exit(name, true);
      names.claim(name, r.keyHash);
      send({ t: 'welcome', name, key: r.key });
      hub.enter(name, send);
      console.log(`${name} joined from ${address}`);
    };

    ws.on('message', (data, binary) => {
      if (ws.readyState !== ws.OPEN) return;
      const now = Date.now();
      left = Math.min(PER_SECOND, left + ((now - at) / 1000) * PER_SECOND);
      at = now;
      const m = binary || --left < 0 ? null : parseClient(String(data));
      const bad = () => {
        console.log(`bad message or too many messages from ${name ?? address}`);
        ws.close(1008);
      };
      if (!m || (m.t === 'join') === (name !== null)) return bad();
      if (m.t === 'join') return join(m);
      if (playing.get(name!) === ws && !hub.message(name!, m)) bad();
    });

    ws.on('close', () => {
      clearTimeout(late);
      if (name === null || playing.get(name) !== ws) return; // replaced by a newer window
      playing.delete(name);
      hub.exit(name, true);
      console.log(`${name} left`);
    });
  });

  // Finds connections that died without saying so, such as a laptop that went to sleep.
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) ws.terminate();
      else {
        alive.delete(ws);
        ws.ping();
      }
    }
  }, PING);

  return {
    close() {
      clearInterval(ping);
      for (const name of playing.keys()) hub.exit(name, true);
      playing.clear();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
