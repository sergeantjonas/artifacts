import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.BASE_URL;
if (!baseURL) {
  throw new Error('BASE_URL is not set. `pnpm verify build page` starts the image and sets it.');
}

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { baseURL },
  projects: [
    // WebKit is the engine of Safari, which is what an iPhone runs.
    { name: 'phone', use: { ...devices['iPhone 15'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // What the sandbox stops, and how a file is dropped, differs from one engine to another.
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      testMatch: /(attack|add|change|keys|kept|versions)\.spec\.ts/,
    },
  ],
});
