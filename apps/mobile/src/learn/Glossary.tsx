import { Keyboard, Text, TextInput, View } from "react-native";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { Action, Copy, Panel } from "./Controls";
import { searchTerms, tagName, tags } from "./searchTerms";

export function Glossary({ query, change, openLesson }: {
  query: string; change: (q: string) => void; openLesson: () => void;
}) {
  const theme = useTheme();
  const matches = searchTerms(query);
  return <>
    <Copy title>{t("glossary.title")}</Copy>
    <TextInput value={query} onChangeText={change} maxLength={96} accessibilityLabel={t("glossary.search")}
      placeholder={t("glossary.placeholder")} placeholderTextColor={theme.muted}
      autoCapitalize="none" autoCorrect={false} returnKeyType="search" onSubmitEditing={Keyboard.dismiss}
      style={{ minHeight: 48, padding: 14, fontSize: 16, borderRadius: 16, backgroundColor: theme.sim.deviceFill, color: theme.text }} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      {tags.map(tag => {
        const name = tagName(tag);
        const selected = [tag, name.toLowerCase()].includes(query.trim().toLowerCase());
        return <View key={tag} style={{ maxWidth: "100%" }}>
          <Action label={name} selected={selected}
            press={() => { Keyboard.dismiss(); change(selected ? "" : name); }} />
        </View>;
      })}
      {!!query && <View style={{ maxWidth: "100%" }}>
        <Action link label={t("glossary.clear")} press={() => change("")} />
      </View>}
    </View>
    {!matches.length && <View accessibilityLiveRegion="polite"><Copy>{t("glossary.empty")}</Copy></View>}
    {matches.map(term => <Panel key={term.id}>
      <Text accessibilityRole="header" style={{ fontSize: 21, fontWeight: "700", color: theme.text }}>{term.title}</Text>
      <Copy muted>{term.english}</Copy>
      <Copy>{term.definition}</Copy>
      <Copy muted>{term.tags.join(" · ")}</Copy>
      {term.hasLesson && <Action link label={t("glossary.lesson")} press={() => { Keyboard.dismiss(); openLesson(); }} />}
    </Panel>)}
  </>;
}
