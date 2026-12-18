// Проверка ответа на вопрос — одна реализация для приложения (мгновенная проверка в уроке),
// админки и тестов. Ввод нормализуется: разумные варианты записи считаются одним ответом.

import { parseIp } from "@cryven/netsim";
import type { InputKind, Question } from "./types";

/**
 * Ответ пользователя по типам вопросов:
 * single — id варианта; multi — id вариантов; match — пары [слева, справа];
 * order — id элементов по порядку; input — строка.
 */
export type UserAnswer = string | readonly string[] | readonly (readonly [string, string])[];

function prefixOfMask(mask: string): number | null {
  const b = parseIp(mask);
  if (!b) return null;
  const n = ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0;
  const len = 32 - Math.log2((~n >>> 0) + 1);
  return Number.isInteger(len) ? len : null;
}

/** Каноническая запись ввода или null, если это не значение такого вида. */
export function normalizeInput(kind: InputKind, raw: string): string | null {
  const v = raw.trim().replace(/\s+/g, " ");
  switch (kind) {
    case "text":
      return v === "" ? null : v.toLowerCase();
    case "number": {
      if (!/^-?\d+(?:[.,]\d+)?$/.test(v)) return null; // десятичная запятая — как принято в русском
      return String(Number(v.replace(",", ".")));
    }
    case "ipv4":
      return parseIp(v) ? v : null;
    case "ipv4_cidr": {
      // 10.0.0.0/24, 10.0.0.0 /24 или 10.0.0.0 255.255.255.0
      const m = /^(\S+?)\s*(?:\/\s*(\d{1,2})|\s(\S+))$/.exec(v);
      if (!m || !parseIp(m[1]!)) return null;
      const len = m[2] !== undefined ? Number(m[2]) : prefixOfMask(m[3]!);
      return len !== null && len <= 32 ? `${m[1]}/${len}` : null;
    }
    case "mac": {
      // 02:00:00:00:10:01, 02-00-00-00-10-01, 0200.0000.1001 (Cisco), 020000001001; регистр любой
      const hex = v.toLowerCase();
      const ok = /^[0-9a-f]{2}([:-])(?:[0-9a-f]{2}\1){4}[0-9a-f]{2}$/.test(hex) || /^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/.test(hex) || /^[0-9a-f]{12}$/.test(hex);
      if (!ok) return null;
      const digits = hex.replace(/[^0-9a-f]/g, "");
      return digits.match(/../g)!.join(":");
    }
  }
}

/** Годится ли значение как правильный ответ поля ввода (проверка контента). */
export function validInput(kind: InputKind, v: string): boolean {
  return normalizeInput(kind, v) !== null;
}

const isStrings = (a: unknown): a is string[] => Array.isArray(a) && a.every((x) => typeof x === "string");
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && new Set(a).size === a.length && a.every((x) => b.includes(x));

/** Верен ли ответ. Ответ неправильной формы — просто неверный, без исключений. */
export function checkAnswer(q: Question, answer: unknown): boolean {
  switch (q.type) {
    case "single":
      return answer === q.answer.option;
    case "multi":
      return isStrings(answer) && sameSet(answer, q.answer.options);
    case "match": {
      if (!Array.isArray(answer) || !answer.every((p) => isStrings(p) && p.length === 2)) return false;
      const key = (p: readonly string[]) => `${p[0]}\u0000${p[1]}`;
      return sameSet((answer as string[][]).map(key), q.answer.pairs.map(key));
    }
    case "order":
      return isStrings(answer) && answer.length === q.answer.order.length && answer.every((id, i) => id === q.answer.order[i]);
    case "input": {
      if (typeof answer !== "string") return false;
      const user = normalizeInput(q.answer.kind, answer);
      return user !== null && q.answer.accept.some((a) => normalizeInput(q.answer.kind, a) === user);
    }
  }
}
