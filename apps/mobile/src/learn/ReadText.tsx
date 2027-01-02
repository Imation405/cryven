import { Text, View } from "react-native";
import { useTheme } from "../theme";
import { reading } from "./reading";

function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    i % 2 === 0 ? part : part.startsWith("**") ?
      <Text key={i} style={{ fontWeight: "700" }}>{part.slice(2, -2)}</Text> :
      <Text key={i} style={{ fontWeight: "600" }}>{part.slice(1, -1)}</Text>);
}

export function ReadText({ text }: { text: string }) {
  const theme = useTheme();
  return <View style={{ gap: 14 }}>
    {reading(text).map(({ kind, text, marker }, i) => {
      const title = kind === "title" || kind === "section";
      const size = kind === "title" ? 27 : title ? 22 : 17;
      return <View key={i} style={{ flexDirection: "row", gap: 8,
        ...(kind === "row" && { backgroundColor: theme.sim.deviceFill, padding: 14, borderRadius: 16 }) }}>
        {marker && <Text style={{ color: theme.sim.accent, fontSize: 17, lineHeight: 24, fontWeight: "700" }}>{marker}</Text>}
        <Text accessibilityRole={title ? "header" : undefined} style={{ flex: 1, color: theme.text,
          fontWeight: title ? "700" : "400", fontSize: size, lineHeight: size + 7 }}>{inline(text)}</Text>
      </View>;
    })}
  </View>;
}
