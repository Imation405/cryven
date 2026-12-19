import { fixtures, NETSIM_I18N_RU } from "@cryven/netsim";
import { describe, expect, it } from "vitest";
import { formatReason, formatSimTime, formatSpeed, frameLabel } from "./text";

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

describe("frameLabel — подпись стрелки", () => {
  it("ARP: запрос, ответ, прочая операция", () => {
    const arp = { kind: "arp", senderIp: "10.0.1.1", senderMac: "02:00:00:00:10:01", targetIp: "10.0.1.10" } as const;
    expect(frameLabel({ ...arp, op: 1 })).toBe("ARP: кто 10.0.1.10?");
    expect(frameLabel({ ...arp, op: 2 })).toBe("ARP: 10.0.1.1 — это 02:00:00:00:10:01");
    expect(frameLabel({ ...arp, op: 9 })).toBe("ARP, операция 9");
  });

  it("ICMP по типу", () => {
    const icmp = (type: number) => frameLabel({ kind: "icmp", type, code: 0, seq: 3 });
    expect([icmp(8), icmp(0), icmp(3), icmp(11), icmp(5)]).toEqual([
      "ICMP Echo Request, seq 3",
      "ICMP Echo Reply, seq 3",
      "ICMP Destination Unreachable",
      "ICMP Time Exceeded",
      "ICMP, тип 5",
    ]);
  });

  it("IPv4, Ethernet (EtherType — 4 hex-цифры), неразобранный", () => {
    expect(frameLabel({ kind: "ipv4", src: "10.0.1.10", dst: "10.0.2.10", proto: 17 })).toBe("IPv4 10.0.1.10 → 10.0.2.10");
    expect(frameLabel({ kind: "ethernet", etherType: 0x88cc })).toBe("Ethernet, тип 0x88cc");
    expect(frameLabel({ kind: "ethernet", etherType: 0x42 })).toBe("Ethernet, тип 0x0042");
    expect(frameLabel({ kind: "unknown" })).toBe("Кадр не разобран");
  });
});
