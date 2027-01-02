// Пакет контента — один JSON со всем проверенным content/ для импорта в БД
// (services/api: python -m app.content_import). Формат — docs/CONTRACTS.md, раздел 3.

import type { Scenario, Topology } from "@cryven/netsim";
import type { ContentReport } from "./content";
import type { Deck, Glossary, Lesson, Locale, Question, ScenarioMeta, Track } from "./types";

export const BUNDLE_FORMAT = 1;

export interface BundleScenario {
  meta: ScenarioMeta;
  topology: Topology;
  scenario: Scenario;
}

export interface ContentBundleFile {
  format: typeof BUNDLE_FORMAT;
  /** Всё, включая черновики: что показывать, решает импорт (флаг --drafts). Списки — по id. */
  tracks: Track[];
  lessons: Lesson[];
  questions: Question[];
  decks: Deck[];
  glossary: Glossary;
  /** Без трассы: клиент считает её сам через simulate(). */
  scenarios: BundleScenario[];
  /** Язык → ключ → текст (Markdown). */
  texts: Partial<Record<Locale, Record<string, string>>>;
  /** Пути медиафайлов внутри content/. */
  media: string[];
}

export type BundleResult = { ok: true; bundle: ContentBundleFile } | { ok: false; errors: string[] };

const byId = <T extends { id: string }>(m: ReadonlyMap<string, T>): T[] =>
  [...m.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

const sortedRecord = (m: ReadonlyMap<string, string>): Record<string, string> =>
  Object.fromEntries([...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** Собирает пакет из результата checkContent. Контент с ошибками не собирается. */
export function buildBundle(report: ContentReport): BundleResult {
  if (report.errors.length > 0) return { ok: false, errors: report.errors };
  const { set } = report;
  const texts: Partial<Record<Locale, Record<string, string>>> = {};
  for (const [locale, m] of set.texts) if (m.size > 0) texts[locale] = sortedRecord(m);
  return {
    ok: true,
    bundle: {
      format: BUNDLE_FORMAT,
      tracks: byId(set.tracks),
      lessons: byId(set.lessons),
      questions: byId(set.questions),
      decks: byId(set.decks),
      glossary: { terms: [...set.glossary.values()] },
      scenarios: [...set.scenarios.values()]
        .map(({ meta, topology, scenario }) => ({ meta, topology, scenario }))
        .sort((a, b) => (a.meta.id < b.meta.id ? -1 : a.meta.id > b.meta.id ? 1 : 0)),
      texts,
      media: [...set.media].sort(),
    },
  };
}
