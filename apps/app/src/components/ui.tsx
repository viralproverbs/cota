import React from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useLang } from "@/lib/lang";
import { colors, radius, space } from "@/lib/theme";

// Keyboard users get a visible focus ring everywhere on web (react-native-web removes the default on mouse focus only).
if (Platform.OS === "web" && typeof document !== "undefined" && !document.getElementById("cota-a11y")) {
  const style = document.createElement("style");
  style.id = "cota-a11y";
  style.textContent = `:focus-visible,[data-focusvisible-polyfill]{outline:3px solid ${colors.focus}!important;outline-offset:2px}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}`;
  document.head.appendChild(style);
}

export function Screen({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
      {title ? <Text style={styles.h1} accessibilityRole="header">{title}</Text> : null}
      {children}
    </ScrollView>
  );
}

export function NotOfficial() {
  const { t } = useLang();
  return (
    <View style={styles.banner} accessible accessibilityRole="summary" accessibilityLabel={`${t("notOfficial")} ${t("emergency")}`}>
      <Text style={styles.bannerText}>{t("notOfficial")}</Text>
      <Text style={[styles.bannerText, { fontWeight: "700" }]}>{t("emergency")}</Text>
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function H2({ children }: { children: React.ReactNode }) {
  return <Text style={styles.h2} accessibilityRole="header">{children}</Text>;
}

export function P({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return <Text style={[styles.p, muted && { color: colors.muted, fontSize: 14 }]}>{children}</Text>;
}

export function Big({ value, unit, label }: { value: string; unit?: string; label: string }) {
  return (
    <View style={{ minWidth: 120 }}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.big}>
        {value}
        {unit ? <Text style={styles.unit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

export function Row({ children, wrap }: { children: React.ReactNode; wrap?: boolean }) {
  return <View style={[styles.row, wrap && { flexWrap: "wrap" }]}>{children}</View>;
}

export function Loading({ error, stale, date }: { error?: string | null; stale?: boolean; date?: string }) {
  const { t } = useLang();
  if (error) return <Card><P>{t("loadError")}</P><P muted>{error}</P></Card>;
  if (stale && date) return <Card style={{ backgroundColor: "#fff7ed" }}><P>{t("staleData", { date })}</P></Card>;
  return (
    <View style={{ padding: space.lg, alignItems: "center" }} accessibilityRole="progressbar" accessibilityLabel={t("loading")} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.teal} />
      <Text style={{ color: colors.muted, marginTop: space.sm }}>{t("loading")}</Text>
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!selected }}
      style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && { opacity: 0.7 }]}>
      <Text style={[styles.chipText, selected && { color: "#fff" }]}>{label}</Text>
    </Pressable>
  );
}

export function ListItem({ title, subtitle, right, onPress }: { title: string; subtitle?: string; right?: React.ReactNode; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.chip }]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.itemTitle}>{title}</Text>
        {subtitle ? <Text style={styles.itemSub}>{subtitle}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.md, paddingBottom: space.xl * 2, gap: space.md, maxWidth: 760, width: "100%", alignSelf: "center" },
  h1: { fontSize: 26, fontWeight: "700", color: colors.ink, letterSpacing: -0.3 },
  h2: { fontSize: 18, fontWeight: "600", color: colors.ink, marginTop: space.sm },
  p: { fontSize: 16, lineHeight: 23, color: colors.ink },
  banner: { backgroundColor: colors.teal, borderRadius: radius, padding: space.md, gap: 2 },
  bannerText: { color: "#fff", fontSize: 14, lineHeight: 20 },
  card: { backgroundColor: colors.panel, borderRadius: radius, padding: space.md, gap: space.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  label: { fontSize: 13, color: colors.muted },
  big: { fontSize: 30, fontWeight: "700", color: colors.ink, fontVariant: ["tabular-nums"], lineHeight: 36 },
  unit: { fontSize: 16, fontWeight: "500", color: colors.muted },
  row: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  chip: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.chip, borderRadius: 999, paddingHorizontal: 14, minHeight: 44, justifyContent: "center" },
  chipOn: { backgroundColor: colors.teal, borderColor: colors.teal },
  chipText: { fontSize: 14, color: colors.ink },
  item: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 12, paddingHorizontal: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, minHeight: 56, borderRadius: 4 },
  itemTitle: { fontSize: 16, color: colors.ink, fontWeight: "500" },
  itemSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
});
