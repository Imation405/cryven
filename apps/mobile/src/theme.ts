import { useColorScheme } from "react-native";
import { THEMES, type Theme } from "./palette";

export { THEMES, type Theme };

/** Цвета светлой или тёмной темы — по настройке системы. */
export function useTheme(): Theme {
  return useColorScheme() === "dark" ? THEMES.dark : THEMES.light;
}
