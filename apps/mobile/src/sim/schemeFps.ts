import { EMPTY_WINDOW, fpsTick, type FpsWindow } from "../demo/motion";

export interface SchemeFps {
  window: FpsWindow | null;
  report: { fps: number; worstMs: number; previousRun?: true } | null;
}

export const NO_SAMPLES: SchemeFps = { window: null, report: null };

// Прогон можно перезапустить и из «Таблиц». Сохраняем замер, но не долю секунды.
export function restartSchemeFps(stats: SchemeFps): SchemeFps {
  "worklet";
  return stats.report ? { window: null, report: { ...stats.report, previousRun: true } } : NO_SAMPLES;
}

// Считаем только полные окна активной схемы. Первый интервал после
// паузы/смены вкладки относится к предыдущему экрану, его не берём.
export function schemeTick(stats: SchemeFps, active: boolean, dtMs: number): SchemeFps {
  "worklet";
  if (!active) return stats.window ? { window: null, report: stats.report } : stats;
  if (!stats.window || dtMs > 1000) return { window: EMPTY_WINDOW, report: stats.report };
  const step = fpsTick(stats.window, dtMs, 1000);
  return { window: step.window, report: step.report ?? stats.report };
}
