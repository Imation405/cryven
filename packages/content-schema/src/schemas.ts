// Схемы проверки форматов v1. Только структура; ссылки между файлами — в content.ts.

import { arr, bool, int, literal, num, obj, oneOf, opt, pair, str, tagged, type Check } from "./check";
import {
  SCENARIO_PROTOCOLS, TRAINER_SKILLS,
  type Block, type Choice, type Deck, type Glossary, type InputKind, type Lesson, type Question, type ScenarioMeta, type Track,
} from "./types";

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const KEY = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
export const OBJECTIVE_CODE = /^\d+(?:\.\d+)*(?:\.[a-z])?$/;
export const OBJECTIVE_REF = /^([a-z0-9]+(?:-[a-z0-9]+)*):(\d+(?:\.\d+)*(?:\.[a-z])?)$/;
export const FIELD_PATH = /^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/;
export const MEDIA = /^media\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.(?:svg|png)$/;

const slug = str({ pattern: SLUG, what: "id из строчных латинских букв, цифр и дефисов (arp-basics)" });
const key = str({ pattern: KEY, what: "ключ текста вида les.arp-basics.intro" });
const objectiveRef = str({ pattern: OBJECTIVE_REF, what: "ссылка на пункт программы вида basics:1.2" });
const media = str({ pattern: MEDIA, what: "путь media/….svg или media/….png" });
const status = opt(oneOf(["draft", "review", "published"]));
const difficulty = int(1, 5);
const seq = int(0, 100_000);

export const trackSchema: Check<Track> = obj<Track>({
  id: slug,
  title_key: key,
  description_key: key,
  vendor: oneOf(["neutral", "cisco", "mikrotik", "huawei"]),
  exam_code: opt(str({ max: 20 })),
  exam_version: opt(str({ max: 10 })),
  is_free: bool,
  status: oneOf(["draft", "published", "archived"]),
  objectives: arr(obj({ code: str({ pattern: OBJECTIVE_CODE, what: "код пункта вида 2.5 или 2.5.a" }), title_key: key, weight_pct: opt(num(0, 100)) }), { min: 1 }),
  modules: arr(obj({ id: slug, title_key: key, is_free: bool, lessons: arr(slug, { min: 1, unique: true }) }), { min: 1 }),
});

const block: Check<Block> = tagged<Block, "type">(
  "type",
  {
    text: obj({ type: literal("text"), md_key: key }),
    callout: obj({ type: literal("callout"), kind: oneOf(["simple", "exam", "mistake"]), md_key: key }),
    sim: obj({
      type: literal("sim"), scenario: slug, mode: oneOf(["watch", "guided"]), autoplay: opt(bool),
      show: opt(arr(oneOf(["topology", "ladder", "inspector", "tables", "log"]), { min: 1, unique: true })),
    }),
    packet: obj({
      type: literal("packet"), scenario: slug, event_seq: seq,
      highlight: opt(arr(str({ pattern: FIELD_PATH, what: "путь поля вида arp.opcode" }), { min: 1, unique: true })),
    }),
    ladder: obj({ type: literal("ladder"), scenario: slug, from_seq: opt(seq), to_seq: opt(seq) }),
    quiz: obj({ type: literal("quiz"), questions: arr(slug, { min: 1, max: 5, unique: true }) }),
    trainer: obj({ type: literal("trainer"), skill: oneOf(TRAINER_SKILLS), difficulty, count: int(1, 10) }),
    cards: obj({ type: literal("cards"), cards: arr(slug, { min: 1, unique: true }) }),
    image: obj({ type: literal("image"), src: media, alt_key: key, caption_key: opt(key) }),
  } as Record<string, Check<Block>>,
  (t) => (t === "cli" || t === "diagram" ? `блок «${t}» появится в следующей версии формата` : `неизвестный тип блока «${t}»`),
);

export const lessonSchema: Check<Lesson> = obj<Lesson>({
  id: slug,
  title_key: key,
  est_minutes: int(1, 30),
  is_free: opt(bool),
  status,
  objectives: arr(objectiveRef, { min: 1, unique: true }),
  blocks: arr(block, { min: 1 }),
});

const choice = obj<Choice>({ id: str({ pattern: /^[a-z0-9]{1,8}$/, what: "короткий id варианта (a, b, 1…)" }), text_key: key });
const choices = (min: number, max: number) => arr(choice, { min, max });

const base = {
  id: slug,
  track: slug,
  objective: objectiveRef,
  difficulty,
  text_key: key,
  explanation_key: key,
  source: str({ min: 3, max: 300 }),
  image: opt(media),
  status,
};

export const questionSchema: Check<Question> = tagged<Question, "type">("type", {
  single: obj({ ...base, type: literal("single"), options: choices(2, 6), answer: obj({ option: str() }) }),
  multi: obj({ ...base, type: literal("multi"), options: choices(3, 8), answer: obj({ options: arr(str(), { min: 1, unique: true }) }) }),
  match: obj({
    ...base, type: literal("match"), left: choices(2, 8), right: choices(2, 10),
    answer: obj({ pairs: arr(pair(str(), str()), { min: 2, unique: true }) }),
  }),
  order: obj({ ...base, type: literal("order"), items: choices(3, 8), answer: obj({ order: arr(str(), { min: 3, unique: true }) }) }),
  input: obj({
    ...base, type: literal("input"), placeholder_key: opt(key),
    answer: obj({ kind: oneOf<InputKind>(["text", "number", "ipv4", "ipv4_cidr", "mac"]), accept: arr(str({ min: 1, max: 100 }), { min: 1, unique: true }) }),
  }),
} as Record<string, Check<Question>>, (t) => (t === "cli" || t === "sim" ? `тип вопроса «${t}» появится в следующей версии формата` : `неизвестный тип вопроса «${t}»`));

export const deckSchema: Check<Deck> = obj<Deck>({
  id: slug,
  title_key: key,
  track: opt(slug),
  cards: arr(obj({ id: slug, front_key: key, back_key: key, lesson: opt(slug) }), { min: 1 }),
});

export const glossarySchema: Check<Glossary> = obj<Glossary>({
  terms: arr(obj({
    id: slug, term_key: key, definition_key: key, en_term: str({ min: 1, max: 120 }),
    tags: arr(slug, { unique: true }), lessons: opt(arr(slug, { min: 1, unique: true })),
  }), { min: 1 }),
});

export const scenarioMetaSchema: Check<ScenarioMeta> = obj<ScenarioMeta>({
  id: slug,
  title_key: key,
  description_key: opt(key),
  protocols: arr(oneOf(SCENARIO_PROTOCOLS), { min: 1, unique: true }),
  kind: oneOf(["watch", "guided"]),
  is_free: bool,
  status,
});
