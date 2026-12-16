import { type ChildProcess, execSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, expect, type Page, test } from '@playwright/test';

const PORT = 5198;
let data: string;
let server: ChildProcess | null = null;

async function start() {
  server = spawn('node', ['dist/main.mjs'], {
    env: { ...process.env, PORT: String(PORT), BURROW_PASSWORD: 'let me in', BURROW_DATA: data },
    stdio: 'inherit',
  });
  await expect.poll(() => fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.status, () => 0)).toBe(200);
}
async function stop() {
  const p = server;
  server = null;
  if (!p || p.exitCode !== null) return;
  await new Promise((done) => p.once('exit', done).kill());
}

test.beforeAll(() => void execSync('npm run build', { stdio: 'ignore' }));
test.beforeEach(async () => {
  data = mkdtempSync(join(tmpdir(), 'burrow-e2e-'));
  await start();
});
test.afterEach(async ({ browser }) => {
  // Open pages would reconnect to the next test's server and take the names.
  for (const c of browser.contexts()) await c.close();
  await stop();
});

const online = (p: Page) => p.evaluate(() => [...(window as any).burrow.online()].sort());
const me = (p: Page) => p.evaluate(() => structuredClone((window as any).burrow.me()));
const block = (p: Page, x: number, y: number) => p.evaluate(([a, b]) => (window as any).burrow.block(a, b), [x, y]);

async function visit(browser: Browser, host = '127.0.0.1') {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => expect(String(e)).toBe(''));
  await page.goto(`http://${host}:${PORT}/?debug`);
  return page;
}
async function join_(page: Page, name: string, password = 'let me in') {
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Join' }).click();
}
/** Chooses Burrow on the game page. */
const inGame = async (p: Page) => {
  await p.getByRole('button', { name: 'Play Burrow' }).click();
  await playing(p);
};
const playing = (p: Page) => p.waitForFunction(() => (window as any).burrow?.me()?.body.grounded);

test('two friends see each other, and see each other dig', async ({ browser }) => {
  const steve = await visit(browser);
  const alex = await visit(browser);
  await join_(steve, 'Steve');
  await join_(alex, 'Alex');
  await inGame(steve);
  await inGame(alex);
  await expect.poll(() => online(steve)).toEqual(['Alex', 'Steve']);
  await expect.poll(() => online(alex)).toEqual(['Alex', 'Steve']);

  const { body } = await me(steve);
  const [x, y] = [Math.floor(body.x), Math.round(body.y)];
  expect(await block(alex, x, y)).not.toBe(0);
  const at = await steve.evaluate(([a, b]) => (window as any).burrow.screen(a, b), [x, y]);
  await steve.mouse.move(at.x, at.y);
  await steve.mouse.down();
  await expect.poll(() => block(steve, x, y)).toBe(0);
  await steve.mouse.up();
  await expect.poll(() => block(alex, x, y), { timeout: 1000 }).toBe(0);
});

test('a wrong password is explained, and the right one works after it', async ({ browser }) => {
  const page = await visit(browser);
  await join_(page, 'Steve', 'nope');
  await expect(page.getByRole('alert')).toHaveText('Wrong password.');
  await join_(page, 'Steve');
  await inGame(page);
});

test('a taken name is explained; the owner keeps it after a reload', async ({ browser }) => {
  const steve = await visit(browser);
  await join_(steve, 'Steve');
  await inGame(steve);
  const other = await visit(browser);
  await join_(other, 'steve');
  await expect(other.getByRole('alert')).toContainText('belongs to someone else');
  await steve.reload();
  await expect(steve.getByLabel('Name')).toHaveValue('Steve');
  await join_(steve, 'Steve');
  await inGame(steve);
});

test('both come back by themselves after the server restarts', async ({ browser }) => {
  const steve = await visit(browser);
  const alex = await visit(browser);
  await join_(steve, 'Steve');
  await join_(alex, 'Alex');
  await inGame(steve);
  await inGame(alex);
  await stop();
  for (const p of [steve, alex]) await expect(p.getByRole('status')).toContainText('Connection lost');
  await start();
  for (const p of [steve, alex]) {
    await expect(p.getByRole('status')).toBeHidden({ timeout: 15_000 });
    await expect.poll(() => online(p)).toEqual(['Alex', 'Steve']);
  }
});

test('a second window takes over, and the first one does not fight back', async ({ browser }) => {
  const first = await visit(browser);
  await join_(first, 'Steve');
  await inGame(first);
  const second = await first.context().newPage();
  await second.goto(`http://127.0.0.1:${PORT}/?debug`);
  await join_(second, 'Steve');
  await inGame(second);
  await expect(first.getByRole('alert')).toContainText('another window');
  await second.waitForTimeout(3000);
  await expect(second.getByRole('status')).toBeHidden();
  // The old game is still behind the form; its keys must not swallow the letters.
  await first.getByLabel('Name').fill('');
  await first.getByLabel('Name').pressSequentially('Adda');
  await expect(first.getByLabel('Name')).toHaveValue('Adda');
});

test('works over plain http on the network address, as for friends', async ({ browser }) => {
  const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  test.skip(!lan);
  const page = await visit(browser, lan);
  expect(await page.evaluate(() => isSecureContext)).toBe(false);
  await join_(page, 'Steve');
  await inGame(page);
});

test('a server that never answers is explained, instead of waiting forever', async ({ browser }) => {
  const page = await visit(browser);
  await page.routeWebSocket(/\/ws$/, () => {}); // accepts the connection, then silence
  await page.reload();
  await join_(page, 'Steve');
  await expect(page.getByRole('alert')).toContainText('does not answer', { timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Join' })).toBeEnabled();
});

test('a connection that goes silent during play is noticed, and comes back', async ({ browser }) => {
  const page = await visit(browser);
  let silent = false;
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    const mine = !silent; // only the first connection goes silent
    ws.onMessage((m) => void ((silent && mine) || server.send(m)));
    server.onMessage((m) => void ((silent && mine) || ws.send(m)));
  });
  await page.reload();
  await join_(page, 'Steve');
  await inGame(page);
  silent = true;
  await expect(page.getByRole('status')).toContainText('Connection lost', { timeout: 8000 });
  await expect(page.getByRole('status')).toBeHidden({ timeout: 8000 });
});

test('two login tabs in one browser keep both names', async ({ browser }) => {
  const a = await visit(browser);
  const b = await a.context().newPage();
  await b.goto(`http://127.0.0.1:${PORT}/?debug`);
  await join_(a, 'Steve');
  await inGame(a);
  await join_(b, 'Alex');
  await inGame(b);
  await a.bringToFront();
  await a.reload();
  await join_(a, 'Steve');
  await inGame(a);
});

test('the game page: who plays, play, back to the menu, and play again at the same place', async ({ browser }) => {
  const steve = await visit(browser);
  const alex = await visit(browser);
  await join_(steve, 'Steve');
  await join_(alex, 'Alex');
  const who = alex.locator('#card-burrow .who');
  await expect(who).toHaveText('Nobody is playing.');
  await inGame(steve);
  await expect(who).toHaveText('Playing: Steve');
  await steve.keyboard.down('d');
  await steve.waitForTimeout(800);
  await steve.keyboard.up('d');
  await steve.waitForTimeout(400);
  const x = (await me(steve)).body.x;
  await steve.getByRole('button', { name: 'Menu' }).click();
  await expect(who).toHaveText('Nobody is playing.');
  await expect(steve.locator('canvas')).toHaveCount(0);
  await inGame(steve);
  expect((await me(steve)).body.x).toBeCloseTo(x, 1);
});

test('Space jumps after a visit to the menu, and does not press a button', async ({ browser }) => {
  const page = await visit(browser);
  await join_(page, 'Steve');
  await inGame(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await inGame(page);
  await page.keyboard.down(' ');
  await expect.poll(async () => (await me(page)).body.grounded).toBe(false);
  await page.keyboard.up(' ');
  await expect(page.locator('#lobby')).toBeHidden();
});

test('a quiet game page stays connected', async ({ browser }) => {
  const page = await visit(browser);
  await join_(page, 'Steve');
  await expect(page.locator('#lobby')).toBeVisible();
  for (let n = 0; n < 16; n++) {
    await page.waitForTimeout(500);
    await expect(page.getByRole('status')).toBeHidden();
  }
});

test('a page from before the arcade is asked to reload', async ({ browser }) => {
  const page = await visit(browser);
  const answer = await page.evaluate(
    () =>
      new Promise((done) => {
        const ws = new WebSocket(`ws://${location.host}/ws`);
        ws.onopen = () => ws.send(JSON.stringify({ t: 'join', v: 1, name: 'Steve', password: 'let me in' }));
        ws.onmessage = (e) => done(JSON.parse(e.data));
      }),
  );
  expect(answer).toEqual({ t: 'refused', why: 'version' });
});
