import type { Glossary } from "@cryven/content-schema";
import data from "../../../../content/glossary.json";
import vocabulary from "../../../../content/i18n/ru/glossary.json";
import { glossaryRu } from "../i18n/glossary";

const { terms }: Glossary = data;
const text = (key: string) => vocabulary[key as keyof typeof vocabulary];
export const tags = [...new Set(terms.flatMap(term => term.tags))];

export function tagName(tag: string) {
  return glossaryRu[`glossary.${tag}` as keyof typeof glossaryRu] ?? tag;
}

function normalize(text: string) {
  return text.toLowerCase().replace(/ё/g, "е").replace(/[\s_‐‑–—-]+/g, " ").trim();
}

// Индексируем названия и темы, чтобы упоминание MAC в определении ARP
// не вытесняло собственно статью о MAC-адресе.
const entries = terms.map(term => {
  const title = text(term.term_key);
  const names = [title, term.en_term, ...term.tags, ...term.tags.map(tagName)];
  return {
    id: term.id, title, english: term.en_term, definition: text(term.definition_key),
    tags: term.tags.map(tagName), hasLesson: term.lessons?.includes("arp-basics") ?? false,
    index: normalize(names.join(" ")),
  };
});

export function searchTerms(query: string) {
  const words = normalize(query).split(" ");
  return entries.filter(entry => words.every(word => entry.index.includes(word)));
}
