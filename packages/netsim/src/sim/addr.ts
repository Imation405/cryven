// IPv4-адреса как 32-битные числа: префиксы, маски, выбор маршрута.

import type { RouteRow } from "../types";

export function ipToNum(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(p) || Number(p) > 255) return null;
    n = n * 256 + Number(p);
  }
  return n;
}

export function numToIp(n: number): string {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}

export function prefixMask(len: number): number {
  return len === 0 ? 0 : (0xffffffff << (32 - len)) >>> 0;
}

/** "255.255.255.0" → 24; null, если маска не непрерывная. */
export function maskToPrefix(mask: string): number | null {
  const n = ipToNum(mask);
  if (n === null) return null;
  for (let len = 0; len <= 32; len++) if (prefixMask(len) === n) return len;
  return null;
}

export interface Cidr {
  ip: string;
  len: number;
}

/** "10.0.1.10/24" → {ip, len}; null при ошибке. */
export function parseCidr(s: string): Cidr | null {
  const m = /^([\d.]+)\/(\d{1,2})$/.exec(s);
  if (!m) return null;
  const len = Number(m[2]);
  if (ipToNum(m[1]!) === null || len > 32) return null;
  return { ip: m[1]!, len };
}

/** Адрес сети: "10.0.1.10", 24 → "10.0.1.0/24". */
export function networkOf(ip: string, len: number): string {
  return `${numToIp((ipToNum(ip)! & prefixMask(len)) >>> 0)}/${len}`;
}

export function inPrefix(ip: string, prefix: string): boolean {
  const [net, lenStr] = prefix.split("/");
  const len = Number(lenStr);
  const a = ipToNum(ip);
  const b = ipToNum(net!);
  if (a === null || b === null) return false;
  const m = prefixMask(len);
  return ((a & m) >>> 0) === ((b & m) >>> 0);
}

export const prefixLen = (prefix: string): number => Number(prefix.split("/")[1]);

export interface RouteChoice {
  route: RouteRow;
  candidates: RouteRow[]; // все подходящие маршруты, лучший — первый
}

/** Longest prefix match; при равной длине — меньше AD, затем меньше метрика. */
export function lookupRoute(routes: readonly RouteRow[], dst: string): RouteChoice | null {
  const candidates = routes
    .filter((r) => inPrefix(dst, r.prefix))
    .sort((x, y) => prefixLen(y.prefix) - prefixLen(x.prefix) || x.ad - y.ad || x.metric - y.metric);
  const route = candidates[0];
  return route ? { route, candidates } : null;
}
