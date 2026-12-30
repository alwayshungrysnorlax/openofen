import type { Page } from '@playwright/test';
import { connect, expect, expectAccessible, heading, hold, run, startBaking, stopButton, test } from './helpers';

const startDemo = async (page: Page) => {
  await page.clock.install({ time: new Date('2026-12-28T07:35:00') });
  await page.goto('/');
  await page.getByRole('button', { name: 'Ohne Ofen ausprobieren' }).click();
  await run(page, 500);
  await expect(heading(page, 'Ofen bereit')).toBeVisible();
};

test('demo runs from start to done without an oven', async ({ page }) => {
  await startDemo(page);
  await expect(page.getByText('Demo', { exact: true })).toBeVisible();
  await startBaking(page);
  await page.getByRole('button', { name: 'Tür öffnen' }).click();
  await run(page, 500);
  await expect(heading(page, 'Ofen angehalten')).toBeVisible();
  await page.getByRole('button', { name: 'Tür schließen' }).click();
  await run(page, 500);
  await page.getByRole('button', { name: 'Vorspulen' }).click();
  await run(page, 9000);
  await expect(heading(page, 'Fertig gebacken')).toBeVisible();
  await page.getByRole('button', { name: 'Neues Programm' }).click();
  await expect(heading(page, 'Ofen bereit')).toBeVisible();
});

test('has a strict policy, the disclaimer and all licences', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('OpenOfen – Backofen-App für den BZO 3.0 (inoffiziell)');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("default-src 'none'");
  expect(csp).not.toMatch(/unsafe|http|\*/);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByText('Über OpenOfen').click();
  await expect(page.getByText('Kein Produkt des Herstellers')).toBeVisible();
  const policy = page.getByRole('link', { name: 'Datenschutzerklärung' });
  await expect(policy).toHaveAttribute('href', 'https://s0urced.com/de/privacy/#openofen');
  await expect(policy).toHaveAttribute('rel', 'noopener noreferrer');
  await page.getByText('Impressum').click();
  await expect(page.getByText('s0urced, Robert Velik, Zug, Schweiz. Kontakt: support@s0urced.com')).toBeVisible();
  await page.getByText('Lizenzen').click();
  const licences = page.getByLabel('Lizenzen');
  for (const name of ['preact', '@capacitor-community/bluetooth-le', 'Barlow']) await expect(licences).toContainText(name);
  await expectAccessible(page);
});

test('refuses to run inside another page', async ({ page }) => {
  await page.route('**/frame.html', (route) => route.fulfill({ contentType: 'text/html', body: '<title>x</title><iframe src="/"></iframe>' }));
  await page.goto('/frame.html');
  await expect(page.frameLocator('iframe').getByText('nicht eingebettet')).toBeVisible();
  await expect(page.frameLocator('iframe').getByRole('button')).toHaveCount(0);
});

test('works offline once it was opened', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Ohne Ofen ausprobieren' })).toBeVisible();
});

test('remembers language and theme', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('radio', { name: 'English' }).check();
  await page.getByRole('radio', { name: 'Dark' }).check();
  await page.reload();
  await expect(heading(page, 'Not connected')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('is German on a phone that is set to English', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByRole('button', { name: 'Ohne Ofen ausprobieren' })).toBeVisible();
  await context.close();
});

test('sends iPhone browsers to the app instead of failing', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'de-AT', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1' });
  const page = await context.newPage();
  await page.addInitScript(() => { Reflect.deleteProperty(Navigator.prototype, 'bluetooth'); });
  await page.goto('/');
  await expect(page.getByText('Safari kann kein Bluetooth')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ohne Ofen ausprobieren' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verbinden' })).toHaveCount(0);
  await context.close();
});

for (const theme of ['light', 'dark'] as const) {
  test(`every screen is accessible, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto('/');
    await expectAccessible(page);
    await connect(page);
    await expectAccessible(page);
    await startBaking(page);
    await expectAccessible(page);
    await page.evaluate(() => window.oven.door(true));
    await run(page, 16_000);
    await expectAccessible(page);
    await page.evaluate(() => { window.oven.door(false); window.oven.faults.ignoreStop = true; });
    await stopButton(page).click();
    await run(page, 1000);
    await expectAccessible(page);
    await page.evaluate(() => { window.oven.faults.ignoreStop = false; });
    await run(page, 16_000);
    await page.clock.runFor(360_000);
    await run(page, 3000);
    await expect(heading(page, 'Fertig gebacken')).toBeVisible();
    await expectAccessible(page);
  });
}

for (const [name, size, zoom] of [
  ['small phone', { width: 360, height: 640 }, 1],
  ['phone on its side', { width: 844, height: 390 }, 1],
  ['desktop', { width: 1280, height: 800 }, 1],
  ['text at 200 %', { width: 390, height: 844 }, 2],
] as const) {
  test(`stop stays on screen: ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await connect(page);
    if (zoom !== 1) await page.evaluate((z) => { document.documentElement.style.fontSize = `${z * 100}%`; }, zoom);
    const check = async () => {
      await expect(stopButton(page)).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      const covered = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll('.say > *, .stop, .knob')].map((e) => e.getBoundingClientRect());
        return boxes.some((a, i) => boxes.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
      });
      expect(covered).toBe(false);
      const small = await page.evaluate(() => [...document.querySelectorAll('button, .programme')]
        .filter((e) => e.checkVisibility() && !e.classList.contains('hidden')).map((e) => ({ text: e.textContent, box: e.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 48 || box.height < 48).map(({ text }) => text));
      expect(small).toEqual([]);
    };
    await check();
    await hold(page);
    await run(page, 1000);
    await expect(heading(page, 'Ofen bäckt')).toBeVisible();
    await check();
  });
}
