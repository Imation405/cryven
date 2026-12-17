// ICMP (RFC 792): 8 байт заголовка + данные; контрольная сумма по всему сообщению.

import { concat, hex16, internetChecksum, put16, put32, u16, u32 } from "./bytes";
import { field, type DecodeResult } from "./codec";
import type { FieldInfo } from "../types";

export interface IcmpFields {
  type: number;
  code: number;
  checksum?: number; // нет — вычислить
  rest: number; // 4 байта «остатка заголовка»: id+seq у эха, next-hop MTU, unused…
}

export const ICMP_TYPE = { echoReply: 0, destUnreachable: 3, echoRequest: 8, timeExceeded: 11, paramProblem: 12 } as const;

/** Поля эхо-запроса/ответа: rest = идентификатор (16 бит) + номер (16 бит). */
export function icmpEcho(type: 0 | 8, id: number, seq: number): IcmpFields {
  return { type, code: 0, rest: ((id & 0xffff) * 0x10000 + (seq & 0xffff)) >>> 0 };
}

const TYPE_NAMES: Record<number, string> = {
  0: "Echo Reply", 3: "Destination Unreachable", 5: "Redirect", 8: "Echo Request",
  11: "Time Exceeded", 12: "Parameter Problem", 13: "Timestamp", 14: "Timestamp Reply",
};
const CODE_NAMES: Record<number, Record<number, string>> = {
  3: {
    0: "Net Unreachable", 1: "Host Unreachable", 2: "Protocol Unreachable", 3: "Port Unreachable",
    4: "Fragmentation Needed and DF Set", 5: "Source Route Failed", 13: "Communication Administratively Prohibited",
  },
  11: { 0: "TTL exceeded in transit", 1: "Fragment reassembly time exceeded" },
};
/** Типы-ошибки: в данных лежит заголовок исходного IP-пакета + 8 байт его данных. */
const ERROR_TYPES = new Set([3, 4, 5, 11, 12]);

const inRange = (v: number, max: number) => Number.isInteger(v) && v >= 0 && v <= max;

export function encodeIcmp(f: IcmpFields, payload: Uint8Array = new Uint8Array(0)): Uint8Array | null {
  if (!inRange(f.type, 255) || !inRange(f.code, 255) || !inRange(f.rest, 0xffffffff) ||
      (f.checksum !== undefined && !inRange(f.checksum, 0xffff))) {
    return null;
  }
  const h = new Uint8Array(8);
  h[0] = f.type;
  h[1] = f.code;
  put32(h, 4, f.rest);
  const b = concat(h, payload);
  put16(b, 2, f.checksum ?? internetChecksum(b));
  return b;
}

export interface IcmpDecodeOptions {
  /** false — сообщение неполное (первый фрагмент): контрольную сумму проверить нельзя. */
  complete?: boolean;
}

export function decodeIcmp(b: Uint8Array, opts: IcmpDecodeOptions = {}): DecodeResult<IcmpFields> {
  if (b.length < 8) return { ok: false, error: `ICMP: сообщение короче 8 байт (${b.length})` };
  const fields: IcmpFields = { type: b[0]!, code: b[1]!, checksum: u16(b, 2), rest: u32(b, 4) };
  const complete = opts.complete ?? true;
  const checksumOk = complete ? internetChecksum(b) === 0 : undefined;
  const t = fields.type;
  const codeName = CODE_NAMES[t]?.[fields.code];
  const info: FieldInfo[] = [
    field("icmp.type", 0, 8, t, `${t}${TYPE_NAMES[t] ? ` (${TYPE_NAMES[t]})` : ""}`),
    field("icmp.code", 8, 8, fields.code, `${fields.code}${codeName ? ` (${codeName})` : ""}`),
    field("icmp.checksum", 16, 16, fields.checksum!,
      `${hex16(fields.checksum!)}${checksumOk === undefined ? " [unverified: incomplete message]" : checksumOk ? " [correct]" : " [incorrect]"}`),
  ];
  if (t === 0 || t === 8) {
    const id = u16(b, 4);
    const seq = u16(b, 6);
    info.push(field("icmp.id", 32, 16, id, `${id} (${hex16(id)})`), field("icmp.seq", 48, 16, seq));
  } else if (t === 3 && fields.code === 4) {
    info.push(field("icmp.unused", 32, 16, u16(b, 4)), field("icmp.mtu", 48, 16, u16(b, 6)));
  } else if (ERROR_TYPES.has(t)) {
    info.push(field("icmp.unused", 32, 32, fields.rest));
  } else {
    info.push(field("icmp.rest", 32, 32, fields.rest, "0x" + fields.rest.toString(16).padStart(8, "0")));
  }
  return {
    ok: true,
    value: {
      fields, info, headerLength: 8,
      payload: b.subarray(8),
      ...(checksumOk !== undefined ? { checksumOk } : {}),
      ...(ERROR_TYPES.has(t) ? { next: "ipv4" as const } : {}),
    },
  };
}
