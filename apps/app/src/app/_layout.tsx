import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React from "react";
import { LangProvider, useLang } from "@/lib/lang";
import { colors } from "@/lib/theme";

function Root() {
  const { t } = useLang();
  return (
    <Stack screenOptions={{ headerTintColor: "#fff", headerStyle: { backgroundColor: colors.teal }, headerTitleStyle: { fontWeight: "600" } }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="river/[id]" options={{ title: t("gauge") }} />
      <Stack.Screen name="more/help" options={{ title: t("help") }} />
      <Stack.Screen name="more/about" options={{ title: t("about") }} />
      <Stack.Screen name="more/get-around" options={{ title: t("getAround") }} />
    </Stack>
  );
}

export default function Layout() {
  return (
    <LangProvider>
      <StatusBar style="light" />
      <Root />
    </LangProvider>
  );
}
