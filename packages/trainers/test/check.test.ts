// check: разумные варианты ввода принимаются, неверные — неверны, нераспознанные — invalid.
import { describe, expect, it } from "vitest";
import { check, type AnswerSpec, type Task } from "../src/index";

const task = (answer: AnswerSpec): Task => ({
  id: "t", skill: "ipv4_network", difficulty: 1, prompt: { key: "k", params: {} }, answer,
  solution: [{ key: "trainer.step.answer", params: { x: 1 } }],
});

function verdicts(answer: AnswerSpec, ok: unknown[], wrong: unknown[], invalid: unknown[]) {
  const t = task(answer);
  for (const a of ok) expect(check(t, a), JSON.stringify(a)).toMatchObject({ correct: true, invalid: false });
  for (const a of wrong) expect(check(t, a), JSON.stringify(a)).toMatchObject({ correct: false, invalid: false });
  for (const a of invalid) expect(check(t, a), JSON.stringify(a)).toMatchObject({ correct: false, invalid: true });
}

const GARBAGE = [null, undefined, {}, [], true, Number.NaN, Infinity, ""];

describe("check", () => {
  it("число", () => {
    verdicts({ kind: "number", value: 16777214 },
      ["16777214", " 16777214 ", 16777214, "16 777 214", "16 777 214", "16,777,214", "16'777'214"],
      ["16777216", 0, "016777215"],
      [...GARBAGE, "abc", "2^24-2", "16 777214", "16,777 214", -16777214, 16777214.5, "1,6777,214", "9999999999999999"]);
  });

  it("двоичное", () => {
    verdicts({ kind: "bin", bits: 8, value: "10101100" },
      ["10101100", "1010 1100", "0b10101100", "0B1010_1100", 10101100, "010101100"],
      ["10101101", "1100"],
      [...GARBAGE, "10102", "101011001", "0x10101100", "1".repeat(33)]);
    verdicts({ kind: "bin", bits: 8, value: "00001100" }, ["1100", "0000 1100"], ["11000000"], []);
    verdicts({ kind: "bin", bits: 16, value: "0001010011111101" }, ["00010100 11111101", "1010011111101"], ["11111101"], ["1".repeat(17)]);
  });

  it("шестнадцатеричное", () => {
    verdicts({ kind: "hex", digits: 2, value: "0xAC" },
      ["AC", "ac", "0xac", "0XAC", "ACh", " a c ", "0AC"],
      ["AD", "0C"],
      [...GARBAGE, "G1", "1AC", "0x", "#AC"]);
    verdicts({ kind: "hex", digits: 4, value: "0x0012" }, ["12", 12, "0x12", "0012"], ["1200"], ["12345"]);
  });

  it("адрес", () => {
    verdicts({ kind: "ipv4", value: "192.168.1.0" },
      ["192.168.1.0", " 192.168.1.0 ", "192,168,1,0", "192.168.001.000", "192 . 168.1.0", "​192.168.1.0"],
      ["192.168.1.1", "0.0.0.0"],
      [...GARBAGE, "192.168.1", "192.168.1.256", "192.168.1.0/24", "192.168.1.0.0", "1921.68.1.0", 3232235776, "a.b.c.d"]);
  });

  it("префикс: и маска вместо префикса", () => {
    verdicts({ kind: "prefix", value: 26 },
      ["26", "/26", "/ 26", 26, "255.255.255.192", "255,255,255,192"],
      ["/27", "255.255.255.224", 0],
      [...GARBAGE, "33", "/", "255.255.255.191", "255.0.255.0", "26.5", "/026"]);
    verdicts({ kind: "prefix", value: 0 }, ["0", "/0", "0.0.0.0"], ["32"], []);
    verdicts({ kind: "prefix", value: 32 }, ["32", "255.255.255.255"], ["31"], []);
  });

  it("адрес/префикс", () => {
    verdicts({ kind: "cidr", value: "10.0.0.64/26" },
      ["10.0.0.64/26", "10.0.0.64 /26", " 10.0.0.64 / 26 ", "10.0.0.64/255.255.255.192", "10.0.0.64 255.255.255.192", "10,0,0,64/26", "10.0.0.64 26"],
      ["10.0.0.64/27", "10.0.0.65/26", "10.0.0.0/26"],
      [...GARBAGE, "10.0.0.64", "10.0.0.64/33", "10.0.0.64/255.0.255.0", "/26", "10.0.0.64 255.255.255.192 x"]);
  });

  it("диапазон: объект, массив или строка с разделителем", () => {
    const a = "10.0.0.1";
    const b = "10.0.0.254";
    verdicts({ kind: "range", value: { first: a, last: b } },
      [{ first: a, last: b }, [a, b], `${a} - ${b}`, `${a}-${b}`, `${a} – ${b}`, `${a}—${b}`, `${a}; ${b}`, `${a}, ${b}`, `${a} ${b}`,
        `${a}...${b}`, `${a} .. ${b}`, `${a}…${b}`, "10,0,0,1, 10,0,0,254", { first: " 10.0.0.1", last: "10.0.0.254 ", extra: 1 }],
      [[b, a], `${a} - 10.0.0.255`, { first: "10.0.0.0", last: b }],
      [...GARBAGE, a, [a], [a, b, b], { first: a }, `${a} - ${b} - ${b}`, `${a} - x`, [a, 7]]);
  });

  describe("VLSM: верно любое корректное распределение", () => {
    const spec: AnswerSpec = {
      kind: "vlsm",
      network: "192.168.1.0/24",
      segments: [{ id: "A", hosts: 100 }, { id: "B", hosts: 50 }, { id: "C", hosts: 2 }],
      value: { A: "192.168.1.0/25", B: "192.168.1.128/26", C: "192.168.1.192/30" },
    };
    it("эталон и другие раскладки", () => {
      verdicts(spec,
        [
          spec.value,
          ["192.168.1.0/25", "192.168.1.128/26", "192.168.1.192/30"],
          { A: "192.168.1.128/25", B: "192.168.1.0/26", C: "192.168.1.64/30" },
          { A: "192.168.1.0 255.255.255.128", B: " 192.168.1.192/26", C: "192.168.1.128/30" },
        ],
        [
          { A: "192.168.1.0/25", B: "192.168.1.0/26", C: "192.168.1.192/30" }, // пересечение
          { A: "192.168.1.0/25", B: "192.168.1.160/26", C: "192.168.1.192/30" }, // не выровнено
          { A: "192.168.1.0/25", B: "192.168.2.0/26", C: "192.168.1.192/30" }, // вне сети
          { A: "192.168.1.0/25", B: "192.168.1.128/26", C: "192.168.1.192/29" }, // не наименьший блок
          { A: "192.168.1.0/24", B: "192.168.1.128/26", C: "192.168.1.192/30" }, // больше сети и пересекает
          ["192.168.1.128/26", "192.168.1.0/25", "192.168.1.192/30"], // массив — в порядке сегментов
        ],
        [...GARBAGE, "192.168.1.0/25", ["192.168.1.0/25", "192.168.1.128/26"], { A: "192.168.1.0/25", B: "192.168.1.128/26" },
          { A: "192.168.1.0/25", B: "x", C: "192.168.1.192/30" }]);
    });
  });

  it("expected, expectedText и пошаговое решение", () => {
    const cases: [AnswerSpec, string][] = [
      [{ kind: "number", value: 254 }, "254"],
      [{ kind: "bin", bits: 8, value: "00001100" }, "00001100"],
      [{ kind: "hex", digits: 2, value: "0x0C" }, "0x0C"],
      [{ kind: "ipv4", value: "10.0.0.0" }, "10.0.0.0"],
      [{ kind: "prefix", value: 26 }, "/26"],
      [{ kind: "cidr", value: "10.0.0.64/26" }, "10.0.0.64/26"],
      [{ kind: "range", value: { first: "10.0.0.1", last: "10.0.0.254" } }, "10.0.0.1 – 10.0.0.254"],
      [{ kind: "vlsm", network: "10.0.0.0/24", segments: [{ id: "B", hosts: 2 }, { id: "A", hosts: 50 }], value: { A: "10.0.0.0/26", B: "10.0.0.64/30" } },
        "B: 10.0.0.64/30, A: 10.0.0.0/26"],
    ];
    for (const [spec, text] of cases) {
      const t = task(spec);
      const r = check(t, "?");
      expect(r.expected).toEqual(spec.value);
      expect(r.expectedText).toBe(text);
      expect(r.explanation).toBe(t.solution);
    }
  });
});
