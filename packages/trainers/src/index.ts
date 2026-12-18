// Тренажёры (ТЗ 3.10): генераторы и проверка задач. T1 — подсети IPv4; T2 (IPv6) — позже.
// Контракт — docs/CONTRACTS.md, раздел 4.

import ru from "./i18n/ru.json";
import type { Message } from "./types";

export type { AnswerSpec, CheckResult, Difficulty, Message, Skill, Task } from "./types";
export { SKILLS, generate } from "./generate";
export { check } from "./check";

/** Версия генераторов: в пределах одной версии (skill, difficulty, seed) дают одну и ту же задачу. */
export const TRAINERS_VERSION = "1.0.0";

/** Тексты условий (`trainer.<skill>.…`) и шагов решения (`trainer.step.…`) на русском. */
export const TRAINERS_I18N_RU: Readonly<Record<string, string>> = ru;

/** Подставляет параметры в шаблон; нет шаблона — возвращает ключ. */
export function formatMessage(msg: Message, dict: Readonly<Record<string, string>> = TRAINERS_I18N_RU): string {
  const template = dict[msg.key];
  if (template === undefined) return msg.key;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(msg.params, name) ? String(msg.params[name]) : whole));
}
