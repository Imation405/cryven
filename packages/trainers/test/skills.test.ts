// Каждый навык: задачи на всех сложностях сверяются с независимым расчётом (test/reference.ts),
// а check принимает эталон. По 40 задач на сложность — 200 на навык.
import { describe, expect, it } from "vitest";
import { check, generate, type AnswerSpec, type Skill, type Task } from "../src/index";
import {
  bitsFor, fromBase, fromBits, invert, isPrivate, maskLen, parseCidr, plus, refBroadcast, refMask, refNetwork, toBase, toBits,
} from "./reference";

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 - 50);
const LEVELS = [1, 2, 3, 4, 5] as const;

function tasks(skill: Skill): Task[] {
  return LEVELS.flatMap((d) => SEEDS.map((s) => generate(skill, d, s)));
}

const variant = (t: Task) => t.prompt.key.split(".").slice(2).join(".");
const str = (t: Task, k: string) => String(t.prompt.params[k]);

/** Префикс из условия: дан префикс или маска. */
function givenPrefix(t: Task): number {
  return variant(t) === "mask" ? maskLen(str(t, "mask"))! : Number(t.prompt.params["prefix"]);
}

function expectAccepted(t: Task, answer: unknown) {
  expect(check(t, answer), t.id).toMatchObject({ correct: true, invalid: false });
}

/** Ограничения сложности для задач «узел + префикс». */
function expectHostLevel(t: Task) {
  const p = givenPrefix(t);
  const range = { 1: [8, 24], 2: [25, 30], 3: [17, 23], 4: [9, 30], 5: [1, 30] }[t.difficulty];
  expect(p, t.id).toBeGreaterThanOrEqual(range[0]!);
  expect(p, t.id).toBeLessThanOrEqual(range[1]!);
  if (t.difficulty === 1) expect([8, 16, 24]).toContain(p);
  if (t.difficulty === 2 || t.difficulty === 3) expect(variant(t)).toBe("prefix");
  if (t.difficulty <= 3) expect(isPrivate(str(t, "ip")), t.id).toBe(true);
}

describe.each(["ipv4_network", "ipv4_broadcast", "ipv4_host_range"] as const)("%s", (skill) => {
  it("ответ совпадает с независимым расчётом", () => {
    for (const t of tasks(skill)) {
      expectHostLevel(t);
      const a = str(t, "ip");
      const p = givenPrefix(t);
      const want =
        skill === "ipv4_network" ? refNetwork(a, p)
        : skill === "ipv4_broadcast" ? refBroadcast(a, p)
        : { first: plus(refNetwork(a, p), 1), last: plus(refBroadcast(a, p), -1) };
      expect(t.answer.value, t.id).toEqual(want);
      expectAccepted(t, want);
    }
  });
});

describe("ipv4_host_count", () => {
  it("ответ совпадает с независимым расчётом; на 4–5 бывает и обратная задача", () => {
    const seen = new Set<string>();
    for (const t of tasks("ipv4_host_count")) {
      seen.add(`${t.difficulty}:${variant(t)}`);
      if (variant(t) === "reverse") {
        expect(t.difficulty).toBeGreaterThanOrEqual(4);
        const want = 32 - bitsFor(Number(t.prompt.params["hosts"]) + 2);
        expect(t.answer).toEqual({ kind: "prefix", value: want });
        expectAccepted(t, `/${want}`);
        expectAccepted(t, refMask(want)); // маска вместо префикса
      } else {
        const p = givenPrefix(t);
        expect(t.answer, t.id).toEqual({ kind: "number", value: 2 ** (32 - p) - 2 });
        expectAccepted(t, String(2 ** (32 - p) - 2));
      }
    }
    expect(seen).toContain("5:reverse");
    expect(seen).toContain("5:mask");
    expect(seen).toContain("4:prefix");
  });
});

describe("mask_prefix", () => {
  it("ответ совпадает с независимым расчётом", () => {
    const prefixes = new Set<number>();
    const extra = Array.from({ length: 300 }, (_, s) => generate("mask_prefix", 5, s)); // крайние /0 и /32 редки
    for (const t of [...tasks("mask_prefix"), ...extra]) {
      if (variant(t) === "to_prefix") {
        const p = maskLen(str(t, "mask"))!;
        prefixes.add(p);
        expect(t.answer, t.id).toEqual({ kind: "prefix", value: p });
        expectAccepted(t, String(p));
      } else {
        const p = Number(t.prompt.params["prefix"]);
        prefixes.add(p);
        expect(t.answer, t.id).toEqual({ kind: "ipv4", value: refMask(p) });
        expectAccepted(t, refMask(p));
      }
    }
    expect([...prefixes].sort((a, b) => a - b)).toEqual(expect.arrayContaining([0, 8, 16, 24, 25, 31, 32]));
  });
});

describe("wildcard", () => {
  it("ответ совпадает с независимым расчётом, все четыре вида задач", () => {
    const seen = new Set<string>();
    for (const t of tasks("wildcard")) {
      seen.add(variant(t));
      if (t.difficulty <= 2) expect(variant(t)).toBe("mask_to_wc");
      if (t.difficulty === 3) expect(["mask_to_wc", "wc_to_mask"]).toContain(variant(t));
      const p = t.prompt.params;
      const want: AnswerSpec = {
        mask_to_wc: () => ({ kind: "ipv4", value: invert(String(p["mask"])) }) as const,
        wc_to_mask: () => ({ kind: "ipv4", value: invert(String(p["wildcard"])) }) as const,
        prefix_to_wc: () => ({ kind: "ipv4", value: invert(refMask(Number(p["prefix"]))) }) as const,
        wc_to_prefix: () => ({ kind: "prefix", value: maskLen(invert(String(p["wildcard"])))! }) as const,
      }[variant(t) as "mask_to_wc"]();
      expect(t.answer, t.id).toEqual(want);
      expectAccepted(t, want.value);
    }
    expect(seen).toEqual(new Set(["mask_to_wc", "wc_to_mask", "prefix_to_wc", "wc_to_prefix"]));
  });
});

describe("bin_dec", () => {
  it("ответ совпадает с независимым расчётом, на 4–5 все шесть направлений", () => {
    const seen = new Set<string>();
    for (const t of tasks("bin_dec")) {
      const [from, to] = variant(t).split("_") as ["bin" | "dec" | "hex", "bin" | "dec" | "hex"];
      if (t.difficulty >= 4) seen.add(`${t.difficulty}:${from}_${to}`);
      const bits = t.difficulty === 5 ? 16 : 8;
      expect(t.prompt.params["bits"]).toBe(bits);
      const shown = str(t, "value").replace(/ /g, "");
      const v = from === "dec" ? Number(shown) : from === "bin" ? fromBase(shown, 2) : fromBase(shown.slice(2), 16);
      expect(v).toBeLessThan(2 ** bits);
      if (t.difficulty === 1) expect([0, 128, 192, 224, 240, 248, 252, 254, 255]).toContain(v);
      if (t.difficulty === 2) expect(`${from}_${to}`).toBe("bin_dec");
      if (t.difficulty === 3) expect(`${from}_${to}`).toBe("dec_bin");
      const want =
        to === "dec" ? { kind: "number", value: v }
        : to === "bin" ? { kind: "bin", bits, value: toBase(v, 2, bits) }
        : { kind: "hex", digits: bits / 4, value: `0x${toBase(v, 16, bits / 4)}` };
      expect(t.answer, t.id).toEqual(want);
      expectAccepted(t, want.value);
    }
    for (const d of [4, 5]) for (const dir of ["bin_dec", "dec_bin", "hex_dec", "dec_hex", "bin_hex", "hex_bin"]) expect(seen).toContain(`${d}:${dir}`);
  });

  it("запись: шестнадцатеричное — 0x и все цифры, двоичное — все разряды по 8", () => {
    let small = 0;
    for (const d of [4, 5]) for (let s = 0; s < 1000; s++) {
      const t = generate("bin_dec", d, s);
      const bits = d === 5 ? 16 : 8;
      const shown = str(t, "value");
      const v = t.answer.kind === "number" ? t.answer.value : -1;
      if (variant(t).startsWith("hex")) expect(shown).toMatch(bits === 16 ? /^0x[0-9A-F]{4}$/ : /^0x[0-9A-F]{2}$/);
      if (variant(t).startsWith("bin")) expect(shown).toMatch(bits === 16 ? /^[01]{8} [01]{8}$/ : /^[01]{8}$/);
      if (t.answer.kind === "hex") expect(t.answer.value).toMatch(bits === 16 ? /^0x[0-9A-F]{4}$/ : /^0x[0-9A-F]{2}$/);
      if (t.answer.kind === "bin") expect(t.answer.value).toHaveLength(bits);
      if (bits === 16 && variant(t).startsWith("hex") && v >= 0 && v < 0x1000) small++;
    }
    expect(small).toBeGreaterThan(0); // ведущие нули действительно встречались
  });
});

describe("subnet_split", () => {
  it("ответ совпадает с независимым расчётом", () => {
    const seen = new Set<string>();
    for (const t of tasks("subnet_split")) {
      seen.add(variant(t));
      const { addr, prefix } = parseCidr(str(t, "network"));
      expect(refNetwork(addr, prefix), t.id).toBe(addr);
      if (t.difficulty <= 2) expect(prefix).toBe(24);
      let newPrefix: number;
      if (variant(t) === "count") {
        const count = Number(t.prompt.params["count"]);
        if (t.difficulty === 1) expect([2, 4]).toContain(count);
        newPrefix = prefix + bitsFor(count);
      } else {
        expect(t.difficulty).toBeGreaterThanOrEqual(4);
        newPrefix = 32 - bitsFor(Number(t.prompt.params["hosts"]) + 2);
      }
      expect(newPrefix).toBeGreaterThan(prefix);
      expect(newPrefix).toBeLessThanOrEqual(30);
      const index = Number(t.prompt.params["index"]);
      expect(index).toBeGreaterThanOrEqual(1);
      expect(index).toBeLessThanOrEqual(2 ** (newPrefix - prefix));
      const sub = toBits(addr).slice(0, prefix) + toBase(index - 1, 2, newPrefix - prefix);
      const want = `${fromBits(sub.padEnd(32, "0"))}/${newPrefix}`;
      expect(t.answer, t.id).toEqual({ kind: "cidr", value: want });
      expectAccepted(t, want);
      expectAccepted(t, want.replace(/\/\d+$/, ` ${refMask(newPrefix)}`)); // маска вместо префикса
    }
    expect(seen).toEqual(new Set(["count", "hosts"]));
  });
});

describe("vlsm", () => {
  it("эталон — наименьшие блоки от большего к меньшему подряд с начала сети; проверка принимает его", () => {
    for (const t of tasks("vlsm")) {
      if (t.answer.kind !== "vlsm") throw new Error(t.id);
      const { network, segments, value } = t.answer;
      expect(network).toBe(str(t, "network"));
      expect(str(t, "segments")).toBe(segments.map((s) => `${s.id} — ${s.hosts}`).join(", "));
      const n = segments.length;
      const [lo, hi] = { 1: [2, 2], 2: [3, 3], 3: [3, 4], 4: [4, 5], 5: [4, 6] }[t.difficulty];
      expect(n).toBeGreaterThanOrEqual(lo!);
      expect(n).toBeLessThanOrEqual(hi!);
      const parent = parseCidr(network);
      if (t.difficulty <= 2) expect(parent.prefix).toBe(24);
      // Эталон, посчитанный заново
      const order = segments.map((s, i) => ({ ...s, i })).sort((a, b) => b.hosts - a.hosts || a.i - b.i);
      let cursor = parent.addr;
      const want: Record<string, string> = {};
      for (const s of order) {
        const p = 32 - bitsFor(s.hosts + 2);
        want[s.id] = `${cursor}/${p}`;
        cursor = plus(cursor, 2 ** (32 - p));
      }
      expect(value, t.id).toEqual(want);
      // Распределение верное само по себе: подсети выровнены, внутри сети и не пересекаются.
      const subs = Object.values(value).map(parseCidr);
      for (const [i, a] of subs.entries()) {
        expect(refNetwork(a.addr, a.prefix), t.id).toBe(a.addr);
        expect(a.prefix).toBeGreaterThan(parent.prefix);
        expect(refNetwork(a.addr, parent.prefix), t.id).toBe(parent.addr);
        for (const b of subs.slice(i + 1)) {
          const q = Math.min(a.prefix, b.prefix);
          expect(toBits(a.addr).slice(0, q), t.id).not.toBe(toBits(b.addr).slice(0, q));
        }
      }
      expectAccepted(t, value);
      expectAccepted(t, segments.map((s) => value[s.id]));
    }
  });
});

describe("summarize", () => {
  it("ответ — наименьший общий префикс, посчитанный заново", () => {
    for (const t of tasks("summarize")) {
      const nets = str(t, "networks").split(", ").map(parseCidr);
      for (const { addr, prefix } of nets) expect(refNetwork(addr, prefix), t.id).toBe(addr);
      if (t.difficulty === 1) expect(nets.map((n) => n.prefix)).toEqual([24, 24]);
      if (t.difficulty >= 3) expect(nets.length).toBeGreaterThanOrEqual(2);
      const bits = nets.map((n) => toBits(n.addr));
      let common = 0;
      while (common < 32 && bits.every((b) => b[common] === bits[0]![common])) common++;
      const len = Math.min(common, ...nets.map((n) => n.prefix));
      const want = `${fromBits(bits[0]!.slice(0, len).padEnd(32, "0"))}/${len}`;
      expect(t.answer, t.id).toEqual({ kind: "cidr", value: want });
      expectAccepted(t, want);
    }
  });
});
