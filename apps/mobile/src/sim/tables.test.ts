import { fixtures, type DeviceState, type TableChange } from "@cryven/netsim";
import { describe, expect, it } from "vitest";
import { buildPlan } from "./plan";
import { deviceTables, devicesWithTables } from "./tables";

const fx = fixtures.pingViaRouter();
if (!fx.ok) throw new Error(fx.error);
const plan = buildPlan(fx.value.simulation);
const index = (seq: number) => plan.events.findIndex((e) => e.seq === seq);

describe("deviceTables на фикстуре", () => {
  it("SW1 до обучения — пустая MAC-таблица; на шаге обучения строка отмечена как новая", () => {
    expect(deviceTables(plan.stateAt(-1).devices.sw1, [])).toEqual([{ kind: "mac", rows: [] }]);
    const i = index(4);
    expect(deviceTables(plan.stateAt(i).devices.sw1, plan.events[i]!.changes)).toEqual([
      { kind: "mac", rows: [{ key: "1|00:50:79:66:68:01", cells: ["1", "00:50:79:66:68:01", "Gi0/1"], mark: "added" }] },
    ]);
  });

  it("на следующем шаге та же строка уже без отметки, добавленная — отмечена", () => {
    const i = index(8);
    const [mac] = deviceTables(plan.stateAt(i).devices.sw1, plan.events[i]!.changes);
    expect(mac!.rows.map((r) => [r.cells[1], r.mark])).toEqual([["00:50:79:66:68:01", null], ["02:00:00:00:10:01", "added"]]);
  });

  it("у маршрутизатора — ARP и маршруты; маршрут без шлюза — «—», со шлюзом — его адрес", () => {
    const tables = deviceTables(plan.stateAt(-1).devices.r1, []);
    expect(tables.map((t) => t.kind)).toEqual(["arp", "route"]);
    const pc1 = deviceTables(plan.stateAt(-1).devices.pc1, []).find((t) => t.kind === "route")!;
    expect(pc1.rows.map((r) => r.cells)).toEqual([["C", "10.0.1.0/24", "—", "eth0", "0/0"], ["S", "0.0.0.0/0", "10.0.1.1", "eth0", "1/0"]]);
  });

  it("каждое изменение таблиц в фикстуре видно отметкой на своём шаге", () => {
    for (const [i, e] of plan.events.entries()) {
      const marked = deviceTables(plan.stateAt(i).devices[e.deviceId], e.changes).flatMap((t) => t.rows.filter((r) => r.mark));
      expect(marked, `seq ${e.seq}`).toHaveLength(e.changes.length);
    }
  });

  it("неизвестное устройство — нет таблиц", () => {
    expect(deviceTables(undefined, [])).toEqual([]);
  });
});

describe("deviceTables — изменение и удаление", () => {
  const arp = (ip: string, mac: string) => ({ ip, mac, iface: "eth0" });
  const state: DeviceState = { arp: [arp("10.0.0.1", "02:00:00:00:00:02"), arp("10.0.0.9", "02:00:00:00:00:09")] };

  it("update отмечает строку по ключу (IP), del добавляет удалённую строку в конец", () => {
    const changes: TableChange[] = [
      { table: "arp", op: "update", row: arp("10.0.0.1", "02:00:00:00:00:02") },
      { table: "arp", op: "del", row: arp("10.0.0.5", "02:00:00:00:00:05") },
      { table: "mac", op: "add", row: { vlan: 1, mac: "02:00:00:00:00:02", port: "Gi0/1" } },
    ];
    const [table] = deviceTables(state, changes);
    expect(table!.rows.map((r) => [r.key, r.mark])).toEqual([
      ["10.0.0.1", "updated"],
      ["10.0.0.9", null],
      ["del:10.0.0.5", "deleted"],
    ]);
  });

  it("изменение другой таблицы не попадает в эту (и удалённая строка тоже)", () => {
    const tables = deviceTables({ ...state, mac: [] }, [{ table: "mac", op: "del", row: { vlan: 1, mac: "02:00:00:00:00:02", port: "Gi0/1" } }]);
    expect(tables.find((t) => t.kind === "arp")!.rows.map((r) => r.mark)).toEqual([null, null]);
    expect(tables.find((t) => t.kind === "mac")!.rows.map((r) => r.mark)).toEqual(["deleted"]);
  });

  it("маршруты с одним префиксом, но разным источником — разные строки", () => {
    const route = (source: "C" | "S") => ({ prefix: "10.0.0.0/24", iface: "eth0", source, ad: source === "C" ? 0 : 1, metric: 0 });
    const [table] = deviceTables({ routes: [route("C"), route("S")] }, [{ table: "route", op: "add", row: route("S") }]);
    expect(table!.rows.map((r) => r.mark)).toEqual([null, "added"]);
  });
});

describe("devicesWithTables", () => {
  it("в порядке списка; без таблиц и неизвестные — не попадают; хватает таблицы в любом из состояний", () => {
    const order = ["pc1", "sw1", "r1", "pc2", "ghost"];
    expect(devicesWithTables(order, plan.stateAt(-1), plan.stateAt(plan.events.length - 1))).toEqual(["pc1", "sw1", "r1", "pc2"]);
    expect(devicesWithTables(["a", "b"], { devices: { a: {} } }, { devices: { b: { arp: [] } } })).toEqual(["b"]);
  });
});
