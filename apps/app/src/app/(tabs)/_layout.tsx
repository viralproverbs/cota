import { Tabs } from "expo-router";
import React from "react";
import type { ColorValue } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useLang } from "@/lib/lang";
import { colors } from "@/lib/theme";

/* Tab icons as inline SVG (24 px grid, 1.8 px strokes): the Ionicons font is 390 KB and would load on every first
   open just for these five glyphs. Paths are simple outlines in the Ionicons spirit. */
const ICONS: Record<string, React.ReactNode> = {
  map: <Path d="M3 6.5 9 4l6 2.5 6-2.5v13l-6 2.5L9 17l-6 2.5zM9 4v13M15 6.5v13" />,
  home: <Path d="M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5M10 20v-6h4v6" />,
  water: <Path d="M12 3.5c3.5 4.5 6 7.8 6 11a6 6 0 0 1-12 0c0-3.2 2.5-6.5 6-11zM9 14.5a3 3 0 0 0 3 3" />,
  time: <><Circle cx="12" cy="12" r="8.5" /><Path d="M12 7.5V12l3 2" /></>,
  more: <><Circle cx="12" cy="12" r="8.5" /><Circle cx="8" cy="12" r="1" fill="currentColor" /><Circle cx="12" cy="12" r="1" fill="currentColor" /><Circle cx="16" cy="12" r="1" fill="currentColor" /></>,
};

function icon(name: keyof typeof ICONS) {
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={String(color)} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" color={String(color)} accessibilityElementsHidden importantForAccessibility="no">
        {ICONS[name]}
      </Svg>
    );
  }
  TabIcon.displayName = `TabIcon(${name})`;
  return TabIcon;
}

export default function TabsLayout() {
  const { t } = useLang();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.teal,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 12 },
        tabBarAllowFontScaling: true,
        headerStyle: { backgroundColor: colors.teal },
        headerTintColor: "#fff",
        headerTitleStyle: { fontWeight: "600" },
        headerTitleAllowFontScaling: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: t("tabMap"), tabBarIcon: icon("map") }} />
      <Tabs.Screen name="places" options={{ title: t("tabPlaces"), tabBarIcon: icon("home") }} />
      <Tabs.Screen name="river" options={{ title: t("tabRiver"), tabBarIcon: icon("water") }} />
      <Tabs.Screen name="history" options={{ title: t("tabHistory"), tabBarIcon: icon("time") }} />
      <Tabs.Screen name="more" options={{ title: t("tabMore"), tabBarIcon: icon("more") }} />
    </Tabs>
  );
}
