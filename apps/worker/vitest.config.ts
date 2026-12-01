import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // A test without an assertion cannot fail; Vitest fails it.
    expect: { requireAssertions: true },
  },
});
