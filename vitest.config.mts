import { defineConfig } from "vitest/config";

// Общий запуск тестов всех пакетов из корня: `npm test`.
// apps/mobile подключит свои тесты сам (поток B); apps/playground — поток A.
export default defineConfig({
  test: {
    include: [
      "packages/*/src/**/*.test.ts",
      "packages/*/test/**/*.test.ts",
      "apps/playground/src/**/*.test.ts",
    ],
  },
});
