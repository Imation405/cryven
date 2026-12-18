import { describe, expect, it } from "vitest";
import { networkStateToJson, parseNetworkState, parseTrace, traceFromJson, traceToJson } from "../src/index";
import traceJson from "../src/fixtures/ping-via-router/trace.json";
import initialJson from "../src/fixtures/ping-via-router/initial-state.json";

const minimal = [
  { seq: 0, t_us: 0, device: "pc1", dir: "internal", kind: "action", reason: { code: "PING_START", params: {} } },
  {
    seq: 1, t_us: 5, device: "pc1", iface: "eth0", dir: "out", kind: "frame", bytes: "ffffffffffff",
    tx_id: 1, reason: { code: "ARP_REQUEST_SENT", params: { out: ["a", "b"] } },
  },
];

describe("trace JSON", () => {
  it("round-trip фикстуры: JSON → события → JSON без изменений", () => {
    const parsed = parseTrace(traceJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(JSON.parse(traceToJson(parsed.value))).toEqual(traceJson);
  });

  it("round-trip состояния: initial-state.json → NetworkState → JSON без изменений", () => {
    const parsed = parseNetworkState(initialJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(JSON.parse(networkStateToJson(parsed.value))).toEqual(initialJson);
  });

  it("байты и поля переводятся в camelCase и Uint8Array", () => {
    const r = parseTrace(minimal);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const e = r.value[1]!;
    expect(e.tUs).toBe(5);
    expect(e.txId).toBe(1);
    expect(e.bytes).toEqual(new Uint8Array([255, 255, 255, 255, 255, 255]));
    expect(e.reason.params.out).toEqual(["a", "b"]);
  });

  it("next_hop маршрута ↔ nextHop", () => {
    const data = [{
      seq: 0, t_us: 0, device: "r1", dir: "internal", kind: "decision",
      reason: { code: "RT_ROUTE_FOUND", params: {} },
      table_changes: [{ table: "route", op: "add",
        row: { prefix: "0.0.0.0/0", next_hop: "10.0.0.1", iface: "Gi0/0", source: "S", ad: 1, metric: 0 } }],
    }];
    const r = parseTrace(data);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0]!.tableChanges![0]!.row).toMatchObject({ nextHop: "10.0.0.1" });
    expect(JSON.parse(traceToJson(r.value))).toEqual(data);
  });

  const bad: [string, unknown][] = [
    ["не массив", { seq: 0 }],
    ["seq не по порядку", [{ ...minimal[0], seq: 3 }]],
    ["неверный hex", [minimal[0], { ...minimal[1], bytes: "zz" }]],
    ["нечётный hex", [minimal[0], { ...minimal[1], bytes: "fff" }]],
    ["frame без bytes", [minimal[0], { ...minimal[1], bytes: undefined }]],
    ["неизвестный dir", [{ ...minimal[0], dir: "sideways" }]],
    ["время убывает", [{ ...minimal[0], t_us: 10 }, minimal[1]]],
    ["отрицательное время", [{ ...minimal[0], t_us: -1 }]],
    ["параметр-объект", [{ ...minimal[0], reason: { code: "X", params: { a: { b: 1 } } } }]],
    ["неизвестная таблица", [{ ...minimal[0], table_changes: [{ table: "nat", op: "add", row: {} }] }]],
  ];
  it.each(bad)("ошибка без исключения: %s", (_name, data) => {
    const r = parseTrace(data);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/\S/);
  });

  it("traceFromJson: битый JSON → ok: false", () => {
    expect(traceFromJson("{").ok).toBe(false);
    expect(traceFromJson(JSON.stringify(minimal)).ok).toBe(true);
  });

  it("parseNetworkState проверяет строки таблиц", () => {
    expect(parseNetworkState({ devices: { sw1: { mac: [{ vlan: 1, mac: "x", port: "Gi0/1" }] } } }).ok).toBe(true);
    expect(parseNetworkState({ devices: { sw1: { mac: [{ vlan: "1" }] } } }).ok).toBe(false);
    expect(parseNetworkState([]).ok).toBe(false);
  });
});
