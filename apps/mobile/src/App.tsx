import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { DotsDemo } from "./demo/DotsDemo";
import { t } from "./i18n";
import { SimulationScreen } from "./sim/SimulationView";
import { useTheme } from "./theme";

const TABS = ["sim", "demo"] as const;
type Tab = (typeof TABS)[number];

export default function App() {
  const theme = useTheme();
  const [tab, setTab] = useState<Tab>("sim");
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
          <View style={styles.tabs} accessibilityRole="tablist">
            {TABS.map((k) => (
              <Pressable
                key={k}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === k }}
                onPress={() => setTab(k)}
                style={[styles.tab, { borderBottomColor: tab === k ? theme.text : "transparent" }]}
              >
                <Text style={[styles.tabText, { color: tab === k ? theme.text : theme.muted }]}>{t(`tabs.${k}`)}</Text>
              </Pressable>
            ))}
          </View>
          {tab === "sim" ? (
            <SimulationScreen />
          ) : (
            <View style={styles.root}>
              <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">{t("demo.title")}</Text>
              <Text style={[styles.hint, { color: theme.muted }]}>{t("demo.hint")}</Text>
              <DotsDemo />
            </View>
          )}
          <StatusBar style="auto" />
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabs: { flexDirection: "row", paddingHorizontal: 8 },
  tab: { paddingHorizontal: 8, paddingVertical: 10, borderBottomWidth: 2 },
  tabText: { fontSize: 15, fontWeight: "600" },
  title: { fontSize: 22, fontWeight: "600", paddingHorizontal: 16, paddingTop: 12 },
  hint: { fontSize: 14, paddingHorizontal: 16, paddingTop: 4 },
});
