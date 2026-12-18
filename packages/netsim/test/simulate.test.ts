// simulate(): поведение движка (A0.4) и общие инварианты трассы для каждого сценария.

import { describe, expect, it } from "vitest";
import {
  NETSIM_I18N_RU, REASON_CODES, TIMING, decodeFrame, fixtures, hexToBytes, simulate, simulationFromTrace, traceToJson,
  type DeviceType, type Scenario, type Simulation, type Topology, type TraceEvent,
} from "../src/index";
import { Engine } from "../src/sim/engine";
import { buildModel, initialState, type DeviceModel } from "../src/sim/model";
import vectors from "./vectors/linux-netns.json";

// ---------- построители ----------

type DevSpec = [id: string, type: DeviceType, ifaces: (string | [string, string])[]];

function topo(devs: DevSpec[], links: [string, string, string, string][]): Topology {
  return {
    devices: devs.map(([id, type, ifaces], n) => ({
      id, type, name: id.toUpperCase(), pos: [n * 100, 0],
      ifaces: ifaces.map((i) => (typeof i === "string" ? { id: i } : { id: i[0], mac: i[1] })),
    })),
    links: links.map(([a, ai, b, bi]) => ({ a: [a, ai], b: [b, bi] })),
  };
}

const ping = (device: string, dst: string, count = 1, at = 0): Scenario["actions"][number] =>
  ({ at, device, do: "ping", args: { dst, count } });

function run(t: Topology, s: Scenario, maxEvents?: number): Simulation {
  const r = simulate(t, s, maxEvents === undefined ? {} : { maxEvents });
  if (!r.ok) throw new Error(r.error);
  checkTrace(r.value);
  return r.value;
}

const codes = (sim: Simulation) => sim.events.map((e) => e.reason.code);
const withCode = (sim: Simulation, code: string) => sim.events.filter((e) => e.reason.code === code);
const vector = (id: string) => hexToBytes(vectors.frames.find((f) => f.id === id)!.hex)!;

// ---------- инварианты любой трассы ----------

function checkTrace(sim: Simulation): void {
  const { events, topology } = sim;
  const byTx = new Map<number, TraceEvent[]>();
  events.forEach((e, i) => {
    expect(e.seq).toBe(i);
    if (i > 0) expect(e.tUs, `seq ${i}: время не убывает`).toBeGreaterThanOrEqual(events[i - 1]!.tUs);

    expect(REASON_CODES as readonly string[], `seq ${i}`).toContain(e.reason.code);
    const text = NETSIM_I18N_RU[`reason.${e.reason.code}`]!;
    for (const [, name] of text.matchAll(/\{(\w+)\}/g)) {
      expect(e.reason.params, `seq ${i} ${e.reason.code}: {${name}}`).toHaveProperty(name!);
    }

    if (e.kind !== "frame") {
      expect(e.dir).toBe("internal");
      expect(e.bytes).toBeUndefined();
      return;
    }
    expect(e.bytes && e.iface, `seq ${i}: у кадра есть байты и интерфейс`).toBeTruthy();
    const decoded = decodeFrame(e.bytes!);
    expect(decoded.ok, `seq ${i}: кадр разбирается`).toBe(true);
    if (decoded.ok) {
      for (const l of decoded.value.layers) {
        expect(l.error, `seq ${i}: слой ${l.protocol}`).toBeUndefined();
        expect(l.checksumOk, `seq ${i}: контрольная сумма ${l.protocol}`).not.toBe(false);
      }
    }
    if (e.txId === undefined) {
      // Без передачи по линку кадр может только не уйти: линк выключен.
      expect([e.dir, e.reason.code], `seq ${i}`).toEqual(["drop", "LINK_DOWN"]);
    } else {
      byTx.set(e.txId, [...(byTx.get(e.txId) ?? []), e]);
    }
  });

  for (const [tx, pair] of byTx) {
    expect(pair.map((e) => e.dir), `tx ${tx}`).toHaveLength(2);
    const [out, arrived] = pair as [TraceEvent, TraceEvent];
    expect(out.dir, `tx ${tx}`).toBe("out");
    expect(["in", "drop"], `tx ${tx}`).toContain(arrived.dir);
    expect(arrived.tUs - out.tUs).toBe(TIMING.link);
    expect(arrived.bytes).toEqual(out.bytes);
    const linked = topology.links.some(
      (l) =>
        (l.a[0] === out.device && l.a[1] === out.iface && l.b[0] === arrived.device && l.b[1] === arrived.iface) ||
        (l.b[0] === out.device && l.b[1] === out.iface && l.a[0] === arrived.device && l.a[1] === arrived.iface),
    );
    expect(linked, `tx ${tx}: по линку`).toBe(true);
  }
}

// ---------- сеть фикстуры: PC1 — SW1 — R1 — PC2 ----------

const fx = fixtures.pingViaRouter();
if (!fx.ok) throw new Error(fx.error);
const base = fx.value;

describe("simulate: ping через маршрутизатор", () => {
  const sim = run(base.topology, base.scenario);
  const frames = sim.events.filter((e) => e.dir === "out");

  it("последовательность событий: ARP до шлюза, пересылка, ARP за маршрутизатором, ответ", () => {
    expect(codes(sim)).toEqual([
      "PING_START", "ROUTE_VIA_GATEWAY", "ARP_CACHE_MISS", "ARP_REQUEST_SENT",
      "SW_MAC_LEARNED", "SW_FLOOD_BROADCAST", "ARP_REQUEST_FOR_ME", "ARP_REPLY_SENT",
      "SW_MAC_LEARNED", "SW_FORWARD_KNOWN_DST", "ARP_REPLY_RECEIVED", "ICMP_ECHO_REQUEST_SENT",
      "SW_MAC_REFRESHED", "SW_FORWARD_KNOWN_DST", "RT_ROUTE_FOUND", "ARP_CACHE_MISS", "ARP_REQUEST_SENT",
      "ARP_REQUEST_FOR_ME", "ARP_REPLY_SENT", "ARP_REPLY_RECEIVED", "RT_FORWARD",
      "ICMP_ECHO_REQUEST_RECEIVED", "ROUTE_VIA_GATEWAY", "ICMP_ECHO_REPLY_SENT",
      "RT_ROUTE_FOUND", "RT_FORWARD", "SW_MAC_REFRESHED", "SW_FORWARD_KNOWN_DST",
      "ICMP_ECHO_REPLY_RECEIVED", "PING_DONE",
    ]);
    expect(frames).toHaveLength(12);
    expect(withCode(sim, "PING_DONE")[0]!.reason.params).toEqual({ sent: 1, received: 1 });
    const reply = withCode(sim, "ICMP_ECHO_REPLY_RECEIVED")[0]!;
    expect(reply.reason.params).toEqual({ src: "10.0.2.20", ttl: 63, rtt_us: reply.tUs });
  });

  it("детерминирована: два прогона дают одинаковую трассу", () => {
    expect(traceToJson(run(base.topology, base.scenario).events)).toBe(traceToJson(sim.events));
  });

  it("ARP-кадры совпадают байт в байт с захваченными у ядра Linux", () => {
    const arp = frames.filter((e) => e.reason.code.startsWith("ARP_"));
    const exp = { "pc1/eth0": "seg1#1", "r1/Gi0/0": "seg1#2", "r1/Gi0/1": "seg2#1", "pc2/eth0": "seg2#2" } as const;
    expect(arp).toHaveLength(4);
    for (const e of arp) expect(e.bytes, `${e.device}/${e.iface}`).toEqual(vector(exp[`${e.device}/${e.iface}` as keyof typeof exp]));
  });

  it("ICMP-кадры устроены как у Linux: те же Ethernet-заголовки, слои и TTL", () => {
    const icmp = frames.filter((e) => e.bytes![13] === 0x00); // EtherType 0x0800
    const pairs: [string, string][] = [["pc1", "seg1#3"], ["r1/Gi0/1", "seg2#3"], ["pc2", "seg2#4"], ["r1/Gi0/0", "seg1#4"]];
    const found = icmp.filter((e) => e.device !== "sw1");
    expect(found).toHaveLength(4);
    found.forEach((e, n) => {
      const v = vector(pairs[n]![1]);
      expect(e.bytes!.slice(0, 14), pairs[n]![0]).toEqual(v.slice(0, 14)); // MAC и EtherType
      expect(e.bytes![14 + 8], "TTL").toBe(v[14 + 8]);
      const layers = (b: Uint8Array) => {
        const d = decodeFrame(b);
        return d.ok ? d.value.layers.map((l) => l.protocol) : [];
      };
      expect(layers(e.bytes!)).toEqual(layers(v));
    });
  });

  it("stateAt: итоговые таблицы совпадают с таблицами модели после прогона", () => {
    const model = buildModel(base.topology, base.scenario);
    if (!model.ok) throw new Error(model.error);
    const initial = initialState(model.value);
    const engine = new Engine(model.value, 5000);
    engine.run(base.scenario);
    const end = simulationFromTrace(base.topology, initial, engine.events).stateAt(engine.events.length - 1);
    expect(end).toEqual(initialState(model.value));
    expect(end.devices.sw1!.mac).toHaveLength(2);
    expect(end.devices.r1!.arp!.map((r) => r.ip).sort()).toEqual(["10.0.1.10", "10.0.2.20"]);
    expect(sim.stateAt(-1)).toEqual(initial);
  });

  it("ping с count=3: ARP один раз, эхо раз в секунду, ответов 3", () => {
    const s = run(base.topology, { ...base.scenario, actions: [ping("pc1", "10.0.2.20", 3)] });
    expect(withCode(s, "ARP_REQUEST_SENT")).toHaveLength(2);
    expect(withCode(s, "ICMP_ECHO_REQUEST_SENT").map((e) => [e.reason.params.seq, e.tUs])).toEqual([
      [1, 440], [2, TIMING.pingInterval], [3, 2 * TIMING.pingInterval],
    ]);
    expect(withCode(s, "PING_DONE")[0]!.reason.params).toEqual({ sent: 3, received: 3 });
  });

  it("ping до адресов самого маршрутизатора: отвечает с того адреса, куда спрашивали", () => {
    const s = run(base.topology, { ...base.scenario, actions: [ping("pc1", "10.0.1.1"), ping("pc1", "10.0.2.1", 1, 10_000)] });
    expect(withCode(s, "ICMP_ECHO_REPLY_SENT").map((e) => e.reason.params.src)).toEqual(["10.0.1.1", "10.0.2.1"]);
    expect(withCode(s, "ICMP_ECHO_REPLY_RECEIVED").map((e) => e.reason.params.ttl)).toEqual([64, 64]);
    expect(withCode(s, "ICMP_ECHO_REQUEST_SENT").map((e) => e.reason.params.id)).toEqual([1, 2]);
  });
});

// ---------- ошибки доставки ----------

describe("simulate: ошибки и ICMP-сообщения об ошибках", () => {
  it("петля маршрутизации: TTL истекает, отправитель получает Time Exceeded", () => {
    const t = topo(
      [["pc1", "host", ["eth0"]], ["r1", "router", ["Gi0/0", "Gi0/1"]], ["r2", "router", ["Gi0/0"]]],
      [["pc1", "eth0", "r1", "Gi0/0"], ["r1", "Gi0/1", "r2", "Gi0/0"]],
    );
    const s: Scenario = {
      configs: {
        pc1: { ip: "10.0.1.10/24", gw: "10.0.1.1" },
        r1: { cli: ["interface Gi0/0", "ip address 10.0.1.1 255.255.255.0", "no shutdown",
          "interface Gi0/1", "ip address 10.0.12.1 255.255.255.0", "no shutdown", "ip route 0.0.0.0 0.0.0.0 10.0.12.2"] },
        r2: { cli: ["interface Gi0/0", "ip address 10.0.12.2 255.255.255.0", "no shutdown", "ip route 0.0.0.0 0.0.0.0 10.0.12.1"] },
      },
      actions: [ping("pc1", "10.9.9.9")],
    };
    const sim = run(t, s);
    const expired = withCode(sim, "RT_TTL_EXPIRED");
    expect(expired).toHaveLength(1);
    expect(expired[0]!).toMatchObject({ device: "r2", dir: "drop", reason: { params: { src: "10.0.1.10", ttl: 1 } } });
    expect(withCode(sim, "RT_FORWARD")).toHaveLength(63 + 1); // 63 круга по петле + Time Exceeded через r1
    expect(withCode(sim, "ICMP_TIME_EXCEEDED_SENT")[0]!.reason.params).toEqual({ dst: "10.0.1.10", target: "10.9.9.9" });
    expect(withCode(sim, "ICMP_TIME_EXCEEDED_RECEIVED")[0]!).toMatchObject({
      device: "pc1", reason: { params: { from: "10.0.12.2", target: "10.9.9.9" } },
    });
    // На обратном пути у r1 два подходящих маршрута: 10.0.1.0/24 и 0.0.0.0/0.
    expect(withCode(sim, "RT_LPM_CHOSEN")[0]!.reason.params).toEqual({
      dst: "10.0.1.10", prefix: "10.0.1.0/24", candidates: ["10.0.1.0/24", "0.0.0.0/0"],
    });
    expect(withCode(sim, "PING_DONE")[0]!.reason.params).toEqual({ sent: 1, received: 0 });
    expect(withCode(sim, "PING_TIMEOUT")).toHaveLength(0); // ошибка закрывает запрос сразу
  });

  it("нет маршрута: маршрутизатор отбрасывает пакет и шлёт Destination Unreachable", () => {
    const t = topo([["pc1", "host", ["eth0"]], ["r1", "router", ["Gi0/0"]]], [["pc1", "eth0", "r1", "Gi0/0"]]);
    const sim = run(t, {
      configs: {
        pc1: { ip: "10.0.1.10/24", gw: "10.0.1.1" },
        r1: { cli: ["interface Gi0/0", "ip address 10.0.1.1 255.255.255.0", "no shutdown"] },
      },
      actions: [ping("pc1", "10.9.9.9")],
    });
    expect(withCode(sim, "RT_NO_ROUTE")[0]!).toMatchObject({ device: "r1", dir: "drop" });
    expect(withCode(sim, "ICMP_UNREACHABLE_SENT")[0]!.reason.params).toEqual({ dst: "10.0.1.10", target: "10.9.9.9" });
    expect(withCode(sim, "ICMP_UNREACHABLE_RECEIVED")[0]!.reason.params).toEqual({ from: "10.0.1.1", target: "10.9.9.9", code: 0 });
  });

  it("нет такого хоста: три ARP-запроса раз в секунду, затем ARP_NO_REPLY", () => {
    const t = topo(
      [["pc1", "host", [["eth0", "00:50:79:66:68:01"]]], ["sw1", "switch_l2", ["Gi0/1", "Gi0/2"]], ["pc2", "host", ["eth0"]]],
      [["pc1", "eth0", "sw1", "Gi0/1"], ["sw1", "Gi0/2", "pc2", "eth0"]],
    );
    const sim = run(t, {
      configs: { pc1: { ip: "10.0.1.10/24" }, pc2: { ip: "10.0.1.20/24" } },
      actions: [ping("pc1", "10.0.1.99")],
    });
    const req = withCode(sim, "ARP_REQUEST_SENT").filter((e) => e.device === "pc1");
    expect(req.map((e) => e.tUs)).toEqual([0, TIMING.arpRetry, 2 * TIMING.arpRetry]);
    for (const e of req) expect(e.bytes).toEqual(vector("seg1#25")); // как у Linux
    expect(withCode(sim, "ARP_REQUEST_NOT_FOR_ME")).toHaveLength(3);
    expect(withCode(sim, "PING_TIMEOUT")[0]!).toMatchObject({ tUs: TIMING.pingTimeout, reason: { params: { dst: "10.0.1.99", seq: 1 } } });
    expect(withCode(sim, "ARP_NO_REPLY")[0]!).toMatchObject({ tUs: 3 * TIMING.arpRetry, reason: { params: { ip: "10.0.1.99", tries: 3 } } });
    expect(withCode(sim, "ROUTE_LOCAL_SUBNET")[0]!.reason.params).toEqual({ dst: "10.0.1.99", subnet: "10.0.1.0/24" });
  });

  it("интерфейс маршрутизатора без no shutdown: кадр не уходит в линк (LINK_DOWN)", () => {
    const t = topo(
      [["pc1", "host", ["eth0"]], ["sw1", "switch_l2", ["Gi0/1", "Gi0/2"]], ["r1", "router", ["Gi0/0"]]],
      [["pc1", "eth0", "sw1", "Gi0/1"], ["sw1", "Gi0/2", "r1", "Gi0/0"]],
    );
    const sim = run(t, {
      configs: { pc1: { ip: "10.0.1.10/24", gw: "10.0.1.1" }, r1: { cli: ["interface Gi0/0", "ip address 10.0.1.1 255.255.255.0"] } },
      actions: [ping("pc1", "10.0.1.1")],
    });
    const down = withCode(sim, "LINK_DOWN");
    expect(down).toHaveLength(3);
    for (const e of down) expect(e).toMatchObject({ device: "sw1", iface: "Gi0/2", dir: "drop" });
    expect(sim.stateAt(-1).devices.r1!.routes).toEqual([]); // выключенный интерфейс не даёт C/L-маршрутов
  });

  it("хост без линка: LINK_DOWN на самом хосте", () => {
    const t = topo([["pc1", "host", ["eth0"]]], []);
    const sim = run(t, { configs: { pc1: { ip: "10.0.1.10/24" } }, actions: [ping("pc1", "10.0.1.20")] });
    expect(withCode(sim, "LINK_DOWN")[0]!).toMatchObject({ device: "pc1", iface: "eth0" });
  });

  it("хост без маршрута (нет шлюза): решение RT_NO_ROUTE, пакет не отправляется", () => {
    const t = topo([["pc1", "host", ["eth0"]]], []);
    const sim = run(t, { configs: { pc1: { ip: "10.0.1.10/24" } }, actions: [ping("pc1", "8.8.8.8")] });
    expect(codes(sim)).toEqual(["PING_START", "RT_NO_ROUTE", "PING_TIMEOUT", "PING_DONE"]);
  });
});

// ---------- коммутатор: случаи, требующие устаревших записей ----------

describe("коммутатор L2", () => {
  // pc1, pc2, pc3 на одном коммутаторе; pc1 уже знает MAC pc2 (запись в ARP-кеше).
  const t = topo(
    [["pc1", "host", ["eth0"]], ["pc2", "host", ["eth0"]], ["pc3", "host", ["eth0"]], ["sw1", "switch_l2", ["Gi0/1", "Gi0/2", "Gi0/3"]]],
    [["pc1", "eth0", "sw1", "Gi0/1"], ["pc2", "eth0", "sw1", "Gi0/2"], ["pc3", "eth0", "sw1", "Gi0/3"]],
  );
  const s: Scenario = {
    configs: { pc1: { ip: "10.0.1.1/24" }, pc2: { ip: "10.0.1.2/24" }, pc3: { ip: "10.0.1.3/24" } },
    actions: [ping("pc1", "10.0.1.2")],
  };

  function runWith(prepare: (m: Map<string, DeviceModel>) => void, scenario = s): TraceEvent[] {
    const model = buildModel(t, scenario);
    if (!model.ok) throw new Error(model.error);
    const d = model.value.devices;
    d.get("pc1")!.arp.push({ ip: "10.0.1.2", mac: d.get("pc2")!.ifaces[0]!.mac, iface: "eth0" });
    prepare(d);
    const initial = initialState(model.value);
    const engine = new Engine(model.value, 5000);
    engine.run(scenario);
    checkTrace(simulationFromTrace(t, initial, engine.events));
    return engine.events;
  }

  it("неизвестный получатель: кадр рассылается во все порты, чужие хосты его отбрасывают", () => {
    const ev = runWith(() => {});
    const flood = ev.filter((e) => e.reason.code === "SW_FLOOD_UNKNOWN_DST");
    expect(flood.map((e) => e.iface)).toEqual(["Gi0/2", "Gi0/3"]);
    expect(flood[0]!.reason.params.out).toEqual(["Gi0/2", "Gi0/3"]);
    expect(ev.filter((e) => e.reason.code === "FRAME_NOT_FOR_ME").map((e) => e.device)).toEqual(["pc3"]);
    expect(ev.at(-1)!.reason).toEqual({ code: "PING_DONE", params: { sent: 1, received: 1 } });
  });

  it("получатель «за тем же портом» (устаревшая запись): кадр отфильтрован, ping не проходит", () => {
    const ev = runWith((d) => {
      // Устаревшая запись: таблица считает, что pc2 за портом pc1.
      d.get("sw1")!.mac.push({ vlan: 1, mac: d.get("pc2")!.ifaces[0]!.mac, port: "Gi0/1" });
    });
    const filtered = ev.find((e) => e.reason.code === "SW_FILTER_SAME_PORT")!;
    expect(filtered).toMatchObject({ device: "sw1", iface: "Gi0/1", dir: "drop" });
    expect(ev.some((e) => e.device === "pc2")).toBe(false);
    expect(ev.filter((e) => e.reason.code === "PING_TIMEOUT")).toHaveLength(1);
  });

  it("устаревшая запись ARP обновляется по ARP-запросу соседа (op update)", () => {
    const ev = runWith((d) => {
      d.get("pc1")!.arp[0]!.mac = "00:00:5e:00:53:99"; // pc1 помнит для 10.0.1.2 старый MAC
    }, { ...s, actions: [ping("pc2", "10.0.1.1")] });
    const learned = ev.find((e) => e.device === "pc1" && e.reason.code === "ARP_REQUEST_FOR_ME")!;
    expect(learned.tableChanges).toEqual([{ table: "arp", op: "update", row: { ip: "10.0.1.2", mac: "0a:00:00:01:00:01", iface: "eth0" } }]);
    expect(ev.at(-1)!.reason).toEqual({ code: "PING_DONE", params: { sent: 1, received: 1 } });
  });

  it("хост переехал на другой порт: SW_MAC_LEARNED с op update", () => {
    const ev = runWith((d) => {
      d.get("sw1")!.mac.push({ vlan: 1, mac: d.get("pc1")!.ifaces[0]!.mac, port: "Gi0/3" });
    });
    const learned = ev.find((e) => e.reason.code === "SW_MAC_LEARNED")!;
    expect(learned.tableChanges).toEqual([{ table: "mac", op: "update", row: { vlan: 1, mac: "0a:00:00:00:00:01", port: "Gi0/1" } }]);
  });
});

// ---------- входные данные и лимиты ----------

describe("simulate: проверка входных данных и лимит событий", () => {
  const t1 = topo([["pc1", "host", ["eth0"]], ["r1", "router", ["Gi0/0"]]], [["pc1", "eth0", "r1", "Gi0/0"]]);
  const bad: [string, Topology, Scenario, RegExp][] = [
    ["неверный адрес", t1, { configs: { pc1: { ip: "10.0.1.300/24" } }, actions: [] }, /неверный адрес/],
    ["шлюз вне сети", t1, { configs: { pc1: { ip: "10.0.1.10/24", gw: "10.0.2.1" } }, actions: [] }, /не в сети/],
    ["неизвестная команда CLI", t1, { configs: { r1: { cli: ["router ospf 1"] } }, actions: [] }, /router ospf/],
    ["нет устройства", t1, { configs: {}, actions: [ping("pc9", "10.0.1.1")] }, /pc9/],
    ["count 0", t1, { configs: {}, actions: [ping("pc1", "10.0.1.1", 0)] }, /count/],
    ["ping себе", t1, { configs: { pc1: { ip: "10.0.1.10/24" } }, actions: [ping("pc1", "10.0.1.10")] }, /собственный адрес/],
    ["повтор MAC", topo([["a", "host", [["eth0", "00:00:00:00:00:01"]]], ["b", "host", [["eth0", "00:00:00:00:00:01"]]]], []),
      { configs: {}, actions: [] }, /уже используется/],
    ["линк к несуществующему интерфейсу", topo([["a", "host", ["eth0"]]], [["a", "eth0", "a", "eth9"]]),
      { configs: {}, actions: [] }, /eth9/],
  ];
  for (const [name, t, s, msg] of bad) {
    it(`ошибка: ${name}`, () => {
      const r = simulate(t, s);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(msg);
    });
  }

  it("петля из коммутаторов без STP: широковещательный шторм упирается в maxEvents", () => {
    const t = topo(
      [["pc1", "host", ["eth0"]], ["sw1", "switch_l2", ["Gi0/1", "Gi0/2", "Gi0/3"]],
        ["sw2", "switch_l2", ["Gi0/1", "Gi0/2"]], ["sw3", "switch_l2", ["Gi0/1", "Gi0/2"]]],
      [["pc1", "eth0", "sw1", "Gi0/1"], ["sw1", "Gi0/2", "sw2", "Gi0/1"], ["sw2", "Gi0/2", "sw3", "Gi0/1"], ["sw3", "Gi0/2", "sw1", "Gi0/3"]],
    );
    const r = simulate(t, { configs: { pc1: { ip: "10.0.1.10/24" } }, actions: [ping("pc1", "10.0.1.99")] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/лимит событий \(5000\)/);
  });

  it("maxEvents меньше трассы — ошибка, а не обрезанная трасса", () => {
    const r = simulate(base.topology, base.scenario, { maxEvents: 10 });
    expect(r.ok).toBe(false);
    expect(simulate(base.topology, base.scenario, { maxEvents: 30 }).ok).toBe(true);
    expect(simulate(base.topology, base.scenario, { maxEvents: 0 }).ok).toBe(false);
  });

  it("производительность: цепочка из 6 маршрутизаторов, 20 эхо-запросов", () => {
    const n = 6;
    const devs: DevSpec[] = [["pc1", "host", ["eth0"]], ["pc2", "host", ["eth0"]]];
    const links: [string, string, string, string][] = [];
    const configs: Scenario["configs"] = { pc1: { ip: "10.0.0.10/24", gw: "10.0.0.1" }, pc2: { ip: `10.0.${n}.10/24`, gw: `10.0.${n}.1` } };
    for (let i = 1; i <= n; i++) {
      devs.push([`r${i}`, "router", ["Gi0/0", "Gi0/1"]]);
      links.push(i === 1 ? ["pc1", "eth0", "r1", "Gi0/0"] : [`r${i - 1}`, "Gi0/1", `r${i}`, "Gi0/0"]);
      configs[`r${i}`] = { cli: [
        "interface Gi0/0", `ip address 10.0.${i - 1}.${i === 1 ? 1 : 2} 255.255.255.0`, "no shutdown",
        "interface Gi0/1", `ip address 10.0.${i}.1 255.255.255.0`, "no shutdown",
        ...(i < n ? [`ip route 10.0.${n}.0 255.255.255.0 10.0.${i}.2`] : []),
        ...(i > 1 ? [`ip route 10.0.0.0 255.255.255.0 10.0.${i - 1}.1`] : []),
      ] };
    }
    links.push([`r${n}`, "Gi0/1", "pc2", "eth0"]);
    const started = Date.now();
    const sim = run(topo(devs, links), { configs, actions: [ping("pc1", `10.0.${n}.10`, 20)] });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(withCode(sim, "PING_DONE")[0]!.reason.params).toEqual({ sent: 20, received: 20 });
    expect(withCode(sim, "ICMP_ECHO_REPLY_RECEIVED")[0]!.reason.params.ttl).toBe(64 - n);
  });
});
