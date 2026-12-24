// B0.6: таблицы устройств в момент текущего события — MAC, ARP, маршруты; строки, которые изменило
// это событие, подсвечены (удалённые — зачёркнуты). Устройство — то, где событие, или выбранное.
import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { t, type TextKey } from "../i18n";
import { useTheme, type Theme } from "../theme";
import type { Plan } from "./plan";
import { deviceTables, devicesWithTables, type RowMark, type TableKind, type TableView } from "./tables";

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });

/** Колонки таблиц: ключ подписи и доля ширины. */
const COLUMNS: Record<TableKind, readonly { key: TextKey; flex: number; mono?: boolean }[]> = {
  mac: [
    { key: "tables.col.mac.vlan", flex: 0.6 },
    { key: "tables.col.mac.mac", flex: 2, mono: true },
    { key: "tables.col.mac.port", flex: 1 },
  ],
  arp: [
    { key: "tables.col.arp.ip", flex: 1.3, mono: true },
    { key: "tables.col.arp.mac", flex: 2, mono: true },
    { key: "tables.col.arp.iface", flex: 1 },
  ],
  route: [
    { key: "tables.col.route.source", flex: 0.5 },
    { key: "tables.col.route.prefix", flex: 1.6, mono: true },
    { key: "tables.col.route.nextHop", flex: 1.3, mono: true },
    { key: "tables.col.route.iface", flex: 1 },
    { key: "tables.col.route.cost", flex: 0.9 },
  ],
};

const MARK_KEYS: Record<Exclude<RowMark, null>, TextKey> = {
  added: "tables.mark.added",
  updated: "tables.mark.updated",
  deleted: "tables.mark.deleted",
};

function Table({ table, theme }: { table: TableView; theme: Theme }) {
  const cols = COLUMNS[table.kind];
  return (
    <View style={styles.table}>
      <Text style={[styles.tableTitle, { color: theme.text }]} accessibilityRole="header">{t(`tables.${table.kind}`)}</Text>
      <View style={[styles.row, styles.headRow, { borderColor: theme.sim.track }]}>
        {cols.map((c) => <Text key={c.key} style={[styles.head, { flex: c.flex, color: theme.muted }]}>{t(c.key)}</Text>)}
      </View>
      {table.rows.length === 0 && <Text style={[styles.cell, styles.empty, { color: theme.muted }]}>{t("tables.empty")}</Text>}
      {table.rows.map((r) => (
        <View
          key={r.key}
          accessible
          accessibilityLabel={[...r.cells, r.mark ? t(MARK_KEYS[r.mark]) : ""].filter(Boolean).join(", ")}
          style={[styles.row, { borderColor: theme.sim.track }, r.mark && r.mark !== "deleted" && { backgroundColor: theme.sim.changed }]}
        >
          {r.cells.map((cell, k) => (
            <Text
              key={k}
              style={[
                styles.cell,
                { flex: cols[k]!.flex, color: r.mark === "deleted" ? theme.muted : theme.text },
                cols[k]!.mono && styles.mono,
                r.mark === "deleted" && styles.deleted,
              ]}
            >
              {cell}
            </Text>
          ))}
        </View>
      ))}
      {table.kind === "route" && <Text style={[styles.legend, { color: theme.muted }]}>{t("tables.routeLegend")}</Text>}
    </View>
  );
}

export function TablesView({ plan, cursor }: { plan: Plan; cursor: number }) {
  const theme = useTheme();
  const ids = useMemo(
    () => devicesWithTables(plan.devices.map((d) => d.id), plan.stateAt(-1), plan.stateAt(plan.events.length - 1)),
    [plan],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const event = cursor >= 0 ? plan.events[cursor] : undefined;
  const device = chosen ?? (event && ids.includes(event.deviceId) ? event.deviceId : ids[0]);
  const changes = event && event.deviceId === device ? event.changes : [];
  const tables = device ? deviceTables(plan.stateAt(cursor).devices[device], changes) : [];
  const name = (id: string) => plan.devices.find((d) => d.id === id)?.name ?? id;

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.chips} accessibilityRole="tablist">
        {ids.map((id) => {
          const on = id === device;
          const changed = event?.deviceId === id && event.changes.length > 0;
          return (
            <Pressable
              key={id}
              onPress={() => setChosen(id)}
              accessibilityRole="tab"
              aria-selected={on}
              accessibilityLabel={changed ? `${name(id)}. ${t("tables.changedHere")}` : name(id)}
              style={[styles.chip, { borderColor: theme.sim.track }, on && { backgroundColor: theme.sim.accent, borderColor: theme.sim.accent }]}
            >
              <Text style={[styles.chipText, { color: on ? theme.sim.onAccent : theme.text }]}>{name(id)}</Text>
              {changed && <View style={[styles.dot, { backgroundColor: on ? theme.sim.onAccent : theme.sim.accent }]} />}
            </Pressable>
          );
        })}
      </View>
      {device && <Text style={[styles.caption, { color: theme.muted }]}>{t("tables.device", { device: name(device) })}</Text>}
      {tables.length === 0 && <Text style={[styles.caption, { color: theme.muted }]}>{t("tables.none")}</Text>}
      {tables.map((table) => <Table key={table.kind} table={table} theme={theme} />)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 16, paddingVertical: 8, gap: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1.5, flexDirection: "row", alignItems: "center", gap: 6 },
  chipText: { fontSize: 14, fontWeight: "600" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  caption: { fontSize: 13 },
  table: { gap: 2 },
  tableTitle: { fontSize: 15, fontWeight: "700", paddingBottom: 4 },
  row: { flexDirection: "row", gap: 6, paddingVertical: 6, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 4 },
  headRow: { paddingVertical: 4 },
  head: { fontSize: 12, fontWeight: "600" },
  cell: { fontSize: 13 },
  mono: { fontFamily: MONO, fontSize: 12 },
  deleted: { textDecorationLine: "line-through" },
  empty: { paddingVertical: 6, paddingHorizontal: 4 },
  legend: { fontSize: 12, paddingTop: 4 },
});
