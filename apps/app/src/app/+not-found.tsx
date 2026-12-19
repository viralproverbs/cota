import { Link, Stack } from "expo-router";
import React from "react";
import { Text } from "react-native";
import { Screen } from "@/components/ui";
import { colors } from "@/lib/theme";

export default function NotFound() {
  return (
    <>
      <Stack.Screen options={{ title: "Cota" }} />
      <Screen title="404">
        <Link href="/" style={{ color: colors.teal, fontSize: 16 }}>
          <Text>Volver al mapa</Text>
        </Link>
      </Screen>
    </>
  );
}
