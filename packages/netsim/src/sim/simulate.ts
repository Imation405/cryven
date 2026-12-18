// simulate(): модель → прогон движка → Simulation с трассой и stateAt.

import type { Result, Scenario, Simulation, Topology } from "../types";
import { simulationFromTrace } from "../state";
import { Engine, EventLimitError } from "./engine";
import { buildModel, initialState } from "./model";

export interface SimulateOptions {
  /** Зарезервировано: на этапе 0 случайности в симуляции нет. */
  seed?: number;
  /** Защита от зацикливания; превышение — ошибка, а не обрезанная трасса. По умолчанию 5000. */
  maxEvents?: number;
}

export const DEFAULT_MAX_EVENTS = 5000;

export function simulate(topology: Topology, scenario: Scenario, opts: SimulateOptions = {}): Result<Simulation> {
  const maxEvents = opts.maxEvents ?? DEFAULT_MAX_EVENTS;
  if (!Number.isInteger(maxEvents) || maxEvents < 1) return { ok: false, error: "maxEvents должен быть целым ≥ 1" };
  const model = buildModel(topology, scenario);
  if (!model.ok) return model;
  const initial = initialState(model.value);
  const engine = new Engine(model.value, maxEvents);
  try {
    engine.run(scenario);
  } catch (e) {
    if (e instanceof EventLimitError) return { ok: false, error: e.message };
    throw e; // ошибка в самом движке — это баг, его не прячем
  }
  return { ok: true, value: simulationFromTrace(topology, initial, engine.events) };
}
