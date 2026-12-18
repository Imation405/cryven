// Независимый расчёт для сверки: адрес — строка из 32 символов '0'/'1', без побитовых операций
// и без кода пакета. Так ошибка в src/ipv4.ts не может «подтвердить» сама себя.

export const toBits = (addr: string): string =>
  addr.split(".").map((o) => Number(o).toString(2).padStart(8, "0")).join("");

export const fromBits = (b: string): string =>
  [0, 8, 16, 24].map((i) => parseInt(b.slice(i, i + 8), 2)).join(".");

/** Длина префикса маски; null, если единицы не подряд. */
export function maskLen(mask: string): number | null {
  const b = toBits(mask);
  return /^1*0*$/.test(b) ? b.replace(/0/g, "").length : null;
}

export const refMask = (p: number) => fromBits("1".repeat(p).padEnd(32, "0"));
export const refNetwork = (a: string, p: number) => fromBits(toBits(a).slice(0, p).padEnd(32, "0"));
export const refBroadcast = (a: string, p: number) => fromBits(toBits(a).slice(0, p).padEnd(32, "1"));
/** Октеты 255 − x: инверсия маски ↔ wildcard. */
export const invert = (a: string) => a.split(".").map((o) => 255 - Number(o)).join(".");

/** Адрес + n (n может быть отрицательным) — через длинное сложение в двоичной строке. */
export function plus(a: string, n: number): string {
  const v = toBits(a).split("").reduce((acc, bit) => acc * 2 + Number(bit), 0) + n;
  let b = "";
  for (let x = v, i = 0; i < 32; i++, x = Math.floor(x / 2)) b = String(x % 2) + b;
  return fromBits(b);
}

/** Наименьшее n, при котором 2^n ≥ need. */
export function bitsFor(need: number): number {
  let n = 0;
  while (2 ** n < need) n++;
  return n;
}

export function parseCidr(s: string): { addr: string; prefix: number } {
  const [addr, prefix] = s.split("/");
  return { addr: addr!, prefix: Number(prefix) };
}

export const isPrivate = (a: string) => /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(a);

/** Строка цифр в основании base → число и обратно (свой разбор, без parseInt/toString(base)). */
const DIGITS = "0123456789ABCDEF";
export const fromBase = (s: string, base: number) => [...s.toUpperCase()].reduce((acc, ch) => acc * base + DIGITS.indexOf(ch), 0);
export function toBase(v: number, base: number, width: number): string {
  let s = "";
  for (let x = v; x > 0; x = Math.floor(x / base)) s = DIGITS[x % base]! + s;
  return s.padStart(width, "0");
}
