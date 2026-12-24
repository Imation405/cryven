// B0.6: «облачко» над устройством текущего события с текстом причины. Положение считается в UI-потоке
// из тех же сдвига и масштаба, что у холста, поэтому облачко едет вместе со схемой.
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import type { Theme } from "../theme";
import { placeBubble, toScreen } from "./bubble";
import type { PlanBounds } from "./plan";
import { fitToView } from "./playback";

const TAIL = 10;

export function StepBubble({ text, at, bounds, size, panX, panY, zoom, theme }: {
  /** Текст причины; пусто — облачка нет. */
  text: string;
  /** Устройство в координатах схемы. */
  at: { x: number; y: number } | null;
  bounds: PlanBounds;
  size: SharedValue<{ width: number; height: number }>;
  panX: SharedValue<number>;
  panY: SharedValue<number>;
  zoom: SharedValue<number>;
  theme: Theme;
}) {
  const target = useSharedValue(at);
  const box = useSharedValue({ w: 0, h: 0 });
  useEffect(() => {
    target.value = at;
  }, [at, target]);

  const place = useDerivedValue(() => {
    const d = target.value;
    const { width, height } = size.value;
    if (!d || width <= 0 || box.value.w <= 0) return null;
    const p = toScreen(d.x, d.y, fitToView(bounds, width, height), width, height, panX.value, panY.value, zoom.value);
    return placeBubble(p.x, p.y, p.scale, box.value.w, box.value.h, width, height);
  });
  const bubbleStyle = useAnimatedStyle(() => {
    const b = place.value;
    return b ? { opacity: 1, transform: [{ translateX: b.left }, { translateY: b.top }] } : { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }] };
  });
  const tailStyle = useAnimatedStyle(() => {
    const b = place.value;
    return { left: (b?.tailX ?? 0) - TAIL / 2, top: b && !b.above ? -TAIL / 2 - 1 : box.value.h - TAIL / 2 - 1 };
  });

  if (!text || !at) return null;
  return (
    <Animated.View
      style={[styles.bubble, { backgroundColor: theme.background, borderColor: theme.sim.accent }, bubbleStyle]}
      onLayout={(e) => {
        box.value = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
      }}
    >
      <Animated.View style={[styles.tail, { backgroundColor: theme.background, borderColor: theme.sim.accent }, tailStyle]} />
      <View style={[styles.inner, { backgroundColor: theme.background }]}>
        <Text style={[styles.text, { color: theme.text }]} numberOfLines={4}>{text}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bubble: { position: "absolute", left: 0, top: 0, maxWidth: 260, borderWidth: 1.5, borderRadius: 10, pointerEvents: "none" },
  inner: { borderRadius: 9, paddingHorizontal: 10, paddingVertical: 7 },
  tail: { position: "absolute", width: TAIL, height: TAIL, borderWidth: 1.5, transform: [{ rotate: "45deg" }] },
  text: { fontSize: 13, lineHeight: 17 },
});
