import { useEffect, useState } from "react";
import { AppState, Image, Platform, ScrollView, TextInput, View } from "react-native";
import Constants from "expo-constants";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { SimulationScreen } from "../sim/SimulationView";
import { Action, Copy, Meter, Panel, PreviewStatus } from "./Controls";
import { Lesson } from "./Lesson";
import { About } from "./About";
import { Glossary } from "./Glossary";
import { ProfileView } from "./ProfileView";
import { EditProfile } from "./EditProfile";
import { CoursePath } from "./CoursePath";
import { TopicView } from "./TopicView";
import { LessonPreview } from "./LessonPreview";
import { IPv4Trainer } from "./IPv4Trainer";
import { previewAvailable } from "./preview";
import type { Topic } from "./course";
import { Tabs, type Tab } from "./Tabs";
import { advance, budgets, daily, finishQuiz, goals, initial, restore, saveAttempt, steps, today, validDate, type Progress } from "./progress";
import { read, readDeveloper, write, writeDeveloper } from "./storage";

function load() {
  try {
    const raw = read();
    const progress = restore(raw);
    return { progress, error: raw !== null && !progress };
  } catch { return { progress: null, error: true }; }
}

const allowPreview = __DEV__ || previewAvailable(Platform.OS, Constants.platform?.ios?.buildNumber,
  Platform.OS === "web" && typeof location !== "undefined" ? location.hostname : undefined);

type Screen = "welcome" | "goal" | "level" | "time" | "home" | "lesson" | "sim" | "freeSim" |
  "about" | "edit" | "topic" | "preview" | "ipv4" | "previewIPv4";

export function Learning() {
  const theme = useTheme();
  const [{ progress: p, error }, update] = useState(load);
  const [developer, setDeveloper] = useState(() => {
    try { return { enabled: allowPreview && !!p && readDeveloper(), error: false }; }
    catch { return { enabled: false, error: true }; }
  });
  const debug = allowPreview && developer.enabled;
  const toggle = (enabled: boolean) => {
    try {
      writeDeveloper(enabled);
      setDeveloper({ enabled, error: false });
    } catch { setDeveloper({ enabled, error: true }); }
  };
  const [screen, go] = useState<Screen>(p ? "home" : "welcome");
  const [tab, selectTab] = useState<Tab>("path");
  const [query, changeQuery] = useState("");
  const [profile, edit] = useState(p?.profile ?? initial);
  const [date, setDate] = useState(profile.exam.split("-").reverse().join("."));
  const [topic, setTopic] = useState<Topic>();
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
  const configure = () => go("edit");
  const home = () => go("home");
  const exam = date.trim().split(".").reverse().join("-");
  const invalid = !!exam && (!validDate(exam) || exam < day);
  const setup = (["goal", "level", "time"] as Screen[]).indexOf(screen);
  if (screen === "preview" && allowPreview) return <LessonPreview back={home} />;
  // Отладочный проход получает начальный шаг без доступа к записи прогресса.
  if (debug && p) {
    const backLabel = t(`home.${tab}`);
    if (screen === "topic" && topic) return <LessonPreview back={home}
      entry={{ topic, state: p.course?.[topic.id] ?? { step: 0 }, backLabel }} />;
    if (screen === "lesson") return <LessonPreview back={home}
      entry={{ state: { step: index, attempt: p.attempt }, profile: p.profile, review: p.review, backLabel }} />;
  }
  if (screen === "ipv4" || (screen === "previewIPv4" && allowPreview)) {
    return <IPv4Trainer preview={debug || screen === "previewIPv4"} back={home} />;
  }
  if (screen === "edit" && p) return <EditProfile profile={p.profile} day={day} cancel={home}
    save={profile => { save({ ...p, profile }); home(); }} />;
  if (screen === "topic" && topic && p) return <TopicView topic={topic} state={p.course?.[topic.id] ?? { step: 0 }}
    save={state => save({ ...p, course: { ...p.course, [topic.id]: state } })} back={home} error={error} />;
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
      if (index + 1 === steps.length || (score !== undefined && p.unlocked === steps.length) ||
          (index === p.unlocked && index + 1 === daily(updated, updated.day).end)) {
        selectTab("path");
        go("home");
      } else study(index + 1);
    }} />;
  return <>
  {debug && screen === "home" && <PreviewStatus />}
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
        <Action link label={t("learn.back")} press={() => go(setup === 2 ? "level" : setup === 1 ? "goal" : "welcome")} />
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
      <Action primary disabled={screen === "level" && invalid} label={t(setup === 2 ? "learn.show" : "learn.next")} press={() => {
        if (setup < 2) return go(setup ? "time" : "level");
        save({ day, start: 0, unlocked: 0, visited: false, profile: { ...profile, exam } });
        go("home");
      }} />
    </>}
    {screen === "home" && tab === "path" && p && <>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Copy title>{t("learn.path")}</Copy>
        <Action link label={t("learn.settings")} press={configure} />
      </View>
      <CoursePath p={p} day={day} study={study} preview={debug} practice={() => selectTab("practice")}
        open={next => {
          if (!debug && !p.course?.[next.id]) save({ ...p, course: { ...p.course, [next.id]: { step: 0 } } });
          setTopic(next);
          go("topic");
        }} />
    </>}
    {screen === "home" && tab === "practice" && <>
      <Copy title>{t("home.practice")}</Copy>
      <Panel>
        <Copy title>{t("ipv4.summary")}</Copy>
        <Copy>{t("ipv4.description")}</Copy>
        <Action primary label={t("ipv4.title")} press={() => go("ipv4")} />
      </Panel>
      <Panel>
        <Copy muted>{t("home.free")}</Copy>
        <Copy title>{t("learn.watch")}</Copy>
        <Copy>{t("home.hint")}</Copy>
        <Action primary label={t("home.startSim")} press={() => go("freeSim")} />
      </Panel>
      <Copy muted>{t("home.noCredit")}</Copy>
      {allowPreview && <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
        {!debug && <Action link label={t("ipv4.debug")} press={() => go("previewIPv4")} />}
        <Action link label={t("preview.title")} press={() => go("preview")} />
      </View>}
    </>}
    {screen === "home" && tab === "reference" &&
      <Glossary query={query} change={changeQuery} openLesson={() => study(0)} />}
    {screen === "home" && tab === "profile" && p &&
      <ProfileView p={p} day={day} test={() => study(steps.indexOf("quiz"))} configure={configure} about={() => go("about")}
        developer={allowPreview ? { ...developer, toggle } : undefined} />}
    {(screen === "welcome" || (screen === "home" && tab === "path")) && <Action link label={t("about.title")} press={() => go("about")} />}
  </ScrollView>
  {screen === "home" && <Tabs active={tab} select={selectTab} />}
  </>;
}
