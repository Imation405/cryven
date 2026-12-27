import { fixtures } from "@cryven/netsim";
import { describe, expect, it } from "vitest";
import { BUBBLE, sideBubble, toScreen } from "./bubble";
import { buildPlan } from "./plan";
import { slotState } from "./playback";
import { columnPan, FIT_CAMERA, labelPosition, layoutStage, limitPan } from "./stage";

const fx = fixtures.pingViaRouter();
if (!fx.ok) throw new Error(fx.error);
const plan = buildPlan(fx.value.simulation);

describe("схема ping на iPhone", () => {
  it.each([[320, 320, true], [390, 490, true], [390, 210, false], [844, 180, false]] as const)(
    "помещает все устройства на холст %i × %i, столбец: %s", (w, h, vertical) => {
      const { fit, devices, anchorX, vertical: actual } = layoutStage(plan, w, h);
      expect(actual).toBe(vertical);
      const points = devices.map((d) => toScreen(d.x, d.y, fit, w, h, 0, 0, 1, anchorX));
      for (const [i, p] of points.entries()) {
        expect(p.x).toBeGreaterThanOrEqual(32 * p.scale);
        expect(w - p.x).toBeGreaterThanOrEqual(32 * p.scale);
        expect(Math.min(p.y, h - p.y)).toBeGreaterThanOrEqual(24 * p.scale);
        if (i > 0) {
          expect(p[vertical ? "x" : "y"]).toEqual(points[0]![vertical ? "x" : "y"]);
          const axis = vertical ? "y" : "x";
          expect(p[axis] - points[i - 1]![axis]).toBeGreaterThan(60);
        }
      }
    },
  );

  it.each([[320, 320], [390, 490], [430, 580], [760, 150]])(
    "после вписывания все подписи и крайние устройства помещаются на %i × %i", (w, h) => {
      const { fit, devices, anchorX, vertical } = layoutStage(plan, w, h);
      const camera = FIT_CAMERA;
      const shift = vertical ? columnPan(camera.x, anchorX, w, camera.zoom) : camera.x;
      for (const d of devices) {
        const p = toScreen(d.x, d.y, fit, w, h, shift, camera.y, camera.zoom, anchorX);
        const label = labelPosition(p.x, p.y, p.scale, vertical);
        expect(label.x).toBeGreaterThanOrEqual(0);
        expect(label.x + BUBBLE.labelW).toBeLessThanOrEqual(w);
        expect(label.y).toBeGreaterThanOrEqual(0);
        expect(label.y + BUBBLE.labelH).toBeLessThanOrEqual(h);
        expect(p.y + BUBBLE.iconHalf * p.scale).toBeLessThanOrEqual(h);
        if (vertical) expect(label.x + BUBBLE.labelW).toBeLessThan(p.x - 32 * p.scale);
        else expect(label.y).toBeGreaterThan(p.y + 24 * p.scale);
      }
    },
  );

  it.each([0.5, 1, 2, 4])("при сдвиге к краю подпись не теряется и не касается значка при %s×", (zoom) => {
    const { anchorX } = layoutStage(plan, 390, 490);
    for (const dx of [-1000, 0, 1000]) {
      const x = anchorX + columnPan(dx, anchorX, 390, zoom);
      const label = labelPosition(x, 100, zoom, true);
      expect(label.x).toBeGreaterThanOrEqual(0);
      expect(label.x + BUBBLE.labelW).toBeLessThan(x - 32 * zoom);
      expect(x + 32 * zoom).toBeLessThan(390);
      expect(label.y + BUBBLE.labelH / 2).toBe(100);
    }
  });

  it("переносит линки и пакеты в обе стороны, сохраняя исходные часы и координаты лестницы", () => {
    const { slots, devices, links } = layoutStage(plan, 390, 490);
    for (const slot of slots) for (const tx of slot) {
      const a = devices.find((d) => d.id === tx.from)!;
      const b = devices.find((d) => d.id === tx.to)!;
      const original = plan.txs.find((t) => t.txId === tx.txId)!;
      const p = slotState(slot, (original.startMs + original.endMs) / 2, 900);
      expect(p).toMatchObject({ x: a.x, y: (a.y + b.y) / 2, color: tx.protocol, alpha: 1 });
      expect(links).toContainEqual({ ax: a.x, ay: Math.min(a.y, b.y), bx: b.x, by: Math.max(a.y, b.y) });
      expect(original.y0).toBe(original.y1);
    }
  });

  it("позволяет вернуть в кадр оба крайних узла при увеличении 4×", () => {
    const { fit, anchorX, spanY, devices } = layoutStage(plan, 390, 490);
    const shift = limitPan(10000, 245, 490, spanY, 4);
    for (const d of [devices[0]!, devices.at(-1)!]) {
      const p = toScreen(d.x, d.y, fit, 390, 490, 0, d.y < fit.cy ? shift : -shift, 4, anchorX);
      expect(p.x).toBeCloseTo(anchorX);
      expect(p.y).toBeGreaterThan(4 * BUBBLE.iconHalf);
      expect(p.y).toBeLessThan(490 - 4 * BUBBLE.iconHalf);
    }
    expect(limitPan(shift, 245, 490, spanY, 1)).toBeLessThan(245);
  });

  it("сбоку от верхнего и нижнего узла текст остаётся в кадре, хвостик указывает на узел", () => {
    for (const y of [40, 450]) {
      const box = sideBubble(107, y, 1, 232, 150, 390, 490)!;
      expect(box.top).toBeGreaterThanOrEqual(BUBBLE.margin);
      expect(box.top + 150).toBeLessThanOrEqual(490 - BUBBLE.margin);
      expect(box.top + box.tailY).toEqual(y);
      expect(box.left).toBeGreaterThan(107 + 32);
    }
    expect(sideBubble(325, 210, 1, 232, 150, 390, 490)).toBeNull();
  });
});
