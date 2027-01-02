import { simulate, type Result, type Scenario, type Topology } from "@cryven/netsim";
import topology from "../../../../content/scenarios/ping-via-router/topology.json";
import scenario from "../../../../content/scenarios/ping-via-router/scenario.json";
import { buildPlan, type Plan } from "./plan";

// Данные content/ проверяются content:check. Рассчитываем трассу один раз
// при открытии сценария; при перемотке используем stateAt того же прогона.
export function pingPlan(input: Scenario = scenario as Scenario): Result<Plan> {
  const run = simulate(topology as Topology, input);
  return run.ok ? { ok: true, value: buildPlan(run.value) } : run;
}
