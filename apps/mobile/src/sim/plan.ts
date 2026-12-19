// B0.2: «план показа» симуляции — из готовой трассы netsim получаем, что и когда рисовать.
// Чистые функции без React: считаются один раз на трассу, а кадр за кадром работает playback.ts.

import { decodeFrame, type DeviceType, type Reason, type Simulation, type TraceEvent } from "@cryven/netsim";

/** Цвет пакета на схеме — по верхнему протоколу кадра. */
export type PacketProtocol = "arp" | "icmp" | "ipv4" | "ethernet" | "unknown";

export interface PlanDevice {
  id: string;
  name: string;
  type: DeviceType;
  x: number;
  y: number;
}

export interface PlanLink {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/** Одна передача по линку: пара событий out → in (или out → drop) с общим txId. */
export interface PlanTx {
  txId: number;
  from: string;
  to: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Время симуляции, мкс. */
  startUs: number;
  endUs: number;
  /** Время показа от начала проигрывания, мс. */
  startMs: number;
  endMs: number;
  protocol: PacketProtocol;
  /** Кадр отброшен при приёме. */
  dropped: boolean;
}

/** Событие трассы на шкале показа: к нему шагают кнопки и перемотка. */
export interface PlanEvent {
  seq: number;
  tUs: number;
  /** Время показа, мс. */
  ms: number;
  /** Имя устройства для подписи (из топологии; нет устройства — его id). */
  device: string;
  reason: Reason;
}

export interface PlanBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Plan {
  devices: PlanDevice[];
  links: PlanLink[];
  /** По порядку начала показа. */
  txs: PlanTx[];
  /** Дорожки: передачи внутри одной не пересекаются по времени показа — одна точка на дорожку. */
  slots: PlanTx[][];
  /** Все события трассы по порядку seq; время показа не убывает. */
  events: PlanEvent[];
  /** Длина всего проигрывания, мс (с паузой в начале и в конце). */
  durationMs: number;
  bounds: PlanBounds;
}

export interface PlaybackTiming {
  /** Сколько длится на экране одна передача по линку. */
  txMs: number;
  /** Пауза на обработку в устройстве (между приёмом и следующей отправкой): не короче… */
  idleMinMs: number;
  /** …и не длиннее — ожидание в секунды (повтор ARP, интервал ping) сжимается. */
  idleMaxMs: number;
  /** Пауза перед первым событием. */
  leadInMs: number;
  /** Пауза после последнего события, до повтора. */
  holdMs: number;
  /** Отброшенный кадр гаснет в конце линка. */
  dropFadeMs: number;
}

export const PLAYBACK: PlaybackTiming = {
  txMs: 700,
  idleMinMs: 250,
  idleMaxMs: 1200,
  leadInMs: 500,
  holdMs: 1500,
  dropFadeMs: 400,
};

/** Верхний протокол кадра по разбору ядра (`decodeFrame`); вложенная копия в ICMP-ошибке не считается. */
export function frameProtocol(bytes: Uint8Array | undefined): PacketProtocol {
  if (!bytes) return "unknown";
  const decoded = decodeFrame(bytes);
  if (!decoded.ok) return "unknown";
  let top: PacketProtocol = "unknown";
  for (const layer of decoded.value.layers) {
    if (layer.embedded) continue;
    if (layer.protocol === "ethernet" || layer.protocol === "arp" || layer.protocol === "ipv4" || layer.protocol === "icmp") {
      top = layer.protocol;
    }
  }
  return top;
}

interface Pair {
  out: TraceEvent;
  end: TraceEvent;
}

/** Пары out → in/drop по txId. Событие без пары или с неизвестным устройством пропускается. */
function pairTransmissions(events: readonly TraceEvent[]): Pair[] {
  const open = new Map<number, TraceEvent>();
  const pairs: Pair[] = [];
  for (const e of events) {
    if (e.kind !== "frame" || e.txId === undefined) continue;
    if (e.dir === "out") {
      open.set(e.txId, e);
    } else if (e.dir === "in" || e.dir === "drop") {
      const out = open.get(e.txId);
      if (!out) continue;
      open.delete(e.txId);
      pairs.push({ out, end: e });
    }
  }
  return pairs;
}

/**
 * Время показа как кусочно-линейная функция времени симуляции. Пока по линку что-то летит —
 * одна скорость (самая короткая передача = `txMs`); в промежутках без передач — пауза
 * `idleMinMs…idleMaxMs`, чтобы и 10 мкс обработки было видно, и секунда ожидания не тянулась.
 */
function buildWarp(events: readonly TraceEvent[], pairs: readonly Pair[], timing: PlaybackTiming) {
  const knots = [...new Set(events.map((e) => e.tUs))].sort((a, b) => a - b);
  const index = new Map(knots.map((t, i) => [t, i]));
  // Сколько передач в полёте на отрезке [knots[i], knots[i+1]] — разностный массив по узлам.
  const delta = new Array<number>(knots.length).fill(0);
  let shortest = Infinity;
  for (const p of pairs) {
    const a = index.get(p.out.tUs)!;
    const b = index.get(p.end.tUs)!;
    if (b > a) {
      delta[a]! += 1;
      delta[b]! -= 1;
      shortest = Math.min(shortest, p.end.tUs - p.out.tUs);
    }
  }
  const msPerUs = Number.isFinite(shortest) ? timing.txMs / shortest : 0;
  const at = new Array<number>(knots.length);
  let inFlight = 0;
  let ms = timing.leadInMs;
  for (let i = 0; i < knots.length; i++) {
    at[i] = ms;
    inFlight += delta[i]!;
    const next = knots[i + 1];
    if (next === undefined) break;
    const gapUs = next - knots[i]!;
    ms += inFlight > 0
      ? gapUs * msPerUs
      : Math.min(Math.max(gapUs * msPerUs, timing.idleMinMs), timing.idleMaxMs);
  }
  return {
    toMs: (tUs: number) => at[index.get(tUs)!]!,
    endMs: (knots.length > 0 ? at[knots.length - 1]! : timing.leadInMs) + timing.holdMs,
  };
}

/** Раскладка по дорожкам: жадно, по началу показа; дорожка свободна, когда прошлая точка погасла. */
function assignSlots(txs: readonly PlanTx[], timing: PlaybackTiming): PlanTx[][] {
  const slots: PlanTx[][] = [];
  const freeAt: number[] = [];
  for (const tx of txs) {
    let s = freeAt.findIndex((t) => t <= tx.startMs);
    if (s < 0) {
      s = slots.length;
      slots.push([]);
      freeAt.push(0);
    }
    slots[s]!.push(tx);
    freeAt[s] = tx.endMs + (tx.dropped ? timing.dropFadeMs : 0);
  }
  return slots;
}

export function buildPlan(simulation: Simulation, timing: PlaybackTiming = PLAYBACK): Plan {
  const devices: PlanDevice[] = simulation.topology.devices.map((d) => ({
    id: d.id,
    name: d.name,
    type: d.type,
    x: d.pos[0],
    y: d.pos[1],
  }));
  const byId = new Map(devices.map((d) => [d.id, d]));

  const links: PlanLink[] = [];
  for (const l of simulation.topology.links) {
    const a = byId.get(l.a[0]);
    const b = byId.get(l.b[0]);
    if (a && b) links.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
  }

  const pairs = pairTransmissions(simulation.events).filter((p) => byId.has(p.out.device) && byId.has(p.end.device));
  const warp = buildWarp(simulation.events, pairs, timing);
  const txs: PlanTx[] = pairs
    .map(({ out, end }) => {
      const a = byId.get(out.device)!;
      const b = byId.get(end.device)!;
      return {
        txId: out.txId!,
        from: a.id,
        to: b.id,
        x0: a.x,
        y0: a.y,
        x1: b.x,
        y1: b.y,
        startUs: out.tUs,
        endUs: end.tUs,
        startMs: warp.toMs(out.tUs),
        endMs: warp.toMs(end.tUs),
        protocol: frameProtocol(out.bytes),
        dropped: end.dir === "drop",
      };
    })
    .sort((p, q) => p.startMs - q.startMs || p.txId - q.txId);

  const xs = devices.map((d) => d.x);
  const ys = devices.map((d) => d.y);
  const bounds = devices.length > 0
    ? { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
    : { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  const events: PlanEvent[] = simulation.events.map((e) => ({
    seq: e.seq,
    tUs: e.tUs,
    ms: warp.toMs(e.tUs),
    device: byId.get(e.device)?.name ?? e.device,
    reason: e.reason,
  }));

  return { devices, links, txs, slots: assignSlots(txs, timing), events, durationMs: warp.endMs, bounds };
}
