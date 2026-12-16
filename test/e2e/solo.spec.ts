import { expect, type Page, test } from '@playwright/test';

const me = (page: Page) => page.evaluate(() => structuredClone((window as any).burrow.me()));
const block = (page: Page, x: number, y: number) => page.evaluate(([a, b]) => (window as any).burrow.block(a, b), [x, y]);
async function pointAt(page: Page, x: number, y: number) {
  const p = await page.evaluate(([a, b]) => (window as any).burrow.screen(a, b), [x, y]);
  await page.mouse.move(p.x, p.y);
}

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?solo=42&debug');
  await page.waitForFunction(() => (window as any).burrow?.me()?.body.grounded);
});
test.afterEach(() => expect(errors).toEqual([]));

test('run, dig and place', async ({ page }) => {
  const start = (await me(page)).body;
  await page.keyboard.down('d');
  await page.waitForTimeout(1000);
  await page.keyboard.up('d');
  await page.waitForTimeout(600);
  const { body } = await me(page);
  expect(body.x - start.x).toBeGreaterThan(3); // hills can slow a run

  const x = Math.floor(body.x);
  const y = Math.round(body.y);
  expect(await block(page, x, y)).not.toBe(0);
  await pointAt(page, x, y);
  await page.mouse.down();
  await expect.poll(() => block(page, x, y)).toBe(0);
  await page.mouse.up();
  const dug = (await me(page)).slots[2];
  expect(dug.n).toBe(1);

  await page.waitForTimeout(400);
  const feet = Math.round((await me(page)).body.y);
  const spot = await page.evaluate(
    ([cx, cy]) => {
      const b = (window as any).burrow;
      for (const dx of [2, -2, 3, -3])
        for (let y = cy - 3; y <= cy + 1; y++)
          if (b.block(cx + dx, y) === 0 && b.block(cx + dx, y + 1) !== 0) return [cx + dx, y];
      return null;
    },
    [x, feet],
  );
  expect(spot).not.toBeNull();
  await page.keyboard.press('1');
  await pointAt(page, spot![0], spot![1]);
  await page.mouse.click(0, 0, { button: 'middle' }); // an unrelated button does nothing
  await pointAt(page, spot![0], spot![1]);
  await page.mouse.down({ button: 'right' });
  await expect.poll(() => block(page, spot![0], spot![1])).toBe(7);
  await page.mouse.up({ button: 'right' });
  expect((await me(page)).slots[0].n).toBe(49);
});

test('the player stops when the page loses focus', async ({ page }) => {
  await page.keyboard.down('a');
  await page.waitForTimeout(300);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(500);
  const x = (await me(page)).body.x;
  await page.waitForTimeout(300);
  expect((await me(page)).body.x).toBe(x);
});
