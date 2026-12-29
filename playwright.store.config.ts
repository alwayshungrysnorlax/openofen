import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

// `npm run store-images` renders the pictures for the store pages into native/store/.
export default defineConfig({
  ...base,
  testDir: 'tests/store',
  projects: [
    // Google Play promotes apps only with 9:16 pictures of at least 1080 x 1920.
    { name: 'android', use: { ...devices['Pixel 7'], viewport: { width: 432, height: 768 }, deviceScaleFactor: 2.5 } },
    // 1320 x 2868, the 6.9 inch size of App Store Connect.
    { name: 'iphone', use: { ...devices['Pixel 7'], viewport: { width: 440, height: 956 }, deviceScaleFactor: 3 } },
  ],
});
