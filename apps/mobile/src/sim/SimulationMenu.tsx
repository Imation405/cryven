import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { DotsDemo } from "../demo/DotsDemo";
import { t } from "../i18n";
import { useTheme } from "../theme";
import type { SchemeFps } from "./schemeFps";

export function SimulationMenu({ status, detail, report, onClose }: {
  status: string;
  detail: string;
  report: SchemeFps["report"];
  onClose: () => void;
}) {
  const [diagnostics, setDiagnostics] = useState(false);
  const theme = useTheme();
  const heading = [styles.heading, { color: theme.text }];
  const body = [styles.body, { color: theme.muted }];
  const action = [styles.action, { color: theme.sim.accent }];

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} supportedOrientations={["portrait", "landscape"]}>
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaProvider>
          <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
            <View style={[styles.bar, { borderBottomColor: theme.sim.track }]}>
              <Text style={heading} accessibilityRole="header">{t(diagnostics ? "demo.title" : "sim.menu")}</Text>
              <Pressable onPress={onClose} accessibilityRole="button" style={styles.button}>
                <Text style={action}>{t("sim.close")}</Text>
              </Pressable>
            </View>
            {diagnostics ? (
              <>
                <Text style={[body, styles.hint]}>{t("demo.hint")}</Text>
                <DotsDemo />
              </>
            ) : (
              <ScrollView contentContainerStyle={styles.content}>
                <View style={[styles.card, { backgroundColor: theme.sim.deviceFill }]}>
                  <Text style={heading}>{status}</Text>
                  {!!detail && <Text style={[styles.body, { color: theme.text }]}>{detail}</Text>}
                </View>
                <Text style={heading} accessibilityRole="header">{t("sim.controls")}</Text>
                <Text style={body}>{t("sim.hint")}</Text>
                <Text style={body}>{t("sim.controlsHint")}</Text>
                <Text style={[heading, styles.section]} accessibilityRole="header">{t("sim.diagnostics")}</Text>
                <Text style={body}>
                  {report ? t(report.previousRun ? "sim.schemeFpsPrevious" : "sim.schemeFps", {
                    fps: report.fps, worstMs: report.worstMs,
                  }) : t("sim.schemeFpsHint")}
                </Text>
                <Pressable style={styles.button} onPress={() => setDiagnostics(true)} accessibilityRole="button">
                  <Text style={action}>{t("demo.title")}</Text>
                </Pressable>
              </ScrollView>
            )}
          </SafeAreaView>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
  content: { padding: 18, gap: 12 },
  heading: { flexShrink: 1, fontSize: 18, fontWeight: "700" },
  body: { fontSize: 16, lineHeight: 23 },
  hint: { marginHorizontal: 16, marginTop: 12 },
  button: { minHeight: 44, justifyContent: "center" },
  action: { fontSize: 17, fontWeight: "600" },
  card: { padding: 16, gap: 8, marginBottom: 12, borderRadius: 16 },
  section: { marginTop: 14 },
});
