import type { Plan } from "./plan";
import { FIT_MARGIN, fitToView } from "./playback";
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

interface StageFrame {
  width: number;
  height: number;
  vertical: boolean;
  anchorX: number;
  scale: number;
  spanX: number;
  spanY: number;
}

/** Пока ряд помещается, оба края внутри окна. При увеличении границы меняются местами:
 * можно подвести к краю первый или последний узел, но не увести за ним весь ряд. */
function limitPan(offset: number, center: number, size: number, span: number, halfIcon: number, before = 0, after = 0) {
  "worklet";
  const radius = Math.min(size / 2, halfIcon);
  const free = size - 2 * radius;
  // Вблизи точного совмещения сначала уступают подписи и отступ, а не сами значки.
  const budget = Math.min(free, Math.abs(free - span));
  const pad = Math.min(4, budget / 2);
  const labels = before + after > 0 ? Math.min(1, (budget - 2 * pad) / (before + after)) : 0;
  const edge = span / 2 + radius + pad;
  const start = edge + before * labels - center;
  const end = size - edge - after * labels - center;
  return clamp(offset, Math.min(start, end), Math.max(start, end));
}

/** Размеры значков растут вместе со схемой, а подписи и поля заданы в экранных точках. */
export function boundCamera(camera: typeof FIT_CAMERA, frame: StageFrame) {
  "worklet";
  const { width, height, vertical, anchorX, spanX, spanY } = frame;
  const { x, y, zoom } = camera;
  const scale = frame.scale * zoom;
  const halfW = BUBBLE.iconHalfW * scale;
  const halfH = BUBBLE.iconHalf * scale;
  const extraX = vertical ? BUBBLE.labelW + BUBBLE.labelGapX : Math.max(0, BUBBLE.labelW / 2 - halfW);
  const extraY = vertical ? Math.max(0, BUBBLE.labelH / 2 - halfH) : BUBBLE.labelH + BUBBLE.labelGapY;
  // fitToView оставляет под рядом больше места для подписей, чем над ним.
  const centerY = height / 2 - (vertical ? 0 : (FIT_MARGIN.bottom - FIT_MARGIN.top) / 2 * scale);
  return {
    x: limitPan(x, anchorX, width, spanX * zoom, halfW, extraX, vertical ? 0 : extraX),
    y: limitPan(y, centerY, height, spanY * zoom, halfH, vertical ? extraY : 0, extraY),
    zoom,
  };
}

/** Щипок сохраняет точку под пальцами вдоль сети. В столбце горизонталь меняет только сдвиг. */
export function pinchCamera(camera: typeof FIT_CAMERA, frame: StageFrame, change: number, focalX: number, focalY: number) {
  "worklet";
  const current = boundCamera(camera, frame);
  const zoom = clamp(current.zoom * change, 0.5, 4);
  const delta = 1 - zoom / current.zoom;
  return boundCamera({
    x: current.x + (frame.vertical ? 0 : (focalX - frame.anchorX - current.x) * delta),
    y: current.y + (focalY - frame.height / 2 - current.y) * delta,
    zoom,
  }, frame);
}

/** Устройства, линки и дорожки переносятся одной проекцией, часы и исходный план не меняются. */
export function layoutStage(plan: Plan, width: number, height: number) {
  const { devices, links, slots, bounds } = plan;
  const span = bounds.maxX - bounds.minX;
  // Перекладываем только ряд устройств. Двумерные топологии сохраняют авторские координаты.
  if (span <= 0 || bounds.minY !== bounds.maxY) {
    const fit = fitToView(bounds, width, height);
    return {
      devices, links, slots, fit,
      frame: {
        width, height, vertical: false, anchorX: width / 2, scale: fit.scale,
        spanX: span * fit.scale, spanY: (bounds.maxY - bounds.minY) * fit.scale,
      },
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
    fit,
    frame: {
      width, height, vertical, anchorX, scale: fit.scale,
      spanX: vertical ? 0 : length * fit.scale, spanY: vertical ? length : 0,
    },
    devices: devices.map((d) => ({ ...d, x: x(d.x), y: y(d.x) })),
    links: links.map((l) => ({ ax: x(l.ax), ay: y(l.ax), bx: x(l.bx), by: y(l.bx) })),
    slots: slots.map((slot) => slot.map((tx) => ({
      ...tx, x0: x(tx.x0), y0: y(tx.x0), x1: x(tx.x1), y1: y(tx.x1),
    }))),
  };
}
