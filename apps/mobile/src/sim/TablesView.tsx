// B0.6: таблицы устройств в момент текущего события — MAC, ARP, маршруты; строки, которые изменило
// это событие, подсвечены (удалённые — зачёркнуты). Устройство — то, где событие, или выбранное.
import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedRef, useAnimatedStyle, useScrollOffset } from "react-native-reanimated";
import { t, type TextKey } from "../i18n";
import { useTheme, type Theme } from "../theme";
import type { Plan } from "./plan";
import { TABLE, tableGrid, tableThumb } from "./tableGrid";
import { deviceTables, devicesWithTables, type RowMark, type TableView } from "./tables";

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });

const MARK_KEYS: Record<Exclude<RowMark, null>, TextKey> = {
  added: "tables.mark.added",
  updated: "tables.mark.updated",
  deleted: "tables.mark.deleted",
};

function Table({ table, theme }: { table: TableView; theme: Theme }) {
  const { fontScale } = useWindowDimensions();
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const { fields, columns, compact } = tableGrid(table, fontScale, viewport);
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scroll);
  const thumb = tableThumb(viewport, content, 0);
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tableThumb(viewport, content, offset.value)?.x ?? 0 }],
  }));
  const cells = (values?: string[], deleted = false) => columns.map(({ indices, width }) => (
    <View key={indices[0]} style={[styles.column, { width }]}>
      {indices.map((k, line) => (
        <Text
          key={fields[k]!.key}
          style={[
            values ? styles.cell : styles.head,
            compact && line === 0 && styles.primary,
            { color: deleted || line > 0 ? theme.muted : theme.text },
            deleted && styles.deleted,
          ]}
        >
          {values ? values[k] : t(fields[k]!.key)}
        </Text>
      ))}
    </View>
  ));
  return (
    <View style={styles.table}>
      <Text style={[styles.tableTitle, { color: theme.text }]} accessibilityRole="header">{t(`tables.${table.kind}`)}</Text>
      <Animated.ScrollView
        ref={scroll}
        horizontal
        directionalLockEnabled
        nestedScrollEnabled
        contentContainerStyle={styles.grid}
        onLayout={(e) => setViewport(e.nativeEvent.layout.width)}
        onContentSizeChange={(width) => setContent(width)}
        showsHorizontalScrollIndicator={false}
      >
        <View style={styles.grid}>
          <View style={[styles.row, styles.headRow, { borderColor: theme.sim.track, backgroundColor: theme.sim.deviceFill }]}>
            {cells()}
          </View>
          {table.rows.length === 0 && <Text style={[styles.cell, styles.empty, { color: theme.muted }]}>{t("tables.empty")}</Text>}
          {table.rows.map((r) => (
            <View
              key={r.key}
              accessible
              accessibilityLabel={[...r.cells.map((v, k) => `${t(fields[k]!.key)}: ${v}`), r.mark ? t(MARK_KEYS[r.mark]) : ""].filter(Boolean).join(", ")}
              style={[styles.row, compact && styles.pairedRow, { borderColor: theme.sim.track }, r.mark && r.mark !== "deleted" && { backgroundColor: theme.sim.changed }]}
            >
              {cells(r.cells, r.mark === "deleted")}
            </View>
          ))}
        </View>
      </Animated.ScrollView>
      {thumb && (
        <View pointerEvents="none" style={[styles.rail, { backgroundColor: theme.sim.track }]}>
          <Animated.View style={[styles.thumb, { width: thumb.width, backgroundColor: theme.sim.accent }, thumbStyle]} />
        </View>
      )}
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
  content: { paddingHorizontal: TABLE.side, paddingVertical: 8, gap: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, minWidth: 48, paddingHorizontal: 12, borderRadius: 22, borderWidth: 1.5, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  chipText: { fontSize: 15, fontWeight: "600" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  caption: { fontSize: 14 },
  table: { gap: 2 },
  grid: { flexGrow: 1 },
  tableTitle: { fontSize: 18, fontWeight: "700", paddingBottom: 4 },
  row: { flexDirection: "row", gap: TABLE.gap, paddingVertical: 10, paddingHorizontal: TABLE.inset, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 4 },
  headRow: { paddingVertical: 8 },
  pairedRow: { paddingVertical: 12 },
  column: { flexGrow: 1, flexShrink: 0, gap: 4 },
  primary: { fontWeight: "700" },
  head: { fontSize: TABLE.fontSize, lineHeight: 22, fontWeight: "600" },
  cell: { fontSize: TABLE.fontSize, lineHeight: 22, fontFamily: MONO },
  deleted: { textDecorationLine: "line-through" },
  empty: { paddingVertical: 6, paddingHorizontal: 4 },
  rail: { height: 5, borderRadius: 3, marginTop: 4 },
  thumb: { height: "100%", borderRadius: 3 },
  legend: { fontSize: 15, lineHeight: 21, paddingTop: 6 },
});
