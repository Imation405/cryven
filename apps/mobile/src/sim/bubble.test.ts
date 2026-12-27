import { describe, expect, it } from "vitest";
import { BUBBLE, bubbleWidth, placeBubble, sideBubble, toScreen } from "./bubble";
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

describe("выноска в вертикальной схеме", () => {
  it("на компактном iPhone целиком помещается справа от устройства, хвостик не касается значка", () => {
    const w = bubbleWidth(96, 1, 320, true, 1);
    expect(w).toBeGreaterThanOrEqual(176);
    const b = sideBubble(96, 40, 1, w, 185, 320, 320)!;
    expect(b.left + w).toBeLessThanOrEqual(320 - BUBBLE.margin);
    expect(b.tailX).toBe(0);
    expect(b.left - 8).toBeGreaterThan(96 + 32);
  });

  it.each([0.5, 1, 2])("при масштабе %s× переходит влево, оставляя место для подписи и хвостика", (scale) => {
    const w = bubbleWidth(345, scale, 390, true, 1);
    expect(w).toBeGreaterThanOrEqual(192);
    const b = sideBubble(345, 260, scale, w, 140, 390, 350)!;
    expect(b.left).toBeGreaterThanOrEqual(BUBBLE.margin);
    expect(b.tailX).toBe(w);
    expect(b.left + b.tailX + 8).toBeLessThan(345 - 32 * scale - 6 - 54);
    expect(b.top + b.tailY).toEqual(260);
  });

  it("скрывается вместо узкой колонки, включая увеличенный шрифт и нехватку высоты", () => {
    expect(bubbleWidth(195, 1, 390, true, 1)).toBe(0);
    expect(bubbleWidth(107, 1, 390, true, 1.5)).toBe(0);
    expect(bubbleWidth(107, 4, 390, true, 1)).toBe(0);
    expect(sideBubble(107, 150, 1, 220, 290, 390, 300)).toBeNull();
  });
});

describe("placeBubble — где облачко", () => {
  const W = 390;
  const H = 300;

  it("над устройством, по центру, хвостик на устройстве", () => {
    const b = placeBubble(200, 200, 1, 160, 60, W, H)!;
    expect(b.above).toBe(true);
    expect(b.top).toBe(200 - BUBBLE.iconHalf - BUBBLE.gap - 60);
    expect(b.left).toBe(120);
    expect(b.tailX).toBe(80);
  });

  it.each([0.5, 1, 2])("подпись сохраняет высоту при масштабе %s×", (scale) => {
    const b = placeBubble(200, 40, scale, 160, 60, W, H)!;
    expect(b.above).toBe(false);
    expect(b.top).toBe(40 + 24 * scale + 3 + 24 + BUBBLE.gap);
  });

  it("сверху ближе отступа от края — уже снизу", () => {
    const sy = BUBBLE.iconHalf + BUBBLE.gap + 60 + BUBBLE.margin - 3;
    expect(placeBubble(200, sy, 1, 160, 60, W, H)?.above).toBe(false);
    expect(placeBubble(200, sy + 3, 1, 160, 60, W, H)?.above).toBe(true);
  });

  it("на низком холсте не накрывает устройство и подпись, когда нет места с обеих сторон", () => {
    expect(placeBubble(200, 60, 1, 160, 100, W, 200)).toBeNull();
    expect(placeBubble(200, 100, 1, 160, 120, W, 200)).toBeNull();
  });

  it("на узкой панели не выходит за края, в том числе при смене ориентации до нового замера", () => {
    expect(bubbleWidth(100, 1, 300, false, 1)).toBeLessThanOrEqual(300 - 2 * BUBBLE.margin);
    expect(placeBubble(100, 200, 1, 500, 60, W, H)).toBeNull();
  });

  it("у края — облачко внутри холста, хвостик сдвигается к устройству, но не на скругление", () => {
    const left = placeBubble(10, 200, 1, 160, 60, W, H)!;
    expect(left.left).toBe(BUBBLE.margin);
    expect(left.tailX).toBe(BUBBLE.tailInset);
    const right = placeBubble(385, 200, 1, 160, 60, W, H)!;
    expect(right.left).toBe(W - BUBBLE.margin - 160);
    expect(right.tailX).toBe(160 - BUBBLE.tailInset);
    const mid = placeBubble(370, 200, 1, 160, 60, W, H)!;
    expect(mid.tailX).toBe(370 - (W - BUBBLE.margin - 160));
  });

  it("масштаб схемы раздвигает отступ от значка", () => {
    expect(placeBubble(200, 200, 2, 160, 60, W, H)?.top).toBe(200 - 2 * BUBBLE.iconHalf - BUBBLE.gap - 60);
  });
});
