// Чтение content/ с диска: текстовые файлы + список медиа (для CLI и тестов).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CONTENT_DIR = fileURLToPath(import.meta.url).replace(/packages\/content-schema\/cli\/read-content\.ts$/, "content/");

export function readContent(dir = CONTENT_DIR): { files: Record<string, string>; media: string[] } {
  const root = dir.endsWith("/") ? dir : dir + "/";
  const files: Record<string, string> = {};
  const media: string[] = [];
  for (const rel of readdirSync(root, { recursive: true }).sort()) {
    if (!statSync(root + rel).isFile()) continue;
    if (rel.startsWith("media/")) media.push(rel);
    else files[rel] = readFileSync(root + rel, "utf8");
  }
  return { files, media };
}
