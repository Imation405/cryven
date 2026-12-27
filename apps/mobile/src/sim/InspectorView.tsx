// B0.5: инспектор пакета — дерево слоёв и полей из decodeFrame, hex-панель с подсветкой байтов
// выбранного поля (нажатие на байт выбирает поле), биты поля, режим «до и после маршрутизатора».
import { decodeFrame, NETSIM_I18N_RU } from "@cryven/netsim";
import { useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ScrollViewInstance } from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { hasText, plural, t } from "../i18n";
import { useTheme, type Theme } from "../theme";
import {
  byteRange, diffBytes, diffFields, fieldAtByte, fieldBits, inspectorRows, routerPair, type InspectorRow,
} from "./inspector";
import { byteUnderTap, hexGrid } from "./hexGrid";
import type { Plan } from "./plan";
import { frameLabel } from "./text";

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });
const HEX_INSET = 12;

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

/** На телефоне — 8 байт в строке, на широком экране — 16. */
function HexPanel({ bytes, marked, changed, onByte, theme, grid }: {
  bytes: Uint8Array;
  marked: [number, number] | null;
  changed: ReadonlySet<number>;
  onByte: (i: number) => void;
  theme: Theme;
  grid: ReturnType<typeof hexGrid>;
}) {
  const { cols, cell, offset, height } = grid;
  const latest = useRef({ grid, onByte, length: bytes.length });
  latest.current = { grid, onByte, length: bytes.length };
  const tap = useTapGesture({
    onActivate: (e) => {
      "worklet";
      scheduleOnRN(handleTap, e.x, e.y);
    },
  });
  function handleTap(x: number, y: number) {
    const { grid: current, onByte: pick, length } = latest.current;
    const i = byteUnderTap(current, length, x, y);
    if (i !== null) pick(i);
  }
  const lines = [];
  for (let start = 0; start < bytes.length; start += cols) {
    lines.push(
      <View key={start} style={[styles.hexLine, { height }]}>
        <Text style={[styles.offset, { width: offset, color: theme.muted }]}>{start.toString(16).padStart(4, "0")}</Text>
        {[...bytes.subarray(start, start + cols)].map((b, k) => {
          const i = start + k;
          const on = marked !== null && i >= marked[0] && i <= marked[1];
          return (
            <Text
              key={k}
              style={[
                styles.cell,
                { color: theme.text, width: cell },
                changed.has(i) && { backgroundColor: theme.sim.changed },
                on && { backgroundColor: theme.sim.accent, color: theme.sim.onAccent, fontWeight: "700" },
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
function FieldCard({ row, bytes, theme, inline, hideTitle }: {
  row: InspectorRow | undefined; bytes: Uint8Array; theme: Theme; inline?: boolean; hideTitle?: boolean;
}) {
  if (!row) return <Text style={[styles.cardHint, { color: theme.muted }]}>{t("inspector.pick")}</Text>;
  const bits = row.kind === "field" ? fieldBits(bytes, row) : null;
  const title = row.kind === "layer" ? rowTitle(row) : t("inspector.path", { layer: layerName(row), name: rowTitle(row) });
  const range = inline && row.kind === "field" ? byteRange(row) : null;
  return (
    <View style={styles.card}>
      {!hideTitle && <Text style={[styles.cardTitle, { color: theme.text }]}>{title}</Text>}
      {range && (
        <Text style={[styles.bits, { color: theme.text }]}>
          {range[0].toString(16).padStart(4, "0")} · {[...bytes.subarray(range[0], range[1] + 1)].map((b) => b.toString(16).padStart(2, "0")).join(" ")}
        </Text>
      )}
      {bits && (
        <Text style={[styles.bits, { color: theme.muted }]} accessibilityLabel={`${t("inspector.bits")}: ${bits.map((b) => b.map((c) => c.bit).join("")).join(" ")}`}>
          {t("inspector.bits")}:{" "}
          {bits.map((byte, bi) => (
            <Text key={bi}>
              {byte.map((c, k) => (
                <Text key={k} style={c.inField ? { color: theme.sim.accent, fontWeight: "700" } : undefined}>
                  {k === 4 ? `\u00a0${c.bit}` : c.bit}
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
  const { fontScale } = useWindowDimensions();
  const [pane, setPane] = useState({ width: 0, height: 0 });
  const grid = hexGrid(pane.width - 2 * HEX_INSET, fontScale);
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
  const inList = (index: number) => {
    const r = rows[index];
    return !diff || (r?.kind === "field" && !r.embedded && diff.fields.changed.some((c) => c.path === r.path));
  };

  // Выбор байта прокручивает список к полю.
  const scroll = useRef<ScrollViewInstance>(null);
  const rowY = useRef(new Map<number, number>());
  const headerH = useRef(0);
  // На маленьком экране не закрепляем панель, если не останется места для битов и списка.
  const hexHeight = Math.ceil((bytes?.length ?? 0) / grid.cols) * grid.height;
  const pin = hexHeight + 240 * Math.max(1, fontScale) <= pane.height;
  const revealRow = (y: number) => {
    const top = headerH.current + (pin ? 0 : hexHeight);
    scroll.current?.scrollTo({ y: Math.max(0, top + y - 8), animated: true });
  };
  const pickByte = (i: number) => {
    const row = fieldAtByte(rows, i, selected);
    if (row < 0) return;
    select(row);
    // В списке сравнения нет неизменённых полей. Их биты — сразу под HEX.
    if (!inList(row)) {
      if (!pin) scroll.current?.scrollTo({ y: headerH.current + hexHeight, animated: true });
      return;
    }
    if (comparing && pin) return;
    const y = rowY.current.get(row);
    if (y !== undefined) revealRow(y);
  };

  const tx = plan.txs.find((x) => x.txId === txId);
  if (!tx || !bytes || !decoded) {
    return <Text style={[styles.empty, { color: theme.muted }]}>{t("inspector.empty")}</Text>;
  }
  const names = (id: string) => plan.devices.find((d) => d.id === id)?.name ?? id;
  const shownTx = plan.txs.find((x) => x.txId === shownId) ?? tx;
  const row = rows[selected];

  return (
    <ScrollView
      ref={scroll}
      style={styles.root}
      stickyHeaderIndices={pin ? [1] : []}
      onLayout={({ nativeEvent: { layout } }) => {
        // Скрытая вкладка имеет нулевой размер. Сохраняем сетку и позицию прокрутки.
        if (layout.width > 0 && layout.height > 0) setPane({ width: layout.width, height: layout.height });
      }}
    >
      <View style={styles.head} onLayout={(e) => { headerH.current = e.nativeEvent.layout.height; }}>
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
      <View style={[styles.sticky, { backgroundColor: theme.background, borderColor: theme.sim.track }]}>
        {pane.width > 0 && <HexPanel grid={grid} bytes={bytes} marked={row ? byteRange(row) : null} changed={diff?.bytes ?? new Set()} onByte={pickByte} theme={theme} />}
        {(!row || pin || !inList(selected)) && <FieldCard row={row} bytes={bytes} theme={theme} />}
      </View>
      {!decoded.ok && <Text style={[styles.empty, { color: theme.sim.packet.drop }]}>{t("inspector.error", { error: decoded.error })}</Text>}
      {diff ? (
        <View style={styles.list}>
          <Text style={[styles.diffHead, { color: theme.text }]}>{t("inspector.changed", { device: names(pair!.device) })}</Text>
          {diff.fields.changed.map((c) => {
            const k = rows.findIndex((r) => r.kind === "field" && r.path === c.path && !r.embedded);
            return (
              <Pressable
                key={c.path}
                onPress={() => select(k)}
                onLayout={(e) => rowY.current.set(k, e.nativeEvent.layout.y)}
                accessibilityRole="button"
                aria-selected={k === selected}
                style={[styles.diffRow, k === selected && { backgroundColor: theme.sim.highlight }]}
              >
                <Text style={[styles.rowText, { color: theme.text }]}>{t("inspector.path", { layer: layerName({ protocol: c.protocol, embedded: false }), name: fieldName(c.path) })}</Text>
                <Text style={[styles.diffValue, { color: theme.text }]}>{c.before} → {c.after}</Text>
                {!pin && k === selected && <FieldCard row={row} bytes={bytes} theme={theme} inline hideTitle />}
              </Pressable>
            );
          })}
          <Text style={[styles.rowText, styles.diffFoot, { color: theme.muted }]}>{t("inspector.unchanged", { n: diff.fields.unchanged })}</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {rows.map((r, k) => {
            const on = k === selected;
            const desc = on && r.kind === "field" ? NETSIM_I18N_RU[r.descKey] : undefined;
            return (
              <Pressable
                key={k}
                onPress={() => select(k)}
                onLayout={({ nativeEvent: { layout } }) => {
                  const oldY = rowY.current.get(k);
                  rowY.current.set(k, layout.y);
                  // При сворачивании предыдущего поля выбранная строка может уйти за край.
                  if (on && oldY !== undefined && layout.y < oldY && layout.height > 0) revealRow(layout.y);
                }}
                accessibilityRole="button"
                aria-selected={on}
                style={[styles.row, { paddingLeft: 8 + r.depth * 14 }, on && { backgroundColor: theme.sim.highlight }]}
              >
                {on && !pin ? (
                  <FieldCard row={r} bytes={bytes} theme={theme} inline />
                ) : (
                  <Text style={[r.kind === "layer" ? styles.layerText : styles.rowText, { color: theme.text }]}>{rowTitle(r)}</Text>
                )}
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
  mode: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, justifyContent: "center" },
  modeText: { fontSize: 14, fontWeight: "600" },
  sticky: { paddingHorizontal: HEX_INSET, paddingVertical: 8, borderBottomWidth: 1 },
  hexLine: { flexDirection: "row", alignItems: "center" },
  offset: { fontFamily: MONO, fontSize: 14 },
  cell: { textAlign: "center", fontFamily: MONO, fontSize: 16, lineHeight: 26, borderRadius: 5 },
  card: { paddingTop: 6, gap: 2 },
  cardHint: { fontSize: 14, paddingTop: 6 },
  cardTitle: { fontSize: 15, fontWeight: "600" },
  bits: { fontFamily: MONO, fontSize: 16, lineHeight: 23 },
  list: { paddingVertical: 4 },
  row: { paddingVertical: 8, paddingRight: 16, minHeight: 44, justifyContent: "center" },
  layerText: { fontSize: 17, fontWeight: "700" },
  rowText: { fontSize: 15, lineHeight: 21 },
  desc: { fontSize: 14, lineHeight: 20, paddingTop: 4 },
  diffHead: { fontSize: 15, fontWeight: "600", paddingHorizontal: 16, paddingVertical: 8 },
  diffRow: { paddingHorizontal: 16, paddingVertical: 8, gap: 2 },
  diffValue: { fontSize: 14, fontFamily: MONO },
  diffFoot: { paddingHorizontal: 16, paddingTop: 8 },
});
