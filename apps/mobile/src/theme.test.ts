import { describe, expect, it } from "vitest";
import { THEMES } from "./palette";

/** Относительная яркость #rrggbb по WCAG 2.x. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe.each(Object.entries(THEMES))("тема %s — контраст по WCAG", (_, theme) => {
  it("текст и пояснения на фоне — не меньше 4,5:1", () => {
    expect(contrast(theme.text, theme.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.muted, theme.background)).toBeGreaterThanOrEqual(4.5);
  });

  it("текст на подсветке байтов и изменений — не меньше 4,5:1", () => {
    expect(contrast(theme.text, theme.sim.highlight)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.text, theme.sim.changed)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.muted, theme.sim.highlight)).toBeGreaterThanOrEqual(4.5);
  });

  it("значок на главной кнопке — не меньше 4,5:1", () => {
    expect(contrast(theme.sim.onAccent, theme.sim.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it("кнопка, метки шкалы и точки-пакеты на фоне — не меньше 3:1 (графика)", () => {
    for (const color of [theme.sim.accent, theme.sim.tick, ...Object.values(theme.sim.packet)]) {
      expect(contrast(color, theme.background), color).toBeGreaterThanOrEqual(3);
    }
  });

  it("формат цветов — #rrggbb", () => {
    const all = [theme.background, theme.text, theme.muted, ...Object.values(theme.sim).flatMap((v) => (typeof v === "string" ? [v] : Object.values(v)))];
    for (const c of all) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
});
