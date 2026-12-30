import { defineConfig } from 'vitest/config';
import { coverageOf } from '../../scripts/vitest-coverage.mjs';

export default defineConfig({
  test: { coverage: coverageOf(['src/**/*.ts', 'channel/core.js']) },
});
