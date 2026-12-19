import { useColorScheme } from "react-native";
import type { PacketColor } from "./sim/playback";

export interface Theme {
  background: string;
  text: string;
  muted: string;
  /** Схема симуляции. */
  sim: {
    link: string;
    deviceFill: string;
    deviceStroke: string;
    /** Цвет точки-пакета: по протоколу кадра; drop — отброшенный. */
    packet: Record<PacketColor, string>;
  };
}

const LIGHT: Theme = {
  background: "#ffffff",
  text: "#1b1b1b",
  muted: "#5c5c5c",
  sim: {
    link: "#a3adbd",
    deviceFill: "#eef2f8",
    deviceStroke: "#4c5d78",
    packet: { arp: "#8b3dff", icmp: "#0a9fbd", ipv4: "#d9822b", ethernet: "#7d8796", unknown: "#7d8796", drop: "#e5484d" },
  },
};

const DARK: Theme = {
  background: "#121212",
  text: "#f2f2f2",
  muted: "#b0b0b0",
  sim: {
    link: "#4a5263",
    deviceFill: "#1e2330",
    deviceStroke: "#9aaac4",
    packet: { arp: "#b388ff", icmp: "#3ad6f5", ipv4: "#ffb15c", ethernet: "#a4adbb", unknown: "#a4adbb", drop: "#ff6b6f" },
  },
};

/** Цвета светлой или тёмной темы — по настройке системы. */
export function useTheme(): Theme {
  return useColorScheme() === "dark" ? DARK : LIGHT;
}

export const THEMES = { light: LIGHT, dark: DARK } as const;
