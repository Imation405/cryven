import type { Question } from "@cryven/content-schema";
import data from "./lessons.ru.json";
import { isCorrect, validQuizState, type QuizState } from "./quizState";
import type { Profile } from "./progress";

type Block = { kind: "text" | "simple" | "exam" | "mistake" | "sim"; text: string; packets?: number[]; ladder?: number };
export type Topic = {
  id: string; title: string; module: string; minutes: number;
  blocks: Block[]; questions: Question[]; cards: { front: string; back: string }[];
};
export const topics = data.lessons as Topic[];
export type Checkpoint = {
  step: number; best?: number; attempt?: QuizState; card?: number; shown?: boolean; finishedOn?: string;
};
export type Course = Record<string, Checkpoint>;
export const totalLessons = 1 + topics.length;

// Завершённые уроки и начатую тему не переставляем за закрытые темы при смене цели.
const first: Record<Profile["goal"], string> = {
  networks: "ethernet-frame", ccna: "ethernet-frame", mikrotik: "router-forwarding", work: "icmp-ping",
};
export function route(goal: Profile["goal"], course: Course = {}) {
  const module = topics.find(t => t.id === first[goal])?.module;
  const priority = (lesson: Topic) => {
    const saved = course[lesson.id];
    if (saved?.finishedOn) return 0;
    if (saved) return 1;
    if (lesson.id === first[goal]) return 2;
    return lesson.module === module ? 3 : 4;
  };
  return [...topics].sort((a, b) => priority(a) - priority(b));
}

export function courseXP(course: Course = {}) {
  return Object.values(course).reduce((sum, state) =>
    sum + (state.finishedOn ? 10 : 0) + 2 * (state.best ?? 0), 0);
}

export function recordAttempt(topic: Topic, state: Checkpoint, attempt: QuizState): Checkpoint {
  if (attempt.feedback || attempt.answers.length !== topic.questions.length) return { ...state, attempt };
  const score = attempt.answers.filter((a, i) => isCorrect(topic.questions[i]!, a)).length;
  return { ...state, attempt, best: Math.max(state.best ?? 0, score) };
}

// Повреждённое сохранение одного урока не сбрасывает остальные уроки или профиль.
export function restoreCourse(course: Course, validDate: (s: string) => boolean): Course {
  const result: Course = {};
  for (const topic of topics) {
    const s = course[topic.id];
    if (!s || typeof s !== "object") continue;
    const count = topic.blocks.length;
    const best = s.best !== undefined && Number.isInteger(s.best) && s.best >= 0 &&
      s.best <= topic.questions.length ? s.best : undefined;
    const step = Number.isInteger(s.step) && s.step >= 0 && s.step <= count + 1 ?
      Math.min(s.step, best === undefined ? count : count + 1) : 0;
    let state: Checkpoint = { step, best };
    if (best !== undefined && typeof s.finishedOn === "string" && validDate(s.finishedOn)) state.finishedOn = s.finishedOn;
    if (step === count && validQuizState(s.attempt, topic.questions)) state = recordAttempt(topic, state, s.attempt);
    if (step > count && s.card !== undefined && Number.isInteger(s.card) && s.card >= 0 && s.card < topic.cards.length) {
      state.card = s.card;
      state.shown = s.shown === true;
    }
    result[topic.id] = state;
  }
  return result;
}
