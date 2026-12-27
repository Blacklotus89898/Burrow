import { type ChildProcess, execSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, expect, type Page, test } from '@playwright/test';

export const PORT = 5198;
let data: string;
let server: ChildProcess | null = null;
let extraEnv: Record<string, string> = {};

export async function start() {
  server = spawn('node', ['dist/main.mjs'], {
    env: { ...process.env, PORT: String(PORT), BURROW_PASSWORD: 'let me in', BURROW_DATA: data, ...extraEnv },
    stdio: 'inherit',
  });
  await expect.poll(() => fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.status, () => 0)).toBe(200);
}
export async function stop() {
  const p = server;
  server = null;
  if (!p || p.exitCode !== null) return;
  await new Promise((done) => p.once('exit', done).kill());
}

/** Every test gets its own server with an empty world. env: more settings for it. */
export function freshServer(env: Record<string, string> = {}): void {
  test.beforeAll(() => void execSync('npm run build', { stdio: 'ignore' }));
  test.beforeEach(async () => {
    extraEnv = env;
    data = mkdtempSync(join(tmpdir(), 'burrow-e2e-'));
    await start();
  });
  test.afterEach(async ({ browser }) => {
    // Open pages would reconnect to the next test's server and take the names.
    for (const c of browser.contexts()) await c.close();
    await stop();
  });
}

export async function visit(browser: Browser, host = '127.0.0.1') {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => expect(String(e)).toBe(''));
  await page.goto(`http://${host}:${PORT}/?debug`);
  return page;
}
export async function join_(page: Page, name: string, password = 'let me in') {
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Join' }).click();
}
