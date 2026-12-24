// B0.2: что видно в момент показа t — считается на UI-потоке каждый кадр, поэтому функции — worklet:
// без замыканий на React, без аллокаций сверх результата.

import type { PacketProtocol, Plan, PlanBounds, PlanTx } from "./plan";

/** Цвет точки: протокол кадра или «отброшен». */
export type PacketColor = PacketProtocol | "drop";

export interface PacketState {
  x: number;
  y: number;
  /** 0 — точки нет. */
  alpha: number;
  color: PacketColor;
}

export const HIDDEN: PacketState = { x: 0, y: 0, alpha: 0, color: "unknown" };

/** Последняя передача дорожки, начавшаяся не позже t (дорожка отсортирована по startMs). */
function lastStarted(slot: readonly PlanTx[], t: number): number {
  "worklet";
  let lo = 0;
  let hi = slot.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (slot[mid]!.startMs <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** Точка дорожки в момент t: летит по линку, гаснет в конце (если отброшена) или не видна. */
export function slotState(slot: readonly PlanTx[], t: number, dropFadeMs: number): PacketState {
  "worklet";
  const i = lastStarted(slot, t);
  if (i < 0) return HIDDEN;
  const tx = slot[i]!;
  // Отброшенная ровно в момент отбрасывания — уже крестик (шаг на событие drop его показывает).
  if (t < tx.endMs || (t === tx.endMs && !tx.dropped)) {
    const span = tx.endMs - tx.startMs;
    const k = span > 0 ? (t - tx.startMs) / span : 1;
    return { x: tx.x0 + (tx.x1 - tx.x0) * k, y: tx.y0 + (tx.y1 - tx.y0) * k, alpha: 1, color: tx.protocol };
  }
  if (tx.dropped && dropFadeMs > 0 && t < tx.endMs + dropFadeMs) {
    return { x: tx.x1, y: tx.y1, alpha: 1 - (t - tx.endMs) / dropFadeMs, color: "drop" };
  }
  return HIDDEN;
}

export interface Fit {
  scale: number;
  /** Центр схемы в координатах топологии. */
  cx: number;
  cy: number;
}

/** Поля вокруг устройств в координатах схемы: значок, подпись снизу. */
export const FIT_MARGIN = { x: 60, top: 50, bottom: 70 } as const;

/** Масштаб и центр, при которых вся схема помещается в холст width × height. */
export function fitToView(bounds: PlanBounds, width: number, height: number, maxScale = 2): Fit {
  "worklet";
  const minX = bounds.minX - FIT_MARGIN.x;
  const maxX = bounds.maxX + FIT_MARGIN.x;
  const minY = bounds.minY - FIT_MARGIN.top;
  const maxY = bounds.maxY + FIT_MARGIN.bottom;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  if (width <= 0 || height <= 0) return { scale: 1, cx, cy };
  const scale = Math.min(width / (maxX - minX), height / (maxY - minY), maxScale);
  return { scale, cx, cy };
}

const LEGEND_ORDER: readonly PacketColor[] = ["arp", "icmp", "ipv4", "ethernet", "unknown", "drop"];

/** Цвета для легенды: только те, что встречаются в этой симуляции, в постоянном порядке. */
export function legendColors(plan: Plan): PacketColor[] {
  const used = new Set<PacketColor>(plan.txs.map((tx) => tx.protocol));
  if (plan.txs.some((tx) => tx.dropped)) used.add("drop");
  return LEGEND_ORDER.filter((c) => used.has(c));
}

/** Крестик отброшенного кадра: центр в нуле, полуразмах h (SVG-путь). */
export function crossPath(h: number): string {
  return `M ${-h} ${-h} L ${h} ${h} M ${-h} ${h} L ${h} ${-h}`;
}
