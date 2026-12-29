import type { Question } from "@cryven/content-schema";
import { solution, type QuizState } from "./quizState";

// Номера iOS-сборок для текущей проверки. Не включаем режим на всём канале production.
export function previewAvailable(os: string, build?: string | null, host?: string) {
  if (os === "web") return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  return os === "ios" && !!build && /^[3-9]$/.test(build);
}

// Дополняем только пропущенные вопросы. Уже проверенные ошибки остаются в разборе.
export function previewAttempt(bank: Question[], answers: string[][] = [], end = bank.length): QuizState {
  return { answers: [...answers, ...bank.slice(answers.length, end).map(solution)], feedback: false };
}
