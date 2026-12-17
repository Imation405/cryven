// Минимальные типы Node API для тестов netsim. @types/node не подключаем — новые зависимости
// только по согласованию (AGENTS.md, правило 2). Объявлены модули, а не глобальные имена:
// в исходниках ядра process/Buffer по-прежнему недоступны, импорт node:* сразу заметен на ревью.
declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function writeFileSync(path: string, data: string): void;
}
declare module "node:url" {
  export function fileURLToPath(url: string): string;
}
declare module "node:process" {
  export const env: Record<string, string | undefined>;
}
interface ImportMeta {
  readonly url: string;
}
