/** The list of past floods: replay one on the map, or draw where it reached as a hatch over today's map. */
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { ReplayIndexRow } from "@cota/data";
import { fmtNum, type Lang } from "@cota/i18n";
import { useLang } from "@/lib/lang";
import { colors, space } from "@/lib/theme";

type T = ReturnType<typeof useLang>["t"];

export function methodTag(r: ReplayIndexRow, t: T): string {
  if (r.ongoing) return t("ongoing");
  if (r.method === "reconstructed") return t("reconstructedTag");
  if (r.interpolated_gauges > 0) return t("interpolatedTag", { n: r.interpolated_gauges });
  return t("fromReadings");
}

/** "29 may. 1983", "jun. 1905" or "1931", whatever precision the source has. */
export function peakDate(d: string | null, lang: Lang): string {
  if (!d) return "";
  const loc = lang === "en" ? "en-GB" : "es-PY";
  if (d.length === 10) return new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", year: "numeric" }).format(new Date(d + "T12:00:00"));
  if (d.length === 7) return new Intl.DateTimeFormat(loc, { month: "short", year: "numeric" }).format(new Date(d + "-15T12:00:00"));
  return d;
}

export function peakLabel(r: ReplayIndexRow, lang: Lang): string {
  if (r.peak_m == null) return "";
  const date = peakDate(r.peak_date, lang);
  return `${fmtNum(r.peak_m, 2, lang)} m${date ? ` · ${date}` : ""}`;
}

export function ReplayPicker({ rows, replayId, compareId, onReplay, onCompare, onClose }: {
  rows: ReplayIndexRow[]; replayId: string | null; compareId: string | null;
  onReplay: (id: string | null) => void; onCompare: (id: string | null) => void; onClose: () => void;
}) {
  const { t, lang } = useLang();
  return (
    <View style={s.sheet} accessibilityRole="summary">
      <View style={s.head}>
        <Text style={s.h2} accessibilityRole="header">{t("replaysTitle")}</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t("close")} style={({ pressed }) => [s.close, pressed && { opacity: 0.7 }]} hitSlop={6}>
          <Text style={{ fontSize: 22, lineHeight: 24, color: colors.ink }}>×</Text>
        </Pressable>
      </View>
      <Text style={s.muted}>{t("replaysNote")}</Text>
      {replayId || compareId ? (
        <View style={s.rowWrap}>
          {replayId ? (
            <Pressable accessibilityRole="button" onPress={() => onReplay(null)} style={({ pressed }) => [s.btn, pressed && { opacity: 0.8 }]}>
              <Text style={s.btnText}>{t("backToToday")}</Text>
            </Pressable>
          ) : null}
          {compareId ? (
            <Pressable accessibilityRole="button" onPress={() => onCompare(null)} style={({ pressed }) => [s.btnGhost, pressed && { opacity: 0.8 }]}>
              <Text style={s.btnGhostText}>{t("compareOff")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ paddingBottom: space.sm }}>
        {rows.map((r) => {
          const active = r.id === replayId;
          const cmp = r.id === compareId;
          return (
            <View key={r.id} style={[s.row, active && { backgroundColor: colors.chip }]} accessible accessibilityLabel={`${r.year}, ${peakLabel(r, lang)}, ${methodTag(r, t)}`}>
              <View style={{ flex: 1 }}>
                <Text style={s.year}>
                  {r.year}
                  {r.minor ? <Text style={s.tag}> · {t("minorFlood")}</Text> : null}
                </Text>
                <Text style={s.sub}>{peakLabel(r, lang)}</Text>
                <Text style={s.sub}>{methodTag(r, t)}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`${active ? t("backToToday") : t("viewReplay")} ${r.year}`} accessibilityState={{ selected: active }} onPress={() => onReplay(active ? null : r.id)} style={({ pressed }) => [s.small, active && s.smallOn, pressed && { opacity: 0.8 }]}>
                <Text style={[s.smallText, active && { color: "#fff" }]}>{active ? t("backToToday") : t("viewReplay")}</Text>
              </Pressable>
              {!r.ongoing ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`${t("compareBtn")} ${r.year}`} accessibilityState={{ selected: cmp }} onPress={() => onCompare(cmp ? null : r.id)} style={({ pressed }) => [s.small, cmp && s.smallCmp, pressed && { opacity: 0.8 }]}>
                  <Text style={[s.smallText, cmp && { color: "#fff" }]}>{t("compareBtn")}</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  sheet: { backgroundColor: "rgba(255,255,255,0.97)", borderRadius: 14, padding: space.md, gap: space.sm, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  h2: { flex: 1, fontSize: 20, fontWeight: "700", color: colors.ink, lineHeight: 24 },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.chip, alignItems: "center", justifyContent: "center" },
  muted: { fontSize: 13, color: colors.muted },
  rowWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, borderRadius: 8 },
  year: { fontSize: 16, fontWeight: "700", color: colors.ink },
  tag: { fontSize: 12, fontWeight: "400", color: colors.muted },
  sub: { fontSize: 12.5, color: colors.muted },
  small: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.chip, borderRadius: 999, paddingHorizontal: 10, minHeight: 40, justifyContent: "center" },
  smallOn: { backgroundColor: colors.teal, borderColor: colors.teal },
  smallCmp: { backgroundColor: colors.red, borderColor: colors.red },
  smallText: { fontSize: 12.5, color: colors.ink },
  btn: { backgroundColor: colors.teal, borderRadius: 999, minHeight: 40, paddingHorizontal: 14, justifyContent: "center" },
  btnText: { color: "#fff", fontWeight: "600" },
  btnGhost: { borderWidth: 1, borderColor: colors.red, borderRadius: 999, minHeight: 40, paddingHorizontal: 14, justifyContent: "center" },
  btnGhostText: { color: colors.red, fontWeight: "600" },
});
