// Ядро симуляции (ТЗ 3.4). Публичный API — docs/CONTRACTS.md (v0).

export type * from "./types";
export { REASON_CODES, isReasonCode, type ReasonCode } from "./reasons";
export { traceToJson, traceFromJson, parseTrace, parseNetworkState } from "./trace-json";
export { simulationFromTrace } from "./state";
export { bytesToHex, hexToBytes } from "./hex";
export * as fixtures from "./fixtures/index";
export type { Fixture } from "./fixtures/index";
import ru from "./i18n/ru.json";

/** Тексты причин (`reason.<CODE>`) и полей (`field.<path>`, с A0.3) на русском. */
export const NETSIM_I18N_RU: Readonly<Record<string, string>> = ru;
