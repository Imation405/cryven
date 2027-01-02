import { ApiError } from "../api/session";
import { useState, useEffect } from "react";
import { checkCatalog, savedCatalog } from "./catalog";
import { Platform, Switch, Text, View } from "react-native";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { Action, Copy, Meter, Panel } from "./Controls";
import { completedLessons, daily, missingResult, steps, xp, type Progress } from "./progress";
import { topics, totalLessons } from "./course";
import { quiz } from "./quizState";

function CatalogCheck() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const remaining = Math.ceil((until - now) / 1000);
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= until) setUntil(0);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  async function check(mode: "once" | "saved" | "logout") {
    setBusy(true);
    setMessage(t("home.apiPending"));
    try {
      const platform = Platform.OS === "android" ? "android" : "ios";
      const result = mode === "once" ? await checkCatalog(platform) : await savedCatalog(platform, mode === "logout");
      if (!result) return setMessage(t("home.apiClosed"));
      setMessage(t("home.apiReady", result));
    } catch (error) {
      if (error instanceof ApiError && error.status === 429 && error.retryAfter) {
        const current = Date.now();
        setNow(current);
        setUntil(current + error.retryAfter * 1000);
        setMessage("");
      } else {
        setMessage(t(error instanceof ApiError && error.status === 503 ? "home.apiUnavailable" : "home.apiFailed"));
      }
    } finally {
      setBusy(false);
    }
  }
  return <>
    <Action link label={t("home.apiCheck")} press={() => check("once")} disabled={busy || remaining > 0} />
    <Action link label={t("home.apiSaved")} press={() => check("saved")} disabled={busy || remaining > 0} />
    <Action link label={t("home.apiLogout")} press={() => check("logout")} disabled={busy || remaining > 0} />
    {remaining > 0 && <Copy>{t("home.apiWait", { seconds: remaining })}</Copy>}
    {!!message && <Copy>{message}</Copy>}
  </>;
}

export function ProfileView({ p, day, configure, about, test, developer }: {
  developer?: { enabled: boolean; error: boolean; toggle: (enabled: boolean) => void };
  p: Progress; day: string; configure: () => void; about: () => void; test: () => void;
}) {
  const theme = useTheme();
  const plan = daily(p, day);
  const target = plan.end - plan.start;
  const done = p.unlocked - plan.start;
  const completed = completedLessons(p);
  const extra = Object.values(p.course ?? {}).filter(s => s.finishedOn === day).length;
  const { minutes, familiar, goal, exam } = p.profile;
  return <>
    <Copy title>{t("home.profile")}</Copy>
    {developer && <Panel>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
        <View style={{ flex: 1 }}><Copy>{t("home.developer")}</Copy></View>
        <Switch accessibilityLabel={t("home.developer")} value={developer.enabled}
          trackColor={{ true: theme.sim.accent, false: theme.sim.track }} onValueChange={developer.toggle} />
      </View>
      <Copy muted>{t("home.developerHint")}</Copy>
      {__DEV__ && developer.enabled && (Platform.OS === "ios" || Platform.OS === "android") && <CatalogCheck />}
      {developer.error && <View accessibilityRole="alert"><Copy>{t("home.developerError")}</Copy></View>}
    </Panel>}
    <Panel>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
        <Copy>{t("home.guest")}</Copy>
        <Text style={{ fontSize: 24, fontWeight: "700", color: theme.sim.accent }}>{t("home.xp", { value: xp(p) })}</Text>
      </View>
      <Copy muted>{t("home.focus")}</Copy>
      <Copy>{t(`learn.${goal}`)}</Copy>
      <Copy muted>{t(familiar ? "learn.known" : "learn.new")}</Copy>
      {!!exam && <Copy>{t("home.exam", { date: exam.split("-").reverse().join(".") })}</Copy>}
    </Panel>
    <Copy title>{t("home.daily")}</Copy>
    <Copy>{t("home.budget", { minutes })}</Copy>
    {target > 0 && <>
      <Meter fraction={Math.min(1, done / target)} />
      <Copy muted>{t(done > target ? "home.extra" : "home.steps", { done, total: target })}</Copy>
    </>}
    {completed > 0 && <Copy muted>{t("course.today", { n: extra + Number(p.day === day && p.unlocked === steps.length) })}</Copy>}
    <Action label={t("home.settings")} press={configure} />
    <Copy title>{t("home.stats")}</Copy>
    <Panel>
      <Copy>{t("course.stats", { n: completed, total: totalLessons })}</Copy>
      <Meter fraction={completed / totalLessons} />
      <Copy>{p.unlocked === steps.length ? t("course.arpDone") : t("course.arpStep", { n: p.unlocked })}</Copy>
      {missingResult(p) ? <>
        <Copy muted>{t("course.noScore")}</Copy>
        <Action link label={t(p.attempt ? "learn.continueQuiz" : "course.test")} press={test} />
      </> : <Copy muted>{p.best === undefined ? t("home.noResult") :
        t("home.skill", { percent: Math.round(100 * p.best / quiz.length) })}</Copy>}
      {topics.map(topic => {
        const state = p.course?.[topic.id];
        if (!state) return null;
        return <View key={topic.id} style={{ gap: 4 }}>
          <Copy>{topic.title}</Copy>
          <Copy muted>{state.best === undefined ? t("course.continue") :
            t("course.record", { n: state.best, total: topic.questions.length })}</Copy>
        </View>;
      })}
      <Copy muted>{t("learn.xpRule")}</Copy>
    </Panel>
    <Action link label={t("about.title")} press={about} />
    <Copy muted>{t("learn.local")}</Copy>
  </>;
}
