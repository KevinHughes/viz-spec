import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Computers that test for others can be ten times as slow as the one that this was written on.
  test: { testTimeout: 60_000, hookTimeout: 60_000, expect: { poll: { timeout: 10_000 } } },
})
