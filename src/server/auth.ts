import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { SavedPlayer } from '../shared/game.ts';
import { type JoinMsg, PROTOCOL, type Refusal } from '../shared/protocol.ts';

const NAME = /^[A-Za-z0-9_-]{3,16}$/;
const KEY = /^[A-Za-z0-9_-]{43}$/;
const MAX_WRONG = 5;
const WAIT = 60_000;

const sha = (s: string) => createHash('sha256').update(s).digest();

export type JoinResult = { ok: true; name: string; key: string; keyHash: string } | { ok: false; why: Refusal };

/** Decides who may join. One shared password; each name belongs to the browser that has its key. */
export class Auth {
  private password: Buffer;
  private wrong = new Map<string, { n: number; at: number }>();

  constructor(
    password: string,
    private now: () => number = Date.now,
  ) {
    if (!password) throw new Error('BURROW_PASSWORD is not set');
    this.password = sha(password);
  }

  /** known: every registered player, by name in lower case. */
  check(m: JoinMsg, address: string, known: Map<string, SavedPlayer>): JoinResult {
    if (m.v !== PROTOCOL) return { ok: false, why: 'version' };

    const now = this.now();
    for (const [a, w] of this.wrong) if (now - w.at > WAIT) this.wrong.delete(a);
    const before = this.wrong.get(address);
    if (before && before.n >= MAX_WRONG) return { ok: false, why: 'wait' };
    if (!timingSafeEqual(sha(m.password), this.password)) {
      this.wrong.set(address, { n: (before?.n ?? 0) + 1, at: now });
      return { ok: false, why: 'password' };
    }
    this.wrong.delete(address);

    if (!NAME.test(m.name)) return { ok: false, why: 'name' };
    const owner = known.get(m.name.toLowerCase());
    const given = m.key && KEY.test(m.key) ? m.key : null;
    if (owner?.keyHash && (!given || sha(given).toString('hex') !== owner.keyHash)) return { ok: false, why: 'taken' };
    // A name the server does not know, with a key: it was registered just before a crash.
    const key = given ?? randomBytes(32).toString('base64url');
    return { ok: true, name: owner?.name ?? m.name, key, keyHash: sha(key).toString('hex') };
  }
}
