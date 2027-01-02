import { TRAINER_SKILLS } from "@cryven/content-schema";
import { fnv1a, Rng } from "./rng";
import { ipv4Broadcast, ipv4HostCount, ipv4HostRange, ipv4Network, maskPrefix, wildcard } from "./skills/addressing";
import { binDec } from "./skills/bin-dec";
import { ipv6Compress, ipv6Eui64, ipv6Prefix, ipv6Type } from "./skills/ipv6";

import { subnetSplit, summarize, vlsm } from "./skills/subnetting";
import type { Difficulty, Generated, Skill, Task } from "./types";

export const SKILLS: readonly Skill[] = TRAINER_SKILLS;

const GENERATORS: Record<Skill, (rng: Rng, d: Difficulty) => Generated> = {
  bin_dec: binDec,
  ipv4_network: ipv4Network,
  ipv4_broadcast: ipv4Broadcast,
  ipv4_host_range: ipv4HostRange,
  ipv4_host_count: ipv4HostCount,
  mask_prefix: maskPrefix,
  wildcard,
  subnet_split: subnetSplit,
  vlsm,
  summarize,
  ipv6_compress: ipv6Compress,
  ipv6_type: ipv6Type,
  ipv6_eui64: ipv6Eui64,
  ipv6_prefix: ipv6Prefix,
};

/**
 * Задача по навыку, сложности 1–5 и зерну (любое безопасное целое).
 * Одинаковые аргументы — одинаковая задача (в пределах TRAINERS_VERSION).
 * Неверные аргументы — ошибка программиста: RangeError.
 */
export function generate(skill: Skill, difficulty: number, seed: number): Task {
  if (!Object.hasOwn(GENERATORS, skill)) throw new RangeError(`unknown skill: ${String(skill)}`);
  if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 5) throw new RangeError(`difficulty must be 1..5: ${difficulty}`);
  if (!Number.isSafeInteger(seed)) throw new RangeError(`seed must be a safe integer: ${seed}`);
  const id = `${skill}:${difficulty}:${seed}`;
  const d = difficulty as Difficulty;
  return { id, skill, difficulty: d, ...GENERATORS[skill](new Rng(fnv1a(id)), d) };
}
