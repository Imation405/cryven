// B0.5: инспектор пакета — дерево слоёв и полей из decodeFrame, hex-панель с подсветкой байтов
// выбранного поля (нажатие на байт выбирает поле), биты поля, режим «до и после маршрутизатора».
import { decodeFrame, NETSIM_I18N_RU } from "@cryven/netsim";
import { useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { hasText, plural, t } from "../i18n";
import { useTheme, type Theme } from "../theme";
import {
  byteRange, diffBytes, diffFields, fieldAtByte, fieldBits, hexColumns, inspectorRows, routerPair, type InspectorRow,
} from "./inspector";
import type { Plan } from "./plan";
import { frameLabel } from "./text";

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });
const CELL_W = 20;
const OFFSET_W = 36;
const ROW_H = 20;

const bytesText = (n: number) => plural(n, "unit.byte.one", "unit.byte.few", "unit.byte.many");

export function layerName(r: Pick<InspectorRow, "protocol" | "embedded">): string {
  const key = `layer.${r.protocol}`;
  const name = hasText(key) ? t(key) : r.protocol;
  return r.embedded ? t("inspector.embedded", { name }) : name;
}

export function fieldName(path: string): string {
  const key = `fieldName.${path}`;
  return hasText(key) ? t(key) : path;
}

function rowTitle(r: InspectorRow): string {
  return r.kind === "layer" ? `${layerName(r)} · ${bytesText(r.lengthBits / 8)}` : t("inspector.row", { name: fieldName(r.path), value: r.display });
}

/** Hex-панель: 16 (или 8) байт в строке; нажатие на байт — onByte(номер). */
function HexPanel({ bytes, marked, changed, onByte, theme }: {
  bytes: Uint8Array;
  marked: [number, number] | null;
  changed: ReadonlySet<number>;
  onByte: (i: number) => void;
  theme: Theme;
}) {
  const [width, setWidth] = useState(0);
  const cols = hexColumns(width, CELL_W, OFFSET_W);
  const latest = useRef({ cols, onByte, length: bytes.length });
  latest.current = { cols, onByte, length: bytes.length };
  const tap = useTapGesture({
    onActivate: (e) => {
      "worklet";
      scheduleOnRN(handleTap, e.x, e.y);
    },
  });
  function handleTap(x: number, y: number) {
    const { cols: c, onByte: pick, length } = latest.current;
    const col = Math.floor((x - OFFSET_W) / CELL_W);
    const i = Math.floor(y / ROW_H) * c + col;
    if (col >= 0 && col < c && i < length) pick(i);
  }
  const lines = [];
  for (let start = 0; width > 0 && start < bytes.length; start += cols) {
    lines.push(
      <View key={start} style={styles.hexLine}>
        <Text style={[styles.offset, { color: theme.muted }]}>{start.toString(16).padStart(4, "0")}</Text>
        {[...bytes.subarray(start, start + cols)].map((b, k) => {
          const i = start + k;
          const on = marked !== null && i >= marked[0] && i <= marked[1];
          return (
            <Text
              key={k}
              style={[
                styles.cell,
                { color: theme.text },
                changed.has(i) && { backgroundColor: theme.sim.changed },
                on && { backgroundColor: theme.sim.highlight, fontWeight: "700" },
              ]}
            >
              {b.toString(16).padStart(2, "0")}
            </Text>
          );
        })}
      </View>,
    );
  }
  return (
    <GestureDetector gesture={tap}>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={t("inspector.hex", { size: bytesText(bytes.length) })}
      >
        {lines}
      </View>
    </GestureDetector>
  );
}

/** Карточка выбранного поля: путь, значение и биты (для полей до 4 байт). */
function FieldCard({ row, bytes, theme }: { row: InspectorRow | undefined; bytes: Uint8Array; theme: Theme }) {
  if (!row) return <Text style={[styles.cardHint, { color: theme.muted }]}>{t("inspector.pick")}</Text>;
  const bits = row.kind === "field" ? fieldBits(bytes, row) : null;
  const title = row.kind === "layer" ? rowTitle(row) : t("inspector.path", { layer: layerName(row), name: rowTitle(row) });
  return (
    <View style={styles.card}>
      <Text style={[styles.cardTitle, { color: theme.text }]} numberOfLines={2}>{title}</Text>
      {bits && (
        <Text style={[styles.bits, { color: theme.muted }]} accessibilityLabel={`${t("inspector.bits")}: ${bits.map((b) => b.map((c) => c.bit).join("")).join(" ")}`}>
          {t("inspector.bits")}:{" "}
          {bits.map((byte, bi) => (
            <Text key={bi}>
              {byte.map((c, k) => (
                <Text key={k} style={c.inField ? { color: theme.sim.accent, fontWeight: "700" } : undefined}>
                  {k === 4 ? ` ${c.bit}` : c.bit}
                </Text>
              ))}
              {bi < bits.length - 1 ? "  " : ""}
            </Text>
          ))}
        </Text>
      )}
    </View>
  );
}

export function InspectorView({ plan, txId }: { plan: Plan; txId: number | null }) {
  const theme = useTheme();
  const [compare, setCompare] = useState(false);
  const [picked, setPicked] = useState<{ txId: number | null; row: number }>({ txId: null, row: -1 });
  const pair = useMemo(() => (txId === null ? null : routerPair(plan, txId)), [plan, txId]);
  const comparing = compare && pair !== null;
  // В сравнении показываем кадр «после», подсвечиваем изменённые байты.
  const shownId = comparing ? pair.after : txId;
  const bytes = shownId === null ? undefined : plan.frames.get(shownId);
  const decoded = useMemo(() => (bytes ? decodeFrame(bytes) : null), [bytes]);
  const rows = useMemo(() => (decoded?.ok ? inspectorRows(decoded.value) : []), [decoded]);
  const diff = useMemo(() => {
    if (!comparing) return null;
    const before = plan.frames.get(pair.before)!;
    const b = decodeFrame(before);
    return { fields: diffFields(b.ok ? inspectorRows(b.value) : [], rows), bytes: diffBytes(before, bytes!) };
  }, [comparing, pair, plan, rows, bytes]);
  const selected = picked.txId === shownId ? picked.row : -1;
  const select = (row: number) => setPicked({ txId: shownId, row });

  // Выбор байта прокручивает список к полю.
  const scroll = useRef<ScrollViewInstance>(null);
  const rowY = useRef(new Map<number, number>());
  const listY = useRef(0);
  const stickyH = useRef(0);
  const pickByte = (i: number) => {
    const row = fieldAtByte(rows, i, selected);
    if (row < 0) return;
    select(row);
    const y = rowY.current.get(row);
    if (!comparing && y !== undefined) scroll.current?.scrollTo({ y: Math.max(0, listY.current + y - stickyH.current - 8), animated: true });
  };

  const tx = plan.txs.find((x) => x.txId === txId);
  if (!tx || !bytes || !decoded) {
    return <Text style={[styles.empty, { color: theme.muted }]}>{t("inspector.empty")}</Text>;
  }
  const names = (id: string) => plan.devices.find((d) => d.id === id)?.name ?? id;
  const shownTx = plan.txs.find((x) => x.txId === shownId) ?? tx;
  const row = rows[selected];

  return (
    <ScrollView ref={scroll} style={styles.root} stickyHeaderIndices={[1]}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: theme.text }]}>{frameLabel(shownTx.summary)}</Text>
        <Text style={[styles.route, { color: theme.muted }]}>
          {t("inspector.route", { from: names(shownTx.from), to: names(shownTx.to), size: bytesText(bytes.length) })}
        </Text>
        {pair && (
          <View style={styles.modes} accessibilityRole="tablist">
            {[false, true].map((on) => (
              <Pressable
                key={String(on)}
                onPress={() => setCompare(on)}
                accessibilityRole="tab"
                aria-selected={comparing === on}
                style={[styles.mode, { borderColor: theme.sim.track }, comparing === on && { backgroundColor: theme.sim.accent, borderColor: theme.sim.accent }]}
              >
                <Text style={[styles.modeText, { color: comparing === on ? theme.sim.onAccent : theme.text }]}>
                  {on ? t("inspector.mode.compare", { device: names(pair.device) }) : t("inspector.mode.frame")}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      <View style={[styles.sticky, { backgroundColor: theme.background, borderColor: theme.sim.track }]} onLayout={(e) => { stickyH.current = e.nativeEvent.layout.height; }}>
        <HexPanel bytes={bytes} marked={row ? byteRange(row) : null} changed={diff?.bytes ?? new Set()} onByte={pickByte} theme={theme} />
        <FieldCard row={row} bytes={bytes} theme={theme} />
      </View>
      {!decoded.ok && <Text style={[styles.empty, { color: theme.sim.packet.drop }]}>{t("inspector.error", { error: decoded.error })}</Text>}
      {diff ? (
        <View style={styles.list}>
          <Text style={[styles.diffHead, { color: theme.text }]}>{t("inspector.changed", { device: names(pair!.device) })}</Text>
          {diff.fields.changed.map((c) => {
            const k = rows.findIndex((r) => r.kind === "field" && r.path === c.path && !r.embedded);
            return (
              <Pressable key={c.path} onPress={() => select(k)} accessibilityRole="button" style={[styles.diffRow, k === selected && { backgroundColor: theme.sim.highlight }]}>
                <Text style={[styles.rowText, { color: theme.text }]}>{t("inspector.path", { layer: layerName({ protocol: c.protocol, embedded: false }), name: fieldName(c.path) })}</Text>
                <Text style={[styles.diffValue, { color: theme.text }]}>{c.before} → {c.after}</Text>
              </Pressable>
            );
          })}
          <Text style={[styles.rowText, styles.diffFoot, { color: theme.muted }]}>{t("inspector.unchanged", { n: diff.fields.unchanged })}</Text>
        </View>
      ) : (
        <View style={styles.list} onLayout={(e) => { listY.current = e.nativeEvent.layout.y; }}>
          {rows.map((r, k) => {
            const on = k === selected;
            const desc = on && r.kind === "field" ? NETSIM_I18N_RU[r.descKey] : undefined;
            return (
              <Pressable
                key={k}
                onPress={() => select(k)}
                onLayout={(e) => rowY.current.set(k, e.nativeEvent.layout.y)}
                accessibilityRole="button"
                aria-selected={on}
                style={[styles.row, { paddingLeft: 8 + r.depth * 14 }, on && { backgroundColor: theme.sim.highlight }]}
              >
                <Text style={[r.kind === "layer" ? styles.layerText : styles.rowText, { color: theme.text }]}>{rowTitle(r)}</Text>
                {desc && <Text style={[styles.desc, { color: theme.muted }]}>{desc}</Text>}
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  empty: { fontSize: 15, padding: 16 },
  head: { paddingHorizontal: 16, paddingTop: 8, gap: 2 },
  title: { fontSize: 17, fontWeight: "600" },
  route: { fontSize: 14 },
  modes: { flexDirection: "row", gap: 8, paddingTop: 8, flexWrap: "wrap" },
  mode: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1.5, justifyContent: "center" },
  modeText: { fontSize: 14, fontWeight: "600" },
  sticky: { paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1 },
  hexLine: { flexDirection: "row", height: ROW_H, alignItems: "center" },
  offset: { width: OFFSET_W, fontFamily: MONO, fontSize: 11 },
  cell: { width: CELL_W, textAlign: "center", fontFamily: MONO, fontSize: 12, lineHeight: ROW_H, borderRadius: 3 },
  card: { paddingTop: 6, gap: 2 },
  cardHint: { fontSize: 13, paddingTop: 6 },
  cardTitle: { fontSize: 14, fontWeight: "600" },
  bits: { fontFamily: MONO, fontSize: 13 },
  list: { paddingVertical: 4 },
  row: { paddingVertical: 7, paddingRight: 16, minHeight: 36, justifyContent: "center" },
  layerText: { fontSize: 15, fontWeight: "700" },
  rowText: { fontSize: 14 },
  desc: { fontSize: 13, lineHeight: 18, paddingTop: 4 },
  diffHead: { fontSize: 15, fontWeight: "600", paddingHorizontal: 16, paddingVertical: 8 },
  diffRow: { paddingHorizontal: 16, paddingVertical: 8, gap: 2 },
  diffValue: { fontSize: 14, fontFamily: MONO },
  diffFoot: { paddingHorizontal: 16, paddingTop: 8 },
});
