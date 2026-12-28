import { describe, expect, it } from "vitest";
import { advance, daily, initial, restore, resumeReview, steps, today, validDate, type Progress } from "./progress";

const day = "2026-12-31";
const tomorrow = "2027-01-01";
const guest: Progress = {
  day, start: 0, unlocked: 0, visited: false, profile: { ...initial, minutes: 5 },
};

describe("Гостевой путь", () => {
  it("восстанавливает карточку и сторону, старые и некорректные данные открывают первую", () => {
    const old = { ...guest, unlocked: 4, visited: true };
    const current = { ...old, review: { card: 1, shown: true } };
    expect(resumeReview(restore(JSON.stringify(current))!, 3)).toEqual(current.review);
    expect(resumeReview(old, 3)).toEqual({ card: 0, shown: false });
    expect(resumeReview(current, 1)).toEqual({ card: 0, shown: false });
    expect(advance(current, 4, day).review).toBeUndefined();
  });
  it("закрывает переходы через шаг и требует завершить симуляцию", () => {
    expect(advance(guest, 2, day)).toBe(guest);
    const watch = advance(guest, 0, day);
    expect(advance(watch, 1, day)).toBe(watch);
    const done = advance({ ...watch, visited: true }, 1, day);
    expect(daily(done, day).done).toBe(true);
    expect(advance(done, 0, day)).toBe(done);
    expect(restore(JSON.stringify(done))).toEqual(done);
    expect(daily(done, tomorrow)).toMatchObject({ start: 2, end: 5, done: false });
    expect(advance(done, 2, tomorrow)).toMatchObject({ day: tomorrow, start: 2, unlocked: 3 });
  });
  it("сохраняет завершение даже после перехода в новый год", () => {
    const done = { ...guest, unlocked: steps.length, visited: true };
    expect(daily(done, tomorrow).done).toBe(true);
    expect(advance(done, steps.length, tomorrow)).toBe(done);
  });
  it("учитывает цель, бюджет и близкую дату экзамена", () => {
    expect(daily({ ...guest, profile: initial }, day)).toMatchObject({ end: 5, focus: "simple" });
    expect(daily({ ...guest, profile: { ...initial, goal: "work" } }, day).focus).toBe("practice");
    expect(daily({ ...guest, profile: { ...initial, exam: tomorrow } }, day).focus).toBe("exam");
    expect(today(new Date(2027, 0, 1, 0, 1))).toBe(tomorrow);
    expect(validDate("2027-02-29")).toBe(false);
  });
  it("отвергает повреждённое состояние", () => {
    for (const raw of ["{", "null", JSON.stringify({ ...guest, unlocked: 99 }),
      JSON.stringify({ ...guest, profile: { ...initial, minutes: -5 } })]) expect(restore(raw)).toBeNull();
  });
});
