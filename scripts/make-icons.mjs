// Renders every app icon from one drawing. Run `npm run icons` after changing it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const roll = 'M2 50C2 18 28 2 62 2s60 16 60 48c0 13-13 17-60 17S2 63 2 50z';
/** The oven window, 100 x 100. */
const mark = `
  <defs><linearGradient id="h" x2="0" y2="1"><stop stop-color="#6a200b"/><stop offset="1" stop-color="#ea701f"/></linearGradient>
  <clipPath id="c"><path d="${roll}"/></clipPath></defs>
  <rect x="6" y="12" width="88" height="68" rx="15" fill="#0c1413" stroke="#dfe5e1" stroke-width="4"/>
  <rect x="13" y="19" width="74" height="54" rx="9" fill="url(#h)"/>
  <path d="M24 28h52" stroke="#ffc55c" stroke-width="4" stroke-linecap="round"/>
  <g transform="translate(24 36) scale(.42)"><path d="${roll}" fill="#e2a452"/><path clip-path="url(#c)" d="M0 52c30 12 86 14 124-14v34H0z" fill="#a35f25"/>
  <path d="M34 40c3-12 10-20 19-24M60 42c0-12 4-21 11-27M86 41c-1-10 1-17 6-22" fill="none" stroke="#fbe3b0" stroke-width="7" stroke-linecap="round"/></g>
  <path d="M19 67h62" stroke="#dfe5e1" stroke-width="3" stroke-linecap="round"/>
  <path d="M20 90h60" stroke="#dfe5e1" stroke-width="6" stroke-linecap="round"/>`;

/** `scale`: share of the canvas taken by the mark. `corner`: 0 = square, 0.5 = circle, null = no ground. */
const icon = (scale, corner) => {
  const offset = 50 - 50 * scale;
  const ground = corner === null ? '' : `<rect width="100" height="100" rx="${corner * 100}" fill="#1b4a49"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${ground}<g transform="translate(${offset} ${offset}) scale(${scale})">${mark}</g></svg>`;
};

const RES = 'native/android/app/src/main/res';
const files = [
  ['public/icon-192.png', 192, icon(0.8, 0.22)],
  ['public/icon-512.png', 512, icon(0.8, 0.22)],
  ['public/icon-maskable-512.png', 512, icon(0.62, 0)],
  ['public/apple-touch-icon.png', 180, icon(0.76, 0)],
  ['native/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', 1024, icon(0.76, 0)],
  ['native/store/play-icon-512.png', 512, icon(0.76, 0)],
];
for (const [density, factor] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  files.push([`${RES}/mipmap-${density}/ic_launcher.png`, 48 * factor, icon(0.78, 0.2)]);
  files.push([`${RES}/mipmap-${density}/ic_launcher_round.png`, 48 * factor, icon(0.66, 0.5)]);
  files.push([`${RES}/mipmap-${density}/ic_launcher_foreground.png`, 108 * factor, icon(0.5, null)]);
}

writeFileSync('public/icon.svg', `${icon(0.8, 0.22)}\n`);
mkdirSync('native/store', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [path, size, svg] of files) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  // Apple rejects icons with an alpha channel; these are fully opaque anyway.
  await page.screenshot({ path, omitBackground: !path.includes('ios') && !path.includes('store') });
}
await browser.close();
console.log(`${files.length + 1} icons written.`);
