// Сценарии песочницы. Трассы считает настоящее ядро: simulate(topology, scenario).

import { fixtures, simulate, type Result, type Scenario, type Simulation, type Topology } from "@cryven/netsim";

export interface Loaded {
  topology: Topology;
  scenario: Scenario;
  simulation: Simulation;
}

export interface ScenarioDef {
  id: string;
  title: string;
  input: () => Result<{ topology: Topology; scenario: Scenario }>;
}

/** PC1 — SW1 — R1 — PC2 из фикстуры; сценарий можно поправить. */
function base(change: (s: Scenario) => Scenario = (s) => s): Result<{ topology: Topology; scenario: Scenario }> {
  const fx = fixtures.pingViaRouter();
  if (!fx.ok) return fx;
  return { ok: true, value: { topology: fx.value.topology, scenario: change(structuredClone(fx.value.scenario)) } };
}

const pingFromPc1 = (dst: string, count = 1): Scenario["actions"] => [{ at: 0, device: "pc1", do: "ping", args: { dst, count } }];

const loopTopology: Topology = {
  devices: [
    { id: "pc1", type: "host", name: "PC1", pos: [80, 300], ifaces: [{ id: "eth0", mac: "00:50:79:66:68:01" }] },
    { id: "r1", type: "router", name: "R1", pos: [300, 300], ifaces: [{ id: "Gi0/0", mac: "02:00:00:00:10:01" }, { id: "Gi0/1", mac: "02:00:00:00:10:02" }] },
    { id: "r2", type: "router", name: "R2", pos: [520, 300], ifaces: [{ id: "Gi0/0", mac: "02:00:00:00:20:01" }] },
  ],
  links: [
    { a: ["pc1", "eth0"], b: ["r1", "Gi0/0"] },
    { a: ["r1", "Gi0/1"], b: ["r2", "Gi0/0"] },
  ],
};

const loopScenario: Scenario = {
  configs: {
    pc1: { ip: "10.0.1.10/24", gw: "10.0.1.1" },
    r1: { cli: ["interface Gi0/0", " ip address 10.0.1.1 255.255.255.0", " no shutdown", "interface Gi0/1",
      " ip address 10.0.12.1 255.255.255.0", " no shutdown", "ip route 0.0.0.0 0.0.0.0 10.0.12.2"] },
    r2: { cli: ["interface Gi0/0", " ip address 10.0.12.2 255.255.255.0", " no shutdown", "ip route 0.0.0.0 0.0.0.0 10.0.12.1"] },
  },
  actions: pingFromPc1("10.9.9.9"),
};

export const SCENARIOS: ScenarioDef[] = [
  { id: "ping-via-router", title: "Ping через маршрутизатор", input: () => base() },
  { id: "ping-x3", title: "Ping ×3: ARP только перед первым", input: () => base((s) => ({ ...s, actions: pingFromPc1("10.0.2.20", 3) })) },
  { id: "ping-router", title: "Ping до адреса маршрутизатора", input: () => base((s) => ({ ...s, actions: pingFromPc1("10.0.2.1") })) },
  { id: "arp-no-reply", title: "Хост не существует: ARP без ответа", input: () => base((s) => ({ ...s, actions: pingFromPc1("10.0.1.99") })) },
  { id: "no-route", title: "Нет маршрута: Destination Unreachable", input: () => base((s) => ({ ...s, actions: pingFromPc1("10.9.9.9") })) },
  {
    id: "shutdown",
    title: "Интерфейс шлюза выключен (нет no shutdown)",
    input: () => base((s) => {
      const r1 = s.configs.r1;
      if (r1 && "cli" in r1) r1.cli = r1.cli.filter((line, i) => !(line.trim() === "no shutdown" && i < 3));
      return s;
    }),
  },
  { id: "routing-loop", title: "Петля маршрутизации: TTL истекает", input: () => ({ ok: true, value: { topology: loopTopology, scenario: loopScenario } }) },
];

export function loadScenario(def: ScenarioDef): Result<Loaded> {
  const input = def.input();
  if (!input.ok) return input;
  const sim = simulate(input.value.topology, input.value.scenario);
  if (!sim.ok) return sim;
  return { ok: true, value: { ...input.value, simulation: sim.value } };
}
