// B0.1: 30 точек на Skia, движение — на UI-потоке (Reanimated), масштаб и сдвиг — жестами.
import { Canvas, Circle, Group } from "@shopify/react-native-skia";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from "react-native-gesture-handler";
import { useAnimatedReaction, useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { clamp, dotPosition, EMPTY_WINDOW, fpsTick } from "./motion";

export const DOTS = 30;
const R = 10;
const PALETTE = ["#2f80ed", "#27ae60", "#f2994a", "#eb5757", "#9b51e0", "#00a6a6"];

function Dot({ i, time, size }: { i: number; time: SharedValue<number>; size: SharedValue<{ width: number; height: number }> }) {
  const cx = useDerivedValue(() => dotPosition(i, DOTS, time.value, size.value.width, size.value.height, R).x);
  const cy = useDerivedValue(() => dotPosition(i, DOTS, time.value, size.value.width, size.value.height, R).y);
  return <Circle cx={cx} cy={cy} r={R} color={PALETTE[i % PALETTE.length]!} />;
}

export function DotsDemo() {
  const theme = useTheme();
  const time = useSharedValue(0);
  const size = useSharedValue({ width: 0, height: 0 });
  const fpsWindow = useSharedValue(EMPTY_WINDOW);
  const report = useSharedValue<{ fps: number; worstMs: number } | null>(null);
  const [shown, setShown] = useState<{ fps: number; worstMs: number } | null>(null);

  useFrameCallback((frame) => {
    time.value = frame.timeSinceFirstFrame / 1000;
    const step = fpsTick(fpsWindow.value, frame.timeSincePreviousFrame ?? 0);
    fpsWindow.value = step.window;
    if (step.report) report.value = step.report;
  });
  useAnimatedReaction(() => report.value, (r) => {
    if (r) scheduleOnRN(setShown, r);
  });

  // Масштаб и сдвиг поля
  const scale = useSharedValue(1);
  const startScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const start = useSharedValue({ x: 0, y: 0 });
  const pan = usePanGesture({
    onActivate: () => {
      "worklet";
      start.value = { x: tx.value, y: ty.value };
    },
    onUpdate: (e) => {
      "worklet";
      tx.value = start.value.x + e.translationX;
      ty.value = start.value.y + e.translationY;
    },
  });
  const pinch = usePinchGesture({
    onActivate: () => {
      "worklet";
      startScale.value = scale.value;
    },
    onUpdate: (e) => {
      "worklet";
      scale.value = clamp(startScale.value * e.scale, 0.5, 4);
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch);
  const transform = useDerivedValue(() => [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }]);
  const origin = useDerivedValue(() => ({ x: size.value.width / 2, y: size.value.height / 2 }));

  return (
    <View style={styles.root}>
      <Text style={[styles.stats, { color: theme.text }]} accessibilityLiveRegion="polite">
        {shown ? `${t("demo.fps", { fps: shown.fps })} · ${t("demo.worst", { ms: shown.worstMs })}` : t("demo.waiting")}
      </Text>
      <GestureDetector gesture={gesture}>
        <Canvas style={styles.canvas} onSize={size}>
          <Group transform={transform} origin={origin}>
            {Array.from({ length: DOTS }, (_, i) => <Dot key={i} i={i} time={time} size={size} />)}
          </Group>
        </Canvas>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stats: { fontVariant: ["tabular-nums"], paddingHorizontal: 16, paddingVertical: 8, fontSize: 16 },
  canvas: { flex: 1 },
});
