import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import tracks from "../../../../content/i18n/ru/tracks.json";
import lessons from "../../../../content/i18n/ru/lessons.json";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { Action, Copy, Meter, Panel } from "./Controls";
import { route, totalLessons, type Topic } from "./course";
import { completedLessons, daily, missingResult, steps, xp, type Progress } from "./progress";
import { StudyMap } from "./StudyMap";
import { quiz } from "./quizState";

export function CoursePath({ p, day, study, open, practice, preview = false }: {
  preview?: boolean;
  p: Progress; day: string; study: (i: number) => void; open: (topic: Topic) => void; practice: () => void;
}) {
  const { sim, text, muted } = useTheme();
  const [expanded, expand] = useState(false);
  const plan = daily(p, day);
  const finished = p.unlocked === steps.length;
  const order = route(p.profile.goal, p.course);
  const next = finished && order.find(topic => !p.course?.[topic.id]?.finishedOn);
  const completed = completedLessons(p);
  const legacy = missingResult(p);
  const test = () => study(steps.indexOf("quiz"));
  const reviewing = p.attempt && !p.attempt.feedback && p.attempt.answers.length === quiz.length;
  return <>
    <Panel>
      {finished ? <>
        <View style={{ flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap" }}>
          <Copy muted>{t("course.stats", { n: completed, total: totalLessons })}</Copy>
          <Copy>{t("home.xp", { value: xp(p) })}</Copy>
        </View>
        <Meter fraction={completed / totalLessons} />
        {next ? <>
          <Copy muted>{t(p.course?.[next.id] ? "course.continue" : "course.suggest")}</Copy>
          <Copy title>{next.title}</Copy>
          <Copy muted>{t("course.detail", { module: next.module, minutes: next.minutes })}</Copy>
          <Action primary label={t(p.course?.[next.id] ? "course.resume" : "course.next")} press={() => open(next)} />
        </> : <>
          <Copy title>{t("course.complete")}</Copy>
          <Action primary label={t("course.free")} press={practice} />
        </>}
      </> : <>
        <Copy muted>{t("learn.today", { n: p.profile.minutes })}</Copy>
        <Copy>{t("learn.experience", { xp: xp(p), steps: p.unlocked, total: steps.length })}</Copy>
        <Copy>{plan.done ? t("learn.done") : t("learn.plan", { done: p.unlocked - plan.start, total: plan.end - plan.start })}</Copy>
        <Meter fraction={plan.done ? 1 : (p.unlocked - plan.start) / (plan.end - plan.start)} />
        <Action primary label={t(p.unlocked ? "learn.resume" : "learn.start")} press={() => study(p.unlocked)} />
      </>}
    </Panel>
    {(legacy || (p.unlocked > steps.indexOf("quiz") && p.attempt)) && <Panel>
      <Copy>{t(legacy ? (finished ? "course.legacy" : "course.noScore") : "course.arp")}</Copy>
      <Action link label={t(reviewing ? "course.testReview" : p.attempt ? "learn.continueQuiz" : "course.test")} press={test} />
    </Panel>}
    {finished && <><Copy title>{t("course.section")}</Copy><Copy muted>{t(`course.${p.profile.goal}`)}</Copy></>}
    {!finished && <>
      <Copy muted>{tracks["track.basics.title"]} · {tracks["track.basics.mod.ip-and-arp"]}</Copy>
      <Copy title>{lessons["les.arp-basics.title"]}</Copy>
      <StudyMap progress={p} study={study} preview={preview} />
      <Copy title>{t("course.section")}</Copy>
      <Copy muted>{t(`course.${p.profile.goal}`)}</Copy>
    </>}
    {finished && <Panel>
      <Copy>{lessons["les.arp-basics.title"]}</Copy>
      <Copy muted>{p.best === undefined ? t("course.arpPending") : t("course.arpScore", { correct: p.best })}</Copy>
      <Action link label={t(expanded ? "course.arpHide" : "course.arpDetails")} press={() => expand(!expanded)} />
    </Panel>}
    {finished && expanded && <>
      <StudyMap progress={p} study={study} preview={preview} />
      <Action label={t("learn.repeat")} press={() => study(0)} />
    </>}
    {order.map(topic => {
      const state = p.course?.[topic.id];
      const pending = !state?.finishedOn && topic !== next;
      const locked = pending && !preview;
      const status = pending ? t(preview ? "home.previewLesson" : "home.unavailable") : state?.finishedOn ?
        t("course.record", { n: state.best!, total: topic.questions.length }) : t(state ? "course.continue" : "course.available");
      return <Pressable key={topic.id} disabled={locked} accessibilityRole="button"
        accessibilityLabel={topic.title} accessibilityHint={status} accessibilityState={{ disabled: locked }}
        onPress={() => open(topic)}
        style={({ pressed }) => ({ padding: 18, borderRadius: 20, backgroundColor: sim.deviceFill, gap: 7,
          borderWidth: 1, borderColor: topic === next ? sim.accent : "transparent", opacity: pressed ? 0.7 : 1 })}>
        <Copy muted>{t("course.detail", { module: topic.module, minutes: topic.minutes })}</Copy>
        <Text style={{ color: locked ? muted : text, fontSize: 18, fontWeight: "600" }}>{topic.title}</Text>
        <Text style={{ color: locked ? muted : sim.accent, fontSize: 15 }}>{status}</Text>
      </Pressable>;
    })}
  </>;
}
