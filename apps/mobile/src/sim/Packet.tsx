// Точка-пакет одной дорожки — общая для схемы и лестницы.
import { Circle, Group } from "@shopify/react-native-skia";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";
import type { Theme } from "../theme";
import type { PlanTx } from "./plan";
import { PLAYBACK } from "./plan";
import { slotState } from "./playback";

const DROP_FADE_MS = PLAYBACK.dropFadeMs;

/** Точка одной дорожки: положение, прозрачность и цвет считаются на UI-потоке из часов. */
export function Packet({ slot, clock, colors, r = 7 }: { slot: PlanTx[]; clock: SharedValue<number>; colors: Theme["sim"]["packet"]; r?: number }) {
  const state = useDerivedValue(() => slotState(slot, clock.value, DROP_FADE_MS));
  const cx = useDerivedValue(() => state.value.x);
  const cy = useDerivedValue(() => state.value.y);
  const opacity = useDerivedValue(() => state.value.alpha);
  const color = useDerivedValue(() => colors[state.value.color]);
  return (
    <Group opacity={opacity}>
      <Circle cx={cx} cy={cy} r={r * 2} color={color} opacity={0.25} />
      <Circle cx={cx} cy={cy} r={r} color={color} />
    </Group>
  );
}
