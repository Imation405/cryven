// Разбор ответа пользователя. Принимаем разумные варианты записи: лишние и неразрывные пробелы,
// запятая вместо точки в адресе (цифровая клавиатура), ведущие нули, маска вместо префикса,
// разделители тысяч, 0x/h у шестнадцатеричных, 0b и пробелы в двоичных.
// null — ввод не распознан как значение нужного вида.

import { normalizeInput } from "@cryven/content-schema";
import { prefixOf } from "./ipv4";
import { parseIpv6 } from "./ipv6";

function text(raw: unknown): string | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? String(raw) : null;
  if (typeof raw !== "string") return null;
  return raw.replace(/[\s​]+/g, " ").trim();
}

export function readIpv4(raw: unknown): number | null {
  const s = text(raw)?.replace(/ /g, "");
  const m = s === undefined ? null : /^(\d{1,3})[.,](\d{1,3})[.,](\d{1,3})[.,](\d{1,3})$/.exec(s);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  if (o.some((x) => x > 255)) return null;
  return ((o[0]! << 24) | (o[1]! << 16) | (o[2]! << 8) | o[3]!) >>> 0;
}

/** "/24", "24" или маска "255.255.255.0". */
export function readPrefix(raw: unknown): number | null {
  const s = text(raw);
  if (s === null) return null;
  const m = /^\/? ?(\d{1,2})$/.exec(s);
  if (m) return Number(m[1]) <= 32 ? Number(m[1]) : null;
  const mask = readIpv4(s);
  return mask === null ? null : prefixOf(mask);
}

/** "10.0.0.0/24", "10.0.0.0 /24", "10.0.0.0/255.255.255.0", "10.0.0.0 255.255.255.0". */
export function readCidr(raw: unknown): { addr: number; prefix: number } | null {
  const s = text(raw);
  if (s === null) return null;
  const m = /^(.+?) ?\/(.+)$/.exec(s) ?? /^(\S+) (\S+)$/.exec(s);
  if (!m) return null;
  const addr = readIpv4(m[1]);
  const prefix = readPrefix(m[2]);
  return addr === null || prefix === null ? null : { addr, prefix };
}

/** Неотрицательное целое; "16 777 214" и "16,777,214" тоже. */
export function readInt(raw: unknown): number | null {
  const s = text(raw);
  if (s === null) return null;
  const digits = /^\d{1,3}(?:([ ,'’])\d{3})(?:\1\d{3})*$/.test(s) ? s.replace(/[ ,'’]/g, "") : s;
  return /^\d{1,15}$/.test(digits) ? Number(digits) : null;
}

/** Двоичное число не длиннее bits значащих разрядов: "1010 1100", "0b10101100", "1010_1100". */
export function readBin(raw: unknown, bits: number): number | null {
  const s = text(raw)?.replace(/[ _]/g, "").replace(/^0b/i, "");
  if (s === undefined || !/^[01]{1,32}$/.test(s)) return null;
  const v = parseInt(s, 2);
  return v < 2 ** bits ? v : null;
}

/** Шестнадцатеричное не длиннее digits цифр: "AC", "ac", "0xAC", "ACh". */
export function readHex(raw: unknown, digits: number): number | null {
  const s = text(raw)?.replace(/ /g, "").replace(/^0x|h$/gi, "");
  if (s === undefined || !/^[0-9a-f]{1,8}$/i.test(s)) return null;
  const v = parseInt(s, 16);
  return v < 16 ** digits ? v : null;
}

/** Диапазон: { first, last }, [first, last] или строка "a - b", "a – b", "a; b", "a, b", "a b". */
export function readRange(raw: unknown): { first: number; last: number } | null {
  let pair: unknown[] | null = null;
  if (Array.isArray(raw)) pair = raw;
  else if (typeof raw === "object" && raw !== null) pair = [(raw as Record<string, unknown>)["first"], (raw as Record<string, unknown>)["last"]];
  else {
    const s = text(raw);
    if (s === null) return null;
    for (const sep of [/ ?[-–—;] ?/, / ?\.{2,3} ?| ?… ?/, /, /, / /]) {
      const parts = s.split(sep);
      if (parts.length === 2 && parts.every((p) => readIpv4(p) !== null)) {
        pair = parts;
        break;
      }
    }
  }
  if (pair === null || pair.length !== 2) return null;
  const first = readIpv4(pair[0]);
  const last = readIpv4(pair[1]);
  return first === null || last === null ? null : { first, last };
}

/** Подсети по сегментам: массив в порядке ids или объект { id: подсеть }. */
export function readCidrList(raw: unknown, ids: readonly string[]): { addr: number; prefix: number }[] | null {
  let items: unknown[];
  if (Array.isArray(raw)) items = raw;
  else if (typeof raw === "object" && raw !== null) items = ids.map((id) => (raw as Record<string, unknown>)[id]);
  else return null;
  if (items.length !== ids.length) return null;
  const out = items.map(readCidr);
  return out.every((x) => x !== null) ? (out as { addr: number; prefix: number }[]) : null;
}

/** IPv6 в любой верной записи; text — как ввёл пользователь, без пробелов и в нижнем регистре. */
export function readIpv6(raw: unknown): { h: number[]; text: string } | null {
  const text = typeof raw === "string" ? raw.replace(/[\s\u200b]+/g, "").toLowerCase() : null;
  const h = text === null ? null : parseIpv6(text);
  return h === null ? null : { h, text: text! };
}

/** "2001:db8::/56" или просто адрес (длина тогда null). */
export function readIpv6Cidr(raw: unknown): { h: number[]; len: number | null } | null {
  const m = typeof raw === "string" ? /^([^/]*)(?:\/(\d{1,3}))?$/.exec(raw.replace(/[\s\u200b]+/g, "")) : null;
  const addr = m ? readIpv6(m[1]) : null;
  if (!m || !addr) return null;
  const len = m[2] === undefined ? null : Number(m[2]);
  return len !== null && len > 128 ? null : { h: addr.h, len };
}

/** MAC в любой из записей: 00:50:…, 00-50-…, 0050.7966.6801, 005079666801 → "00:50:79:66:68:01". */
export function readMac(raw: unknown): string | null {
  return typeof raw === "string" ? normalizeInput("mac", raw) : null;
}

/** id варианта ответа без учёта регистра и пробелов по краям; null — такого варианта нет. */
export function readChoice(raw: unknown, ids: readonly string[]): string | null {
  const s = text(raw)?.toLowerCase();
  return s !== undefined && ids.includes(s) ? s : null;
}
