import { Text, View } from "react-native";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { Action, Copy, Meter, Panel } from "./Controls";
import { daily, steps, xp, type Progress } from "./progress";
import { quiz } from "./quizState";

export function ProfileView({ p, day, configure, about }: {
  p: Progress; day: string; configure: () => void; about: () => void;
}) {
  const theme = useTheme();
  const plan = daily(p, day);
  const target = plan.end - plan.start;
  const done = p.unlocked - plan.start;
  const { minutes, familiar, goal, exam } = p.profile;
  return <>
    <Copy title>{t("home.profile")}</Copy>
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
    {target > 0 ? <>
      <Meter fraction={Math.min(1, done / target)} />
      <Copy muted>{t(done > target ? "home.extra" : "home.steps", { done, total: target })}</Copy>
    </> : <Copy muted>{t("home.noMore")}</Copy>}
    <Action label={t("home.settings")} press={configure} />
    <Copy title>{t("home.stats")}</Copy>
    <Panel>
      <Copy>{t("home.mastery", { n: Math.round(p.unlocked * 100 / steps.length) })}</Copy>
      <Meter fraction={p.unlocked / steps.length} />
      <Copy>{p.best === undefined ? t("home.noResult") :
        t("home.skill", { percent: Math.round(100 * p.best / quiz.length) })}</Copy>
      <Copy muted>{t("learn.xpRule")}</Copy>
    </Panel>
    <Action link label={t("about.title")} press={about} />
    <Copy muted>{t("learn.local")}</Copy>
  </>;
}
