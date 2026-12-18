// Двоичное ↔ десятичное ↔ шестнадцатеричное: октет, на сложности 5 — 16 бит.

import type { Rng } from "../rng";
import { prompt, step } from "../steps";
import type { AnswerSpec, Difficulty, Generated, Message } from "../types";

type Base = "bin" | "dec" | "hex";
const MASK_OCTETS = [0, 128, 192, 224, 240, 248, 252, 254, 255];
const DIRECTIONS: readonly (readonly [Base, Base])[] = [
  ["bin", "dec"], ["dec", "bin"], ["hex", "dec"], ["dec", "hex"], ["bin", "hex"], ["hex", "bin"],
];

const binOf = (v: number, bits: 8 | 16) => v.toString(2).padStart(bits, "0");
const hexOf = (v: number, bits: 8 | 16) => `0x${v.toString(16).toUpperCase().padStart(bits / 4, "0")}`;
/** Двоичное для показа: по 8 бит через пробел. */
const binShown = (v: number, bits: 8 | 16) => binOf(v, bits).replace(/(.{8})(?=.)/g, "$1 ");

/** "128 + 32 + 8 + 4" — веса единичных разрядов. */
function binTerms(v: number, bits: number): string {
  const terms: number[] = [];
  for (let i = bits - 1; i >= 0; i--) if (v & (1 << i)) terms.push(2 ** i);
  return terms.length ? terms.join(" + ") : "0";
}

/** "10·16 + 12" — цифры на веса разрядов. */
function hexTerms(v: number, bits: 8 | 16): string {
  const n = bits / 4;
  const terms: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const digit = Math.floor(v / 16 ** i) % 16;
    terms.push(i === 0 ? String(digit) : `${digit}·${16 ** i}`);
  }
  return terms.join(" + ");
}

/** "1010 → A, 1100 → C" (или наоборот). */
function nibbles(v: number, bits: 8 | 16, fromBin: boolean): string {
  const groups = binOf(v, bits).match(/.{4}/g)!;
  return groups.map((g) => {
    const h = parseInt(g, 2).toString(16).toUpperCase();
    return fromBin ? `${g} → ${h}` : `${h} → ${g}`;
  }).join(", ");
}

export function binDec(rng: Rng, d: Difficulty): Generated {
  const bits: 8 | 16 = d === 5 ? 16 : 8;
  const v = d === 1 ? rng.pick(MASK_OCTETS) : rng.int(0, 2 ** bits - 1);
  const [from, to] = d === 1 ? rng.pick(DIRECTIONS.slice(0, 2)) : d === 2 ? DIRECTIONS[0]! : d === 3 ? DIRECTIONS[1]! : rng.pick(DIRECTIONS);
  const shown = { bin: binShown(v, bits), dec: String(v), hex: hexOf(v, bits) };
  const answer: AnswerSpec =
    to === "dec" ? { kind: "number", value: v }
    : to === "bin" ? { kind: "bin", bits, value: binOf(v, bits) }
    : { kind: "hex", digits: bits === 8 ? 2 : 4, value: hexOf(v, bits) };
  let solution: Message;
  switch (`${from}_${to}`) {
    case "bin_dec": solution = step("bin_weights", { bin: shown.bin, terms: binTerms(v, bits), value: v }); break;
    case "dec_bin": solution = step("dec_powers", { value: v, terms: binTerms(v, bits), bin: shown.bin }); break;
    case "hex_dec": solution = step("hex_weights", { hex: shown.hex, terms: hexTerms(v, bits), value: v }); break;
    case "dec_hex": solution = step("dec_hex", { value: v, terms: hexTerms(v, bits), hex: shown.hex }); break;
    case "bin_hex": solution = step("bin_to_hex", { bin: shown.bin, groups: nibbles(v, bits, true), hex: shown.hex }); break;
    default: solution = step("hex_to_bin", { hex: shown.hex, groups: nibbles(v, bits, false), bin: shown.bin });
  }
  return {
    prompt: prompt(`bin_dec.${from}_${to}`, { value: shown[from], bits }),
    answer,
    solution: [solution],
  };
}
