import { describe, expect, it } from "vitest";
import { checkAnswer, checkContent, normalizeInput, type Question } from "../src/index";
import { readContent } from "./load";

const { files, media } = readContent();
const questions = checkContent(files, media).set.questions;
const q = (id: string): Question => questions.get(id)!;

describe("checkAnswer на вопросах из content/", () => {
  it("single", () => {
    expect(checkAnswer(q("arp-request-destination"), "a")).toBe(true);
    expect(checkAnswer(q("arp-request-destination"), "b")).toBe(false);
    expect(checkAnswer(q("arp-request-destination"), ["a"])).toBe(false);
  });

  it("multi: порядок не важен, лишний или недостающий вариант — неверно", () => {
    expect(checkAnswer(q("arp-cache-entries"), ["b", "a"])).toBe(true);
    expect(checkAnswer(q("arp-cache-entries"), ["a"])).toBe(false);
    expect(checkAnswer(q("arp-cache-entries"), ["a", "b", "c"])).toBe(false);
    expect(checkAnswer(q("arp-cache-entries"), ["a", "a"])).toBe(false);
  });

  it("match: пары в любом порядке, все до одной", () => {
    const pairs = [["4", "d"], ["1", "a"], ["3", "c"], ["2", "b"]];
    expect(checkAnswer(q("arp-request-fields"), pairs)).toBe(true);
    expect(checkAnswer(q("arp-request-fields"), [["1", "e"], ["2", "b"], ["3", "c"], ["4", "d"]])).toBe(false);
    expect(checkAnswer(q("arp-request-fields"), pairs.slice(1))).toBe(false);
    expect(checkAnswer(q("arp-request-fields"), "1a")).toBe(false);
  });

  it("order: только точный порядок", () => {
    expect(checkAnswer(q("arp-first-ping-steps"), ["b", "c", "d", "a"])).toBe(true);
    expect(checkAnswer(q("arp-first-ping-steps"), ["c", "b", "d", "a"])).toBe(false);
  });

  it("input mac: регистр и разделитель не важны", () => {
    for (const ok of ["02:00:00:00:10:01", "02-00-00-00-10-01", " 0200.0000.1001 ", "020000001001", "02:00:00:00:10:01".toUpperCase()]) {
      expect(checkAnswer(q("arp-frame-to-gateway"), ok), ok).toBe(true);
    }
    for (const bad of ["00:50:79:66:68:02", "02:00:00:00:10", "02:00-00:00:10:01", "", 42]) {
      expect(checkAnswer(q("arp-frame-to-gateway"), bad), String(bad)).toBe(false);
    }
  });
});

describe("normalizeInput", () => {
  it.each([
    ["text", "  Default   Gateway ", "default gateway"],
    ["number", "12,5", "12.5"],
    ["number", "007", "7"],
    ["ipv4", " 10.0.0.1 ", "10.0.0.1"],
    ["ipv4_cidr", "10.0.0.0/24", "10.0.0.0/24"],
    ["ipv4_cidr", "10.0.0.0 / 24", "10.0.0.0/24"],
    ["ipv4_cidr", "10.0.0.0 255.255.255.0", "10.0.0.0/24"],
    ["ipv4_cidr", "0.0.0.0 0.0.0.0", "0.0.0.0/0"],
    ["ipv4_cidr", "10.0.0.1 255.255.255.255", "10.0.0.1/32"],
    ["mac", "AA-BB-CC-DD-EE-FF", "aa:bb:cc:dd:ee:ff"],
  ] as const)("%s «%s» → %s", (kind, raw, expected) => {
    expect(normalizeInput(kind, raw)).toBe(expected);
  });

  it.each([
    ["number", "1e3"],
    ["number", "1,000,000"],
    ["ipv4", "010.0.0.1"], // ведущие нули неоднозначны (в inet_aton — восьмеричная запись)
    ["ipv4_cidr", "10.0.0.0 255.0.255.0"], // маска не непрерывная
    ["ipv4_cidr", "10.0.0.0/33"],
    ["mac", "aa:bb:cc:dd:ee"],
    ["text", "   "],
  ] as const)("%s «%s» — не значение", (kind, raw) => {
    expect(normalizeInput(kind, raw)).toBeNull();
  });
});
