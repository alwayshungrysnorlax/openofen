import { AxeBuilder } from '@axe-core/playwright';
import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installFakeOven } from './fake-bluetooth';

/** Every test fails on console errors and on requests to anyone but the app's own host. */
export const test = base.extend<{ guard: undefined }>({
  guard: [async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('request', (r) => !r.url().startsWith(baseURL ?? '') && problems.push(`request: ${r.url()}`));
    await use(undefined);
    expect(problems).toEqual([]);
  }, { auto: true }],
});

export const heading = (page: Page, text: string) => page.getByRole('heading', { level: 1, name: text });
export const stopButton = (page: Page) => page.getByRole('button', { name: 'Stopp', exact: true });
export const holdButton = (page: Page) => page.getByRole('button', { name: /^Halten/ });

/** The clock is under test control, so a whole bake takes milliseconds. */
export async function openWithOven(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-28T07:35:00') });
  await installFakeOven(page);
  await page.goto('/');
}

export async function connect(page: Page): Promise<void> {
  await openWithOven(page);
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('button', { name: 'Verbinden' }).click();
  await run(page, 3000);
  await expect(heading(page, 'Ofen bereit')).toBeVisible();
}

export async function run(page: Page, ms: number): Promise<void> {
  // Small steps let promises between two timers settle, as in real time.
  for (let left = ms; left > 0; left -= 250) await page.clock.runFor(Math.min(250, left));
}

export async function hold(page: Page, ms = 800): Promise<void> {
  await expect(async () => {
    await run(page, 250);
    await expect(holdButton(page)).toHaveAttribute('data-locked', 'false', { timeout: 50 });
  }).toPass();
  const box = await holdButton(page).boundingBox();
  if (box === null) throw new Error('No hold button');
  await page.mouse.move(box.x + 50, box.y + box.height / 2);
  await page.mouse.down();
  await run(page, ms);
  await page.mouse.up();
}

export async function startBaking(page: Page): Promise<void> {
  await hold(page);
  await run(page, 1000);
  await expect(heading(page, 'Ofen bäckt')).toBeVisible();
}

export async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')} ${n.failureSummary ?? ''}`).join(' | ')}`)).toEqual([]);
}
export { expect };
