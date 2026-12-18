// Сериализация трассы в JSON по формату 6.3 ТЗ: snake_case, байты — hex.
// Используется для золотых трасс, фикстур и передачи трассы между потоками.

import { bytesToHex, hexToBytes } from "./hex";
import type {
  ArpRow,
  DeviceState,
  NetworkState,
  EventDir,
  EventKind,
  MacRow,
  Reason,
  ReasonParam,
  Result,
  RouteRow,
  TableChange,
  TableOp,
  TraceEvent,
} from "./types";

const DIRS: readonly EventDir[] = ["in", "out", "drop", "internal"];
const KINDS: readonly EventKind[] = ["frame", "decision", "action"];
const OPS: readonly TableOp[] = ["add", "del", "update"];
const ROUTE_SOURCES = ["C", "L", "S"] as const;

// ---------- в JSON ----------

function rowToJson(change: TableChange): Record<string, unknown> {
  if (change.table !== "route") return { ...change.row };
  const { nextHop, ...rest } = change.row;
  return nextHop === undefined ? rest : { ...rest, next_hop: nextHop };
}

function eventToJson(e: TraceEvent): Record<string, unknown> {
  const out: Record<string, unknown> = {
    seq: e.seq,
    t_us: e.tUs,
    device: e.device,
  };
  if (e.iface !== undefined) out.iface = e.iface;
  out.dir = e.dir;
  out.kind = e.kind;
  if (e.bytes !== undefined) out.bytes = bytesToHex(e.bytes);
  if (e.txId !== undefined) out.tx_id = e.txId;
  out.reason = { code: e.reason.code, params: e.reason.params };
  if (e.tableChanges !== undefined) {
    out.table_changes = e.tableChanges.map((c) => ({
      table: c.table,
      op: c.op,
      row: rowToJson(c),
    }));
  }
  return out;
}

export function traceToJson(events: readonly TraceEvent[]): string {
  return JSON.stringify(events.map(eventToJson), null, 2) + "\n";
}

/** Состояние таблиц в JSON (формат initial-state.json фикстур); обратная операция — parseNetworkState. */
export function networkStateToJson(state: NetworkState): string {
  const devices: Record<string, Record<string, unknown>> = {};
  for (const [id, d] of Object.entries(state.devices)) {
    const out: Record<string, unknown> = {};
    if (d.mac) out.mac = d.mac.map((row) => ({ ...row }));
    if (d.arp) out.arp = d.arp.map((row) => ({ ...row }));
    if (d.routes) out.routes = d.routes.map((row) => rowToJson({ table: "route", op: "add", row }));
    devices[id] = out;
  }
  return JSON.stringify({ devices }, null, 2) + "\n";
}

// ---------- из JSON ----------

type Obj = Record<string, unknown>;

class ParseError extends Error {}

function fail(path: string, msg: string): never {
  throw new ParseError(`${path}: ${msg}`);
}

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function obj(v: unknown, path: string): Obj {
  if (!isObj(v)) fail(path, "ожидается объект");
  return v;
}

function str(o: Obj, key: string, path: string): string {
  const v = o[key];
  if (typeof v !== "string") fail(`${path}.${key}`, "ожидается строка");
  return v;
}

function optStr(o: Obj, key: string, path: string): string | undefined {
  return o[key] === undefined ? undefined : str(o, key, path);
}

function int(o: Obj, key: string, path: string): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
    fail(`${path}.${key}`, "ожидается целое число ≥ 0");
  }
  return v;
}

function oneOf<T extends string>(o: Obj, key: string, allowed: readonly T[], path: string): T {
  const v = str(o, key, path);
  if (!(allowed as readonly string[]).includes(v)) {
    fail(`${path}.${key}`, `ожидается одно из: ${allowed.join(", ")}`);
  }
  return v as T;
}

function parseParam(v: unknown, path: string): ReasonParam {
  if (typeof v === "string" || typeof v === "number") return v;
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v as string[];
  fail(path, "параметр причины: строка, число или массив строк");
}

function parseReason(v: unknown, path: string): Reason {
  const o = obj(v, path);
  const params = obj(o.params ?? {}, `${path}.params`);
  const out: Record<string, ReasonParam> = {};
  for (const [k, p] of Object.entries(params)) out[k] = parseParam(p, `${path}.params.${k}`);
  return { code: str(o, "code", path), params: out };
}

function parseRow(table: TableChange["table"], v: unknown, path: string): MacRow | ArpRow | RouteRow {
  const o = obj(v, path);
  switch (table) {
    case "mac":
      return { vlan: int(o, "vlan", path), mac: str(o, "mac", path), port: str(o, "port", path) };
    case "arp":
      return { ip: str(o, "ip", path), mac: str(o, "mac", path), iface: str(o, "iface", path) };
    case "route": {
      const row: RouteRow = {
        prefix: str(o, "prefix", path),
        iface: str(o, "iface", path),
        source: oneOf(o, "source", ROUTE_SOURCES, path),
        ad: int(o, "ad", path),
        metric: int(o, "metric", path),
      };
      const nextHop = optStr(o, "next_hop", path);
      return nextHop === undefined ? row : { ...row, nextHop };
    }
  }
}

function parseChange(v: unknown, path: string): TableChange {
  const o = obj(v, path);
  const table = oneOf(o, "table", ["mac", "arp", "route"] as const, path);
  const op = oneOf(o, "op", OPS, path);
  const row = parseRow(table, o.row, `${path}.row`);
  return { table, op, row } as TableChange;
}

function parseEvent(v: unknown, index: number): TraceEvent {
  const path = `[${index}]`;
  const o = obj(v, path);
  const seq = int(o, "seq", path);
  if (seq !== index) fail(`${path}.seq`, `ожидается ${index} (события идут подряд с 0)`);
  const e: TraceEvent = {
    seq,
    tUs: int(o, "t_us", path),
    device: str(o, "device", path),
    dir: oneOf(o, "dir", DIRS, path),
    kind: oneOf(o, "kind", KINDS, path),
    reason: parseReason(o.reason, `${path}.reason`),
  };
  const iface = optStr(o, "iface", path);
  if (iface !== undefined) e.iface = iface;
  if (o.bytes !== undefined) {
    const bytes = hexToBytes(str(o, "bytes", path));
    if (bytes === null) fail(`${path}.bytes`, "неверная hex-строка");
    e.bytes = bytes;
  }
  if (o.tx_id !== undefined) e.txId = int(o, "tx_id", path);
  if (o.table_changes !== undefined) {
    if (!Array.isArray(o.table_changes)) fail(`${path}.table_changes`, "ожидается массив");
    e.tableChanges = o.table_changes.map((c, i) => parseChange(c, `${path}.table_changes[${i}]`));
  }
  if (e.kind === "frame" && (e.bytes === undefined || e.iface === undefined)) {
    fail(path, "у события kind=frame должны быть bytes и iface");
  }
  return e;
}

/** Разбор уже распарсенного JSON (например, импортированного файла). */
export function parseTrace(data: unknown): Result<TraceEvent[]> {
  try {
    if (!Array.isArray(data)) fail("trace", "ожидается массив событий");
    const events = data.map(parseEvent);
    for (let i = 1; i < events.length; i++) {
      if (events[i]!.tUs < events[i - 1]!.tUs) fail(`[${i}].t_us`, "время не должно убывать");
    }
    return { ok: true, value: events };
  } catch (err) {
    if (err instanceof ParseError) return { ok: false, error: err.message };
    throw err;
  }
}

/**
 * Состояние таблиц в JSON: {"devices": {"r1": {"mac": [...], "arp": [...], "routes": [...]}}}.
 * Строки — в формате table_changes.row (у маршрутов next_hop).
 */
export function parseNetworkState(data: unknown): Result<NetworkState> {
  try {
    const root = obj(data, "state");
    const devices = obj(root.devices, "state.devices");
    const out: Record<string, DeviceState> = {};
    for (const [id, dv] of Object.entries(devices)) {
      const path = `state.devices.${id}`;
      const d = obj(dv, path);
      const list = (key: string, table: TableChange["table"]) => {
        if (d[key] === undefined) return undefined;
        if (!Array.isArray(d[key])) fail(`${path}.${key}`, "ожидается массив");
        return (d[key] as unknown[]).map((r, i) => parseRow(table, r, `${path}.${key}[${i}]`));
      };
      const st: { mac?: MacRow[]; arp?: ArpRow[]; routes?: RouteRow[] } = {};
      const mac = list("mac", "mac");
      const arp = list("arp", "arp");
      const routes = list("routes", "route");
      if (mac) st.mac = mac as MacRow[];
      if (arp) st.arp = arp as ArpRow[];
      if (routes) st.routes = routes as RouteRow[];
      out[id] = st;
    }
    return { ok: true, value: { devices: out } };
  } catch (err) {
    if (err instanceof ParseError) return { ok: false, error: err.message };
    throw err;
  }
}

export function traceFromJson(json: string): Result<TraceEvent[]> {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, error: "некорректный JSON" };
  }
  return parseTrace(data);
}
