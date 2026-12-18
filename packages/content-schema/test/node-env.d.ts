// Минимальные типы Node API для тестов content-schema. @types/node не подключаем — новые зависимости
// только по согласованию (AGENTS.md, правило 2). Объявлены модули, а не глобальные имена:
// в исходниках пакета process/Buffer недоступны, импорт node:* сразу заметен на ревью.
declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function writeFileSync(path: string, data: string): void;
  export function readdirSync(path: string, options: { recursive: true }): string[];
  export function statSync(path: string): { isFile(): boolean };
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
