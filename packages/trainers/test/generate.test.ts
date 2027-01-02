import { TRAINER_SKILLS } from "@cryven/content-schema";
import { describe, expect, it } from "vitest";
import { SKILLS, TRAINERS_I18N_RU, check, formatMessage, generate, type Message, type Skill } from "../src/index";
import { fnv1a, Rng } from "../src/rng";

const LEVELS = [1, 2, 3, 4, 5];

describe("generate", () => {
  it("навыки — те же, что в уроках (TRAINER_SKILLS)", () => {
    expect(SKILLS).toEqual(TRAINER_SKILLS);
  });

  it("детерминирован: те же аргументы — та же задача; задача — обычные данные (JSON)", () => {
    for (const skill of SKILLS) for (const d of LEVELS) {
      const t = generate(skill, d, 42);
      expect(generate(skill, d, 42)).toEqual(t);
      expect(t).toMatchObject({ id: `${skill}:${d}:42`, skill, difficulty: d });
      const copy = JSON.parse(JSON.stringify(t));
      expect(copy).toEqual(t);
      expect(check(copy, t.answer.value).correct).toBe(true);
    }
  });

  it("разные зёрна дают разные задачи", () => {
    // Без адреса в условии вариантов мало по природе (у /25–/30 всего 6 масок).
    const small = new Set<Skill>(["bin_dec", "ipv4_host_count", "mask_prefix", "wildcard"]);
    for (const skill of SKILLS) for (const d of LEVELS) {
      const prompts = new Set(Array.from({ length: 20 }, (_, s) => JSON.stringify(generate(skill, d, s).prompt)));
      expect(prompts.size, `${skill}:${d}`).toBeGreaterThanOrEqual(small.has(skill) ? 3 : 15);
    }
  });

  // Если генератор меняется намеренно — обновить эти задачи и TRAINERS_VERSION
  // (ежедневный вызов у всех учеников строится по одному зерну).
  it("золотые задачи не меняются без смены версии", () => {
    expect(generate("ipv4_network", 3, 7).prompt).toEqual({ key: "trainer.ipv4_network.prefix", params: { ip: "10.160.33.27", prefix: 20 } });
    expect(generate("bin_dec", 5, 7).answer).toEqual({ kind: "hex", digits: 4, value: "0x14FD" });
    expect(generate("subnet_split", 5, 7).answer).toEqual({ kind: "cidr", value: "197.56.225.192/27" });
    expect(generate("vlsm", 5, 7).answer).toMatchObject({
      network: "105.169.8.0/22",
      value: { A: "105.169.11.0/26", B: "105.169.11.64/30", C: "105.169.10.0/24", D: "105.169.8.0/23" },
    });
    expect(generate("summarize", 5, 7).answer.value).toBe("23.0.0.0/9");
    expect(generate("ipv6_compress", 1, 7).answer.value).toBe("2001:db8:2c3a::");
    expect(generate("ipv6_eui64", 1, 7).answer.value).toBe("fe80::230:ebff:fe64:62a0");
    expect(generate("ipv6_prefix", 5, 7).answer.value).toBe("2f3e:78df:0:d580::/57");
  });

  it("неверные аргументы — RangeError", () => {
    for (const skill of ["nope", "toString", "__proto__"]) expect(() => generate(skill as Skill, 1, 1)).toThrow(RangeError);
    for (const d of [0, 6, 2.5, Number.NaN]) expect(() => generate("vlsm", d, 1)).toThrow(RangeError);
    for (const seed of [1.5, Number.NaN, 2 ** 53, Infinity]) expect(() => generate("vlsm", 1, seed)).toThrow(RangeError);
    expect(generate("vlsm", 1, -5).id).toBe("vlsm:1:-5");
  });
});

describe("тексты", () => {
  const messages: Message[] = SKILLS.flatMap((skill) =>
    LEVELS.flatMap((d) => Array.from({ length: 60 }, (_, s) => generate(skill, d, s))).flatMap((t) => [
      t.prompt, ...t.solution, ...(t.answer.kind === "choice" ? t.answer.options.map((o) => o.label) : []),
    ]),
  );

  it("у каждого ключа есть текст, все параметры шаблона переданы", () => {
    for (const m of messages) {
      const template = TRAINERS_I18N_RU[m.key];
      expect(template, m.key).toBeDefined();
      for (const [, name] of template!.matchAll(/\{(\w+)\}/g)) expect(m.params, `${m.key}: {${name}}`).toHaveProperty(name!);
      expect(formatMessage(m)).not.toMatch(/[{}]/);
    }
  });

  it("каждый текст используется", () => {
    const used = new Set(messages.map((m) => m.key));
    expect(Object.keys(TRAINERS_I18N_RU).filter((k) => !used.has(k))).toEqual([]);
  });

  it("formatMessage: нет текста — ключ, нет параметра — шаблон остаётся", () => {
    expect(formatMessage({ key: "nope", params: {} })).toBe("nope");
    expect(formatMessage({ key: "x", params: { a: 1 } }, { x: "{a} и {b}, {constructor}" })).toBe("1 и {b}, {constructor}");
    expect(formatMessage({ key: "trainer.mask_prefix.to_mask", params: { prefix: 24 } })).toBe("Запишите префикс /24 в виде маски.");
  });
});

describe("случайность", () => {
  it("FNV-1a — эталонные значения", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(fnv1a("a")).toBe(0xe40c292c);
    expect(fnv1a("foobar")).toBe(0xbf9cf968);
  });

  it("int в границах и достигает обеих, shuffle — перестановка", () => {
    const rng = new Rng(1);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = rng.int(3, 9);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(9);
      seen.add(v);
    }
    expect(seen.size).toBe(7);
    const items = [1, 2, 3, 4, 5, 6];
    expect(rng.shuffle(items).sort()).toEqual(items);
  });
});
