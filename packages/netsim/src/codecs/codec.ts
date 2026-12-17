import type { FieldInfo, Result } from "../types";

export interface Decoded<T> {
  fields: T; // типизированный объект: encode(fields, payload) восстанавливает байты
  info: FieldInfo[]; // для инспектора, в порядке следования
  headerLength: number; // байт
  payload: Uint8Array;
  next?: "arp" | "ipv4" | "icmp";
  checksumOk?: boolean;
}

export type DecodeResult<T> = Result<Decoded<T>>;

export function field(
  path: string,
  offsetBits: number,
  lengthBits: number,
  value: string | number | boolean,
  display?: string,
): FieldInfo {
  return { path, offsetBits, lengthBits, value, display: display ?? String(value), descKey: `field.${path}` };
}
