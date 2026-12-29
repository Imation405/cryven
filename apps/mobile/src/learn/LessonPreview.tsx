import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import lessons from "../../../../content/i18n/ru/lessons.json";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { SimulationScreen } from "../sim/SimulationView";
import { Action, Copy } from "./Controls";
import { Lesson } from "./Lesson";
import { TopicView } from "./TopicView";
import { topics, type Checkpoint, type Topic } from "./course";
import { initial, steps, today } from "./progress";
import { quiz } from "./quizState";
import { previewAttempt } from "./preview";

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  cell: { flexBasis: "45%", flexGrow: 1 },
});

// Этот экран не получает ни прогресс ученика, ни функцию записи в хранилище.
export function LessonPreview({ back }: { back: () => void }) {
  const { sim } = useTheme();
  const [selected, choose] = useState<Topic | "arp">();
  const [state, setState] = useState<Checkpoint>();
  const [watch, showSim] = useState(false);
  const menu = () => setState(undefined);
  const arpTitle = lessons["les.arp-basics.title"];
  const topic = selected === "arp" ? undefined : selected;
  const bank = topic?.questions ?? quiz;
  const test = topic?.blocks.length ?? steps.indexOf("quiz");
  const startQuiz = (index: number) => setState({ step: test, attempt: previewAttempt(bank, [], index) });
  const day = today();

  if (state) return <>
    <View style={{ alignItems: "center", padding: 5, backgroundColor: sim.highlight }}>
      <Copy>{t("preview.status")}</Copy>
    </View>
    {topic ? <TopicView preview topic={topic} state={state} save={setState} back={menu} error={false} /> :
      watch ? <>
        <View style={{ paddingHorizontal: 14 }}>
          <Action link label={t("learn.return")} press={() => showSim(false)} />
        </View>
        <SimulationScreen />
      </> :
      <Lesson preview key={state.step} day={day} index={state.step} error={false}
        progress={{ day, profile: initial, unlocked: state.step, start: 0, visited: false, attempt: state.attempt }}
        backLabel={t("preview.back")} back={menu} open={() => showSim(true)}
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
