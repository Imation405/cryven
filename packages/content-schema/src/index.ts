// Форматы контента v1 и проверка content/. Контракт — docs/CONTRACTS.md, раздел 3.

export type * from "./types";
export { TRAINER_SKILLS, SCENARIO_PROTOCOLS } from "./types";
export { run as validate, type Check, type Issue } from "./check";
export { trackSchema, lessonSchema, questionSchema, deckSchema, glossarySchema, scenarioMetaSchema } from "./schemas";
export { checkAnswer, normalizeInput, validInput, type UserAnswer } from "./answer";
export { buildBundle, BUNDLE_FORMAT, type ContentBundleFile, type BundleScenario, type BundleResult } from "./bundle";
export {
  checkContent, LOCALES, PRIMARY_LOCALE,
  type ContentSet, type ContentReport, type ScenarioSource,
} from "./content";
