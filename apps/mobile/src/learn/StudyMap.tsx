import { Pressable, Text, View } from "react-native";
import { t } from "../i18n";
import { useTheme } from "../theme";
import { missingResult, steps, type Progress } from "./progress";

export function StudyMap({ progress, study, preview }: { progress: Progress; study: (i: number) => void; preview: boolean }) {
  const { text, muted, sim } = useTheme();
  const { unlocked } = progress;
  return <View>
    {steps.map((key, i) => {
      const noScore = key === "quiz" && missingResult(progress);
      const completed = i < unlocked && !noScore;
      const active = i === unlocked;
      const locked = i > unlocked && !preview;
      const label = t(`learn.${key}`);
      const status = t(noScore ? (progress.attempt ? "learn.continueQuiz" : "course.noScore") :
        completed ? "learn.completed" : active ? "home.active" : preview ? "home.previewLesson" : "home.unavailable");
      return <Pressable key={key} accessibilityRole="button" disabled={locked}
        accessibilityState={{ disabled: locked }} accessibilityHint={locked ? t("learn.locked") : status}
        accessibilityLabel={`${i + 1}. ${label}`} onPress={() => study(i)}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.65 : 1 })}>
        <View style={{ width: 40, alignSelf: "stretch", alignItems: "center", justifyContent: "center" }}>
          {i > 0 && <View style={{ position: "absolute", top: 0, bottom: "50%", width: 3,
            backgroundColor: locked ? sim.track : sim.accent }} />}
          {i < steps.length - 1 && <View style={{ position: "absolute", top: "50%", bottom: 0, width: 3,
            backgroundColor: completed ? sim.accent : sim.track }} />}
          <View style={{ borderRadius: 20, width: 36, height: 36, alignItems: "center", justifyContent: "center",
            backgroundColor: completed ? sim.accent : sim.deviceFill, borderColor: locked ? sim.track : sim.accent, borderWidth: 2 }}>
            <Text maxFontSizeMultiplier={1.3} style={{ color: completed ? sim.onAccent : active ? sim.accent : muted,
              fontSize: 16, fontWeight: "700" }}>{completed ? "✓" : i + 1}</Text>
          </View>
        </View>
        <View style={{ flex: 1, padding: 12, marginVertical: 3, borderRadius: 16,
          backgroundColor: active ? sim.deviceFill : "transparent", gap: 3 }}>
          <Text style={{ color: locked ? muted : text, fontSize: 17, fontWeight: "600" }}>{label}</Text>
          <Text style={{ color: active ? sim.accent : muted, fontSize: 14 }}>{status}</Text>
        </View>
      </Pressable>;
    })}
  </View>;
}
