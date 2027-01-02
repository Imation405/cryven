# Контракты между потоками

Владелец — поток A (см. `docs/SPLIT.md`, раздел 4). Поток B использует только то, что описано здесь.
Статус: **v0**, этап 0 ядра реализован полностью: типы, сериализация трассы, `simulationFromTrace`, фикстура (A0.2); кодеки и `decodeFrame` (A0.3); `simulate` (A0.4–A0.6).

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
  txId?: number;               // одна передача по линку: общий у пары out → in или out → drop (для анимации)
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
function networkStateToJson(state: NetworkState): string;          // обратно, формат initial-state.json

/** Simulation из готовой трассы: фикстура, золотая трасса. stateAt — накопление tableChanges. */
function simulationFromTrace(topology: Topology, initial: NetworkState, events: readonly TraceEvent[]): Simulation;
```

### Что делает `simulate` на этапе 0

- **Устройства:** `host`/`server`/`cloud` — конечный узел; `switch_l2` (и пока `switch_l3`) — коммутатор L2 с обучением, один VLAN 1; `router` — маршрутизатор. Конфигурация хоста — `{ip, gw?}`, маршрутизатора — `{cli: [...]}` с командами `interface`, `ip address`, `no ip address`, `shutdown`, `no shutdown`, `description`, `ip route`, `hostname`, `exit`, `end`. Интерфейсы маршрутизатора выключены, пока нет `no shutdown` (как в IOS). Действие сценария — только `ping` (`count` 1–20).
- **Ошибки входных данных** (неверный адрес, шлюз вне сети, неизвестная команда, ping на собственный адрес и т. п.) — `ok: false` со списком причин по-русски, трассы нет.
- **`maxEvents`** (по умолчанию 5000): если трасса длиннее, это `ok: false` («превышен лимит событий»), а не обрезанная трасса. Так ловятся петли без STP.
- **Детерминизм:** одинаковые входные данные дают побайтно одинаковую трассу; `seed` зарезервирован, на этапе 0 случайности нет.
- **Время** (`TIMING`, мкс): передача по линку 100, обработка на устройстве 10, повтор ARP раз в 1 000 000 (3 попытки), интервал ping 1 000 000, ожидание ответа 2 000 000. Время в трассе не убывает.
- **Кадры:** ARP совпадают побайтно с захваченными у ядра Linux (тест). Эхо-запрос: 32 байта данных `00..1f`, TTL 64, без DF; IP identification — счётчик устройства с 1; ICMP id — номер запуска ping на устройстве.
- **Передачи:** у каждого `out` с `txId` ровно одно парное событие на другом конце линка через 100 мкс: `in` (принят) или `drop` (отброшен при приёме: не мой MAC, TTL истёк, нет маршрута, коммутатор отфильтровал). Кадр, не ушедший в линк (интерфейс выключен, линка нет), — одно событие `drop` с `LINK_DOWN` **без** `txId`.
- **Решения** (`kind: "decision"`, `dir: "internal"`): выбор маршрута у хоста (`ROUTE_LOCAL_SUBNET`/`ROUTE_VIA_GATEWAY`/`RT_NO_ROUTE`), `ARP_CACHE_MISS`, `ARP_NO_REPLY`, `PING_TIMEOUT`. Действия (`kind: "action"`): `PING_START`, `PING_DONE`.
- **RTT** в `ICMP_ECHO_REPLY_RECEIVED` считается от момента, когда ping поставил запрос в очередь, — первый ответ включает ожидание ARP (как в Linux).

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
Данные — `packages/netsim/src/fixtures/ping-via-router/`: `topology.json`, `scenario.json`, `initial-state.json`, `trace.json` (формат 6.3). Сеть: PC1 — SW1 — R1 — PC2, один ping из 10.0.1.0/24 в 10.0.2.0/24: ARP к шлюзу, эхо-запрос, ARP маршрутизатора к PC2, пересылка с TTL−1, ответ; 30 событий.

С A0.6 `trace.json` и `initial-state.json` — **золотая трасса**: их выдаёт `simulate(topology, scenario)` (тест `packages/netsim/test/golden.test.ts` сверяет побайтно). Фикстура и `simulate` на её входных данных дают одно и то же. При изменении поведения ядра золотая трасса обновляется в том же PR — не завязывайся на конкретные seq и время.

## 2. REST API (этап 1+)

Версия контракта — `1.0.0-draft.1` (поле `info.version`). Пока стоит `draft`, A может менять API без обратной
совместимости, но каждое изменение — в журнале ниже.

- Описание — `docs/api/openapi.json`: генерируется из моделей FastAPI (`services/api/app/schemas/`) и коммитится
  потоком A в том же PR, что меняет API; тест не даёт закоммитить устаревший файл.
- B генерирует из него клиент (инструмент — на выбор B). Примеры запросов и ответов — `docs/api/examples/*.json`,
  все проходят схему; контент в них взят из `content/` — для моков до реализации методов.
- Все пути начинаются с `/v1`. JSON, UTF-8; время — ISO 8601 с часовым поясом (сервер отдаёт UTC).
- Ошибки: `{"error": {"code": "...", "message": "...", "details": {...}}}`, `details` — не всегда; коды HTTP — по смыслу.
  `message` — для разработчика, пользователю показывать текст по `code`. Ошибка проверки запроса — 422,
  `code: "validation_error"`, `details.errors` — список `{loc, msg, type}`.
  Сбой на сервере — 500 `internal_error` в том же формате: запрос повторить позже, неотправленные события оставить
  в очереди.
- Аутентификация: `Authorization: Bearer <access>`. Токены непрозрачные (`cva_…` — access, 15 минут;
  `cvr_…` — refresh, 180 дней, одноразовый). Разбирать их на клиенте нельзя — только хранить и отправлять.
  - Токен есть и у гостя (`POST /v1/auth/guest`). У гостя нет пароля: потерял refresh — аккаунт не восстановить.
  - Регистрация или вход с токеном гостя: новый способ входа привязывается к гостю (тот же `id`), а если аккаунт
    уже есть — вход в него и перенос прогресса гостя (`merged_guest: true`). Сессия гостя закрывается.
  - 401: `unauthorized` (нет токена или недействителен), `token_expired` (обновить через `/v1/auth/refresh` и
    повторить запрос), `invalid_credentials`, `invalid_refresh` и `refresh_reused` (войти заново), `invalid_code` и
    `code_expired` (вход по SMS), `invalid_id_token` (Apple/Google; причина — в `message`).
  - Вход по телефону: `POST /v1/auth/phone/otp` (202) отправляет SMS с 6-значным кодом, `POST /v1/auth/phone/verify`
    проверяет код и входит; аккаунта с номером нет — он создаётся. Код живёт 5 минут, одноразовый, новый отменяет
    прежний. Лимиты на номер: следующий код — через `retry_after_s` из ответа (60 с), не больше 5 SMS в час
    (429 `otp_too_soon`, `otp_send_limit`); 5 неверных вводов гасят код (401 `invalid_code` с
    `details.attempts_left`, на пятом — 429 `too_many_attempts`). У всех 429 входа — `details.retry_after_s` и заголовок
    `Retry-After`: через сколько можно запросить код. 503 `sms_unavailable` — SMS не отправить, лимит не тратится.
  - Лимиты входа (A1.14). По IP (IPv6 — по /64, за одним адресом бывает много людей — CGNAT, учебные центры):
    гость — 60 в час, регистрация по e-mail — 30 в час, вход по e-mail, проверка SMS-кода и Apple/Google — по 60
    за 15 минут, запрос SMS-кода — 20 в час; превышение — 429 `rate_limited`. Неверные пароли — 10 за 15 минут на
    e-mail, потом вход по нему закрыт до конца окна (429 `too_many_failed_logins`, пароль не проверяется). Общий
    лимит SMS сервера исчерпан — 503 `sms_unavailable` с `Retry-After`. У всех 429 — `details.retry_after_s`
    и `Retry-After`: повторить не раньше. Числа могут меняться без новой версии контракта — клиент опирается на коды.
  - Вход через Apple и Google: `POST /v1/auth/oauth/{apple|google}` с ID-токеном, полученным на устройстве.
    Сервер проверяет подпись по ключам провайдера, `iss`, `aud` (client id приложения), срок и `nonce`.
    `nonce` — случайная строка, созданная приложением: провайдеру передаётся её SHA-256 в hex (для Apple в
    `signInAsync({ nonce })` — именно хеш), серверу — исходная строка. Имя: Apple отдаёт его приложению только при
    первом входе — прислать в `display_name`; у Google имя берётся из токена.
    E-mail из токена не сохраняется и аккаунты по нему не связываются: вход через Google с адресом, который уже
    зарегистрирован по e-mail, создаёт отдельный аккаунт (связывание способов входа — отдельной задачей).
    503 `oauth_unavailable` — вход через этого провайдера не настроен на сервере или его ключи недоступны.
  - Обновление — один запрос за раз. Повтор старого refresh в течение 2 минут (ответ потерялся) снова даёт новую
    пару; позже — сессия отзывается как украденная.
  - Все методы, кроме `/v1/health` и `/v1/auth/*`, требуют токен.
- Методы, которые описаны, но ещё не реализованы, помечены `x-status: planned` и `x-task: A1.x` и отвечают 501
  (`code: "not_implemented"`). Когда задача сделана, пометка снимается.
- Контент в ответах — тот же JSON, что в `content/`: в схеме это объект с полем `x-ts-type`
  (например `@cryven/content-schema#Lesson`), тип берётся из пакета, а не из OpenAPI. Ссылки — по строковым id.
- Тексты контента — отдельно: `GET /v1/i18n/{locale}?since=<версия>` (с `since` — только изменения и `removed`).
- Все действия ученика (шаги урока, ответы, сценарии, тренажёры, оценки карточек) — события
  `POST /v1/sync/events`, и онлайн, и из офлайн-очереди. Отдельных методов «записать прогресс» нет.
  - `client_event_id` (UUID) создаётся на устройстве один раз; повтор того же id — `duplicates`, не ошибка.
  - Сервер применяет события по `client_ts`; состояние урока — последнее по времени события,
    завершённый урок обратно не «раззавершается»; XP считает только сервер.
  - Событие, которое никогда не будет принято (неизвестный тип, время в будущем > 5 мин, нет такого контента или
    версии), возвращается в `rejected` с кодом; пачка из-за него не отклоняется. Удалить из очереди:
    `accepted` + `duplicates` + `rejected`. Ошибка формы известного события — 422 на всю пачку (ошибка клиента).
  - Пачка — не больше 500 событий. Ответ содержит итоговый `progress`.
  - День события (серия, «XP за сегодня», дневные лимиты) — дата `client_ts` в часовом поясе пользователя
    (`timezone` в `/v1/me`); время без пояса — 422.
  - Вход гостя в существующий аккаунт переносит его журнал событий: прогресс, XP и серия пересчитываются так же,
    как при синхронизации (повторы по `client_event_id` не задваиваются).
- XP и серия (по образцу Lumo; считает только сервер):
  - урок завершён — 10 + балл мини-квиза / 10, один раз за урок; сценарий досмотрен — 5, один раз;
    верный ответ вне урока — 1, тренажёр — 1 за верную задачу, по 30 в день на каждый источник; карточки — с A1.7;
  - уровень L — от 25·L·(L−1) XP всего (0, 50, 150, 300…), `next_level_at` — порог следующего;
  - серия — подряд идущие дни с любым принятым событием; пока сегодня ничего не было, серия считается до вчера
    (`active_today: false` — повод для напоминания); каждые 7 дней серии дают заморозку (не больше 2);
    пропуск закрывается заморозками, только если их хватает на весь пропуск; замороженный день длину не увеличивает;
  - `objectives` (v1) — доля завершённых уроков с этим пунктом программы среди опубликованных.
- Карточки (FSRS-5, как в Lumo; формулы сверены с fsrs-rs v1.4.0):
  - оценки — события `card.review` (1 Снова, 2 Трудно, 3 Хорошо, 4 Легко); состояние карточки пересчитывается
    по всей её истории в порядке времени оценок, поэтому опоздавшая офлайн-оценка встаёт на своё место;
  - «Снова» — карточка возвращается через 10 минут в той же сессии; интервалы детерминированы (без «фаззинга»);
  - новые карточки открываются после завершения урока: из его блоков `cards` и карточки колоды с `lesson`;
    не больше 20 новых в день; `GET /v1/cards/due` — сначала просроченные, затем новые;
  - XP — только за карточку, которую пора повторять (или новую): 1 / 2 / 3 / 3.
- Ответы на вопросы проверяет клиент (`checkAnswer` из `@cryven/content-schema`) и присылает `correct` в событии
  `quiz.answer`; на этапе 1 вопросы приходят вместе с ответами (`/v1/content/bundle`). Пробный экзамен
  (этап 3) будет проверяться на сервере отдельным методом.

## 3. Контент — формат v1

Пакет: `packages/content-schema`, импорт `@cryven/content-schema`. Внешних зависимостей нет, внутри репозитория пакет зависит только от `@cryven/netsim` (проверка сценариев и разбор кадров). Полные типы — `src/types.ts`; пример данных — `content/` (трек `basics`, урок `arp-basics`, где есть все типы блоков и вопросов). Так же контент будет отдавать API (A1.4).

**Отличие от примера 6.5 в `TZ.md`:** ссылки между сущностями идут по строковым id (`"scenario": "ping-via-router"`, `"questions": ["arp-cache-entries"]`), а не по числовым id из БД (`scenario_id: 3`). Причина: контент живёт в git, а числовые id появляются только при импорте и меняются между базами.

```ts
interface Lesson { id; title_key; est_minutes; is_free?; status?; objectives: string[] /* "basics:2.1" */; blocks: Block[] }

type Block =
  | { type: "text"; md_key }                                   // Markdown
  | { type: "callout"; kind: "simple" | "exam" | "mistake"; md_key } // «Простыми словами» | «Для экзамена» | «Частая ошибка»
  | { type: "sim"; scenario; mode: "watch" | "guided"; autoplay?: boolean; show?: ("topology"|"ladder"|"inspector"|"tables"|"log")[] }
  | { type: "packet"; scenario; event_seq: number; highlight?: string[] }  // пути полей FieldInfo.path
  | { type: "ladder"; scenario; from_seq?: number; to_seq?: number }
  | { type: "quiz"; questions: string[] }                     // 1–5 id
  | { type: "trainer"; skill: TrainerSkill; difficulty: 1..5; count: 1..10 } // навыки T1
  | { type: "cards"; cards: string[] }
  | { type: "image"; src: "media/….svg"; alt_key; caption_key? };

type Question = (Single | Multi | Match | Order | Input) & {
  id; track; objective /* "basics:2.1" */; difficulty: 1..5; text_key; explanation_key; source; image?; status?
};
// single: options: Choice[], answer: { option }        multi: options, answer: { options: string[] }
// match:  left, right: Choice[], answer: { pairs: [l, r][] }   order: items, answer: { order: string[] }
// input:  answer: { kind: "text"|"number"|"ipv4"|"ipv4_cidr"|"mac"; accept: string[] }, placeholder_key?
interface Choice { id: string /* "a" */; text_key }

interface Track { id; title_key; description_key; vendor; is_free; status; objectives: { code /* "2.5.a" */; title_key; weight_pct? }[];
                  modules: { id; title_key; is_free; lessons: string[] }[] }
interface Deck  { id; title_key; track?; cards: { id; front_key; back_key; lesson? }[] }
interface Term  { id; term_key; definition_key; en_term; tags: string[]; lessons?: string[] }
interface ScenarioMeta { id; title_key; description_key?; protocols: ("ethernet"|"arp"|"ipv4"|"icmp")[]; kind: "watch"|"guided"; is_free; status? }
// сценарий = meta + Topology + Scenario (форматы netsim, раздел 1) + золотая трасса

/** Проверка ответа — использовать её, а не писать свою (SPLIT.md, раздел 4, п. 4). */
function checkAnswer(q: Question, answer: unknown): boolean;
// single: "a" · multi: ["a","b"] (порядок не важен) · match: [["1","a"], …] · order: ["b","c","d","a"] · input: строка
function normalizeInput(kind: InputKind, raw: string): string | null;
// mac: регистр и разделитель любые (02-00-…, 0200.0000.1001); ipv4_cidr: /24 или маска; number: «12,5» = 12.5; text: без учёта регистра и лишних пробелов
```

- **Тексты** — только ключи. Ключ ведёт в `GET /i18n/{locale}` (в репозитории — `content/i18n/<locale>/`). Тексты блоков — Markdown.
- **Ссылки в Markdown**: `[ARP](term:arp)` — термин глоссария (по нажатию показать определение), `[текст](lesson:arp-basics)` — переход к уроку. Остальные ссылки — обычные URL.
- **Версия формата.** Новые типы блоков (`cli`, `diagram`) и вопросов (`cli`, `sim`) появятся в v2. Приложение должно пропускать неизвестный тип блока, а не падать.
- `checkContent(files, media)` — проверка всего `content/`; нужна потоку A и админке, приложению не нужна.

### Публикация (A1.4)

`content/` попадает в API в два шага: `npm run content:bundle` (проверка + один JSON, тип `ContentBundleFile`)
и `python -m app.content_import <файл> [--drafts]` в `services/api`. Что из этого видит приложение:

- Без `--drafts` — только `status: published` (по умолчанию у урока, вопроса и сценария); с `--drafts` — ещё
  `draft` и `review` (для разработки и тестового сервера). Архивный трек не виден никогда.
- Урок виден, только если он в видимом треке. В ответе API из модулей трека убраны невидимые уроки,
  модули без видимых уроков убраны целиком — `track.modules[].lessons` всегда можно запросить.
- Вопросы и колоды видны вместе со своим треком; сценарии и глоссарий — сами по себе.
- Видимый урок не ссылается на невидимый сценарий, вопрос или карточку: такой импорт отменяется.
- `version` единицы контента растёт, только когда меняется то, что отдаёт API (в т.ч. из-за фильтра выше);
  `content_version` в манифесте — номер импорта, который что-то изменил. Повторный импорт того же — без изменений.
- Тексты (`/v1/i18n/{locale}`) — версия на язык; с `since` приходят изменённые строки и `removed`.
  Видны тексты видимых материалов (на ключ ссылается их поле `*_key`) и общие строки, не привязанные ни к одному
  материалу; строки, нужные только невидимым материалам (черновики без `--drafts`, скрытый трек, убранный модуль),
  в API не попадают. Материал снят с публикации — его строки приходят в `removed`.
- Медиафайлы (`media/…`) API пока не отдаёт — будут статикой с этапа эксплуатации (A1.11).

## 4. Тренажёры

Пакет: `packages/trainers`, импорт `@cryven/trainers`. Только TypeScript, без внешних зависимостей
(внутри репозитория — `@cryven/content-schema`, откуда берётся список навыков). Реализованы T1 — подсети IPv4 (A1.8)
и T2 — IPv6 (A1.9): навыки `ipv6_compress`, `ipv6_type`, `ipv6_eui64`, `ipv6_prefix`.

```ts
import { SKILLS, generate, check, formatMessage, TRAINERS_I18N_RU } from "@cryven/trainers";

type Skill = TrainerSkill;            // SKILLS = TRAINER_SKILLS из @cryven/content-schema (блок урока "trainer")
interface Message { key: string; params: Record<string, string | number> }

generate(skill: Skill, difficulty: number /* 1–5 */, seed: number /* безопасное целое */): Task; // иначе RangeError
check(task: Task, userAnswer: unknown): CheckResult;                                             // не бросает

interface Task {
  id: string;                         // "vlsm:5:42" — skill:difficulty:seed
  skill: Skill;
  difficulty: 1 | 2 | 3 | 4 | 5;
  prompt: Message;                    // условие
  answer: AnswerSpec;                 // kind — какое поле ввода показать; value — эталон
  solution: Message[];                // пошаговое решение
}

interface CheckResult {
  correct: boolean;
  invalid: boolean;                   // ввод не распознан как ответ нужного вида («abc» вместо адреса)
  expected: AnswerSpec["value"];
  expectedText: string;               // эталон одной строкой: "10.0.0.1 – 10.0.0.254"
  explanation: Message[];             // = task.solution
}
```

Задача — обычные данные: её можно сохранить в JSON и проверить позже. `invalid` — подсказка для интерфейса
(«не понял ответ»), считать ли это попыткой — решает приложение.

| `answer.kind` | Поле ввода | `value` (эталон) | Что ещё принимается |
|---|---|---|---|
| `number` | целое | `254` | число, `"16 777 214"`, `"16,777,214"` |
| `bin` | двоичное, `bits`: 8 или 16 | `"10101100"` | пробелы и `_` между цифрами, `0b`, без ведущих нулей |
| `hex` | шестнадцатеричное, `digits`: 2 или 4 | `"0xAC"` | `ac`, `0xac`, `ACh`, без ведущих нулей |
| `ipv4` | адрес, маска или wildcard | `"10.0.0.0"` | лишние пробелы, запятые вместо точек, ведущие нули в октетах |
| `prefix` | длина префикса | `26` | `"/26"`, `"26"`, маска `255.255.255.192` |
| `cidr` | адрес/префикс | `"10.0.0.64/26"` | `"10.0.0.64 /26"`, `"10.0.0.64 255.255.255.192"`, `"10.0.0.64/255.255.255.192"` |
| `range` | первый и последний адрес | `{ first, last }` | `[first, last]`, строка `"a - b"`, `"a – b"`, `"a; b"`, `"a, b"`, `"a b"` |
| `vlsm` | подсеть на каждый сегмент; есть `network` и `segments: { id, hosts }[]` | `{ A: "…/26", B: "…/30" }` | массив в порядке `segments`. Верно **любое** корректное распределение: у каждого сегмента подсеть наименьшего размера, адрес выровнен, всё внутри `network`, без пересечений |
| `ipv6` | адрес IPv6; `form` — что проверяется | `"2001:db8::1"` или полная запись | регистр и пробелы любые. `form: "compressed"` — только каноническая запись RFC 5952; `"full"` — 8 хекстетов по 4 цифры; `"any"` — любая верная запись. Тот же адрес в другой записи — неверно, но не `invalid` |
| `ipv6_cidr` | префикс IPv6 | `"2001:db8:acad:1200::/56"` | любая верная запись адреса; длину можно не писать (она есть в условии) |
| `mac` | MAC-адрес | `"00:50:79:66:68:01"` | `00-50-79-66-68-01`, `0050.7966.6801`, `005079666801`, регистр любой |
| `choice` | выбор варианта; `options: { id, label: Message }[]` | id варианта | id без учёта регистра; `expectedText` — тоже id, подпись — из `options` |

Сложность:

| Навык | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| `bin_dec` | октеты масок, bin ↔ dec | октет bin → dec | октет dec → bin | октет, bin/dec/hex в любую сторону | 16 бит, в любую сторону |
| `ipv4_network`, `ipv4_broadcast`, `ipv4_host_range`, `ipv4_host_count` | /8, /16, /24; префикс или маска | /25–/30 | /17–/23 | /9–/30, префикс или маска | /1–/30 |
| `mask_prefix` | /8, /16, /24 | /25–/30 | /17–/23 | /9–/30 | /0–/32 |
| `wildcard` | маска → wildcard, /8–/24 | то же, /25–/30 | + wildcard → маска | + префикс ↔ wildcard, /9–/30 | /0–/32 |
| `subnet_split` | /24 на 2 или 4 | /24 на 2–16 | /16–/23, до 32 подсетей | /8–/24, по числу подсетей или узлов | /8–/26, до 512 подсетей |
| `vlsm` | /24, 2 сегмента | /24, 3 | /23–/24, 3–4 | /20–/24, 4–5 | /16–/26, 4–6, бывают каналы точка-точка |
| `summarize` | две соседние /24 | 4 или 8 соседних /24 | полный набор из 2–8 подсетей | до 5 сетей разной длины вразброс | до 6 таких сетей |
| `ipv6_compress` | одна серия нулей (от 3), 2001:db8 | одна серия, ведущие нули | серия в начале или конце, несколько серий | равные серии, одиночные нули; в условии запись с лишними нулями | любые, крайние (`::`, `x::`, `::x`, без нулей), регистр, «::» не на месте |
| `ipv6_type` | сокращённая запись, простые адреса | случайные идентификаторы | полная запись | запись с лишними нулями | + регистр, fc00::/8 |
| `ipv6_eui64` | fe80::/64, MAC 00:… | fe80::/64, любой MAC с U/L = 0 | префикс 2001:db8:…/64, MAC через `-` | U/L бывает 1, MAC в записи Cisco | + обратная задача: MAC по адресу (`answer.kind = "mac"`) |
| `ipv6_prefix` | /64 | граница хекстета | граница цифры (/36–/60) | любая цифра (/8–/124) | любая длина, не кратная 4 |

На 1–3 адреса — из частных диапазонов (RFC 1918), дальше — любые одноадресные. В `ipv4_host_count` на 4–5
бывает обратная задача: самый длинный префикс по числу узлов (`answer.kind = "prefix"`).
Число узлов считается как 2^n − 2; /31 и /32 в задачах про узлы не встречаются.
В IPv6 сжатие и развёртывание — один навык `ipv6_compress` (вариант задачи — в `prompt.key`). Для префиксов и EUI-64
адреса — из 2001:db8::/32 (RFC 3849, для документации), на 4–5 в `ipv6_prefix` — любые из 2000::/3; в `ipv6_type`
глобальные адреса берутся вне 2001:db8::/32. Тип определяется по первым битам: 2000::/3, fe80::/10, fc00::/7,
ff00::/8, `::1`, `::`; варианты в `options` всегда в этом порядке.

**Тексты:** `TRAINERS_I18N_RU` (файл `packages/trainers/src/i18n/ru.json`): `trainer.<skill>.<вариант>` —
условия, `trainer.step.<шаг>` — шаги решения. `formatMessage(msg, dict?)` подставляет параметры (`{name}`).
Подписи вариантов `choice` — `trainer.option.<id>`. Тест гарантирует, что у каждого ключа есть текст и все параметры
шаблона передаются. Двоичные числа и адреса в шагах лучше показывать моноширинным шрифтом.

**Детерминированность:** своя случайность (mulberry32, зерно — FNV-1a от `id`), без `Math.random`. В пределах
одной `TRAINERS_VERSION` одинаковые аргументы дают одинаковую задачу — для ежедневного вызова достаточно общего
зерна (например, номера дня). Генераторы меняются только со сменой версии и записью в журнале.

**Статистика:** итог серии задач приложение отправляет событием `trainer.session`
(`skill`, `mode`, `correct`, `total`, `duration_s`) — раздел 2.

## Журнал изменений

| Версия | Дата | Что |
|---|---|---|
| REST 1.0.0-draft.1 | 2027-01-02 | Сбой на сервере — 500 `internal_error` в общем формате ошибок (раньше — текст `Internal Server Error`). В логе сервера — одна строка без значений из запроса. Правило — раздел 2 |
| REST 1.0.0-draft.1 | 2027-01-02 | Исправление публикации текстов: `/v1/i18n/{locale}` отдаёт только тексты видимых материалов и общие строки (раньше — все строки пакета, в т. ч. черновиков); снятые с публикации строки приходят в `removed`. Правило — раздел 3, «Публикация» |
| REST 1.0.0-draft.1 | 2027-01-02 | A1.14: лимиты входа — 429 `rate_limited` (по IP) у всех методов входа, у `/oauth/{provider}` добавлен ответ 429; 429 `too_many_failed_logins` у входа по e-mail; 503 `sms_unavailable` с `Retry-After` при общем лимите SMS. Правила — раздел 2 |
| REST 1.0.0-draft.1 | 2026-12-30 | A1.13: вход через Apple и Google реализован (`/v1/auth/oauth/{provider}`); `nonce` — исходная строка, у провайдера — её SHA-256 (hex); у `id_token` предел 8192 символа, у `nonce` — 1–256; вместо 501 — 503 `oauth_unavailable`. Методов `x-status: planned` больше нет |
| REST 1.0.0-draft.1 | 2026-12-30 | A1.12: вход по телефону реализован (`/v1/auth/phone/otp`, `/v1/auth/phone/verify`): код 6 цифр, 5 минут; лимиты и коды ошибок — раздел 2; у `otp` вместо 501 — 503 `sms_unavailable` |
| v0 | 2026-12-17 | Черновик: netsim API этапа 0, правила REST и контента |
| v0 | 2026-12-17 | A0.3: `decodeFrame` и кодеки; `Layer` — добавлены `data`, `padding`, `error`, `embedded` (только добавления) |
| v1 (контент) | 2026-12-17 | A1.1: формат контента v1 и `@cryven/content-schema` (типы, `checkAnswer`, `normalizeInput`, `checkContent`); ссылки по строковым id вместо числовых id из 6.5; пример в `content/` |
| trainers 1.1.0 | 2026-12-18 | A1.9: навыки IPv6 `ipv6_compress`, `ipv6_type`, `ipv6_eui64`, `ipv6_prefix` (добавлены в `TRAINER_SKILLS` и в проверку `trainer.session` на сервере); новые `answer.kind`: `ipv6`, `ipv6_cidr`, `mac`, `choice`. Задачи навыков IPv4 не изменились |
| trainers 1.0.0 | 2026-12-18 | A1.8: `@cryven/trainers` — `generate`, `check`, `formatMessage`, `SKILLS`, `TRAINERS_I18N_RU`, `TRAINERS_VERSION`; к интерфейсу из T1 добавлены `Task.solution`, `CheckResult.invalid` и `expectedText`; форматы ответов и сложность — раздел 4 |
| REST 1.0.0-draft.1 | 2026-12-18 | A1.7: `/v1/cards/due` реализован; `card.review` применяется (FSRS-5) и даёт XP; правила — раздел 2 |
| REST 1.0.0-draft.1 | 2026-12-18 | A1.6: `/v1/sync/events` и `/v1/progress` реализованы; `client_ts` — обязательно с часовым поясом; `trainer.session`: `correct ≤ total`; в `ProgressSummary` добавлены `xp_today`, `next_level_at`, в `Streak` — `active_today`; правила XP и серии — раздел 2 |
| REST 1.0.0-draft.1 | 2026-12-18 | A1.5: вход гостя и по e-mail, refresh/logout, `/v1/me` (GET/PATCH/DELETE), `/v1/me/goals` реализованы; методы контента требуют токен; телефон — задача A1.12, Apple/Google — A1.13 (`x-task`); пароль — scrypt (вместо argon2 из черновика); refresh живёт 180 дней |
| REST 1.0.0-draft.1 | 2026-12-18 | A1.4: методы контента реализованы (`/v1/content/manifest`, `/bundle`, `/tracks`, `/tracks/{id}`, `/lessons/{id}`, `/scenarios/{id}`, `/i18n/{locale}`); `content_version` — номер релиза (`"12"`); 503 `content_unavailable`, пока контент не импортирован; токен пока не проверяется (A1.5). Правила публикации — раздел 3. `buildBundle`, `ContentBundleFile` в `@cryven/content-schema` |
| REST 1.0.0-draft.1 | 2026-12-18 | A1.2/A1.3: первая версия контракта REST v1 — `docs/api/openapi.json` и `docs/api/examples/`; реализован только `/v1/health`, остальное `x-status: planned` (501). Оценки карточек — событием `card.review` вместо отдельного `/cards/review` |
| v0 | 2026-12-17 | A0.4–A0.6: `simulate` реализован; пара по `txId` — out → in **или out → drop**; `LINK_DOWN` без `txId`; новые коды причин `PING_TIMEOUT`, `ARP_NO_REPLY`, `ICMP_TIME_EXCEEDED_SENT/RECEIVED`, `ICMP_UNREACHABLE_SENT/RECEIVED`, `ICMP_IGNORED`, `HOST_NO_FORWARD`, `PROTO_UNSUPPORTED`; у `RT_TTL_EXPIRED` параметры `{src, ttl}`; `networkStateToJson`, `TIMING`, `DEFAULT_MAX_EVENTS`; фикстура заменена золотой трассой (30 событий, формат тот же) |
| v0 | 2026-12-17 | Реализация A0.2: `kind` = frame/decision/action (вместо frame/table/timer), `simulationFromTrace`, `parseTrace`, `parseNetworkState`, `NETSIM_I18N_RU`, `fixtures.pingViaRouter()`; кадры без FCS и дополнения |
