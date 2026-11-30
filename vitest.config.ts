import { defineConfig } from 'vitest/config';

// Les tests vivent dans tests/ ; vite.config.ts est réservé à la visualisation.
export default defineConfig({
  test: {
    root: '.',
    include: ['tests/**/*.test.ts'],
    testTimeout: 60000,
  },
});
