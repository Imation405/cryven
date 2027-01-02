// Чтение и запись content/ для тестов.

import { writeFileSync } from "node:fs";
import { CONTENT_DIR } from "../cli/read-content";

export { CONTENT_DIR, readContent } from "../cli/read-content";

export function writeContentFile(rel: string, text: string, dir = CONTENT_DIR): void {
  writeFileSync(dir + rel, text);
}
