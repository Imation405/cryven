import { decodeFrame, type Layer, type TraceEvent } from "@cryven/netsim";

/** Одна передача кадра по линку: пара событий out → in (или out → drop) с общим txId. */
export interface Transmission {
  txId: number;
  outSeq: number;
  inSeq: number; // событие на приёмной стороне: принят или отброшен
  dropped: boolean; // приёмник отбросил кадр (не ему, фильтр коммутатора, TTL…)
  from: { device: string; iface: string };
  to: { device: string; iface: string };
  bytes: Uint8Array;
  protocol: FrameProtocol;
  label: string;
}

export type FrameProtocol = "arp" | "icmp" | "ipv4" | "other";

const field = (layers: Layer[], path: string, from = 0) =>
  layers.slice(from).flatMap((l) => l.fields).find((f) => f.path === path)?.value;

/** Короткая подпись кадра для лестницы и схемы. */
export function describeFrame(bytes: Uint8Array): { protocol: FrameProtocol; label: string } {
  const r = decodeFrame(bytes);
  if (!r.ok) return { protocol: "other", label: "?" };
  const layers = r.value.layers;
  const top = layers.findIndex((l) => l.embedded);
  const own = top === -1 ? layers : layers.slice(0, top);
  if (own.some((l) => l.protocol === "arp")) {
    const op = field(own, "arp.opcode");
    return op === 1
      ? { protocol: "arp", label: `ARP: кто ${field(own, "arp.target_ip")}?` }
      : { protocol: "arp", label: `ARP: ${field(own, "arp.sender_ip")} — это ${field(own, "arp.sender_mac")}` };
  }
  if (own.some((l) => l.protocol === "icmp")) {
    const typeDisplay = own.flatMap((l) => l.fields).find((f) => f.path === "icmp.type")?.display ?? "";
    const name = /\((.+)\)/.exec(typeDisplay)?.[1] ?? `ICMP ${field(own, "icmp.type")}`;
    return { protocol: "icmp", label: `ICMP ${name}, TTL ${field(own, "ipv4.ttl")}` };
  }
  if (own.some((l) => l.protocol === "ipv4")) {
    return { protocol: "ipv4", label: `IPv4 ${field(own, "ipv4.src")} → ${field(own, "ipv4.dst")}` };
  }
  return { protocol: "other", label: "Ethernet" };
}

export function transmissionsOf(events: readonly TraceEvent[]): Transmission[] {
  const outs = new Map<number, TraceEvent>();
  const result: Transmission[] = [];
  for (const e of events) {
    if (e.kind !== "frame" || e.txId === undefined || !e.iface || !e.bytes) continue;
    if (e.dir === "out") outs.set(e.txId, e);
    else if (e.dir === "in" || e.dir === "drop") {
      const o = outs.get(e.txId);
      if (!o || !o.iface) continue;
      result.push({
        txId: e.txId,
        outSeq: o.seq,
        inSeq: e.seq,
        dropped: e.dir === "drop",
        from: { device: o.device, iface: o.iface },
        to: { device: e.device, iface: e.iface },
        bytes: e.bytes,
        ...describeFrame(e.bytes),
      });
    }
  }
  return result.sort((a, b) => a.outSeq - b.outSeq);
}

/** Последний кадр на шаге seq или раньше — что показать в инспекторе по умолчанию. */
export function lastFrameSeq(events: readonly TraceEvent[], seq: number): number | undefined {
  for (let i = Math.min(seq, events.length - 1); i >= 0; i--) if (events[i]!.bytes) return i;
  return undefined;
}
