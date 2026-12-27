// B0.6: где показать «облачко» с объяснением шага — над устройством, а если сверху не помещается,
// под ним; по горизонтали внутри холста, хвостик указывает на устройство. Считается в UI-потоке.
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
  /** Полувысота значка и высота подписи под ним, в единицах схемы. */
  iconHalf: 24,
  labelH: 26,
} as const;

/** Точка схемы на экране: то же преобразование, что у холста (вписать + сдвиг + масштаб). */
export function toScreen(x: number, y: number, fit: Fit, width: number, height: number, panX: number, panY: number, zoom: number, anchorX = width / 2): { x: number; y: number; scale: number } {
  "worklet";
  const scale = fit.scale * zoom;
  return { x: anchorX + panX + (x - fit.cx) * scale, y: height / 2 + panY + (y - fit.cy) * scale, scale };
}

/** В столбце выноска стоит сбоку, чтобы не перекрывать соседние устройства и путь пакета. */
export function sideBubble(sx: number, sy: number, scale: number, w: number, h: number, width: number, height: number) {
  "worklet";
  const left = sx + 32 * scale + BUBBLE.gap;
  if (left + w > width - BUBBLE.margin || h > height - 2 * BUBBLE.margin) return null;
  const top = Math.max(BUBBLE.margin, Math.min(sy - h / 2, height - h - BUBBLE.margin));
  const tailY = Math.max(BUBBLE.tailInset, Math.min(sy - top, h - BUBBLE.tailInset));
  return { left, top, tailX: 0, tailY };
}

/** Облачко размером w×h у устройства в точке (sx, sy) экрана при масштабе scale на холсте width×height. */
export function placeBubble(sx: number, sy: number, scale: number, w: number, h: number, width: number, height: number): Bubble {
  "worklet";
  const topAbove = sy - BUBBLE.iconHalf * scale - BUBBLE.gap - h;
  const above = topAbove >= BUBBLE.margin || sy + (BUBBLE.iconHalf + BUBBLE.labelH) * scale + BUBBLE.gap + h > height - BUBBLE.margin;
  const top = above ? Math.max(BUBBLE.margin, topAbove) : sy + (BUBBLE.iconHalf + BUBBLE.labelH) * scale + BUBBLE.gap;
  const left = Math.min(Math.max(sx - w / 2, BUBBLE.margin), Math.max(BUBBLE.margin, width - BUBBLE.margin - w));
  const tailX = Math.min(Math.max(sx - left, BUBBLE.tailInset), w - BUBBLE.tailInset);
  return { left, top, above, tailX };
}
