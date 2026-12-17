import { describe, expect, it } from "vitest";
import { simulationFromTrace, type NetworkState, type TraceEvent, type Topology } from "../src/index";

const topo: Topology = { devices: [], links: [] };
const initial: NetworkState = { devices: { sw1: { mac: [] }, r1: { arp: [] } } };

function ev(seq: number, device: string, changes?: TraceEvent["tableChanges"]): TraceEvent {
  const e: TraceEvent = { seq, tUs: seq, device, dir: "internal", kind: "decision", reason: { code: "X", params: {} } };
  if (changes) e.tableChanges = changes;
  return e;
}

describe("stateAt", () => {
  const events = [
    ev(0, "sw1", [{ table: "mac", op: "add", row: { vlan: 1, mac: "aa", port: "Gi0/1" } }]),
    ev(1, "r1"),
    ev(2, "sw1", [{ table: "mac", op: "update", row: { vlan: 1, mac: "aa", port: "Gi0/2" } }]),
    ev(3, "r1", [{ table: "arp", op: "add", row: { ip: "10.0.0.1", mac: "bb", iface: "Gi0/0" } }]),
    ev(4, "sw1", [{ table: "mac", op: "del", row: { vlan: 1, mac: "aa", port: "Gi0/2" } }]),
  ];
  const sim = simulationFromTrace(topo, initial, events);

  it("-1 — начальное состояние", () => {
    expect(sim.stateAt(-1)).toBe(initial);
  });

  it("накапливает add / update / del по ключу", () => {
    expect(sim.stateAt(0).devices.sw1!.mac).toEqual([{ vlan: 1, mac: "aa", port: "Gi0/1" }]);
    expect(sim.stateAt(2).devices.sw1!.mac).toEqual([{ vlan: 1, mac: "aa", port: "Gi0/2" }]);
    expect(sim.stateAt(4).devices.sw1!.mac).toEqual([]);
    expect(sim.stateAt(4).devices.r1!.arp).toHaveLength(1);
  });

  it("событие без изменений не создаёт новое состояние; шаг назад даёт прежнее", () => {
    expect(sim.stateAt(1)).toBe(sim.stateAt(0));
    expect(sim.stateAt(2).devices.r1).toBe(sim.stateAt(0).devices.r1);
    expect(sim.stateAt(0).devices.sw1!.mac).toEqual([{ vlan: 1, mac: "aa", port: "Gi0/1" }]);
  });

  it("начальное состояние не мутируется", () => {
    expect(initial.devices.sw1!.mac).toEqual([]);
  });

  it("seq за концом трассы — последнее состояние", () => {
    expect(sim.stateAt(99)).toBe(sim.stateAt(4));
  });
});
