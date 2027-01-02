import { describe, expect, it } from "vitest";
import { recordAttempt, route, topics } from "./course";
import { completedLessons, initial, missingResult, restore, xp } from "./progress";
import { isCorrect, solution, validQuizState } from "./quizState";
import { pingPlan } from "../sim/ping";

const base = { profile: initial, unlocked: 5, visited: true, day: "2026-12-29", start: 0 };
const router = topics.find(t => t.id === "router-forwarding")!;
describe("Продолжение курса", () => {
  it("отличает отсутствие результата от 0 правильных ответов и сохраняет старые XP", () => {
    const old = restore(JSON.stringify(base))!;
    expect(missingResult(old)).toBe(true);
    expect(completedLessons(old)).toBe(1);
    expect(xp(old)).toBe(10);
    expect(missingResult({ ...old, best: 0 })).toBe(false);
    expect(missingResult({ ...old, unlocked: 3 })).toBe(false);
  });
  it("меняет рекомендацию по цели, но сохраняет доступ к начатой теме", () => {
    expect(route("work")[0]?.id).toBe("icmp-ping");
    expect(route("mikrotik")[0]).toBe(router);
    expect(route("networks")[0]?.id).toBe("ethernet-frame");
    expect(route("networks", { [router.id]: { step: 3 } })[0]).toBe(router);
  });
  it("учитывает лучшую попытку по каждой теме один раз", () => {
    const state = { step: router.blocks.length, finishedOn: base.day };
    const attempt = { answers: router.questions.map(solution), feedback: false };
    const first = recordAttempt(router, state, attempt);
    const retry = recordAttempt(router, first, { ...attempt, answers: [...attempt.answers.slice(0, -1), ["wrong"]] });
    const p = restore(JSON.stringify({ ...base, course: { [router.id]: retry } }))!;
    expect(p.course?.[router.id]?.best).toBe(4);
    expect(completedLessons(p)).toBe(2);
    expect(xp(p)).toBe(28);
  });
  it("изолирует повреждённую попытку, неизвестные темы и выход за пределы карточек", () => {
    const p = restore(JSON.stringify({ ...base, best: 4, course: {
      "other": { best: 500, finishedOn: base.day },
      [router.id]: { step: router.blocks.length + 1, best: 40, attempt: { answers: [[]] }, card: 80 },
    } }))!;
    expect(p.course?.[router.id]?.step).toBe(router.blocks.length);
    expect(p.course?.[router.id]?.attempt).toBeUndefined();
    expect(p.course?.[router.id]?.card).toBeUndefined();
    expect(xp(p)).toBe(18);
  });
  it.each(topics)("проверяет ответы и ссылки на события: $id", topic => {
    const loaded = pingPlan();
    if (!loaded.ok) throw Error(String(loaded.error));
    const answers = topic.questions.map(solution);
    expect(validQuizState({ answers, feedback: false }, topic.questions)).toBe(true);
    topic.questions.forEach((q, i) => expect(isCorrect(q, answers[i]!)).toBe(true));
    for (const block of topic.blocks) {
      for (const seq of [...(block.packets ?? []), ...(block.ladder === undefined ? [] : [block.ladder])]) {
        expect(loaded.value.txs.some(tx => tx.outSeq === seq)).toBe(true);
      }
    }
  });
});
