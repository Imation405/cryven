// Маленькая библиотека проверок JSON без зависимостей. Каждая ошибка — с путём до поля,
// неизвестные ключи объекта — тоже ошибка (опечатка в имени поля не должна пройти молча).

export interface Issue {
  path: string; // "blocks[2].scenario"
  message: string;
}

export type Check<T> = ((v: unknown, path: string, issues: Issue[]) => T | undefined) & { optional?: true };

const describe = (v: unknown): string =>
  v === null ? "null" : Array.isArray(v) ? "массив" : typeof v === "object" ? "объект" : JSON.stringify(v);

const at = (path: string, key: string | number) =>
  typeof key === "number" ? `${path}[${key}]` : path === "" ? key : `${path}.${key}`;

export function fail(issues: Issue[], path: string, message: string): undefined {
  issues.push({ path, message });
  return undefined;
}

/** Необязательное поле: отсутствие — не ошибка. */
export function opt<T>(check: Check<T>): Check<T | undefined> {
  const f: Check<T | undefined> = (v, path, issues) => (v === undefined ? undefined : check(v, path, issues));
  f.optional = true;
  return f;
}

export function str(o: { pattern?: RegExp; what?: string; min?: number; max?: number } = {}): Check<string> {
  return (v, path, issues) => {
    if (typeof v !== "string") return fail(issues, path, `ожидается строка, получено ${describe(v)}`);
    if (o.min !== undefined && v.length < o.min) return fail(issues, path, `строка короче ${o.min} символов`);
    if (o.max !== undefined && v.length > o.max) return fail(issues, path, `строка длиннее ${o.max} символов`);
    if (o.pattern && !o.pattern.test(v)) return fail(issues, path, `«${v}» — не ${o.what ?? `вида ${o.pattern}`}`);
    return v;
  };
}

export function int(min: number, max: number): Check<number> {
  return (v, path, issues) => {
    if (typeof v !== "number" || !Number.isInteger(v)) return fail(issues, path, `ожидается целое число, получено ${describe(v)}`);
    if (v < min || v > max) return fail(issues, path, `число ${v} вне диапазона ${min}–${max}`);
    return v;
  };
}

export function num(min: number, max: number): Check<number> {
  return (v, path, issues) => {
    if (typeof v !== "number" || !Number.isFinite(v)) return fail(issues, path, `ожидается число, получено ${describe(v)}`);
    if (v < min || v > max) return fail(issues, path, `число ${v} вне диапазона ${min}–${max}`);
    return v;
  };
}

export const bool: Check<boolean> = (v, path, issues) =>
  typeof v === "boolean" ? v : fail(issues, path, `ожидается true или false, получено ${describe(v)}`);

export function oneOf<const T extends string>(values: readonly T[]): Check<T> {
  return (v, path, issues) =>
    typeof v === "string" && (values as readonly string[]).includes(v)
      ? (v as T)
      : fail(issues, path, `допустимо: ${values.join(", ")}; получено ${describe(v)}`);
}

export function arr<T>(item: Check<T>, o: { min?: number; max?: number; unique?: boolean } = {}): Check<T[]> {
  return (v, path, issues) => {
    if (!Array.isArray(v)) return fail(issues, path, `ожидается массив, получено ${describe(v)}`);
    if (o.min !== undefined && v.length < o.min) return fail(issues, path, `нужно не меньше ${o.min} элементов (сейчас ${v.length})`);
    if (o.max !== undefined && v.length > o.max) return fail(issues, path, `допустимо не больше ${o.max} элементов (сейчас ${v.length})`);
    const before = issues.length;
    const out = v.map((x, i) => item(x, at(path, i), issues));
    if (o.unique) {
      const seen = new Set<string>();
      v.forEach((x, i) => {
        const k = JSON.stringify(x);
        if (seen.has(k)) fail(issues, at(path, i), `повтор ${describe(x)}`);
        seen.add(k);
      });
    }
    return issues.length === before ? (out as T[]) : undefined;
  };
}

/** Кортеж фиксированной длины, например пара [левый, правый]. */
export function pair<A, B>(a: Check<A>, b: Check<B>): Check<[A, B]> {
  return (v, path, issues) => {
    if (!Array.isArray(v) || v.length !== 2) return fail(issues, path, `ожидается пара [a, b], получено ${describe(v)}`);
    const before = issues.length;
    const x = a(v[0], at(path, 0), issues);
    const y = b(v[1], at(path, 1), issues);
    return issues.length === before ? [x as A, y as B] : undefined;
  };
}

type Shape<T> = { [K in keyof T]-?: Check<T[K]> };

/** Объект со строгим набором ключей. Необязательные поля — через opt(). */
export function obj<T>(shape: Shape<T>): Check<T> {
  return (v, path, issues) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return fail(issues, path, `ожидается объект, получено ${describe(v)}`);
    const before = issues.length;
    const src = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(shape) as (keyof T & string)[]) {
      const check = shape[key] as Check<unknown>;
      if (!(key in src) || src[key] === undefined) {
        if (!check.optional) fail(issues, at(path, key), "обязательное поле отсутствует");
        continue;
      }
      const value = check(src[key], at(path, key), issues);
      if (value !== undefined) out[key] = value;
    }
    for (const key of Object.keys(src)) {
      if (!(key in shape)) fail(issues, at(path, key), `неизвестное поле (допустимы: ${Object.keys(shape).join(", ")})`);
    }
    return issues.length === before ? (out as T) : undefined;
  };
}

/** Объединение по полю-признаку: { type: "text", ... } | { type: "quiz", ... }. */
export function tagged<T extends { [K in Tag]: string }, Tag extends string>(
  tag: Tag,
  variants: Record<string, Check<T>>,
  unknown: (value: string) => string = (value) => `неизвестный ${tag} «${value}»`,
): Check<T> {
  return (v, path, issues) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return fail(issues, path, `ожидается объект, получено ${describe(v)}`);
    const value = (v as Record<string, unknown>)[tag];
    if (typeof value !== "string") return fail(issues, at(path, tag), "обязательное поле отсутствует");
    const variant = variants[value];
    if (!variant) return fail(issues, at(path, tag), `${unknown(value)}; допустимо: ${Object.keys(variants).join(", ")}`);
    return variant(v, path, issues);
  };
}

/** Литерал признака внутри варианта tagged(). */
export function literal<const T extends string>(value: T): Check<T> {
  return (v, path, issues) => (v === value ? value : fail(issues, path, `ожидается «${value}»`));
}

/** Проверить значение целиком; результат — значение или список ошибок. */
export function run<T>(check: Check<T>, v: unknown): { ok: true; value: T } | { ok: false; issues: Issue[] } {
  const issues: Issue[] = [];
  const value = check(v, "", issues);
  return issues.length === 0 && value !== undefined ? { ok: true, value } : { ok: false, issues };
}
