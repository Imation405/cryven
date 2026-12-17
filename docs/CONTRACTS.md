# Контракты между потоками

Владелец — поток A (см. `docs/SPLIT.md`, раздел 4). Поток B использует только то, что описано здесь.
Статус: **v0 — черновик**, станет действующим после PR с реализацией типов и фикстурой.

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
  kind: "frame" | "table" | "timer";
  bytes?: Uint8Array;          // кадр целиком, для kind = "frame"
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
  protocol: "ethernet" | "arp" | "ipv4" | "icmp";
  offset: number;              // байт от начала кадра
  length: number;              // длина заголовка, байт
  fields: FieldInfo[];         // в порядке следования
  checksumOk?: boolean;
}
interface FieldInfo {
  path: string;                // "ipv4.ttl", "ipv4.flags.df"
  offsetBits: number;          // от начала заголовка этого слоя
  lengthBits: number;
  value: string | number | boolean;
  display: string;             // "64", "Don't fragment: set"
  descKey: string;             // ключ i18n «зачем это поле»
}

/** Сериализация трассы: JSON по формату 6.3 ТЗ (snake_case, байты — hex). */
function traceToJson(events: readonly TraceEvent[]): string;
function traceFromJson(json: string): Result<TraceEvent[]>;
```

Абсолютная позиция поля в hex-панели: `layer.offset * 8 + field.offsetBits`.

### Тексты

- `packages/netsim/i18n/ru.json` — ключи `reason.<CODE>` (шаблон с параметрами `{vlan}`, `{out}`) и `field.<path>` (описание поля). Тексты интерфейса приложения — у B, в `apps/mobile`.
- Список кодов причин этапа 0 — экспорт `REASON_CODES` из пакета.

### Фикстура

`packages/netsim/fixtures/ping-via-router/` — `topology.json`, `scenario.json`, `trace.json` (формат 6.3). Сначала собирается вручную, потом заменяется золотой трассой из настоящей симуляции **без изменения формата**.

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
