import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { t } from "../i18n";
import { useTheme } from "../theme";

const tabs = ["path", "practice", "reference", "profile"] as const;
export type Tab = typeof tabs[number];

function Icon({ tab, color }: { tab: Tab; color: string }) {
  const edge = { borderWidth: 2, borderColor: color };
  const dot = { width: 7, height: 7, borderRadius: 4, backgroundColor: color };
  return <View style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}>
    {tab === "profile" ? <>
      <View style={{ ...edge, width: 10, height: 10, borderRadius: 6 }} />
      <View style={{ ...edge, width: 20, height: 9, borderTopLeftRadius: 10, borderTopRightRadius: 10, marginTop: 2 }} />
    </> : tab === "reference" ? <View style={{ flexDirection: "row" }}>
      {[0, 1].map(n => <View key={n} style={{ ...edge, width: 11, height: 17, marginLeft: n ? -2 : 0,
        borderTopLeftRadius: n ? 5 : 2, borderTopRightRadius: n ? 2 : 5 }} />)}
    </View> : tab === "practice" ? <View style={{ ...edge, borderRadius: 12, width: 22, height: 22,
      justifyContent: "center", alignItems: "center" }}>
      <View style={{ borderLeftWidth: 8, borderLeftColor: color, borderTopWidth: 5, borderBottomWidth: 5,
        borderTopColor: "transparent", borderBottomColor: "transparent", marginLeft: 2 }} />
    </View> : <>
      <View style={{ ...dot, alignSelf: "flex-start" }} />
      <View style={{ ...edge, width: 17, height: 12, borderLeftWidth: 0, borderTopRightRadius: 7,
        borderBottomRightRadius: 7, marginVertical: -4 }} />
      <View style={{ ...dot, alignSelf: "flex-start" }} />
    </>}
  </View>;
}

export function Tabs({ active, select }: { active: Tab; select: (tab: Tab) => void }) {
  const { sim, muted } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  return <View style={{ flexDirection: "row", borderTopWidth: 1, borderColor: sim.track, justifyContent: "center" }}>
    {tabs.map(tab => {
      const current = tab === active;
      const color = current ? sim.accent : muted;
      return <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={t(`home.${tab}`)}
        accessibilityState={{ selected: current }} onPress={() => select(tab)}
        style={{ flex: 1, maxWidth: 160, alignItems: "center", justifyContent: "center", minHeight: 60, paddingVertical: 6, gap: 3 }}>
        <View style={{ backgroundColor: current ? sim.deviceFill : "transparent", paddingHorizontal: 14, paddingVertical: 2, borderRadius: 18 }}>
          <Icon tab={tab} color={color} />
        </View>
        <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}
          style={{ color, fontSize: width / fontScale < 360 ? 11 : 12, fontWeight: current ? "700" : "500" }}>
          {t(`home.${tab}`)}
        </Text>
      </Pressable>;
    })}
  </View>;
}
