import { readFileSync } from 'node:fs';
import { connect, expect, heading, run, startBaking, test } from '../e2e/helpers';

const TEXTS = {
  de: { ready: 'Ofen bereit', baking: 'Ofen bäckt', done: 'Fertig gebacken' },
  en: { ready: 'Oven ready', baking: 'Oven is baking', done: 'Done baking' },
} as const;

for (const language of ['de', 'en'] as const) {
  test(`screenshots ${language}`, async ({ page }, { project }) => {
    const t = TEXTS[language];
    const shot = (name: string) => page.screenshot({ path: `native/store/${project.name}/${language}/${name}.png`, animations: 'disabled' });
    await connect(page);
    // The tests speak German, so the language changes only after everything was started.
    const translate = async () => {
      if (language === 'de') return;
      await page.getByRole('button', { name: 'Einstellungen' }).click();
      await page.getByRole('radio', { name: 'English' }).check();
      await page.getByRole('button', { name: 'Close' }).click();
      await run(page, 1000);
    };
    const back = async () => {
      if (language === 'de') return;
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('radio', { name: 'Deutsch' }).check();
      await page.getByRole('button', { name: 'Schließen' }).click();
      await run(page, 1000);
    };
    await translate();
    await expect(heading(page, t.ready)).toBeVisible();
    await shot('1-ready');
    await back();
    await startBaking(page);
    await run(page, 1000);
    await translate();
    await page.clock.runFor(210_000);
    await expect(heading(page, t.baking)).toBeVisible();
    await shot('2-baking');
    await page.clock.runFor(150_000);
    await run(page, 9000);
    await expect(heading(page, t.done)).toBeVisible();
    await shot('3-done');
    await page.getByRole('button', { name: language === 'de' ? 'Einstellungen' : 'Settings' }).click();
    await run(page, 1000);
    await shot('4-settings');
  });
}

for (const [language, claim] of [['de', 'Backofen per Bluetooth bedienen'], ['en', 'Control your oven over Bluetooth']] as const) {
  test(`feature graphic ${language}`, async ({ page }, { project }) => {
    test.skip(project.name !== 'android', 'only Google Play wants one');
    const file = (path: string) => readFileSync(path).toString('base64');
    await page.setViewportSize({ width: 1024, height: 500 });
    await page.setContent(`<meta name="viewport" content="width=device-width"><style>
      @font-face { font-family: Barlow; font-weight: 500; src: url(data:font/woff2;base64,${file('src/ui/fonts/barlow-500.woff2')}) }
      @font-face { font-family: Barlow; font-weight: 700; src: url(data:font/woff2;base64,${file('src/ui/fonts/barlow-700.woff2')}) }
      body { margin: 0; height: 500px; display: flex; align-items: center; justify-content: center; gap: 44px; background: #1b4a49; color: #f1f4f0; font: 500 37px Barlow }
      img { width: 310px } b { display: block; font-size: 116px; line-height: 1.1 }
    </style><img alt="" src="data:image/svg+xml;base64,${file('public/icon.svg')}"><div><b>OpenOfen</b>${claim}</div>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `native/store/android/${language}/feature-graphic.png`, scale: 'css' });
  });
}
