import type { Choice, Question } from "@cryven/content-schema";
import { useState } from "react";
import { Keyboard, ScrollView, TextInput, View, useWindowDimensions } from "react-native";
import arp from "../../../../content/i18n/ru/questions.json";
import catalog from "./lessons.ru.json";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { Action, Copy, Panel } from "./Controls";
import { complete, isCorrect, quiz as arpQuiz, solution, type QuizState } from "./quizState";
import { previewAttempt, quizSummary, skipQuestion } from "./preview";

const questions: Record<string, string> = { ...arp, ...catalog.strings };
const text = (key: string) => questions[key]!;
const label = (choice: Choice) => text(choice.text_key);

function describe(q: Question, values: string[]) {
  if (q.type === "input") return values[0]!;
  const choices = q.type === "match" ? q.right : q.type === "order" ? q.items : q.options;
  return values.map((id, i) => {
    const value = label(choices.find(c => c.id === id)!);
    if (q.type === "match") return t("quiz.pair", { field: label(q.left[i]!), value });
    if (q.type === "order") return t("quiz.item", { n: i + 1, value });
    return value;
  }).join("\n");
}

function Explanation({ q, values }: { q: Question; values?: string[] }) {
  const references = q.source.split("; ").filter(part => /^(RFC |IEEE )/.test(part));
  return <Panel>
    {values && <Copy>{t("quiz.yours", { value: describe(q, values) })}</Copy>}
    {(!values || !isCorrect(q, values)) && <Copy>{t("quiz.correct", { value: describe(q, solution(q)) })}</Copy>}
    <Copy>{text(q.explanation_key)}</Copy>
    {!!references.length && <Copy muted>{references.join("; ")}</Copy>}
  </Panel>;
}

function Choices({ q, draft, change }: { q: Question; draft: string[]; change: (ids: string[]) => void }) {
  const theme = useTheme();
  if (q.type === "input") return <TextInput value={draft[0] ?? ""} onChangeText={value => change([value])}
    accessibilityLabel={t(q.answer.kind === "number" ? "quiz.numberAnswer" : "quiz.mac")} placeholder={q.placeholder_key && text(q.placeholder_key)}
    maxLength={32} autoCorrect={false} autoCapitalize="none" returnKeyType="done"
    placeholderTextColor={theme.muted}
    style={{ fontSize: 17, backgroundColor: theme.sim.deviceFill, color: theme.text, borderRadius: 16, padding: 16 }} />;
  if (q.type === "match") {
    const field = q.left[draft.length];
    const remaining = q.right.filter(c => !draft.includes(c.id)).reverse();
    return <>
      {field && <>
        <Copy>{t("quiz.match", { field: label(field) })}</Copy>
        {remaining.map(c => <Action key={c.id} label={label(c)} press={() => change([...draft, c.id])} />)}
      </>}
      {draft.length > 0 && <>
        <Action link label={t("quiz.undo")} press={() => change(draft.slice(0, -1))} />
        <Panel><Copy>{describe(q, draft)}</Copy></Panel>
      </>}
    </>;
  }
  return <>
    {q.type === "order" && <Copy muted>{t("quiz.order")}</Copy>}
    {(q.type === "order" ? q.items : q.options).map(c => {
      const n = draft.indexOf(c.id) + 1;
      return <Action key={c.id} selected={n > 0}
        label={q.type === "order" && n ? t("quiz.item", { n, value: label(c) }) : label(c)}
        press={() => change(q.type === "single" ? [c.id] : n ? draft.filter(id => id !== c.id) : [...draft, c.id])} />;
    })}
  </>;
}

export function Quiz({ initial, onSave, onFinish, bank: quiz = arpQuiz, returnToPath = false, preview = false }: {
  preview?: boolean;
  bank?: Question[]; returnToPath?: boolean;
  initial?: QuizState; onSave: (state: QuizState) => void; onFinish: (correct: number) => void;
}) {
  const [{ answers, feedback }, setState] = useState<QuizState>(initial ?? { answers: [], feedback: false });
  const [draft, change] = useState<string[]>([]);
  const [revealed, reveal] = useState(false);
  const { height, fontScale } = useWindowDimensions();
  const index = answers.length - Number(feedback);
  const q = quiz[index];
  const compact = height / fontScale < (preview ? 520 : 440) || (preview && q?.type === "input" && !feedback && !revealed);
  const { mistakes, score, skipped } = quizSummary(quiz, answers);
  const display = (next: QuizState) => {
    Keyboard.dismiss();
    reveal(false);
    setState(next);
    change([]);
    if (!preview) onSave(next);
  };
  const skip = () => display(skipQuestion(answers));
  const forward = () => {
    if (!q) return onFinish(score);
    if (revealed) return skip();
    display({ answers: feedback ? answers : [...answers, draft], feedback: !feedback });
  };
  const button = <View style={{ paddingVertical: 10 }}>
    {preview && q && (revealed ? <Action link label={t("preview.retry")} press={() => reveal(false)} /> :
      <View style={{ flexDirection: "row", gap: 6 }}>
        {!feedback && <View style={{ flex: 1 }}>
          <Action link label={t("preview.correct")}
            press={() => display({ answers: [...answers, solution(q)], feedback: true })} />
          <Action link label={t("preview.skip")} press={skip} />
        </View>}
        {answers.length < quiz.length && <View style={{ flex: 1.2 }}>
          {!feedback && <Action link label={t("preview.solution")} press={() => { Keyboard.dismiss(); reveal(true); }} />}
          <Action link label={t("preview.finish")} press={() => display(previewAttempt(quiz, answers))} />
        </View>}
      </View>)}
    <Action primary disabled={!!q && !feedback && !revealed && !complete(q, draft)} press={forward}
      label={t(!q ? (returnToPath ? "quiz.backPath" : "quiz.cards") :
        !feedback && !revealed ? "quiz.check" : index + 1 === quiz.length ? "quiz.results" : "learn.next")} />
  </View>;
  return <>
    <ScrollView key={index + ":" + (feedback || revealed)} style={{ flex: 1 }} automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingVertical: 18, gap: 14 }}>
      {q ? <>
        <Copy muted>{t("quiz.number", { n: index + 1, total: quiz.length })}</Copy>
        <Copy title>{t(revealed ? "preview.answer" : !feedback ? "learn.quiz" : mistakes.includes(index) ? "quiz.incorrect" : "learn.right")}</Copy>
        <Copy>{text(q.text_key)}</Copy>
        {feedback || revealed ? <Explanation q={q} values={answers[index]} /> : <Choices q={q} draft={draft} change={change} />}
      </> : <>
        <Copy title>{t("quiz.score", { n: score, total: quiz.length })}</Copy>
        {skipped > 0 && <Copy>{t("preview.skipped", { n: skipped })}</Copy>}
        {(mistakes.length > 0 || !skipped) && <Copy>{t(mistakes.length ? "quiz.review" : returnToPath ? "quiz.allCorrect" : "quiz.perfect")}</Copy>}
        {mistakes.map(i => <View key={i} style={{ gap: 12 }}>
          <Copy>{text(quiz[i]!.text_key)}</Copy>
          <Explanation q={quiz[i]!} values={answers[i]!} />
        </View>)}
      </>}
      {compact && button}
    </ScrollView>
    {!compact && button}
  </>;
}
