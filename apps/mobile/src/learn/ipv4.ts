import { check, formatMessage, generate, type CheckResult, type Difficulty, type Skill, type Task } from "../../build/trainers";

export const skills = ["ipv4_network", "ipv4_broadcast", "ipv4_host_range", "ipv4_host_count", "mask_prefix"] as const satisfies readonly Skill[];
export type PracticeSkill = typeof skills[number];
export const levels = [1, 2, 3, 4, 5] as const satisfies readonly Difficulty[];

export function problem(skill: PracticeSkill, level: Difficulty, seed: number, previous?: Task) {
  // На начальных уровнях разные seed часто дают одну и ту же маску.
  const last = previous && formatMessage(previous.prompt);
  let task = generate(skill, level, seed);
  for (let i = 1; i <= 20 && last === formatMessage(task.prompt); i++) {
    task = generate(skill, level, seed + i);
  }
  return task;
}

export function fields(task: Task) {
  switch (task.answer.kind) {
    case "range": return ["first", "last"] as const;
    case "prefix": return ["prefix"] as const;
    case "number": return ["count"] as const;
    case "ipv4": return task.skill === "mask_prefix" ? ["mask"] as const : ["address"] as const;
    default: throw new Error("Unsupported IPv4 practice field: " + task.answer.kind);
  }
}

function explanation(result: CheckResult) {
  return {
    expected: result.expectedText,
    steps: result.explanation.map(step => formatMessage(step)),
  };
}

// Пакет A возвращает эталон и шаги даже без ввода. Просмотр не создаёт попытку.
export function reveal(task: Task) {
  return explanation(check(task, undefined));
}

// Преобразуем только представление. Формат, правильность и шаги определяет пакет A.
export function evaluate(task: Task, draft: readonly string[] | "preview") {
  const auto = draft === "preview";
  const value = auto ? task.answer.value : task.answer.kind === "range" ? draft : draft[0];
  const result = check(task, value);
  if (result.invalid) return null;
  return {
    correct: result.correct,
    submitted: auto ? result.expectedText : draft.map(s => s.trim()).join(" – "),
    ...explanation(result),
  };
}

export const promptText = (task: Task) => formatMessage(task.prompt);
