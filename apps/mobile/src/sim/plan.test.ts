import {
  arpFields,
  encodeArp,
  encodeEthernet,
  encodeIcmp,
  encodeIpv4,
  fixtures,
  icmpEcho,
  simulationFromTrace,
  type Ipv4Fields,
  type Simulation,
  type Topology,
  type TraceEvent,
} from "@cryven/netsim";
import { describe, expect, it } from "vitest";
import { buildPlan, frameProtocol, frameSummary, PLAYBACK, type PlanTx } from "./plan";

function fixture(): Simulation {
  const fx = fixtures.pingViaRouter();
  if (!fx.ok) throw new Error(fx.error);
  return fx.value.simulation;
}

// ---------- кадры для проверок ----------

const MAC_A = "00:50:79:66:68:01";
const MAC_B = "00:50:79:66:68:02";

function ipv4(protocol: number, src = "10.0.1.10", dst = "10.0.2.10"): Ipv4Fields {
  return {
    version: 4, dscp: 0, ecn: 0, identification: 1, flags: { reserved: false, df: false, mf: false },
    fragmentOffset: 0, ttl: 64, protocol, src, dst, options: new Uint8Array(0),
  };
}

function frame(ethertype: number, payload: Uint8Array): Uint8Array {
  const f = encodeEthernet({ dst: MAC_B, src: MAC_A, ethertype }, payload);
  if (!f) throw new Error("кадр не собран");
  return f;
}

function echoRequestFrame(): Uint8Array {
  const icmp = encodeIcmp(icmpEcho(8, 1, 1), new Uint8Array(8))!;
  return frame(0x0800, encodeIpv4(ipv4(1), icmp)!);
}

function udpFrame(): Uint8Array {
  return frame(0x0800, encodeIpv4(ipv4(17), new Uint8Array([0, 53, 0, 53, 0, 8, 0, 0]))!);
}

/** ICMP Time Exceeded, внутри — копия исходного IPv4 с UDP (слои с embedded: true). */
function timeExceededFrame(): Uint8Array {
  const inner = encodeIpv4(ipv4(17), new Uint8Array([0, 53, 0, 53, 0, 8, 0, 0]))!;
  const icmp = encodeIcmp({ type: 11, code: 0, rest: 0 }, inner)!;
  return frame(0x0800, encodeIpv4(ipv4(1, "10.0.1.1", "10.0.1.10"), icmp)!);
}

// ---------- искусственные трассы ----------

const LINE: Topology = {
  devices: [
    { id: "a", type: "host", name: "A", pos: [0, 0], ifaces: [{ id: "eth0", mac: MAC_A }] },
    { id: "b", type: "host", name: "B", pos: [300, 100], ifaces: [{ id: "eth0", mac: MAC_B }] },
  ],
  links: [{ a: ["a", "eth0"], b: ["b", "eth0"] }],
};

type Ev = Omit<TraceEvent, "seq" | "reason" | "kind"> & { kind?: TraceEvent["kind"] };

function sim(events: Ev[], topology: Topology = LINE): Simulation {
  return simulationFromTrace(
    topology,
    { devices: {} },
    events.map((e, seq) => ({ kind: "frame", ...e, seq, reason: { code: "TEST", params: {} } })),
  );
}

const ARP = frame(0x0806, encodeArp(arpFields(1, MAC_A, "10.0.1.10", "00:00:00:00:00:00", "10.0.1.1"))!);

describe("frameProtocol — цвет по верхнему протоколу из decodeFrame", () => {
  it("ARP, ICMP, прочий IPv4", () => {
    expect(frameProtocol(ARP)).toBe("arp");
    expect(frameProtocol(echoRequestFrame())).toBe("icmp");
    expect(frameProtocol(udpFrame())).toBe("ipv4");
  });

  it("ICMP-ошибка — icmp (вложенная копия не перекрывает внешний слой)", () => {
    expect(frameProtocol(timeExceededFrame())).toBe("icmp");
  });

  it("неизвестный EtherType или неразобранный ARP — ethernet; нет байтов или меньше 14 — unknown", () => {
    expect(frameProtocol(frame(0x88cc, new Uint8Array(46)))).toBe("ethernet");
    expect(frameProtocol(frame(0x0806, new Uint8Array(28)))).toBe("ethernet"); // htype/plen = 0
    expect(frameProtocol(undefined)).toBe("unknown");
    expect(frameProtocol(new Uint8Array(13))).toBe("unknown");
  });
});

describe("frameSummary — главное о кадре для подписи", () => {
  it("ARP-запрос и ответ: операция, адреса", () => {
    expect(frameSummary(ARP)).toEqual({ kind: "arp", op: 1, senderIp: "10.0.1.10", senderMac: MAC_A, targetIp: "10.0.1.1" });
    const reply = frame(0x0806, encodeArp(arpFields(2, MAC_B, "10.0.1.1", MAC_A, "10.0.1.10"))!);
    expect(frameSummary(reply)).toEqual({ kind: "arp", op: 2, senderIp: "10.0.1.1", senderMac: MAC_B, targetIp: "10.0.1.10" });
  });

  it("ICMP: тип, код и номер; у ошибки — внешний ICMP, не вложенная копия", () => {
    expect(frameSummary(echoRequestFrame())).toEqual({ kind: "icmp", type: 8, code: 0, seq: 1 });
    expect(frameSummary(timeExceededFrame())).toMatchObject({ kind: "icmp", type: 11, code: 0 });
  });

  it("прочий IPv4 — адреса и номер протокола; прочий Ethernet — EtherType; без байтов — unknown", () => {
    expect(frameSummary(udpFrame())).toEqual({ kind: "ipv4", src: "10.0.1.10", dst: "10.0.2.10", proto: 17 });
    expect(frameSummary(frame(0x88cc, new Uint8Array(46)))).toEqual({ kind: "ethernet", etherType: 0x88cc });
    expect(frameSummary(undefined)).toEqual({ kind: "unknown" });
    expect(frameSummary(new Uint8Array(13))).toEqual({ kind: "unknown" });
  });
});

describe("buildPlan на фикстуре ping-via-router", () => {
  const simulation = fixture();
  const plan = buildPlan(simulation);
  const outs = simulation.events.filter((e) => e.kind === "frame" && e.dir === "out" && e.txId !== undefined);

  it("устройства и линки — из топологии, координаты линков совпадают с устройствами", () => {
    expect(plan.devices.map((d) => d.name)).toEqual(simulation.topology.devices.map((d) => d.name));
    expect(plan.links).toHaveLength(simulation.topology.links.length);
    const pos = new Map(plan.devices.map((d) => [d.id, [d.x, d.y]]));
    simulation.topology.links.forEach((l, i) => {
      expect([plan.links[i]!.ax, plan.links[i]!.ay]).toEqual(pos.get(l.a[0]));
      expect([plan.links[i]!.bx, plan.links[i]!.by]).toEqual(pos.get(l.b[0]));
    });
  });

  it("каждая отправка с txId — передача к устройству парного события, протокол — по её кадру", () => {
    expect(plan.txs).toHaveLength(outs.length);
    for (const tx of plan.txs) {
      const out = outs.find((e) => e.txId === tx.txId)!;
      const end = simulation.events.find((e) => e.txId === tx.txId && e.dir !== "out")!;
      expect(tx.from).toBe(out.device);
      expect(tx.to).toBe(end.device);
      expect([tx.startUs, tx.endUs]).toEqual([out.tUs, end.tUs]);
      expect(tx.protocol).toBe(frameProtocol(out.bytes));
      expect(tx.summary).toEqual(frameSummary(out.bytes));
      expect(tx.outSeq).toBe(out.seq);
      expect(plan.frames.get(tx.txId)).toBe(out.bytes);
      expect(tx.dropped).toBe(false);
    }
  });

  it("сценарий: сначала ARP от PC1, в конце ICMP приходит обратно на PC1", () => {
    const first = plan.txs[0]!;
    const last = plan.txs.at(-1)!;
    expect([first.from, first.protocol]).toEqual(["pc1", "arp"]);
    expect([last.to, last.protocol]).toEqual(["pc1", "icmp"]);
    expect(new Set(plan.txs.map((t) => t.protocol))).toEqual(new Set(["arp", "icmp"]));
  });

  it("передачи идут одна за другой: каждая — txMs, между ними пауза в пределах idleMin…idleMax", () => {
    expect(plan.txs[0]!.startMs).toBeGreaterThanOrEqual(PLAYBACK.leadInMs);
    plan.txs.forEach((tx, i) => {
      expect(tx.endMs - tx.startMs).toBeCloseTo(PLAYBACK.txMs, 6);
      const next = plan.txs[i + 1];
      if (!next) return;
      const gap = next.startMs - tx.endMs;
      expect(gap).toBeGreaterThanOrEqual(PLAYBACK.idleMinMs - 1e-6);
      expect(gap).toBeLessThanOrEqual(PLAYBACK.idleMaxMs + 1e-6);
    });
  });

  it("одна дорожка (передачи не пересекаются); длина — до последнего события плюс пауза", () => {
    expect(plan.slots).toHaveLength(1);
    expect(plan.slots[0]).toEqual(plan.txs);
    const lastEventMs = plan.txs.at(-1)!.endMs; // последнее событие (PING_DONE) — в тот же момент
    expect(plan.durationMs).toBeCloseTo(lastEventMs + PLAYBACK.holdMs, 6);
  });

  it("события: все по порядку, время показа не убывает, у одного момента — одно время, имена устройств", () => {
    expect(plan.events.map((e) => e.seq)).toEqual(simulation.events.map((e) => e.seq));
    const names = new Map(simulation.topology.devices.map((d) => [d.id, d.name]));
    plan.events.forEach((e, i) => {
      const src = simulation.events[i]!;
      expect([e.tUs, e.reason, e.device, e.deviceId]).toEqual([src.tUs, src.reason, names.get(src.device), src.device]);
      expect(e.changes).toEqual(src.tableChanges ?? []);
      expect(plan.stateAt(i)).toEqual(simulation.stateAt(src.seq));
      const prev = plan.events[i - 1];
      if (!prev) return;
      if (prev.tUs === e.tUs) expect(e.ms).toBe(prev.ms);
      else expect(e.ms).toBeGreaterThan(prev.ms);
    });
    // Отправка и приход кадра — те же моменты, что начало и конец его передачи.
    for (const tx of plan.txs) {
      const at = plan.events.filter((e) => simulation.events[e.seq]!.txId === tx.txId).map((e) => e.ms);
      expect(at).toEqual([tx.startMs, tx.endMs]);
    }
    expect(plan.events[0]!.ms).toBe(PLAYBACK.leadInMs);
    expect(plan.stateAt(-1)).toEqual(simulation.stateAt(-1));
    expect(plan.events.filter((e) => e.changes.length > 0).map((e) => e.seq)).toEqual([4, 6, 8, 10, 17, 19]);
    expect(plan.events.at(-1)!.ms).toBeCloseTo(plan.durationMs - PLAYBACK.holdMs, 6);
  });

  it("границы схемы — по устройствам", () => {
    const xs = plan.devices.map((d) => d.x);
    const ys = plan.devices.map((d) => d.y);
    expect(plan.bounds).toEqual({ minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) });
  });
});

describe("buildPlan — крайние случаи", () => {
  const tx = (txId: number, tOut: number, tEnd: number, end: "in" | "drop" = "in", from = "a", to = "b"): Ev[] => [
    { tUs: tOut, device: from, iface: "eth0", dir: "out", bytes: ARP, txId },
    { tUs: tEnd, device: to, iface: "eth0", dir: end, bytes: ARP, txId },
  ];

  it("отброшенный кадр: dropped, дорожка освобождается только после угасания", () => {
    const plan = buildPlan(sim([...tx(1, 0, 100, "drop"), ...tx(2, 110, 210)]));
    expect(plan.txs.map((t) => t.dropped)).toEqual([true, false]);
    // пауза 10 мкс → idleMin (250 мс) < dropFade (900 мс): вторая точка — на новой дорожке
    expect(plan.slots).toHaveLength(2);
  });

  it("долгое ожидание без передач (повтор ARP через 1 с) сжимается до idleMax", () => {
    const plan = buildPlan(sim([...tx(1, 0, 100), ...tx(2, 1_000_100, 1_000_200)]));
    expect(plan.txs[1]!.startMs - plan.txs[0]!.endMs).toBeCloseTo(PLAYBACK.idleMaxMs, 6);
  });

  it("встречные передачи одновременно — две дорожки, одинаковое время показа", () => {
    const plan = buildPlan(sim([...tx(1, 0, 100), ...tx(2, 0, 100, "in", "b", "a")].sort((p, q) => p.tUs - q.tUs)));
    expect(plan.slots).toHaveLength(2);
    expect(plan.txs[0]!.startMs).toBe(plan.txs[1]!.startMs);
    expect(plan.txs[0]!.endMs).toBe(plan.txs[1]!.endMs);
    expect(plan.txs.map((t) => t.from).sort()).toEqual(["a", "b"]);
  });

  it("скорость по самой короткой передаче: вдвое более длинная идёт вдвое дольше", () => {
    const plan = buildPlan(sim([...tx(1, 0, 100), ...tx(2, 200, 400)]));
    const [short, long] = plan.txs as [PlanTx, PlanTx];
    expect(short.endMs - short.startMs).toBeCloseTo(PLAYBACK.txMs, 6);
    expect(long.endMs - long.startMs).toBeCloseTo(2 * PLAYBACK.txMs, 6);
  });

  it("отправка без пары, приём без отправки и неизвестное устройство — пропускаются", () => {
    const plan = buildPlan(sim([
      { tUs: 0, device: "a", iface: "eth0", dir: "out", bytes: ARP, txId: 1 },
      { tUs: 50, device: "b", iface: "eth0", dir: "in", bytes: ARP, txId: 7 },
      ...tx(2, 100, 200, "in", "a", "ghost"),
      ...tx(3, 300, 400),
      { tUs: 400, device: "b", dir: "internal", kind: "decision" },
    ]));
    expect(plan.txs.map((t) => t.txId)).toEqual([3]);
    // События остаются все; у неизвестного устройства вместо имени — id.
    expect(plan.events.map((e) => e.device)).toEqual(["A", "B", "A", "ghost", "A", "B", "B"]);
  });

  it("решения и действия без кадра не дают передач; пустая трасса — только паузы", () => {
    const plan = buildPlan(sim([{ tUs: 0, device: "a", dir: "internal", kind: "action" }]));
    expect(plan.txs).toEqual([]);
    expect(plan.slots).toEqual([]);
    expect(plan.durationMs).toBe(PLAYBACK.leadInMs + PLAYBACK.holdMs);
    const empty = buildPlan(sim([], { devices: [], links: [] }));
    expect(empty.durationMs).toBe(PLAYBACK.leadInMs + PLAYBACK.holdMs);
    expect(empty.bounds).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
  });

  it("передачи, завершившиеся не по порядку, упорядочены по началу — и в каждой дорожке тоже", () => {
    // tx 1 летит дольше и приходит позже tx 2, хотя ушла раньше
    const plan = buildPlan(sim([
      { tUs: 0, device: "a", iface: "eth0", dir: "out", bytes: ARP, txId: 1 },
      { tUs: 50, device: "b", iface: "eth0", dir: "out", bytes: ARP, txId: 2 },
      { tUs: 150, device: "a", iface: "eth0", dir: "in", bytes: ARP, txId: 2 },
      { tUs: 200, device: "b", iface: "eth0", dir: "in", bytes: ARP, txId: 1 },
      ...tx(3, 1000, 1100),
    ]));
    expect(plan.txs.map((t) => t.txId)).toEqual([1, 2, 3]);
    for (const slot of plan.slots) {
      slot.forEach((t, i) => i > 0 && expect(t.startMs).toBeGreaterThanOrEqual(slot[i - 1]!.endMs));
    }
    expect(plan.slots.flat()).toHaveLength(3);
  });

  it("границы схемы — по крайним устройствам по обеим осям", () => {
    expect(buildPlan(sim([])).bounds).toEqual({ minX: 0, minY: 0, maxX: 300, maxY: 100 });
  });

  it("линк к устройству, которого нет в топологии, не рисуется", () => {
    const topology: Topology = { ...LINE, links: [...LINE.links, { a: ["a", "eth1"], b: ["ghost", "eth0"] }] };
    expect(buildPlan(sim([], topology)).links).toHaveLength(1);
  });
});
