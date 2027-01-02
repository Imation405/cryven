// Чистая логика демо (работает и в JS, и в UI-потоке как worklet): траектории точек и счётчик кадров.

/** Точка i из n в момент t (с) на поле width×height: фигура Лиссажу, у каждой точки своя. */
export function dotPosition(i: number, n: number, t: number, width: number, height: number, r: number): { x: number; y: number } {
  "worklet";
  const ax = 1 + (i % 5);
  const ay = 1 + ((i * 3) % 7);
  const phase = (2 * Math.PI * i) / n;
  const speed = 0.35;
  return {
    x: width / 2 + Math.max(0, width / 2 - r) * Math.sin(ax * speed * t + phase),
    y: height / 2 + Math.max(0, height / 2 - r) * Math.cos(ay * speed * t + phase),
  };
}

export interface FpsWindow {
  frames: number;
  elapsedMs: number;
  worstMs: number;
}

export const EMPTY_WINDOW: FpsWindow = { frames: 0, elapsedMs: 0, worstMs: 0 };

/**
 * Учёт одного кадра длиной dtMs. Раз в windowMs выдаёт итог окна: кадров в секунду и самый долгий кадр.
 * Кадры дольше 1 с (приложение было свёрнуто) не учитываются.
 */
export function fpsTick(w: FpsWindow, dtMs: number, windowMs = 500): { window: FpsWindow; report: { fps: number; worstMs: number } | null } {
  "worklet";
  if (!(dtMs > 0) || dtMs > 1000) return { window: w, report: null };
  const next = { frames: w.frames + 1, elapsedMs: w.elapsedMs + dtMs, worstMs: Math.max(w.worstMs, dtMs) };
  if (next.elapsedMs < windowMs) return { window: next, report: null };
  return {
    window: EMPTY_WINDOW,
    report: { fps: Math.round((next.frames * 1000) / next.elapsedMs), worstMs: Math.round(next.worstMs) },
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  "worklet";
  return Math.min(hi, Math.max(lo, v));
}
