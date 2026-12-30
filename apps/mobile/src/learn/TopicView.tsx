import { useState } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { t } from "../i18n";
import { SimulationScreen } from "../sim/SimulationView";
import { Action, Copy, Meter, Panel } from "./Controls";
import { Quiz } from "./Quiz";
import { ReadText } from "./ReadText";
import { recordAttempt, type Checkpoint, type Topic } from "./course";
import { today } from "./progress";

type Target = { view: "packet" | "ladder"; seq: number };
export function TopicView({ topic, state, save, back, backLabel = t("home.path"), error, preview = false }: {
  preview?: boolean;
  backLabel?: string;
  topic: Topic; state: Checkpoint; save: (state: Checkpoint) => void; back: () => void; error: boolean;
}) {
  const [sim, show] = useState<Target | "scheme" | null>(null);
  const { height, fontScale } = useWindowDimensions();
  const compact = height / fontScale < 440;
  const { step, card = 0, shown } = state;
  const block = topic.blocks[step];
  const count = topic.blocks.length;
  const item = topic.cards[card]!;
  const last = card === topic.cards.length - 1;
  if (sim) return <>
    <View style={{ paddingHorizontal: 14 }}>
      <Action link label={t("learn.return")} press={() => show(null)} />
    </View>
    <SimulationScreen startAt={sim === "scheme" ? undefined : sim} />
  </>;
  const forward = () => {
    if (block) save({ ...state, step: step + 1 });
    else if (!shown) save({ ...state, card, shown: true });
    else if (!last) save({ ...state, card: card + 1, shown: false });
    else {
      save({ step: 0, best: state.best, finishedOn: state.finishedOn ?? today() });
      back();
    }
  };
  const footer = <View style={{ paddingVertical: 10, gap: 6 }}>
    <Action primary label={t(block ? (step + 1 === count ? "course.quiz" : "learn.next") :
      !shown ? "learn.flip" : last ? "learn.finish" : "learn.next")} press={forward} />
    {block && step > 0 && <Action link label={t("course.previous")} press={() => save({ ...state, step: step - 1 })} />}
  </View>;
  return <View style={{ flex: 1, width: "100%", maxWidth: 620, alignSelf: "center", paddingHorizontal: 20 }}>
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
      <Action link label={backLabel} press={back} />
      {preview && step !== count && step !== count - 1 &&
        <Action link label={t("course.quiz")} press={() => save({ step: count })} />}
      <Copy muted>{t("learn.step", { n: step + 1, total: count + 2 })}</Copy>
    </View>
    <Meter fraction={(step + 1) / (count + 2)} />
    {error && <Copy>{t("learn.fail")}</Copy>}
    {step === count ? <Quiz bank={topic.questions} initial={state.attempt} preview={preview}
      onSave={attempt => save(recordAttempt(topic, state, attempt))}
      onFinish={score => save({ ...state, best: Math.max(state.best ?? 0, score), attempt: undefined, step: step + 1, card: 0 })} /> :
      <>
        <ScrollView key={step + ":" + card} style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 18, gap: 16 }}>
          <Copy muted>{step ? topic.title : topic.module}</Copy>
          {block ? <>
            {block.kind === "sim" ? <>
              <Copy title>{t("learn.watch")}</Copy>
              <Copy>{t("course.sim")}</Copy>
              <Action label={t("learn.open")} press={() => show("scheme")} />
            </> : block.kind === "text" ? <ReadText text={block.text} /> : <>
              <Copy title>{t(`course.${block.kind}`)}</Copy>
              <Panel><ReadText text={block.text} /></Panel>
            </>}
            {block.packets?.map(seq => <Action key={seq} label={t("course.packet", { seq: seq + 1 })}
              press={() => show({ view: "packet", seq })} />)}
            {block.ladder !== undefined && <Action label={t("course.ladder", { seq: block.ladder + 1 })}
              press={() => show({ view: "ladder", seq: block.ladder! })} />}
          </> : <>
            <Copy title>{t("learn.card", { n: card + 1 })}</Copy>
            <Panel><Copy>{item.front}</Copy>{shown && <Copy>{item.back}</Copy>}</Panel>
          </>}
          {compact && footer}
        </ScrollView>
        {!compact && footer}
      </>}
  </View>;
}
