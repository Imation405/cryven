// Целостность фикстуры ping-via-router. Проверки байтов здесь намеренно
// независимы от кодеков netsim (их ещё нет): контрольные суммы считаются вручную.

import { describe, expect, it } from "vitest";
import { NETSIM_I18N_RU, REASON_CODES, fixtures, type TraceEvent } from "../src/index";

const fx = fixtures.pingViaRouter();
if (!fx.ok) throw new Error(fx.error);
const { topology, simulation } = fx.value;
const events = simulation.events;
const frames = events.filter((e): e is TraceEvent & { bytes: Uint8Array; iface: string } => e.kind === "frame");

function checksum(b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < b.length; i += 2) sum += (b[i]! << 8) + (b[i + 1] ?? 0);
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return sum; // для корректных данных с полем суммы = 0xffff
}

const u16 = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!;
const macAt = (b: Uint8Array, o: number) =>
  Array.from(b.slice(o, o + 6), (x) => x.toString(16).padStart(2, "0")).join(":");

describe("фикстура ping-via-router", () => {
  it("загружается", () => {
    expect(events.length).toBeGreaterThan(20);
    expect(events[0]!.reason.code).toBe("PING_START");
    expect(events.at(-1)!.reason.code).toBe("PING_DONE");
  });

  it("устройства и интерфейсы событий есть в топологии", () => {
    for (const e of events) {
      const dev = topology.devices.find((d) => d.id === e.device);
      expect(dev, `seq ${e.seq}`).toBeDefined();
      if (e.iface) expect(dev!.ifaces.map((i) => i.id), `seq ${e.seq}`).toContain(e.iface);
    }
  });

  it("каждая передача по линку: ровно один out и один in, по существующему линку, те же байты", () => {
    const byTx = new Map<number, TraceEvent[]>();
    for (const e of frames) {
      expect(e.txId, `seq ${e.seq}`).toBeDefined();
      byTx.set(e.txId!, [...(byTx.get(e.txId!) ?? []), e]);
    }
    for (const [tx, pair] of byTx) {
      const out = pair.find((e) => e.dir === "out");
      const inn = pair.find((e) => e.dir === "in");
      expect(pair, `tx ${tx}`).toHaveLength(2);
      expect(out && inn, `tx ${tx}`).toBeTruthy();
      expect(inn!.tUs).toBeGreaterThan(out!.tUs);
      expect(inn!.bytes).toEqual(out!.bytes);
      const linked = topology.links.some(
        (l) =>
          (l.a[0] === out!.device && l.a[1] === out!.iface && l.b[0] === inn!.device && l.b[1] === inn!.iface) ||
          (l.b[0] === out!.device && l.b[1] === out!.iface && l.a[0] === inn!.device && l.a[1] === inn!.iface),
      );
      expect(linked, `tx ${tx}: нет линка ${out!.device}/${out!.iface} — ${inn!.device}/${inn!.iface}`).toBe(true);
    }
  });

  it("кадры корректны: длины, контрольные суммы IPv4 и ICMP", () => {
    for (const e of frames) {
      const b = e.bytes;
      const type = u16(b, 12);
      if (type === 0x0806) {
        expect(b.length, `seq ${e.seq}`).toBe(14 + 28);
        expect(u16(b, 14)).toBe(1); // Ethernet
        expect(u16(b, 16)).toBe(0x0800); // IPv4
      } else {
        expect(type, `seq ${e.seq}`).toBe(0x0800);
        const ip = b.slice(14);
        expect(ip[0]).toBe(0x45);
        expect(u16(ip, 2)).toBe(ip.length);
        expect(checksum(ip.slice(0, 20)), `IPv4 checksum, seq ${e.seq}`).toBe(0xffff);
        expect(ip[9]).toBe(1); // ICMP
        expect(checksum(ip.slice(20)), `ICMP checksum, seq ${e.seq}`).toBe(0xffff);
      }
    }
  });

  it("MAC источника совпадает с MAC отправляющего интерфейса", () => {
    for (const e of frames.filter((f) => f.dir === "out")) {
      const iface = topology.devices.find((d) => d.id === e.device)!.ifaces.find((i) => i.id === e.iface)!;
      if (iface.mac) expect(macAt(e.bytes, 6), `seq ${e.seq}`).toBe(iface.mac);
    }
  });

  it("маршрутизатор уменьшает TTL на 1", () => {
    for (const e of frames.filter((f) => f.reason.code === "RT_FORWARD")) {
      expect(e.bytes[14 + 8]).toBe(e.reason.params.ttl_after);
      expect(e.reason.params.ttl_after).toBe((e.reason.params.ttl_before as number) - 1);
    }
  });

  it("у каждой причины известный код и текст, все параметры шаблона переданы", () => {
    for (const e of events) {
      expect(REASON_CODES as readonly string[]).toContain(e.reason.code);
      const text = NETSIM_I18N_RU[`reason.${e.reason.code}`];
      expect(text, e.reason.code).toBeDefined();
      for (const [, name] of text!.matchAll(/\{(\w+)\}/g)) {
        expect(e.reason.params, `seq ${e.seq}: {${name}}`).toHaveProperty(name!);
      }
    }
  });

  it("у всех кодов причин есть русский текст", () => {
    for (const code of REASON_CODES) expect(NETSIM_I18N_RU).toHaveProperty(`reason.${code}`);
  });

  it("итоговые таблицы: коммутатор выучил 2 MAC, маршрутизатор знает обоих соседей", () => {
    const end = simulation.stateAt(events.length - 1).devices;
    expect(end.sw1!.mac).toHaveLength(2);
    expect(end.r1!.arp!.map((r) => r.ip).sort()).toEqual(["10.0.1.10", "10.0.2.20"]);
    expect(end.pc1!.arp!.map((r) => r.ip)).toEqual(["10.0.1.1"]);
    expect(simulation.stateAt(-1).devices.r1!.routes).toHaveLength(4);
  });
});
