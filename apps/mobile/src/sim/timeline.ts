// B0.3: управление временем. Картинка — чистая функция часов показа (playback.ts), поэтому шаг назад
// и перемотка восстанавливают её точно: достаточно поставить часы на время события.
// «Курсор» — номер текущего события (-1 — начало, до первого события); у событий в один момент
// часы одинаковые, а курсор различает их (нужно для текста причины и таблиц, B0.6).

/** Скорости проигрывания по кругу кнопки. */
export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

/** Номер последнего события, случившегося к моменту t (времена не убывают); -1 — ещё ни одного. */
export function eventIndexAt(eventMs: readonly number[], t: number): number {
  "worklet";
  let lo = 0;
  let hi = eventMs.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (eventMs[mid]! <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** Часы, на которые ставит курсор: время события, а для начала — ноль. */
export function clockAt(eventMs: readonly number[], cursor: number): number {
  "worklet";
  return cursor < 0 ? 0 : eventMs[Math.min(cursor, eventMs.length - 1)] ?? 0;
}

/**
 * Куда шагнуть из текущего положения. Вперёд — следующее событие. Назад — если часы стоят между
 * событиями (кадр в пути), сначала к текущему событию, иначе к предыдущему; из начала никуда.
 */
export function stepTarget(eventMs: readonly number[], cursor: number, clock: number, dir: 1 | -1): number {
  "worklet";
  const last = eventMs.length - 1;
  if (dir > 0) return Math.min(cursor + 1, last);
  if (cursor >= 0 && clock > clockAt(eventMs, cursor)) return cursor;
  return Math.max(cursor - 1, -1);
}

/** Ближайшая к моменту t точка шкалы: начало (-1, время 0) или событие; при равенстве — более раннее. */
export function nearestIndex(eventMs: readonly number[], t: number): number {
  "worklet";
  let best = -1;
  let bestDist = Math.abs(t);
  // Ближайшее — одно из двух соседей t: последнее до t и первое после.
  const before = eventIndexAt(eventMs, t);
  for (const i of [before, before + 1]) {
    if (i < 0 || i >= eventMs.length) continue;
    // У одинаковых времён берём первое событие группы.
    let first = i;
    while (first > 0 && eventMs[first - 1] === eventMs[i]) first--;
    const d = Math.abs(eventMs[first]! - t);
    if (d < bestDist) {
      best = first;
      bestDist = d;
    }
  }
  return best;
}

/** Положение на шкале: курсор и часы показа. */
export interface Position {
  cursor: number;
  clock: number;
}

/** Шаг кнопкой. Вперёд с последнего события — на месте (часы могут быть уже в паузе после него). */
export function stepFrom(eventMs: readonly number[], at: Position, dir: 1 | -1): Position {
  "worklet";
  const target = stepTarget(eventMs, at.cursor, at.clock, dir);
  if (dir > 0 && target === at.cursor) return at;
  return { cursor: target, clock: clockAt(eventMs, target) };
}

/** Перемотка пальцем к моменту ms: пока палец на шкале — точно туда, отпустили (snap) — к ближайшему событию. */
export function scrubTo(eventMs: readonly number[], durationMs: number, ms: number, snap: boolean): Position {
  "worklet";
  const t = Math.min(Math.max(ms, 0), durationMs);
  if (!snap) return { cursor: eventIndexAt(eventMs, t), clock: t };
  const cursor = nearestIndex(eventMs, t);
  return { cursor, clock: clockAt(eventMs, cursor) };
}

/** Ход часов за кадр с учётом скорости; в конце часы останавливаются. */
export function advance(clock: number, dtMs: number, speed: number, durationMs: number): { clock: number; ended: boolean } {
  "worklet";
  const next = clock + Math.max(0, dtMs) * speed;
  return next >= durationMs ? { clock: durationMs, ended: true } : { clock: next, ended: false };
}

/** Следующая скорость по кругу; незнакомая скорость — 1×. */
export function nextSpeed(speed: number): number {
  const i = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
  return i < 0 ? 1 : SPEEDS[(i + 1) % SPEEDS.length]!;
}
