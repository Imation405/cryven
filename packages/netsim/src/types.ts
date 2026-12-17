// Публичные типы netsim — контракт v0 (docs/CONTRACTS.md).
// Менять только вместе с CONTRACTS.md: на эти типы опирается поток B.

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

// ---------- Топология (формат 6.1 ТЗ, ключи как в JSON контента) ----------

export type DeviceType =
  | "host"
  | "switch_l2"
  | "switch_l3"
  | "router"
  | "server"
  | "cloud";

export interface TopologyIface {
  id: string; // "eth0", "Gi0/1"
  mac?: string; // канонический вид 00:50:79:66:68:01
}

export interface TopologyDevice {
  id: string;
  type: DeviceType;
  name: string;
  pos: [number, number]; // координаты на схеме
  ifaces: TopologyIface[];
}

export interface TopologyLink {
  a: [string, string]; // [deviceId, ifaceId]
  b: [string, string];
}

export interface Topology {
  devices: TopologyDevice[];
  links: TopologyLink[];
}

// ---------- Сценарий (формат 6.2 ТЗ) ----------

export interface HostConfig {
  ip: string; // "10.0.1.10/24"
  gw?: string;
}

export interface CliConfig {
  cli: string[];
}

export interface ScenarioAction {
  at: number; // мкс от начала
  device: string;
  do: "ping";
  args: { dst: string; count?: number };
}

export interface Scenario {
  topology_id?: number;
  configs: Record<string, HostConfig | CliConfig>;
  actions: ScenarioAction[];
  focus?: string[];
  narration?: { on_reason: string; text_key: string }[];
}

// ---------- Трасса ----------

export type EventDir = "in" | "out" | "drop" | "internal";

/**
 * frame    — кадр принят/отправлен/отброшен на интерфейсе (есть bytes);
 * decision — внутреннее решение устройства без кадра (промах ARP, выбор маршрута);
 * action   — действие сценария (старт/итог ping).
 */
export type EventKind = "frame" | "decision" | "action";

export type ReasonParam = string | number | string[];

export interface Reason {
  code: string; // см. REASON_CODES
  params: Record<string, ReasonParam>;
}

export interface MacRow {
  vlan: number;
  mac: string;
  port: string;
}

export interface ArpRow {
  ip: string;
  mac: string;
  iface: string;
}

/** C — подключённая сеть, L — локальный адрес, S — статический маршрут. */
export type RouteSource = "C" | "L" | "S";

export interface RouteRow {
  prefix: string; // "10.0.1.0/24"
  nextHop?: string;
  iface: string;
  source: RouteSource;
  ad: number;
  metric: number;
}

export type TableOp = "add" | "del" | "update";

export type TableChange =
  | { table: "mac"; op: TableOp; row: MacRow }
  | { table: "arp"; op: TableOp; row: ArpRow }
  | { table: "route"; op: TableOp; row: RouteRow };

export interface TraceEvent {
  seq: number; // 0..N-1
  tUs: number; // время симуляции, мкс
  device: string;
  iface?: string;
  dir: EventDir;
  kind: EventKind;
  /** Кадр целиком, Ethernet II без FCS и без дополнения до 60 байт. */
  bytes?: Uint8Array;
  /** Одна передача по линку: общий у пары out → in. */
  txId?: number;
  reason: Reason;
  tableChanges?: TableChange[];
}

export interface DeviceState {
  readonly mac?: readonly MacRow[];
  readonly arp?: readonly ArpRow[];
  readonly routes?: readonly RouteRow[];
}

export interface NetworkState {
  readonly devices: Readonly<Record<string, DeviceState>>;
}

export interface Simulation {
  readonly topology: Topology;
  readonly events: readonly TraceEvent[];
  /** Состояние таблиц после события seq; seq = -1 — начальное состояние. */
  stateAt(seq: number): NetworkState;
}

// ---------- Разбор пакетов (инспектор) ----------

export interface FieldInfo {
  path: string; // "ipv4.ttl", "ipv4.flags.df"
  offsetBits: number; // от начала заголовка этого слоя
  lengthBits: number;
  value: string | number | boolean;
  display: string; // "64", "0x0800 (IPv4)"
  descKey: string; // ключ i18n «зачем это поле»: field.<path>
}

export type LayerProtocol = "ethernet" | "arp" | "ipv4" | "icmp" | "data" | "padding";

export interface Layer {
  protocol: LayerProtocol;
  offset: number; // байт от начала кадра
  length: number; // байт, занимаемых слоем (для data/padding — все байты)
  fields: FieldInfo[];
  checksumOk?: boolean;
  /** Почему слой не разобран дальше (обрезан, неподдерживаемый формат) — для data. */
  error?: string;
  /** Слой внутри ICMP-ошибки (копия исходного пакета). */
  embedded?: boolean;
}

export interface DecodedFrame {
  layers: Layer[];
}
