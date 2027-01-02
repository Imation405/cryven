import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import lessons from "../../../../content/i18n/ru/lessons.json";
import { t } from "../i18n";
import { SimulationScreen } from "../sim/SimulationView";
import { Action, Copy, PreviewStatus } from "./Controls";
import { Lesson } from "./Lesson";
import { TopicView } from "./TopicView";
import { topics, type Checkpoint, type Topic } from "./course";
import { initial, steps, today, type Profile, type Review } from "./progress";
import { quiz } from "./quizState";
import { previewAttempt } from "./preview";

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  cell: { flexBasis: "45%", flexGrow: 1 },
});

// При входе с карты продолжаем с текущего шага. Все переходы остаются внутри экрана.
type Entry = { topic?: Topic; state: Checkpoint; backLabel: string; profile?: Profile; review?: Review };

export function LessonPreview({ back, entry }: { back: () => void; entry?: Entry }) {
  const [selected, choose] = useState<Topic | "arp" | undefined>(entry?.topic);
  const [state, setState] = useState<Checkpoint | undefined>(entry?.state);
  const [watch, showSim] = useState(false);
  const menu = entry ? back : () => setState(undefined);
  const backLabel = entry?.backLabel ?? t("preview.back");
  const arpTitle = lessons["les.arp-basics.title"];
  const topic = selected === "arp" ? undefined : selected;
  const bank = topic?.questions ?? quiz;
  const test = topic?.blocks.length ?? steps.indexOf("quiz");
  const startQuiz = (index: number) => setState({ step: test, attempt: previewAttempt(bank, [], index) });
  const day = today();

  if (state) return <>
    <PreviewStatus />
    {topic ? <TopicView preview topic={topic} state={state} save={setState} backLabel={backLabel} back={menu} error={false} /> :
      watch ? <>
        <View style={{ paddingHorizontal: 14 }}>
          <Action link label={t("learn.return")} press={() => showSim(false)} />
        </View>
        <SimulationScreen />
      </> :
      <Lesson preview key={state.step} day={day} index={state.step} error={false}
        progress={{ day, profile: entry?.profile ?? initial, unlocked: state.step, start: 0, visited: false,
          attempt: state.attempt ?? entry?.state.attempt, review: entry?.review }}
        backLabel={backLabel} back={menu} open={() => showSim(true)}
        jumpToQuiz={() => setState({ step: test })}
        checkpoint={() => {}} saveQuiz={() => {}}
        next={() => state.step + 1 === steps.length ? menu() : setState({ step: state.step + 1 })} />}
  </>;

  return <ScrollView key={selected ? "jump" : "list"} contentContainerStyle={{
    width: "100%", maxWidth: 620, alignSelf: "center", padding: 22, gap: 12, paddingBottom: 36,
  }}>
    {selected ? <>
      <Action link label={t("preview.all")} press={() => choose(undefined)} />
      <Copy muted>{t("preview.status")}</Copy>
      <Copy title>{topic?.title ?? arpTitle}</Copy>
      <View style={styles.grid}>
        <View style={styles.cell}><Action label={t("preview.start")} press={() => setState({ step: 0 })} /></View>
        <View style={styles.cell}><Action primary label={t("course.quiz")} press={() => startQuiz(0)} /></View>
        <View style={styles.cell}><Action label={t("quiz.results")} press={() => startQuiz(bank.length)} /></View>
        <View style={styles.cell}><Action label={t("quiz.cards")} press={() => setState({ step: test + 1 })} /></View>
      </View>
      <Copy>{t("preview.jump")}</Copy>
      <View style={styles.grid}>
        {bank.map((q, i) => <View key={q.id} style={styles.cell}>
          <Action label={t("preview.question", { n: i + 1 })} press={() => startQuiz(i)} />
        </View>)}
      </View>
      <Copy muted>{t("preview.explain")}</Copy>
    </> : <>
      <Action link label={t("home.backPractice")} press={back} />
      <Copy title>{t("preview.title")}</Copy>
      <Copy muted>{t("preview.hint")}</Copy>
      <Action label={arpTitle} press={() => choose("arp")} />
      {topics.map(item => <Action key={item.id} label={item.title} press={() => choose(item)} />)}
    </>}
  </ScrollView>;
}
