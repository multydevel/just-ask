import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: { bindings: {
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          // Most tests cover a normal deployment; demo.test.ts turns demo mode on.
          DEMO_MODE: 'false',
        },
      },
    }),
  ],
  test: { setupFiles: ['./test/setup.ts'] },
}));
