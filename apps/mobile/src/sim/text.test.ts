import { fixtures, NETSIM_I18N_RU } from "@cryven/netsim";
import { describe, expect, it } from "vitest";
import { formatReason, formatSimTime, formatSpeed } from "./text";

describe("formatReason — текст причины из словаря", () => {
  const dict = { "reason.X": "{a} → {b}; список: {list}; нет: {missing}" };

  it("подставляет параметры, массив — через запятую, неизвестный — оставляет заготовку", () => {
    expect(formatReason({ code: "X", params: { a: "pc1", b: 3, list: ["10.0.0.0/8", "0.0.0.0/0"] } }, dict))
      .toBe("pc1 → 3; список: 10.0.0.0/8, 0.0.0.0/0; нет: {missing}");
  });

  it("нет шаблона — сам код; свойства прототипа не считаются параметрами", () => {
    expect(formatReason({ code: "NOPE", params: {} }, dict)).toBe("NOPE");
    expect(formatReason({ code: "X", params: {} }, { "reason.X": "{toString}" })).toBe("{toString}");
  });

  it("словарь ядра: у каждой причины фикстуры есть текст без незаполненных мест", () => {
    const fx = fixtures.pingViaRouter();
    if (!fx.ok) throw new Error(fx.error);
    for (const e of fx.value.simulation.events) {
      const text = formatReason(e.reason, NETSIM_I18N_RU);
      expect(text, e.reason.code).not.toBe(e.reason.code);
      expect(text, e.reason.code).not.toMatch(/\{\w+\}/);
    }
  });
});

describe("formatSimTime — время симуляции по-русски", () => {
  it("мкс до 1 мс, мс до 1 с, дальше секунды; запятая, без лишних нулей", () => {
    expect(formatSimTime(0)).toBe("0 мкс");
    expect(formatSimTime(650)).toBe("650 мкс");
    expect(formatSimTime(999.6)).toBe("1 мс");
    expect(formatSimTime(10_000)).toBe("10 мс");
    expect(formatSimTime(100_000)).toBe("100 мс");
    expect(formatSimTime(1000)).toBe("1 мс");
    expect(formatSimTime(1310)).toBe("1,31 мс");
    expect(formatSimTime(250_500)).toBe("250,5 мс");
    expect(formatSimTime(1_000_000)).toBe("1 с");
    expect(formatSimTime(2_000_150)).toBe("2,00015 с");
  });
});

describe("formatSpeed — подпись скорости", () => {
  it("0,25× / 1× / 4×", () => {
    expect(formatSpeed(0.25)).toBe("0,25×");
    expect(formatSpeed(0.5)).toBe("0,5×");
    expect(formatSpeed(1)).toBe("1×");
    expect(formatSpeed(4)).toBe("4×");
    expect(formatSpeed(10)).toBe("10×");
  });
});
