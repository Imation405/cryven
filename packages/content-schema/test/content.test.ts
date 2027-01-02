// Проверка настоящего content/ — входит в npm test; отдельно: npm run content:check.
// Золотые трассы сценариев обновить: UPDATE_GOLDEN=1 npm run content:check

import { env } from "node:process";
import { describe, expect, it } from "vitest";
import { checkContent } from "../src/index";
import { readContent, writeContentFile } from "./load";

describe("content/", () => {
  let { files, media } = readContent();
  if (env.UPDATE_GOLDEN === "1") {
    for (const [path, text] of checkContent(files, media).generated) writeContentFile(path, text);
    ({ files, media } = readContent());
  }
  const report = checkContent(files, media);

  it("без ошибок", () => {
    expect(report.errors).toEqual([]);
  });

  it("без предупреждений", () => {
    expect(report.warnings).toEqual([]);
  });

  it("всё загружено", () => {
    const s = report.set;
    expect([s.tracks.size, s.lessons.size, s.scenarios.size]).toEqual([1, 5, 12]);
    expect(s.questions.size).toBe(21);
    for (const [id, sc] of s.scenarios) expect(sc.simulation, id).toBeDefined();
  });
});
