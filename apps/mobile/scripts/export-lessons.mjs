// node scripts/export-lessons.mjs — из локальной истории, без переключения веток.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const source = "94ef96973313dcd4b9d7aa111079d8001de70cd6"; // jrikhsiev-content-2
const cwd = new URL("../../../", import.meta.url);
const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
const read = path => git("show", source + ":content/" + path);
const json = path => JSON.parse(read(path + ".json"));
const ru = Object.assign({}, ...["tracks", "lessons", "cards", "questions"].map(name => json("i18n/ru/" + name)));
function text(key) {
  assert(typeof ru[key] === "string" && ru[key].trim(), "Нет перевода: " + key);
  return ru[key];
}

const strings = {};
const files = git("ls-tree", "-r", "--name-only", source, "--", "content/questions/basics").trim().split("\n");
function question(id) {
  const paths = files.filter(path => path.endsWith("/" + id + ".json"));
  assert.equal(paths.length, 1, "Неоднозначная ссылка на вопрос: " + id);
  const item = JSON.parse(read(paths[0].slice("content/".length)), (key, value) => {
    if (key.endsWith("_key")) strings[value] = text(value);
    return value;
  });
  assert.equal(item.id, id);
  return item;
}

const deck = ["basics-ethernet", "basics-ip"].flatMap(id => json("cards/" + id).cards);
const lessons = [];
for (const module of json("tracks/basics").modules) {
  for (const id of module.lessons) {
    if (id === "arp-basics") continue; // Уже встроен в приложение.
    const lesson = json("lessons/" + id);
    const blocks = [], questions = [], cards = [];
    for (const block of lesson.blocks) {
      switch (block.type) {
        case "text":
        case "callout":
          blocks.push({ kind: block.kind ?? "text", text: read("i18n/ru/" + block.md_key.replaceAll(".", "/") + ".md") });
          break;
        case "sim":
          assert.equal(block.scenario, "ping-via-router");
          blocks.push({ kind: "sim", text: "" });
          break;
        case "packet":
        case "ladder": {
          assert.equal(block.scenario, "ping-via-router");
          const previous = blocks.at(-1);
          assert(previous, "Нет блока перед " + block.type + ": " + id);
          if (block.type === "packet") (previous.packets ??= []).push(block.event_seq);
          else previous.ladder = block.from_seq;
          break;
        }
        case "quiz":
          questions.push(...block.questions.map(question));
          break;
        case "cards":
          for (const cardId of block.cards) {
            const card = deck.find(c => c.id === cardId && c.lesson === id);
            assert(card, "Нет карточки: " + cardId);
            cards.push({ front: text(card.front_key), back: text(card.back_key) });
          }
          break;
        default:
          throw new Error("Неизвестный блок: " + block.type);
      }
    }
    lessons.push({ id, title: text(lesson.title_key), module: text(module.title_key), minutes: lesson.est_minutes,
      blocks, questions, cards });
  }
}
const output = new URL("../src/learn/lessons.ru.json", import.meta.url);
writeFileSync(output, JSON.stringify({ source, lessons, strings }, null, 2) + "\n");
