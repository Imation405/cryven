import { describe, expect, it } from "vitest";
import { advance, clockAt, eventIndexAt, nearestIndex, nextSpeed, scrubTo, SPEEDS, stepFrom, stepTarget } from "./timeline";

// Время показа событий: два события в один момент (2 и 3), как отправка и решение в трассе.
const MS = [500, 1200, 1900, 1900, 3000];

describe("eventIndexAt — последнее случившееся событие", () => {
  it("до первого — -1; ровно в момент события — оно; у одинаковых времён — последнее", () => {
    expect(eventIndexAt(MS, 0)).toBe(-1);
    expect(eventIndexAt(MS, 499.9)).toBe(-1);
    expect(eventIndexAt(MS, 500)).toBe(0);
    expect(eventIndexAt(MS, 1199)).toBe(0);
    expect(eventIndexAt(MS, 1900)).toBe(3);
    expect(eventIndexAt(MS, 2999)).toBe(3);
    expect(eventIndexAt(MS, 1e9)).toBe(4);
    expect(eventIndexAt([], 100)).toBe(-1);
  });
});

describe("clockAt — часы для курсора", () => {
  it("начало — 0, событие — его время, за пределами — последнее", () => {
    expect(clockAt(MS, -1)).toBe(0);
    expect(clockAt(MS, 0)).toBe(500);
    expect(clockAt(MS, 3)).toBe(1900);
    expect(clockAt(MS, 99)).toBe(3000);
    expect(clockAt([], 0)).toBe(0);
  });
});

describe("stepTarget — шаг вперёд и назад", () => {
  it("вперёд — следующее событие, в том числе в тот же момент; в конце — остаётся", () => {
    expect(stepTarget(MS, -1, 0, 1)).toBe(0);
    expect(stepTarget(MS, 2, 1900, 1)).toBe(3);
    expect(stepTarget(MS, 0, 900, 1)).toBe(1);
    expect(stepTarget(MS, 4, 3000, 1)).toBe(4);
    expect(stepTarget(MS, 4, 4000, 1)).toBe(4);
  });

  it("назад ровно с события — предыдущее; из начала — никуда", () => {
    expect(stepTarget(MS, 3, 1900, -1)).toBe(2);
    expect(stepTarget(MS, 0, 500, -1)).toBe(-1);
    expect(stepTarget(MS, -1, 0, -1)).toBe(-1);
    expect(stepTarget(MS, -1, 300, -1)).toBe(-1);
  });

  it("назад посреди передачи — сначала к текущему событию", () => {
    expect(stepTarget(MS, 1, 1500, -1)).toBe(1);
    expect(stepTarget(MS, 4, 4000, -1)).toBe(4);
  });

  it("событий нет — всегда начало", () => {
    expect(stepTarget([], -1, 0, 1)).toBe(-1);
    expect(stepTarget([], -1, 100, -1)).toBe(-1);
  });
});

describe("nearestIndex — ближайшая точка шкалы для перемотки", () => {
  it("ближе к началу — -1; иначе ближайшее событие; у одного момента — первое из группы", () => {
    expect(nearestIndex(MS, 0)).toBe(-1);
    expect(nearestIndex(MS, 249)).toBe(-1);
    expect(nearestIndex(MS, 260)).toBe(0);
    expect(nearestIndex(MS, 849)).toBe(0);
    expect(nearestIndex(MS, 851)).toBe(1);
    expect(nearestIndex(MS, 1700)).toBe(2);
    expect(nearestIndex(MS, 2100)).toBe(2);
    expect(nearestIndex(MS, 2600)).toBe(4);
    expect(nearestIndex(MS, 1e9)).toBe(4);
  });

  it("ровно посередине — более раннее", () => {
    expect(nearestIndex(MS, 250)).toBe(-1);
    expect(nearestIndex(MS, 850)).toBe(0);
  });

  it("событий нет — начало", () => {
    expect(nearestIndex([], 500)).toBe(-1);
  });
});

describe("stepFrom — шаг кнопкой ставит часы ровно на событие", () => {
  it("вперёд и назад — курсор и время события; назад из начала — начало", () => {
    expect(stepFrom(MS, { cursor: 1, clock: 1500 }, 1)).toEqual({ cursor: 2, clock: 1900 });
    expect(stepFrom(MS, { cursor: 1, clock: 1500 }, -1)).toEqual({ cursor: 1, clock: 1200 });
    expect(stepFrom(MS, { cursor: 3, clock: 1900 }, -1)).toEqual({ cursor: 2, clock: 1900 });
    expect(stepFrom(MS, { cursor: 0, clock: 500 }, -1)).toEqual({ cursor: -1, clock: 0 });
  });

  it("вперёд с последнего события — на месте, даже в паузе после него", () => {
    const end = { cursor: 4, clock: 4200 };
    expect(stepFrom(MS, end, 1)).toBe(end);
    expect(stepFrom(MS, end, -1)).toEqual({ cursor: 4, clock: 3000 });
  });

  it("шаг вперёд, затем назад возвращает то же положение", () => {
    for (let c = -1; c < MS.length - 1; c++) {
      const at = { cursor: c, clock: clockAt(MS, c) };
      expect(stepFrom(MS, stepFrom(MS, at, 1), -1)).toEqual(at);
    }
  });
});

describe("scrubTo — перемотка пальцем", () => {
  it("палец на шкале — точное время, курсор по нему; за краями — края", () => {
    expect(scrubTo(MS, 4500, 1500, false)).toEqual({ cursor: 1, clock: 1500 });
    expect(scrubTo(MS, 4500, -20, false)).toEqual({ cursor: -1, clock: 0 });
    expect(scrubTo(MS, 4500, 9999, false)).toEqual({ cursor: 4, clock: 4500 });
  });

  it("отпустили — ровно на ближайшее событие или в начало", () => {
    expect(scrubTo(MS, 4500, 1700, true)).toEqual({ cursor: 2, clock: 1900 });
    expect(scrubTo(MS, 4500, 100, true)).toEqual({ cursor: -1, clock: 0 });
    expect(scrubTo(MS, 4500, 9999, true)).toEqual({ cursor: 4, clock: 3000 });
  });
});

describe("advance — ход часов", () => {
  it("с учётом скорости; в конце — стоп ровно на длине", () => {
    expect(advance(100, 16, 1, 1000)).toEqual({ clock: 116, ended: false });
    expect(advance(100, 16, 0.25, 1000)).toEqual({ clock: 104, ended: false });
    expect(advance(100, 16, 4, 1000)).toEqual({ clock: 164, ended: false });
    expect(advance(990, 16, 1, 1000)).toEqual({ clock: 1000, ended: true });
    expect(advance(1000, 0, 1, 1000)).toEqual({ clock: 1000, ended: true });
  });

  it("отрицательный шаг кадра не отматывает назад", () => {
    expect(advance(100, -50, 1, 1000)).toEqual({ clock: 100, ended: false });
  });
});

describe("nextSpeed — скорость по кругу", () => {
  it("0,25× → … → 4× → 0,25×; незнакомая — 1×", () => {
    expect(SPEEDS).toEqual([0.25, 0.5, 1, 2, 4]);
    const seen = [0.25];
    for (let i = 0; i < SPEEDS.length; i++) seen.push(nextSpeed(seen.at(-1)!));
    expect(seen).toEqual([0.25, 0.5, 1, 2, 4, 0.25]);
    expect(nextSpeed(3)).toBe(1);
  });
});
