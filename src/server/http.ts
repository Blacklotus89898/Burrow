import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { type AddressInfo, BlockList, isIP } from 'node:net';
import { extname, join } from 'node:path';
import { runLoop } from '../shared/loop.ts';
import { Auth } from './auth.ts';
import type { Hub } from '../shared/hub.ts';
import type { Names } from './names.ts';
import { attachSockets } from './sockets.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
};

export interface ServerOptions {
  port: number;
  /** Address to listen on; all of them when not set. */
  host?: string;
  password: string;
  hub: Hub;
  names: Names;
  staticDir: string;
  /** Address range of the gateway, such as 10.42.0.0/16. Only it may say who the visitor is. */
  trustedProxy?: string;
  /** Extra lines for /metrics. */
  metrics?: () => string;
  /** Bashboard's address, for Backbeat's Visuals button (BURROW_VISUALS_URL). */
  visualsUrl?: string;
}

/** Only an http(s) address counts; anything else means no Visuals button. */
export function visualsAddress(text: string | undefined): string | null {
  try {
    const u = new URL(text ?? '');
    return u.protocol === 'http:' || u.protocol === 'https:' ? (u.origin + u.pathname).replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
}

export async function startServer(o: ServerOptions): Promise<{ port: number; close(): Promise<void> }> {
  const auth = new Auth(o.password);
  const visualsUrl = visualsAddress(o.visualsUrl);
  const visuals = JSON.stringify({ url: visualsUrl });
  // Backbeat's Mix & Bash frames Bashboard; nothing else may be framed.
  const frames = visualsUrl ? `frame-src ${new URL(visualsUrl).origin}; ` : '';
  const trusted = o.trustedProxy ? proxyRange(o.trustedProxy) : undefined;
  // All files are read at the start, so a request can never reach any other file.
  const files = new Map<string, Buffer>();
  for (const f of readdirSync(o.staticDir, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const full = join(f.parentPath, f.name);
    files.set(full.slice(o.staticDir.length).replaceAll('\\', '/'), readFileSync(full));
  }

  let slowest = 0;
  const metrics = () => {
    const text = [
      `burrow_players ${o.hub.online().length}`, // on the whole server; the homelab knows this name
      ...Object.entries(o.hub.people()).map(([g, names]) => `arcade_people{game="${g}"} ${names.length}`),
      `burrow_step_seconds_max ${(slowest / 1000).toFixed(6)}`,
      `process_resident_memory_bytes ${process.memoryUsage.rss()}`,
      o.metrics?.() ?? '',
    ].join('\n');
    slowest = 0;
    return text.trimEnd() + '\n';
  };

  const http = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    const reply = (status: number, type: string, body: string | Buffer, cache = 'no-cache') => {
      res.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': cache,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          `default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; ${frames}frame-ancestors 'none'`,
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405, 'text/plain', 'only GET');
    if (path === '/health') return reply(200, 'text/plain', 'ok');
    if (path === '/visuals') return reply(200, 'application/json', visuals);
    if (path === '/metrics') return reply(200, 'text/plain; version=0.0.4', metrics());
    const name = path === '/' ? '/index.html' : path;
    const file = files.get(name);
    if (!file) return reply(404, 'text/plain', 'not found');
    // Names in /assets/ contain a hash of the content, so they never change.
    const cache = name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    reply(200, TYPES[extname(name)] ?? 'application/octet-stream', file, cache);
  });

  const sockets = attachSockets(http, o.hub, o.names, auth, (r) =>
    clientAddress(r.socket.remoteAddress ?? '', r.headers['x-forwarded-for'], trusted),
  );
  const stop = runLoop(() => {
    const t = performance.now();
    o.hub.step();
    slowest = Math.max(slowest, performance.now() - t);
  });

  await new Promise<void>((done, fail) => {
    http.once('error', fail);
    http.listen({ port: o.port, host: o.host }, done);
  });
  return {
    port: (http.address() as AddressInfo).port,
    async close() {
      stop();
      sockets.close();
      http.closeAllConnections();
      await new Promise((done) => http.close(done));
    },
  };
}

/** Reads a range such as 10.42.0.0/16. A mistake must stop the start, not a later join. */
export function proxyRange(text: string): BlockList {
  const [net, bits] = text.split('/');
  const list = new BlockList();
  try {
    if (!isIP(net) || !/^\d+$/.test(bits)) throw new Error();
    list.addSubnet(net, Number(bits), family(net));
  } catch {
    throw new Error(`BURROW_TRUSTED_PROXY must be a range such as 10.42.0.0/16, not "${text}"`);
  }
  return list;
}

const family = (address: string) => (isIP(address) === 6 ? 'ipv6' : 'ipv4');

export function clientAddress(socket: string, forwarded: string | string[] | undefined, trusted?: BlockList): string {
  const address = socket.replace(/^::ffff:/, '');
  if (!trusted || !forwarded || !isIP(address)) return address;
  // The last value is the one our own gateway added; earlier ones can be invented.
  return trusted.check(address, family(address)) ? String(forwarded).split(',').at(-1)!.trim() : address;
}
