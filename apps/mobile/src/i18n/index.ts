import { ru } from "./ru";

export type TextKey = keyof typeof ru;

/** Текст по ключу с подстановкой {name}; нет параметра — заготовка остаётся как есть. */
export function t(key: TextKey, params: Record<string, string | number> = {}): string {
  return ru[key].replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : whole));
}

/** Есть ли такой ключ (для ключей, собранных из данных: названия полей и слоёв). */
export function hasText(key: string): key is TextKey {
  return Object.hasOwn(ru, key);
}

/** Форма слова по числу: 1 байт, 2 байта, 5 байт, 11 байт, 21 байт. */
export function plural(n: number, one: TextKey, few: TextKey, many: TextKey): string {
  const n10 = n % 10;
  const n100 = n % 100;
  const key = n10 === 1 && n100 !== 11 ? one : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? few : many;
  return t(key, { n });
}
