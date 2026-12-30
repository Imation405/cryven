import { describe, expect, it } from "vitest";
import { evaluate, fields, levels, problem, promptText, skills } from "./ipv4";

describe("Тренажёр IPv4", () => {
  it.each(skills)("принимает ручной и автоматический ответ на всех пяти уровнях: %s", skill => {
    const variants = new Set<string>();
    expect(levels).toEqual([1, 2, 3, 4, 5]);
    for (const level of levels) {
      for (let seed = 0; seed < 12; seed++) {
        const task = problem(skill, level, seed);
        const answer = task.answer;
        const draft = answer.kind === "range" ? [answer.value.first, answer.value.last] :
          [answer.kind === "prefix" ? "/" + answer.value : String(answer.value)];
        variants.add(fields(task).join(","));
        const auto = evaluate(task, "preview")!;
        expect(auto.correct).toBe(true);
        expect(auto.submitted).toBe(draft.join(" – "));
        expect(evaluate(task, draft)).toEqual(auto);
        expect(auto.steps.length).toBeGreaterThan(0);
        for (const line of [promptText(task), ...auto.steps]) {
          expect(line).toMatch(/[а-яё]/i);
          expect(line).not.toMatch(/trainer\.|[{}]/);
        }
      }
    }
    const expected = {
      ipv4_network: ["address"], ipv4_broadcast: ["address"], ipv4_host_range: ["first,last"],
      ipv4_host_count: ["count", "prefix"], mask_prefix: ["mask", "prefix"],
    };
    expect(variants).toEqual(new Set(expected[skill]));
  });

  it("принимает запятые, отличает перепутанные границы от неполного диапазона", () => {
    const task = problem("ipv4_host_range", 2, 17);
    if (task.answer.kind !== "range") throw Error(task.id);
    const { first, last } = task.answer.value;
    expect(evaluate(task, [first.replaceAll(".", ","), last])?.correct).toBe(true);
    expect(evaluate(task, [first, ""])).toBeNull();
    expect(evaluate(task, ["300.1.1.1", last])).toBeNull();
    expect(evaluate(task, [last, first])).toMatchObject({
      correct: false, submitted: last + " – " + first, expected: first + " – " + last,
    });
    expect(evaluate(task, "preview")?.correct).toBe(true);
  });

  it("пропускает повторное условие даже при том же начальном зерне", () => {
    const previous = problem("mask_prefix", 1, 42);
    expect(promptText(problem("mask_prefix", 1, 42, previous))).not.toBe(promptText(previous));
  });
});
