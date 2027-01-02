import { fixtures } from "@cryven/netsim";
import { describe, expect, it } from "vitest";
import { arrowHead, buildLadder, followScroll, hitArrow, LADDER, ladderScroll, ladderY } from "./ladder";
import { buildPlan, type Plan, type PlanDevice, type PlanTx } from "./plan";
import { slotState } from "./playback";

function fixturePlan(): Plan {
  const fx = fixtures.pingViaRouter();
  if (!fx.ok) throw new Error(fx.error);
  return buildPlan(fx.value.simulation);
}

const W = 400;
const label = (tx: PlanTx) => `tx${tx.txId}`;

describe("buildLadder на фикстуре", () => {
  const plan = fixturePlan();
  const ladder = buildLadder(plan, W, label);

  it("участники слева направо как на схеме, крайние — на отступе от краёв, шаг одинаковый", () => {
    expect(ladder.columns.map((c) => c.name)).toEqual(["PC1", "SW1", "R1", "PC2"]);
    const xs = ladder.columns.map((c) => c.x);
    expect(xs[0]).toBe(LADDER.side);
    expect(xs.at(-1)).toBe(W - LADDER.side);
    const step = (W - 2 * LADDER.side) / 3;
    xs.forEach((x, i) => expect(x).toBeCloseTo(LADDER.side + i * step, 9));
  });

  it("стрелка на каждую передачу: от столбца отправителя к получателю, по вертикали — время показа", () => {
    expect(ladder.arrows).toHaveLength(plan.txs.length);
    const col = new Map(ladder.columns.map((c) => [c.id, c.x]));
    ladder.arrows.forEach((a, i) => {
      const tx = plan.txs[i]!;
      expect([a.txId, a.from, a.to, a.protocol, a.dropped]).toEqual([tx.txId, tx.from, tx.to, tx.protocol, tx.dropped]);
      expect([a.x0, a.x1]).toEqual([col.get(tx.from), col.get(tx.to)]);
      expect([a.y0, a.y1]).toEqual([ladderY(tx.startMs), ladderY(tx.endMs)]);
      expect(a.label).toBe(`tx${tx.txId}`);
    });
  });

  it("нажатие ведёт к событию отправки этого кадра", () => {
    for (const a of ladder.arrows) {
      const e = plan.events[a.eventIndex]!;
      expect(e.seq).toBe(plan.txs.find((tx) => tx.txId === a.txId)!.outSeq);
      expect(e.ms).toBe(plan.txs.find((tx) => tx.txId === a.txId)!.startMs);
    }
  });

  it("подпись над началом стрелки, в сторону её хода, внутри ширины; подписи не налезают на прошлые стрелки", () => {
    ladder.arrows.forEach((a, i) => {
      expect(a.labelY + LADDER.labelH).toBeLessThan(a.y0);
      expect(a.labelX).toBeGreaterThanOrEqual(2);
      expect(a.labelX + a.labelW).toBeLessThanOrEqual(W - 2);
      if (a.x1 > a.x0) expect(a.labelX).toBe(a.x0 + 4);
      else expect(a.labelX + a.labelW).toBe(a.x0 - 4);
      const prev = ladder.arrows[i - 1];
      if (prev) expect(a.labelY).toBeGreaterThan(prev.y1);
    });
  });

  it("высота — до конца показа; точка на лестнице идёт по своей стрелке", () => {
    expect(ladder.height).toBe(ladderY(plan.durationMs) + LADDER.bottom);
    const a = ladder.arrows[0]!;
    const tx = plan.txs[0]!;
    const mid = slotState(ladder.slots[0]!, (tx.startMs + tx.endMs) / 2, 0);
    expect([mid.x, mid.y]).toEqual([(a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2]);
  });
});

describe("buildLadder — крайние случаи", () => {
  const dev = (id: string, x: number, y = 0): PlanDevice => ({ id, name: id.toUpperCase(), type: "host", x, y });
  const tx = (txId: number, from: string, to: string, extra: Partial<PlanTx> = {}): PlanTx => ({
    txId, from, to, x0: 0, y0: 0, x1: 0, y1: 0, startUs: 0, endUs: 1, startMs: 500, endMs: 1200,
    protocol: "arp", dropped: false, outSeq: 0, summary: { kind: "unknown" }, ...extra,
  });
  const plan = (devices: PlanDevice[], txs: PlanTx[]): Plan => ({
    devices, links: [], txs, slots: [txs], events: [{ seq: 0, tUs: 0, ms: 500, device: "a", deviceId: "a", reason: { code: "X", params: {} }, changes: [] }],
    frames: new Map(), stateAt: () => ({ devices: {} }), durationMs: 3000, bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
  });

  it("без передач устройство не участник; при равном x — порядок по y", () => {
    const l = buildLadder(plan([dev("c", 100, 50), dev("idle", 0), dev("a", 100, 10)], [tx(1, "c", "a")]), W, label);
    expect(l.columns.map((c) => c.id)).toEqual(["a", "c"]);
  });

  it("один участник (кадр себе) — по центру", () => {
    const l = buildLadder(plan([dev("a", 0)], [tx(1, "a", "a")]), W, label);
    expect(l.columns).toEqual([{ id: "a", name: "A", x: W / 2 }]);
  });

  it("длинная подпись прижимается к краю, а шире холста не бывает", () => {
    const long = () => "x".repeat(200);
    const l = buildLadder(plan([dev("a", 0), dev("b", 10)], [tx(1, "b", "a")]), W, long);
    expect(l.arrows[0]!.labelW).toBe(W - 4);
    expect(l.arrows[0]!.labelX).toBe(2);
    const left = buildLadder(plan([dev("a", 0), dev("b", 10)], [tx(1, "b", "a")]), W, () => "x".repeat(20));
    expect(left.arrows[0]!.labelX).toBe(W - LADDER.side - 4 - left.arrows[0]!.labelW);
  });

  it("длинная подпись стрелки вправо не вылезает за правый край", () => {
    const l = buildLadder(plan([dev("a", 0), dev("b", 10)], [tx(1, "a", "b")]), W, () => "x".repeat(50));
    const a = l.arrows[0]!;
    expect(a.labelW).toBe(50 * LADDER.charW + 8);
    expect(a.labelX).toBe(W - 2 - a.labelW);
  });

  it("вертикаль: начало показа — на отступе сверху, дальше pxPerMs", () => {
    expect(ladderY(0)).toBe(LADDER.top);
    expect(ladderY(1000)).toBe(LADDER.top + 1000 * LADDER.pxPerMs);
  });

  it("событие отправки не найдено — eventIndex -1", () => {
    const l = buildLadder(plan([dev("a", 0), dev("b", 10)], [tx(1, "a", "b", { outSeq: 42 })]), W, label);
    expect(l.arrows[0]!.eventIndex).toBe(-1);
  });
});

describe("hitArrow — какая стрелка под пальцем", () => {
  const plan = fixturePlan();
  const { arrows } = buildLadder(plan, W, label);
  const a = arrows[2]!;

  it("на линии, рядом с ней (в пределах hitTol) и на подписи — эта стрелка", () => {
    expect(hitArrow(arrows, (a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2)).toBe(2);
    expect(hitArrow(arrows, a.x0, a.y0 + LADDER.hitTol)).toBe(2);
    expect(hitArrow(arrows, a.labelX + a.labelW - 1, a.labelY + 1)).toBe(2);
  });

  it("дальше hitTol от всех — мимо; за концом отрезка расстояние — до конца", () => {
    expect(hitArrow(arrows, W / 2, ladderY(plan.durationMs) + 10)).toBe(-1);
    expect(hitArrow(arrows, 0, 0)).toBe(-1);
    const first = arrows[0]!;
    expect(hitArrow([first], first.x1 + LADDER.hitTol - 1, first.y1)).toBe(0);
    expect(hitArrow([first], first.x1 + LADDER.hitTol + 1, first.y1)).toBe(-1);
  });

  it("из двух близких — ближайшая; при равенстве — более ранняя", () => {
    const base = { ...a, labelX: -100, labelW: 0 };
    const near = { ...base, txId: 1, y0: 100, y1: 100, x0: 0, x1: 300 };
    const far = { ...base, txId: 2, y0: 110, y1: 110, x0: 0, x1: 300 };
    expect(hitArrow([far, near], 150, 103)).toBe(1);
    expect(hitArrow([near], 150, 100 + LADDER.hitTol)).toBe(0);
    expect(hitArrow([near], 150, 100 + LADDER.hitTol + 0.01)).toBe(-1);
    expect(hitArrow([near, { ...near, txId: 3 }], 150, 100)).toBe(0);
  });
});

describe("arrowHead — наконечник у конца стрелки", () => {
  it("вершина — конец стрелки, основание — позади неё на размер наконечника", () => {
    const path = arrowHead({ x0: 0, y0: 0, x1: 100, y1: 0 }, 10);
    const nums = path.match(/-?[\d.e-]+/g)!.map(Number);
    expect(nums.slice(0, 2)).toEqual([100, 0]);
    const [bx1, by1, bx2, by2] = nums.slice(2);
    expect(bx1).toBeCloseTo(100 - 10 * Math.cos(0.45), 9);
    expect(bx2).toBeCloseTo(bx1!, 9);
    expect(by1).toBeCloseTo(-10 * Math.sin(0.45), 9);
    expect(by2).toBeCloseTo(10 * Math.sin(0.45), 9);
    expect(path.endsWith("Z")).toBe(true);
  });
});

describe("followScroll — линия «сейчас» не уходит с экрана", () => {
  it("внутри окна на паузе — не трогаем", () => {
    expect(followScroll(300, 100, 400, false)).toBeNull();
    expect(followScroll(108, 100, 400, false)).toBeNull();
    expect(followScroll(492, 100, 400, false)).toBeNull();
  });

  it("за краем окна — на треть высоты, не выше начала", () => {
    expect(followScroll(307, 300, 400, false)).toBeCloseTo(307 - 400 / 3, 9);
    expect(followScroll(693, 300, 400, false)).toBeCloseTo(693 - 400 / 3, 9);
    expect(followScroll(50, 100, 400, false)).toBe(0);
  });

  it("при проигрывании едет за линией ниже трети, выше трети — нет", () => {
    expect(followScroll(240, 100, 300, true)).toBeCloseTo(140, 9);
    expect(followScroll(190, 100, 300, true)).toBeNull();
  });

  it("окно ещё не измерено — ничего", () => {
    expect(followScroll(5000, 0, 0, true)).toBeNull();
  });
});

describe("ladderScroll — открытие лестницы на паузе", () => {
  const plan = fixturePlan();
  const contentH = buildLadder(plan, W, label).height;
  const end = { clock: plan.durationMs, cursor: plan.events.length - 1, viewH: 400, contentH };
  const bottom = contentH - end.viewH;

  it("при первом открытии в конце ждёт окно и содержимое, затем прокручивает до нижнего края", () => {
    expect(ladderScroll({ ...end, viewH: 0 }, null, 0, false)).toBeNull();
    expect(ladderScroll({ ...end, contentH: 0 }, null, 0, false)).toBeNull();
    expect(ladderScroll(end, null, 0, false)?.target).toBe(bottom);
    expect(ladderY(end.clock) - bottom).toBe(end.viewH - LADDER.bottom);
  });

  it("не отменяет ручную прокрутку при возврате на неизменённый шаг", () => {
    const seen = ladderScroll(end, null, bottom, false)!;
    expect(seen.target).toBeNull();
    expect(ladderScroll(null, seen.position, 0, false)).toBeNull();
    expect(ladderScroll({ ...end }, seen.position, 0, false)).toBeNull();
  });

  it("скрытая вкладка не запоминает перемотку, при возврате видна новая позиция", () => {
    const start = { ...end, clock: 0, cursor: -1 };
    expect(ladderScroll(null, start, 0, false)).toBeNull();
    expect(ladderScroll(end, start, 0, false)?.target).toBe(bottom);
    expect(ladderScroll(start, end, bottom, false)?.target).toBe(0);
  });

  it("учитывает шаги с одинаковым временем и перемотку внутри одного шага", () => {
    expect(ladderScroll(end, { ...end, cursor: end.cursor - 1 }, 0, false)?.target).toBe(bottom);
    expect(ladderScroll(end, { ...end, clock: end.clock - 1 }, 0, false)?.target).toBe(bottom);
  });

  it("возвращает линию на экран, если после поворота окно стало ниже", () => {
    expect(ladderScroll({ ...end, viewH: 250 }, end, bottom, false)?.target).toBe(contentH - 250);
  });
});
