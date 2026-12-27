// Размещение пояснения на UI-потоке. Значок меняет размер при масштабировании, подпись — нет.
import type { Fit } from "./playback";

export interface Bubble {
  left: number;
  top: number;
  /** Облачко над устройством (хвостик снизу); false — под ним (хвостик сверху). */
  above: boolean;
  /** Где хвостик, от левого края облачка. */
  tailX: number;
}

export const BUBBLE = {
  /** Края холста. */
  margin: 6,
  /** Зазор до значка устройства. */
  gap: 10,
  /** Хвостик не ближе к краю облачка. */
  tailInset: 14,
  /** Полуразмеры значка в единицах схемы. */
  iconHalf: 24,
  iconHalfW: 32,
  /** Размеры подписи и её отступы в экранных точках. */
  labelW: 54,
  labelH: 24,
  labelGapX: 6,
  labelGapY: 3,
} as const;

/** Точка схемы на экране: то же преобразование, что у холста (вписать + сдвиг + масштаб). */
export function toScreen(x: number, y: number, fit: Fit, width: number, height: number, panX: number, panY: number, zoom: number, anchorX = width / 2): { x: number; y: number; scale: number } {
  "worklet";
  const scale = fit.scale * zoom;
  return { x: anchorX + panX + (x - fit.cx) * scale, y: height / 2 + panY + (y - fit.cy) * scale, scale };
}

function sideLimits(sx: number, scale: number) {
  "worklet";
  const clearance = BUBBLE.iconHalfW * scale + BUBBLE.gap;
  return {
    rightStart: sx + clearance,
    leftEnd: sx - clearance - BUBBLE.labelGapX - BUBBLE.labelW,
  };
}

/** Ноль — нет места для читаемой строки. Шаг 16 ограничивает перевёрстку при движении пальца. */
export function bubbleWidth(sx: number, scale: number, width: number, vertical: boolean, fontScale: number) {
  "worklet";
  const { rightStart, leftEnd } = sideLimits(sx, scale);
  const available = vertical
    ? Math.max(width - rightStart, leftEnd) - BUBBLE.margin
    : width - 2 * BUBBLE.margin;
  // На 320 pt при исходном масштабе справа от узла остаётся 176 pt.
  const minimum = Math.ceil((width <= 335 ? 176 : 192) * Math.max(1, fontScale));
  if (available < minimum) return 0;
  return Math.min(Math.max(320, minimum), minimum + Math.floor((available - minimum) / 16) * 16);
}

/** Справа от значка либо слева от всей подписи. Хвостик помещается в зазоре до них. */
export function sideBubble(sx: number, sy: number, scale: number, w: number, h: number, width: number, height: number) {
  "worklet";
  const { rightStart, leftEnd } = sideLimits(sx, scale);
  const right = rightStart + w <= width - BUBBLE.margin;
  const left = right ? rightStart : leftEnd - w;
  if (left < BUBBLE.margin || h > height - 2 * BUBBLE.margin) return null;
  const top = Math.max(BUBBLE.margin, Math.min(sy - h / 2, height - h - BUBBLE.margin));
  const tailY = Math.max(BUBBLE.tailInset, Math.min(sy - top, h - BUBBLE.tailInset));
  return { left, top, tailX: right ? 0 : w, tailY };
}

/** Облачко размером w×h у устройства в точке (sx, sy) экрана при масштабе scale на холсте width×height. */
export function placeBubble(sx: number, sy: number, scale: number, w: number, h: number, width: number, height: number): Bubble | null {
  "worklet";
  if (w > width - 2 * BUBBLE.margin) return null;
  const topAbove = sy - BUBBLE.iconHalf * scale - BUBBLE.gap - h;
  const above = topAbove >= BUBBLE.margin;
  const top = above ? topAbove : sy + BUBBLE.iconHalf * scale + BUBBLE.labelGapY + BUBBLE.labelH + BUBBLE.gap;
  if (top + h > height - BUBBLE.margin) return null;
  const left = Math.min(Math.max(sx - w / 2, BUBBLE.margin), Math.max(BUBBLE.margin, width - BUBBLE.margin - w));
  const tailX = Math.min(Math.max(sx - left, BUBBLE.tailInset), w - BUBBLE.tailInset);
  return { left, top, above, tailX };
}
