// Цвета тем без React Native — их проверяют тесты (контраст).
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
    /** Панель времени: главная кнопка и значок на ней, дорожка шкалы и метки событий. */
    accent: string;
    onAccent: string;
    track: string;
    tick: string;
    /** Инспектор: фон байтов выбранного поля и байтов, изменённых маршрутизатором. */
    highlight: string;
    changed: string;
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
    packet: { arp: "#8b3dff", icmp: "#0a9fbd", ipv4: "#c8741f", ethernet: "#7d8796", unknown: "#7d8796", drop: "#e5484d" },
    accent: "#2f6fde",
    onAccent: "#ffffff",
    track: "#d5dbe5",
    tick: "#7d8796",
    highlight: "#cfe0ff",
    changed: "#ffe2bf",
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
    accent: "#7aa7ff",
    onAccent: "#0b1220",
    track: "#343b4a",
    tick: "#8a93a5",
    highlight: "#23406f",
    changed: "#5a3a12",
  },
};

export const THEMES = { light: LIGHT, dark: DARK } as const;
