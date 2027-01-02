// Минимальные типы Node API для тестов и CLI content-schema. @types/node не подключаем — новые зависимости
// только по согласованию (AGENTS.md, правило 2). Объявлены модули, а не глобальные имена:
// в исходниках пакета process/Buffer недоступны, импорт node:* сразу заметен на ревью.
declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function writeFileSync(path: string, data: string): void;
  export function readdirSync(path: string, options: { recursive: true }): string[];
  export function statSync(path: string): { isFile(): boolean };
  export function mkdirSync(path: string, options: { recursive: true }): void;
}
declare module "node:url" {
  export function fileURLToPath(url: string): string;
}
declare module "node:process" {
  export const env: Record<string, string | undefined>;
  const process: { argv: string[]; exitCode: number | undefined };
  export default process;
}
declare module "node:console" {
  const console: { log(...a: unknown[]): void; warn(...a: unknown[]): void; error(...a: unknown[]): void };
  export default console;
}
interface ImportMeta {
  readonly url: string;
}
