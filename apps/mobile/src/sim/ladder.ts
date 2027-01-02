// B0.4: геометрия «лестницы» (диаграммы обмена): столбец на участника, стрелка на передачу.
// По вертикали — то же время показа, что у схемы, поэтому точка-пакет и линия «сейчас» идут синхронно.
import type { PacketProtocol, Plan, PlanTx } from "./plan";
import type { Position } from "./timeline";

export const LADDER = {
  /** Отступ сверху и снизу, px. */
  top: 28,
  bottom: 32,
  /** Пикселей на мс показа: передача (0,7 с) — 56 px наклона, пауза (≥ 0,25 с) — ≥ 20 px. */
  pxPerMs: 0.08,
  /** Крайние столбцы — на таком расстоянии от краёв. */
  side: 44,
  /** Подпись над началом стрелки: высота строки и оценка ширины символа. */
  labelH: 16,
  charW: 7,
  /** Насколько далеко от линии ещё считается нажатием на стрелку. */
  hitTol: 14,
  /** Размер наконечника. */
  head: 9,
} as const;

export interface LadderColumn {
  id: string;
  name: string;
  x: number;
}

export interface LadderArrow {
  txId: number;
  /** Номер события отправки в plan.events — к нему перематывает нажатие. */
  eventIndex: number;
  from: string;
  to: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  protocol: PacketProtocol;
  dropped: boolean;
  label: string;
  labelX: number;
  labelY: number;
  labelW: number;
}

export interface Ladder {
  width: number;
  height: number;
  columns: LadderColumn[];
  arrows: LadderArrow[];
  /** Дорожки плана в координатах лестницы — для точек-пакетов (slotState). */
  slots: PlanTx[][];
}

/** Вертикаль лестницы для времени показа ms. */
export function ladderY(ms: number): number {
  "worklet";
  return LADDER.top + ms * LADDER.pxPerMs;
}

/**
 * Лестница шириной width. Участники — устройства, которые что-то отправили или приняли,
 * слева направо как на схеме. Подпись — над началом стрелки, в сторону её хода.
 */
export function buildLadder(plan: Plan, width: number, label: (tx: PlanTx) => string): Ladder {
  const involved = new Set(plan.txs.flatMap((tx) => [tx.from, tx.to]));
  const order = plan.devices
    .filter((d) => involved.has(d.id))
    .sort((a, b) => a.x - b.x || a.y - b.y);
  const step = order.length > 1 ? (width - 2 * LADDER.side) / (order.length - 1) : 0;
  const columns = order.map((d, i) => ({ id: d.id, name: d.name, x: order.length > 1 ? LADDER.side + i * step : width / 2 }));
  const colX = new Map(columns.map((c) => [c.id, c.x]));
  const eventIndex = new Map(plan.events.map((e, i) => [e.seq, i]));

  const place = (tx: PlanTx): PlanTx => ({
    ...tx,
    x0: colX.get(tx.from)!,
    y0: ladderY(tx.startMs),
    x1: colX.get(tx.to)!,
    y1: ladderY(tx.endMs),
  });

  const arrows = plan.txs.map((tx): LadderArrow => {
    const p = place(tx);
    const text = label(tx);
    const labelW = Math.min(width - 4, text.length * LADDER.charW + 8);
    const right = p.x1 >= p.x0;
    const wanted = right ? p.x0 + 4 : p.x0 - 4 - labelW;
    return {
      txId: tx.txId,
      eventIndex: eventIndex.get(tx.outSeq) ?? -1,
      from: tx.from,
      to: tx.to,
      x0: p.x0,
      y0: p.y0,
      x1: p.x1,
      y1: p.y1,
      protocol: tx.protocol,
      dropped: tx.dropped,
      label: text,
      labelX: Math.min(Math.max(wanted, 2), width - 2 - labelW),
      labelY: p.y0 - LADDER.labelH - 2,
      labelW,
    };
  });

  return {
    width,
    height: ladderY(plan.durationMs) + LADDER.bottom,
    columns,
    arrows,
    slots: plan.slots.map((slot) => slot.map(place)),
  };
}

/** Расстояние от точки до отрезка. */
function segmentDistance(px: number, py: number, a: LadderArrow): number {
  const dx = a.x1 - a.x0;
  const dy = a.y1 - a.y0;
  const len2 = dx * dx + dy * dy;
  const k = len2 > 0 ? Math.min(Math.max(((px - a.x0) * dx + (py - a.y0) * dy) / len2, 0), 1) : 0;
  return Math.hypot(px - (a.x0 + k * dx), py - (a.y0 + k * dy));
}

/** Какая стрелка под пальцем: ближайшая линия в пределах hitTol или подпись; -1 — мимо. */
export function hitArrow(arrows: readonly LadderArrow[], x: number, y: number): number {
  let best = -1;
  let bestDist = Infinity;
  arrows.forEach((a, i) => {
    const onLabel = x >= a.labelX && x <= a.labelX + a.labelW && y >= a.labelY && y <= a.labelY + LADDER.labelH;
    const d = onLabel ? 0 : segmentDistance(x, y, a);
    // При равенстве — более ранняя стрелка.
    if (d <= LADDER.hitTol && d < bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}

/** Наконечник стрелки: SVG-путь треугольника у конца (x1, y1). */
export function arrowHead(a: Pick<LadderArrow, "x0" | "y0" | "x1" | "y1">, size: number = LADDER.head): string {
  const angle = Math.atan2(a.y1 - a.y0, a.x1 - a.x0);
  const point = (da: number) => `${a.x1 - size * Math.cos(angle + da)} ${a.y1 - size * Math.sin(angle + da)}`;
  return `M ${a.x1} ${a.y1} L ${point(0.45)} L ${point(-0.45)} Z`;
}

/**
 * Куда прокрутить лестницу, чтобы линия «сейчас» (y) была видна; null — оставить как есть.
 * Ушла за край окна — ставим её на треть высоты; во время проигрывания лестница едет за ней,
 * как только линия опустилась ниже трети (вверх сама не едет — можно смотреть вперёд).
 */
export function followScroll(y: number, top: number, viewH: number, playing: boolean): number | null {
  "worklet";
  if (viewH <= 0) return null;
  const outside = y < top + 8 || y > top + viewH - 8;
  if (!outside && !(playing && y > top + viewH / 3)) return null;
  return Math.max(0, y - viewH / 3);
}

export interface LadderPosition extends Position {
  viewH: number;
  contentH: number;
}

/** Запоминаем только показанный шаг после разметки. При возврате на тот же шаг сохраняем ручную прокрутку. */
export function ladderScroll(now: LadderPosition | null, last: LadderPosition | null, top: number, playing: boolean) {
  "worklet";
  if (!now || now.viewH <= 0 || now.contentH <= 0) return null;
  const { clock, cursor, viewH, contentH } = now;
  if (last && last.clock === clock && last.cursor === cursor && last.viewH === viewH && last.contentH === contentH) return null;
  const target = followScroll(ladderY(clock), top, viewH, playing);
  const bottom = Math.max(0, contentH - viewH);
  return { position: now, target: target === null ? null : Math.min(target, bottom) };
}
