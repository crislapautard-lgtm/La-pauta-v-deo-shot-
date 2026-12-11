import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.mjs',
  timeout: 240000,
  expect: { timeout: 30000 },
  reporter: [['list'], ['html', { outputFolder: 'test-results/html-report', open: 'never' }]],
  outputDir: 'test-results/playwright',
  workers: 1,
  projects: [{
    name: 'chromium',
    use: {
      browserName: 'chromium',
      headless: true,
      baseURL: 'http://127.0.0.1:4173/La-pauta-v-deo-shot-/',
      viewport: { width: 600, height: 1000 },
      launchOptions: {
        args: [
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--autoplay-policy=no-user-gesture-required',
          '--disable-background-timer-throttling',
          '--disable-renderer-backgrounding',
          '--disable-backgrounding-occluded-windows'
        ]
      }
    }
  }],
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/La-pauta-v-deo-shot-/',
    reuseExistingServer: !process.env.CI,
    timeout: 120000
  }
});
