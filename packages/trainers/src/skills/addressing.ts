// Адрес сети, broadcast, диапазон и число узлов, маска ↔ префикс, wildcard.

import { broadcastOf, ip, maskOf, networkOf } from "../ipv4";
import type { Rng } from "../rng";
import {
  addrFor, andStep, broadcastStep, hostBitsSteps, hostsFor, maskStep, notationFor, prefixFor, prompt, step,
  type Notation,
} from "../steps";
import type { Difficulty, Generated, Message } from "../types";

function hostPrompt(skill: string, given: Notation, addr: number, prefix: number): Message {
  return given === "prefix"
    ? prompt(`${skill}.prefix`, { ip: ip(addr), prefix })
    : prompt(`${skill}.mask`, { ip: ip(addr), mask: ip(maskOf(prefix)) });
}

function host(rng: Rng, d: Difficulty) {
  const prefix = prefixFor(rng, d, 1, 30);
  const given = notationFor(rng, d);
  return { prefix, given, addr: addrFor(rng, d, prefix) };
}

export function ipv4Network(rng: Rng, d: Difficulty): Generated {
  const { prefix, given, addr } = host(rng, d);
  return {
    prompt: hostPrompt("ipv4_network", given, addr, prefix),
    answer: { kind: "ipv4", value: ip(networkOf(addr, prefix)) },
    solution: [maskStep(prefix, given), andStep(addr, prefix)],
  };
}

export function ipv4Broadcast(rng: Rng, d: Difficulty): Generated {
  const { prefix, given, addr } = host(rng, d);
  return {
    prompt: hostPrompt("ipv4_broadcast", given, addr, prefix),
    answer: { kind: "ipv4", value: ip(broadcastOf(addr, prefix)) },
    solution: [maskStep(prefix, given), andStep(addr, prefix), broadcastStep(addr, prefix)],
  };
}

export function ipv4HostRange(rng: Rng, d: Difficulty): Generated {
  const { prefix, given, addr } = host(rng, d);
  const first = ip(networkOf(addr, prefix) + 1);
  const last = ip(broadcastOf(addr, prefix) - 1);
  return {
    prompt: hostPrompt("ipv4_host_range", given, addr, prefix),
    answer: { kind: "range", value: { first, last } },
    solution: [maskStep(prefix, given), andStep(addr, prefix), broadcastStep(addr, prefix), step("host_range", { first, last })],
  };
}

/** Число узлов по префиксу или маске; на 4–5 иногда наоборот — префикс по числу узлов. */
export function ipv4HostCount(rng: Rng, d: Difficulty): Generated {
  if (d >= 4 && rng.chance(0.4)) {
    const hosts = hostsFor(rng, rng.int(2, d === 4 ? 16 : 24));
    const { hostBits, steps } = hostBitsSteps(hosts);
    return {
      prompt: prompt("ipv4_host_count.reverse", { hosts }),
      answer: { kind: "prefix", value: 32 - hostBits },
      solution: steps,
    };
  }
  const prefix = prefixFor(rng, d, 1, 30);
  const given = notationFor(rng, d);
  const hostBits = 32 - prefix;
  const hosts = 2 ** hostBits - 2;
  return {
    prompt: given === "prefix" ? prompt("ipv4_host_count.prefix", { prefix }) : prompt("ipv4_host_count.mask", { mask: ip(maskOf(prefix)) }),
    answer: { kind: "number", value: hosts },
    solution: [
      ...(given === "mask" ? [maskStep(prefix, given)] : []),
      step("host_count", { prefix, hostBits, total: 2 ** hostBits, hosts }),
    ],
  };
}

function octetStep(prefix: number): Message[] {
  if (prefix % 8 === 0) return [];
  const octet = Math.floor(prefix / 8) + 1;
  const value = (maskOf(prefix) >>> (8 * (4 - octet))) & 255;
  return [step("mask_octet", { octet, octetBin: value.toString(2).padStart(8, "0"), value, ones: prefix % 8 })];
}

export function maskPrefix(rng: Rng, d: Difficulty): Generated {
  const prefix = prefixFor(rng, d, 0, 32);
  const mask = ip(maskOf(prefix));
  return rng.chance(0.5)
    ? {
        prompt: prompt("mask_prefix.to_prefix", { mask }),
        answer: { kind: "prefix", value: prefix },
        solution: [...octetStep(prefix), maskStep(prefix, "mask")],
      }
    : {
        prompt: prompt("mask_prefix.to_mask", { prefix }),
        answer: { kind: "ipv4", value: mask },
        solution: [maskStep(prefix, "prefix"), ...octetStep(prefix)],
      };
}

type WildcardVariant = "mask_to_wc" | "wc_to_mask" | "prefix_to_wc" | "wc_to_prefix";

export function wildcard(rng: Rng, d: Difficulty): Generated {
  const prefix = prefixFor(rng, d, 0, 32);
  const variants: readonly WildcardVariant[] =
    d <= 2 ? ["mask_to_wc"] : d === 3 ? ["mask_to_wc", "wc_to_mask"] : ["mask_to_wc", "wc_to_mask", "prefix_to_wc", "wc_to_prefix"];
  const variant = rng.pick(variants);
  const mask = ip(maskOf(prefix));
  const wc = ip(~maskOf(prefix) >>> 0);
  const toWc = step("wildcard", { mask, wildcard: wc });
  const toMask = step("wildcard_to_mask", { wildcard: wc, mask });
  switch (variant) {
    case "mask_to_wc":
      return { prompt: prompt("wildcard.mask_to_wc", { mask }), answer: { kind: "ipv4", value: wc }, solution: [toWc] };
    case "wc_to_mask":
      return { prompt: prompt("wildcard.wc_to_mask", { wildcard: wc }), answer: { kind: "ipv4", value: mask }, solution: [toMask] };
    case "prefix_to_wc":
      return { prompt: prompt("wildcard.prefix_to_wc", { prefix }), answer: { kind: "ipv4", value: wc }, solution: [maskStep(prefix, "prefix"), toWc] };
    case "wc_to_prefix":
      return {
        prompt: prompt("wildcard.wc_to_prefix", { wildcard: wc }),
        answer: { kind: "prefix", value: prefix },
        solution: [toMask, maskStep(prefix, "mask")],
      };
  }
}
