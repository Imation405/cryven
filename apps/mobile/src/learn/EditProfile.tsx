import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { Action, Copy } from "./Controls";
import { budgets, goals, validDate, type Profile } from "./progress";

export function EditProfile({ profile, day, save, cancel }: {
  profile: Profile; day: string; save: (profile: Profile) => void; cancel: () => void;
}) {
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const [draft, change] = useState(profile);
  const [date, setDate] = useState(profile.exam.split("-").reverse().join("."));
  const exam = date.trim().split(".").reverse().join("-");
  const invalid = !!exam && (!/^\d{2}\.\d{2}\.\d{4}$/.test(date.trim()) ||
    !validDate(exam) || (exam !== profile.exam && exam < day));
  const narrow = Math.min(width, 620) / fontScale < 360;
  return <View style={{ flex: 1, width: "100%", maxWidth: 620, alignSelf: "center" }}>
    <View style={{ paddingHorizontal: 20, paddingVertical: 8, flexDirection: "row", flexWrap: "wrap",
      justifyContent: "space-between", alignItems: "center" }}>
      <Action link label={t("edit.cancel")} press={cancel} />
      <Action primary label={t("home.save")} disabled={invalid} press={() => save({ ...draft, exam })} />
    </View>
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, paddingTop: 10, paddingBottom: 36, gap: 18 }}>
      <Copy title>{t("edit.title")}</Copy>
      <View style={{ gap: 8 }}>
        <Copy>{t("home.daily")}</Copy>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {budgets.map(minutes => {
            const selected = draft.minutes === minutes;
            return <Pressable key={minutes} accessibilityRole="button" accessibilityState={{ selected }}
              onPress={() => change({ ...draft, minutes })}
              style={({ pressed }) => ({ flexGrow: 1, flexBasis: narrow ? "46%" : "22%", minHeight: 46,
                borderRadius: 16, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1,
                backgroundColor: selected ? theme.sim.accent : theme.sim.deviceFill })}>
              <Text style={{ color: selected ? theme.sim.onAccent : theme.text, fontSize: 16, fontWeight: "600" }}>
                {t("learn.minutes", { n: minutes })}
              </Text>
            </Pressable>;
          })}
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <Copy>{t("home.focus")}</Copy>
        {goals.map(goal => <Action key={goal} label={t(`learn.${goal}`)}
          selected={draft.goal === goal} press={() => change({ ...draft, goal })} />)}
      </View>
      <View style={{ gap: 8 }}>
        <Copy>{t("edit.level")}</Copy>
        {[false, true].map(familiar => <Action key={String(familiar)} label={t(familiar ? "learn.known" : "learn.new")}
          selected={draft.familiar === familiar} press={() => change({ ...draft, familiar })} />)}
      </View>
      <View style={{ gap: 8 }}>
        <Copy>{t("learn.date")}</Copy>
        <TextInput value={date} onChangeText={setDate} accessibilityLabel={t("learn.date")} maxLength={10}
          autoCorrect={false} clearButtonMode="while-editing" returnKeyType="done"
          placeholder={t("learn.format")} placeholderTextColor={theme.muted}
          style={{ backgroundColor: theme.sim.deviceFill, color: theme.text, fontSize: 17, padding: 16, borderRadius: 16 }} />
        {invalid && <View accessibilityRole="alert"><Copy>{t("learn.invalid")}</Copy></View>}
      </View>
    </ScrollView>
  </View>;
}
