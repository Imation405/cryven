// Форматы контента v1 (ТЗ 3.3, 3.10–3.13, 6.5, 7.3). Это контракт: так контент лежит в `content/`
// и так же его отдаёт API. Ссылки между сущностями — по строковым id (slug), а не по id из БД.
// Все тексты — ключи i18n (`*_key`), сами тексты — в `content/i18n/<locale>/`.

export type Status = "draft" | "review" | "published";
export type Locale = "ru" | "uz" | "en";

// ---------- Трек, цели программы, модули ----------

export interface Track {
  id: string; // "basics", "ccna-v2"
  title_key: string;
  description_key: string;
  vendor: "neutral" | "cisco" | "mikrotik" | "huawei";
  exam_code?: string; // "200-301"
  exam_version?: string; // "2.0"
  is_free: boolean;
  status: "draft" | "published" | "archived";
  /** Пункты программы; родитель определяется по коду: "2.5.a" → "2.5" → "2". */
  objectives: Objective[];
  /** Модули и уроки в порядке прохождения. */
  modules: Module[];
}

export interface Objective {
  code: string; // "1", "2.5", "2.5.a"
  title_key: string;
  weight_pct?: number; // вес домена экзамена, %
}

export interface Module {
  id: string;
  title_key: string;
  is_free: boolean;
  lessons: string[]; // id уроков по порядку
}

// ---------- Урок ----------

export interface Lesson {
  id: string;
  title_key: string;
  est_minutes: number;
  is_free?: boolean; // по умолчанию — как у модуля
  status?: Status; // по умолчанию published
  objectives: string[]; // "basics:1.2"
  blocks: Block[];
}

export type Block =
  | TextBlock
  | CalloutBlock
  | SimBlock
  | PacketBlock
  | LadderBlock
  | QuizBlock
  | TrainerBlock
  | CardsBlock
  | ImageBlock;

/**
 * Markdown. Ссылки на термин глоссария — `[ARP](term:arp)` (всплывающее определение),
 * на урок — `[урок про ARP](lesson:arp-basics)`.
 */
export interface TextBlock {
  type: "text";
  md_key: string;
}

/** simple — «Простыми словами», exam — «Для экзамена», mistake — «Частая ошибка». */
export interface CalloutBlock {
  type: "callout";
  kind: "simple" | "exam" | "mistake";
  md_key: string;
}

export type SimPanel = "topology" | "ladder" | "inspector" | "tables" | "log";

export interface SimBlock {
  type: "sim";
  scenario: string;
  mode: "watch" | "guided";
  autoplay?: boolean; // по умолчанию false
  show?: SimPanel[]; // по умолчанию все
}

/** Инспектор одного кадра трассы сценария. */
export interface PacketBlock {
  type: "packet";
  scenario: string;
  event_seq: number; // событие с кадром (есть bytes)
  highlight?: string[]; // пути полей из decodeFrame: "arp.opcode", "ipv4.ttl"
}

/** Лестница сценария, при желании — только часть событий. */
export interface LadderBlock {
  type: "ladder";
  scenario: string;
  from_seq?: number;
  to_seq?: number;
}

export interface QuizBlock {
  type: "quiz";
  questions: string[]; // 1–5 id вопросов
}

/** Навыки тренажёров: подсети IPv4 (задача T1) и IPv6 (T2). Реализация — @cryven/trainers. */
export const TRAINER_SKILLS = [
  "bin_dec", "ipv4_network", "ipv4_broadcast", "ipv4_host_range", "ipv4_host_count",
  "mask_prefix", "wildcard", "subnet_split", "vlsm", "summarize",
  "ipv6_compress", "ipv6_type", "ipv6_eui64", "ipv6_prefix",
] as const;
export type TrainerSkill = (typeof TRAINER_SKILLS)[number];

export interface TrainerBlock {
  type: "trainer";
  skill: TrainerSkill;
  difficulty: number; // 1–5
  count: number; // задач подряд, 1–10
}

/** Добавить карточки в повторение. */
export interface CardsBlock {
  type: "cards";
  cards: string[];
}

export interface ImageBlock {
  type: "image";
  src: string; // "media/arp/frame.svg" — путь внутри content/
  alt_key: string;
  caption_key?: string;
}

// ---------- Вопросы ----------

export interface Choice {
  id: string; // "a", "b"… — короткий id внутри вопроса
  text_key: string;
}

interface QuestionBase {
  id: string;
  track: string;
  objective: string; // "basics:1.2"
  difficulty: number; // 1–5
  text_key: string;
  explanation_key: string;
  source: string; // RFC, стандарт, документация — откуда факт
  image?: string; // путь к медиа
  status?: Status;
}

export interface SingleQuestion extends QuestionBase {
  type: "single";
  options: Choice[];
  answer: { option: string };
}

export interface MultiQuestion extends QuestionBase {
  type: "multi";
  options: Choice[];
  answer: { options: string[] };
}

export interface MatchQuestion extends QuestionBase {
  type: "match";
  left: Choice[];
  right: Choice[];
  answer: { pairs: [string, string][] }; // [id слева, id справа]
}

export interface OrderQuestion extends QuestionBase {
  type: "order";
  items: Choice[]; // в том порядке, как показывать
  answer: { order: string[] };
}

/** Как сравнивать ввод: ipv4 — «10.0.0.1» = «010.0.0.1»; mac — любой регистр и разделитель. */
export type InputKind = "text" | "number" | "ipv4" | "ipv4_cidr" | "mac";

export interface InputQuestion extends QuestionBase {
  type: "input";
  placeholder_key?: string;
  answer: { kind: InputKind; accept: string[] };
}

export type Question = SingleQuestion | MultiQuestion | MatchQuestion | OrderQuestion | InputQuestion;

// ---------- Карточки и глоссарий ----------

export interface Deck {
  id: string;
  title_key: string;
  track?: string;
  cards: Card[];
}

export interface Card {
  id: string; // уникален среди всех колод
  front_key: string;
  back_key: string;
  lesson?: string; // из какого урока
}

export interface Glossary {
  terms: Term[];
}

export interface Term {
  id: string; // "arp" — для ссылок term:arp
  term_key: string;
  definition_key: string;
  en_term: string; // "Address Resolution Protocol"
  tags: string[];
  lessons?: string[];
}

// ---------- Сценарий «Как работает протокол» ----------

export const SCENARIO_PROTOCOLS = ["ethernet", "arp", "ipv4", "icmp"] as const;
export type ScenarioProtocol = (typeof SCENARIO_PROTOCOLS)[number];

/** meta.json сценария; рядом — topology.json, scenario.json (форматы netsim) и золотая трасса. */
export interface ScenarioMeta {
  id: string;
  title_key: string;
  description_key?: string;
  protocols: ScenarioProtocol[];
  kind: "watch" | "guided";
  is_free: boolean;
  status?: Status;
}
