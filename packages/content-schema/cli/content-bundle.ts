// Сборка пакета контента: npm run content:bundle [-- <выходной файл> [<папка content>]]
// По умолчанию: content/ → dist/content-bundle.json. При ошибках в контенте файл не пишется, код выхода 1.

import { mkdirSync, writeFileSync } from "node:fs";
import console from "node:console";
import process from "node:process";
import { buildBundle } from "../src/bundle";
import { checkContent } from "../src/content";
import { CONTENT_DIR, readContent } from "./read-content";

const DEFAULT_OUT = CONTENT_DIR.replace(/content\/$/, "dist/content-bundle.json");

const out = process.argv[2] ?? DEFAULT_OUT;
const { files, media } = readContent(process.argv[3] ?? CONTENT_DIR);
const report = checkContent(files, media);
for (const w of report.warnings) console.warn(`предупреждение: ${w}`);
const result = buildBundle(report);
if (!result.ok) {
  for (const e of result.errors) console.error(`ошибка: ${e}`);
  process.exitCode = 1;
} else {
  mkdirSync(out.replace(/\/[^/]*$/, "") || ".", { recursive: true });
  writeFileSync(out, JSON.stringify(result.bundle) + "\n");
  const b = result.bundle;
  console.log(
    `${out}: треков ${b.tracks.length}, уроков ${b.lessons.length}, вопросов ${b.questions.length}, ` +
      `колод ${b.decks.length}, сценариев ${b.scenarios.length}, языков ${Object.keys(b.texts).length}`,
  );
}
