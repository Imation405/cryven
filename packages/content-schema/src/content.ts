// Проверка всего контента: раскладка файлов, структура (schemas.ts), ссылки между файлами,
// тексты i18n и сценарии (прогон netsim + сравнение с золотой трассой).
//
// Раскладка content/ (пути относительно неё):
//   tracks/<id>.json                трек: цели программы, модули, порядок уроков
//   lessons/<id>.json               урок (блоки)
//   questions/**/<id>.json          вопрос, один файл на вопрос
//   cards/<id>.json                 колода карточек
//   glossary.json                   глоссарий
//   scenarios/<id>/meta.json        сценарий: meta + topology.json + scenario.json (форматы netsim)
//   scenarios/<id>/trace.json       золотая трасса и initial-state.json — генерируются, сверяются
//   i18n/<locale>/**/*.json         тексты: плоский словарь «ключ → текст»
//   i18n/<locale>/**/*.md           длинный текст; ключ — путь: i18n/ru/les/arp/intro.md → les.arp.intro
//   media/**                        иллюстрации (svg, png)

import {
  REASON_CODES, decodeFrame, networkStateToJson, simulate, traceToJson,
  type Scenario, type Simulation, type Topology,
} from "@cryven/netsim";
import { validInput } from "./answer";
import { run, type Check } from "./check";
import { KEY, OBJECTIVE_REF, deckSchema, glossarySchema, lessonSchema, questionSchema, scenarioMetaSchema, trackSchema } from "./schemas";
import type { Card, Choice, Deck, Lesson, Locale, Question, ScenarioMeta, Term, Track } from "./types";

export const LOCALES: readonly Locale[] = ["ru", "uz", "en"];
export const PRIMARY_LOCALE: Locale = "ru";

export interface ScenarioSource {
  meta: ScenarioMeta;
  topology: Topology;
  scenario: Scenario;
  simulation?: Simulation; // нет, если simulate() вернул ошибку
}

export interface ContentSet {
  tracks: Map<string, Track>;
  lessons: Map<string, Lesson>;
  questions: Map<string, Question>;
  decks: Map<string, Deck>;
  cards: Map<string, Card & { deck: string }>;
  glossary: Map<string, Term>;
  scenarios: Map<string, ScenarioSource>;
  texts: Map<Locale, Map<string, string>>;
  media: Set<string>;
}

export interface ContentReport {
  set: ContentSet;
  errors: string[];
  warnings: string[];
  /** Ожидаемое содержимое генерируемых файлов (золотые трассы): путь → текст. */
  generated: Map<string, string>;
}

/** files — текстовые файлы content/ (путь → содержимое); media — пути двоичных файлов из media/. */
export function checkContent(files: Readonly<Record<string, string>>, media: readonly string[] = []): ContentReport {
  return new Checker(files, media).run();
}

const SCENARIO_FILES = new Set(["meta.json", "topology.json", "scenario.json", "trace.json", "initial-state.json"]);

class Checker {
  private readonly errors: string[] = [];
  private readonly warnings: string[] = [];
  private readonly generated = new Map<string, string>();
  private readonly set: ContentSet = {
    tracks: new Map(), lessons: new Map(), questions: new Map(), decks: new Map(), cards: new Map(),
    glossary: new Map(), scenarios: new Map(), texts: new Map(LOCALES.map((l) => [l, new Map()])), media: new Set(),
  };
  private readonly usedKeys = new Set<string>();
  private readonly lessonModule = new Map<string, string>(); // урок → трек

  constructor(
    private readonly files: Readonly<Record<string, string>>,
    media: readonly string[],
  ) {
    for (const m of media) this.set.media.add(m);
  }

  run(): ContentReport {
    const scenarioDirs = new Map<string, Record<string, string>>();
    for (const path of Object.keys(this.files).sort()) {
      const parts = path.split("/");
      const [top] = parts;
      if (path === "README.md") continue;
      if (top === "i18n") this.loadText(path, parts);
      else if (top === "scenarios" && parts.length === 3 && SCENARIO_FILES.has(parts[2]!)) {
        const dir = scenarioDirs.get(parts[1]!) ?? {};
        dir[parts[2]!] = path;
        scenarioDirs.set(parts[1]!, dir);
      } else if (top === "tracks" && parts.length === 2) this.loadEntity(path, trackSchema, this.set.tracks);
      else if (top === "lessons" && parts.length === 2) this.loadEntity(path, lessonSchema, this.set.lessons);
      else if (top === "questions" && parts.length >= 3) this.loadEntity(path, questionSchema, this.set.questions);
      else if (top === "cards" && parts.length === 2) this.loadEntity(path, deckSchema, this.set.decks);
      else if (path === "glossary.json") this.loadGlossary(path);
      else if (top === "media") this.set.media.add(path);
      else this.error(path, "файл не на своём месте — см. раскладку в content/README.md");
    }
    for (const [id, dir] of scenarioDirs) this.loadScenario(id, dir);

    for (const deck of this.set.decks.values()) {
      for (const card of deck.cards) {
        if (this.set.cards.has(card.id)) this.error(`cards/${deck.id}.json`, `карточка ${card.id} уже есть в колоде ${this.set.cards.get(card.id)!.deck}`);
        else this.set.cards.set(card.id, { ...card, deck: deck.id });
      }
    }

    for (const t of this.set.tracks.values()) this.checkTrack(t);
    for (const l of this.set.lessons.values()) this.checkLesson(l);
    for (const q of this.set.questions.values()) this.checkQuestion(q);
    for (const d of this.set.decks.values()) this.checkDeck(d);
    for (const term of this.set.glossary.values()) this.checkTerm(term);
    for (const s of this.set.scenarios.values()) this.checkScenarioRefs(s);
    this.checkTextsUsage();

    return { set: this.set, errors: this.errors, warnings: this.warnings, generated: this.generated };
  }

  // ---------- загрузка ----------

  private error(file: string, message: string): void {
    this.errors.push(`${file}: ${message}`);
  }

  private warn(file: string, message: string): void {
    this.warnings.push(`${file}: ${message}`);
  }

  private json(path: string): unknown {
    try {
      return JSON.parse(this.files[path]!);
    } catch (e) {
      this.error(path, `не JSON: ${(e as Error).message}`);
      return undefined;
    }
  }

  private validate<T>(path: string, check: Check<T>, data: unknown): T | undefined {
    const r = run(check, data);
    if (r.ok) return r.value;
    for (const i of r.issues) this.error(path, `${i.path || "(корень)"}: ${i.message}`);
    return undefined;
  }

  private loadEntity<T extends { id: string }>(path: string, check: Check<T>, into: Map<string, T>): void {
    const data = this.json(path);
    if (data === undefined) return;
    const v = this.validate(path, check, data);
    if (!v) return;
    const name = path.split("/").at(-1)!.replace(/\.json$/, "");
    if (!path.endsWith(".json") || name !== v.id) return this.error(path, `имя файла должно совпадать с id: ${v.id}.json`);
    if (into.has(v.id)) return this.error(path, `id ${v.id} уже занят`);
    into.set(v.id, v);
  }

  private loadGlossary(path: string): void {
    const data = this.json(path);
    if (data === undefined) return;
    const g = this.validate(path, glossarySchema, data);
    for (const t of g?.terms ?? []) {
      if (this.set.glossary.has(t.id)) this.error(path, `термин ${t.id} повторяется`);
      this.set.glossary.set(t.id, t);
    }
  }

  private loadText(path: string, parts: string[]): void {
    const locale = parts[1] as Locale;
    const texts = this.set.texts.get(locale);
    if (!texts || parts.length < 3) return this.error(path, `тексты лежат в i18n/<${LOCALES.join("|")}>/`);
    const add = (key: string, text: string) => {
      if (!KEY.test(key)) return this.error(path, `ключ «${key}» — допустимы строчные латинские буквы, цифры, «.», «-», «_»`);
      if (texts.has(key)) return this.error(path, `ключ ${key} уже определён в другом файле`);
      if (text.trim() === "") return this.error(path, `пустой текст для ${key}`);
      texts.set(key, text);
    };
    if (path.endsWith(".md")) return add(parts.slice(2).join(".").replace(/\.md$/, ""), this.files[path]!);
    if (!path.endsWith(".json")) return this.error(path, "тексты — только .json (словарь) или .md");
    const data = this.json(path);
    if (data === undefined) return;
    if (typeof data !== "object" || data === null || Array.isArray(data)) return this.error(path, "ожидается объект «ключ → текст»");
    for (const [k, v] of Object.entries(data)) {
      if (typeof v !== "string") this.error(path, `${k}: ожидается строка`);
      else add(k, v);
    }
  }

  private loadScenario(id: string, dir: Record<string, string>): void {
    const base = `scenarios/${id}`;
    for (const f of ["meta.json", "topology.json", "scenario.json"]) {
      if (!dir[f]) return this.error(base, `нет файла ${f}`);
    }
    const metaData = this.json(dir["meta.json"]!);
    const meta = metaData === undefined ? undefined : this.validate(dir["meta.json"]!, scenarioMetaSchema, metaData);
    const topology = this.json(dir["topology.json"]!) as Topology | undefined;
    const scenario = this.json(dir["scenario.json"]!) as Scenario | undefined;
    if (!meta || !topology || !scenario) return;
    if (meta.id !== id) return this.error(dir["meta.json"]!, `id в meta.json (${meta.id}) не совпадает с именем папки (${id})`);

    const src: ScenarioSource = { meta, topology, scenario };
    let sim: ReturnType<typeof simulate>;
    try {
      sim = simulate(topology, scenario);
    } catch (e) {
      // Неверная форма topology/scenario (не тот тип поля) — buildModel рассчитан на JSON по контракту.
      sim = { ok: false, error: `не по формату netsim (${(e as Error).message})` };
    }
    if (!sim.ok) this.error(base, `simulate(): ${sim.error}`);
    else {
      src.simulation = sim.value;
      this.golden(`${base}/trace.json`, traceToJson(sim.value.events));
      this.golden(`${base}/initial-state.json`, networkStateToJson(sim.value.stateAt(-1)));
    }
    this.set.scenarios.set(id, src);
  }

  private golden(path: string, expected: string): void {
    this.generated.set(path, expected);
    const actual = this.files[path];
    if (actual === undefined) this.error(path, "нет золотой трассы — сгенерируйте: UPDATE_GOLDEN=1 npm run content:check");
    else if (actual !== expected) {
      this.error(path, "simulate() даёт другую трассу. Если изменение поведения ожидаемо — UPDATE_GOLDEN=1 npm run content:check и проверьте diff");
    }
  }

  // ---------- ссылки ----------

  private text(file: string, key: string | undefined, where: string): void {
    if (key === undefined) return;
    this.usedKeys.add(key);
    const ru = this.set.texts.get(PRIMARY_LOCALE)!.get(key);
    if (ru === undefined) return this.error(file, `${where}: нет текста ${key} в i18n/${PRIMARY_LOCALE}`);
    for (const [, kind, target] of ru.matchAll(/\]\((term|lesson):([^)\s]*)\)/g)) {
      const ok = kind === "term" ? this.set.glossary.has(target!) : this.set.lessons.has(target!);
      if (!ok) this.error(file, `${where}: текст ${key} ссылается на ${kind}:${target}, такого нет`);
    }
  }

  private objective(file: string, ref: string, where: string): string | undefined {
    const m = OBJECTIVE_REF.exec(ref)!;
    const track = this.set.tracks.get(m[1]!);
    if (!track) {
      this.error(file, `${where}: нет трека ${m[1]}`);
      return undefined;
    }
    if (!track.objectives.some((o) => o.code === m[2])) this.error(file, `${where}: в треке ${track.id} нет пункта ${m[2]}`);
    return track.id;
  }

  private checkTrack(t: Track): void {
    const f = `tracks/${t.id}.json`;
    this.text(f, t.title_key, "title_key");
    this.text(f, t.description_key, "description_key");
    const codes = new Set<string>();
    for (const o of t.objectives) {
      if (codes.has(o.code)) this.error(f, `пункт ${o.code} повторяется`);
      const parent = o.code.replace(/\.[^.]+$/, "");
      if (parent !== o.code && !codes.has(parent)) this.error(f, `пункт ${o.code}: родительский ${parent} должен идти раньше`);
      codes.add(o.code);
      this.text(f, o.title_key, `objectives ${o.code}`);
    }
    const modules = new Set<string>();
    for (const m of t.modules) {
      if (modules.has(m.id)) this.error(f, `модуль ${m.id} повторяется`);
      modules.add(m.id);
      this.text(f, m.title_key, `модуль ${m.id}`);
      for (const l of m.lessons) {
        if (!this.set.lessons.has(l)) this.error(f, `модуль ${m.id}: нет урока ${l}`);
        else if (this.lessonModule.has(l)) this.error(f, `урок ${l} уже входит в трек ${this.lessonModule.get(l)}`);
        else this.lessonModule.set(l, t.id);
      }
    }
  }

  private scenarioOf(file: string, id: string, where: string): Simulation | undefined {
    const s = this.set.scenarios.get(id);
    if (!s) this.error(file, `${where}: нет сценария ${id}`);
    return s?.simulation;
  }

  private checkLesson(l: Lesson): void {
    const f = `lessons/${l.id}.json`;
    this.text(f, l.title_key, "title_key");
    if (!this.lessonModule.has(l.id)) this.warn(f, "урок не входит ни в один модуль трека");
    if (l.est_minutes < 5 || l.est_minutes > 10) this.warn(f, `est_minutes ${l.est_minutes}: по ТЗ урок занимает 5–10 минут`);
    for (const ref of l.objectives) this.objective(f, ref, "objectives");

    l.blocks.forEach((b, i) => {
      const w = `blocks[${i}] (${b.type})`;
      switch (b.type) {
        case "text":
        case "callout":
          return this.text(f, b.md_key, w);
        case "sim":
          return void this.scenarioOf(f, b.scenario, w);
        case "ladder": {
          const sim = this.scenarioOf(f, b.scenario, w);
          if (!sim) return;
          const n = sim.events.length;
          if (b.from_seq !== undefined && b.from_seq >= n) this.error(f, `${w}: from_seq ${b.from_seq} — в трассе ${n} событий`);
          if (b.to_seq !== undefined && b.to_seq >= n) this.error(f, `${w}: to_seq ${b.to_seq} — в трассе ${n} событий`);
          if (b.from_seq !== undefined && b.to_seq !== undefined && b.from_seq > b.to_seq) this.error(f, `${w}: from_seq больше to_seq`);
          return;
        }
        case "packet": {
          const sim = this.scenarioOf(f, b.scenario, w);
          if (!sim) return;
          const e = sim.events[b.event_seq];
          if (!e) return this.error(f, `${w}: event_seq ${b.event_seq} — в трассе ${sim.events.length} событий`);
          if (!e.bytes) return this.error(f, `${w}: событие ${b.event_seq} (${e.reason.code}) без кадра`);
          const decoded = decodeFrame(e.bytes);
          const paths = new Set(decoded.ok ? decoded.value.layers.flatMap((x) => x.fields.map((fi) => fi.path)) : []);
          for (const h of b.highlight ?? []) {
            if (!paths.has(h)) this.error(f, `${w}: в кадре события ${b.event_seq} нет поля ${h}`);
          }
          return;
        }
        case "quiz":
          for (const q of b.questions) if (!this.set.questions.has(q)) this.error(f, `${w}: нет вопроса ${q}`);
          return;
        case "cards":
          for (const c of b.cards) if (!this.set.cards.has(c)) this.error(f, `${w}: нет карточки ${c}`);
          return;
        case "image":
          if (!this.set.media.has(b.src)) this.error(f, `${w}: нет файла ${b.src}`);
          this.text(f, b.alt_key, `${w} alt_key`);
          return this.text(f, b.caption_key, `${w} caption_key`);
        case "trainer":
          return;
      }
    });
  }

  private choices(f: string, list: Choice[], where: string): Set<string> {
    const ids = new Set<string>();
    for (const c of list) {
      if (ids.has(c.id)) this.error(f, `${where}: id ${c.id} повторяется`);
      ids.add(c.id);
      this.text(f, c.text_key, `${where} ${c.id}`);
    }
    return ids;
  }

  private checkQuestion(q: Question): void {
    const f = `вопрос ${q.id}`;
    if (!this.set.tracks.has(q.track)) this.error(f, `нет трека ${q.track}`);
    const objTrack = this.objective(f, q.objective, "objective");
    if (objTrack && objTrack !== q.track) this.error(f, `objective ${q.objective} из другого трека, чем track ${q.track}`);
    this.text(f, q.text_key, "text_key");
    this.text(f, q.explanation_key, "explanation_key");
    if (q.image && !this.set.media.has(q.image)) this.error(f, `нет файла ${q.image}`);
    const unknown = (ids: Set<string>, id: string, where: string) => {
      if (!ids.has(id)) this.error(f, `answer: ${where} ${id} нет среди вариантов`);
    };

    switch (q.type) {
      case "single": {
        const ids = this.choices(f, q.options, "options");
        return unknown(ids, q.answer.option, "вариант");
      }
      case "multi": {
        const ids = this.choices(f, q.options, "options");
        for (const id of q.answer.options) unknown(ids, id, "вариант");
        if (q.answer.options.length >= ids.size) this.error(f, "answer: все варианты верные — нужен хотя бы один неверный");
        return;
      }
      case "match": {
        const left = this.choices(f, q.left, "left");
        const right = this.choices(f, q.right, "right");
        const used = new Set<string>();
        for (const [l, r] of q.answer.pairs) {
          unknown(left, l, "левый элемент");
          unknown(right, r, "правый элемент");
          if (used.has(l)) this.error(f, `answer: у ${l} несколько пар`);
          used.add(l);
        }
        for (const l of left) if (!used.has(l)) this.error(f, `answer: у ${l} нет пары`);
        return;
      }
      case "order": {
        const ids = this.choices(f, q.items, "items");
        const order = q.answer.order;
        if (order.length !== ids.size || order.some((id) => !ids.has(id))) this.error(f, "answer.order должен содержать каждый элемент items ровно один раз");
        else if (order.every((id, i) => q.items[i]!.id === id)) this.warn(f, "items уже стоят в правильном порядке — задание не имеет смысла");
        return;
      }
      case "input": {
        this.text(f, q.placeholder_key, "placeholder_key");
        for (const a of q.answer.accept) {
          if (!validInput(q.answer.kind, a)) this.error(f, `answer.accept: «${a}» — не значение вида ${q.answer.kind}`);
        }
      }
    }
  }

  private checkDeck(d: Deck): void {
    const f = `cards/${d.id}.json`;
    this.text(f, d.title_key, "title_key");
    if (d.track && !this.set.tracks.has(d.track)) this.error(f, `нет трека ${d.track}`);
    for (const c of d.cards) {
      this.text(f, c.front_key, `${c.id} front_key`);
      this.text(f, c.back_key, `${c.id} back_key`);
      if (c.lesson && !this.set.lessons.has(c.lesson)) this.error(f, `${c.id}: нет урока ${c.lesson}`);
    }
  }

  private checkTerm(t: Term): void {
    const f = `glossary.json (${t.id})`;
    this.text(f, t.term_key, "term_key");
    this.text(f, t.definition_key, "definition_key");
    for (const l of t.lessons ?? []) if (!this.set.lessons.has(l)) this.error(f, `нет урока ${l}`);
  }

  private checkScenarioRefs(s: ScenarioSource): void {
    const f = `scenarios/${s.meta.id}`;
    this.text(f, s.meta.title_key, "title_key");
    this.text(f, s.meta.description_key, "description_key");
    // Пояснение показывается по событию трассы: причина, которой в трассе нет, — мёртвый текст.
    const reasons = s.simulation ? new Set(s.simulation.events.map((e) => e.reason.code as string)) : undefined;
    for (const n of s.scenario.narration ?? []) {
      if (!(REASON_CODES as readonly string[]).includes(n.on_reason)) this.error(f, `narration: неизвестный код причины ${n.on_reason}`);
      else if (reasons && !reasons.has(n.on_reason)) this.error(f, `narration: причины ${n.on_reason} нет в трассе сценария`);
      this.text(f, n.text_key, `narration ${n.on_reason}`);
    }
  }

  private checkTextsUsage(): void {
    const primary = this.set.texts.get(PRIMARY_LOCALE)!;
    for (const key of primary.keys()) {
      if (!this.usedKeys.has(key)) this.warn(`i18n/${PRIMARY_LOCALE}`, `текст ${key} нигде не используется`);
    }
    for (const locale of LOCALES) {
      if (locale === PRIMARY_LOCALE) continue;
      for (const key of this.set.texts.get(locale)!.keys()) {
        if (!primary.has(key)) this.warn(`i18n/${locale}`, `ключа ${key} нет в ${PRIMARY_LOCALE}`);
      }
    }
  }
}
