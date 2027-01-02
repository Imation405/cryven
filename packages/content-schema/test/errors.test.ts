// Каждая поломка настоящего контента даёт понятную ошибку с файлом и полем.

import { describe, expect, it } from "vitest";
import { checkContent, lessonSchema, questionSchema, trackSchema, validInput, validate } from "../src/index";
import { readContent } from "./load";

const base = readContent();

type Json = Record<string, unknown>;
const parse = (path: string) => JSON.parse(base.files[path]!) as Json;
const LESSON = "lessons/arp-basics.json";
const TRACK = "tracks/basics.json";
const Q = (id: string) => `questions/basics/arp/${id}.json`;

/** Проверить контент с изменёнными файлами (null — удалить файл). */
function errorsWith(changes: Record<string, unknown>, media = base.media): string[] {
  const files = { ...base.files };
  for (const [path, v] of Object.entries(changes)) {
    if (v === null) delete files[path];
    else files[path] = typeof v === "string" ? v : JSON.stringify(v);
  }
  return checkContent(files, media).errors;
}

function lessonWith(change: (l: Json & { blocks: Json[] }) => void): Json {
  const l = parse(LESSON) as Json & { blocks: Json[] };
  change(l);
  return l;
}

const blockIndex = (type: string) => (parse(LESSON).blocks as Json[]).findIndex((b) => b.type === type);

describe("ошибки контента", () => {
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ["битый JSON", { [LESSON]: "{ нет" }, /lessons\/arp-basics\.json: не JSON/],
    ["опечатка в имени поля", { [LESSON]: lessonWith((l) => { l.blocks[0]!.md_kye = "x"; }) }, /blocks\[0\]\.md_kye: неизвестное поле/],
    ["неизвестный тип блока", { [LESSON]: lessonWith((l) => { l.blocks[0]!.type = "video"; }) }, /blocks\[0\]\.type: неизвестный тип блока «video»/],
    ["блок следующей версии", { [LESSON]: lessonWith((l) => { l.blocks[0]!.type = "cli"; }) }, /блок «cli» появится в следующей версии/],
    ["имя файла не совпадает с id", { [LESSON]: null, "lessons/arp.json": parse(LESSON) }, /lessons\/arp\.json: имя файла должно совпадать с id/],
    ["нет текста", { "i18n/ru/les/arp-basics/intro.md": null }, /blocks\[0\] \(text\): нет текста les\.arp-basics\.intro/],
    ["ссылка на несуществующий термин", { "i18n/ru/les/arp-basics/simple.md": "См. [ARP](term:arpp)." }, /ссылается на term:arpp/],
    ["ссылка на несуществующий урок", { "i18n/ru/les/arp-basics/simple.md": "См. [урок](lesson:nope)." }, /ссылается на lesson:nope/],
    ["нет сценария", { [LESSON]: lessonWith((l) => { l.blocks[1]!.scenario = "nope"; }) }, /blocks\[1\] \(sim\): нет сценария nope/],
    ["event_seq за концом трассы", { [LESSON]: lessonWith((l) => { l.blocks[blockIndex("packet")]!.event_seq = 999; }) }, /event_seq 999 — в трассе 30 событий/],
    ["event_seq без кадра", { [LESSON]: lessonWith((l) => { l.blocks[blockIndex("packet")]!.event_seq = 0; }) }, /событие 0 \(PING_START\) без кадра/],
    ["подсветка поля, которого нет в кадре", { [LESSON]: lessonWith((l) => { l.blocks[blockIndex("packet")]!.highlight = ["ipv4.ttl"]; }) }, /нет поля ipv4\.ttl/],
    ["ladder: from > to", { [LESSON]: lessonWith((l) => { Object.assign(l.blocks[blockIndex("ladder")]!, { from_seq: 9, to_seq: 3 }); }) }, /from_seq больше to_seq/],
    ["нет вопроса", { [LESSON]: lessonWith((l) => { l.blocks[blockIndex("quiz")]!.questions = ["nope"]; }) }, /нет вопроса nope/],
    ["в квизе больше 5 вопросов", { [LESSON]: lessonWith((l) => { l.blocks[blockIndex("quiz")]!.questions = ["a", "b", "c", "d", "e", "f"]; }) }, /не больше 5 элементов/],
    ["нет карточки", { [LESSON]: lessonWith((l) => { l.blocks[blockIndex("cards")]!.cards = ["nope"]; }) }, /нет карточки nope/],
    ["нет картинки", { [LESSON]: lessonWith((l) => { l.blocks[blockIndex("image")]!.src = "media/arp/none.svg"; }) }, /нет файла media\/arp\/none\.svg/],
    ["неверный навык тренажёра", { [LESSON]: lessonWith((l) => { l.blocks[blockIndex("trainer")]!.skill = "ospf"; }) }, /skill: допустимо: bin_dec/],
    ["нет пункта программы", { [LESSON]: lessonWith((l) => { l.objectives = ["basics:9.9"]; }) }, /в треке basics нет пункта 9\.9/],
    ["урок в модуле не существует", { [TRACK]: { ...parse(TRACK), modules: [{ id: "m", title_key: "track.basics.mod.ip-and-arp", is_free: true, lessons: ["arp-basics", "nope"] }] } }, /модуль m: нет урока nope/],
    ["пункт программы без родителя", { [TRACK]: { ...parse(TRACK), objectives: [{ code: "3.1", title_key: "track.basics.obj.1" }] } }, /пункт 3\.1: родительский 3 должен идти раньше/],
    ["ответ single не среди вариантов", { [Q("arp-request-destination")]: { ...parse(Q("arp-request-destination")), answer: { option: "z" } } }, /answer: вариант z нет среди вариантов/],
    ["multi: все верные", { [Q("arp-cache-entries")]: { ...parse(Q("arp-cache-entries")), answer: { options: ["a", "b", "c", "d"] } } }, /все варианты верные/],
    ["match: у элемента нет пары", { [Q("arp-request-fields")]: { ...parse(Q("arp-request-fields")), answer: { pairs: [["1", "a"], ["2", "b"], ["3", "c"]] } } }, /answer: у 4 нет пары/],
    ["order: не перестановка", { [Q("arp-first-ping-steps")]: { ...parse(Q("arp-first-ping-steps")), answer: { order: ["a", "b", "c"] } } }, /answer\.order должен содержать каждый элемент/],
    ["input: ответ не MAC", { [Q("arp-frame-to-gateway")]: { ...parse(Q("arp-frame-to-gateway")), answer: { kind: "mac", accept: ["02-00-00"] } } }, /«02-00-00» — не значение вида mac/],
    ["вопрос без источника", { [Q("arp-frame-to-gateway")]: { ...parse(Q("arp-frame-to-gateway")), source: undefined } }, /source: обязательное поле отсутствует/],
    ["objective из другого трека", {
      "tracks/other.json": { ...parse(TRACK), id: "other", modules: [{ id: "x", title_key: "track.basics.mod.ip-and-arp", is_free: true, lessons: ["arp-basics"] }] },
      [Q("arp-frame-to-gateway")]: { ...parse(Q("arp-frame-to-gateway")), objective: "other:2.2" },
    }, /objective other:2\.2 из другого трека/],
    ["урок в двух треках", {
      "tracks/other.json": { ...parse(TRACK), id: "other" },
    }, /урок arp-basics уже входит в трек/],
    ["повтор id карточки", { "cards/more.json": { id: "more", title_key: "cards.basics-arp.title", cards: [{ id: "arp-purpose", front_key: "cards.arp-purpose.front", back_key: "cards.arp-purpose.back" }] } }, /карточка arp-purpose уже есть в колоде basics-arp/],
    ["повтор ключа текста", { "i18n/ru/extra.json": { "term.arp": "ARP" } }, /ключ term\.arp уже определён/],
    ["файл не на месте", { "lessons/arp/extra.json": "{}" }, /файл не на своём месте/],
    ["сценарий не считается", { "scenarios/ping-via-router/scenario.json": { configs: { pc1: { ip: "10.0.1.300/24" } }, actions: [] } }, /simulate\(\): .*неверный адрес/],
    ["сценарий не по формату", { "scenarios/ping-via-router/topology.json": { devices: 5 } }, /simulate\(\): не по формату netsim/],
    ["золотая трасса устарела", { "scenarios/ping-via-router/trace.json": base.files["scenarios/ping-via-router/trace.json"]!.replace('"rtt_us": 1310', '"rtt_us": 1') }, /trace\.json: simulate\(\) даёт другую трассу/],
    ["нет золотой трассы", { "scenarios/ping-via-router/trace.json": null }, /нет золотой трассы/],
    ["narration: неизвестный код", {
      "scenarios/ping-via-router/scenario.json": { ...parse("scenarios/ping-via-router/scenario.json"), narration: [{ on_reason: "NOPE", text_key: "scn.ping-via-router.why-arp" }] },
    }, /narration: неизвестный код причины NOPE/],
    ["narration: причины нет в трассе", {
      "scenarios/ping-via-router/scenario.json": { ...parse("scenarios/ping-via-router/scenario.json"), narration: [{ on_reason: "RT_TTL_EXPIRED", text_key: "scn.ping-via-router.why-arp" }] },
    }, /narration: причины RT_TTL_EXPIRED нет в трассе сценария/],
    ["id сценария ≠ папка", { "scenarios/ping-via-router/meta.json": { ...parse("scenarios/ping-via-router/meta.json"), id: "other" } }, /не совпадает с именем папки/],
  ];

  for (const [name, changes, expected] of cases) {
    it(name, () => {
      const errors = errorsWith(changes);
      expect(errors.some((e) => expected.test(e)), `ожидалась ошибка ${expected}, получено:\n${errors.join("\n")}`).toBe(true);
    });
  }

  it("предупреждения: неиспользуемый текст, урок вне модулей, длина урока", () => {
    const files: Record<string, string> = { ...base.files, "i18n/ru/extra.json": JSON.stringify({ "x.unused": "текст" }) };
    files[TRACK] = JSON.stringify({ ...parse(TRACK), modules: [{ id: "m", title_key: "track.basics.mod.ip-and-arp", is_free: true, lessons: ["arp-basics"] }] });
    files["lessons/lonely.json"] = JSON.stringify({ ...parse(LESSON), id: "lonely", est_minutes: 25 });
    const r = checkContent(files, base.media);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual(expect.arrayContaining([
      expect.stringMatching(/текст x\.unused нигде не используется/),
      expect.stringMatching(/lessons\/lonely\.json: урок не входит ни в один модуль/),
      expect.stringMatching(/est_minutes 25/),
    ]));
  });
});

describe("схемы", () => {
  it("ошибки собираются все сразу, с путями", () => {
    const r = validate(lessonSchema, { id: "Bad Id", title_key: "t", est_minutes: 0, objectives: [], blocks: [{ type: "quiz" }] });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.map((i) => i.path)).toEqual(["id", "est_minutes", "objectives", "blocks[0].questions"]);
  });

  it("необязательные поля можно опустить, лишние — нельзя", () => {
    const ok = validate(trackSchema, JSON.parse(base.files[TRACK]!));
    expect(ok.ok).toBe(true);
    const bad = validate(trackSchema, { ...JSON.parse(base.files[TRACK]!), extra: 1 });
    expect(bad.ok).toBe(false);
  });

  it("каждый тип вопроса проходит схему, cli/sim — следующая версия", () => {
    for (const [path, text] of Object.entries(base.files)) {
      if (path.startsWith("questions/")) expect(validate(questionSchema, JSON.parse(text)).ok, path).toBe(true);
    }
    const r = validate(questionSchema, { type: "sim" });
    expect(!r.ok && r.issues[0]!.message).toMatch(/появится в следующей версии/);
  });

  it("validInput по видам", () => {
    expect(validInput("ipv4", "10.0.0.1")).toBe(true);
    expect(validInput("ipv4", "10.0.0.256")).toBe(false);
    expect(validInput("ipv4_cidr", "10.0.0.0/24")).toBe(true);
    expect(validInput("ipv4_cidr", "10.0.0.0/33")).toBe(false);
    expect(validInput("ipv4_cidr", "10.0.0.0")).toBe(false);
    expect(validInput("mac", "02:00:00:00:10:01")).toBe(true);
    expect(validInput("mac", "02:00:00:00:10")).toBe(false);
    expect(validInput("number", "-12.5")).toBe(true);
    expect(validInput("number", "1e3")).toBe(false);
    expect(validInput("text", "  ")).toBe(false);
  });
});
