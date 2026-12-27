// B0.4: лестница — столбцы участников, стрелки кадров с подписями. Часы — общие со схемой:
// линия «сейчас», будущее притушено, по стрелке бежит та же точка. Нажатие на стрелку — к её отправке.
import { Canvas, Line, Path, vec } from "@shopify/react-native-skia";
import { useCallback, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { GestureDetector, useTapGesture } from "react-native-gesture-handler";
import Animated, { scrollTo, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useScrollOffset, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { arrowHead, buildLadder, hitArrow, ladderScroll, ladderY, type Ladder, type LadderArrow, type LadderPosition } from "./ladder";
import { Packet } from "./Packet";
import type { Plan } from "./plan";
import { frameLabel } from "./text";
import type { Playback } from "./usePlayback";

const HEADER_H = 28;
const NAME_W = 96;
const CROSS = 6;

export function LadderView({ visible, plan, playback, selected, onSelect }: {
  visible: boolean;
  plan: Plan;
  playback: Playback;
  /** txId выбранной стрелки. */
  selected: number | null;
  onSelect: (arrow: LadderArrow) => void;
}) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const ladder = useMemo(() => (width > 0 ? buildLadder(plan, width, (tx) => frameLabel(tx.summary)) : null), [plan, width]);
  const names = useMemo(() => new Map(plan.devices.map((d) => [d.id, d.name])), [plan]);

  // Прокрутка следует за часами на UI-потоке.
  const { clock, playing } = playback;
  const { cursor } = playback.view;
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scrollRef);
  const viewH = useSharedValue(0);
  const contentH = useSharedValue(0);
  const last = useSharedValue<LadderPosition | null>(null);
  useAnimatedReaction(
    () => visible ? { clock: clock.value, cursor, viewH: viewH.value, contentH: contentH.value } : null,
    (now) => {
      // offset читаем только здесь: ручная прокрутка на паузе не запускает реакцию.
      const update = ladderScroll(now, last.value, offset.value, playing.value);
      if (!update) return;
      last.value = update.position;
      if (update.target !== null) scrollTo(scrollRef, 0, update.target, false);
    },
  );
  const nowStyle = useAnimatedStyle(() => ({ transform: [{ translateY: ladderY(clock.value) }] }));

  // Нажатие: координаты — в содержимом прокрутки; стрелку ищем на JS-потоке по последней лестнице.
  const latest = useRef<{ ladder: Ladder | null; onSelect: typeof onSelect }>({ ladder, onSelect });
  latest.current = { ladder, onSelect };
  const handleTap = useCallback((x: number, y: number) => {
    const { ladder: l, onSelect: select } = latest.current;
    if (!l) return;
    const i = hitArrow(l.arrows, x, y);
    if (i >= 0) select(l.arrows[i]!);
  }, []);
  const tap = useTapGesture({
    onActivate: (e) => {
      "worklet";
      scheduleOnRN(handleTap, e.x, e.y);
    },
  });

  return (
    <View style={styles.root} onLayout={({ nativeEvent: { layout } }) => {
      if (layout.width > 0) setWidth(Math.round(layout.width));
    }}>
      <View style={styles.header}>
        {ladder?.columns.map((c) => (
          <Text key={c.id} numberOfLines={1} style={[styles.name, { left: c.x - NAME_W / 2, color: theme.text }]}>{c.name}</Text>
        ))}
      </View>
      <Animated.ScrollView
        ref={scrollRef}
        style={styles.scroll}
        onLayout={(e) => { viewH.value = e.nativeEvent.layout.height; }}
        onContentSizeChange={(_, height) => { contentH.value = height; }}
      >
        {ladder && (
          <GestureDetector gesture={tap}>
            <View style={[styles.content, { width: ladder.width, height: ladder.height }]}>
              {visible && <Canvas style={StyleSheet.absoluteFill}>
                {ladder.columns.map((c) => (
                  <Line key={c.id} p1={vec(c.x, 0)} p2={vec(c.x, ladder.height)} color={theme.sim.track} strokeWidth={1.5} />
                ))}
                {ladder.arrows.map((a) => {
                  const color = theme.sim.packet[a.protocol];
                  const stroke = a.txId === selected ? 4 : 2;
                  return a.dropped ? (
                    <Path
                      key={a.txId}
                      path={`M ${a.x0} ${a.y0} L ${a.x1} ${a.y1} M ${a.x1 - CROSS} ${a.y1 - CROSS} L ${a.x1 + CROSS} ${a.y1 + CROSS} M ${a.x1 - CROSS} ${a.y1 + CROSS} L ${a.x1 + CROSS} ${a.y1 - CROSS}`}
                      color={theme.sim.packet.drop}
                      style="stroke"
                      strokeWidth={stroke}
                    />
                  ) : (
                    <Line key={a.txId} p1={vec(a.x0, a.y0)} p2={vec(a.x1, a.y1)} color={color} strokeWidth={stroke} />
                  );
                })}
                {ladder.arrows.filter((a) => !a.dropped).map((a) => (
                  <Path key={a.txId} path={arrowHead(a)} color={theme.sim.packet[a.protocol]} />
                ))}
                {ladder.slots.map((slot, i) => <Packet key={i} slot={slot} clock={clock} colors={theme.sim.packet} r={5} />)}
              </Canvas>}
              {ladder.arrows.map((a) => (
                <Text
                  key={a.txId}
                  numberOfLines={1}
                  accessible
                  accessibilityRole="button"
                  accessibilityLabel={t("ladder.a11y", { label: a.label, from: names.get(a.from) ?? a.from, to: names.get(a.to) ?? a.to })}
                  accessibilityHint={t("ladder.a11yHint")}
                  aria-selected={a.txId === selected}
                  accessibilityActions={[{ name: "activate" }]}
                  onAccessibilityAction={(e) => {
                    if (e.nativeEvent.actionName === "activate") onSelect(a);
                  }}
                  style={[
                    styles.label,
                    {
                      left: a.labelX,
                      top: a.labelY,
                      width: a.labelW,
                      textAlign: a.x1 >= a.x0 ? "left" : "right",
                      color: a.txId === selected ? theme.text : theme.muted,
                      fontWeight: a.txId === selected ? "700" : "400",
                    },
                  ]}
                >
                  {a.label}
                </Text>
              ))}
              {/* Будущее притушено, линия «сейчас» — по часам. */}
              <Animated.View style={[styles.future, { height: ladder.height, backgroundColor: theme.background }, nowStyle]} />
              <Animated.View style={[styles.now, { backgroundColor: theme.sim.accent }, nowStyle]} />
            </View>
          </GestureDetector>
        )}
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { height: HEADER_H },
  name: { position: "absolute", top: 6, width: NAME_W, textAlign: "center", fontSize: 13, fontWeight: "600" },
  scroll: { flex: 1 },
  content: { overflow: "hidden" },
  label: { position: "absolute", fontSize: 12, lineHeight: 16 },
  future: { position: "absolute", left: 0, right: 0, top: 0, opacity: 0.55, pointerEvents: "none" },
  now: { position: "absolute", left: 0, right: 0, top: -1, height: 2, pointerEvents: "none" },
});
