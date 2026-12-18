// Шаги решения (ключи trainer.step.*) и общие куски генераторов.

import { bits32, broadcastOf, ip, maskOf, networkOf, octets } from "./ipv4";
import type { Difficulty, Message } from "./types";
import type { Rng } from "./rng";

export function step(key: string, params: Message["params"]): Message {
  return { key: `trainer.step.${key}`, params };
}

export function prompt(key: string, params: Message["params"]): Message {
  return { key: `trainer.${key}`, params };
}

export type Notation = "prefix" | "mask";

export function maskStep(prefix: number, given: Notation): Message {
  const mask = maskOf(prefix);
  return given === "prefix"
    ? step("prefix_to_mask", { prefix, mask: ip(mask), maskBin: bits32(mask) })
    : step("mask_to_prefix", { mask: ip(mask), maskBin: bits32(mask), prefix });
}

export function andStep(addr: number, prefix: number): Message {
  const net = networkOf(addr, prefix);
  return step("and", { ip: ip(addr), ipBin: bits32(addr), maskBin: bits32(maskOf(prefix)), netBin: bits32(net), network: ip(net) });
}

export function broadcastStep(addr: number, prefix: number): Message {
  const b = broadcastOf(addr, prefix);
  return step("broadcast", { hostBits: 32 - prefix, wildcard: ip(~maskOf(prefix) >>> 0), broadcastBin: bits32(b), broadcast: ip(b) });
}

/** Сколько хостовых бит нужно под hosts узлов: шаги и результат. */
export function hostBitsSteps(hosts: number): { hostBits: number; steps: Message[] } {
  let hostBits = 2;
  while (2 ** hostBits < hosts + 2) hostBits++;
  return {
    hostBits,
    steps: [
      step("hosts_needed", { hosts, need: hosts + 2 }),
      step("block_fit", { need: hosts + 2, hostBits, block: 2 ** hostBits }),
      step("prefix_from_host_bits", { hostBits, prefix: 32 - hostBits, mask: ip(maskOf(32 - hostBits)) }),
    ],
  };
}

/** Число узлов, для которого минимальный блок — ровно 2^hostBits адресов. */
export function hostsFor(rng: Rng, hostBits: number): number {
  return rng.int(Math.max(2, 2 ** (hostBits - 1) - 1), 2 ** hostBits - 2);
}

/**
 * Префикс по сложности: 1 — /8, /16, /24; 2 — последний октет (25–30); 3 — третий октет (17–23);
 * 4 — любой от 9 до 30; 5 — любой из [lo, hi].
 */
export function prefixFor(rng: Rng, d: Difficulty, lo: number, hi: number): number {
  switch (d) {
    case 1: return rng.pick([8, 16, 24]);
    case 2: return rng.int(25, 30);
    case 3: return rng.int(17, 23);
    case 4: return rng.int(9, 30);
    case 5: return rng.int(lo, hi);
  }
}

/** Как дана сеть: 1 — префикс или «круглая» маска; 2–3 — префикс; 4–5 — префикс или маска. */
export function notationFor(rng: Rng, d: Difficulty): Notation {
  return d === 2 || d === 3 ? "prefix" : rng.pick(["prefix", "mask"] as const);
}

/** Адрес узла: на 1–3 — из частных диапазонов (RFC 1918), дальше — любой одноадресный 1–223, кроме 127. */
export function addrFor(rng: Rng, d: Difficulty, prefix: number): number {
  const r = () => rng.int(0, 255);
  if (d <= 3) {
    const kind = prefix <= 8 ? 0 : rng.int(0, 2);
    if (kind === 0) return octets(10, r(), r(), r());
    if (kind === 1) return octets(172, rng.int(16, 31), r(), r());
    return octets(192, 168, r(), r());
  }
  const first = rng.int(1, 222);
  return octets(first >= 127 ? first + 1 : first, r(), r(), r());
}

/** Шаг между соседними подсетями /prefix: в каком октете (1–4) и на сколько. */
export function subnetStep(prefix: number): { octet: number; step: number } {
  const hostBits = 32 - prefix;
  return { octet: 4 - Math.floor(hostBits / 8), step: 2 ** (hostBits % 8) };
}
