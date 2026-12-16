import { expect, type Page, test } from '@playwright/test';
import { freshServer, join_, visit } from './server.ts';

freshServer();

const state = (p: Page) => p.evaluate(() => structuredClone((window as any).fuse?.state()));
const phase = async (p: Page) => (await state(p))?.phase;
const me = (p: Page) => p.evaluate(() => structuredClone((window as any).fuse.me()));
const bombs = (p: Page) => p.evaluate(() => structuredClone((window as any).fuse.bombs()));
const open = async (p: Page, name: string) => {
  await join_(p, name);
  await play(p);
};
const play = async (p: Page) => {
  await p.getByRole('button', { name: 'Play Short Fuse' }).click();
  await expect.poll(() => phase(p)).toBeTruthy();
};

test('alone: Space starts a round with 3 bots, walk, drop a bomb', async ({ browser }) => {
  const page = await visit(browser);
  await open(page, 'Steve');
  await expect(page.locator('.board')).toContainText('Steve');
  await expect(page.locator('.seat')).toHaveText([/Steve/, /Bot Fern/, /Bot Moss/, /Bot Reed/]);
  await page.keyboard.press(' ');
  await page.keyboard.press(' '); // pressed twice by accident
  await expect.poll(() => phase(page)).toBe('round');
  await page.waitForTimeout(300);
  expect((await bombs(page)).filter((b: any) => b.owner === 0)).toEqual([]); // Space for ready is no bomb
  await expect(page.locator('.board')).toBeHidden();

  await page.keyboard.down('d');
  await expect.poll(async () => (await me(page)).x).toBeGreaterThan(1.4);
  await page.keyboard.up('d');
  await page.waitForTimeout(700);
  await page.keyboard.press(' ');
  await expect.poll(async () => (await bombs(page)).some((b: any) => b.owner === 0)).toBe(true);
  await page.keyboard.down('a');
  await page.waitForTimeout(500);
  await page.keyboard.up('a');
  await page.keyboard.down('s');
  await expect.poll(async () => (await state(page)).round.flames.length, { timeout: 5000, intervals: [50] }).toBeGreaterThan(0);
});

test('two people in one room see each other, and the round waits for both', async ({ browser }) => {
  const steve = await visit(browser);
  const alex = await visit(browser);
  await open(steve, 'Steve');
  await open(alex, 'Alex');
  await steve.getByRole('button', { name: 'Ready (Space)' }).click();
  await expect(steve.locator('.board')).toContainText('Waiting for Alex');
  await expect(alex.locator('.board li')).toHaveText([/✔ Steve/, /… Alex/]);
  await steve.getByLabel('Fill with bots').click();
  await expect(alex.getByLabel('Fill with bots')).not.toBeChecked();
  await alex.keyboard.press(' ');
  await expect.poll(() => phase(steve)).toBe('round');
  expect((await state(alex)).you).toBe(1);
  const x = (await state(steve)).round.fighters[1].x;
  await alex.keyboard.down('ArrowLeft');
  await expect.poll(async () => (await state(steve)).round.fighters[1].x).toBeLessThan(x);
  await alex.getByRole('button', { name: 'Menu' }).click();
  await expect(steve.locator('.note')).toHaveText('Steve wins the round');
  await expect(steve.locator('.seat').first()).toContainText('★☆☆');
  await expect(steve.locator('.board')).toContainText('Without bots a round needs 2 people.', { timeout: 6000 });
});

test('reload in a round and back within 5 s: the same seat', async ({ browser }) => {
  const steve = await visit(browser);
  const alex = await visit(browser);
  await open(steve, 'Steve');
  await open(alex, 'Alex');
  await steve.getByLabel('Fill with bots').click();
  await steve.keyboard.press(' ');
  await alex.keyboard.press(' ');
  await expect.poll(() => phase(alex)).toBe('round');
  await alex.reload();
  await open(alex, 'Alex');
  expect(await state(alex)).toMatchObject({ phase: 'round', you: 1 });
  expect((await me(alex)).out).toBe(false);
  await alex.keyboard.down('ArrowLeft');
  await expect.poll(async () => (await state(steve)).round.fighters[1].x).toBeLessThan(13);
});

test('one in Burrow, one in the bomber game, then they change places', async ({ browser }) => {
  const steve = await visit(browser);
  const alex = await visit(browser);
  await join_(steve, 'Steve');
  await steve.getByRole('button', { name: 'Play Burrow' }).click();
  await open(alex, 'Alex');
  await steve.waitForFunction(() => (window as any).burrow?.me()?.body.grounded);
  await steve.getByRole('button', { name: 'Menu' }).click();
  await expect(steve.locator('#card-fuse .who')).toHaveText('Playing: Alex');
  await alex.getByRole('button', { name: 'Menu' }).click();
  await alex.getByRole('button', { name: 'Play Burrow' }).click();
  await alex.waitForFunction(() => (window as any).burrow?.me()?.body.grounded);
  await play(steve);
  expect(await alex.evaluate(() => (window as any).fuse)).toBeUndefined();
  expect((await state(steve)).people).toHaveLength(1);
});

for (const [width, height] of [[1280, 720], [1920, 1080]]) {
  test(`everything fits at ${width} x ${height}`, async ({ browser }) => {
    const page = await visit(browser);
    await page.setViewportSize({ width, height });
    await open(page, 'Sixteen_letters_');
    await page.keyboard.press(' ');
    await expect.poll(() => phase(page)).toBe('round');
    const box = (await page.locator('canvas').boundingBox())!;
    expect(box.x).toBeGreaterThan((await page.locator('.seat').first().boundingBox())!.x + 100);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeGreaterThan(height * 0.7);
    expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
}
