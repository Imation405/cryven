// IPv6: граничные случаи RFC 5952 и сверка всех задач T2 с независимым расчётом (test/reference6.ts).
import { describe, expect, it } from "vitest";
import { check, generate, type AnswerSpec, type Skill, type Task } from "../src/index";
import { compress, parseIpv6 } from "../src/ipv6";
import { canon, eui64, fullOf, netOf, typeOf, v6 } from "./reference6";

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 3);
const tasks = (skill: Skill): Task[] => [1, 2, 3, 4, 5].flatMap((d) => SEEDS.map((s) => generate(skill, d, s)));
const variant = (t: Task) => t.prompt.key.split(".")[2];
const str = (t: Task, k: string) => String(t.prompt.params[k]);
const ok = (t: Task, a: unknown) => expect(check(t, a), `${t.id} ← ${JSON.stringify(a)}`).toMatchObject({ correct: true, invalid: false });

describe("RFC 5952: граничные случаи сжатия", () => {
  it.each([
    ["2001:0db8:0000:0000:0000:0000:0002:0001", "2001:db8::2:1"],
    ["2001:db8:0:1:1:1:1:1", "2001:db8:0:1:1:1:1:1"], // одиночный нулевой хекстет не сжимается
    ["2001:0:0:1:0:0:0:1", "2001:0:0:1::1"], // самая длинная серия
    ["2001:db8:0:0:1:0:0:1", "2001:db8::1:0:0:1"], // равные серии — первая
    ["0:0:0:1:0:0:0:1", "::1:0:0:0:1"], // равные серии, первая — в начале
    ["0:0:0:0:0:0:0:1", "::1"], // «::» в начале
    ["fe80:0:0:0:0:0:0:0", "fe80::"], // «::» в конце
    ["0:0:1:0:0:0:0:0", "0:0:1::"], // в конце длиннее, чем в начале
    ["0:0:0:0:0:0:0:0", "::"],
    ["2001:DB8:0:0:0:0:0:A", "2001:db8::a"], // строчные буквы
    ["1:2:3:4:5:6:7:8", "1:2:3:4:5:6:7:8"],
    ["1:0:2:0:3:0:4:0", "1:0:2:0:3:0:4:0"],
  ])("%s → %s", (input, want) => {
    const h = parseIpv6(input)!;
    expect(compress(h)).toBe(want);
    expect(canon(v6(input))).toBe(want); // эталон согласен
    const t: Task = { id: "t", skill: "ipv6_compress", difficulty: 1, prompt: { key: "k", params: {} }, answer: { kind: "ipv6", form: "compressed", value: want }, solution: [] };
    ok(t, want.toUpperCase());
    if (input.toLowerCase() !== want) expect(check(t, input)).toMatchObject({ correct: false, invalid: false });
  });

  it("разбор: неверные записи", () => {
    for (const bad of ["", ":", ":::", "1::2::3", "1:2:3:4:5:6:7", "1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7:8::", "::1:2:3:4:5:6:7:8",
      "12345::", "g::1", ":1::", "1::2:", "1:2:3:4:5:6:7:", "::ffff:192.0.2.1", "fe80::1%eth0", "[::1]"]) expect(parseIpv6(bad), bad).toBeNull();
    expect(parseIpv6("::1:2:3:4:5:6:7")).toEqual([0, 1, 2, 3, 4, 5, 6, 7]); // «::» на месте одного хекстета — верно (RFC 4291)
    expect(parseIpv6("1:2:3:4:5:6:7::")).toEqual([1, 2, 3, 4, 5, 6, 7, 0]);
  });
});

describe("ipv6_compress", () => {
  it("ответ совпадает с независимым расчётом; на 5 есть крайние случаи", () => {
    const seen = new Set<string>();
    for (const t of tasks("ipv6_compress")) {
      const v = v6(str(t, "address"));
      if (t.difficulty <= 2) expect(fullOf(v).startsWith("2001:0db8:"), t.id).toBe(true);
      if (t.difficulty <= 3) expect(str(t, "address")).toBe(variant(t) === "compress" ? fullOf(v) : canon(v));
      const want: AnswerSpec = variant(t) === "compress"
        ? { kind: "ipv6", form: "compressed", value: canon(v) }
        : { kind: "ipv6", form: "full", value: fullOf(v) };
      expect(t.answer, t.id).toEqual(want);
      ok(t, want.value);
      expect(str(t, "address").toLowerCase(), `${t.id}: в условии готовый ответ`).not.toBe(want.value);
      if (t.difficulty === 5) seen.add(canon(v).replace(/[0-9a-f]+/g, "x"));
    }
    for (const shape of ["::", "x::", "::x"]) expect(seen).toContain(shape);
  });
});

describe("ipv6_type", () => {
  it("тип совпадает с независимым расчётом, варианты — все шесть", () => {
    const seen = new Set<string>();
    for (const t of tasks("ipv6_type")) {
      if (t.answer.kind !== "choice") throw new Error(t.id);
      const v = v6(str(t, "address"));
      if (t.difficulty <= 2) expect(str(t, "address")).toBe(canon(v));
      if (t.difficulty === 3) expect(str(t, "address")).toBe(fullOf(v));
      if (t.difficulty >= 4) expect(str(t, "address").toLowerCase(), t.id).not.toBe(canon(v));
      expect(t.answer.value, t.id).toBe(typeOf(v));
      expect(t.answer.options.map((o) => o.id)).toEqual(["global_unicast", "link_local", "unique_local", "multicast", "loopback", "unspecified"]);
      if (typeOf(v) === "global_unicast") expect(fullOf(v).startsWith("2001:0db8"), t.id).toBe(false); // не адрес для документации
      seen.add(t.answer.value);
      ok(t, t.answer.value);
    }
    expect(seen.size).toBe(6);
  });
});

describe("ipv6_eui64", () => {
  it("адрес и MAC совпадают с независимым расчётом", () => {
    const seen = new Set<string>();
    for (const t of tasks("ipv6_eui64")) {
      seen.add(`${t.difficulty}:${variant(t)}`);
      if (variant(t) === "forward") {
        const [net, len] = str(t, "prefix").split("/");
        expect(len).toBe("64");
        if (t.difficulty <= 2) expect(net).toBe("fe80::");
        else expect(fullOf(v6(net!)).startsWith("2001:0db8:")).toBe(true);
        const mac = str(t, "mac");
        const b0 = parseInt(mac.replace(/[^0-9a-fA-F]/g, "").slice(0, 2), 16);
        if (t.difficulty === 1) expect(mac.startsWith("00:")).toBe(true);
        expect(b0 & 1, `${t.id}: MAC одного интерфейса (I/G = 0)`).toBe(0);
        if (t.difficulty <= 3) expect(b0 & 2, `${t.id}: U/L = 0`).toBe(0);
        else seen.add(`ul:${b0 & 2}`);
        const want = canon(v6(net!) | eui64(mac));
        expect(t.answer, t.id).toEqual({ kind: "ipv6", form: "any", value: want });
        ok(t, want);
        ok(t, fullOf(v6(want)).toUpperCase()); // любая верная запись
      } else {
        expect(t.difficulty).toBe(5);
        const iid = fullOf(v6(str(t, "address"))).slice(20).replace(/:/g, "");
        expect(iid.slice(6, 10)).toBe("fffe");
        const first = (parseInt(iid.slice(0, 2), 16) ^ 2).toString(16).padStart(2, "0");
        const want = `${first}${iid.slice(2, 6)}${iid.slice(10)}`.replace(/(..)(?!$)/g, "$1:");
        expect(t.answer, t.id).toEqual({ kind: "mac", value: want });
        ok(t, want);
        ok(t, want.replace(/:/g, "-").toUpperCase());
      }
    }
    expect(seen).toContain("ul:0");
    expect(seen).toContain("ul:2"); // на 4–5 бит U/L бывает и единицей
    expect(seen).toContain("5:reverse");
    expect(seen).toContain("5:forward");
  });
});

describe("ipv6_prefix", () => {
  it("префикс совпадает с независимым расчётом", () => {
    const lens = new Set<number>();
    for (const t of tasks("ipv6_prefix")) {
      const len = Number(t.prompt.params["len"]);
      const levels = { 1: (l: number) => l === 64, 2: (l: number) => l % 16 === 0, 3: (l: number) => l % 4 === 0 && l % 16 !== 0 && l < 64,
        4: (l: number) => l % 4 === 0, 5: (l: number) => l % 4 !== 0 }[t.difficulty];
      expect(levels(len), t.id).toBe(true);
      if (t.difficulty === 5) lens.add(len);
      const want = `${canon(netOf(v6(str(t, "address")), len))}/${len}`;
      expect(t.answer, t.id).toEqual({ kind: "ipv6_cidr", value: want });
      ok(t, want);
      ok(t, want.split("/")[0]); // длина известна из условия
    }
    expect(lens.size).toBeGreaterThan(20);
  });
});
