import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // A test without an assertion cannot fail; Vitest fails it.
    expect: { requireAssertions: true },
  },
});
