import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import React from "react";
import type { ColorValue } from "react-native";
import { useLang } from "@/lib/lang";
import { colors } from "@/lib/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];
function icon(name: IconName) {
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} color={String(color)} size={size} />;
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
        headerStyle: { backgroundColor: colors.teal },
        headerTintColor: "#fff",
        headerTitleStyle: { fontWeight: "600" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t("tabMap"), tabBarIcon: icon("map-outline") }} />
      <Tabs.Screen name="places" options={{ title: t("tabPlaces"), tabBarIcon: icon("home-outline") }} />
      <Tabs.Screen name="river" options={{ title: t("tabRiver"), tabBarIcon: icon("water-outline") }} />
      <Tabs.Screen name="history" options={{ title: t("tabHistory"), tabBarIcon: icon("time-outline") }} />
      <Tabs.Screen name="more" options={{ title: t("tabMore"), tabBarIcon: icon("ellipsis-horizontal-circle-outline") }} />
    </Tabs>
  );
}
