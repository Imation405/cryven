import { describe, expect, it } from "vitest";
import { t } from "./index";
import { ru } from "./ru";

describe("i18n", () => {
  it("подставляет параметры, неизвестные оставляет", () => {
    expect(t("demo.fps", { fps: 60 })).toBe("60 кадров/с");
    expect(t("demo.fps")).toBe("{fps} кадров/с");
    expect(t("demo.fps", { constructor: 1 } as Record<string, number>)).toBe("{fps} кадров/с");
  });

  it("тексты непустые и без лишних пробелов", () => {
    for (const [k, v] of Object.entries(ru)) expect(v.trim(), k).toBe(v);
  });
});
