import type { Reason } from "@cryven/netsim";

/** Подставляет параметры причины в шаблон `reason.<CODE>`; массивы — через запятую. */
export function formatReason(reason: Reason, dict: Readonly<Record<string, string>>): string {
  const template = dict[`reason.${reason.code}`];
  if (template === undefined) return reason.code;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = reason.params[name];
    if (v === undefined) return whole;
    return Array.isArray(v) ? v.join(", ") : String(v);
  });
}
