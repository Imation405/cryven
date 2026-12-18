import { useColorScheme } from "react-native";

export interface Theme {
  background: string;
  text: string;
  muted: string;
}

const LIGHT: Theme = { background: "#ffffff", text: "#1b1b1b", muted: "#5c5c5c" };
const DARK: Theme = { background: "#121212", text: "#f2f2f2", muted: "#b0b0b0" };

/** Цвета светлой или тёмной темы — по настройке системы. */
export function useTheme(): Theme {
  return useColorScheme() === "dark" ? DARK : LIGHT;
}
