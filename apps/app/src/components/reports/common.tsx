/** Shared bits for the community reports: icons and colours per type, time-ago and distance wording. */
import Ionicons from "@expo/vector-icons/Ionicons";
import React from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import type { Key } from "@cota/i18n";
import { fmtNum } from "@cota/i18n";
import type { Depth, ReportType } from "@/lib/api";
import { useLang } from "@/lib/lang";
import { colors, space } from "@/lib/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

export const TYPE_ICON: Record<ReportType, IconName> = {
  street_flooded: "water-outline",
  road_closed: "ban-outline",
  bridge_overflow: "trail-sign-outline",
  sewage: "warning-outline",
  power_line: "flash-outline",
  need_help: "medkit-outline",
  shelter_status: "home-outline",
};

export const TYPE_KEY: Record<ReportType, Key> = {
  street_flooded: "rt_street_flooded",
  road_closed: "rt_road_closed",
  bridge_overflow: "rt_bridge_overflow",
  sewage: "rt_sewage",
  power_line: "rt_power_line",
  need_help: "rt_need_help",
  shelter_status: "rt_shelter_status",
};

export const DEPTH_KEY: Record<Depth, Key> = { ankle: "d_ankle", knee: "d_knee", waist: "d_waist", impassable: "d_impassable" };

/** Colour by type: orange = water on the way, red = people, violet = contamination or cables, teal = shelter. */
export function reportColor(type: ReportType): string {
  switch (type) {
    case "need_help":
      return colors.red;
    case "sewage":
    case "power_line":
      return "#7c3aed";
    case "shelter_status":
      return colors.teal;
    default:
      return colors.orange;
  }
}

export function useAgo() {
  const { t } = useLang();
  return (iso: string): string => {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
    if (min < 60) return t("agoMin", { n: min });
    if (min < 48 * 60) return t("agoH", { n: Math.round(min / 60) });
    return t("agoD", { n: Math.round(min / 1440) });
  };
}

export function useDistance() {
  const { t, lang } = useLang();
  return (km: number): string => (km < 1 ? t("distanceM", { d: Math.round(km * 1000 / 50) * 50 }) : t("distanceKm", { d: fmtNum(km, 1, lang) }));
}

/** The emergency numbers, as buttons that dial. Shown before any "need help" report. */
export function EmergencyCard() {
  const { t } = useLang();
  const call = (n: string) => Linking.openURL(`tel:${n}`).catch(() => undefined);
  return (
    <View style={styles.emergency} accessibilityRole="alert">
      <Text style={styles.emergencyTitle}>{t("needHelpFirst")}</Text>
      <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
        <Pressable onPress={() => call("911")} accessibilityRole="button" style={styles.callBtn}>
          <Ionicons name="call" size={18} color="#fff" />
          <Text style={styles.callText}>{t("helpPolice")}</Text>
        </Pressable>
        <Pressable onPress={() => call("132")} accessibilityRole="button" style={styles.callBtn}>
          <Ionicons name="flame" size={18} color="#fff" />
          <Text style={styles.callText}>{t("helpFire")}</Text>
        </Pressable>
      </View>
      <Text style={{ color: "#fff", fontSize: 13, lineHeight: 18 }}>{t("needHelpNote")}</Text>
    </View>
  );
}

export function TypeBadge({ type, size = 18 }: { type: ReportType; size?: number }) {
  return (
    <View style={[styles.badge, { backgroundColor: reportColor(type), width: size + 14, height: size + 14, borderRadius: (size + 14) / 2 }]}>
      <Ionicons name={TYPE_ICON[type]} size={size} color="#fff" />
    </View>
  );
}

const styles = StyleSheet.create({
  emergency: { backgroundColor: colors.red, borderRadius: 12, padding: space.md, gap: space.sm },
  emergencyTitle: { color: "#fff", fontSize: 18, fontWeight: "700" },
  callBtn: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(255,255,255,0.18)", borderRadius: 999, paddingHorizontal: 14, minHeight: 44 },
  callText: { color: "#fff", fontWeight: "600", fontSize: 15 },
  badge: { alignItems: "center", justifyContent: "center" },
});
