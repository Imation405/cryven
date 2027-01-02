// Минимальные типы Node API для тестов (vitest запускает их в Node). @types/node не подключаем —
// TypeScript 7 не берёт его автоматически, а новые зависимости — только по согласованию.
// Объявлен модуль, а не глобальные имена: в коде приложения импорт node:* сразу заметен на ревью.
declare module "node:fs" {
  export function readFileSync(path: URL): Uint8Array;
  export function readFileSync(path: URL, encoding: "utf8"): string;
}
