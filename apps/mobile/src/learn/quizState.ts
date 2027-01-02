import { checkAnswer, type Question } from "@cryven/content-schema";
import destination from "../../../../content/questions/basics/arp/arp-request-destination.json";
import cache from "../../../../content/questions/basics/arp/arp-cache-entries.json";
import fields from "../../../../content/questions/basics/arp/arp-request-fields.json";
import ping from "../../../../content/questions/basics/arp/arp-first-ping-steps.json";
import gateway from "../../../../content/questions/basics/arp/arp-frame-to-gateway.json";

export const quiz = [destination, cache, fields, ping, gateway] as Question[];

// Сохраняются только проверенные ответы, баллы вычисляются заново.
// Для сопоставления значения идут в порядке полей слева.
export type QuizState = { answers: string[][]; feedback: boolean };

export function complete(q: Question, values: readonly string[]): boolean {
  if (q.type === "input") return values.length === 1 && !!values[0]?.trim() && values[0].length <= 32;
  const choices = q.type === "match" ? q.right : q.type === "order" ? q.items : q.options;
  if (!values.length || values.length > choices.length || new Set(values).size !== values.length ||
      !values.every(id => choices.some(c => c.id === id))) return false;
  switch (q.type) {
    case "single": return values.length === 1;
    case "multi": return true;
    case "match": return values.length === q.left.length;
    case "order": return values.length === q.items.length;
  }
}

export function validQuizState(value: unknown, bank: Question[] = quiz): value is QuizState {
  if (typeof value !== "object" || !value || !("answers" in value) || !("feedback" in value)) return false;
  const { answers, feedback } = value;
  return Array.isArray(answers) && answers.length <= bank.length &&
    typeof feedback === "boolean" && (!feedback || answers.length > 0) &&
    answers.every((a, i) => Array.isArray(a) && a.every(s => typeof s === "string") && complete(bank[i]!, a));
}

export function isCorrect(q: Question, values: string[]) {
  const answer = q.type === "single" || q.type === "input" ? values[0] :
    q.type === "match" ? q.left.map((l, i) => [l.id, values[i]]) : values;
  return checkAnswer(q, answer);
}

export function solution(q: Question): string[] {
  switch (q.type) {
    case "single": return [q.answer.option];
    case "multi": return q.answer.options;
    case "match": return q.left.map(l => q.answer.pairs.find(([id]) => l.id === id)![1]);
    case "order": return q.answer.order;
    case "input": return [q.answer.accept[0]!];
  }
}
