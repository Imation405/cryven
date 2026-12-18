// Кодеки Ethernet II, ARP, IPv4, ICMP (задача T3) на настоящих кадрах ядра Linux
// (test/vectors/linux-netns.json, как получены — там же и в capture-netns.sh).

import { describe, expect, it } from "vitest";
import {
  arpFields, decodeArp, decodeEthernet, decodeFrame, decodeIcmp, decodeIpv4, encodeArp, encodeEthernet,
  encodeIcmp, encodeIpv4, fixtures, hexToBytes, icmpEcho, internetChecksum, NETSIM_I18N_RU, type DecodedFrame,
  type Ipv4Fields,
} from "../src/index";
import vectors from "./vectors/linux-netns.json";

const frames = vectors.frames.map((f) => ({ id: f.id, desc: f.desc, bytes: hexToBytes(f.hex)! }));
const byId = (id: string) => frames.find((f) => f.id === id)!.bytes;
const ethertype = (b: Uint8Array) => (b[12]! << 8) | b[13]!;
const arpFrames = frames.filter((f) => ethertype(f.bytes) === 0x0806);
const ipFrames = frames.filter((f) => ethertype(f.bytes) === 0x0800);

function frame(id: string): DecodedFrame {
  const r = decodeFrame(byId(id));
  if (!r.ok) throw new Error(r.error);
  return r.value;
}
const fieldOf = (d: DecodedFrame, path: string, layerIndex?: number) =>
  (layerIndex === undefined ? d.layers.flatMap((l) => l.fields) : d.layers[layerIndex]!.fields).find((f) => f.path === path);

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

/** Детерминированный ГПСЧ для фаззинга (mulberry32). */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("векторы", () => {
  it("достаточно кадров каждого протокола", () => {
    expect(frames).toHaveLength(50);
    expect(arpFrames.length).toBeGreaterThanOrEqual(8);
    expect(ipFrames.length).toBeGreaterThanOrEqual(10);
  });
});

describe("контрольная сумма Интернета (RFC 1071)", () => {
  it("пример из RFC 1071, раздел 3", () => {
    // 0001 + f203 + f4f5 + f6f7 = 2ddf0 → ddf2 → дополнение 220d
    expect(internetChecksum(new Uint8Array([0x00, 0x01, 0xf2, 0x03, 0xf4, 0xf5, 0xf6, 0xf7]))).toBe(0x220d);
  });

  it("нечётная длина: последний байт — старший байт слова", () => {
    expect(internetChecksum(new Uint8Array([0x01]))).toBe(0xfeff);
    expect(internetChecksum(new Uint8Array([0x12, 0x34, 0x56]))).toBe(0x97cb); // ~(1234 + 5600)
  });

  it("ICMP нечётной длины с ненулевым последним байтом проходит проверку", () => {
    const b = encodeIcmp(icmpEcho(8, 1, 1), new Uint8Array([0xab]))!;
    expect(ok(decodeIcmp(b)).checksumOk).toBe(true);
  });
});

describe("Ethernet II", () => {
  it.each(frames)("round-trip $id: $desc", ({ bytes }) => {
    const d = ok(decodeEthernet(bytes));
    expect(encodeEthernet(d.fields, d.payload)).toEqual(bytes);
  });

  it("поля широковещательного ARP-запроса", () => {
    const d = ok(decodeEthernet(byId("seg1#1")));
    expect(d.fields).toEqual({ dst: "ff:ff:ff:ff:ff:ff", src: "00:50:79:66:68:01", ethertype: 0x0806 });
    expect(d.next).toBe("arp");
    expect(d.info[0]!.display).toBe("ff:ff:ff:ff:ff:ff (broadcast)");
  });

  it("короче 14 байт — ошибка", () => {
    expect(decodeEthernet(new Uint8Array(13)).ok).toBe(false);
  });

  it("неверный MAC при сборке — null", () => {
    expect(encodeEthernet({ dst: "ff:ff:ff:ff:ff", src: "00:00:00:00:00:00", ethertype: 0x0800 })).toBeNull();
    expect(encodeEthernet({ dst: "ff:ff:ff:ff:ff:ff", src: "00:00:00:00:00:00", ethertype: 0x10000 })).toBeNull();
  });
});

describe("ARP", () => {
  // 8 настоящих кадров + 2 собранных по RFC 5227 (в захвате их нет).
  const synthetic = [
    { id: "gratuitous", bytes: encodeArp(arpFields(1, "00:50:79:66:68:01", "10.0.1.10", "00:00:00:00:00:00", "10.0.1.10"))! },
    { id: "probe", bytes: encodeArp(arpFields(1, "00:50:79:66:68:01", "0.0.0.0", "00:00:00:00:00:00", "10.0.1.10"))! },
  ];
  const all = [...arpFrames.map((f) => ({ id: f.id, bytes: f.bytes.subarray(14) })), ...synthetic];

  it.each(all)("round-trip $id", ({ bytes }) => {
    const d = ok(decodeArp(bytes));
    expect(encodeArp(d.fields, d.payload)).toEqual(bytes);
  });

  it("запрос и ответ — значения как у tcpdump", () => {
    const req = ok(decodeArp(byId("seg1#1").subarray(14))).fields;
    expect(req).toMatchObject({ op: 1, senderIp: "10.0.1.10", targetIp: "10.0.1.1", targetMac: "00:00:00:00:00:00" });
    const rep = ok(decodeArp(byId("seg1#2").subarray(14))).fields;
    expect(rep).toMatchObject({ op: 2, senderIp: "10.0.1.1", senderMac: "02:00:00:00:10:01", targetIp: "10.0.1.10" });
  });

  it("короче 28 байт и не Ethernet/IPv4 — ошибка", () => {
    const b = byId("seg1#1").subarray(14);
    expect(decodeArp(b.subarray(0, 27)).ok).toBe(false);
    const wrong = b.slice();
    wrong[1] = 6; // htype 6 (IEEE 802)
    expect(decodeArp(wrong).ok).toBe(false);
  });
});

describe("IPv4", () => {
  it.each(ipFrames)("round-trip и контрольная сумма $id: $desc", ({ bytes }) => {
    const ip = bytes.subarray(14);
    const d = ok(decodeIpv4(ip));
    expect(d.checksumOk).toBe(true);
    expect(encodeIpv4(d.fields, d.payload)).toEqual(ip);
  });

  it("поля как у tcpdump: TTL, id, DF", () => {
    const f = ok(decodeIpv4(byId("seg1#3").subarray(14))).fields;
    expect(f).toMatchObject({ ttl: 64, identification: 63012, protocol: 1, totalLength: 84, src: "10.0.1.10", dst: "10.0.2.20" });
    expect(f.flags).toEqual({ reserved: false, df: true, mf: false });
  });

  it("маршрутизатор: TTL −1, контрольная сумма пересчитана, остальное как было", () => {
    const before = ok(decodeIpv4(byId("seg1#3").subarray(14))).fields;
    const after = ok(decodeIpv4(byId("seg2#3").subarray(14))).fields;
    expect(after.ttl).toBe(before.ttl - 1);
    expect(after.checksum).not.toBe(before.checksum);
    expect({ ...after, ttl: 0, checksum: 0 }).toEqual({ ...before, ttl: 0, checksum: 0 });
  });

  it("фрагменты: MF у первого, смещение 1480 байт у последнего", () => {
    const first = ok(decodeIpv4(byId("seg1#15").subarray(14)));
    expect(first.fields.flags.mf).toBe(true);
    expect(first.fields.fragmentOffset).toBe(0);
    expect(first.next).toBe("icmp");
    const last = ok(decodeIpv4(byId("seg1#16").subarray(14)));
    expect(last.fields.flags.mf).toBe(false);
    expect(last.fields.fragmentOffset * 8).toBe(1480);
    expect(last.next).toBeUndefined();
  });

  it("крайние значения полей переживают round-trip", () => {
    const f = ok(decodeIpv4(byId("seg1#3").subarray(14))).fields;
    const edge: Ipv4Fields = {
      ...f, ihl: undefined, totalLength: undefined, checksum: undefined,
      fragmentOffset: 0x1fff, identification: 0xffff, dscp: 63, ecn: 3, ttl: 255,
      flags: { reserved: true, df: false, mf: true }, options: new Uint8Array([1, 1, 1, 0]),
    };
    const b = encodeIpv4(edge, new Uint8Array([9, 9]))!;
    const d = ok(decodeIpv4(b));
    expect(d.fields).toMatchObject({ fragmentOffset: 0x1fff, identification: 0xffff, dscp: 63, ecn: 3, ttl: 255, ihl: 6 });
    expect(d.fields.flags).toEqual({ reserved: true, df: false, mf: true });
    expect(d.checksumOk).toBe(true);
    expect(encodeIpv4(d.fields, d.payload)).toEqual(b);
  });

  it("ToS → DSCP/ECN", () => {
    expect(ok(decodeIpv4(byId("seg1#21").subarray(14))).fields).toMatchObject({ dscp: 4, ecn: 0 }); // 0x10
    expect(ok(decodeIpv4(byId("seg1#20").subarray(14))).fields).toMatchObject({ dscp: 48, ecn: 0 }); // 0xc0
  });

  it("собирает заголовок с нуля: длины и контрольная сумма вычисляются", () => {
    const src = ok(decodeIpv4(byId("seg1#3").subarray(14)));
    const { ihl: _i, totalLength: _t, checksum: _c, ...rest } = src.fields;
    expect(encodeIpv4(rest as Ipv4Fields, src.payload)).toEqual(byId("seg1#3").subarray(14));
  });

  it("неверный пакет — ошибка без исключения", () => {
    const ip = byId("seg1#3").subarray(14);
    const v6 = ip.slice();
    v6[0] = 0x65;
    const ihl4 = ip.slice();
    ihl4[0] = 0x44;
    expect(decodeIpv4(ip.subarray(0, 19)).ok).toBe(false);
    expect(decodeIpv4(v6).ok).toBe(false);
    expect(decodeIpv4(ihl4).ok).toBe(false);
    expect(decodeIpv4(ip.subarray(0, 60)).ok).toBe(false); // Total Length 84 > 60
    expect(decodeIpv4(ip.subarray(0, 60), { allowTruncated: true }).ok).toBe(true);
  });

  it("испорченная контрольная сумма видна", () => {
    const ip = byId("seg1#3").slice(14);
    ip[8] = 10; // TTL поменяли, сумму — нет
    expect(ok(decodeIpv4(ip)).checksumOk).toBe(false);
  });

  it("неверные поля при сборке — null", () => {
    const f = ok(decodeIpv4(byId("seg1#3").subarray(14))).fields;
    expect(encodeIpv4({ ...f, ttl: 256 })).toBeNull();
    expect(encodeIpv4({ ...f, src: "10.0.0.256" })).toBeNull();
    expect(encodeIpv4({ ...f, ihl: undefined, options: new Uint8Array(3) })).toBeNull();
  });
});

describe("ICMP", () => {
  const complete = ipFrames.filter((f) => {
    const ip = ok(decodeIpv4(f.bytes.subarray(14)));
    return ip.next === "icmp" && !ip.fields.flags.mf;
  });

  it.each(complete)("round-trip и контрольная сумма $id: $desc", ({ bytes }) => {
    const icmp = ok(decodeIpv4(bytes.subarray(14))).payload;
    const d = ok(decodeIcmp(icmp));
    expect(d.checksumOk).toBe(true);
    expect(encodeIcmp(d.fields, d.payload)).toEqual(icmp);
  });

  it("эхо: id и seq как у tcpdump", () => {
    const d = frame("seg2#5");
    expect(fieldOf(d, "icmp.type")!.value).toBe(8);
    expect(fieldOf(d, "icmp.id")!.value).toBe(33554);
    expect(fieldOf(d, "icmp.seq")!.value).toBe(2);
  });

  it("эхо без данных и с нечётной длиной", () => {
    expect(ok(decodeIcmp(ok(decodeIpv4(byId("seg1#9").subarray(14))).payload)).payload).toHaveLength(0);
    const odd = ok(decodeIcmp(ok(decodeIpv4(byId("seg1#11").subarray(14))).payload));
    expect(odd.payload).toHaveLength(1);
    expect(odd.checksumOk).toBe(true);
  });

  it("сборка эхо-запроса совпадает с ядром Linux", () => {
    const icmp = ok(decodeIpv4(byId("seg1#3").subarray(14))).payload;
    const d = ok(decodeIcmp(icmp));
    expect(encodeIcmp(icmpEcho(8, 33554, 1), d.payload)).toEqual(icmp);
  });

  it("первый фрагмент: контрольную сумму не проверить", () => {
    const icmp = ok(decodeIpv4(byId("seg1#15").subarray(14))).payload;
    expect(ok(decodeIcmp(icmp, { complete: false })).checksumOk).toBeUndefined();
  });

  it("короче 8 байт — ошибка", () => {
    expect(decodeIcmp(new Uint8Array(7)).ok).toBe(false);
  });
});

describe("decodeFrame", () => {
  it.each(frames)("слои подряд покрывают весь кадр, суммы верны, у полей есть описание: $id", ({ bytes }) => {
    const d = ok(decodeFrame(bytes));
    let pos = 0;
    for (const l of d.layers) {
      expect(l.offset).toBe(pos);
      pos += l.length;
      expect(l.checksumOk).not.toBe(false);
      for (const f of l.fields) {
        expect(f.offsetBits + f.lengthBits, f.path).toBeLessThanOrEqual(l.length * 8);
        expect(NETSIM_I18N_RU, f.path).toHaveProperty(f.descKey);
      }
    }
    expect(pos).toBe(bytes.length);
  });

  it("ARP-запрос: ethernet → arp", () => {
    expect(frame("seg1#1").layers.map((l) => l.protocol)).toEqual(["ethernet", "arp"]);
  });

  it("ping: ethernet → ipv4 → icmp → data", () => {
    const d = frame("seg1#3");
    expect(d.layers.map((l) => l.protocol)).toEqual(["ethernet", "ipv4", "icmp", "data"]);
    expect(d.layers[1]!.offset).toBe(14);
    expect(fieldOf(d, "ipv4.ttl")!.display).toBe("64");
    expect(fieldOf(d, "ipv4.flags.df")!.display).toBe("Don't fragment: set");
  });

  it("Time Exceeded: внутри исходный пакет с TTL 1, помечен embedded", () => {
    const d = frame("seg1#20");
    expect(d.layers.map((l) => l.protocol)).toEqual(["ethernet", "ipv4", "icmp", "ipv4", "icmp", "data"]);
    expect(fieldOf(d, "icmp.type", 2)!.display).toBe("11 (Time Exceeded)");
    expect(fieldOf(d, "icmp.code", 2)!.display).toBe("0 (TTL exceeded in transit)");
    expect(fieldOf(d, "ipv4.ttl", 3)!.value).toBe(1);
    expect(d.layers.slice(3).every((l) => l.embedded)).toBe(true);
    expect(d.layers.slice(0, 3).some((l) => l.embedded)).toBe(false);
  });

  it("Destination Unreachable: сеть 10.0.3.5 недоступна", () => {
    const d = frame("seg1#24");
    expect(fieldOf(d, "icmp.type", 2)!.display).toBe("3 (Destination Unreachable)");
    expect(fieldOf(d, "icmp.code", 2)!.display).toBe("0 (Net Unreachable)");
    expect(fieldOf(d, "ipv4.dst", 3)!.value).toBe("10.0.3.5");
  });

  it("второй фрагмент: только data с объяснением", () => {
    const d = frame("seg1#16");
    expect(d.layers.map((l) => l.protocol)).toEqual(["ethernet", "ipv4", "data"]);
    expect(d.layers[2]!.error).toMatch(/фрагмент/);
  });

  it("дополнение Ethernet до 60 байт — слой padding", () => {
    const padded = new Uint8Array(60);
    padded.set(byId("seg1#1"));
    const d = ok(decodeFrame(padded));
    expect(d.layers.map((l) => l.protocol)).toEqual(["ethernet", "arp", "padding"]);
    expect(d.layers[2]!.length).toBe(18);
  });

  it("неизвестный EtherType — data", () => {
    const b = byId("seg1#1").slice();
    b[12] = 0x88;
    b[13] = 0xcc; // LLDP
    expect(ok(decodeFrame(b)).layers.map((l) => l.protocol)).toEqual(["ethernet", "data"]);
  });

  it("обрезанный кадр на любой длине: без исключений, слои не выходят за кадр", () => {
    for (const { bytes } of frames) {
      for (let n = 0; n < bytes.length; n++) {
        const r = decodeFrame(bytes.subarray(0, n));
        expect(r.ok).toBe(n >= 14);
        if (r.ok) {
          const end = r.value.layers.at(-1)!;
          expect(end.offset + end.length).toBe(n);
        }
      }
    }
  });

  it("случайные байты (фаззинг): без исключений", () => {
    const rand = rng(42);
    for (let i = 0; i < 3000; i++) {
      const b = new Uint8Array(Math.floor(rand() * 120));
      for (let j = 0; j < b.length; j++) b[j] = Math.floor(rand() * 256);
      if (b.length >= 14 && rand() < 0.7) {
        b[12] = 0x08;
        b[13] = rand() < 0.5 ? 0x00 : 0x06;
        if (b[13] === 0 && b.length > 14) b[14] = 0x45;
      }
      expect(() => decodeFrame(b)).not.toThrow();
    }
  });

  it("кадры фикстуры ping-via-router разбираются, все суммы верны", () => {
    const fx = fixtures.pingViaRouter();
    if (!fx.ok) throw new Error(fx.error);
    for (const e of fx.value.simulation.events) {
      if (!e.bytes) continue;
      for (const l of ok(decodeFrame(e.bytes)).layers) expect(l.checksumOk, `seq ${e.seq}`).not.toBe(false);
    }
  });
});
