// B0.3: состояние проигрывания. Часы и курсор живут на UI-потоке (shared values): кадр, шаг
// и перемотка меняют их там же, а React получает только смену курсора и пуск/паузу.
import { useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import { useAnimatedReaction, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import type { Plan } from "./plan";
import { NO_SAMPLES, restartSchemeFps, schemeTick, type SchemeFps } from "./schemeFps";
import { advance, clockAt, eventIndexAt, nextSpeed, scrubTo, stepFrom, type Position } from "./timeline";

export interface PlaybackView {
  /** Текущее событие: -1 — начало. */
  cursor: number;
  playing: boolean;
  /** Часы дошли до конца — кнопка пуска начинает сначала. */
  ended: boolean;
  speed: number;
}

export interface Playback {
  clock: SharedValue<number>;
  playing: SharedValue<boolean>;
  view: PlaybackView;
  /** Времена показа событий (для шкалы). */
  eventMs: readonly number[];
  togglePlay(): void;
  pause(): void;
  /** Меню приостанавливает часы, сохраняя режим воспроизведения. */
  suspend(value: boolean): void;
  schemeReport(): SchemeFps["report"];
  step(dir: 1 | -1): void;
  /** Встать на событие с этим номером (пауза). */
  seek(index: number): void;
  cycleSpeed(): void;
  /** Перемотка пальцем: worklet, вызывается из жеста; `snap` — отпустили, встать на ближайшее событие. */
  scrub: (ms: number, snap: boolean) => void;
}

export function usePlayback(plan: Plan, schemeVisible: boolean, initialCursor = -1): Playback {
  const eventMs = useMemo(() => plan.events.map((e) => e.ms), [plan]);
  const duration = plan.durationMs;
  const clock = useSharedValue(clockAt(eventMs, initialCursor));
  const cursor = useSharedValue(initialCursor);
  const playing = useSharedValue(initialCursor < 0);
  const suspended = useSharedValue(false);
  const speed = useSharedValue(1);
  const [view, setView] = useState<PlaybackView>({ cursor: initialCursor, playing: initialCursor < 0, ended: false, speed: 1 });
  const stats = useSharedValue(NO_SAMPLES);
  const foreground = useSharedValue(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      foreground.value = state === "active";
      if (state !== "active") stats.value = { window: null, report: stats.value.report };
    });
    return () => sub.remove();
  }, [foreground, stats]);

  useFrameCallback((frame) => {
    const running = playing.value && !suspended.value;
    const dt = frame.timeSincePreviousFrame ?? 0;
    const measuring = running && schemeVisible && foreground.value;
    if (measuring || stats.value.window) stats.value = schemeTick(stats.value, measuring, dt);
    if (!running) return;
    const next = advance(clock.value, dt, speed.value, duration);
    clock.value = next.clock;
    cursor.value = eventIndexAt(eventMs, next.clock);
    if (next.ended) playing.value = false;
  });

  // В React — только то, что видно в панели; меняется не чаще смены события.
  const show = (now: Omit<PlaybackView, "speed">) => setView((v) => ({ ...v, ...now }));
  useAnimatedReaction(
    () => ({ cursor: cursor.value, playing: playing.value, ended: clock.value >= duration }),
    (now, prev) => {
      if (prev && now.cursor === prev.cursor && now.playing === prev.playing && now.ended === prev.ended) return;
      scheduleOnRN(show, now);
    },
  );

  const actions = useMemo(() => {
    const moveTo = (at: Position) => {
      "worklet";
      cursor.value = at.cursor;
      clock.value = at.clock;
    };
    const toggle = () => {
      "worklet";
      if (playing.value) {
        playing.value = false;
      } else {
        if (clock.value >= duration) {
          stats.value = restartSchemeFps(stats.value);
          moveTo({ cursor: -1, clock: 0 });
        }
        playing.value = true;
      }
    };
    const stepWorklet = (dir: 1 | -1) => {
      "worklet";
      playing.value = false;
      moveTo(stepFrom(eventMs, { cursor: cursor.value, clock: clock.value }, dir));
    };
    const scrub = (ms: number, snap: boolean) => {
      "worklet";
      playing.value = false;
      moveTo(scrubTo(eventMs, duration, ms, snap));
    };
    const seekWorklet = (index: number) => {
      "worklet";
      playing.value = false;
      moveTo({ cursor: index, clock: clockAt(eventMs, index) });
    };
    return { toggle, stepWorklet, scrub, seekWorklet };
  }, [eventMs, duration, clock, cursor, playing, stats]);

  return {
    clock,
    playing,
    view,
    eventMs,
    togglePlay: () => scheduleOnUI(actions.toggle),
    pause: () => { playing.value = false; },
    suspend: (value) => { suspended.value = value; },
    schemeReport: () => stats.value.report,
    step: (dir) => scheduleOnUI(actions.stepWorklet, dir),
    seek: (index) => scheduleOnUI(actions.seekWorklet, index),
    cycleSpeed: () => {
      const s = nextSpeed(view.speed);
      speed.value = s;
      setView((v) => ({ ...v, speed: s }));
    },
    scrub: actions.scrub,
  };
}
