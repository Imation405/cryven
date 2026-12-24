import { defineConfig } from "vitest/config";

// Тесты логики приложения (без React Native): `npm test -w @cryven/mobile`.
export default defineConfig({
  test: { include: ["src/**/*.test.{ts,js}"], environment: "node" },
});
