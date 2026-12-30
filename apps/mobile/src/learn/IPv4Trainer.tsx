import { useState } from "react";
import { Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { Action, Copy, Panel, PreviewStatus } from "./Controls";
import { evaluate, fields, levels, problem, promptText, reveal, skills, type PracticeSkill } from "./ipv4";

type Exercise = { task: ReturnType<typeof problem>; number: number };

export function IPv4Trainer({ preview, back }: { preview: boolean; back: () => void }) {
  const { sim, text } = useTheme();
  const [skill, select] = useState<PracticeSkill>("ipv4_network");
  const [level, choose] = useState<typeof levels[number]>(1);
  const [current, setCurrent] = useState<Exercise>();
  const next = () => setCurrent({
    task: problem(skill, level, Date.now(), current?.task), number: (current?.number ?? 0) + 1,
  });
  return <View style={{ flex: 1, width: "100%", maxWidth: 620, alignSelf: "center" }}>
    {preview && <PreviewStatus />}
    <View style={{ paddingHorizontal: 18 }}>
      <Action link label={t(current ? "ipv4.settings" : "home.backPractice")}
        press={() => current ? setCurrent(undefined) : back()} />
    </View>
    {current ? <ExerciseView key={current.number} current={current} skill={skill} preview={preview} next={next} /> :
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 6, gap: 18 }}>
        <Copy title>{t("ipv4.title")}</Copy>
        <View style={{ gap: 7 }}>
          <Copy muted>{t("ipv4.topic")}</Copy>
          {skills.map(item => <Action key={item} label={t(`ipv4.${item}`)}
            selected={item === skill} press={() => select(item)} />)}
        </View>
        <View style={{ gap: 8 }}>
          <Copy>{t("ipv4.difficulty")}</Copy>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {levels.map(n => <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: n === level }}
              accessibilityLabel={t("ipv4.level", { n })} onPress={() => choose(n)}
              style={({ pressed }) => ({ flexGrow: 1, flexBasis: 44, minHeight: 46, borderRadius: 14,
                alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1,
                backgroundColor: n === level ? sim.accent : sim.deviceFill })}>
              <Text style={{ color: n === level ? sim.onAccent : text, fontWeight: "600", fontSize: 17 }}>{n}</Text>
            </Pressable>)}
          </View>
          <Copy muted>{t(`ipv4.level${level}`)}</Copy>
        </View>
        <Action primary label={t("ipv4.start")} press={next} />
      </ScrollView>}
  </View>;
}

function ExerciseView({ current, skill, preview, next }: {
  current: Exercise; skill: PracticeSkill; preview: boolean; next: () => void;
}) {
  const { task, number } = current;
  const theme = useTheme();
  const inputs = fields(task);
  const [draft, setDraft] = useState<string[]>(() => inputs.map(() => ""));
  const [result, show] = useState<ReturnType<typeof evaluate> | ReturnType<typeof reveal>>();
  const attempt = result && "correct" in result ? result : undefined;
  function submit(answer: string[] | "preview") {
    Keyboard.dismiss();
    show(evaluate(task, answer));
  }
  return <ScrollView key={result ? "feedback" : "answer"} automaticallyAdjustKeyboardInsets
    keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingTop: 6, paddingBottom: 36, gap: 16 }}>
    <Copy muted>{t("ipv4.task", { n: number, level: task.difficulty })}</Copy>
    <Copy title>{t(`ipv4.${skill}`)}</Copy>
    <Copy>{promptText(task)}</Copy>
    {result ? <>
      <Panel>
        {attempt && <>
          <Copy title>{t(attempt.correct ? "learn.right" : "quiz.incorrect")}</Copy>
          <Copy>{t("quiz.yours", { value: attempt.submitted })}</Copy>
        </>}
        {!attempt?.correct && <Copy>{t("quiz.correct", { value: result.expected })}</Copy>}
      </Panel>
      <Action primary label={t("ipv4.next")} press={next} />
      {!attempt?.correct && <Action label={t("ipv4.retry")} press={() => show(undefined)} />}
      <Copy>{t("ipv4.steps")}</Copy>
      {result.steps.map((line, i) => <View key={i} style={{ flexDirection: "row", gap: 10 }}>
        <Text style={{ color: theme.sim.accent, fontWeight: "600", fontSize: 17, lineHeight: 24 }}>{i + 1}</Text>
        <View style={{ flex: 1, gap: 5 }}>
          {/* Двоичные адреса — отдельной строкой, на узком экране по два октета. */}
          {line.split(/((?:[01]{8}\.){3}[01]{8})[.,]?/g).map((part, j) => j % 2 ?
            <Text key={j} style={{ fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
              color: theme.sim.accent, fontSize: 14, lineHeight: 20 }}>
              {part.slice(0, 18) + "\u200b" + part.slice(18)}
            </Text> : part.trim() && <Copy key={j}>{part.trim()}</Copy>)}
        </View>
      </View>)}
    </> : <>
      {inputs.map((field, i) => <View key={field} style={{ gap: 6 }}>
        <Copy muted>{t(`ipv4.${field}`)}</Copy>
        <TextInput value={draft[i]} onChangeText={value => {
          setDraft(values => values.map((old, j) => i === j ? value : old));
          show(undefined);
        }} accessibilityLabel={t(`ipv4.${field}`)} autoCorrect={false} autoCapitalize="none"
          inputMode={field === "count" || field === "prefix" ? "numeric" : "decimal"} maxLength={32} returnKeyType="done"
          placeholder={t(field === "prefix" ? "ipv4.bits" : field === "count" ? "ipv4.integer" : "ipv4.dotted")}
          placeholderTextColor={theme.muted} clearButtonMode="while-editing"
          style={{ backgroundColor: theme.sim.deviceFill, color: theme.text, fontSize: 17, padding: 16, borderRadius: 16 }} />
      </View>)}
      {result === null && <View accessibilityRole="alert"><Copy>{t("ipv4.invalid")}</Copy></View>}
      <Action primary label={t("quiz.check")} disabled={draft.some(v => !v.trim())} press={() => submit(draft)} />
      {preview && <View style={{ gap: 6 }}>
        <Action label={t("preview.correct")} press={() => submit("preview")} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
          <Action link label={t("preview.solution")} press={() => { Keyboard.dismiss(); show(reveal(task)); }} />
          <Action link label={t("preview.skip")} press={() => { Keyboard.dismiss(); next(); }} />
        </View>
      </View>}
    </>}
  </ScrollView>;
}
