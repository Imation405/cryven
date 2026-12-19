import { describe, expect, it } from "vitest";
import { BUBBLE, placeBubble, toScreen } from "./bubble";
import { fitToView } from "./playback";

describe("toScreen — точка схемы на экране", () => {
  const fit = { scale: 0.5, cx: 300, cy: 100 };

  it("центр схемы — в центре холста; сдвиг и масштаб жестами учитываются", () => {
    expect(toScreen(300, 100, fit, 400, 200, 0, 0, 1)).toEqual({ x: 200, y: 100, scale: 0.5 });
    expect(toScreen(400, 100, fit, 400, 200, 10, -5, 2)).toEqual({ x: 200 + 10 + 100, y: 95, scale: 1 });
  });

  it("совпадает с fitToView для устройств фикстуры: крайние — внутри холста", () => {
    const bounds = { minX: 0, minY: 0, maxX: 600, maxY: 0 };
    const f = fitToView(bounds, 390, 300);
    for (const x of [0, 600]) {
      const p = toScreen(x, 0, f, 390, 300, 0, 0, 1);
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(390);
    }
  });
});

describe("placeBubble — где облачко", () => {
  const W = 390;
  const H = 300;

  it("над устройством, по центру, хвостик на устройстве", () => {
    const b = placeBubble(200, 200, 1, 160, 60, W, H);
    expect(b.above).toBe(true);
    expect(b.top).toBe(200 - BUBBLE.iconHalf - BUBBLE.gap - 60);
    expect(b.left).toBe(120);
    expect(b.tailX).toBe(80);
  });

  it("сверху не помещается — под устройством и его подписью", () => {
    const b = placeBubble(200, 40, 1, 160, 60, W, H);
    expect(b.above).toBe(false);
    expect(b.top).toBe(40 + BUBBLE.iconHalf + BUBBLE.labelH + BUBBLE.gap);
  });

  it("сверху ближе отступа от края — уже снизу", () => {
    const sy = BUBBLE.iconHalf + BUBBLE.gap + 60 + BUBBLE.margin - 3;
    expect(placeBubble(200, sy, 1, 160, 60, W, H).above).toBe(false);
    expect(placeBubble(200, sy + 3, 1, 160, 60, W, H).above).toBe(true);
  });

  it("снизу место считается с подписью под значком: не хватает — остаётся сверху", () => {
    const b = placeBubble(200, 60, 1, 160, 100, W, 200);
    expect(b.above).toBe(true);
    expect(b.top).toBe(BUBBLE.margin);
  });

  it("не помещается ни сверху, ни снизу — сверху, прижато к краю", () => {
    const b = placeBubble(200, 100, 1, 160, 120, W, 200);
    expect(b.above).toBe(true);
    expect(b.top).toBe(BUBBLE.margin);
  });

  it("у края — облачко внутри холста, хвостик сдвигается к устройству, но не на скругление", () => {
    const left = placeBubble(10, 200, 1, 160, 60, W, H);
    expect(left.left).toBe(BUBBLE.margin);
    expect(left.tailX).toBe(BUBBLE.tailInset);
    const right = placeBubble(385, 200, 1, 160, 60, W, H);
    expect(right.left).toBe(W - BUBBLE.margin - 160);
    expect(right.tailX).toBe(160 - BUBBLE.tailInset);
    const mid = placeBubble(370, 200, 1, 160, 60, W, H);
    expect(mid.tailX).toBe(370 - (W - BUBBLE.margin - 160));
  });

  it("облачко шире холста — от левого края", () => {
    expect(placeBubble(100, 200, 1, 500, 60, W, H).left).toBe(BUBBLE.margin);
  });

  it("масштаб схемы раздвигает отступ от значка", () => {
    expect(placeBubble(200, 200, 2, 160, 60, W, H).top).toBe(200 - 2 * BUBBLE.iconHalf - BUBBLE.gap - 60);
  });
});
