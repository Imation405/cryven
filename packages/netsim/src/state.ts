// Состояние таблиц по ходу трассы. Строится один раз накоплением tableChanges;
// неизменившиеся устройства и таблицы переиспользуются (общие ссылки), поэтому
// хранение состояния после каждого события дёшево даже для 5 000 событий.

import type {
  ArpRow,
  DeviceState,
  MacRow,
  NetworkState,
  RouteRow,
  Simulation,
  TableChange,
  Topology,
  TraceEvent,
} from "./types";

function sameKey(change: TableChange, row: MacRow | ArpRow | RouteRow): boolean {
  switch (change.table) {
    case "mac": {
      const r = row as MacRow;
      return r.vlan === change.row.vlan && r.mac === change.row.mac;
    }
    case "arp":
      return (row as ArpRow).ip === change.row.ip;
    case "route": {
      const r = row as RouteRow;
      return r.prefix === change.row.prefix && r.source === change.row.source;
    }
  }
}

function applyToList<R extends MacRow | ArpRow | RouteRow>(
  list: readonly R[] | undefined,
  change: TableChange,
): R[] {
  const rows = (list ?? []).filter((r) => !sameKey(change, r));
  if (change.op !== "del") rows.push(change.row as R);
  return rows;
}

const FIELD = { mac: "mac", arp: "arp", route: "routes" } as const;

export function applyChanges(
  state: NetworkState,
  device: string,
  changes: readonly TableChange[],
): NetworkState {
  if (changes.length === 0) return state;
  let dev: DeviceState = state.devices[device] ?? {};
  for (const c of changes) {
    const field = FIELD[c.table];
    const list = dev[field] as readonly (MacRow | ArpRow | RouteRow)[] | undefined;
    dev = { ...dev, [field]: applyToList(list, c) };
  }
  return { devices: { ...state.devices, [device]: dev } };
}

/** Simulation из готовой трассы (фикстура, золотая трасса или результат simulate). */
export function simulationFromTrace(
  topology: Topology,
  initial: NetworkState,
  events: readonly TraceEvent[],
): Simulation {
  const states: NetworkState[] = [];
  let cur = initial;
  for (const e of events) {
    if (e.tableChanges) cur = applyChanges(cur, e.device, e.tableChanges);
    states.push(cur);
  }
  return {
    topology,
    events,
    stateAt(seq: number): NetworkState {
      if (seq < 0) return initial;
      return states[Math.min(seq, states.length - 1)] ?? initial;
    },
  };
}
