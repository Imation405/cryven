import type { TextKey } from "../i18n";
import type { TableKind, TableView } from "./tables";

/** Минимумы под заголовки при обычном размере текста. */
const COLUMNS: Record<TableKind, readonly { key: TextKey; min: number }[]> = {
  mac: [
    { key: "tables.col.mac.vlan", min: 48 },
    { key: "tables.col.mac.mac", min: 96 },
    { key: "tables.col.mac.port", min: 52 },
  ],
  arp: [
    { key: "tables.col.arp.ip", min: 76 },
    { key: "tables.col.arp.mac", min: 96 },
    { key: "tables.col.arp.iface", min: 100 },
  ],
  route: [
    { key: "tables.col.route.source", min: 36 },
    { key: "tables.col.route.prefix", min: 52 },
    { key: "tables.col.route.nextHop", min: 60 },
    { key: "tables.col.route.iface", min: 100 },
    { key: "tables.col.route.cost", min: 104 },
  ],
};

export const TABLE = { fontSize: 16, side: 12, inset: 4, gap: 8 } as const;

/** Одна сетка для заголовков и всех строк. Длинные значения расширяют прокручиваемую область. */
export function tableColumns(table: TableView, fontScale: number) {
  // В Menlo 16 ширина символа около 9,64 точки. Округляем вверх с запасом на масштабирование.
  const charWidth = Math.ceil(TABLE.fontSize * 0.61);
  return COLUMNS[table.kind].map(({ key, min }, k) => {
    const longest = table.rows.reduce((n, r) => Math.max(n, r.cells[k]!.length), 0);
    const width = Math.ceil(Math.max(min, longest * charWidth) * Math.max(1, fontScale));
    return { key, width };
  });
}

/** При нехватке ширины заголовки и значения переносятся одинаковыми парами. */
export function tableGrid(table: TableView, fontScale: number, viewport: number) {
  const fields = tableColumns(table, fontScale);
  const full = 2 * TABLE.inset + TABLE.gap * (fields.length - 1) + fields.reduce((sum, c) => sum + c.width, 0);
  const compact = full > viewport && table.kind !== "mac";
  const groups = !compact ? fields.map((_, k) => [k])
    : table.kind === "route" ? [[0], [1, 2], [3, 4]] // Тип | Сеть / Через | Интерфейс / AD
    : [[0, 2], [1]]; // IP / Интерфейс | MAC
  const columns = groups.map((indices) => ({
    indices,
    width: Math.max(...indices.map((k) => fields[k]!.width)),
  }));
  return { fields, columns, compact };
}

/** Реальные размеры ScrollView, включая возможный выход за края при пружинящей прокрутке. */
export function tableThumb(viewport: number, content: number, offset: number) {
  "worklet";
  if (viewport <= 0 || content <= viewport + 0.5) return null;
  const width = Math.min(viewport, Math.max(24, viewport * viewport / content));
  const progress = Math.min(1, Math.max(0, offset / (content - viewport)));
  return { width, x: (viewport - width) * progress };
}
