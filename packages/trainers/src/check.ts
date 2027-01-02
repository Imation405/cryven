import { maskOf } from "./ipv4";
import {
  readBin, readChoice, readCidr, readCidrList, readHex, readInt, readIpv4, readIpv6, readIpv6Cidr, readMac, readPrefix, readRange,
} from "./input";
import { compress, parseIpv6, sameHextets } from "./ipv6";
import type { AnswerSpec, CheckResult, Task } from "./types";

type Verdict = boolean | null; // null — ввод не распознан

/**
 * VLSM: верно любое распределение, где у каждого сегмента подсеть эталонного (наименьшего) размера,
 * адрес — адрес подсети, всё внутри исходной сети и без пересечений. Порядок блоков не важен.
 */
function judgeVlsm(spec: Extract<AnswerSpec, { kind: "vlsm" }>, answer: unknown): Verdict {
  const got = readCidrList(answer, spec.segments.map((s) => s.id));
  if (got === null) return null;
  const parent = readCidr(spec.network)!;
  const inParent = (a: number) => ((a & maskOf(parent.prefix)) >>> 0) === parent.addr;
  const ok = got.every(({ addr, prefix }, i) =>
    prefix === readCidr(spec.value[spec.segments[i]!.id])!.prefix &&
    ((addr & maskOf(prefix)) >>> 0) === addr &&
    inParent(addr) &&
    got.every((o, j) => j === i || ((o.addr & maskOf(Math.min(o.prefix, prefix))) >>> 0) !== ((addr & maskOf(Math.min(o.prefix, prefix))) >>> 0)),
  );
  return ok;
}

function judge(spec: AnswerSpec, answer: unknown): Verdict {
  const eq = <T>(got: T | null, want: T): Verdict => (got === null ? null : got === want);
  switch (spec.kind) {
    case "number": return eq(readInt(answer), spec.value);
    case "bin": return eq(readBin(answer, spec.bits), parseInt(spec.value, 2));
    case "hex": return eq(readHex(answer, spec.digits), parseInt(spec.value, 16));
    case "ipv4": return eq(readIpv4(answer), readIpv4(spec.value));
    case "prefix": return eq(readPrefix(answer), spec.value);
    case "cidr": {
      const got = readCidr(answer);
      const want = readCidr(spec.value)!;
      return got === null ? null : got.addr === want.addr && got.prefix === want.prefix;
    }
    case "range": {
      const got = readRange(answer);
      return got === null ? null : got.first === readIpv4(spec.value.first) && got.last === readIpv4(spec.value.last);
    }
    case "vlsm": return judgeVlsm(spec, answer);
    case "ipv6": {
      const got = readIpv6(answer);
      if (got === null) return null;
      if (!sameHextets(got.h, parseIpv6(spec.value)!)) return false;
      // Значение верное; для сжатия и развёртывания важна ещё и запись.
      if (spec.form === "compressed") return got.text === compress(got.h);
      if (spec.form === "full") return /^[0-9a-f]{4}(?::[0-9a-f]{4}){7}$/.test(got.text);
      return true;
    }
    case "ipv6_cidr": {
      const got = readIpv6Cidr(answer);
      const [addr, len] = spec.value.split("/");
      return got === null ? null : sameHextets(got.h, parseIpv6(addr!)!) && (got.len === null || got.len === Number(len));
    }
    case "mac": return eq(readMac(answer), spec.value);
    case "choice": return eq(readChoice(answer, spec.options.map((o) => o.id)), spec.value);
  }
}

function expectedText(spec: AnswerSpec): string {
  switch (spec.kind) {
    case "prefix": return `/${spec.value}`;
    case "range": return `${spec.value.first} – ${spec.value.last}`;
    case "vlsm": return spec.segments.map((s) => `${s.id}: ${spec.value[s.id]}`).join(", ");
    default: return String(spec.value);
  }
}

/** Проверка ответа. Ответ любой формы: нераспознанный — неверный, с invalid: true; исключений нет. */
export function check(task: Task, userAnswer: unknown): CheckResult {
  const verdict = judge(task.answer, userAnswer);
  return {
    correct: verdict === true,
    invalid: verdict === null,
    expected: task.answer.value,
    expectedText: expectedText(task.answer),
    explanation: task.solution,
  };
}
