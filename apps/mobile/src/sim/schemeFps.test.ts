import { describe, expect, it } from "vitest";
import { NO_SAMPLES, restartSchemeFps, schemeTick, type SchemeFps } from "./schemeFps";

function play(stats: SchemeFps, frames: number, dt = 20) {
  for (let i = 0; i < frames; i++) stats = schemeTick(stats, true, dt);
  return stats;
}

describe("замер частоты кадров схемы", () => {
  it("сохраняет последний замер при повторах из других вкладок до новой полной секунды схемы", () => {
    const first = play(NO_SAMPLES, 96); // готовая секунда + 900 мс
    let stats = first;
    for (let i = 0; i < 3; i++) {
      stats = schemeTick(restartSchemeFps(stats), false, 16);
      expect(stats.report).toEqual({ fps: 50, worstMs: 20, previousRun: true });
    }
    const partial = play(stats, 25, 40); // один интервал пропущен, ещё 960 мс
    expect(partial.report).toEqual(stats.report);
    expect(schemeTick(partial, true, 40).report).toEqual({ fps: 25, worstMs: 40 });
  });

  it("не выдаёт частичный замер за готовый после запуска с начала", () => {
    const restarted = restartSchemeFps(play(NO_SAMPLES, 46));
    expect(play(restarted, 10).report).toBeNull();
  });

  it("учитывает задержки в полном окне и сохраняет результат при открытии меню", () => {
    const partial = play(NO_SAMPLES, 46); // первый интервал пропускаем, затем 900 мс
    expect(partial.report).toBeNull();
    const done = schemeTick(partial, true, 100);
    expect(done.report).toEqual({ fps: 46, worstMs: 100 });
    expect(schemeTick(done, false, 500).report).toEqual(done.report);
  });

  it("не склеивает части секунд до и после паузы или смены вкладки", () => {
    const paused = schemeTick(play(NO_SAMPLES, 49), false, 16);
    const resumed = schemeTick(paused, true, 800);
    expect(play(resumed, 49).report).toBeNull();
    expect(play(resumed, 50).report).toEqual({ fps: 50, worstMs: 20 });
  });

  it("после сворачивания ждёт новое окно, не смешивая его с прошлым", () => {
    const gap = schemeTick(play(NO_SAMPLES, 100), true, 3000);
    expect(play(gap, 24, 40).report).toEqual({ fps: 50, worstMs: 20 });
    expect(play(gap, 25, 40).report).toEqual({ fps: 25, worstMs: 40 });
  });
});
