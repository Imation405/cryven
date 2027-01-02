import type { Question } from "@cryven/content-schema";
import { isCorrect, solution, type QuizState } from "./quizState";

// Номера iOS-сборок для текущей проверки. Не включаем режим на всём канале production.
export function previewAvailable(os: string, build?: string | null, host?: string) {
  if (os === "web") return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  return os === "ios" && !!build && /^[3-9]$/.test(build);
}

// Дополняем только оставшиеся вопросы. Ошибки и явные пропуски сохраняются.
export function previewAttempt(bank: Question[], answers: string[][] = [], end = bank.length): QuizState {
  return { answers: [...answers, ...bank.slice(answers.length, end).map(solution)], feedback: false };
}

// Пустой ответ допустим только в памяти отладки. validQuizState не примет его в профиль.
export function skipQuestion(answers: string[][]): QuizState {
  return { answers: [...answers, []], feedback: false };
}

export function quizSummary(bank: Question[], answers: string[][]) {
  let skipped = 0;
  const mistakes: number[] = [];
  answers.forEach((values, i) => {
    if (!values.length) skipped++;
    else if (!isCorrect(bank[i]!, values)) mistakes.push(i);
  });
  return { score: answers.length - mistakes.length - skipped, mistakes, skipped };
}
