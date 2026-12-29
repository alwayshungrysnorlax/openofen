import { sent, START, STOP } from './fake-bluetooth';
import { connect, expect, heading, hold, holdButton, openWithOven, run, startBaking, stopButton, test } from './helpers';

test('connects, bakes a whole programme and re-bakes', async ({ page }) => {
  await connect(page);
  const handshake = await page.evaluate(() => window.oven.frames);
  expect(handshake[0]).toBe('0008');
  expect(handshake[1]).toMatch(/^01190100008e00000400/);
  expect(handshake[2]).toBe('02180000001400000000');

  await page.getByRole('radio', { name: /^Programm 01/ }).check({ force: true });
  await expect(page.getByRole('timer')).toHaveText('6:30');
  await startBaking(page);
  expect(await sent(page, /^..190000008400000100?02$/)).toBe(1);
  expect(await sent(page, START)).toBe(1);
  await expect(page.getByText('Programm 01')).toBeVisible();
  await expect(page.getByText(/^fertig um 07:4\d$/)).toBeVisible();
  await expect(stopButton(page)).toBeVisible();

  await page.clock.runFor(389_000);
  await run(page, 4000);
  await expect(heading(page, 'Fertig gebacken')).toBeVisible();
  await expect(page.getByText('Vorsicht, heiß')).toBeVisible();
  await expect(stopButton(page)).toBeVisible();

  await hold(page);
  await run(page, 1000);
  await expect(heading(page, 'Ofen bäckt')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nachbacken' })).toBeVisible();
  expect(await sent(page, START)).toBe(2);
});

test('stays on done while the oven says so, then offers re-baking for five minutes', async ({ page }) => {
  await connect(page);
  await startBaking(page);
  await page.clock.runFor(361_000);
  await run(page, 3000);
  await expect(page.getByText('Halten: 1 Min nachbacken')).toBeVisible();
  await page.clock.runFor(120_000);
  await page.evaluate(() => { window.oven.door(true); window.oven.door(false); });
  await run(page, 16_000);
  await expect(page.getByText('Halten: 1 Min nachbacken')).toBeVisible();
  await page.clock.runFor(300_000);
  await expect(heading(page, 'Ofen bereit')).toBeVisible();
  await expect(page.getByText('Halten zum Starten')).toBeVisible();
});

test('re-bakes at any time from the ready screen', async ({ page }) => {
  await connect(page);
  await page.getByRole('radio', { name: /^Nachbacken/ }).check({ force: true });
  await expect(page.getByRole('timer')).toHaveText('1:00');
  await expect(page.getByText('Halten: 1 Min nachbacken')).toBeVisible();
  await startBaking(page);
  await expect(page.getByRole('heading', { name: 'Nachbacken' })).toBeVisible();
  expect(await sent(page, /^..190000008400000100?00$/)).toBe(1);
});

test('a tap or a short hold never starts anything', async ({ page }) => {
  await connect(page);
  await hold(page, 500);
  await run(page, 2000);
  await expect(page.getByText(/^Gedrückt halten/)).toBeVisible();
  // Sliding off the button cancels as well.
  const box = await holdButton(page).boundingBox();
  await page.mouse.move((box?.x ?? 0) + 40, (box?.y ?? 0) + 40);
  await page.mouse.down();
  await run(page, 300);
  await page.mouse.move(10, 10);
  await run(page, 2000);
  await page.mouse.up();
  expect(await sent(page, START)).toBe(0);
  await expect(heading(page, 'Ofen bereit')).toBeVisible();
});

test('works with the keyboard through a normal confirmation', async ({ page }) => {
  await connect(page);
  await holdButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Programm 00 starten?')).toBeVisible();
  await expect(stopButton(page)).toBeVisible();
  expect(await sent(page, START)).toBe(0);
  await expect(page.getByRole('button', { name: 'Ja, starten' })).toBeFocused();
  await run(page, 1000);
  await page.keyboard.press('Enter');
  await run(page, 1000);
  await expect(heading(page, 'Ofen bäckt')).toBeVisible();
});

for (const gap of [100, 200, 350, 600, 900]) {
  test(`hurried taps on stop never start the oven again, every ${gap} ms`, async ({ page }) => {
    await connect(page);
    await startBaking(page);
    const box = await stopButton(page).boundingBox();
    if (box === null) throw new Error('No stop button');
    for (let i = 0; i < 12; i++) {
      await page.touchscreen.tap(box.x + box.width * (i % 2 === 0 ? 0.3 : 0.5), box.y + box.height / 2);
      await run(page, gap);
    }
    await run(page, 3000);
    expect(await sent(page, STOP)).toBeGreaterThan(0);
    expect(await sent(page, START)).toBe(1);
    await expect(heading(page, 'Ofen bereit')).toBeVisible();
    await expect(page.getByText('Programm 00 starten?')).toHaveCount(0);
  });
}

test('a key that is held down starts nothing', async ({ page }) => {
  await connect(page);
  await holdButton(page).focus();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.down('Enter');
    await run(page, 250);
  }
  await page.keyboard.up('Enter');
  await run(page, 1000);
  expect(await sent(page, START)).toBe(0);
});

test('offers screen readers a way to start without holding', async ({ page }) => {
  await connect(page);
  await page.getByRole('button', { name: 'Starten mit Nachfrage' }).dispatchEvent('click');
  await run(page, 1000);
  await page.getByRole('button', { name: 'Ja, starten' }).click();
  await run(page, 1000);
  await expect(heading(page, 'Ofen bäckt')).toBeVisible();
});

test('changing the programme cancels a hold', async ({ page }) => {
  await connect(page);
  await hold(page, 0);
  const box = await holdButton(page).boundingBox();
  await page.mouse.move((box?.x ?? 0) + 50, (box?.y ?? 0) + 40);
  await page.mouse.down();
  await run(page, 250);
  await page.getByRole('radio', { name: /^Programm 07/ }).evaluate((radio: HTMLInputElement) => radio.click());
  await run(page, 2000);
  await page.mouse.up();
  expect(await sent(page, START)).toBe(0);
});

test('warns when the link drops right after start was sent', async ({ page }) => {
  await connect(page);
  await page.evaluate(() => { window.oven.faults.refuseConnect = true; window.oven.faults.dropAfterStart = true; });
  await hold(page);
  await run(page, 3000);
  expect(await sent(page, START)).toBe(1);
  await expect(page.getByRole('alert')).toContainText('Der Ofen heizt vielleicht!');
  await expect(heading(page, 'Verbindung verloren')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText('Unklar');
});

test('stops with one tap, also with the settings open', async ({ page }) => {
  await connect(page);
  await startBaking(page);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Stopp', exact: true }).click();
  await run(page, 500);
  expect(await sent(page, STOP)).toBe(1);
  await page.getByRole('button', { name: 'Schließen' }).click();
  await expect(page.getByRole('heading', { name: 'Gestoppt' })).toBeVisible();
  await expect(heading(page, 'Ofen bereit')).toBeVisible();
});

test('warns in full width when the oven does not stop', async ({ page }) => {
  await connect(page);
  await startBaking(page);
  await page.evaluate(() => { window.oven.faults.ignoreStop = true; });
  await stopButton(page).click();
  await run(page, 1000);
  expect(await sent(page, STOP)).toBe(3);
  const alarm = page.getByRole('alert');
  await expect(alarm).toContainText('Drücke Start/Stopp am Ofen');
  expect((await alarm.boundingBox())?.width).toBe(page.viewportSize()?.width);
  await expect(page.getByRole('heading', { name: 'Gestoppt' })).toHaveCount(0);
  await page.evaluate(() => { window.oven.faults.ignoreStop = false; });
  await stopButton(page).click();
  await run(page, 1000);
  await expect(page.getByRole('heading', { name: 'Gestoppt' })).toBeVisible();
});

test('explains the open door and freezes the time', async ({ page }) => {
  await connect(page);
  await startBaking(page);
  await page.evaluate(() => window.oven.door(true));
  await run(page, 16_000);
  await expect(heading(page, 'Ofen angehalten')).toBeVisible();
  await expect(page.getByText('bäckt der Ofen von selbst weiter')).toBeVisible();
  const frozen = await page.getByRole('timer').textContent();
  await run(page, 5000);
  await expect(page.getByRole('timer')).toHaveText(frozen ?? '');
  await expect(stopButton(page)).toBeVisible();
  await page.evaluate(() => window.oven.door(false));
  await run(page, 4000);
  await expect(heading(page, 'Ofen bäckt')).toBeVisible();
});

test('allows only stop in an unknown state', async ({ page }) => {
  await connect(page);
  await page.evaluate(() => { window.oven.faults.state = 0x42; });
  await run(page, 16_000);
  await expect(page.getByText('Zustand 0x42 kenne ich nicht')).toBeVisible();
  await expect(holdButton(page)).toHaveCount(0);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(stopButton(page)).toBeVisible();
});

test('is read-only when the model is not confirmed', async ({ page }) => {
  await openWithOven(page);
  await page.evaluate(() => { window.oven.faults.total = 1234; });
  for (const name of ['Weiter', 'Weiter', 'Verbinden']) await page.getByRole('button', { name }).click();
  await run(page, 3000);
  await expect(page.getByText('Modell nicht bestätigt')).toBeVisible();
  await expect(holdButton(page)).toHaveCount(0);
  await expect(stopButton(page)).toBeVisible();
});

test('does not start a different programme and learns the right one', async ({ page }) => {
  await connect(page);
  await page.getByRole('radio', { name: /^Programm 03/ }).check({ force: true });
  await page.evaluate(() => { window.oven.faults.index = 5; });
  await hold(page);
  await run(page, 1000);
  expect(await sent(page, START)).toBe(0);
  await expect(page.getByText(/meldet ein anderes Programm/)).toBeVisible();
  await page.getByRole('button', { name: 'Neu anlernen' }).click();
  await expect(page.getByText(/Nicht starten/)).toBeVisible();
  await page.evaluate(() => window.oven.selectOnOven(4));
  await run(page, 2000);
  await expect(page.getByRole('heading', { name: 'Gemerkt' })).toBeVisible();
});

test('admits a lost link, reconnects without the picker and starts nothing', async ({ page }) => {
  await connect(page);
  await startBaking(page);
  await page.evaluate(() => { window.oven.faults.refuseConnect = true; window.oven.dropLink(); });
  await run(page, 1000);
  await expect(heading(page, 'Verbindung verloren')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Der Ofen bäckt weiter!');
  await expect(page.getByText(/^geschätzt/)).toBeVisible();
  await expect(stopButton(page)).toHaveCount(0);
  await page.evaluate(() => { window.oven.faults.refuseConnect = false; });
  await run(page, 20_000);
  await expect(heading(page, 'Ofen bäckt')).toBeVisible();
  await expect(page.getByText(/^geschätzt/)).toHaveCount(0);
  expect(await sent(page, START)).toBe(1);
  expect(await page.evaluate(() => window.oven.pickerCalls)).toBe(1);
});

test('stays disconnected when the person wants that', async ({ page }) => {
  await connect(page);
  await startBaking(page);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: 'Verbindung trennen' }).click();
  await run(page, 30_000);
  await expect(heading(page, 'Verbindung verloren')).toBeVisible();
  await page.getByRole('button', { name: 'Neu verbinden' }).click();
  await run(page, 3000);
  await expect(heading(page, 'Ofen bäckt')).toBeVisible();
});

test('explains a silent oven and keeps ids out of the diagnostics', async ({ page }) => {
  await connect(page);
  await page.evaluate(() => { window.oven.faults.mute = true; });
  await hold(page);
  await run(page, 3000);
  await expect(page.getByText(/keinen Start gesendet/)).toBeVisible();
  expect(await sent(page, START)).toBe(0);
  await page.evaluate(() => { window.oven.faults.refuseConnect = true; window.oven.dropLink(); });
  await run(page, 1000);
  await page.getByRole('button', { name: 'Verbinden' }).click();
  await run(page, 5000);
  await expect(page.getByRole('heading', { name: 'Verbindung hat nicht geklappt' })).toBeVisible();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByText('Diagnose', { exact: true }).click();
  const log = page.getByLabel('Diagnose');
  await expect(log).toContainText('connect-failed');
  await expect(log).toContainText('> 00 08');
  await expect(log).not.toContainText('fake-device-id');
});

test('a cancelled attempt does not disturb the next one', async ({ page }) => {
  await openWithOven(page);
  for (const name of ['Weiter', 'Weiter', 'Verbinden']) await page.getByRole('button', { name }).click();
  await run(page, 250);
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  for (const name of ['Weiter', 'Weiter', 'Verbinden']) await page.getByRole('button', { name }).click();
  await run(page, 6000);
  await expect(heading(page, 'Ofen bereit')).toBeVisible();
  // Only one handshake reached the oven, and replies are not doubled.
  expect((await page.evaluate(() => window.oven.frames)).filter((f) => f === '0008')).toHaveLength(1);
  await startBaking(page);
});

test('nothing in the address starts or connects anything', async ({ page }) => {
  await openWithOven(page);
  await page.goto('/?start=01&connect=1#start');
  await run(page, 5000);
  expect(await page.evaluate(() => window.oven.frames)).toEqual([]);
  await expect(page.getByRole('heading', { name: 'Ofen einschalten' })).toBeVisible();
});
