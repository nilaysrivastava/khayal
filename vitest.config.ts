import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: [
      'engine/tests/**/*.test.ts',
      'backend/tests/**/*.test.ts',
      'frontend/tests/**/*.test.ts',
    ],
  },
});
