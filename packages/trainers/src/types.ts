import type { TrainerSkill } from "@cryven/content-schema";

/** Навык тренажёра; список — TRAINER_SKILLS из @cryven/content-schema (на него ссылаются уроки). */
export type Skill = TrainerSkill;
export type Difficulty = 1 | 2 | 3 | 4 | 5;

/** Текст для i18n: ключ из TRAINERS_I18N_RU и параметры шаблона ({name}). */
export interface Message {
  key: string;
  params: Record<string, string | number>;
}

/** Ожидаемый ответ. kind говорит приложению, какое поле ввода показать. */
export type AnswerSpec =
  | { kind: "number"; value: number } // целое (десятичное)
  | { kind: "bin"; bits: 8 | 16; value: string } // "10101100"
  | { kind: "hex"; digits: 2 | 4; value: string } // "0xAC"
  | { kind: "ipv4"; value: string } // адрес, маска или wildcard
  | { kind: "prefix"; value: number } // принимает и маску
  | { kind: "cidr"; value: string } // "10.0.0.64/26"; принимает и маску вместо префикса
  | { kind: "range"; value: { first: string; last: string } }
  | { kind: "ipv6"; form: "compressed" | "full" | "any"; value: string } // см. CONTRACTS.md, раздел 4
  | { kind: "ipv6_cidr"; value: string } // "2001:db8:acad:1200::/56"; длину можно не писать
  | { kind: "mac"; value: string } // "00:50:79:66:68:01"; принимаются и 00-50-…, 0050.7966.6801
  | { kind: "choice"; options: { id: string; label: Message }[]; value: string } // ответ — id варианта
  | {
      kind: "vlsm";
      network: string;
      segments: { id: string; hosts: number }[];
      /** Эталон: подсеть каждого сегмента. Принимается любое верное распределение (см. check). */
      value: Record<string, string>;
    };

export interface Task {
  /** `${skill}:${difficulty}:${seed}` */
  id: string;
  skill: Skill;
  difficulty: Difficulty;
  prompt: Message;
  answer: AnswerSpec;
  /** Пошаговое решение; его же возвращает check как explanation. */
  solution: Message[];
}

export interface CheckResult {
  correct: boolean;
  /** Ввод не распознан как ответ нужного вида (например, "abc" вместо адреса). */
  invalid: boolean;
  expected: AnswerSpec["value"];
  /** Эталон одной строкой: "10.0.0.1 – 10.0.0.254", "A: 10.0.0.0/26, B: …". */
  expectedText: string;
  explanation: Message[];
}

/** Что возвращает генератор навыка; id, skill и difficulty добавляет generate. */
export type Generated = Pick<Task, "prompt" | "answer" | "solution">;
