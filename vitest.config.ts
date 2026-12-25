import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    setupFiles: ['./vitest.setup.ts'],
    // One process per test file: module-level state (env, in-memory caches) cannot leak between suites.
    pool: 'forks',
    isolate: true,
  },
});
