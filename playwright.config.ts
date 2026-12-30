import { defineConfig, devices } from '@playwright/test';

// Another project may use the usual port.
const port = process.env.E2E_PORT ?? '4173';

// Tests run against the production build, because only that carries the CSP.
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL: `http://localhost:${port}`, locale: 'de-AT' },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } }],
  webServer: {
    command: `npm run build && npm run preview -- --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
  },
});
