// B0.6: таблицы устройств (MAC, ARP, маршруты) в момент события — с отметкой строк, которые это
// событие добавило, изменило или удалило. Данные — stateAt и tableChanges из netsim.
import type { ArpRow, DeviceState, MacRow, NetworkState, RouteRow, TableChange } from "@cryven/netsim";

export type TableKind = "mac" | "arp" | "route";
export type RowMark = "added" | "updated" | "deleted" | null;

export interface TableRowView {
  key: string;
  cells: string[];
  mark: RowMark;
}

export interface TableView {
  kind: TableKind;
  rows: TableRowView[];
}

type AnyRow = MacRow | ArpRow | RouteRow;

/** Что считается «той же строкой»: MAC — VLAN и адрес, ARP — IP, маршрут — префикс и источник. */
function rowKey(kind: TableKind, row: AnyRow): string {
  switch (kind) {
    case "mac": {
      const r = row as MacRow;
      return `${r.vlan}|${r.mac}`;
    }
    case "arp":
      return (row as ArpRow).ip;
    case "route": {
      const r = row as RouteRow;
      return `${r.prefix}|${r.source}`;
    }
  }
}

/** Ячейки строки в порядке колонок таблицы; у маршрута без шлюза — «—». */
function rowCells(kind: TableKind, row: AnyRow): string[] {
  switch (kind) {
    case "mac": {
      const r = row as MacRow;
      return [String(r.vlan), r.mac, r.port];
    }
    case "arp": {
      const r = row as ArpRow;
      return [r.ip, r.mac, r.iface];
    }
    case "route": {
      const r = row as RouteRow;
      return [r.source, r.prefix, r.nextHop ?? "—", r.iface, `${r.ad}/${r.metric}`];
    }
  }
}

const ORDER: readonly { kind: TableKind; field: keyof DeviceState }[] = [
  { kind: "mac", field: "mac" },
  { kind: "arp", field: "arp" },
  { kind: "route", field: "routes" },
];

/** Таблицы устройства (только те, что у него есть) с отметками изменений этого события; удалённые — в конце. */
export function deviceTables(state: DeviceState | undefined, changes: readonly TableChange[]): TableView[] {
  if (!state) return [];
  return ORDER.filter(({ field }) => state[field] !== undefined).map(({ kind, field }) => {
    const mine = changes.filter((c) => c.table === kind);
    const marks = new Map<string, RowMark>();
    for (const c of mine) if (c.op !== "del") marks.set(rowKey(kind, c.row), c.op === "add" ? "added" : "updated");
    const rows: TableRowView[] = (state[field] as readonly AnyRow[]).map((r) => {
      const key = rowKey(kind, r);
      return { key, cells: rowCells(kind, r), mark: marks.get(key) ?? null };
    });
    for (const c of mine) {
      if (c.op === "del") rows.push({ key: `del:${rowKey(kind, c.row)}`, cells: rowCells(kind, c.row), mark: "deleted" });
    }
    return { kind, rows };
  });
}

/** Устройства, у которых есть хоть одна таблица в начале или в конце, — в порядке списка устройств. */
export function devicesWithTables(order: readonly string[], ...states: NetworkState[]): string[] {
  return order.filter((id) => states.some((s) => {
    const d = s.devices[id];
    return d !== undefined && (d.mac !== undefined || d.arp !== undefined || d.routes !== undefined);
  }));
}
