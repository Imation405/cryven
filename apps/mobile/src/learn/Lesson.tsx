import { useState } from "react";
import { checkAnswer, type Question } from "@cryven/content-schema";
import question from "../../../../content/questions/basics/arp/arp-request-destination.json";
import questions from "../../../../content/i18n/ru/questions.json";
import cards from "../../../../content/i18n/ru/cards.json";
import deck from "../../../../content/cards/basics-arp.json";
import arp from "../i18n/arp.json";
import { t } from "../i18n";
import { Action, Copy, Panel } from "./Controls";
import { daily, steps, type Progress } from "./progress";

export function Lesson({ progress, index, day, open, next }: {
  progress: Progress; index: number; day: string; open: () => void; next: () => void;
}) {
  const [answer, choose] = useState("");
  const [card, setCard] = useState(0);
  const [shown, flip] = useState(false);
  const item = deck.cards[card]!;
  const step = steps[index]!;
  const correct = checkAnswer(question as Question, answer);
  const last = card === deck.cards.length - 1;
  return <>
    <Copy muted>{t("learn.step", { n: index + 1, total: steps.length })}</Copy>
    <Copy title>{t(`learn.${step}`)}</Copy>
    {step === "intro" && <>
      {!progress.profile.familiar && <Panel><Copy>{arp.simple}</Copy></Panel>}
      <Copy>{arp.intro}</Copy>
    </>}
    {step === "watch" && <>
      <Copy>{t("learn.task")}</Copy>
      <Panel><Copy>{t(`learn.${daily(progress, day).focus}`)}</Copy></Panel>
      <Action primary label={t("learn.open")} press={open} />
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
        <Copy>{t(correct ? "learn.right" : "learn.wrong")}</Copy>
        <Copy>{questions["q.arp-request-destination.explanation"]}</Copy>
      </Panel>}
    </>}
    {step === "review" && <>
      <Copy muted>{t("learn.card", { n: card + 1 })}</Copy>
      <Panel>
        <Copy>{cards[item.front_key as keyof typeof cards]}</Copy>
        {shown && <Copy>{cards[item.back_key as keyof typeof cards]}</Copy>}
      </Panel>
      {!shown && <Action primary label={t("learn.flip")} press={() => flip(true)} />}
    </>}
    {(step !== "watch" || progress.visited) && (step !== "quiz" || correct) && (step !== "review" || shown) &&
      <Action primary label={t(step === "review" && last ? "learn.finish" : "learn.next")} press={() => {
        if (step === "review" && !last) { setCard(card + 1); flip(false); }
        else next();
      }} />}
  </>;
}
