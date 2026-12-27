import { fixtures } from "@cryven/netsim";
import { describe, expect, it } from "vitest";
import { BUBBLE, sideBubble, toScreen } from "./bubble";
import { buildPlan } from "./plan";
import { slotState } from "./playback";
import { boundCamera, FIT_CAMERA, labelPosition, layoutStage, pinchCamera } from "./stage";

const fx = fixtures.pingViaRouter();
if (!fx.ok) throw new Error(fx.error);
const plan = buildPlan(fx.value.simulation);

function project(stage: ReturnType<typeof layoutStage>, camera: typeof FIT_CAMERA) {
  const { fit, devices, frame } = stage;
  const { width, height, anchorX } = frame;
  const { x, y, zoom } = boundCamera(camera, frame);
  return devices.map((d) => toScreen(d.x, d.y, fit, width, height, x, y, zoom, anchorX));
}

describe("границы камеры", () => {
  it.each([[320, 320], [390, 490], [390, 210], [760, 150], [844, 180]])(
    "пока сеть помещается, даже при предельных сдвигах видны все устройства и подписи на %i × %i", (w, h) => {
      const stage = layoutStage(plan, w, h);
      for (const zoom of [0.5, 1, 1.03]) for (const x of [-10000, 10000]) for (const y of [-10000, 10000]) {
        for (const p of project(stage, { x, y, zoom })) {
          expect(Math.min(p.x, w - p.x)).toBeGreaterThanOrEqual(BUBBLE.iconHalfW * p.scale);
          expect(Math.min(p.y, h - p.y)).toBeGreaterThanOrEqual(BUBBLE.iconHalf * p.scale);
          const label = labelPosition(p.x, p.y, p.scale, stage.frame.vertical);
          expect(Math.min(label.x, label.y, w - label.x - BUBBLE.labelW, h - label.y - BUBBLE.labelH)).toBeGreaterThanOrEqual(0);
        }
      }
    },
  );

  it.each([[320, 320], [390, 490], [390, 210], [844, 180]])(
    "при 4× доступны оба конца сети на %i × %i, даже если один значок выше окна", (w, h) => {
      const stage = layoutStage(plan, w, h);
      for (const shift of [-10000, 10000]) {
        const points = project(stage, { x: shift, y: shift, zoom: 4 });
        const p = points.at(shift > 0 ? 0 : -1)!;
        expect(Math.min(p.x, w - p.x)).toBeGreaterThanOrEqual(Math.min(BUBBLE.iconHalfW * p.scale, w / 2));
        expect(Math.min(p.y, h - p.y)).toBeGreaterThanOrEqual(Math.min(BUBBLE.iconHalf * p.scale, h / 2));
      }
    },
  );

  it("при щипке сохраняет точку на оси сети, после уменьшения снова показывает все значки", () => {
    const stage = layoutStage(plan, 390, 490);
    const focus = project(stage, FIT_CAMERA)[1]!;
    const zoomed = pinchCamera(FIT_CAMERA, stage.frame, 10, focus.x, focus.y);
    expect(zoomed.zoom).toBe(4);
    expect(project(stage, zoomed)[1]!.y).toBeCloseTo(focus.y);
    const reduced = pinchCamera({ ...zoomed, y: 10000 }, stage.frame, 0.1, 200, 245);
    expect(reduced.zoom).toBe(0.5);
    for (const p of project(stage, reduced)) {
      expect(Math.min(p.y, 490 - p.y)).toBeGreaterThanOrEqual(BUBBLE.iconHalf * p.scale);
    }
  });

  it("поворот ограничивает сдвиг на новом холсте, а возврат и повторная разметка сохраняют старую камеру", () => {
    const portrait = layoutStage(plan, 390, 490);
    const landscape = layoutStage(plan, 844, 180);
    const saved = { x: 60, y: 300, zoom: 2.5 };
    const rotated = boundCamera(saved, landscape.frame);
    expect(rotated.zoom).toBe(2.5);
    expect(rotated.y).toBeLessThan(saved.y);
    expect(boundCamera(rotated, landscape.frame)).toEqual(rotated);
    expect(boundCamera(saved, portrait.frame)).toEqual({ x: 60, y: 300, zoom: 2.5 });
  });
});

describe("схема ping на iPhone", () => {
  it.each([[320, 320, true], [390, 490, true], [390, 210, false], [844, 180, false]] as const)(
    "помещает все устройства на холст %i × %i, столбец: %s", (w, h, vertical) => {
      const { fit, devices, frame: { anchorX, vertical: actual } } = layoutStage(plan, w, h);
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
      const { fit, devices, frame } = layoutStage(plan, w, h);
      const { anchorX, vertical } = frame;
      const camera = boundCamera(FIT_CAMERA, frame);
      expect(camera).toEqual(FIT_CAMERA);
      for (const d of devices) {
        const p = toScreen(d.x, d.y, fit, w, h, camera.x, camera.y, camera.zoom, anchorX);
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
    const { frame } = layoutStage(plan, 390, 490);
    for (const dx of [-1000, 0, 1000]) {
      const x = frame.anchorX + boundCamera({ x: dx, y: 0, zoom }, frame).x;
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
