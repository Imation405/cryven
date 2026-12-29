import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { useRef, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { t } from "../i18n";
import { Action, Copy, Panel } from "./Controls";

type Status = "idle" | "checking" | "current" | "available" | "downloading" | "ready" |
  "restarting" | "rollbackAvailable" | "rollback" | "error" | "reloadError";

function UpdatePanel() {
  const native = Updates.useUpdates();
  const [status, setStatus] = useState<Status>("idle");
  const lock = useRef(false);
  const pending = native.isUpdatePending || status === "ready" || status === "rollback";
  const rollback = status === "rollback" || native.downloadedUpdate?.type === Updates.UpdateInfoType.ROLLBACK;
  const active = native.isRestarting || status === "restarting" ? "restarting" :
    native.isDownloading || status === "downloading" ? "downloading" :
    native.isChecking || native.isStartupProcedureRunning || status === "checking" ? "checking" : null;
  const message = active ?? (status === "reloadError" ? status :
    pending ? (rollback ? "rollback" : "ready") : status);
  const action = pending ? (rollback ? "restore" : "install") :
    status === "rollbackAvailable" ? "confirmRollback" : status === "available" ? "download" : "check";

  // Отдельное подтверждение для перезапуска, в том числе после фоновой загрузки.
  async function run() {
    if (active || lock.current) return;
    lock.current = true;
    try {
      if (pending) {
        setStatus("restarting");
        await Updates.reloadAsync();
      } else if (status === "available" || status === "rollbackAvailable") {
        setStatus("downloading");
        const result = await Updates.fetchUpdateAsync();
        setStatus(result.isRollBackToEmbedded ? "rollback" : result.isNew ? "ready" : "current");
      } else {
        setStatus("checking");
        const result = await Updates.checkForUpdateAsync();
        setStatus(result.isRollBackToEmbedded ? "rollbackAvailable" : result.isAvailable ? "available" : "current");
      }
    } catch {
      setStatus(pending ? "reloadError" : "error");
    } finally {
      lock.current = false;
    }
  }

  return <>
    {message !== "idle" && <View accessibilityLiveRegion="polite">
      <Copy>{t(`about.${message}`)}</Copy>
    </View>}
    <Action primary label={t(`about.${action}`)} disabled={!!active} press={run} />
  </>;
}

export function About({ back }: { back: () => void }) {
  const version = Constants.expoConfig?.version;
  // В отличие от конфигурации обновления это номер из Info.plist установленного приложения.
  const build = Constants.platform?.ios?.buildNumber ?? Constants.platform?.android?.versionCode;
  const date = Updates.createdAt;
  return <ScrollView contentContainerStyle={{
    width: "100%", maxWidth: 620, alignSelf: "center", gap: 18, padding: 22,
  }}>
    <Action link label={t("learn.back")} press={back} />
    <Copy title>{t("about.title")}</Copy>
    <Panel>
      <Copy>{t("learn.brand")}</Copy>
      {version && <Copy>{t("about.version", { version })}</Copy>}
      {build != null && <Copy>{t("about.build", { number: build })}</Copy>}
      <Copy>{t("about.release", { release: "B1.4.1" })}</Copy>
      {date && Number.isFinite(date.getTime()) &&
        <Copy>{t("about.date", { date: date.toLocaleDateString("ru-RU") })}</Copy>}
      {!!Updates.channel && <Copy muted>{t("about.channel", { channel: Updates.channel })}</Copy>}
    </Panel>
    {Platform.OS === "web" ? <Copy>{t("about.web")}</Copy> :
      Updates.isEnabled && Updates.channel ? <UpdatePanel /> : <Copy>{t("about.unavailable")}</Copy>}
  </ScrollView>;
}
