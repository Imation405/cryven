import { describe, expect, it } from "vitest";
import { fixtures } from "@cryven/netsim";
import { pingPlan } from "./ping";

const reference = fixtures.pingViaRouter();
if (!reference.ok) throw new Error(reference.error);
const { scenario, simulation } = reference.value;

describe("ping через маршрутизатор на движке netsim", () => {
  it("совпадает с эталоном по событиям, байтам отправки и таблицам при перемотке назад", () => {
    const result = pingPlan();
    if (!result.ok) throw new Error(result.error);
    const plan = result.value;
    expect(plan.events).toHaveLength(simulation.events.length);
    for (const e of [...simulation.events].reverse()) {
      expect(plan.events[e.seq]).toMatchObject({ deviceId: e.device, tUs: e.tUs, reason: e.reason });
      if (e.dir === "out" && e.txId !== undefined) expect(plan.frames.get(e.txId)).toEqual(e.bytes);
      expect(plan.stateAt(e.seq)).toEqual(simulation.stateAt(e.seq));
    }
    expect(plan.stateAt(-1)).toEqual(simulation.stateAt(-1));
  });

  const withCount = (count: number) => pingPlan({
    ...scenario,
    actions: scenario.actions.map((a) => ({ ...a, args: { ...a.args, count } })),
  });

  it("пересчитывает передачи при изменении числа запросов", () => {
    const result = withCount(2);
    if (!result.ok) throw new Error(result.error);
    const replies = result.value.events.filter((e) => e.reason.code === "ICMP_ECHO_REPLY_RECEIVED");
    expect(replies).toHaveLength(2);
    expect(result.value.events.length).toBeGreaterThan(simulation.events.length);
  });

  it("не подменяет ошибку сценария готовой трассой", () => {
    const result = withCount(0);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeTruthy();
  });
});
