import { defineConfig } from 'vitest/config';
import { coverageOf } from '../../scripts/vitest-coverage.mjs';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 20000,
    setupFiles: ['./vitest.setup.ts'],
    coverage: coverageOf(['src/**/*.ts']),
  },
});
