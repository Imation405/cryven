import { isCorrect, quiz, validQuizState, type QuizState } from "./quizState";
import { courseXP, restoreCourse, type Course } from "./course";

export const goals = ["networks", "ccna", "mikrotik", "work"] as const;
export const budgets = [5, 15, 30, 60] as const;
export type Profile = { goal: typeof goals[number]; familiar: boolean; minutes: number; exam: string };
export const initial: Profile = { goal: "networks", familiar: false, minutes: 15, exam: "" };
export const steps = ["intro", "watch", "gateway", "quiz", "review"] as const;
export type Review = { card: number; shown: boolean };
export type Progress = {
  profile: Profile; unlocked: number; day: string; start: number; visited: boolean;
  review?: Review; attempt?: QuizState; best?: number; course?: Course;
};

// Начисление только за лучший результат и однократное прохождение урока.
export function xp(p: Progress) {
  return (p.unlocked === steps.length ? 10 : 0) + 2 * (p.best ?? 0) + courseXP(p.course);
}

export function missingResult(p: Progress) {
  return p.unlocked > steps.indexOf("quiz") && p.best === undefined;
}

export function completedLessons(p: Progress) {
  return Number(p.unlocked === steps.length) + Object.values(p.course ?? {}).filter(s => s.finishedOn).length;
}

export function finishQuiz(p: Progress, score: number): Progress {
  return { ...p, attempt: undefined, best: Math.max(p.best ?? 0, score) };
}

// На экране итогов уже есть рекорд, но разбор должен пережить выход из урока.
export function saveAttempt(p: Progress, attempt: QuizState): Progress {
  if (attempt.feedback || attempt.answers.length !== quiz.length) return { ...p, attempt };
  const score = attempt.answers.filter((values, i) => isCorrect(quiz[i]!, values)).length;
  return { ...finishQuiz(p, score), attempt };
}

export function resumeReview(p: Progress, count: number): Review {
  const r = p.review;
  return steps[p.unlocked] === "review" && r && Number.isInteger(r.card) &&
    r.card >= 0 && r.card < count && typeof r.shown === "boolean" ? r : { card: 0, shown: false };
}

export function today(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
}

export function validDate(day: string) {
  const d = new Date(day + "T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(+d) && d.toISOString().startsWith(day);
}

export function restore(raw: string | null): Progress | null {
  if (!raw) return null;
  try {
    const p: Progress = JSON.parse(raw);
    const { goal, familiar, minutes, exam } = p.profile;
    if (!goals.includes(goal) || typeof familiar !== "boolean" || !budgets.some(v => v === minutes)
      || typeof exam !== "string" || (exam && !validDate(exam)) || typeof p.visited !== "boolean"
      || typeof p.day !== "string" || !validDate(p.day) || !Number.isInteger(p.start) || p.start < 0
      || !Number.isInteger(p.unlocked) || p.start > p.unlocked || p.unlocked > steps.length) return null;
    if (!validQuizState(p.attempt) || p.unlocked < steps.indexOf("quiz")) delete p.attempt;
    if (p.best === undefined || !Number.isInteger(p.best) || p.best < 0 || p.best > quiz.length) delete p.best;
    if (p.course && p.unlocked === steps.length) p.course = restoreCourse(p.course, validDate);
    else delete p.course;
    return p.attempt ? saveAttempt(p, p.attempt) : p;
  } catch { return null; }
}

export function daily(p: Progress, day: string) {
  const start = p.day === day ? p.start : p.unlocked;
  const { minutes, goal, exam } = p.profile;
  const urgent = exam >= day && Date.parse(exam) - Date.parse(day) <= 7 * 86400000;
  const weights = [2, 3, 2, 1, 2];
  let left = minutes;
  let end = start;
  while (end < steps.length && weights[end]! <= left) left -= weights[end++]!;
  const focus = urgent || goal === "ccna" ? "exam" : goal === "networks" ? "simple" : "practice";
  return { start, end, focus, done: p.unlocked >= end } as const;
}

export function advance(p: Progress, index: number, day: string): Progress {
  if (index !== p.unlocked || index >= steps.length || (steps[index] === "watch" && !p.visited)) return p;
  return { ...p, review: undefined, day, start: daily(p, day).start, unlocked: index + 1 };
}
