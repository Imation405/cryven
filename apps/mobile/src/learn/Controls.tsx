import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { t } from "../i18n";
import { useTheme } from "../theme";

export function Copy({ children, title, muted }: { children: ReactNode; title?: boolean; muted?: boolean }) {
  const theme = useTheme();
  return <Text accessibilityRole={title ? "header" : undefined} style={{
    color: muted ? theme.muted : theme.text, fontSize: title ? 28 : muted ? 15 : 17,
    fontWeight: title ? "700" : "400", lineHeight: title ? 34 : 24,
  }}>{children}</Text>;
}

export function Action({ label, press, primary, selected, disabled, link }: {
  label: string; press: () => void; primary?: boolean; selected?: boolean; disabled?: boolean; link?: boolean;
}) {
  const { sim, text, muted } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }}
    disabled={disabled} onPress={press} style={({ pressed }) => ({
      minHeight: 46, justifyContent: "center", paddingVertical: 11, paddingHorizontal: link ? 4 : 16,
      borderRadius: 16, opacity: pressed ? 0.7 : 1,
      backgroundColor: link ? "transparent" : disabled ? sim.deviceFill : primary ? sim.accent : selected ? sim.highlight : sim.deviceFill,
    })}>
    <Text style={{ color: disabled ? muted : primary ? sim.onAccent : link ? sim.accent : text,
      fontSize: 16, fontWeight: "600", textAlign: primary ? "center" : "left" }}>{selected ? "✓  " : ""}{label}</Text>
  </Pressable>;
}

export function PreviewStatus() {
  const { sim } = useTheme();
  return <View style={{ backgroundColor: sim.highlight, padding: 5, alignItems: "center" }}>
    <Copy>{t("preview.status")}</Copy>
  </View>;
}

export function Panel({ children }: { children: ReactNode }) {
  const { sim } = useTheme();
  return <View style={{ padding: 18, borderRadius: 22, gap: 12, backgroundColor: sim.deviceFill }}>{children}</View>;
}

export function Meter({ fraction }: { fraction: number }) {
  const { sim } = useTheme();
  return <View style={{ height: 7, backgroundColor: sim.track, borderRadius: 5 }}>
    <View style={{ height: 7, borderRadius: 5, width: `${100 * fraction}%`, backgroundColor: sim.accent }} />
  </View>;
}
