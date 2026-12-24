import { describe, expect, it } from "vitest";
import { hasText, plural, t } from "./index";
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

  it("hasText — только свои ключи, не свойства объекта", () => {
    expect(hasText("sim.title")).toBe(true);
    expect(hasText("нет.такого")).toBe(false);
    expect(hasText("toString")).toBe(false);
  });

  it("plural — русские формы числа", () => {
    const bytes = (n: number) => plural(n, "unit.byte.one", "unit.byte.few", "unit.byte.many");
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 74, 101, 111, 112, 0].map(bytes)).toEqual([
      "1 байт", "2 байта", "4 байта", "5 байт", "11 байт", "12 байт", "14 байт", "21 байт", "22 байта",
      "25 байт", "74 байта", "101 байт", "111 байт", "112 байт", "0 байт",
    ]);
  });
});
