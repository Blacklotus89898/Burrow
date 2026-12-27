import { expect, type Page, test } from '@playwright/test';

const stage = (page: Page) => page.evaluate(() => structuredClone((window as any).backbeat.stage()));

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?solo=1&game=backbeat&debug');
  await expect(page.getByText('Click or press a key to start')).toBeVisible();
});
test.afterEach(() => expect(errors).toEqual([]));

test('drop a sound and it is booked on a bar', async ({ page }) => {
  await page.mouse.click(640, 360); // the start overlay
  await expect.poll(() => page.evaluate(() => (window as any).backbeat?.time())).toBeGreaterThan(0);
  await page.keyboard.press('1');
  await page.locator('[data-sound="b1"]').click();
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[0].sound)).toBe('b1');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.booked().length), { timeout: 8000 }).toBeGreaterThan(0);
  const seg = await page.evaluate(() => (window as any).backbeat.booked()[0]);
  expect(seg.sound).toBe('b1');
});

test('drag a sound onto a character', async ({ page }) => {
  await page.mouse.click(640, 360);
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 }); // raw mouse moves do not wait for it
  const from = (await page.locator('[data-sound="c2"]').boundingBox())!;
  const to = (await page.locator('[data-slot="5"]').boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[5].sound)).toBe('c2');
});

test('Q toggles character 1 and M mutes it', async ({ page }) => {
  await page.mouse.click(640, 360);
  await page.keyboard.press('1');
  await page.locator('[data-sound="l2"]').click();
  await page.keyboard.press('q');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[0].on)).toBe(false);
  await page.keyboard.press('m');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[0].mute)).toBe(true);
});

test('a save code loads, a broken one is refused', async ({ page }) => {
  await page.mouse.click(640, 360);
  await page.getByLabel('Save code').fill('nonsense');
  await page.getByRole('button', { name: 'Load' }).click();
  await expect(page.getByText("That code doesn't work.")).toBeVisible();
  await page.getByLabel('Save code').fill('bb1-120-p-v3-_-_-_-_-_-_-_');
  await page.getByRole('button', { name: 'Load' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().bpm)).toBe(120);
  expect((await stage(page)).slots[0].sound).toBe('v3');
});

test('a key that does not unlock audio does not lock the start screen', async ({ page }) => {
  await page.keyboard.press('Escape');
  await page.mouse.click(640, 360);
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 });
});

test('the key that starts the sound does nothing else', async ({ page }) => {
  await page.keyboard.press('Space');
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 });
  expect((await stage(page)).playing).toBe(true);
});

test('a sound can be placed with the keyboard', async ({ page }) => {
  await page.mouse.click(640, 360);
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 });
  await page.keyboard.press('4');
  await page.locator('[data-sound="v2"]').focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await stage(page)).slots[3].sound).toBe('v2');
});

async function ready(page: Page) {
  await page.mouse.click(640, 360);
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 });
}
const booked = (page: Page) => page.evaluate(() => structuredClone((window as any).backbeat.booked()));

test('Tab makes a hit character; Q plays one hit on a beat', async ({ page }) => {
  await ready(page);
  await page.keyboard.press('1');
  await page.locator('[data-sound="b4"]').click();
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await stage(page)).slots[0].mode).toBe('hit');
  await page.keyboard.press('q');
  await expect.poll(async () => (await booked(page)).filter((x: any) => x.kind === 'hit').length).toBe(1);
});

test('a gate plays while held and stops after release', async ({ page }) => {
  await ready(page);
  await page.keyboard.press('2');
  await page.locator('[data-sound="c1"]').click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await stage(page)).slots[1].mode).toBe('gate');
  await page.keyboard.down('w');
  await expect.poll(async () => (await booked(page)).filter((x: any) => x.slot === 1).length, { timeout: 8000 }).toBeGreaterThan(0);
  await page.keyboard.up('w');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stops().length)).toBe(1);
});

test('drag a character to a new place on the stage', async ({ page }) => {
  await ready(page);
  const ch = (await page.locator('[data-slot="0"]').boundingBox())!;
  const st = (await page.locator('.bb-stage').boundingBox())!;
  await page.mouse.move(ch.x + ch.width / 2, ch.y + ch.height / 2);
  await page.mouse.down();
  await page.mouse.move(st.x + st.width * 0.9, st.y + st.height * 0.9, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await stage(page)).slots[0].x).toBeGreaterThan(70);
  expect((await stage(page)).slots[0].y).toBeGreaterThan(70);
});
