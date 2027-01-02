import { describe, expect, it } from "vitest";
import type { PlanTx } from "./plan";
import { crossPath, FIT_MARGIN, fitToView, HIDDEN, legendColors, slotState } from "./playback";

function tx(startMs: number, endMs: number, extra: Partial<PlanTx> = {}): PlanTx {
  return {
    txId: startMs, from: "a", to: "b", x0: 0, y0: 0, x1: 100, y1: 50,
    startUs: 0, endUs: 100, startMs, endMs, protocol: "arp", dropped: false, outSeq: 0, summary: { kind: "unknown" }, ...extra,
  };
}

const FADE = 400;

describe("slotState — точка дорожки в момент t", () => {
  const slot = [tx(100, 200), tx(500, 600, { protocol: "icmp", x0: 100, y0: 50, x1: 0, y1: 0 })];

  it("до первой передачи и между передачами — не видна", () => {
    expect(slotState(slot, 0, FADE)).toEqual(HIDDEN);
    expect(slotState(slot, 99.9, FADE)).toEqual(HIDDEN);
    expect(slotState(slot, 300, FADE)).toEqual(HIDDEN);
    expect(slotState(slot, 10_000, FADE)).toEqual(HIDDEN);
    expect(slotState([], 150, FADE)).toEqual(HIDDEN);
  });

  it("летит по прямой от начала линка к концу, цвет — протокол", () => {
    expect(slotState(slot, 100, FADE)).toEqual({ x: 0, y: 0, alpha: 1, color: "arp" });
    expect(slotState(slot, 150, FADE)).toEqual({ x: 50, y: 25, alpha: 1, color: "arp" });
    expect(slotState(slot, 200, FADE)).toEqual({ x: 100, y: 50, alpha: 1, color: "arp" });
    expect(slotState(slot, 525, FADE)).toEqual({ x: 75, y: 37.5, alpha: 1, color: "icmp" });
  });

  it("находит нужную передачу среди многих (двоичный поиск)", () => {
    const many = Array.from({ length: 50 }, (_, i) => tx(i * 100, i * 100 + 50, { txId: i }));
    for (let i = 0; i < 50; i++) {
      expect(slotState(many, i * 100 + 25, FADE)).toMatchObject({ x: 50, alpha: 1 });
      expect(slotState(many, i * 100 + 75, FADE)).toEqual(HIDDEN);
    }
  });

  it("отброшенная — в момент отбрасывания крестик в конце линка, гаснет, потом не видна", () => {
    const dropped = [tx(100, 200, { dropped: true })];
    expect(slotState(dropped, 199.9, FADE)).toMatchObject({ color: "arp", alpha: 1 });
    expect(slotState(dropped, 200, FADE)).toEqual({ x: 100, y: 50, alpha: 1, color: "drop" });
    expect(slotState(dropped, 300, FADE)).toEqual({ x: 100, y: 50, alpha: 0.75, color: "drop" });
    expect(slotState(dropped, 200 + FADE, FADE)).toEqual(HIDDEN);
    expect(slotState(dropped, 300, 0)).toEqual(HIDDEN);
  });

  it("передача нулевой длины — сразу в конце", () => {
    expect(slotState([tx(100, 100)], 100, FADE)).toMatchObject({ x: 100, y: 50, alpha: 1 });
  });
});

describe("fitToView — вся схема в холсте", () => {
  const bounds = { minX: 80, minY: 300, maxX: 620, maxY: 300 };
  const w = 620 - 80 + 2 * FIT_MARGIN.x;
  const h = FIT_MARGIN.top + FIT_MARGIN.bottom;

  it("центр — середина схемы с полями", () => {
    const fit = fitToView(bounds, 1000, 1000);
    expect(fit.cx).toBe(350);
    expect(fit.cy).toBe(300 + (FIT_MARGIN.bottom - FIT_MARGIN.top) / 2);
  });

  it("масштаб — по узкой стороне, не больше maxScale", () => {
    expect(fitToView(bounds, 390, 600).scale).toBeCloseTo(390 / w, 9);
    expect(fitToView(bounds, 5000, 60).scale).toBeCloseTo(60 / h, 9);
    expect(fitToView(bounds, 5000, 5000).scale).toBe(2);
    expect(fitToView(bounds, 5000, 5000, 3).scale).toBe(3);
  });

  it("холст ещё не измерен — масштаб 1", () => {
    expect(fitToView(bounds, 0, 0).scale).toBe(1);
  });
});

describe("legendColors — только встречающиеся цвета", () => {
  const plan = (txs: PlanTx[]) => ({ devices: [], links: [], txs, slots: [txs], events: [], frames: new Map(), stateAt: () => ({ devices: {} }), durationMs: 0, bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 } });

  it("постоянный порядок, без повторов; отброшенный добавляет drop", () => {
    expect(legendColors(plan([tx(0, 1, { protocol: "icmp" }), tx(2, 3), tx(4, 5, { protocol: "icmp" })]))).toEqual(["arp", "icmp"]);
    expect(legendColors(plan([tx(0, 1, { protocol: "ipv4", dropped: true })]))).toEqual(["ipv4", "drop"]);
    expect(legendColors(plan([]))).toEqual([]);
  });
});

describe("crossPath — крестик отброшенного кадра", () => {
  it("две диагонали через центр", () => {
    expect(crossPath(5)).toBe("M -5 -5 L 5 5 M -5 5 L 5 -5");
  });
});
