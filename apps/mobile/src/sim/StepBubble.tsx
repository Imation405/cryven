// B0.6: «облачко» над устройством текущего события с текстом причины. Положение считается в UI-потоке
// из тех же сдвига и масштаба, что у холста, поэтому облачко едет вместе со схемой.
import { useEffect } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import type { Theme } from "../theme";
import { BUBBLE, placeBubble, sideBubble, toScreen } from "./bubble";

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
  const target = useSharedValue(at);
  const box = useSharedValue({ w: 0, h: 0 });
  useEffect(() => {
    target.value = at;
  }, [at, target]);

  const point = useDerivedValue(() => {
    const d = target.value;
    if (!d) return null;
    const { x, y, scale } = origin.value;
    return { x: x + d.x * scale, y: y + d.y * scale, scale };
  });
  const place = useDerivedValue(() => {
    const p = point.value;
    const { w, h } = box.value;
    if (!p || w <= 0 || p.x < 0 || p.x > width || p.y < 0 || p.y > height) return null;
    if (vertical) return sideBubble(p.x, p.y, p.scale, w, h, width, height);
    const b = placeBubble(p.x, p.y, p.scale, w, h, width, height);
    if (b.above && b.top + h > p.y - BUBBLE.iconHalf * p.scale) return null;
    return { ...b, tailY: b.above ? h : 0 };
  });
  const bubbleStyle = useAnimatedStyle(() => {
    const b = place.value;
    const p = point.value;
    const space = vertical && p ? width - p.x - 32 * p.scale - BUBBLE.gap : width - BUBBLE.margin;
    return {
      maxWidth: Math.max(128, Math.min(290, space - BUBBLE.margin - 1)),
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
        <Text style={[styles.text, { color: theme.text }]} numberOfLines={Math.max(1, Math.floor(((vertical ? height : height / 2 - 52) - 18) / (19 * fontScale)))}>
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
