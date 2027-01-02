// IPv6: сокращение и развёртывание (RFC 5952), тип адреса, EUI-64, префикс сети.

import { bestRun, compress, full, prefix6, zeroRuns, type Hextets } from "../ipv6";
import type { Rng } from "../rng";
import { prompt, step } from "../steps";
import type { Difficulty, Generated, Message } from "../types";

const hex4 = (x: number) => x.toString(16).padStart(4, "0");
const bin16 = (x: number) => x.toString(2).padStart(16, "0");

/** Ненулевой хекстет; с 2-й сложности — часто с ведущими нулями (1–4 значащие цифры). */
function hextet(rng: Rng, d: Difficulty): number {
  const digits = d === 1 ? 4 : rng.int(1, 4);
  return rng.int(digits === 1 ? 1 : 16 ** (digits - 1), 16 ** digits - 1);
}

/**
 * Неканоническая, но верная запись: у каждого хекстета случайное число ведущих нулей;
 * на 5 — ещё случайный регистр и «::» на месте любой серии нулей (не обязательно самой длинной).
 * Если запись совпала с avoid (готовым ответом), берётся fallback.
 */
function messy(rng: Rng, h: Hextets, d: Difficulty, avoid: string, fallback: string): string {
  const groups = h.map((x) => x.toString(16).padStart(rng.int(x.toString(16).length, 4), "0"));
  let s = groups.join(":");
  const runs = zeroRuns(h);
  if (d === 5 && runs.length > 0 && rng.chance(0.5)) {
    const [start, len] = rng.pick(runs);
    s = `${groups.slice(0, start).join(":")}::${groups.slice(start + len).join(":")}`;
  }
  if (d === 5 && rng.chance(0.5)) s = s.toUpperCase();
  return s.toLowerCase() === avoid ? fallback : s;
}

const ALL_MASKS = Array.from({ length: 256 }, (_, m) => Array.from({ length: 8 }, (_, i) => ((m >> (7 - i)) & 1) === 1));
const runsOf = (zero: readonly boolean[]) => zeroRuns(zero.map((z) => (z ? 0 : 1)));
const longest = (zero: readonly boolean[]) => Math.max(0, ...runsOf(zero).map((r) => r[1]));
const EDGE_MASKS = [
  [1, 1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1, 0], [0, 1, 1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 1, 1, 1, 1, 1, 0],
].map((m) => m.map((x) => x === 1));

/** Где стоят нулевые хекстеты — по сложности. */
function zeroMask(rng: Rng, d: Difficulty): boolean[] {
  const docPrefix = (z: readonly boolean[]) => !z[0] && !z[1]; // 2001:db8 в начале
  const pred: Record<Difficulty, (z: readonly boolean[]) => boolean> = {
    1: (z) => docPrefix(z) && runsOf(z).length === 1 && longest(z) >= 3,
    2: (z) => docPrefix(z) && runsOf(z).length === 1 && longest(z) >= 2,
    3: (z) => {
      const runs = runsOf(z);
      const top = runs.filter((r) => r[1] === longest(z));
      return longest(z) >= 2 && top.length === 1 && (runs.length >= 2 || z[0]! || z[7]!);
    },
    4: (z) => longest(z) === 1 || runsOf(z).filter((r) => r[1] === longest(z) && r[1] >= 2).length >= 2,
    5: () => true,
  };
  if (d === 5 && rng.chance(0.4)) return rng.pick(EDGE_MASKS);
  return rng.pick(ALL_MASKS.filter(pred[d]));
}

function compressSteps(h: Hextets, shown: string): Message[] {
  const steps: Message[] = [];
  if (/[A-F]/.test(shown)) steps.push(step("v6_lowercase", {}));
  const minimal = h.map((x) => x.toString(16)).join(":");
  steps.push(step("v6_leading_zeros", { address: minimal }));
  const run = bestRun(h);
  const zeros = zeroRuns(h);
  if (run === null) {
    steps.push(zeros.length ? step("v6_single_zero", { address: minimal }) : step("v6_no_zeros", { address: minimal }));
    return steps;
  }
  const tie = zeros.filter((r) => r[1] === run[1]).length > 1;
  steps.push(step(tie ? "v6_zero_run_tie" : "v6_zero_run", { start: run[0] + 1, len: run[1], result: compress(h) }));
  if (zeros.length > 1) steps.push(step("v6_other_zeros", {}));
  return steps;
}

export function ipv6Compress(rng: Rng, d: Difficulty): Generated {
  const zero = zeroMask(rng, d);
  const FIRST = [0x2001, 0xfe80, 0xfd12, 0xff02, 0x2a00];
  const h = zero.map((z, i) => (z ? 0 : d <= 2 && i < 2 ? [0x2001, 0x0db8][i]! : i === 0 ? rng.pick(FIRST) : hextet(rng, d)));
  if (rng.chance(0.5)) {
    const shown = d <= 3 ? full(h) : messy(rng, h, d, compress(h), full(h));
    return {
      prompt: prompt("ipv6_compress.compress", { address: shown }),
      answer: { kind: "ipv6", form: "compressed", value: compress(h) },
      solution: compressSteps(h, shown),
    };
  }
  const shown = d <= 3 ? compress(h) : messy(rng, h, d, full(h), compress(h));
  const groups = shown.split(":").filter((g) => g !== "").length;
  return {
    prompt: prompt("ipv6_compress.expand", { address: shown }),
    answer: { kind: "ipv6", form: "full", value: full(h) },
    solution: [
      ...(shown.includes("::") ? [step("v6_fill_zeros", { groups, missing: 8 - groups, address: h.map((x) => x.toString(16)).join(":") })] : []),
      step("v6_pad", { full: full(h) }),
    ],
  };
}

export const IPV6_TYPES = ["global_unicast", "link_local", "unique_local", "multicast", "loopback", "unspecified"] as const;
type Ipv6Type = (typeof IPV6_TYPES)[number];

function addressOfType(rng: Rng, d: Difficulty, type: Ipv6Type): number[] {
  const iid = () => (d === 1 ? [0, 0, 0, rng.int(1, 15)] : [hextet(rng, d), hextet(rng, d), hextet(rng, d), hextet(rng, d)]);
  switch (type) {
    case "global_unicast": {
      const first = d === 1 ? rng.pick([0x2001, 0x2400, 0x2600, 0x2a00, 0x2c0f]) : rng.int(0x2000, 0x3ffe);
      const second = first === 0x2001 ? rng.int(0x1000, 0xffff) : rng.int(0, 0xffff); // не 2001:db8::/32 (документация)
      return [first, second, rng.int(0, 0xffff), rng.int(0, 0xffff), ...iid()];
    }
    case "link_local": return [0xfe80, 0, 0, 0, ...iid()];
    case "unique_local":
      return [d === 5 && rng.chance(0.3) ? rng.int(0xfc00, 0xfcff) : rng.int(0xfd00, 0xfdff), rng.int(0, 0xffff), rng.int(0, 0xffff), rng.int(0, 0xffff), ...iid()];
    case "multicast":
      return rng.pick([
        () => [0xff02, 0, 0, 0, 0, 0, 0, rng.pick([1, 2, 5, 6, 9, 0xa])],
        () => [0xff02, 0, 0, 0, 0, 1, 0xff00 | rng.int(0, 255), rng.int(0, 0xffff)], // solicited-node
        () => [rng.pick([0xff05, 0xff08, 0xff0e]), 0, 0, 0, 0, 0, 0, rng.int(1, 0x1ff)],
      ])();
    case "loopback": return [0, 0, 0, 0, 0, 0, 0, 1];
    case "unspecified": return [0, 0, 0, 0, 0, 0, 0, 0];
  }
}

export function ipv6Type(rng: Rng, d: Difficulty): Generated {
  const type = rng.pick<Ipv6Type>(["global_unicast", "global_unicast", "link_local", "link_local", "unique_local", "unique_local",
    "multicast", "multicast", "loopback", "unspecified"]);
  const h = addressOfType(rng, d, type);
  const shown = d <= 2 ? compress(h) : d === 3 ? full(h) : messy(rng, h, d, compress(h), full(h));
  const typeStep = type === "loopback" || type === "unspecified"
    ? step(`v6_type_${type}`, { address: compress(h) })
    : step(`v6_type_${type}`, { first: hex4(h[0]!), bin: bin16(h[0]!) });
  return {
    prompt: prompt("ipv6_type", { address: shown }),
    answer: {
      kind: "choice",
      options: IPV6_TYPES.map((id) => ({ id, label: { key: `trainer.option.${id}`, params: {} } })),
      value: type,
    },
    solution: [...(shown === compress(h) ? [] : [step("v6_canonical", { address: compress(h) })]), typeStep],
  };
}

type MacStyle = "colon" | "dash" | "cisco";
function macText(b: readonly number[], style: MacStyle): string {
  const hx = b.map((x) => x.toString(16).padStart(2, "0"));
  if (style === "colon") return hx.join(":");
  if (style === "dash") return hx.join("-").toUpperCase();
  return [0, 2, 4].map((i) => hx[i]! + hx[i + 1]!).join(".");
}

export function ipv6Eui64(rng: Rng, d: Difficulty): Generated {
  // Первый байт: I/G = 0 (адрес одного интерфейса); бит U/L на 1–3 — 0, дальше любой.
  const b0 = d === 1 ? 0 : rng.int(0, 255) & (d <= 3 ? 0xfc : 0xfe);
  const mac = [b0, ...Array.from({ length: 5 }, () => rng.int(0, 255))];
  const flipped = b0 ^ 0x02;
  const iid = [(flipped << 8) | mac[1]!, (mac[2]! << 8) | 0xff, 0xfe00 | mac[3]!, (mac[4]! << 8) | mac[5]!];
  const net = d <= 2 ? [0xfe80, 0, 0, 0] : [0x2001, 0x0db8, rng.int(0, 0xffff), rng.chance(0.3) ? 0 : rng.int(0, 0xffff)];
  const addr = [...net, ...iid];
  const hex2 = (x: number) => x.toString(16).padStart(2, "0");
  const bin8 = (x: number) => x.toString(2).padStart(8, "0");
  const flip = (from: number, to: number) => step("eui_flip", { octet: hex2(from), bin: bin8(from), flippedBin: bin8(to), flipped: hex2(to) });
  const bytes = (first: number) => [first, mac[1]!, mac[2]!, 0xff, 0xfe, mac[3]!, mac[4]!, mac[5]!].map(hex2).join(":");
  const iidText = iid.map(hex4).join(":");
  if (d === 5 && rng.chance(0.5)) {
    const macCanon = macText(mac, "colon");
    return {
      prompt: prompt("ipv6_eui64.reverse", { address: compress(addr) }),
      answer: { kind: "mac", value: macCanon },
      solution: [
        step("eui_take_iid", { address: compress(addr), iid: iidText }),
        step("eui_remove_fffe", { eui: bytes(flipped), without: macText([flipped, ...mac.slice(1)], "colon") }),
        flip(flipped, b0),
        step("eui_mac", { mac: macCanon }),
      ],
    };
  }
  const style: MacStyle = d <= 2 ? "colon" : d === 3 ? rng.pick(["colon", "dash"] as const) : rng.pick(["colon", "dash", "cisco"] as const);
  const shownMac = macText(mac, style);
  const half = macText(mac, "colon").split(":");
  return {
    prompt: prompt("ipv6_eui64.forward", { mac: shownMac, prefix: `${compress([...net, 0, 0, 0, 0])}/64` }),
    answer: { kind: "ipv6", form: "any", value: compress(addr) },
    solution: [
      step("eui_split", { mac: shownMac, left: half.slice(0, 3).join(":"), right: half.slice(3).join(":"), eui: bytes(b0) }),
      flip(b0, flipped),
      step("eui_iid", { iid: iidText }),
      step("eui_address", { prefix: `${compress([...net, 0, 0, 0, 0])}/64`, address: compress(addr) }),
    ],
  };
}

// Длины префикса: 1 — /64; 2 — граница хекстета; 3 — граница цифры внутри первых 64 бит; 4 — любая цифра; 5 — любой бит.
function prefixLen(rng: Rng, d: Difficulty): number {
  switch (d) {
    case 1: return 64;
    case 2: return rng.pick([16, 32, 48, 64, 80, 96, 112]);
    case 3: return rng.pick([36, 40, 44, 52, 56, 60]);
    case 4: return 4 * rng.int(2, 31);
    case 5: {
      const len = rng.int(1, 127);
      return len % 4 === 0 ? len + 1 : len;
    }
  }
}

export function ipv6Prefix(rng: Rng, d: Difficulty): Generated {
  const len = prefixLen(rng, d);
  const head = d <= 3 ? [0x2001, 0x0db8] : [rng.int(0x2000, 0x3fff), rng.int(0, 0xffff)];
  const h = [...head, ...Array.from({ length: 6 }, () => (rng.chance(0.2) ? 0 : rng.int(0, 0xffff)))];
  const net = prefix6(h, len);
  const answer = `${compress(net)}/${len}`;
  let boundary: Message;
  if (len % 16 === 0) {
    boundary = step("v6_prefix_hextets", { len, count: len / 16, kept: full(h).split(":").slice(0, len / 16).join(":") });
  } else if (len % 4 === 0) {
    const kept = full(h).replace(/:/g, "").slice(0, len / 4).replace(/(.{4})(?=.)/g, "$1:");
    boundary = step("v6_prefix_nibbles", { len, count: len / 4, kept });
  } else {
    const i = Math.floor(len / 16);
    boundary = step("v6_prefix_bits", {
      len, hextet: i + 1, value: hex4(h[i]!), bin: bin16(h[i]!), keep: len % 16, maskedBin: bin16(net[i]!), masked: hex4(net[i]!),
    });
  }
  return {
    prompt: prompt("ipv6_prefix", { address: compress(h), len }),
    answer: { kind: "ipv6_cidr", value: answer },
    solution: [step("v6_full", { full: full(h) }), boundary, step("v6_prefix_result", { full: full(net), prefix: answer })],
  };
}
