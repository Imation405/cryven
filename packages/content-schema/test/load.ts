// Чтение content/ с диска для тестов: текстовые файлы + список медиа.

import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CONTENT_DIR = fileURLToPath(import.meta.url).replace(/packages\/content-schema\/test\/load\.ts$/, "content/");

export function readContent(dir = CONTENT_DIR): { files: Record<string, string>; media: string[] } {
  const files: Record<string, string> = {};
  const media: string[] = [];
  for (const rel of readdirSync(dir, { recursive: true }).sort()) {
    if (!statSync(dir + rel).isFile()) continue;
    if (rel.startsWith("media/")) media.push(rel);
    else files[rel] = readFileSync(dir + rel, "utf8");
  }
  return { files, media };
}

export function writeContentFile(rel: string, text: string, dir = CONTENT_DIR): void {
  writeFileSync(dir + rel, text);
}
