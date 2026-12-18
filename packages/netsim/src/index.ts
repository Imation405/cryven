// Ядро симуляции (ТЗ 3.4). Публичный API — docs/CONTRACTS.md (v0).

export type * from "./types";
export { REASON_CODES, isReasonCode, type ReasonCode } from "./reasons";
export { traceToJson, traceFromJson, parseTrace, parseNetworkState, networkStateToJson } from "./trace-json";
export { simulationFromTrace } from "./state";
export { simulate, DEFAULT_MAX_EVENTS, type SimulateOptions } from "./sim/simulate";
export { TIMING } from "./sim/engine";
export { bytesToHex, hexToBytes } from "./hex";
export * from "./codecs/index";
export * as fixtures from "./fixtures/index";
export type { Fixture } from "./fixtures/index";
import ru from "./i18n/ru.json";

/** Тексты причин (`reason.<CODE>`) и описания полей пакетов (`field.<path>`) на русском. */
export const NETSIM_I18N_RU: Readonly<Record<string, string>> = ru;
