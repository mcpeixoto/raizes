import { defineConfig } from 'vitest/config';

// web/ has its own vitest config and dependencies; the root suite covers src/ only.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'] },
});
