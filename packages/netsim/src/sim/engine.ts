// Движок симуляции этапа 0: Ethernet II, коммутация L2, ARP, IPv4, ICMP (ping, ошибки).
//
// Всё событийно: очередь заданий упорядочена по (время, порядок постановки), поэтому
// прогон детерминирован. Задание при обработке пишет события трассы с текущим временем,
// а будущие действия (отправку кадра, доставку по линку, таймеры) ставит в очередь —
// так время в трассе никогда не убывает.

import { arpFields, ARP_OP, decodeArp, encodeArp } from "../codecs/arp";
import { decodeEthernet, encodeEthernet, ETHERTYPE } from "../codecs/ethernet";
import { decodeIcmp, encodeIcmp, icmpEcho, ICMP_TYPE } from "../codecs/icmp";
import { decodeIpv4, encodeIpv4, IP_PROTO, type Ipv4Fields } from "../codecs/ipv4";
import type {
  ArpRow, EventDir, EventKind, MacRow, Reason, ReasonParam, Scenario, ScenarioAction, TableChange, TraceEvent,
} from "../types";
import { lookupRoute, networkOf } from "./addr";
import type { DeviceModel, IfaceModel, NetModel } from "./model";

/** Временные константы, мкс. Условные, но правдоподобного порядка. */
export const TIMING = {
  link: 100, // передача по линку
  proc: 10, // обработка на устройстве до отправки ответа/пересылки
  arpRetry: 1_000_000, // повтор ARP-запроса
  arpTries: 3,
  pingInterval: 1_000_000,
  pingTimeout: 2_000_000,
} as const;

const DEFAULT_TTL = 64;
const BROADCAST = "ff:ff:ff:ff:ff:ff";
const ZERO_MAC = "00:00:00:00:00:00";
const VLAN = 1; // VLAN появятся на этапе 2 (802.1Q)
const PING_PAYLOAD = Uint8Array.from({ length: 32 }, (_, i) => i);

export class EventLimitError extends Error {}

interface PingState {
  device: string;
  dst: string;
  id: number;
  count: number;
  sent: number;
  received: number;
  sentAt: Map<number, number>; // seq → время отправки
  settled: Set<number>; // seq, по которым есть ответ, ошибка или таймаут
  done: boolean;
}

interface Pending {
  iface: string;
  tries: number;
  packets: { ip: Uint8Array; reason: Reason }[];
}

type Job =
  | { kind: "action"; action: ScenarioAction }
  | { kind: "echo"; ping: PingState; seq: number }
  | { kind: "pingTimeout"; ping: PingState; seq: number }
  | { kind: "arpRetry"; device: string; ip: string }
  | { kind: "transmit"; device: string; iface: string; bytes: Uint8Array; reason: Reason }
  | { kind: "deliver"; device: string; iface: string; bytes: Uint8Array; txId: number };

interface Queued {
  t: number;
  n: number;
  job: Job;
}

/** Минимальная двоичная куча по (t, n). */
class Queue {
  private heap: Queued[] = [];
  private counter = 0;

  push(t: number, job: Job): void {
    const h = this.heap;
    h.push({ t, n: this.counter++, job });
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(h[i]!, h[p]!)) break;
      [h[i], h[p]] = [h[p]!, h[i]!];
      i = p;
    }
  }

  pop(): Queued | undefined {
    const h = this.heap;
    const top = h[0];
    const last = h.pop();
    if (h.length > 0 && last) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && this.less(h[l]!, h[m]!)) m = l;
        if (r < h.length && this.less(h[r]!, h[m]!)) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m]!, h[i]!];
        i = m;
      }
    }
    return top;
  }

  private less(a: Queued, b: Queued): boolean {
    return a.t < b.t || (a.t === b.t && a.n < b.n);
  }
}

type Params = Record<string, ReasonParam>;
const reason = (code: string, params: Params = {}): Reason => ({ code, params });
const isGroupMac = (mac: string) => (parseInt(mac.slice(0, 2), 16) & 1) === 1;

export class Engine {
  readonly events: TraceEvent[] = [];
  private queue = new Queue();
  private now = 0;
  private txCounter = 0;
  private ipIds = new Map<string, number>();
  private icmpIds = new Map<string, number>();
  private pending = new Map<string, Map<string, Pending>>(); // device → next hop → ожидание ARP

  constructor(
    private readonly model: NetModel,
    private readonly maxEvents: number,
  ) {}

  run(scenario: Scenario): void {
    for (const action of scenario.actions) this.queue.push(action.at, { kind: "action", action });
    for (let q = this.queue.pop(); q; q = this.queue.pop()) {
      this.now = q.t;
      this.handle(q.job);
    }
  }

  // ---------- трасса ----------

  private emit(
    device: string,
    dir: EventDir,
    kind: EventKind,
    why: Reason,
    extra: { iface?: string; bytes?: Uint8Array; txId?: number; tableChanges?: TableChange[] } = {},
  ): void {
    if (this.events.length >= this.maxEvents) {
      throw new EventLimitError(`превышен лимит событий (${this.maxEvents}): возможно, кадры ходят по кругу`);
    }
    const e: TraceEvent = { seq: this.events.length, tUs: this.now, device, dir, kind, reason: why };
    if (extra.iface !== undefined) e.iface = extra.iface;
    if (extra.bytes !== undefined) e.bytes = extra.bytes;
    if (extra.txId !== undefined) e.txId = extra.txId;
    if (extra.tableChanges && extra.tableChanges.length > 0) e.tableChanges = extra.tableChanges;
    this.events.push(e);
  }

  private dev(id: string): DeviceModel {
    return this.model.devices.get(id)!;
  }

  private iface(dev: DeviceModel, id: string): IfaceModel {
    return dev.ifaces.find((i) => i.id === id)!;
  }

  private nextIpId(device: string): number {
    const id = (this.ipIds.get(device) ?? 0) + 1;
    this.ipIds.set(device, id & 0xffff);
    return id & 0xffff;
  }

  private handle(job: Job): void {
    switch (job.kind) {
      case "action":
        return this.startPing(job.action);
      case "echo":
        return this.sendEcho(job.ping, job.seq);
      case "pingTimeout":
        return this.pingTimeout(job.ping, job.seq);
      case "arpRetry":
        return this.arpRetry(job.device, job.ip);
      case "transmit":
        return this.transmit(job.device, job.iface, job.bytes, job.reason);
      case "deliver":
        return this.deliver(job.device, job.iface, job.bytes, job.txId);
    }
  }

  // ---------- линк ----------

  private transmit(device: string, ifaceId: string, bytes: Uint8Array, why: Reason): void {
    const iface = this.iface(this.dev(device), ifaceId);
    const peer = iface.peer;
    const peerUp = peer ? this.iface(this.dev(peer.device), peer.iface).up : false;
    if (!iface.up || !peer || !peerUp) {
      this.emit(device, "drop", "frame", reason("LINK_DOWN", { iface: ifaceId }), { iface: ifaceId, bytes });
      return;
    }
    const txId = ++this.txCounter;
    this.emit(device, "out", "frame", why, { iface: ifaceId, bytes, txId });
    this.queue.push(this.now + TIMING.link, { kind: "deliver", device: peer.device, iface: peer.iface, bytes, txId });
  }

  private sendLater(device: string, iface: string, bytes: Uint8Array, why: Reason, delay: number): void {
    this.queue.push(this.now + delay, { kind: "transmit", device, iface, bytes, reason: why });
  }

  private deliver(device: string, iface: string, bytes: Uint8Array, txId: number): void {
    const dev = this.dev(device);
    if (dev.role === "switch") this.switchReceive(dev, iface, bytes, txId);
    else this.nodeReceive(dev, iface, bytes, txId);
  }

  // ---------- коммутатор L2 ----------

  private switchReceive(sw: DeviceModel, inPort: string, bytes: Uint8Array, txId: number): void {
    const eth = decodeEthernet(bytes);
    if (!eth.ok) {
      this.emit(sw.id, "drop", "frame", reason("PROTO_UNSUPPORTED", { protocol: "Ethernet" }), { iface: inPort, bytes, txId });
      return;
    }
    const { src, dst } = eth.value.fields;

    // Обучение: запоминаем, за каким портом отправитель.
    const known = sw.mac.find((r) => r.vlan === VLAN && r.mac === src);
    let learn: Reason;
    const changes: TableChange[] = [];
    if (!known || known.port !== inPort) {
      const row: MacRow = { vlan: VLAN, mac: src, port: inPort };
      changes.push({ table: "mac", op: known ? "update" : "add", row });
      sw.mac = [...sw.mac.filter((r) => r !== known), row];
      learn = reason("SW_MAC_LEARNED", { mac: src, port: inPort, vlan: VLAN });
    } else {
      learn = reason("SW_MAC_REFRESHED", { mac: src, port: inPort, vlan: VLAN });
    }

    const entry = isGroupMac(dst) ? undefined : sw.mac.find((r) => r.vlan === VLAN && r.mac === dst);
    if (entry && entry.port === inPort) {
      this.emit(sw.id, "drop", "frame", reason("SW_FILTER_SAME_PORT", { mac: dst }), { iface: inPort, bytes, txId, tableChanges: changes });
      return;
    }
    this.emit(sw.id, "in", "frame", learn, { iface: inPort, bytes, txId, tableChanges: changes });

    if (entry) {
      this.sendLater(sw.id, entry.port, bytes, reason("SW_FORWARD_KNOWN_DST", { mac: dst, port: entry.port }), TIMING.proc);
      return;
    }
    const ports = sw.ifaces.filter((i) => i.id !== inPort && i.up && i.peer).map((i) => i.id);
    const why = isGroupMac(dst)
      ? reason("SW_FLOOD_BROADCAST", { vlan: VLAN, out: ports })
      : reason("SW_FLOOD_UNKNOWN_DST", { mac: dst, vlan: VLAN, out: ports });
    for (const p of ports) this.sendLater(sw.id, p, bytes, why, TIMING.proc);
  }

  // ---------- узел или маршрутизатор: приём ----------

  private ownIface(dev: DeviceModel, ip: string): IfaceModel | undefined {
    return dev.ifaces.find((i) => i.ip === ip && i.up);
  }

  private nodeReceive(dev: DeviceModel, ifaceId: string, bytes: Uint8Array, txId: number): void {
    const iface = this.iface(dev, ifaceId);
    const at = { iface: ifaceId, bytes, txId };
    const eth = decodeEthernet(bytes);
    if (!eth.ok) {
      this.emit(dev.id, "drop", "frame", reason("PROTO_UNSUPPORTED", { protocol: "Ethernet" }), at);
      return;
    }
    const { dst, ethertype } = eth.value.fields;
    if (dst !== iface.mac && dst !== BROADCAST) {
      this.emit(dev.id, "drop", "frame", reason("FRAME_NOT_FOR_ME", { mac: dst }), at);
      return;
    }
    if (ethertype === ETHERTYPE.arp) this.arpReceive(dev, iface, eth.value.payload, at);
    else if (ethertype === ETHERTYPE.ipv4) this.ipReceive(dev, iface, eth.value.payload, at);
    else this.emit(dev.id, "drop", "frame", reason("PROTO_UNSUPPORTED", { protocol: `EtherType 0x${ethertype.toString(16).padStart(4, "0")}` }), at);
  }

  private learnArp(dev: DeviceModel, ip: string, mac: string, iface: string): TableChange[] {
    const old = dev.arp.find((r) => r.ip === ip);
    if (old && old.mac === mac && old.iface === iface) return [];
    const row: ArpRow = { ip, mac, iface };
    dev.arp = [...dev.arp.filter((r) => r !== old), row];
    return [{ table: "arp", op: old ? "update" : "add", row }];
  }

  private arpReceive(dev: DeviceModel, iface: IfaceModel, payload: Uint8Array, at: { iface: string; bytes: Uint8Array; txId: number }): void {
    const arp = decodeArp(payload);
    if (!arp.ok) {
      this.emit(dev.id, "drop", "frame", reason("PROTO_UNSUPPORTED", { protocol: "ARP" }), at);
      return;
    }
    const f = arp.value.fields;
    const forMe = iface.ip !== undefined && f.targetIp === iface.ip;
    if (f.op === ARP_OP.request) {
      if (!forMe) {
        this.emit(dev.id, "in", "frame", reason("ARP_REQUEST_NOT_FOR_ME", { target_ip: f.targetIp }), at);
        return;
      }
      const changes = this.learnArp(dev, f.senderIp, f.senderMac, iface.id);
      this.emit(dev.id, "in", "frame", reason("ARP_REQUEST_FOR_ME", { target_ip: f.targetIp, sender_ip: f.senderIp, sender_mac: f.senderMac }), { ...at, tableChanges: changes });
      const reply = encodeArp(arpFields(ARP_OP.reply, iface.mac, iface.ip!, f.senderMac, f.senderIp))!;
      const frame = encodeEthernet({ dst: f.senderMac, src: iface.mac, ethertype: ETHERTYPE.arp }, reply)!;
      this.sendLater(dev.id, iface.id, frame, reason("ARP_REPLY_SENT", { sender_ip: iface.ip!, sender_mac: iface.mac }), TIMING.proc);
      // Кто-то ждал этот адрес? Ответ на запрос другого узла тоже даёт нам его MAC.
      this.flushPending(dev, f.senderIp);
      return;
    }
    if (f.op === ARP_OP.reply && forMe) {
      const changes = this.learnArp(dev, f.senderIp, f.senderMac, iface.id);
      this.emit(dev.id, "in", "frame", reason("ARP_REPLY_RECEIVED", { sender_ip: f.senderIp, sender_mac: f.senderMac }), { ...at, tableChanges: changes });
      this.flushPending(dev, f.senderIp);
      return;
    }
    // Ответ, адресованный не нам, или неизвестная операция ARP.
    this.emit(dev.id, "drop", "frame", reason("PROTO_UNSUPPORTED", { protocol: `ARP (операция ${f.op}, цель ${f.targetIp})` }), at);
  }

  private ipReceive(dev: DeviceModel, iface: IfaceModel, payload: Uint8Array, at: { iface: string; bytes: Uint8Array; txId: number }): void {
    const ip = decodeIpv4(payload);
    if (!ip.ok || ip.value.checksumOk === false) {
      this.emit(dev.id, "drop", "frame", reason("FRAME_BAD_CHECKSUM", { protocol: "IPv4" }), at);
      return;
    }
    const f = ip.value.fields;
    const local = this.ownIface(dev, f.dst) !== undefined || f.dst === "255.255.255.255";
    if (!local) {
      if (dev.role === "router") this.forward(dev, iface, payload, f, at);
      else this.emit(dev.id, "drop", "frame", reason("HOST_NO_FORWARD", { dst: f.dst }), at);
      return;
    }
    if (f.flags.mf || f.fragmentOffset > 0) {
      this.emit(dev.id, "drop", "frame", reason("PROTO_UNSUPPORTED", { protocol: "Фрагменты IPv4" }), at);
      return;
    }
    if (f.protocol !== IP_PROTO.icmp) {
      this.emit(dev.id, "drop", "frame", reason("PROTO_UNSUPPORTED", { protocol: `IP-протокол ${f.protocol}` }), at);
      return;
    }
    const icmp = decodeIcmp(ip.value.payload);
    if (!icmp.ok || icmp.value.checksumOk === false) {
      this.emit(dev.id, "drop", "frame", reason("FRAME_BAD_CHECKSUM", { protocol: "ICMP" }), at);
      return;
    }
    const ic = icmp.value.fields;
    const id = ic.rest >>> 16;
    const seq = ic.rest & 0xffff;

    if (ic.type === ICMP_TYPE.echoRequest) {
      this.emit(dev.id, "in", "frame", reason("ICMP_ECHO_REQUEST_RECEIVED", { src: f.src, dst: f.dst }), at);
      const reply = encodeIcmp(icmpEcho(0, id, seq), icmp.value.payload)!;
      this.sendIp(dev, { src: f.dst, dst: f.src, payload: reply }, reason("ICMP_ECHO_REPLY_SENT", { src: f.dst, dst: f.src, id, seq }), TIMING.proc);
      return;
    }
    if (ic.type === ICMP_TYPE.echoReply) {
      const ping = this.pings.find((p) => p.device === dev.id && p.id === id && !p.settled.has(seq) && p.sentAt.has(seq));
      if (!ping) {
        this.emit(dev.id, "in", "frame", reason("ICMP_IGNORED", { type: ic.type, code: ic.code }), at);
        return;
      }
      const rtt = this.now - ping.sentAt.get(seq)!;
      this.emit(dev.id, "in", "frame", reason("ICMP_ECHO_REPLY_RECEIVED", { src: f.src, ttl: f.ttl, rtt_us: rtt }), at);
      ping.received++;
      this.settle(ping, seq);
      return;
    }
    if (ic.type === ICMP_TYPE.timeExceeded || ic.type === ICMP_TYPE.destUnreachable) {
      // Внутри — заголовок исходного пакета + 8 байт его данных.
      const inner = decodeIpv4(icmp.value.payload, { allowTruncated: true });
      const target = inner.ok ? inner.value.fields.dst : "?";
      const why = ic.type === ICMP_TYPE.timeExceeded
        ? reason("ICMP_TIME_EXCEEDED_RECEIVED", { from: f.src, target })
        : reason("ICMP_UNREACHABLE_RECEIVED", { from: f.src, target, code: ic.code });
      this.emit(dev.id, "in", "frame", why, at);
      if (inner.ok && inner.value.fields.protocol === IP_PROTO.icmp && inner.value.payload.length >= 8) {
        const p = inner.value.payload;
        const innerId = (p[4]! << 8) | p[5]!;
        const innerSeq = (p[6]! << 8) | p[7]!;
        const ping = this.pings.find((x) => x.device === dev.id && x.id === innerId && x.sentAt.has(innerSeq));
        if (ping) this.settle(ping, innerSeq);
      }
      return;
    }
    this.emit(dev.id, "in", "frame", reason("ICMP_IGNORED", { type: ic.type, code: ic.code }), at);
  }

  // ---------- маршрутизатор: пересылка ----------

  private forward(r: DeviceModel, inIface: IfaceModel, packet: Uint8Array, f: Ipv4Fields, at: { iface: string; bytes: Uint8Array; txId: number }): void {
    if (f.ttl <= 1) {
      this.emit(r.id, "drop", "frame", reason("RT_TTL_EXPIRED", { src: f.src, ttl: f.ttl }), at);
      this.icmpError(r, inIface, packet, f, ICMP_TYPE.timeExceeded, 0, reason("ICMP_TIME_EXCEEDED_SENT", { dst: f.src, target: f.dst }));
      return;
    }
    const choice = lookupRoute(r.routes, f.dst);
    if (!choice) {
      this.emit(r.id, "drop", "frame", reason("RT_NO_ROUTE", { dst: f.dst }), at);
      this.icmpError(r, inIface, packet, f, ICMP_TYPE.destUnreachable, 0, reason("ICMP_UNREACHABLE_SENT", { dst: f.src, target: f.dst }));
      return;
    }
    const { route, candidates } = choice;
    const why = candidates.length > 1
      ? reason("RT_LPM_CHOSEN", { dst: f.dst, prefix: route.prefix, candidates: candidates.map((c) => c.prefix) })
      : reason("RT_ROUTE_FOUND", { dst: f.dst, prefix: route.prefix, iface: route.iface });
    this.emit(r.id, "in", "frame", why, at);
    const ihlBytes = (f.ihl ?? 5) * 4;
    const forwarded = encodeIpv4({ ...f, ttl: f.ttl - 1, checksum: undefined }, packet.subarray(ihlBytes, f.totalLength))!;
    this.resolveAndSend(r, route.iface, route.nextHop ?? f.dst, forwarded,
      reason("RT_FORWARD", { iface: route.iface, ttl_before: f.ttl, ttl_after: f.ttl - 1 }), TIMING.proc);
  }

  /** ICMP-ошибка отправителю (RFC 792): заголовок исходного пакета + 8 байт данных. Не в ответ на ICMP-ошибку. */
  private icmpError(r: DeviceModel, inIface: IfaceModel, packet: Uint8Array, f: Ipv4Fields, type: number, code: number, why: Reason): void {
    if (!inIface.ip) return;
    if (f.protocol === IP_PROTO.icmp) {
      const innerType = packet[(f.ihl ?? 5) * 4];
      if (innerType !== ICMP_TYPE.echoRequest && innerType !== ICMP_TYPE.echoReply) return;
    }
    const quote = packet.subarray(0, Math.min(f.totalLength ?? packet.length, (f.ihl ?? 5) * 4 + 8));
    const msg = encodeIcmp({ type, code, rest: 0 }, quote)!;
    this.sendIp(r, { src: inIface.ip, dst: f.src, payload: msg }, why, TIMING.proc);
  }

  // ---------- отправка IP ----------

  /** Отправить свой IP-пакет: выбор маршрута, затем ARP и кадр. */
  private sendIp(dev: DeviceModel, p: { src?: string; dst: string; payload: Uint8Array }, why: Reason, delay: number): void {
    const choice = lookupRoute(dev.routes, p.dst);
    if (!choice) {
      this.emit(dev.id, "internal", "decision", reason("RT_NO_ROUTE", { dst: p.dst }));
      return;
    }
    const { route } = choice;
    const out = this.iface(dev, route.iface);
    if (dev.role === "host") {
      const subnet = out.ip && out.len !== undefined ? networkOf(out.ip, out.len) : route.prefix;
      this.emit(dev.id, "internal", "decision", route.nextHop
        ? reason("ROUTE_VIA_GATEWAY", { dst: p.dst, subnet, gw: route.nextHop })
        : reason("ROUTE_LOCAL_SUBNET", { dst: p.dst, subnet }));
    }
    const packet = encodeIpv4({
      version: 4, dscp: 0, ecn: 0, identification: this.nextIpId(dev.id),
      flags: { reserved: false, df: false, mf: false }, fragmentOffset: 0,
      ttl: DEFAULT_TTL, protocol: IP_PROTO.icmp,
      src: p.src ?? out.ip!, dst: p.dst, options: new Uint8Array(0),
    }, p.payload)!;
    this.resolveAndSend(dev, route.iface, route.nextHop ?? p.dst, packet, why, delay);
  }

  private resolveAndSend(dev: DeviceModel, ifaceId: string, nextHop: string, packet: Uint8Array, why: Reason, delay: number): void {
    const entry = dev.arp.find((r) => r.ip === nextHop);
    const iface = this.iface(dev, ifaceId);
    if (entry) {
      const frame = encodeEthernet({ dst: entry.mac, src: iface.mac, ethertype: ETHERTYPE.ipv4 }, packet)!;
      this.sendLater(dev.id, ifaceId, frame, why, delay);
      return;
    }
    this.emit(dev.id, "internal", "decision", reason("ARP_CACHE_MISS", { ip: nextHop }));
    let byHop = this.pending.get(dev.id);
    if (!byHop) this.pending.set(dev.id, (byHop = new Map()));
    const waiting = byHop.get(nextHop);
    if (waiting) {
      waiting.packets.push({ ip: packet, reason: why });
      return;
    }
    byHop.set(nextHop, { iface: ifaceId, tries: 1, packets: [{ ip: packet, reason: why }] });
    this.sendArpRequest(dev, iface, nextHop, delay);
    this.queue.push(this.now + delay + TIMING.arpRetry, { kind: "arpRetry", device: dev.id, ip: nextHop });
  }

  private sendArpRequest(dev: DeviceModel, iface: IfaceModel, target: string, delay: number): void {
    const req = encodeArp(arpFields(ARP_OP.request, iface.mac, iface.ip ?? "0.0.0.0", ZERO_MAC, target))!;
    const frame = encodeEthernet({ dst: BROADCAST, src: iface.mac, ethertype: ETHERTYPE.arp }, req)!;
    this.sendLater(dev.id, iface.id, frame, reason("ARP_REQUEST_SENT", { target_ip: target, sender_ip: iface.ip ?? "0.0.0.0" }), delay);
  }

  private arpRetry(device: string, ip: string): void {
    const dev = this.dev(device);
    const waiting = this.pending.get(device)?.get(ip);
    if (!waiting) return; // ответ уже пришёл
    if (waiting.tries >= TIMING.arpTries) {
      this.pending.get(device)!.delete(ip);
      this.emit(device, "internal", "decision", reason("ARP_NO_REPLY", { ip, tries: waiting.tries }));
      return;
    }
    waiting.tries++;
    this.sendArpRequest(dev, this.iface(dev, waiting.iface), ip, 0);
    this.queue.push(this.now + TIMING.arpRetry, { kind: "arpRetry", device, ip });
  }

  private flushPending(dev: DeviceModel, ip: string): void {
    const waiting = this.pending.get(dev.id)?.get(ip);
    const entry = dev.arp.find((r) => r.ip === ip);
    if (!waiting || !entry) return;
    this.pending.get(dev.id)!.delete(ip);
    const iface = this.iface(dev, waiting.iface);
    for (const p of waiting.packets) {
      const frame = encodeEthernet({ dst: entry.mac, src: iface.mac, ethertype: ETHERTYPE.ipv4 }, p.ip)!;
      this.sendLater(dev.id, waiting.iface, frame, p.reason, TIMING.proc);
    }
  }

  // ---------- ping ----------

  private pings: PingState[] = [];

  private startPing(action: ScenarioAction): void {
    const dev = this.dev(action.device);
    const count = action.args.count ?? 1;
    const id = (this.icmpIds.get(dev.id) ?? 0) + 1;
    this.icmpIds.set(dev.id, id);
    const ping: PingState = {
      device: dev.id, dst: action.args.dst, id, count, sent: 0, received: 0,
      sentAt: new Map(), settled: new Set(), done: false,
    };
    this.pings.push(ping);
    this.emit(dev.id, "internal", "action", reason("PING_START", { device: dev.name, dst: ping.dst, count }));
    for (let seq = 1; seq <= count; seq++) {
      this.queue.push(this.now + (seq - 1) * TIMING.pingInterval, { kind: "echo", ping, seq });
    }
  }

  private sendEcho(ping: PingState, seq: number): void {
    const dev = this.dev(ping.device);
    ping.sent++;
    ping.sentAt.set(seq, this.now);
    this.queue.push(this.now + TIMING.pingTimeout, { kind: "pingTimeout", ping, seq });
    const choice = lookupRoute(dev.routes, ping.dst);
    const src = choice ? this.iface(dev, choice.route.iface).ip : undefined;
    const msg = encodeIcmp(icmpEcho(8, ping.id, seq), PING_PAYLOAD)!;
    this.sendIp(dev, { dst: ping.dst, payload: msg },
      reason("ICMP_ECHO_REQUEST_SENT", { src: src ?? "0.0.0.0", dst: ping.dst, id: ping.id, seq }), 0);
  }

  private pingTimeout(ping: PingState, seq: number): void {
    if (ping.settled.has(seq)) return;
    this.emit(ping.device, "internal", "decision", reason("PING_TIMEOUT", { dst: ping.dst, seq }));
    this.settle(ping, seq);
  }

  private settle(ping: PingState, seq: number): void {
    ping.settled.add(seq);
    if (!ping.done && ping.settled.size === ping.count) {
      ping.done = true;
      this.emit(ping.device, "internal", "action", reason("PING_DONE", { sent: ping.sent, received: ping.received }));
    }
  }
}
