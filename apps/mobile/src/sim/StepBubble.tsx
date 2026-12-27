// Значок, подпись и выноска следуют за одной и той же точкой холста.
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import type { Theme } from "../theme";
import { bubbleWidth, placeBubble, sideBubble, toScreen } from "./bubble";

const TAIL = 10;

export function StepBubble({ text, at, origin, width, height, vertical, theme }: {
  /** Текст причины; пусто — облачка нет. */
  text: string;
  /** Устройство в координатах схемы. */
  at: { x: number; y: number } | null;
  origin: Readonly<SharedValue<ReturnType<typeof toScreen>>>;
  width: number;
  height: number;
  vertical: boolean;
  theme: Theme;
}) {
  const { fontScale } = useWindowDimensions();
  const box = useSharedValue({ w: 0, h: 0 });

  const point = useDerivedValue(() => {
    if (!at) return null;
    const { x, y, scale } = origin.value;
    return { x: x + at.x * scale, y: y + at.y * scale, scale };
  });
  const maxWidth = useDerivedValue(() => {
    const p = point.value;
    return p ? bubbleWidth(p.x, p.scale, width, vertical, fontScale) : 0;
  });
  const place = useDerivedValue(() => {
    const p = point.value;
    const { w, h } = box.value;
    if (!p || !maxWidth.value || w <= 0 || h <= 0 || p.x < 0 || p.x > width || p.y < 0 || p.y > height) return null;
    if (vertical) return sideBubble(p.x, p.y, p.scale, w, h, width, height);
    const b = placeBubble(p.x, p.y, p.scale, w, h, width, height);
    return b ? { ...b, tailY: b.above ? h : 0 } : null;
  });
  const bubbleStyle = useAnimatedStyle(() => {
    const b = place.value;
    return {
      maxWidth: maxWidth.value || 320,
      opacity: b ? 1 : 0,
      transform: [{ translateX: b?.left ?? 0 }, { translateY: b?.top ?? 0 }],
    };
  });
  const tailStyle = useAnimatedStyle(() => {
    const b = place.value;
    return { left: (b?.tailX ?? 0) - TAIL / 2 - 1, top: (b?.tailY ?? 0) - TAIL / 2 - 1 };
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
        <Text style={[styles.text, { color: theme.text }]}>
          {text}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bubble: { position: "absolute", left: 0, top: 0, borderWidth: 1.5, borderRadius: 10, pointerEvents: "none" },
  inner: { borderRadius: 9, paddingHorizontal: 10, paddingVertical: 7 },
  tail: { position: "absolute", width: TAIL, height: TAIL, borderWidth: 1.5, transform: [{ rotate: "45deg" }] },
  text: { fontSize: 14, lineHeight: 19 },
});
