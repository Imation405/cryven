import { describe, expect, it } from "vitest";
import { fixtures, NETSIM_I18N_RU } from "@cryven/netsim";
import { formatReason } from "./reason";
import { addressesFromScenario } from "./addresses";
import { describeFrame, lastFrameSeq, transmissionsOf } from "./transmissions";

const fx = fixtures.pingViaRouter();
if (!fx.ok) throw new Error(fx.error);
const { simulation, scenario, topology } = fx.value;
const events = simulation.events;

describe("formatReason", () => {
  it("подставляет параметры, массивы через запятую", () => {
    const dict = { "reason.X": "VLAN {vlan}, порты {out}, {missing}" };
    expect(formatReason({ code: "X", params: { vlan: 10, out: ["Gi0/2", "Gi0/3"] } }, dict)).toBe(
      "VLAN 10, порты Gi0/2, Gi0/3, {missing}",
    );
  });

  it("неизвестный код — сам код", () => {
    expect(formatReason({ code: "NOPE", params: {} }, {})).toBe("NOPE");
  });

  it("все события фикстуры дают текст без незаполненных {параметров}", () => {
    for (const e of events) expect(formatReason(e.reason, NETSIM_I18N_RU)).not.toMatch(/\{\w+\}/);
  });
});

describe("addressesFromScenario", () => {
  const first = (d: string) => topology.devices.find((x) => x.id === d)?.ifaces[0]?.id;

  it("хосты и интерфейсы маршрутизатора из CLI", () => {
    expect(addressesFromScenario(scenario, first)).toEqual({
      pc1: { eth0: "10.0.1.10/24" },
      pc2: { eth0: "10.0.2.20/24" },
      r1: { "Gi0/0": "10.0.1.1/24", "Gi0/1": "10.0.2.1/24" },
    });
  });

  it("маска не по порядку — адрес без префикса", () => {
    const s = { configs: { r: { cli: ["interface G0", " ip address 1.1.1.1 255.0.255.0"] } }, actions: [] };
    expect(addressesFromScenario(s, () => undefined)).toEqual({ r: { G0: "1.1.1.1" } });
  });
});

describe("transmissionsOf", () => {
  const tx = transmissionsOf(events);

  it("каждая передача — пара out → in по порядку", () => {
    expect(tx.length).toBe(12);
    for (const t of tx) expect(t.inSeq).toBeGreaterThan(t.outSeq);
    expect(tx.map((t) => t.outSeq)).toEqual([...tx.map((t) => t.outSeq)].sort((a, b) => a - b));
  });

  it("подписи кадров", () => {
    expect(tx[0]!.label).toBe("ARP: кто 10.0.1.1?");
    expect(tx[0]!.protocol).toBe("arp");
    expect(tx[2]!.label).toBe("ARP: 10.0.1.1 — это 02:00:00:00:10:01");
    expect(tx.find((t) => t.protocol === "icmp")!.label).toBe("ICMP Echo Request, TTL 64");
  });

  it("битые байты — other", () => {
    expect(describeFrame(new Uint8Array(3)).protocol).toBe("other");
  });

  it("lastFrameSeq ищет кадр назад от шага", () => {
    expect(lastFrameSeq(events, 2)).toBeUndefined();
    expect(lastFrameSeq(events, 3)).toBe(3);
    expect(lastFrameSeq(events, events.length - 1)).toBe(events.length - 2);
  });
});
