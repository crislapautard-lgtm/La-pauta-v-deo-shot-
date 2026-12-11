import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.mjs',
  timeout: 240000,
  expect: { timeout: 30000 },
  reporter: [['list']],
  outputDir: 'test-results/e2e-playwright',
  workers: 1,
  use: {
    browserName: 'chromium',
    headless: true,
    viewport: { width: 600, height: 1000 },
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--enable-unsafe-swiftshader',
        '--autoplay-policy=no-user-gesture-required'
      ]
    }
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4174 --strictPort',
    url: 'http://127.0.0.1:4174/La-pauta-v-deo-shot-/',
    reuseExistingServer: !process.env.CI,
    timeout: 60000
  }
});
