// B0.2: экран симуляции — схема (устройства, линки), точки-кадры по линкам с цветом по протоколу,
// масштаб и сдвиг жестами. Пакеты движутся на UI-потоке: React не перерисовывается каждый кадр.
// B0.3: часы показа — из usePlayback, под схемой — панель времени (PlaybackControls).
import { NETSIM_I18N_RU } from "@cryven/netsim";
import { Canvas, Circle, Group, Line, Oval, RoundedRect, vec } from "@shopify/react-native-skia";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { t, type TextKey } from "../i18n";
import { useTheme, type Theme } from "../theme";
import { pingPlan } from "./ping";
import type { SchemeFps } from "./schemeFps";
import type { Plan, PlanDevice, PlanEvent } from "./plan";
import { PlaybackControls, eventText } from "./PlaybackControls";
import { SimulationMenu } from "./SimulationMenu";
import type { LadderArrow } from "./ladder";
import { InspectorView } from "./InspectorView";
import { txAt } from "./inspector";
import { LadderView } from "./LadderView";
import { Packet } from "./Packet";
import { legendColors, type PacketColor } from "./playback";
import { BUBBLE, toScreen } from "./bubble";
import { boundCamera, FIT_CAMERA, labelPosition, layoutStage, pinchCamera } from "./stage";
import { StepBubble } from "./StepBubble";
import { TablesView } from "./TablesView";
import { formatReason } from "./text";
import { usePlayback } from "./usePlayback";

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
function DeviceIcon({ d, sim, active }: { d: PlanDevice; sim: Theme["sim"]; active: boolean }) {
  const { x, y } = d;
  const fill = active ? sim.highlight : sim.deviceFill;
  const line = active ? sim.accent : sim.deviceStroke;
  switch (d.type) {
    case "router":
      return (
        <Group>
          <Circle cx={x} cy={y} r={22} color={fill} />
          <Circle cx={x} cy={y} r={22} color={line} style="stroke" strokeWidth={STROKE} />
          {[-1, 1].map((dir) => (
            <Group key={dir}>
              <Line p1={vec(x - 12, y - dir * 5)} p2={vec(x + 12, y - dir * 5)} color={line} strokeWidth={STROKE} />
              <Line p1={vec(x + dir * 6, y - dir * 11)} p2={vec(x + dir * 12, y - dir * 5)} color={line} strokeWidth={STROKE} />
              <Line p1={vec(x + dir * 6, y + dir)} p2={vec(x + dir * 12, y - dir * 5)} color={line} strokeWidth={STROKE} />
            </Group>
          ))}
        </Group>
      );
    case "switch_l2":
    case "switch_l3":
      return (
        <Group>
          <RoundedRect x={x - 30} y={y - 15} width={60} height={30} r={6} color={fill} />
          <RoundedRect x={x - 30} y={y - 15} width={60} height={30} r={6} color={line} style="stroke" strokeWidth={STROKE} />
          {[-18, -6, 6, 18].map((dx) => (
            <RoundedRect key={dx} x={x + dx - 4} y={y - 4} width={8} height={8} r={1.5} color={line} />
          ))}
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
          <Line p1={vec(x, y + 12)} p2={vec(x, y + 18)} color={line} strokeWidth={STROKE} />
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
type SimulationProps = { onEnd?: () => void; startAt?: { view: "packet" | "ladder"; seq: number } };
const VIEW_KEYS: Record<ViewKind, TextKey> = { scheme: "sim.view.scheme", ladder: "sim.view.ladder", packet: "sim.view.packet", tables: "sim.view.tables" };
/** С этой ширины схема — слева, лестница и пакет — справа (планшет); уже — всё вкладками. */
const SIDE_BY_SIDE = 760;

function ViewTabs({ views, value, onChange, theme }: { views: readonly ViewKind[]; value: ViewKind; onChange: (v: ViewKind) => void; theme: Theme }) {
  const narrow = useWindowDimensions().width < 350;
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
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.tabText, narrow && styles.smallTab, { color: active ? theme.sim.onAccent : theme.text }]}>{t(VIEW_KEYS[kind])}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SimulationView({ plan, onEnd, startAt }: SimulationProps & { plan: Plan }) {
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const wide = width >= SIDE_BY_SIDE && height >= 540;
  const camera = useSharedValue({ ...FIT_CAMERA });
  // В трассе seq начинается с нуля. Только панель управления показывает номер с единицы.
  const start = startAt && plan.events[startAt.seq]?.seq === startAt.seq ? startAt : undefined;
  const [view, setView] = useState<ViewKind>(start?.view ?? "scheme");
  const active = wide && view === "scheme" ? "ladder" : view;
  const visible = (kind: ViewKind) => kind === active || (wide && kind === "scheme");
  const playback = usePlayback(plan, visible("scheme"), start?.seq);
  useEffect(() => {
    if (playback.view.ended) onEnd?.();
  }, [playback.view.ended, onEnd]);
  const [menu, setMenu] = useState<{ report: SchemeFps["report"] } | null>(null);
  const showMenu = (open: boolean) => {
    playback.suspend(open);
    setMenu(open ? { report: playback.schemeReport() } : null);
  };
  const changeView = (kind: ViewKind) => {
    if (kind === "packet" && active !== kind) playback.pause();
    setView(kind);
  };
  // Кадр в инспекторе и на лестнице: выбранный нажатием, пока время стоит на его отправке, иначе —
  // последний начавшийся к текущему событию.
  const [pick, setPick] = useState<{ txId: number; cursor: number } | null>(null);
  const { cursor } = playback.view;
  const event = cursor >= 0 ? plan.events[cursor] : undefined;
  const current = txAt(plan.txs, cursor);
  const shown = pick && pick.cursor === cursor ? pick.txId : current >= 0 ? plan.txs[current]!.txId : null;
  const select = (a: LadderArrow) => {
    setPick({ txId: a.txId, cursor: a.eventIndex });
    if (a.eventIndex >= 0) playback.seek(a.eventIndex);
    setView("packet");
  };
  // Скрытые представления остаются смонтированными — масштаб схемы и прокрутка не сбрасываются.
  const pane = (kind: ViewKind, body: ReactNode) => <View style={[styles.root, !visible(kind) && styles.hidden]}>{body}</View>;
  const ladder = pane("ladder", <LadderView visible={visible("ladder")} plan={plan} playback={playback} selected={shown} onSelect={select} />);
  const packet = pane("packet", <InspectorView plan={plan} txId={shown} />);
  const tables = pane("tables", <TablesView plan={plan} cursor={cursor} />);
  const fitButton = visible("scheme") && (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={t("sim.fitHint")}
      onPress={() => { camera.value = { ...FIT_CAMERA }; }}
      style={({ pressed }) => [styles.fitButton, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Text style={[styles.fitText, { color: theme.sim.accent }]}>{t("sim.fit")}</Text>
    </Pressable>
  );
  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.title, { color: theme.text, fontSize: width < 350 ? 18 : 21 }]} accessibilityRole="header">{t("sim.title")}</Text>
        {height < 540 && fitButton}
        <Pressable onPress={() => showMenu(true)} accessibilityRole="button" accessibilityLabel={t("sim.menu")} style={styles.more}>
          <View style={[styles.dots, { backgroundColor: theme.sim.deviceFill }]}>
            {[0, 1, 2].map((i) => <View key={i} style={[styles.dot, { backgroundColor: theme.text }]} />)}
          </View>
        </Pressable>
      </View>
      {!wide && <ViewTabs views={["scheme", "ladder", "packet", "tables"]} value={active} onChange={changeView} theme={theme} />}
      <View style={wide ? styles.side : styles.root}>
        {pane("scheme", <Stage visible={visible("scheme")} camera={camera} plan={plan} clock={playback.clock} event={event} />)}
        <View style={[styles.root, active === "scheme" && styles.hidden]}>
          {wide && <ViewTabs views={["ladder", "packet", "tables"]} value={active} onChange={changeView} theme={theme} />}
          {ladder}
          {packet}
          {tables}
        </View>
      </View>
      {(visible("scheme") || visible("ladder")) && height >= 540 && (
        <View style={styles.tools}>
          <Legend plan={plan} theme={theme} />
          {fitButton}
        </View>
      )}
      <PlaybackControls plan={plan} playback={playback} compact={wide || height < 650 || active === "scheme" || active === "packet"} onDetails={() => showMenu(true)} />
      {menu && <SimulationMenu {...eventText(plan, cursor)} report={menu.report} onClose={() => showMenu(false)} />}
    </View>
  );
}

function DeviceLabel({ device, origin, vertical, color }: {
  device: PlanDevice;
  origin: Readonly<SharedValue<ReturnType<typeof toScreen>>>;
  vertical: boolean;
  color: string;
}) {
  const { x, y } = device;
  const position = useAnimatedStyle(() => {
    const p = origin.value;
    const label = labelPosition(p.x + x * p.scale, p.y + y * p.scale, p.scale, vertical);
    return { transform: [{ translateX: label.x }, { translateY: label.y }] };
  });
  return (
    <Animated.Text numberOfLines={1} adjustsFontSizeToFit style={[
      styles.label, { color, textAlign: vertical ? "right" : "center" }, position,
    ]}>
      {device.name}
    </Animated.Text>
  );
}

/** Схема с точками-пакетами в момент `clock`; масштаб и сдвиг — жестами. */
function Stage({ visible, camera, plan, clock, event }: {
  visible: boolean;
  camera: SharedValue<typeof FIT_CAMERA>;
  plan: Plan;
  clock: SharedValue<number>;
  event: PlanEvent | undefined;
}) {
  const theme = useTheme();
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const { devices, links, slots, fit, frame } = useMemo(
    () => layoutStage(plan, width, height), [plan, width, height],
  );
  const { vertical, anchorX } = frame;

  // Дельты от фактической позиции: у границы можно сразу повести пальцем обратно.
  const pan = usePanGesture({
    onUpdate: (e) => {
      "worklet";
      const { x, y, zoom } = boundCamera(camera.value, frame);
      camera.value = boundCamera({ x: x + e.changeX, y: y + e.changeY, zoom }, frame);
    },
  });
  const pinch = usePinchGesture({
    onUpdate: (e) => {
      "worklet";
      camera.value = pinchCamera(camera.value, frame, e.scaleChange, e.focalX, e.focalY);
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch);

  // При повороте проецируем сохранённую камеру на новые границы, не сбрасывая её при смене вкладки.
  const origin = useDerivedValue(() => {
    const { x, y, zoom } = boundCamera(camera.value, frame);
    return toScreen(0, 0, fit, width, height, x, y, zoom, anchorX);
  });
  const transform = useDerivedValue(() => [
    { translateX: origin.value.x }, { translateY: origin.value.y }, { scale: origin.value.scale },
  ]);

  const a11y = t("sim.a11y", { devices: plan.devices.map((d) => d.name).join(", ") });
  const dev = event ? devices.find((d) => d.id === event.deviceId) : undefined;
  const bubbleAt = useMemo(() => (dev ? { x: dev.x, y: dev.y } : null), [dev]);

  return (
    <View style={styles.stage} accessible accessibilityRole="image" accessibilityLabel={a11y}>
      <GestureDetector gesture={gesture}>
        <View style={styles.fill} onLayout={({ nativeEvent: { layout } }) => {
          if (layout.width > 0 && layout.height > 0) setSize({ width: layout.width, height: layout.height });
        }}>
          {/* После display:none на iOS слой Skia может остаться пустым до следующего тика.
              Пересоздаём только холст с текущими часами и камерой, даже когда стоит пауза. */}
          {visible && width > 0 && height > 0 && <Canvas style={StyleSheet.absoluteFill}>
            <Group transform={transform}>
              {links.map((l, i) => (
                <Line key={i} p1={vec(l.ax, l.ay)} p2={vec(l.bx, l.by)} color={theme.sim.link} strokeWidth={3} />
              ))}
              {devices.map((d) => <DeviceIcon key={d.id} d={d} sim={theme.sim} active={d === dev} />)}
              {slots.map((slot, i) => <Packet key={i} slot={slot} clock={clock} colors={theme.sim.packet} />)}
            </Group>
          </Canvas>}
          <View style={[StyleSheet.absoluteFill, styles.labels]}>
            {devices.map((d) => (
              <DeviceLabel
                key={d.id}
                device={d}
                origin={origin}
                vertical={vertical}
                color={d === dev ? theme.sim.accent : theme.text}
              />
            ))}
          </View>
          <StepBubble
            text={event ? formatReason(event.reason, NETSIM_I18N_RU) : ""}
            at={bubbleAt}
            origin={origin}
            width={width}
            height={height}
            vertical={vertical}
            theme={theme}
          />
        </View>
      </GestureDetector>
    </View>
  );
}

export function SimulationScreen(props: SimulationProps) {
  const theme = useTheme();
  const loaded = useMemo(() => pingPlan(), []);
  return (
    <View style={styles.root}>
      {loaded.ok
        ? <SimulationView plan={loaded.value} {...props} />
        : <Text style={[styles.hint, { color: theme.sim.packet.drop }]}>{t("sim.error", { error: loaded.error })}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  side: { flex: 1, flexDirection: "row", gap: 12 },
  hidden: { display: "none" },
  tabs: { flexDirection: "row", marginHorizontal: 12, marginVertical: 6, borderWidth: 1, borderRadius: 16, padding: 3 },
  tab: { flex: 1, minHeight: 42, borderRadius: 12, justifyContent: "center", alignItems: "center" },
  tabText: { fontSize: 15, fontWeight: "600" },
  smallTab: { fontSize: 13 },
  stage: { flex: 1, overflow: "hidden" },
  fill: { flex: 1 },
  labels: { pointerEvents: "none" },
  label: { position: "absolute", left: 0, top: 0, width: BUBBLE.labelW, height: BUBBLE.labelH, fontSize: 18, lineHeight: BUBBLE.labelH, fontWeight: "700" },
  header: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 10 },
  title: { flex: 1, fontWeight: "700" },
  more: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3, width: 34, height: 34, borderRadius: 17 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  hint: { fontSize: 14, paddingHorizontal: 16, paddingTop: 4 },
  tools: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 12 },
  fitButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4, flexShrink: 1 },
  fitText: { fontSize: 14, fontWeight: "600", textAlign: "right" },
  legend: { flex: 1, flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 2 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 12, height: 12, borderRadius: 6 },
  legendText: { fontSize: 14 },
});
