import type { FrameProtocol } from "./transmissions";

export const PROTOCOL_COLOR: Record<FrameProtocol, string> = {
  arp: "#d97706",
  icmp: "#2563eb",
  ipv4: "#7c3aed",
  other: "#64748b",
};

export const LAYER_BG: Record<string, string> = {
  ethernet: "#e0f2fe",
  arp: "#fef3c7",
  ipv4: "#ede9fe",
  icmp: "#dbeafe",
  data: "#f1f5f9",
  padding: "#f8fafc",
};

export const LAYER_TITLE: Record<string, string> = {
  ethernet: "Ethernet II",
  arp: "ARP",
  ipv4: "IPv4",
  icmp: "ICMP",
  data: "Данные",
  padding: "Дополнение",
};
