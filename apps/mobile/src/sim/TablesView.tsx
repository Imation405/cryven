// B0.6: таблицы устройств в момент текущего события — MAC, ARP, маршруты; строки, которые изменило
// это событие, подсвечены (удалённые — зачёркнуты). Устройство — то, где событие, или выбранное.
import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { t, type TextKey } from "../i18n";
import { useTheme, type Theme } from "../theme";
import type { Plan } from "./plan";
import { deviceTables, devicesWithTables, type RowMark, type TableKind, type TableView } from "./tables";

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });

/** Минимум для заголовка; адреса расширяют колонку по самой длинной записи. */
const COLUMNS: Record<TableKind, readonly { key: TextKey; width: number; mono?: boolean }[]> = {
  mac: [
    { key: "tables.col.mac.vlan", width: 48 },
    { key: "tables.col.mac.mac", width: 84, mono: true },
    { key: "tables.col.mac.port", width: 56 },
  ],
  arp: [
    { key: "tables.col.arp.ip", width: 74, mono: true },
    { key: "tables.col.arp.mac", width: 84, mono: true },
    { key: "tables.col.arp.iface", width: 82 },
  ],
  route: [
    { key: "tables.col.route.source", width: 34 },
    { key: "tables.col.route.prefix", width: 72, mono: true },
    { key: "tables.col.route.nextHop", width: 58, mono: true },
    { key: "tables.col.route.iface", width: 82 },
    { key: "tables.col.route.cost", width: 92 },
  ],
};

const MARK_KEYS: Record<Exclude<RowMark, null>, TextKey> = {
  added: "tables.mark.added",
  updated: "tables.mark.updated",
  deleted: "tables.mark.deleted",
};

function Table({ table, theme }: { table: TableView; theme: Theme }) {
  const cols = COLUMNS[table.kind];
  const { fontScale } = useWindowDimensions();
  const widths = cols.map((col, k) => {
    const min = col.mono ? table.rows.reduce((w, r) => Math.max(w, r.cells[k]!.length * 9), col.width) : col.width;
    return { width: Math.ceil(min * Math.max(1, fontScale)), flexGrow: 1 };
  });
  return (
    <View style={styles.table}>
      <Text style={[styles.tableTitle, { color: theme.text }]} accessibilityRole="header">{t(`tables.${table.kind}`)}</Text>
      <ScrollView horizontal directionalLockEnabled nestedScrollEnabled contentContainerStyle={styles.grid}>
        <View style={styles.grid}>
          <View style={[styles.row, styles.headRow, { borderColor: theme.sim.track }]}>
            {cols.map((c, k) => <Text key={c.key} style={[styles.head, widths[k], { color: theme.muted }]}>{t(c.key)}</Text>)}
          </View>
          {table.rows.length === 0 && <Text style={[styles.cell, styles.empty, { color: theme.muted }]}>{t("tables.empty")}</Text>}
          {table.rows.map((r) => (
            <View
              key={r.key}
              accessible
              accessibilityLabel={[...r.cells.map((v, k) => `${t(cols[k]!.key)}: ${v}`), r.mark ? t(MARK_KEYS[r.mark]) : ""].filter(Boolean).join(", ")}
              style={[styles.row, { borderColor: theme.sim.track }, r.mark && r.mark !== "deleted" && { backgroundColor: theme.sim.changed }]}
            >
              {r.cells.map((cell, k) => (
                <Text
                  key={k}
                  style={[
                    styles.cell,
                    widths[k],
                    { color: r.mark === "deleted" ? theme.muted : theme.text },
                    cols[k]!.mono && styles.mono,
                    r.mark === "deleted" && styles.deleted,
                  ]}
                >
                  {cell}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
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
  chip: { minHeight: 44, minWidth: 48, paddingHorizontal: 12, borderRadius: 22, borderWidth: 1.5, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  chipText: { fontSize: 15, fontWeight: "600" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  caption: { fontSize: 14 },
  table: { gap: 2 },
  grid: { flexGrow: 1 },
  tableTitle: { fontSize: 17, fontWeight: "700", paddingBottom: 4 },
  row: { flexDirection: "row", gap: 8, paddingVertical: 9, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 4 },
  headRow: { paddingVertical: 6 },
  head: { fontSize: 14, fontWeight: "600" },
  cell: { fontSize: 15 },
  mono: { fontFamily: MONO, fontSize: 14 },
  deleted: { textDecorationLine: "line-through" },
  empty: { paddingVertical: 6, paddingHorizontal: 4 },
  legend: { fontSize: 14, lineHeight: 19, paddingTop: 4 },
});
