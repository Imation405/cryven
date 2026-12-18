// Коды причин этапа 0. Текст каждого — ключ `reason.<CODE>` в i18n/ru.json,
// параметры подставляются по имени: {ip}, {vlan}, {out}.

export const REASON_CODES = [
  // действия сценария
  "PING_START",
  "PING_DONE",
  "PING_TIMEOUT",
  // хост и маршрутизатор: выбор пути
  "ROUTE_LOCAL_SUBNET",
  "ROUTE_VIA_GATEWAY",
  "RT_ROUTE_FOUND",
  "RT_LPM_CHOSEN",
  "RT_NO_ROUTE",
  "RT_FORWARD",
  "RT_TTL_EXPIRED",
  // ARP
  "ARP_CACHE_MISS",
  "ARP_REQUEST_SENT",
  "ARP_REQUEST_FOR_ME",
  "ARP_REQUEST_NOT_FOR_ME",
  "ARP_REPLY_SENT",
  "ARP_REPLY_RECEIVED",
  "ARP_NO_REPLY",
  // коммутатор
  "SW_MAC_LEARNED",
  "SW_MAC_REFRESHED",
  "SW_FLOOD_BROADCAST",
  "SW_FLOOD_UNKNOWN_DST",
  "SW_FORWARD_KNOWN_DST",
  "SW_FILTER_SAME_PORT",
  // ICMP
  "ICMP_ECHO_REQUEST_SENT",
  "ICMP_ECHO_REQUEST_RECEIVED",
  "ICMP_ECHO_REPLY_SENT",
  "ICMP_ECHO_REPLY_RECEIVED",
  "ICMP_TIME_EXCEEDED_SENT",
  "ICMP_TIME_EXCEEDED_RECEIVED",
  "ICMP_UNREACHABLE_SENT",
  "ICMP_UNREACHABLE_RECEIVED",
  "ICMP_IGNORED",
  // приём кадра
  "FRAME_NOT_FOR_ME",
  "FRAME_BAD_CHECKSUM",
  "LINK_DOWN",
  "HOST_NO_FORWARD",
  "PROTO_UNSUPPORTED",
] as const;

export type ReasonCode = (typeof REASON_CODES)[number];

const KNOWN = new Set<string>(REASON_CODES);

export function isReasonCode(code: string): code is ReasonCode {
  return KNOWN.has(code);
}
