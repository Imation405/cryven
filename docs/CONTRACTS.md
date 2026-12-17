# Контракты между потоками

Владелец — поток A (см. `docs/SPLIT.md`, раздел 4). Поток B использует только то, что описано здесь.
Статус: **v0**. Реализовано: типы, сериализация трассы, `simulationFromTrace`, фикстура (A0.2); кодеки и `decodeFrame` (A0.3). Ещё нет: `simulate` (A0.4–A0.6) — сигнатура ниже окончательная для этапа 0.

## 1. netsim v0 (этап 0)

Пакет: `packages/netsim`, импорт `@cryven/netsim`. Только TypeScript, без runtime-зависимостей.

Подход этапа 0: сценарий **просчитывается целиком заранее** (до 5 000 событий), UI только листает готовую трассу. Поэтому шаг назад, перемотка и скорость — забота UI, а не ядра.

```ts
type Result<T> = { ok: true; value: T } | { ok: false; error: string };

// Topology — формат 6.1 ТЗ; Scenario — формат 6.2 ТЗ. Типы экспортируются из пакета.

function simulate(
  topology: Topology,
  scenario: Scenario,
  opts?: { seed?: number; maxEvents?: number },
): Result<Simulation>;

interface Simulation {
  readonly topology: Topology;
  readonly events: readonly TraceEvent[];
  /** Состояние таблиц после события seq; seq = -1 — начальное состояние. */
  stateAt(seq: number): NetworkState;
}

interface TraceEvent {
  seq: number;                 // 0..N-1
  tUs: number;                 // время симуляции, микросекунды
  device: string;              // id устройства из топологии
  iface?: string;              // id интерфейса; нет у internal
  dir: "in" | "out" | "drop" | "internal";
  kind: "frame" | "decision" | "action"; // кадр | решение без кадра | действие сценария
  bytes?: Uint8Array;          // кадр целиком, для kind = "frame": Ethernet II без FCS и без дополнения до 60 байт
  txId?: number;               // одна передача по линку: общий у пары out → in (для анимации)
  reason: Reason;
  tableChanges?: TableChange[];
}

interface Reason {
  code: string;                // "ARP_CACHE_MISS", "SW_FLOOD_UNKNOWN_DST", ...
  params: Record<string, string | number | string[]>;
}

type TableChange =
  | { table: "mac";   op: "add" | "del" | "update"; row: MacRow }
  | { table: "arp";   op: "add" | "del" | "update"; row: ArpRow }
  | { table: "route"; op: "add" | "del" | "update"; row: RouteRow };

interface MacRow   { vlan: number; mac: string; port: string }
interface ArpRow   { ip: string; mac: string; iface: string }
interface RouteRow { prefix: string; nextHop?: string; iface: string; source: "C" | "L" | "S"; ad: number; metric: number }

interface NetworkState {
  devices: Record<string, { mac?: MacRow[]; arp?: ArpRow[]; routes?: RouteRow[] }>;
}

/** Разбор кадра по слоям — для инспектора. */
function decodeFrame(bytes: Uint8Array): Result<DecodedFrame>;

interface DecodedFrame { layers: Layer[] }
interface Layer {
  protocol: "ethernet" | "arp" | "ipv4" | "icmp" | "data" | "padding";
  offset: number;              // байт от начала кадра
  length: number;              // байт: заголовок; у data/padding — все их байты
  fields: FieldInfo[];         // в порядке следования
  checksumOk?: boolean;        // нет — суммы нет или проверить нельзя (неполное сообщение)
  error?: string;              // почему дальше не разобрано (обрезано, фрагмент, неподдерживаемое)
  embedded?: boolean;          // копия исходного пакета внутри ICMP-ошибки
}
interface FieldInfo {
  path: string;                // "ipv4.ttl", "ipv4.flags.df"
  offsetBits: number;          // от начала заголовка этого слоя
  lengthBits: number;
  value: string | number | boolean;
  display: string;             // "64", "Don't fragment: set"
  descKey: string;             // ключ i18n «зачем это поле»
}

/** Сериализация трассы: JSON по формату 6.3 ТЗ (snake_case: t_us, tx_id, table_changes, next_hop; байты — hex). */
function traceToJson(events: readonly TraceEvent[]): string;
function traceFromJson(json: string): Result<TraceEvent[]>;
function parseTrace(data: unknown): Result<TraceEvent[]>;          // уже распарсенный JSON
function parseNetworkState(data: unknown): Result<NetworkState>;   // {"devices": {...}}

/** Simulation из готовой трассы: фикстура, золотая трасса. stateAt — накопление tableChanges. */
function simulationFromTrace(topology: Topology, initial: NetworkState, events: readonly TraceEvent[]): Simulation;
```

MAC в трассе и таблицах — канонический вид `00:50:79:66:68:01` (не `0050.7966.6801`, как в примере 6.3 ТЗ). `table_changes` применяются по ключу: MAC — (vlan, mac), ARP — ip, маршрут — (prefix, source).

Абсолютная позиция поля в hex-панели: `layer.offset * 8 + field.offsetBits`.

Гарантии `decodeFrame`: `ok: false` только если кадр короче 14 байт (нет даже Ethernet); всё, что дальше не разобрать, становится слоем `data` с `error`. Слои идут подряд без пропусков и вместе покрывают весь кадр. Дополнение Ethernet до 60 байт — слой `padding`. ICMP-ошибки (Time Exceeded, Destination Unreachable) разбираются вглубь: исходный IPv4 + ICMP внутри помечены `embedded: true`. `display` — технические подписи на английском, как в Wireshark (`"0x0800 (IPv4)"`, `"Don't fragment: set"`); русское объяснение поля — `NETSIM_I18N_RU[field.descKey]`.

Кодеки отдельных протоколов (для ядра и тестов; приложению обычно хватает `decodeFrame`): `encodeEthernet/decodeEthernet`, `encodeArp/decodeArp`, `encodeIpv4/decodeIpv4`, `encodeIcmp/decodeIcmp`. `encode(fields, payload)` возвращает `Uint8Array | null` (null — недопустимые поля); если не задать `checksum`, `ihl`, `totalLength`, они вычисляются.

### Тексты

- `NETSIM_I18N_RU` (файл `packages/netsim/src/i18n/ru.json`) — ключи `reason.<CODE>` (шаблон, параметры по имени: `{ip}`, `{vlan}`; массив — перечислить через запятую) и `field.<path>` (описание поля, появятся с A0.3). Тексты интерфейса приложения — у B, в `apps/mobile`.
- Список кодов причин этапа 0 — `REASON_CODES`; тест гарантирует, что у каждого кода есть текст и все его параметры передаются.

### Фикстура

```ts
import { fixtures } from "@cryven/netsim";
const fx = fixtures.pingViaRouter();       // Result<{ topology, scenario, simulation }>
```
Данные — `packages/netsim/src/fixtures/ping-via-router/`: `topology.json`, `scenario.json`, `initial-state.json`, `trace.json` (формат 6.3). Сеть: PC1 — SW1 — R1 — PC2, один ping из 10.0.1.0/24 в 10.0.2.0/24: ARP к шлюзу, эхо-запрос, ARP маршрутизатора к PC2, пересылка с TTL−1, ответ; 29 событий. Байты настоящие (контрольные суммы верны, проверено тестом). Задержки условные: линк 100 мкс, обработка 10 мкс.

После A0.6 `trace.json` заменяется золотой трассой настоящей симуляции **без изменения формата**; значения (время, порядок мелких событий) могут измениться — не завязывайся на конкретные seq.

## 2. REST API (этап 1+)

- Описание — `docs/api/openapi.json`, генерируется из FastAPI и коммитится потоком A при каждом изменении API.
- B генерирует из него клиент (инструмент — на выбор B).
- Ошибки: `{"error": {"code": "...", "message": "..."}}`, коды HTTP — по смыслу.
- Аутентификация: `Authorization: Bearer <access>`, короткий access + refresh (`/auth/refresh`).

## 3. Контент (этап 1+)

`packages/content-schema` — типы и функции валидации форматов 6.4 (лаба), 6.5 (урок), вопросов и карточек. Появится до начала работ B над экранами уроков.

## Журнал изменений

| Версия | Дата | Что |
|---|---|---|
| v0 | 2026-12-17 | Черновик: netsim API этапа 0, правила REST и контента |
| v0 | 2026-12-17 | A0.3: `decodeFrame` и кодеки; `Layer` — добавлены `data`, `padding`, `error`, `embedded` (только добавления) |
| v0 | 2026-12-17 | Реализация A0.2: `kind` = frame/decision/action (вместо frame/table/timer), `simulationFromTrace`, `parseTrace`, `parseNetworkState`, `NETSIM_I18N_RU`, `fixtures.pingViaRouter()`; кадры без FCS и дополнения |
