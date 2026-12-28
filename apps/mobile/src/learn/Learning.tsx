import { useEffect, useState } from "react";
import { AppState, Image, ScrollView, TextInput, View } from "react-native";
import tracks from "../../../../content/i18n/ru/tracks.json";
import lessons from "../../../../content/i18n/ru/lessons.json";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { SimulationScreen } from "../sim/SimulationView";
import { Action, Copy, Meter, Panel } from "./Controls";
import { Lesson } from "./Lesson";
import { About } from "./About";
import { Glossary } from "./Glossary";
import { ProfileView } from "./ProfileView";
import { StudyMap } from "./StudyMap";
import { Tabs, type Tab } from "./Tabs";
import { advance, budgets, daily, finishQuiz, goals, initial, restore, saveAttempt, steps, today, validDate, xp, type Progress } from "./progress";
import { read, write } from "./storage";

function load() {
  try {
    const raw = read();
    const progress = restore(raw);
    return { progress, error: raw !== null && !progress };
  } catch { return { progress: null, error: true }; }
}

type Screen = "welcome" | "goal" | "level" | "time" | "home" | "lesson" | "sim" | "freeSim" | "about";

export function Learning() {
  const theme = useTheme();
  const [{ progress: p, error }, update] = useState(load);
  const [screen, go] = useState<Screen>(p ? "home" : "welcome");
  const [tab, selectTab] = useState<Tab>("path");
  const [query, changeQuery] = useState("");
  const [profile, edit] = useState(p?.profile ?? initial);
  const [date, setDate] = useState(profile.exam.split("-").reverse().join("."));
  const [index, select] = useState(0);
  const [day, setDay] = useState(() => today());
  useEffect(() => {
    const refresh = () => setDay(today());
    const timer = setInterval(refresh, 30000);
    const sub = AppState.addEventListener("change", refresh);
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
  const save = (progress: Progress) => {
    try { write(JSON.stringify(progress)); update({ progress, error: false }); }
    catch { update({ progress, error: true }); }
  };
  const study = (i: number) => { select(i); go("lesson"); };
  const configure = () => {
    if (!p) return;
    edit(p.profile);
    setDate(p.profile.exam.split("-").reverse().join("."));
    go("goal");
  };
  const exam = date.trim().split(".").reverse().join("-");
  const invalid = !!exam && (!validDate(exam) || exam < day);
  const plan = p && daily(p, day);
  const finished = p?.unlocked === steps.length;
  const setup = (["goal", "level", "time"] as Screen[]).indexOf(screen);
  if (screen === "about") return <About back={() => go(p ? "home" : "welcome")} />;
  if (screen === "freeSim") return <>
    <View style={{ paddingHorizontal: 14 }}>
      <Action link label={t("home.backPractice")} press={() => go("home")} />
    </View>
    <SimulationScreen />
  </>;
  if (screen === "sim" && p) return <>
    <View style={{ paddingHorizontal: 14 }}>
      <Action link label={t(steps[index] === "watch" && p.visited ? "learn.returnDone" : "learn.return")} press={() => go("lesson")} />
    </View>
    <SimulationScreen onEnd={steps[index] === "watch" && !p.visited ? () => save({ ...p, visited: true }) : undefined} />
  </>;
  if (screen === "lesson" && p) return <Lesson key={index} progress={p} index={index} day={day}
    error={error} backLabel={t(`home.${tab}`)} back={() => go("home")} open={() => go("sim")}
    checkpoint={review => { if (index === p.unlocked) save({ ...p, review }); }}
    saveQuiz={attempt => save(saveAttempt(p, attempt))}
    next={score => {
      const updated = advance(score === undefined ? p : finishQuiz(p, score), index, today());
      if (updated !== p) save(updated);
      if (index + 1 === steps.length || (index === p.unlocked && index + 1 === daily(updated, updated.day).end)) {
        selectTab("path");
        go("home");
      } else study(index + 1);
    }} />;
  return <>
  <ScrollView key={screen + tab} style={{ flex: 1 }} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
    contentContainerStyle={{ flexGrow: 1, padding: 22, paddingBottom: 36, maxWidth: 620, width: "100%", alignSelf: "center", gap: 16 }}>
    {error && <Copy>{t("learn.fail")}</Copy>}
    {screen === "welcome" && <>
      <View style={{ flex: 1 }} />
      <Image source={require("../../assets/icon.png")} style={{ width: 90, height: 90, borderRadius: 22 }} />
      <Copy muted>{t("learn.brand")}</Copy>
      <Copy title>{t("learn.welcome")}</Copy>
      <Copy>{t("learn.pitch")}</Copy>
      <View style={{ flex: 1 }} />
      <Action primary label={t("learn.guest")} press={() => go("goal")} />
      <Copy muted>{t("learn.local")}</Copy>
    </>}
    {setup >= 0 && <>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Action link label={t("learn.back")} press={() => go(setup === 2 ? "level" : setup === 1 ? "goal" : p ? "home" : "welcome")} />
        <Copy muted>{t("learn.count", { n: setup + 1, total: 3 })}</Copy>
      </View>
      <Meter fraction={(setup + 1) / 3} />
      {screen === "goal" && <>
        <Copy title>{t("learn.goal")}</Copy>
        {goals.map(goal => <Action key={goal} label={t(`learn.${goal}`)}
          selected={profile.goal === goal} press={() => edit({ ...profile, goal })} />)}
      </>}
      {screen === "level" && <>
        <Copy title>{t("learn.level")}</Copy>
        {[false, true].map(familiar => <Action key={String(familiar)} label={t(familiar ? "learn.known" : "learn.new")}
          selected={profile.familiar === familiar} press={() => edit({ ...profile, familiar })} />)}
        <Copy>{t("learn.date")}</Copy>
        <TextInput value={date} onChangeText={setDate} accessibilityLabel={t("learn.date")} maxLength={10}
          placeholder={t("learn.format")} placeholderTextColor={theme.muted}
          style={{ backgroundColor: theme.sim.deviceFill, color: theme.text, fontSize: 17, padding: 16, borderRadius: 16 }} />
        {invalid && <Copy>{t("learn.invalid")}</Copy>}
      </>}
      {screen === "time" && <>
        <Copy title>{t("learn.time")}</Copy>
        {budgets.map(minutes => <Action key={minutes} label={t("learn.minutes", { n: minutes })}
          selected={profile.minutes === minutes} press={() => edit({ ...profile, minutes })} />)}
      </>}
      <View style={{ flex: 1 }} />
      <Action primary disabled={screen === "level" && invalid} label={t(setup === 2 ? (p ? "home.save" : "learn.show") : "learn.next")} press={() => {
        if (setup < 2) return go(setup ? "time" : "level");
        save({ ...(p ?? { day, start: 0, unlocked: 0, visited: false }), profile: { ...profile, exam } });
        go("home");
      }} />
    </>}
    {screen === "home" && tab === "path" && p && plan && <>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Copy title>{t("learn.path")}</Copy>
        <Action link label={t("learn.settings")} press={configure} />
      </View>
      <Panel>
        <Copy muted>{t("learn.today", { n: p.profile.minutes })}</Copy>
        <Copy>{t("learn.experience", { xp: xp(p), steps: p.unlocked, total: steps.length })}</Copy>
        {p.best !== undefined && <Copy muted>{t("learn.record", { correct: p.best })}</Copy>}
        <Copy>{finished ? t("learn.finished") : plan.done ? t("learn.done") :
          t("learn.plan", { done: p.unlocked - plan.start, total: plan.end - plan.start })}</Copy>
        <Meter fraction={plan.done ? 1 : (p.unlocked - plan.start) / (plan.end - plan.start)} />
        <Action primary label={t(finished ? "learn.repeat" : p.unlocked ? "learn.resume" : "learn.start")}
          press={() => study(finished ? 0 : p.unlocked)} />
        {p.unlocked > steps.indexOf("quiz") && (p.attempt || p.best === undefined) &&
          <Action link label={t(p.attempt ? "learn.continueQuiz" : "learn.newQuiz")} press={() => study(steps.indexOf("quiz"))} />}
      </Panel>
      <Copy muted>{tracks["track.basics.title"]} · {tracks["track.basics.mod.ip-and-arp"]}</Copy>
      <Copy title>{lessons["les.arp-basics.title"]}</Copy>
      <StudyMap unlocked={p.unlocked} study={study} />
    </>}
    {screen === "home" && tab === "practice" && <>
      <Copy title>{t("home.practice")}</Copy>
      <Panel>
        <Copy muted>{t("home.free")}</Copy>
        <Copy title>{t("learn.watch")}</Copy>
        <Copy>{t("home.hint")}</Copy>
        <Action primary label={t("home.startSim")} press={() => go("freeSim")} />
      </Panel>
      <Copy muted>{t("home.noCredit")}</Copy>
    </>}
    {screen === "home" && tab === "reference" &&
      <Glossary query={query} change={changeQuery} openLesson={() => study(0)} />}
    {screen === "home" && tab === "profile" && p &&
      <ProfileView p={p} day={day} configure={configure} about={() => go("about")} />}
    {(screen === "welcome" || (screen === "home" && tab === "path")) && <Action link label={t("about.title")} press={() => go("about")} />}
  </ScrollView>
  {screen === "home" && <Tabs active={tab} select={selectTab} />}
  </>;
}
