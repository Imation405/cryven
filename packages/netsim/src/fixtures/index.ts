// Фикстуры: готовые данные в формате контракта. trace.json и initial-state.json —
// золотая трасса simulate() на topology.json + scenario.json (сверяет test/golden.test.ts).

import type { Result, Scenario, Simulation, Topology } from "../types";
import { parseNetworkState, parseTrace } from "../trace-json";
import { simulationFromTrace } from "../state";
import pingTopology from "./ping-via-router/topology.json";
import pingScenario from "./ping-via-router/scenario.json";
import pingInitial from "./ping-via-router/initial-state.json";
import pingTrace from "./ping-via-router/trace.json";

export interface Fixture {
  topology: Topology;
  scenario: Scenario;
  simulation: Simulation;
}

function build(topologyJson: unknown, scenarioJson: unknown, initialJson: unknown, traceJson: unknown): Result<Fixture> {
  const topology = topologyJson as Topology;
  const scenario = scenarioJson as Scenario;
  const initial = parseNetworkState(initialJson);
  if (!initial.ok) return initial;
  const events = parseTrace(traceJson);
  if (!events.ok) return events;
  return {
    ok: true,
    value: { topology, scenario, simulation: simulationFromTrace(topology, initial.value, events.value) },
  };
}

/** PC1 — SW1 — R1 — PC2: один ping из 10.0.1.0/24 в 10.0.2.0/24 через маршрутизатор. */
export function pingViaRouter(): Result<Fixture> {
  return build(pingTopology, pingScenario, pingInitial, pingTrace);
}
