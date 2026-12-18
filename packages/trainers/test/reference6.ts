// Независимый расчёт IPv6 для сверки: адрес — BigInt, запись — строковыми операциями и регулярными
// выражениями (код пакета работает с массивом хекстетов и циклами).

/** Любая верная запись → BigInt. */
export function v6(s: string): bigint {
  let groups: string[];
  if (s.includes("::")) {
    const [l, r] = s.split("::") as [string, string];
    const left = l ? l.split(":") : [];
    const right = r ? r.split(":") : [];
    groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  } else groups = s.split(":");
  return BigInt(`0x${groups.map((g) => g.padStart(4, "0")).join("")}`);
}

export const fullOf = (v: bigint) => v.toString(16).padStart(32, "0").replace(/(.{4})(?!$)/g, "$1:");

/** RFC 5952 через регулярные выражения: убрать ведущие нули, самую длинную (первую) серию ":0:0…" — в "::". */
export function canon(v: bigint): string {
  const s = fullOf(v).split(":").map((g) => g.replace(/^0+(?=.)/, "")).join(":");
  const padded = `:${s}:`;
  let best: RegExpMatchArray | null = null;
  for (const m of padded.matchAll(/(?<=:)0(?::0)+(?=:)/g)) if (!best || m[0].length > best[0].length) best = m;
  if (!best) return s;
  return `${padded.slice(1, best.index! - 1)}::${padded.slice(best.index! + best[0].length + 1, -1)}`;
}

export const netOf = (v: bigint, len: number) => (len === 0 ? 0n : (v >> BigInt(128 - len)) << BigInt(128 - len));

export function typeOf(v: bigint): string {
  if (v === 0n) return "unspecified";
  if (v === 1n) return "loopback";
  if (v >> 120n === 0xffn) return "multicast";
  if (v >> 118n === 0x3fan) return "link_local";
  if (v >> 121n === 0x7en) return "unique_local";
  if (v >> 125n === 1n) return "global_unicast";
  return "other";
}

/** EUI-64: MAC в любой записи → 64-битный идентификатор интерфейса. */
export function eui64(mac: string): bigint {
  const hex = mac.replace(/[^0-9a-fA-F]/g, "").toLowerCase();
  const first = (parseInt(hex.slice(0, 2), 16) ^ 2).toString(16).padStart(2, "0");
  return BigInt(`0x${first}${hex.slice(2, 6)}fffe${hex.slice(6)}`);
}
