import type { View } from '../games/view.ts';
import { type LobbyMsg, PROTOCOL, type ServerMsg } from '../shared/protocol.ts';
import type { GameId } from '../shared/room.ts';
import { JoinForm } from './join.ts';
import { type Link, socketLink, soloLink } from './link.ts';
import { CARDS, Lobby } from './lobby.ts';

const REPLACED = 4001; // same number as in server/sockets.ts
const RETRY = [1000, 2000, 4000, 5000];
const SILENT = 5000; // the server sends at least one message per second

const options = new URLSearchParams(location.search);
const root = document.getElementById('game')!;
const menu = document.getElementById('menu') as HTMLButtonElement;
const status = document.getElementById('status')!;
const form = new JoinForm((name, password) => join(name, password, 0));

/** The connection, when there is one and the server accepted us. */
let link: Link | null = null;
let me = '';
/** The game we want to be in; null = the game page. It survives a lost connection. */
let wanted: GameId | null = null;
/** True from asking for a change until the server answers. Older messages do not count then. */
let asking = false;
let shown: { game: GameId; name: string; view: View } | null = null;

const lobby = new Lobby((game) => go(game));
menu.addEventListener('click', () => {
  menu.blur();
  if (options.has('solo')) location.href = '/';
  else go(null);
});

function go(game: GameId | null): void {
  wanted = game;
  if (!link) return; // after the reconnect
  asking = true;
  link.send(game ? { t: 'open', game } : { t: 'menu' });
}

function closeView(): void {
  shown?.view.stop();
  shown = null;
  menu.hidden = true;
}

function showLobby(m: LobbyMsg): void {
  // While we wait for a game, only bad news counts: it is closed.
  if (asking && wanted && !m.closed.includes(wanted)) return;
  asking = false;
  wanted = null;
  closeView();
  lobby.show(m);
}

function receive(m: ServerMsg): void {
  if (m.t === 'lobby') showLobby(m);
  if (m.t === 'opened' && m.game === wanted) {
    asking = false;
    // After a reconnect the old picture stays until the first new one.
    if (shown?.game !== m.game || shown.name !== me) {
      closeView();
      shown = { game: m.game, name: me, view: CARDS[m.game]!.open(root, me) };
    }
    lobby.hide();
    document.body.classList.remove('out');
    menu.hidden = false;
    shown.view.connect((inner) => link?.send({ t: 'play', game: m.game, m: inner }));
  }
  if (m.t === 'play' && !asking && m.game === shown?.game) shown.view.receive(m.m);
}

function welcome(l: Link, name: string): void {
  link = l;
  me = name;
  asking = false;
  if (wanted) go(wanted);
}

/** tries: 0 for the first time, higher when coming back after a lost connection. */
function join(name: string, password: string, tries: number): void {
  const mine = socketLink(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  let joined = false;
  let refused = false;
  let over = false;
  let silent = 0;
  const heard = () => {
    clearTimeout(silent);
    silent = window.setTimeout(() => {
      mine.close();
      lost(1006); // closing a dead connection can take long, so do not wait for it
    }, SILENT);
  };
  heard();

  mine.onMessage = (m) => {
    if (over) return;
    heard();
    if (m.t === 'refused') {
      if (tries > 0 && (m.why === 'full' || m.why === 'wait')) return; // keep trying
      refused = true;
      status.hidden = true;
      showForm(m.why);
      return;
    }
    if (m.t === 'welcome') {
      joined = true;
      form.welcome(m.name, m.key);
      status.hidden = true;
      welcome(mine, m.name);
    }
    receive(m);
  };
  const lost = (code: number) => {
    if (over) return;
    over = true;
    clearTimeout(silent);
    if (joined) {
      link = null;
      shown?.view.connect(null);
    }
    if (refused) return;
    if (code === REPLACED) return showForm('replaced');
    if (!joined && tries === 0) return showForm('unreachable');
    status.textContent = 'Connection lost. Reconnecting...';
    status.hidden = false;
    const n = joined ? 0 : tries;
    setTimeout(() => join(name, password, n + 1), RETRY[Math.min(n, RETRY.length - 1)]);
  };
  mine.onClose = lost;
  mine.send({ t: 'join', v: PROTOCOL, name, password, key: form.key(name) });
}

function showForm(why: Parameters<JoinForm['show']>[0]): void {
  lobby.hide();
  menu.hidden = true;
  form.show(why);
}

if (options.has('solo')) {
  const game = options.get('game') === 'backbeat' ? 'backbeat' : 'burrow';
  const solo = soloLink(Number(options.get('solo')) || 42, game);
  wanted = game;
  solo.onMessage = (m) => {
    if (m.t === 'welcome') welcome(solo, m.name);
    receive(m);
  };
  solo.send({ t: 'join', v: PROTOCOL, name: 'You', password: '' });
} else showForm(null);
