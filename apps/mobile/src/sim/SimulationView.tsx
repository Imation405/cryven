// B0.2: экран симуляции — схема (устройства, линки), точки-кадры по линкам с цветом по протоколу,
// масштаб и сдвиг жестами. Пакеты движутся на UI-потоке: React не перерисовывается каждый кадр.
// B0.3: часы показа — из usePlayback, под схемой — панель времени (PlaybackControls).
import { fixtures, NETSIM_I18N_RU } from "@cryven/netsim";
import { Canvas, Circle, Group, Line, Oval, RoundedRect, vec } from "@shopify/react-native-skia";
import { useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { clamp } from "../demo/motion";
import { t, type TextKey } from "../i18n";
import { useTheme, type Theme } from "../theme";
import { buildPlan, type Plan, type PlanDevice, type PlanEvent } from "./plan";
import { PlaybackControls } from "./PlaybackControls";
import type { LadderArrow } from "./ladder";
import { InspectorView } from "./InspectorView";
import { txAt } from "./inspector";
import { LadderView } from "./LadderView";
import { Packet } from "./Packet";
import { fitToView, legendColors, type PacketColor } from "./playback";
import { StepBubble } from "./StepBubble";
import { TablesView } from "./TablesView";
import { formatReason } from "./text";
import { usePlayback } from "./usePlayback";

const LABEL_W = 120;
const LABEL_TOP = 28;
const STROKE = 2.5;

const LEGEND_KEYS: Record<PacketColor, TextKey> = {
  arp: "sim.legend.arp",
  icmp: "sim.legend.icmp",
  ipv4: "sim.legend.ipv4",
  ethernet: "sim.legend.ethernet",
  unknown: "sim.legend.unknown",
  drop: "sim.legend.drop",
};

/** Значок устройства по типу; координаты — центр. */
function DeviceIcon({ d, sim }: { d: PlanDevice; sim: Theme["sim"] }) {
  const { x, y } = d;
  const fill = sim.deviceFill;
  const line = sim.deviceStroke;
  switch (d.type) {
    case "router":
      return (
        <Group>
          <Circle cx={x} cy={y} r={22} color={fill} />
          <Circle cx={x} cy={y} r={22} color={line} style="stroke" strokeWidth={STROKE} />
          <Line p1={vec(x - 9, y - 9)} p2={vec(x + 9, y + 9)} color={line} strokeWidth={STROKE} />
          <Line p1={vec(x - 9, y + 9)} p2={vec(x + 9, y - 9)} color={line} strokeWidth={STROKE} />
        </Group>
      );
    case "switch_l2":
    case "switch_l3":
      return (
        <Group>
          <RoundedRect x={x - 30} y={y - 15} width={60} height={30} r={6} color={fill} />
          <RoundedRect x={x - 30} y={y - 15} width={60} height={30} r={6} color={line} style="stroke" strokeWidth={STROKE} />
          <Line p1={vec(x - 16, y - 5)} p2={vec(x + 16, y - 5)} color={line} strokeWidth={STROKE} />
          <Line p1={vec(x - 16, y + 5)} p2={vec(x + 16, y + 5)} color={line} strokeWidth={STROKE} />
        </Group>
      );
    case "cloud":
      return (
        <Group>
          <Oval x={x - 32} y={y - 18} width={64} height={36} color={fill} />
          <Oval x={x - 32} y={y - 18} width={64} height={36} color={line} style="stroke" strokeWidth={STROKE} />
        </Group>
      );
    case "host":
    case "server":
      return (
        <Group>
          <RoundedRect x={x - 22} y={y - 18} width={44} height={30} r={5} color={fill} />
          <RoundedRect x={x - 22} y={y - 18} width={44} height={30} r={5} color={line} style="stroke" strokeWidth={STROKE} />
          <Line p1={vec(x - 10, y + 18)} p2={vec(x + 10, y + 18)} color={line} strokeWidth={STROKE} />
        </Group>
      );
  }
}

function Legend({ plan, theme }: { plan: Plan; theme: Theme }) {
  return (
    <View style={styles.legend}>
      {legendColors(plan).map((c) => (
        <View key={c} style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: theme.sim.packet[c] }]} />
          <Text style={[styles.legendText, { color: theme.muted }]}>{t(LEGEND_KEYS[c])}</Text>
        </View>
      ))}
    </View>
  );
}

type ViewKind = "scheme" | "ladder" | "packet" | "tables";
const VIEW_KEYS: Record<ViewKind, TextKey> = { scheme: "sim.view.scheme", ladder: "sim.view.ladder", packet: "sim.view.packet", tables: "sim.view.tables" };
/** С этой ширины схема — слева, лестница и пакет — справа (планшет); уже — всё вкладками. */
const SIDE_BY_SIDE = 760;

function ViewTabs({ views, value, onChange, theme }: { views: readonly ViewKind[]; value: ViewKind; onChange: (v: ViewKind) => void; theme: Theme }) {
  return (
    <View style={[styles.tabs, { borderColor: theme.sim.track }]} accessibilityRole="tablist">
      {views.map((kind) => {
        const active = kind === value;
        return (
          <Pressable
            key={kind}
            onPress={() => onChange(kind)}
            accessibilityRole="tab"
            aria-selected={active}
            style={[styles.tab, active && { backgroundColor: theme.sim.accent }]}
          >
            <Text style={[styles.tabText, { color: active ? theme.sim.onAccent : theme.text }]}>{t(VIEW_KEYS[kind])}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SimulationView({ plan }: { plan: Plan }) {
  const theme = useTheme();
  const playback = usePlayback(plan);
  const wide = useWindowDimensions().width >= SIDE_BY_SIDE;
  const [phoneView, setPhoneView] = useState<ViewKind>("scheme");
  const [sideView, setSideView] = useState<ViewKind>("ladder");
  // Кадр в инспекторе и на лестнице: выбранный нажатием, пока время стоит на его отправке, иначе —
  // последний начавшийся к текущему событию.
  const [pick, setPick] = useState<{ txId: number; cursor: number } | null>(null);
  const { cursor } = playback.view;
  const event = cursor >= 0 ? plan.events[cursor] : undefined;
  const current = txAt(plan.txs, cursor >= 0 ? plan.events[cursor]!.ms : -1);
  const shown = pick && pick.cursor === cursor ? pick.txId : current >= 0 ? plan.txs[current]!.txId : null;
  const select = (a: LadderArrow) => {
    setPick({ txId: a.txId, cursor: a.eventIndex });
    if (a.eventIndex >= 0) playback.seek(a.eventIndex);
    if (wide) setSideView("packet");
    else setPhoneView("packet");
  };
  // Скрытые представления остаются смонтированными — масштаб схемы и прокрутка не сбрасываются.
  const visible = (kind: ViewKind) => (wide ? kind === "scheme" || kind === sideView : kind === phoneView);
  const pane = (kind: ViewKind, body: ReactNode) => <View style={[styles.root, !visible(kind) && styles.hidden]}>{body}</View>;
  const ladder = pane("ladder", <LadderView plan={plan} playback={playback} selected={shown} onSelect={select} />);
  const packet = pane("packet", <InspectorView plan={plan} txId={shown} />);
  const tables = pane("tables", <TablesView plan={plan} cursor={cursor} />);
  return (
    <View style={styles.root}>
      {!wide && <ViewTabs views={["scheme", "ladder", "packet", "tables"]} value={phoneView} onChange={setPhoneView} theme={theme} />}
      {wide ? (
        <View style={styles.side}>
          {pane("scheme", <Stage plan={plan} clock={playback.clock} event={event} />)}
          <View style={styles.root}>
            <ViewTabs views={["ladder", "packet", "tables"]} value={sideView} onChange={setSideView} theme={theme} />
            {ladder}
            {packet}
            {tables}
          </View>
        </View>
      ) : (
        <View style={styles.root}>
          {pane("scheme", <Stage plan={plan} clock={playback.clock} event={event} />)}
          {ladder}
          {packet}
          {tables}
        </View>
      )}
      <Legend plan={plan} theme={theme} />
      <PlaybackControls plan={plan} playback={playback} />
    </View>
  );
}

/** Схема с точками-пакетами в момент `clock`; масштаб и сдвиг — жестами. */
function Stage({ plan, clock, event }: { plan: Plan; clock: SharedValue<number>; event: PlanEvent | undefined }) {
  const theme = useTheme();
  const size = useSharedValue({ width: 0, height: 0 });

  // Масштаб и сдвиг поверх «вписать схему в холст».
  const zoom = useSharedValue(1);
  const startZoom = useSharedValue(1);
  const panX = useSharedValue(0);
  const panY = useSharedValue(0);
  const start = useSharedValue({ x: 0, y: 0 });
  const pan = usePanGesture({
    onActivate: () => {
      "worklet";
      start.value = { x: panX.value, y: panY.value };
    },
    onUpdate: (e) => {
      "worklet";
      panX.value = start.value.x + e.translationX;
      panY.value = start.value.y + e.translationY;
    },
  });
  const pinch = usePinchGesture({
    onActivate: () => {
      "worklet";
      startZoom.value = zoom.value;
    },
    onUpdate: (e) => {
      "worklet";
      zoom.value = clamp(startZoom.value * e.scale, 0.5, 4);
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch);

  const bounds = plan.bounds;
  const transform = useDerivedValue(() => {
    const fit = fitToView(bounds, size.value.width, size.value.height);
    return [
      { translateX: size.value.width / 2 + panX.value },
      { translateY: size.value.height / 2 + panY.value },
      { scale: fit.scale * zoom.value },
      { translateX: -fit.cx },
      { translateY: -fit.cy },
    ];
  });
  // Подписи — обычный текст (читается экранным диктором), с тем же преобразованием, что и холст.
  const labelsStyle = useAnimatedStyle(() => ({ transform: transform.value }));

  const a11y = t("sim.a11y", { devices: plan.devices.map((d) => d.name).join(", ") });
  const dev = event ? plan.devices.find((d) => d.id === event.deviceId) : undefined;
  const bubbleAt = useMemo(() => (dev ? { x: dev.x, y: dev.y } : null), [dev]);

  return (
    <View style={styles.stage} accessible accessibilityRole="image" accessibilityLabel={a11y}>
      <GestureDetector gesture={gesture}>
        <View style={styles.fill}>
          <Canvas style={StyleSheet.absoluteFill} onSize={size}>
            <Group transform={transform}>
              {plan.links.map((l, i) => (
                <Line key={i} p1={vec(l.ax, l.ay)} p2={vec(l.bx, l.by)} color={theme.sim.link} strokeWidth={3} />
              ))}
              {plan.devices.map((d) => <DeviceIcon key={d.id} d={d} sim={theme.sim} />)}
              {plan.slots.map((slot, i) => <Packet key={i} slot={slot} clock={clock} colors={theme.sim.packet} />)}
            </Group>
          </Canvas>
          <Animated.View style={[StyleSheet.absoluteFill, styles.labels, labelsStyle]}>
            {plan.devices.map((d) => (
              <Text
                key={d.id}
                numberOfLines={1}
                style={[styles.label, { left: d.x - LABEL_W / 2, top: d.y + LABEL_TOP, color: theme.text }]}
              >
                {d.name}
              </Text>
            ))}
          </Animated.View>
          <StepBubble
            text={event ? formatReason(event.reason, NETSIM_I18N_RU) : ""}
            at={bubbleAt}
            bounds={bounds}
            size={size}
            panX={panX}
            panY={panY}
            zoom={zoom}
            theme={theme}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

/** Экран B0.2 на фикстуре ядра; после A0.6 источник сменится на simulate() (B0.7). */
export function SimulationScreen() {
  const theme = useTheme();
  const loaded = useMemo(() => {
    const fx = fixtures.pingViaRouter();
    return fx.ok ? { ok: true as const, plan: buildPlan(fx.value.simulation) } : { ok: false as const, error: fx.error };
  }, []);
  return (
    <View style={styles.root}>
      <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">{t("sim.title")}</Text>
      <Text style={[styles.hint, { color: theme.muted }]}>{t("sim.hint")}</Text>
      {loaded.ok
        ? <SimulationView plan={loaded.plan} />
        : <Text style={[styles.hint, { color: theme.sim.packet.drop }]}>{t("sim.error", { error: loaded.error })}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  side: { flex: 1, flexDirection: "row", gap: 12 },
  hidden: { display: "none" },
  tabs: { flexDirection: "row", alignSelf: "flex-start", marginHorizontal: 16, marginTop: 8, borderWidth: 1.5, borderRadius: 18, padding: 2 },
  tab: { minHeight: 36, paddingHorizontal: 12, borderRadius: 16, justifyContent: "center" },
  tabText: { fontSize: 14, fontWeight: "600" },
  stage: { flex: 1, overflow: "hidden" },
  fill: { flex: 1 },
  labels: { pointerEvents: "none", transformOrigin: "left top" },
  label: { position: "absolute", width: LABEL_W, textAlign: "center", fontSize: 15, fontWeight: "600" },
  title: { fontSize: 22, fontWeight: "600", paddingHorizontal: 16, paddingTop: 12 },
  hint: { fontSize: 14, paddingHorizontal: 16, paddingTop: 4 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 16, paddingHorizontal: 16, paddingVertical: 12 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 12, height: 12, borderRadius: 6 },
  legendText: { fontSize: 14 },
});
