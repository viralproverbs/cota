/** Native entry for the place picker: the MapLibre picker is web-only for now (PlacePicker.web.tsx). */
import React from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import type { MapForecast } from "@cota/data";
import type { Key } from "@cota/i18n";
import { colors, radius, space } from "@/lib/theme";

export interface PickedPlace {
  label: string;
  lat: number;
  lon: number;
  cell: { code: number; ground: number; chBin: number; pond: boolean } | null;
}

export interface PickerProps {
  initial: [number, number] | null; // [lng, lat]
  forecast: MapForecast;
  onSave: (p: PickedPlace) => void;
  onCancel: () => void;
  t: (k: Key, vars?: Record<string, string | number>) => string;
}

export default function PlacePicker({ onCancel, t }: PickerProps) {
  return (
    <Modal visible animationType="slide" onRequestClose={onCancel}>
      <View style={styles.root}>
        <Text style={styles.p}>{t("pickerNative")}</Text>
        <Pressable onPress={onCancel} accessibilityRole="button" style={styles.btn}>
          <Text style={styles.btnText}>{t("cancel")}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: space.lg, gap: space.md, justifyContent: "center" },
  p: { fontSize: 16, lineHeight: 23, color: colors.ink, textAlign: "center" },
  btn: { alignSelf: "center", backgroundColor: colors.chip, borderRadius: radius, paddingHorizontal: 18, minHeight: 44, justifyContent: "center" },
  btnText: { color: colors.ink, fontWeight: "600" },
});
