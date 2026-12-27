import type { Plan } from "./plan";
import { fitToView } from "./playback";
import { clamp } from "../demo/motion";
import { BUBBLE } from "./bubble";

/** Нулевой сдвиг и 1× означают вписывание в текущий холст, в том числе после поворота. */
export const FIT_CAMERA = { x: 0, y: 0, zoom: 1 };

/** Текст позиционируется по центру значка, но сохраняет размер при масштабировании схемы. */
export function labelPosition(x: number, y: number, scale: number, vertical: boolean) {
  "worklet";
  return vertical
    ? { x: x - BUBBLE.iconHalfW * scale - BUBBLE.labelGapX - BUBBLE.labelW, y: y - BUBBLE.labelH / 2 }
    : { x: x - BUBBLE.labelW / 2, y: y + BUBBLE.iconHalf * scale + BUBBLE.labelGapY };
}

/** В столбце оставляем место для подписи слева и края значка справа. */
export function columnPan(offset: number, anchor: number, width: number, scale: number) {
  "worklet";
  const left = BUBBLE.labelW + BUBBLE.labelGapX + BUBBLE.iconHalfW * scale + 4;
  const right = width - BUBBLE.iconHalfW * scale - 4;
  return clamp(anchor + offset, Math.min(left, right), right) - anchor;
}

/** Увеличенную схему можно прокрутить до крайних узлов. После уменьшения она останется видна. */
export function limitPan(offset: number, anchor: number, size: number, span: number, zoom: number) {
  "worklet";
  const edge = Math.min(size / 2, 32) - Math.max(0, zoom - 1) * span / 2;
  return clamp(offset, edge - anchor, size - anchor - edge);
}

/** Устройства, линки и дорожки переносятся одной проекцией, часы и исходный план не меняются. */
export function layoutStage(plan: Plan, width: number, height: number) {
  const { devices, links, slots, bounds } = plan;
  const span = bounds.maxX - bounds.minX;
  // Перекладываем только ряд устройств. Двумерные топологии сохраняют авторские координаты.
  if (span <= 0 || bounds.minY !== bounds.maxY) {
    const fit = fitToView(bounds, width, height);
    return {
      devices, links, slots, vertical: false, anchorX: width / 2, fit,
      spanX: span * fit.scale, spanY: (bounds.maxY - bounds.minY) * fit.scale,
    };
  }
  const gaps = devices.length - 1;
  const vertical = width >= 290 && height >= Math.max(300, width * 0.75, gaps * 68 + 80);
  // Слева от узлов — подписи, справа — место для причины. При щипке ось сети остаётся на месте.
  const anchorX = vertical ? Math.max(96, width / 2 - 88) : width / 2;
  const length = vertical ? Math.min(height - 80, gaps * 160) : gaps * 100;
  const project = (x: number) => (x - bounds.minX) / span * length;
  const fit = vertical
    ? { cx: 0, cy: length / 2, scale: 1 }
    : fitToView({ minX: 0, maxX: length, minY: 0, maxY: 0 }, width, height, 1.4);
  const x = (v: number) => vertical ? 0 : project(v);
  const y = (v: number) => vertical ? project(v) : 0;
  return {
    vertical, anchorX, fit, spanX: vertical ? 0 : length * fit.scale, spanY: vertical ? length : 0,
    devices: devices.map((d) => ({ ...d, x: x(d.x), y: y(d.x) })),
    links: links.map((l) => ({ ax: x(l.ax), ay: y(l.ax), bx: x(l.bx), by: y(l.bx) })),
    slots: slots.map((slot) => slot.map((tx) => ({
      ...tx, x0: x(tx.x0), y0: y(tx.x0), x1: x(tx.x1), y1: y(tx.x1),
    }))),
  };
}
