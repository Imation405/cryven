import { describe, expect, it } from "vitest";
import { clamp, dotPosition, EMPTY_WINDOW, fpsTick, type FpsWindow } from "./motion";

describe("dotPosition", () => {
  it("точка не выходит за поле с учётом радиуса", () => {
    for (let i = 0; i < 30; i++) for (let t = 0; t < 60; t += 0.37) {
      const { x, y } = dotPosition(i, 30, t, 400, 300, 10);
      expect(x).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(x).toBeLessThanOrEqual(390 + 1e-9);
      expect(y).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(y).toBeLessThanOrEqual(290 + 1e-9);
    }
  });

  it("точки в начале разнесены, поле нулевого размера — центр", () => {
    const start = Array.from({ length: 30 }, (_, i) => dotPosition(i, 30, 0, 400, 300, 10));
    expect(new Set(start.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)).size).toBe(30);
    expect(dotPosition(3, 30, 5, 0, 0, 10)).toEqual({ x: 0, y: 0 });
  });
});

describe("fpsTick", () => {
  function run(frames: number[], windowMs = 500) {
    let w: FpsWindow = EMPTY_WINDOW;
    const reports = [];
    for (const dt of frames) {
      const step = fpsTick(w, dt, windowMs);
      w = step.window;
      if (step.report) reports.push(step.report);
    }
    return reports;
  }

  it("60 кадров по 16,67 мс — 60 к/с раз в полсекунды", () => {
    const reports = run(Array<number>(60).fill(1000 / 60));
    expect(reports).toEqual([{ fps: 60, worstMs: 17 }, { fps: 60, worstMs: 17 }]);
  });

  it("долгий кадр виден как худший, частота падает", () => {
    const reports = run([...Array<number>(20).fill(16), 100, ...Array<number>(20).fill(16)]);
    expect(reports[0]).toEqual({ fps: 52, worstMs: 100 }); // 26 кадров за 500 мс
  });

  it("пропуски и паузы (свёрнутое приложение) не считаются", () => {
    expect(run([0, -5, Number.NaN, 5000])).toEqual([]);
    expect(run([...Array<number>(30).fill(20), 5000])).toEqual([{ fps: 50, worstMs: 20 }]);
  });

  it("clamp", () => {
    expect(clamp(5, 0.5, 4)).toBe(4);
    expect(clamp(0.1, 0.5, 4)).toBe(0.5);
    expect(clamp(2, 0.5, 4)).toBe(2);
  });
});
