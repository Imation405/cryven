// Золотые трассы (A0.6): simulate() на сценарии фикстуры даёт ровно сохранённые JSON-файлы.
// Любое изменение поведения движка видно в diff фикстур. Осознанно обновить:
//   UPDATE_GOLDEN=1 npx vitest run packages/netsim/test/golden.test.ts

import { readFileSync, writeFileSync } from "node:fs";
import { env } from "node:process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { networkStateToJson, simulate, traceToJson, type Scenario, type Topology } from "../src/index";

const GOLDEN = ["ping-via-router"];
const update = env.UPDATE_GOLDEN === "1";
const fixturesDir = fileURLToPath(import.meta.url).replace(/test\/golden\.test\.ts$/, "src/fixtures/");

describe.each(GOLDEN)("золотая трасса %s", (name) => {
  const dir = `${fixturesDir}${name}/`;
  const read = (file: string) => readFileSync(dir + file, "utf8");
  const topology = JSON.parse(read("topology.json")) as Topology;
  const scenario = JSON.parse(read("scenario.json")) as Scenario;
  const sim = simulate(topology, scenario);
  if (!sim.ok) throw new Error(sim.error);
  const files = {
    "trace.json": traceToJson(sim.value.events),
    "initial-state.json": networkStateToJson(sim.value.stateAt(-1)),
  };

  for (const [file, actual] of Object.entries(files)) {
    it(file, () => {
      if (update) writeFileSync(dir + file, actual);
      expect(actual).toBe(read(file));
    });
  }
});
