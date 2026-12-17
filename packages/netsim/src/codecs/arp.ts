// ARP (RFC 826) для Ethernet + IPv4: 28 байт.

import { concat, hex16, ipToString, macToString, parseIp, parseMac, put16, u16 } from "./bytes";
import { field, type DecodeResult } from "./codec";

export interface ArpFields {
  htype: number; // 1 — Ethernet
  ptype: number; // 0x0800 — IPv4
  hlen: number; // 6
  plen: number; // 4
  op: number; // 1 — запрос, 2 — ответ
  senderMac: string;
  senderIp: string;
  targetMac: string;
  targetIp: string;
}

export const ARP_LENGTH = 28;
export const ARP_OP = { request: 1, reply: 2 } as const;

/** Поля запроса/ответа для Ethernet + IPv4 с подставленными типами и длинами. */
export function arpFields(op: number, senderMac: string, senderIp: string, targetMac: string, targetIp: string): ArpFields {
  return { htype: 1, ptype: 0x0800, hlen: 6, plen: 4, op, senderMac, senderIp, targetMac, targetIp };
}

export function encodeArp(f: ArpFields, payload: Uint8Array = new Uint8Array(0)): Uint8Array | null {
  if (f.htype !== 1 || f.ptype !== 0x0800 || f.hlen !== 6 || f.plen !== 4) return null;
  const sha = parseMac(f.senderMac);
  const spa = parseIp(f.senderIp);
  const tha = parseMac(f.targetMac);
  const tpa = parseIp(f.targetIp);
  if (!sha || !spa || !tha || !tpa || !Number.isInteger(f.op) || f.op < 0 || f.op > 0xffff) return null;
  const b = new Uint8Array(ARP_LENGTH);
  put16(b, 0, f.htype);
  put16(b, 2, f.ptype);
  b[4] = f.hlen;
  b[5] = f.plen;
  put16(b, 6, f.op);
  b.set(sha, 8);
  b.set(spa, 14);
  b.set(tha, 18);
  b.set(tpa, 24);
  return concat(b, payload);
}

const OP_NAMES: Record<number, string> = { 1: "request", 2: "reply" };

export function decodeArp(b: Uint8Array): DecodeResult<ArpFields> {
  if (b.length < ARP_LENGTH) return { ok: false, error: `ARP: пакет короче 28 байт (${b.length})` };
  const htype = u16(b, 0);
  const ptype = u16(b, 2);
  const hlen = b[4]!;
  const plen = b[5]!;
  if (htype !== 1 || ptype !== 0x0800 || hlen !== 6 || plen !== 4) {
    return { ok: false, error: `ARP: поддерживается только Ethernet/IPv4 (htype ${htype}, ptype ${hex16(ptype)}, hlen ${hlen}, plen ${plen})` };
  }
  const fields: ArpFields = {
    htype, ptype, hlen, plen,
    op: u16(b, 6),
    senderMac: macToString(b, 8),
    senderIp: ipToString(b, 14),
    targetMac: macToString(b, 18),
    targetIp: ipToString(b, 24),
  };
  return {
    ok: true,
    value: {
      fields,
      info: [
        field("arp.htype", 0, 16, htype, "1 (Ethernet)"),
        field("arp.ptype", 16, 16, ptype, `${hex16(ptype)} (IPv4)`),
        field("arp.hlen", 32, 8, hlen),
        field("arp.plen", 40, 8, plen),
        field("arp.opcode", 48, 16, fields.op, `${fields.op}${OP_NAMES[fields.op] ? ` (${OP_NAMES[fields.op]})` : ""}`),
        field("arp.sender_mac", 64, 48, fields.senderMac),
        field("arp.sender_ip", 112, 32, fields.senderIp),
        field("arp.target_mac", 144, 48, fields.targetMac),
        field("arp.target_ip", 192, 32, fields.targetIp),
      ],
      headerLength: ARP_LENGTH,
      payload: b.subarray(ARP_LENGTH),
    },
  };
}
