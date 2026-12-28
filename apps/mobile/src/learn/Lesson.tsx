import { useState } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { checkAnswer, type Question } from "@cryven/content-schema";
import question from "../../../../content/questions/basics/arp/arp-request-destination.json";
import questions from "../../../../content/i18n/ru/questions.json";
import cards from "../../../../content/i18n/ru/cards.json";
import deck from "../../../../content/cards/basics-arp.json";
import arp from "../i18n/arp.json";
import { t } from "../i18n";
import { Action, Copy, Meter, Panel } from "./Controls";
import { daily, resumeReview, steps, type Progress, type Review } from "./progress";

export function Lesson({ progress, index, day, open, next, back, checkpoint, error }: {
  error: boolean; back: () => void; checkpoint: (r: Review) => void;
  progress: Progress; index: number; day: string; open: () => void; next: () => void;
}) {
  const [answer, choose] = useState("");
  const [{ card, shown }, setReview] = useState(() => resumeReview(progress, deck.cards.length));
  const change = (r: Review) => { setReview(r); checkpoint(r); };
  const { height, fontScale } = useWindowDimensions();
  const compact = height / fontScale < 440;
  const item = deck.cards[card]!;
  const step = steps[index]!;
  const correct = checkAnswer(question as Question, answer);
  const last = card === deck.cards.length - 1;
  const footer = <View style={{ gap: 8, paddingVertical: 10 }}>
    {step === "quiz" && !!answer && <View accessibilityLiveRegion="polite">
      <Copy>{t(correct ? "learn.right" : "learn.wrong")}</Copy>
    </View>}
    {step === "watch" && !progress.visited ?
      <Action primary label={t("learn.open")} press={open} /> :
      step === "review" && !shown ?
      <Action primary label={t("learn.flip")} press={() => change({ card, shown: true })} /> :
      (step !== "quiz" || correct) &&
      <Action primary label={t(step === "review" && last ? "learn.finish" : "learn.next")} press={() => {
        if (step === "review" && !last) change({ card: card + 1, shown: false });
        else next();
      }} />}
  </View>;
  return <View style={{ flex: 1, width: "100%", maxWidth: 620, alignSelf: "center", paddingHorizontal: 20 }}>
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
      <Action link label={t("learn.path")} press={back} />
      <Copy muted>{t("learn.step", { n: index + 1, total: steps.length })}</Copy>
    </View>
    <Meter fraction={(index + 1) / steps.length} />
    <ScrollView key={card} style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 18, gap: 16 }}>
    {error && <Copy>{t("learn.fail")}</Copy>}
    <Copy title>{t(`learn.${step}`)}</Copy>
    {step === "intro" && <>
      {!progress.profile.familiar && <Panel><Copy>{arp.simple}</Copy></Panel>}
      <Copy>{arp.intro}</Copy>
    </>}
    {step === "watch" && <>
      <Copy>{t(progress.visited ? "learn.passed" : "learn.task")}</Copy>
      <Panel><Copy>{t(`learn.${daily(progress, day).focus}`)}</Copy></Panel>
      {progress.visited && <Action label={t("learn.replay")} press={open} />}
    </>}
    {step === "gateway" && <>
      <Copy>{arp.gateway}</Copy>
      <Panel><Copy>{progress.profile.goal === "ccna" ? arp.exam : arp.mistake}</Copy></Panel>
      <Action label={t("learn.open")} press={open} />
    </>}
    {step === "quiz" && <>
      <Copy>{questions["q.arp-request-destination.text"]}</Copy>
      {question.options.map(opt => <Action key={opt.id} label={questions[opt.text_key as keyof typeof questions]}
        selected={answer === opt.id} press={() => choose(opt.id)} />)}
      {!!answer && <Panel>
        <Copy>{questions["q.arp-request-destination.explanation"]}</Copy>
      </Panel>}
    </>}
    {step === "review" && <>
      <Copy muted>{t("learn.card", { n: card + 1 })}</Copy>
      <Panel>
        <Copy>{cards[item.front_key as keyof typeof cards]}</Copy>
        {shown && <Copy>{cards[item.back_key as keyof typeof cards]}</Copy>}
      </Panel>
    </>}
    {compact && footer}
    </ScrollView>
    {!compact && footer}
  </View>;
}
