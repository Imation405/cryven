import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { DotsDemo } from "./demo/DotsDemo";
import { t } from "./i18n";
import { useTheme } from "./theme";

export default function App() {
  const theme = useTheme();
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
          <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">{t("demo.title")}</Text>
          <Text style={[styles.hint, { color: theme.muted }]}>{t("demo.hint")}</Text>
          <DotsDemo />
          <StatusBar style="auto" />
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 22, fontWeight: "600", paddingHorizontal: 16, paddingTop: 12 },
  hint: { fontSize: 14, paddingHorizontal: 16, paddingTop: 4 },
});
