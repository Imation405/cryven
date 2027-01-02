import { describe, expect, it } from "vitest";
import { topics } from "./course";
import { previewAttempt, previewAvailable, quizSummary, skipQuestion } from "./preview";
import { isCorrect, quiz, validQuizState } from "./quizState";

describe("Отладка уроков", () => {
  it("ограничивает вход в релизе тестовыми номерами iOS и локальным вебом", () => {
    for (const n of ["3", "6", "9"]) expect(previewAvailable("ios", n)).toBe(true);
    for (const n of [undefined, null, "2", "10", "39", "9a"]) expect(previewAvailable("ios", n)).toBe(false);
    expect(previewAvailable("android", "9")).toBe(false);
    expect(previewAvailable("web", undefined, "localhost")).toBe(true);
    expect(previewAvailable("web", undefined, "localhost.example.org")).toBe(false);
  });
  it("сохраняет ошибку при автозаполнении остальных вопросов", () => {
    const answers = [["d"]];
    const result = previewAttempt(quiz, answers);
    expect(answers).toEqual([["d"]]);
    expect(result.answers.map((a, i) => isCorrect(quiz[i]!, a))).toEqual([false, true, true, true, true]);
    expect(result.feedback).toBe(false);
  });
  it("отличает пропуск от ошибки и от верного ответа при заполнении до конца", () => {
    const saved = [["d"]];
    const skipped = skipQuestion(saved);
    const result = previewAttempt(quiz, skipped.answers);
    expect(quizSummary(quiz, result.answers)).toEqual({ score: 3, mistakes: [0], skipped: 1 });
    expect(saved).toEqual([["d"]]);
    expect(validQuizState(result)).toBe(false);
  });
  it("позволяет пропустить все вопросы, включая сопоставление и ручной ввод", () => {
    for (const bank of [quiz, ...topics.map(t => t.questions)]) {
      let answers: string[][] = [];
      for (const _ of bank) answers = skipQuestion(answers).answers;
      expect(quizSummary(bank, answers)).toEqual({ score: 0, mistakes: [], skipped: bank.length });
      expect(validQuizState({ answers, feedback: false }, bank)).toBe(false);
    }
  });
  it("переходит к каждому вопросу и итогам всех уроков без пропусков в попытке", () => {
    for (const bank of [quiz, ...topics.map(t => t.questions)]) {
      for (let i = 0; i <= bank.length; i++) {
        const state = previewAttempt(bank, [], i);
        expect(state.answers).toHaveLength(i);
        expect(state.feedback).toBe(false);
        expect(validQuizState(state, bank)).toBe(true);
        expect(state.answers.every((a, j) => isCorrect(bank[j]!, a))).toBe(true);
      }
    }
  });
});
