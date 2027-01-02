import { describe, expect, it } from "vitest";
import lesson from "../../../../content/lessons/arp-basics.json";
import { complete, isCorrect, quiz, solution, validQuizState } from "./quizState";

const answers = [["a"], ["b", "a"], ["a", "b", "c", "d"], ["b", "c", "d", "a"], ["0200.0000.1001"]];

describe("Проверка знаний: ARP", () => {
  it("связывает вопросы урока с контрактом ответов, включая мультивыбор и другой формат MAC", () => {
    expect(quiz.map(q => q.id)).toEqual(lesson.blocks.find(b => b.type === "quiz")!.questions);
    quiz.forEach((q, i) => {
      expect(isCorrect(q, answers[i]!)).toBe(true);
      expect(isCorrect(q, solution(q))).toBe(true);
    });
  });
  it("сохраняет полные, но ошибочные ответы для разбора", () => {
    const wrong = [["d"], ["b"], ["e", "b", "c", "d"], ["b", "d", "c", "a"], ["00:50:79:66:68:02"]];
    expect(validQuizState({ answers: wrong, feedback: false })).toBe(true);
    quiz.forEach((q, i) => expect(isCorrect(q, wrong[i]!)).toBe(false));
  });
  it("не принимает обрывки ответа, повторы и неизвестные варианты", () => {
    for (const [i, values] of [[0, ["a", "b"]], [1, ["e"]], [2, ["a", "a", "b", "c"]],
      [3, ["a", "b", "d"]], [4, ["  "]]] as const) {
      expect(complete(quiz[i]!, values)).toBe(false);
    }
  });
  it("при возобновлении различает разбор, следующий вопрос и итоги", () => {
    for (let i = 1; i <= quiz.length; i++) {
      for (const feedback of [false, true]) {
        expect(validQuizState({ answers: answers.slice(0, i), feedback })).toBe(true);
      }
    }
    for (const a of [null, 1, [], [[1]], [["unknown"]], [...answers, ["a"]]]) {
      expect(validQuizState({ answers: a, feedback: true })).toBe(false);
    }
  });
});
