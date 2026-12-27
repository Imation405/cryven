// B0.3: панель времени под схемой — какое сейчас событие, шкала событий с перемоткой пальцем,
// шаг назад / пуск-пауза / шаг вперёд и скорость. Значки — из View, без шрифтовых символов.
import { NETSIM_I18N_RU } from "@cryven/netsim";
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type AccessibilityActionEvent } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { t } from "../i18n";
import { useTheme, type Theme } from "../theme";
import type { Plan } from "./plan";
import { formatReason, formatSimTime, formatSpeed } from "./text";
import type { Playback } from "./usePlayback";

const THUMB = 18;
const TRACK_H = 44;
/** Больше меток не рисуем — на телефоне они всё равно сливаются. */
const MAX_TICKS = 200;

type Icon = "play" | "pause" | "back" | "forward";

/** Треугольник вправо или влево из рамок View. */
function Triangle({ dir, size, color }: { dir: 1 | -1; size: number; color: string }) {
  const half = size / 2;
  return (
    <View
      style={{
        width: 0,
        height: 0,
        borderTopWidth: half,
        borderBottomWidth: half,
        borderTopColor: "transparent",
        borderBottomColor: "transparent",
        ...(dir > 0
          ? { borderLeftWidth: size * 0.85, borderLeftColor: color }
          : { borderRightWidth: size * 0.85, borderRightColor: color }),
      }}
    />
  );
}

function Bar({ h, color }: { h: number; color: string }) {
  return <View style={{ width: 4, height: h, borderRadius: 1, backgroundColor: color }} />;
}

function Glyph({ icon, color }: { icon: Icon; color: string }) {
  switch (icon) {
    case "play":
      // Сдвиг вправо: треугольник визуально по центру круга.
      return <View style={{ marginLeft: 4 }}><Triangle dir={1} size={20} color={color} /></View>;
    case "pause":
      return <View style={styles.glyph}><Bar h={18} color={color} /><View style={{ width: 5 }} /><Bar h={18} color={color} /></View>;
    case "back":
      return <View style={styles.glyph}><Bar h={16} color={color} /><Triangle dir={-1} size={16} color={color} /></View>;
    case "forward":
      return <View style={styles.glyph}><Triangle dir={1} size={16} color={color} /><Bar h={16} color={color} /></View>;
  }
}

function IconButton({ icon, label, onPress, theme, primary = false }: { icon: Icon; label: string; onPress: () => void; theme: Theme; primary?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        styles.button,
        primary && [styles.primary, { backgroundColor: theme.sim.accent }],
        pressed && styles.pressed,
      ]}
    >
      <Glyph icon={icon} color={primary ? theme.sim.onAccent : theme.text} />
    </Pressable>
  );
}

/** Шкала событий: метка на каждом событии, бегунок — часы показа; палец перематывает. */
function Scrubber({ plan, playback, theme, valueText }: { plan: Plan; playback: Playback; theme: Theme; valueText: string }) {
  const width = useSharedValue(0);
  const { clock, scrub } = playback;
  const duration = plan.durationMs;
  const toMs = (x: number, w: number) => {
    "worklet";
    return w > 0 ? (x / w) * duration : 0;
  };
  const pan = usePanGesture({
    minDistance: 0,
    onBegin: (e) => {
      "worklet";
      scrub(toMs(e.x, width.value), false);
    },
    onUpdate: (e) => {
      "worklet";
      scrub(toMs(e.x, width.value), false);
    },
    onFinalize: (e) => {
      "worklet";
      scrub(toMs(e.x, width.value), true);
    },
  });
  const thumb = useAnimatedStyle(() => ({
    transform: [{ translateX: (Math.min(clock.value, duration) / duration) * width.value - THUMB / 2 }],
  }));
  const fill = useAnimatedStyle(() => ({ width: (Math.min(clock.value, duration) / duration) * width.value }));

  const stride = Math.max(1, Math.ceil(plan.events.length / MAX_TICKS));
  const ticks = plan.events.filter((_, i) => i % stride === 0);
  const onAction = (e: AccessibilityActionEvent) => playback.step(e.nativeEvent.actionName === "increment" ? 1 : -1);

  return (
    <GestureDetector gesture={pan}>
      <View
        style={styles.scrubber}
        onLayout={(e) => {
          width.value = e.nativeEvent.layout.width;
        }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t("sim.scrub")}
        accessibilityValue={{ text: valueText }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={onAction}
      >
        <View style={[styles.track, { backgroundColor: theme.sim.track }]}>
          <Animated.View style={[styles.trackFill, { backgroundColor: theme.sim.accent }, fill]} />
        </View>
        {ticks.map((e) => (
          <View key={e.seq} style={[styles.tick, { left: `${(e.ms / duration) * 100}%`, backgroundColor: theme.sim.tick }]} />
        ))}
        <Animated.View style={[styles.thumb, { backgroundColor: theme.sim.accent, borderColor: theme.background }, thumb]} />
      </View>
    </GestureDetector>
  );
}

export function eventText(plan: Plan, cursor: number, short = false) {
  const total = plan.events.length;
  const event = cursor >= 0 ? plan.events[cursor] : undefined;
  const status = event
    ? t(short ? "sim.eventShort" : "sim.event", { n: cursor + 1, total, time: formatSimTime(event.tUs) })
    : t("sim.start", { total });
  const detail = event ? t("sim.eventText", { device: event.device, text: formatReason(event.reason, NETSIM_I18N_RU) }) : "";
  return { status, detail };
}

export function PlaybackControls({ plan, playback, compact, onDetails }: {
  plan: Plan; playback: Playback; compact: boolean; onDetails: () => void;
}) {
  const theme = useTheme();
  const { cursor, playing, ended, speed } = playback.view;
  const { height, width, fontScale } = useWindowDimensions();
  const horizontal = height < 540 && width >= 600;
  const { status, detail } = eventText(plan, cursor, horizontal || width < 360 * fontScale);

  return (
    <View style={[styles.root, { borderTopColor: theme.sim.track }, horizontal && styles.horizontal]}>
      <View style={horizontal && styles.timeline}>
        <Pressable onPress={onDetails} style={styles.info} accessibilityRole="button">
          <Text style={[styles.status, { color: theme.text }]} accessibilityLiveRegion="polite">{status}</Text>
          <Text style={[styles.details, { color: theme.sim.accent }]}>{t("sim.details")}</Text>
        </Pressable>
        {!compact && <Text style={[styles.detail, { color: theme.muted }]} numberOfLines={3}>{detail}</Text>}
        <Scrubber plan={plan} playback={playback} theme={theme} valueText={status} />
      </View>
      <View style={styles.row}>
        <IconButton icon="back" label={t("sim.stepBack")} onPress={() => playback.step(-1)} theme={theme} />
        <IconButton
          icon={playing ? "pause" : "play"}
          label={t(playing ? "sim.pause" : ended ? "sim.restart" : "sim.play")}
          onPress={playback.togglePlay}
          theme={theme}
          primary
        />
        <IconButton icon="forward" label={t("sim.stepForward")} onPress={() => playback.step(1)} theme={theme} />
        <Pressable
          onPress={playback.cycleSpeed}
          accessibilityRole="button"
          accessibilityLabel={t("sim.speedA11y", { n: formatSpeed(speed) })}
          hitSlop={6}
          style={({ pressed }) => [styles.button, styles.speed, { borderColor: theme.sim.track }, pressed && styles.pressed]}
        >
          <Text style={[styles.speedText, { color: theme.text }]}>{formatSpeed(speed)}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: 16, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth },
  horizontal: { flexDirection: "row", alignItems: "center", gap: 16, paddingBottom: 0 },
  timeline: { flex: 1 },
  info: { flexDirection: "row", minHeight: 40, alignItems: "center", justifyContent: "space-between", gap: 6 },
  details: { fontSize: 14, fontWeight: "600" },
  status: { flexShrink: 1, fontSize: 15, fontWeight: "600", fontVariant: ["tabular-nums"] },
  // Три строки места всегда — панель не прыгает от длины текста.
  detail: { fontSize: 14, lineHeight: 19, minHeight: 57 },
  scrubber: { height: TRACK_H, justifyContent: "center", marginHorizontal: THUMB / 2 },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  trackFill: { height: 4 },
  tick: { position: "absolute", top: TRACK_H / 2 + 6, width: 1, height: 6, marginLeft: -0.5 },
  thumb: { position: "absolute", left: 0, top: (TRACK_H - THUMB) / 2, width: THUMB, height: THUMB, borderRadius: THUMB / 2, borderWidth: 2 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 16 },
  button: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  primary: { width: 56, height: 56, borderRadius: 28 },
  pressed: { opacity: 0.6 },
  glyph: { flexDirection: "row", alignItems: "center" },
  speed: { width: 64, borderWidth: 1.5 },
  speedText: { fontSize: 15, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
