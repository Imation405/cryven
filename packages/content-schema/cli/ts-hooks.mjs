// Запуск исходников TypeScript монорепозитория в Node без сборки и без зависимостей (Node ≥ 22.15):
//   node --experimental-transform-types --import ./packages/content-schema/cli/ts-hooks.mjs <файл.ts>
// Исходники пишутся под moduleResolution "bundler": импорты без расширений и JSON без `with { type: "json" }`.
// Хук добавляет .ts / /index.ts и атрибут json — больше ничего.
import { registerHooks } from "node:module";

function resolveWithTs(spec, ctx, next) {
  try {
    return next(spec, ctx);
  } catch (e) {
    if (!spec.startsWith(".") || /\.[cm]?[jt]s(on)?$/.test(spec)) throw e;
    for (const suffix of [".ts", "/index.ts"]) {
      try {
        return next(spec + suffix, ctx);
      } catch {
        // пробуем следующий вариант
      }
    }
    throw e;
  }
}

registerHooks({
  resolve(spec, ctx, next) {
    const r = resolveWithTs(spec, ctx, next);
    return r.url.endsWith(".json") ? { ...r, importAttributes: { type: "json" } } : r;
  },
});
