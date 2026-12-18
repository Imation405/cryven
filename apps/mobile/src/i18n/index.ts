import { ru } from "./ru";

export type TextKey = keyof typeof ru;

/** Текст по ключу с подстановкой {name}; нет параметра — заготовка остаётся как есть. */
export function t(key: TextKey, params: Record<string, string | number> = {}): string {
  return ru[key].replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : whole));
}
