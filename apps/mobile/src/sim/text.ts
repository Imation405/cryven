// Тексты для экрана симуляции: причина события из словаря ядра и время симуляции по-русски.
import type { Reason } from "@cryven/netsim";
import { t } from "../i18n";
import type { FrameSummary } from "./plan";

/** Шаблон `reason.<CODE>` с параметрами; массив — через запятую; нет шаблона — сам код. */
export function formatReason(reason: Reason, dict: Readonly<Record<string, string>>): string {
  const template = dict[`reason.${reason.code}`];
  if (template === undefined) return reason.code;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (!Object.hasOwn(reason.params, name)) return whole;
    const v = reason.params[name]!;
    return Array.isArray(v) ? v.join(", ") : String(v);
  });
}

/** Число с запятой и без лишних нулей: 1.310 → «1,31». */
function decimal(v: number, digits: number): string {
  return v.toFixed(digits).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "").replace(".", ",");
}

/** Время симуляции: до 1 мс — в микросекундах, до 1 с — в миллисекундах, дальше — в секундах. */
export function formatSimTime(us: number): string {
  const whole = Math.round(us);
  if (whole < 1000) return t("time.us", { n: whole });
  if (us < 1_000_000) return t("time.ms", { n: decimal(us / 1000, 3) });
  return t("time.s", { n: decimal(us / 1_000_000, 6) });
}

/** Подпись скорости: 0.25 → «0,25×». */
export function formatSpeed(speed: number): string {
  return t("sim.speed", { n: decimal(speed, 2) });
}

/** Подпись кадра на стрелке лестницы. */
export function frameLabel(s: FrameSummary): string {
  switch (s.kind) {
    case "arp":
      if (s.op === 1) return t("frame.arpRequest", { target: s.targetIp });
      if (s.op === 2) return t("frame.arpReply", { ip: s.senderIp, mac: s.senderMac });
      return t("frame.arpOther", { op: s.op });
    case "icmp":
      if (s.type === 8) return t("frame.icmpEchoRequest", { seq: s.seq });
      if (s.type === 0) return t("frame.icmpEchoReply", { seq: s.seq });
      if (s.type === 3) return t("frame.icmpUnreachable");
      if (s.type === 11) return t("frame.icmpTimeExceeded");
      return t("frame.icmpOther", { type: s.type });
    case "ipv4":
      return t("frame.ipv4", { src: s.src, dst: s.dst });
    case "ethernet":
      return t("frame.ethernet", { type: s.etherType.toString(16).padStart(4, "0") });
    case "unknown":
      return t("frame.unknown");
  }
}
