// Адреса IPv4 как беззнаковые 32-битные числа.

export function maskOf(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

/** Длина префикса маски или null, если единицы идут не подряд. */
export function prefixOf(mask: number): number | null {
  const inv = ~mask >>> 0;
  return (inv & (inv + 1)) === 0 ? Math.clz32(inv) : null;
}

export function networkOf(addr: number, prefix: number): number {
  return (addr & maskOf(prefix)) >>> 0;
}

export function broadcastOf(addr: number, prefix: number): number {
  return (addr | ~maskOf(prefix)) >>> 0;
}

export function ip(n: number): string {
  return `${n >>> 24}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

export function cidr(addr: number, prefix: number): string {
  return `${ip(addr)}/${prefix}`;
}

export function octets(a: number, b: number, c: number, d: number): number {
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

/** "11000000.10101000.00000001.00000000" */
export function bits32(n: number): string {
  return ip(n).split(".").map((o) => Number(o).toString(2).padStart(8, "0")).join(".");
}
