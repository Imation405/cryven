// B0.2: экран симуляции — схема (устройства, линки), точки-кадры по линкам с цветом по протоколу,
// масштаб и сдвиг жестами. Пакеты движутся на UI-потоке: React не перерисовывается каждый кадр.
// B0.3: часы показа — из usePlayback, под схемой — панель времени (PlaybackControls).
import { fixtures } from "@cryven/netsim";
import { Canvas, Circle, Group, Line, Oval, RoundedRect, vec } from "@shopify/react-native-skia";
import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { clamp } from "../demo/motion";
import { t, type TextKey } from "../i18n";
import { useTheme, type Theme } from "../theme";
import { buildPlan, PLAYBACK, type Plan, type PlanDevice, type PlanTx } from "./plan";
import { PlaybackControls } from "./PlaybackControls";
import { fitToView, legendColors, slotState, type PacketColor } from "./playback";
import { usePlayback } from "./usePlayback";

const PACKET_R = 7;
const LABEL_W = 120;
const LABEL_TOP = 28;
const STROKE = 2.5;
const DROP_FADE_MS = PLAYBACK.dropFadeMs;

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

/** Точка одной дорожки: положение, прозрачность и цвет считаются на UI-потоке из часов. */
function Packet({ slot, clock, colors }: { slot: PlanTx[]; clock: SharedValue<number>; colors: Theme["sim"]["packet"] }) {
  const state = useDerivedValue(() => slotState(slot, clock.value, DROP_FADE_MS));
  const cx = useDerivedValue(() => state.value.x);
  const cy = useDerivedValue(() => state.value.y);
  const opacity = useDerivedValue(() => state.value.alpha);
  const color = useDerivedValue(() => colors[state.value.color]);
  return (
    <Group opacity={opacity}>
      <Circle cx={cx} cy={cy} r={PACKET_R * 2} color={color} opacity={0.25} />
      <Circle cx={cx} cy={cy} r={PACKET_R} color={color} />
    </Group>
  );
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

export function SimulationView({ plan }: { plan: Plan }) {
  const theme = useTheme();
  const playback = usePlayback(plan);
  return (
    <View style={styles.root}>
      <Stage plan={plan} clock={playback.clock} />
      <Legend plan={plan} theme={theme} />
      <PlaybackControls plan={plan} playback={playback} />
    </View>
  );
}

/** Схема с точками-пакетами в момент `clock`; масштаб и сдвиг — жестами. */
function Stage({ plan, clock }: { plan: Plan; clock: SharedValue<number> }) {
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
