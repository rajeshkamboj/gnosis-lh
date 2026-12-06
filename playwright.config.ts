import { defineConfig } from 'playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://127.0.0.1:3000' },
  webServer: {
    command: 'npm run start -- --hostname 127.0.0.1',
    url: 'http://127.0.0.1:3000/login',
    timeout: 90_000,
    stderr: 'pipe',
    env: { SUPABASE_TEST_SERVICE_ROLE_KEY: '' },
  },
  reporter: 'list',
});
