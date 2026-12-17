// IPv4 (RFC 791): заголовок 20–60 байт, контрольная сумма только по заголовку.

import { bytesToHex } from "../hex";
import { hex16, hex8, internetChecksum, ipToString, parseIp, put16, u16 } from "./bytes";
import { field, type DecodeResult } from "./codec";

export interface Ipv4Fields {
  version: number; // 4
  ihl?: number; // длина заголовка в 32-битных словах; нет — вычислить по options
  dscp: number;
  ecn: number;
  totalLength?: number; // нет — заголовок + данные
  identification: number;
  flags: { reserved: boolean; df: boolean; mf: boolean };
  fragmentOffset: number; // в 8-байтовых блоках
  ttl: number;
  protocol: number;
  checksum?: number; // нет — вычислить
  src: string;
  dst: string;
  options: Uint8Array; // сырые опции, длина кратна 4
}

export const IP_PROTO = { icmp: 1, tcp: 6, udp: 17 } as const;
const PROTO_NAMES: Record<number, string> = { 1: "ICMP", 2: "IGMP", 6: "TCP", 17: "UDP", 89: "OSPF" };

const inRange = (v: number, max: number) => Number.isInteger(v) && v >= 0 && v <= max;

export function encodeIpv4(f: Ipv4Fields, payload: Uint8Array = new Uint8Array(0)): Uint8Array | null {
  const src = parseIp(f.src);
  const dst = parseIp(f.dst);
  if (!src || !dst || f.options.length % 4 !== 0 || f.options.length > 40) return null;
  const ihl = f.ihl ?? 5 + f.options.length / 4;
  const headerLength = ihl * 4;
  const totalLength = f.totalLength ?? headerLength + payload.length;
  if (
    headerLength !== 20 + f.options.length ||
    !inRange(f.version, 15) || !inRange(f.dscp, 63) || !inRange(f.ecn, 3) ||
    !inRange(totalLength, 0xffff) || !inRange(f.identification, 0xffff) ||
    !inRange(f.fragmentOffset, 0x1fff) || !inRange(f.ttl, 255) || !inRange(f.protocol, 255) ||
    (f.checksum !== undefined && !inRange(f.checksum, 0xffff))
  ) {
    return null;
  }
  const b = new Uint8Array(headerLength + payload.length);
  b[0] = (f.version << 4) | ihl;
  b[1] = (f.dscp << 2) | f.ecn;
  put16(b, 2, totalLength);
  put16(b, 4, f.identification);
  const flags = (f.flags.reserved ? 4 : 0) | (f.flags.df ? 2 : 0) | (f.flags.mf ? 1 : 0);
  put16(b, 6, (flags << 13) | f.fragmentOffset);
  b[8] = f.ttl;
  b[9] = f.protocol;
  b.set(src, 12);
  b.set(dst, 16);
  b.set(f.options, 20);
  put16(b, 10, f.checksum ?? internetChecksum(b.subarray(0, headerLength)));
  b.set(payload, headerLength);
  return b;
}

export interface Ipv4DecodeOptions {
  /** Пакет внутри ICMP-ошибки может быть обрезан: данные берутся сколько есть. */
  allowTruncated?: boolean;
}

export function decodeIpv4(b: Uint8Array, opts: Ipv4DecodeOptions = {}): DecodeResult<Ipv4Fields> {
  if (b.length < 20) return { ok: false, error: `IPv4: пакет короче минимального заголовка (${b.length} < 20 байт)` };
  const version = b[0]! >> 4;
  const ihl = b[0]! & 0x0f;
  if (version !== 4) return { ok: false, error: `IPv4: версия ${version}, ожидается 4` };
  if (ihl < 5) return { ok: false, error: `IPv4: IHL ${ihl} меньше 5` };
  const headerLength = ihl * 4;
  if (headerLength > b.length) return { ok: false, error: `IPv4: заголовок ${headerLength} байт длиннее пакета (${b.length})` };
  const totalLength = u16(b, 2);
  if (totalLength < headerLength) return { ok: false, error: `IPv4: Total Length ${totalLength} меньше заголовка ${headerLength}` };
  const truncated = totalLength > b.length;
  if (truncated && !opts.allowTruncated) {
    return { ok: false, error: `IPv4: Total Length ${totalLength} больше полученных ${b.length} байт (пакет обрезан)` };
  }
  const flagsOffset = u16(b, 6);
  const flagBits = flagsOffset >> 13;
  const fields: Ipv4Fields = {
    version, ihl,
    dscp: b[1]! >> 2,
    ecn: b[1]! & 3,
    totalLength,
    identification: u16(b, 4),
    flags: { reserved: (flagBits & 4) !== 0, df: (flagBits & 2) !== 0, mf: (flagBits & 1) !== 0 },
    fragmentOffset: flagsOffset & 0x1fff,
    ttl: b[8]!,
    protocol: b[9]!,
    checksum: u16(b, 10),
    src: ipToString(b, 12),
    dst: ipToString(b, 16),
    options: b.slice(20, headerLength),
  };
  const checksumOk = internetChecksum(b.subarray(0, headerLength)) === 0;
  const fl = fields.flags;
  const flagNames = [fl.reserved && "Reserved", fl.df && "DF", fl.mf && "MF"].filter(Boolean).join(", ");
  const info = [
    field("ipv4.version", 0, 4, version),
    field("ipv4.ihl", 4, 4, ihl, `${ihl} (${headerLength} bytes)`),
    field("ipv4.dscp", 8, 6, fields.dscp, hex8(fields.dscp)),
    field("ipv4.ecn", 14, 2, fields.ecn),
    field("ipv4.total_length", 16, 16, totalLength),
    field("ipv4.id", 32, 16, fields.identification, `${hex16(fields.identification)} (${fields.identification})`),
    field("ipv4.flags", 48, 3, flagBits, `${hex8(flagBits)}${flagNames ? ` (${flagNames})` : ""}`),
    field("ipv4.flags.rb", 48, 1, fl.reserved, `Reserved bit: ${fl.reserved ? "set" : "not set"}`),
    field("ipv4.flags.df", 49, 1, fl.df, `Don't fragment: ${fl.df ? "set" : "not set"}`),
    field("ipv4.flags.mf", 50, 1, fl.mf, `More fragments: ${fl.mf ? "set" : "not set"}`),
    field("ipv4.frag_offset", 51, 13, fields.fragmentOffset, `${fields.fragmentOffset} (${fields.fragmentOffset * 8} bytes)`),
    field("ipv4.ttl", 64, 8, fields.ttl),
    field("ipv4.proto", 72, 8, fields.protocol, `${fields.protocol}${PROTO_NAMES[fields.protocol] ? ` (${PROTO_NAMES[fields.protocol]})` : ""}`),
    field("ipv4.checksum", 80, 16, fields.checksum!, `${hex16(fields.checksum!)} [${checksumOk ? "correct" : "incorrect"}]`),
    field("ipv4.src", 96, 32, fields.src),
    field("ipv4.dst", 128, 32, fields.dst),
  ];
  if (headerLength > 20) info.push(field("ipv4.options", 160, (headerLength - 20) * 8, bytesToHex(fields.options)));
  const next = fields.protocol === IP_PROTO.icmp && fields.fragmentOffset === 0 ? "icmp" : undefined;
  return {
    ok: true,
    value: {
      fields, info, headerLength, checksumOk,
      payload: b.subarray(headerLength, Math.min(totalLength, b.length)),
      ...(next ? { next } : {}),
    },
  };
}
