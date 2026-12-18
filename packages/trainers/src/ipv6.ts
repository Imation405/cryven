// Адреса IPv6 как 8 хекстетов (числа 0–65535).

export type Hextets = readonly number[];

/** Текстовая запись IPv6 (RFC 4291, без встроенного IPv4 и зоны) → хекстеты; null, если запись неверна. */
export function parseIpv6(s: string): number[] | null {
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const part = (x: string) => (x === "" ? [] : x.split(":"));
  const head = part(halves[0]!);
  const tail = halves.length === 2 ? part(halves[1]!) : [];
  const groups = [...head, ...tail];
  if (!groups.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g))) return null;
  if (halves.length === 1 ? groups.length !== 8 : groups.length > 7) return null;
  const num = (g: string) => parseInt(g, 16);
  return [...head.map(num), ...Array<number>(8 - groups.length).fill(0), ...tail.map(num)];
}

/** Серии нулевых хекстетов: [начало, длина]. */
export function zeroRuns(h: Hextets): [number, number][] {
  const runs: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    if (h[i] !== 0) continue;
    let j = i;
    while (j < 8 && h[j] === 0) j++;
    runs.push([i, j - i]);
    i = j;
  }
  return runs;
}

/** Серия, которую RFC 5952 заменяет на «::»: самая длинная из двух и более нулей, при равенстве — первая. */
export function bestRun(h: Hextets): [number, number] | null {
  let best: [number, number] | null = null;
  for (const r of zeroRuns(h)) if (r[1] >= 2 && (best === null || r[1] > best[1])) best = r;
  return best;
}

/** Каноническая запись RFC 5952: строчные буквы, без ведущих нулей, «::» на месте bestRun. */
export function compress(h: Hextets): string {
  const hex = h.map((x) => x.toString(16));
  const run = bestRun(h);
  if (run === null) return hex.join(":");
  return `${hex.slice(0, run[0]).join(":")}::${hex.slice(run[0] + run[1]).join(":")}`;
}

/** Полная запись: 8 хекстетов по 4 цифры. */
export function full(h: Hextets): string {
  return h.map((x) => x.toString(16).padStart(4, "0")).join(":");
}

/** Адрес сети: первые len бит сохраняются, остальные обнуляются. */
export function prefix6(h: Hextets, len: number): number[] {
  return h.map((x, i) => {
    const keep = Math.min(16, Math.max(0, len - 16 * i));
    return keep === 0 ? 0 : x & ((0xffff << (16 - keep)) & 0xffff);
  });
}

export const sameHextets = (a: Hextets, b: Hextets) => a.every((x, i) => x === b[i]);
