// Модель сети из топологии и стартовых конфигураций (6.1, 6.2 ТЗ) + проверка входных данных.

import type { ArpRow, DeviceType, MacRow, NetworkState, Result, RouteRow, Scenario, Topology } from "../types";
import { parseMac } from "../codecs/bytes";
import { inPrefix, ipToNum, maskToPrefix, networkOf, parseCidr } from "./addr";

export type Role = "host" | "switch" | "router";

export interface IfaceModel {
  id: string;
  mac: string;
  ip?: string;
  len?: number;
  up: boolean;
  peer?: { device: string; iface: string };
}

export interface DeviceModel {
  id: string;
  name: string;
  type: DeviceType;
  role: Role;
  ifaces: IfaceModel[];
  routes: RouteRow[];
  arp: ArpRow[];
  mac: MacRow[];
}

export interface NetModel {
  devices: Map<string, DeviceModel>;
}

const ROLE: Record<DeviceType, Role> = {
  host: "host",
  server: "host",
  cloud: "host",
  switch_l2: "switch",
  switch_l3: "switch", // L3-функции коммутатора — этап 2; пока работает как L2
  router: "router",
};

const hex2 = (n: number) => (n & 0xff).toString(16).padStart(2, "0");

/** MAC для интерфейса без явного MAC: локально администрируемый, уникальный по позиции. */
function generatedMac(deviceIndex: number, ifaceIndex: number): string {
  return `0a:00:${hex2(deviceIndex >> 8)}:${hex2(deviceIndex)}:${hex2(ifaceIndex)}:01`;
}

/** "GigabitEthernet0/1" → "Gi0/1"; сравнение без учёта регистра. */
function findIface(dev: DeviceModel, name: string): IfaceModel | undefined {
  const norm = (s: string) =>
    s.toLowerCase().replace(/^gigabitethernet/, "gi").replace(/^fastethernet/, "fa").replace(/^ethernet/, "eth");
  return dev.ifaces.find((i) => norm(i.id) === norm(name));
}

const STAGE0_CLI = "interface, ip address, no ip address, shutdown, no shutdown, description, ip route, hostname, exit, end";

function applyCli(dev: DeviceModel, lines: string[], errors: string[]): { route: string; mask: string; nh: string }[] {
  const statics: { route: string; mask: string; nh: string }[] = [];
  let current: IfaceModel | undefined;
  lines.forEach((raw, n) => {
    const line = raw.trim().replace(/\s+/g, " ");
    const where = `${dev.id}, строка ${n + 1} «${raw.trim()}»`;
    if (line === "" || line.startsWith("!")) return;
    let m: RegExpExecArray | null;
    if ((m = /^interface (\S+)$/i.exec(line))) {
      current = findIface(dev, m[1]!);
      if (!current) errors.push(`${where}: нет интерфейса ${m[1]}`);
      return;
    }
    if (/^(exit|end)$/i.test(line)) {
      current = undefined;
      return;
    }
    if (/^hostname \S+$/i.test(line)) return;
    if ((m = /^ip route (\S+) (\S+) (\S+)$/i.exec(line))) {
      statics.push({ route: m[1]!, mask: m[2]!, nh: m[3]! });
      return;
    }
    if (/^description\b/i.test(line)) return;
    if (!current) {
      errors.push(`${where}: команда интерфейса вне «interface …» или не поддерживается (этап 0: ${STAGE0_CLI})`);
      return;
    }
    if ((m = /^ip address (\S+) (\S+)$/i.exec(line))) {
      const len = maskToPrefix(m[2]!);
      if (ipToNum(m[1]!) === null || len === null) errors.push(`${where}: неверный адрес или маска`);
      else {
        current.ip = m[1]!;
        current.len = len;
      }
    } else if (/^no ip address$/i.test(line)) {
      delete current.ip;
      delete current.len;
    } else if (/^no shutdown$/i.test(line)) current.up = true;
    else if (/^shutdown$/i.test(line)) current.up = false;
    else errors.push(`${where}: команда не поддерживается на этапе 0 (${STAGE0_CLI})`);
  });
  return statics;
}

function connectedRoutes(dev: DeviceModel): RouteRow[] {
  const out: RouteRow[] = [];
  for (const i of dev.ifaces) {
    if (!i.ip || i.len === undefined || !i.up) continue;
    out.push({ prefix: networkOf(i.ip, i.len), iface: i.id, source: "C", ad: 0, metric: 0 });
    if (dev.role === "router") out.push({ prefix: `${i.ip}/32`, iface: i.id, source: "L", ad: 0, metric: 0 });
  }
  return out;
}

export function buildModel(topology: Topology, scenario: Scenario): Result<NetModel> {
  const errors: string[] = [];
  const devices = new Map<string, DeviceModel>();
  const macs = new Set<string>();

  topology.devices.forEach((d, di) => {
    if (devices.has(d.id)) errors.push(`устройство ${d.id} описано дважды`);
    const role = ROLE[d.type];
    if (!role) errors.push(`${d.id}: неизвестный тип устройства ${d.type}`);
    const ifaces = d.ifaces.map((i, ii): IfaceModel => {
      const mac = (i.mac ?? generatedMac(di, ii)).toLowerCase();
      if (!parseMac(mac)) errors.push(`${d.id}/${i.id}: неверный MAC ${i.mac}`);
      if (role !== "switch") {
        if (macs.has(mac)) errors.push(`${d.id}/${i.id}: MAC ${mac} уже используется`);
        macs.add(mac);
      }
      // Интерфейсы маршрутизатора выключены, пока нет «no shutdown» (как в IOS).
      return { id: i.id, mac, up: role !== "router" };
    });
    if (new Set(ifaces.map((i) => i.id)).size !== ifaces.length) errors.push(`${d.id}: повторяющиеся имена интерфейсов`);
    devices.set(d.id, { id: d.id, name: d.name, type: d.type, role: role ?? "host", ifaces, routes: [], arp: [], mac: [] });
  });

  for (const l of topology.links) {
    const ends = [l.a, l.b].map(([dev, iface]) => {
      const i = devices.get(dev)?.ifaces.find((x) => x.id === iface);
      if (!i) errors.push(`линк ${l.a.join("/")} — ${l.b.join("/")}: нет интерфейса ${dev}/${iface}`);
      else if (i.peer) errors.push(`интерфейс ${dev}/${iface} подключён к двум линкам`);
      return i;
    });
    if (ends[0] && ends[1] && !ends[0].peer && !ends[1].peer) {
      ends[0].peer = { device: l.b[0], iface: l.b[1] };
      ends[1].peer = { device: l.a[0], iface: l.a[1] };
    }
  }

  for (const [id, cfg] of Object.entries(scenario.configs)) {
    const dev = devices.get(id);
    if (!dev) {
      errors.push(`конфигурация для несуществующего устройства ${id}`);
      continue;
    }
    if ("ip" in cfg) {
      const cidr = parseCidr(cfg.ip);
      const iface = dev.ifaces[0];
      if (!cidr) errors.push(`${id}: неверный адрес ${cfg.ip} (ожидается вид 10.0.1.10/24)`);
      else if (!iface) errors.push(`${id}: нет интерфейсов`);
      else {
        iface.ip = cidr.ip;
        iface.len = cidr.len;
        dev.routes = connectedRoutes(dev);
        if (cfg.gw !== undefined) {
          if (ipToNum(cfg.gw) === null) errors.push(`${id}: неверный шлюз ${cfg.gw}`);
          else if (!inPrefix(cfg.gw, networkOf(cidr.ip, cidr.len))) errors.push(`${id}: шлюз ${cfg.gw} не в сети ${networkOf(cidr.ip, cidr.len)}`);
          else dev.routes.push({ prefix: "0.0.0.0/0", nextHop: cfg.gw, iface: iface.id, source: "S", ad: 1, metric: 0 });
        }
      }
    } else {
      if (dev.role !== "router") {
        errors.push(`${id}: CLI-конфигурация на этапе 0 поддерживается только для маршрутизаторов`);
        continue;
      }
      const statics = applyCli(dev, cfg.cli, errors);
      dev.routes = connectedRoutes(dev);
      for (const s of statics) {
        const len = maskToPrefix(s.mask);
        if (ipToNum(s.route) === null || len === null || ipToNum(s.nh) === null) {
          errors.push(`${id}: неверный маршрут ip route ${s.route} ${s.mask} ${s.nh}`);
          continue;
        }
        // Как в IOS: статический маршрут ставится, только если next hop достижим через подключённую сеть.
        const via = dev.routes.find((r) => r.source === "C" && inPrefix(s.nh, r.prefix));
        if (via) dev.routes.push({ prefix: networkOf(s.route, len), nextHop: s.nh, iface: via.iface, source: "S", ad: 1, metric: 0 });
      }
    }
  }

  for (const a of scenario.actions) {
    const dev = devices.get(a.device);
    if (!dev) errors.push(`действие для несуществующего устройства ${a.device}`);
    else if (dev.role === "switch") errors.push(`${a.device}: коммутатор L2 не может отправлять ping`);
    if (a.do !== "ping") errors.push(`неизвестное действие ${String(a.do)}`);
    else if (ipToNum(a.args.dst) === null) errors.push(`ping: неверный адрес ${a.args.dst}`);
    else if (dev?.ifaces.some((i) => i.ip === a.args.dst)) errors.push(`${a.device}: ping на собственный адрес ${a.args.dst} на этапе 0 не поддерживается (нет loopback)`);
    if (!Number.isInteger(a.at) || a.at < 0) errors.push(`действие ${a.device}: время at должно быть целым ≥ 0`);
    const count = a.args.count ?? 1;
    if (!Number.isInteger(count) || count < 1 || count > 20) errors.push(`ping: count от 1 до 20`);
  }

  if (errors.length > 0) return { ok: false, error: errors.join("; ") };
  return { ok: true, value: { devices } };
}

/** Начальное состояние таблиц — для Simulation.stateAt(-1). */
export function initialState(model: NetModel): NetworkState {
  const devices: NetworkState["devices"] = {};
  const out: Record<string, NetworkState["devices"][string]> = devices;
  for (const d of model.devices.values()) {
    if (d.role === "switch") out[d.id] = { mac: [...d.mac] };
    else out[d.id] = { arp: [...d.arp], routes: [...d.routes] };
  }
  return { devices };
}
