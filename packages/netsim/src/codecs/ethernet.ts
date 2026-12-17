// Ethernet II (IEEE 802.3, формат DIX): получатель, отправитель, EtherType. Без FCS.

import { concat, hex16, macToString, parseMac, put16, u16 } from "./bytes";
import { field, type DecodeResult } from "./codec";

export interface EthernetFields {
  dst: string;
  src: string;
  ethertype: number; // ≥ 0x0600 — EtherType; ≤ 1500 — длина (кадр 802.3)
}

export const ETHERTYPE = { ipv4: 0x0800, arp: 0x0806, vlan: 0x8100, ipv6: 0x86dd } as const;
const NAMES: Record<number, string> = { 0x0800: "IPv4", 0x0806: "ARP", 0x8100: "802.1Q", 0x86dd: "IPv6" };

export const ETHERNET_HEADER = 14;

export function encodeEthernet(f: EthernetFields, payload: Uint8Array = new Uint8Array(0)): Uint8Array | null {
  const dst = parseMac(f.dst);
  const src = parseMac(f.src);
  if (!dst || !src || !Number.isInteger(f.ethertype) || f.ethertype < 0 || f.ethertype > 0xffff) return null;
  const h = new Uint8Array(ETHERNET_HEADER);
  h.set(dst, 0);
  h.set(src, 6);
  put16(h, 12, f.ethertype);
  return concat(h, payload);
}

function macDisplay(mac: string): string {
  if (mac === "ff:ff:ff:ff:ff:ff") return `${mac} (broadcast)`;
  return parseInt(mac.slice(0, 2), 16) & 1 ? `${mac} (multicast)` : mac;
}

export function decodeEthernet(b: Uint8Array): DecodeResult<EthernetFields> {
  if (b.length < ETHERNET_HEADER) return { ok: false, error: `Ethernet: кадр короче заголовка (${b.length} < 14 байт)` };
  const fields: EthernetFields = { dst: macToString(b, 0), src: macToString(b, 6), ethertype: u16(b, 12) };
  const t = fields.ethertype;
  const typeDisplay = t <= 1500 ? `${t} (length, 802.3 frame)` : `${hex16(t)}${NAMES[t] ? ` (${NAMES[t]})` : ""}`;
  const next = t === ETHERTYPE.ipv4 ? "ipv4" : t === ETHERTYPE.arp ? "arp" : undefined;
  return {
    ok: true,
    value: {
      fields,
      info: [
        field("eth.dst", 0, 48, fields.dst, macDisplay(fields.dst)),
        field("eth.src", 48, 48, fields.src, macDisplay(fields.src)),
        field("eth.type", 96, 16, t, typeDisplay),
      ],
      headerLength: ETHERNET_HEADER,
      payload: b.subarray(ETHERNET_HEADER),
      ...(next ? { next } : {}),
    },
  };
}
