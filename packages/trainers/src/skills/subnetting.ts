// Разбиение на равные подсети, VLSM, суммаризация.

import { bits32, cidr, ip, maskOf, networkOf } from "../ipv4";
import type { Rng } from "../rng";
import { addrFor, hostBitsSteps, hostsFor, prompt, step, subnetStep } from "../steps";
import type { Difficulty, Generated, Message } from "../types";

/** Случайная сеть /prefix (адрес выровнен). */
function networkFor(rng: Rng, d: Difficulty, prefix: number): number {
  return networkOf(addrFor(rng, d, prefix), prefix);
}

// [префикс исходной сети от, до, наибольшее число бит на подсети]
const SPLIT: Record<Difficulty, readonly [number, number, number]> = {
  1: [24, 24, 2], 2: [24, 24, 4], 3: [16, 23, 5], 4: [8, 24, 7], 5: [8, 26, 9],
};

export function subnetSplit(rng: Rng, d: Difficulty): Generated {
  const [lo, hi, maxBits] = SPLIT[d];
  const prefix = rng.int(lo, hi);
  const net = networkFor(rng, d, prefix);
  const bits = rng.int(1, Math.min(maxBits, 30 - prefix));
  const newPrefix = prefix + bits;
  const subnets = 2 ** bits;
  const byHosts = d >= 4 && rng.chance(0.5);
  // По числу подсетей: на 1 — ровно степень двойки, дальше — любое число, которому нужно ровно bits бит.
  // По числу узлов: столько, чтобы наименьшая подходящая подсеть была ровно /newPrefix.
  const count = byHosts ? 0 : d === 1 ? subnets : rng.int(subnets / 2 + 1, subnets);
  const hosts = byHosts ? hostsFor(rng, 32 - newPrefix) : 0;
  const index = rng.int(1, byHosts ? subnets : count);
  const block = 2 ** (32 - newPrefix);
  const subnet = cidr(net + (index - 1) * block, newPrefix);
  const head: Message[] = byHosts
    ? [...hostBitsSteps(hosts).steps, step("split_count", { prefix, newPrefix, subnets })]
    : [
        step("split_bits", { count, bits, subnets }),
        step("split_prefix", { prefix, bits, newPrefix, mask: ip(maskOf(newPrefix)) }),
      ];
  return {
    prompt: byHosts
      ? prompt("subnet_split.hosts", { network: cidr(net, prefix), hosts, index })
      : prompt("subnet_split.count", { network: cidr(net, prefix), count, index }),
    answer: { kind: "cidr", value: subnet },
    solution: [
      ...head,
      step("subnet_step", { block, ...subnetStep(newPrefix) }),
      step("nth_subnet", { index, network: ip(net), subnet }),
    ],
  };
}

// [префикс сети от, до, сегментов от, до]
const VLSM: Record<Difficulty, readonly [number, number, number, number]> = {
  1: [24, 24, 2, 2], 2: [24, 24, 3, 3], 3: [23, 24, 3, 4], 4: [20, 24, 4, 5], 5: [16, 26, 4, 6],
};

export function vlsm(rng: Rng, d: Difficulty): Generated {
  const [lo, hi, nLo, nHi] = VLSM[d];
  const prefix = rng.int(lo, hi);
  const net = networkFor(rng, d, prefix);
  const n = rng.int(nLo, nHi);
  // Размеры блоков (хостовые биты): каждый следующий помещается в остаток, оставляя хотя бы /30 остальным.
  let free = 2 ** (32 - prefix);
  const sizes: number[] = [];
  for (let i = 0; i < n; i++) {
    const room = free - 4 * (n - i - 1);
    let max = 2;
    while (max + 1 < 32 - prefix && 2 ** (max + 1) <= room) max++;
    const hb = rng.int(Math.max(2, max - 3), max);
    sizes.push(hb);
    free -= 2 ** hb;
  }
  if (d >= 4 && rng.chance(0.5)) sizes[n - 1] = 2; // канал точка-точка
  const segments = rng.shuffle(sizes).map((hb, i) => ({ id: "ABCDEF"[i]!, hosts: hostsFor(rng, hb) }));
  // Эталон: от большего к меньшему (при равенстве — по порядку списка), каждый блок сразу за предыдущим.
  const order = [...segments].sort((a, b) => b.hosts - a.hosts);
  const value: Record<string, string> = {};
  const steps: Message[] = [step("vlsm_order", { order: order.map((s) => `${s.id} (${s.hosts})`).join(", ") })];
  let next = net;
  for (const s of order) {
    const { hostBits } = hostBitsSteps(s.hosts);
    value[s.id] = cidr(next, 32 - hostBits);
    steps.push(step("vlsm_segment", { id: s.id, hosts: s.hosts, need: s.hosts + 2, block: 2 ** hostBits, prefix: 32 - hostBits, subnet: value[s.id]! }));
    next += 2 ** hostBits;
  }
  return {
    prompt: prompt("vlsm", { network: cidr(net, prefix), segments: segments.map((s) => `${s.id} — ${s.hosts}`).join(", ") }),
    answer: { kind: "vlsm", network: cidr(net, prefix), segments, value },
    solution: steps,
  };
}

// [длина суммы от, до]; на 1–3 — полный набор подсетей /(сумма + k), на 4–5 — разные префиксы вразброс
const SUMMARY: Record<Difficulty, readonly [number, number]> = {
  1: [23, 23], 2: [21, 22], 3: [16, 26], 4: [12, 26], 5: [8, 28],
};

export function summarize(rng: Rng, d: Difficulty): Generated {
  const [lo, hi] = SUMMARY[d];
  const prefix = rng.int(lo, hi);
  const base = networkFor(rng, d, prefix);
  const half = 2 ** (31 - prefix);
  let nets: [number, number][] = [];
  if (d <= 3) {
    const sub = d === 1 ? 24 : d === 2 ? 24 : prefix + rng.int(1, 3);
    for (let a = base; a < base + 2 * half; a += 2 ** (32 - sub)) nets.push([a, sub]);
  } else {
    // Первая сеть — в левой половине суммы, вторая — в правой: так сумма ровно /prefix.
    const k = rng.int(d === 4 ? 2 : 3, d === 4 ? 5 : 6);
    for (let i = 0; i < k; i++) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const p = rng.int(prefix + 1, Math.min(30, prefix + 8));
        const side = i < 2 ? i : rng.int(0, 1);
        const addr = base + side * half + rng.int(0, 2 ** (p - prefix - 1) - 1) * 2 ** (32 - p);
        const overlaps = nets.some(([a, q]) => networkOf(addr, Math.min(p, q)) === networkOf(a, Math.min(p, q)));
        if (!overlaps) {
          nets.push([addr, p]);
          break;
        }
      }
    }
    nets = rng.shuffle(nets);
  }
  const mask = ip(maskOf(prefix));
  const summary = cidr(base, prefix);
  return {
    prompt: prompt("summarize", { networks: nets.map(([a, p]) => cidr(a, p)).join(", ") }),
    answer: { kind: "cidr", value: summary },
    solution: [
      ...nets.map(([a, p]) => step("summary_bits", { network: cidr(a, p), bin: bits32(a) })),
      step("summary_common", { bits: prefix }),
      step("summary_result", { summary, mask }),
    ],
  };
}
