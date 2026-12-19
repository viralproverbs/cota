import { Icon as Ionicons } from "@/components/Icon";
import React, { useMemo } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import type { MapForecast } from "@cota/data";
import { type Key, type Lang, fmtNum } from "@cota/i18n";
import { Card } from "@/components/ui";
import { type AlertLevel, type Place, alertState, pastFloodsReaching, placeStatus } from "@/lib/places";
import { addDays } from "@/lib/river";
import { colors, space } from "@/lib/theme";
import type { Profile } from "./usePlaceData";

const ALERT_COLOR: Record<AlertLevel, string> = { none: colors.teal, watch: colors.amber, warning: colors.orange, flooded: colors.red };
const ALERT_KEY: Record<AlertLevel, Key> = { none: "alertNone", watch: "alertWatch", warning: "alertWarning", flooded: "alertFlooded" };

export interface PlaceCardProps {
  place: Place;
  forecast: MapForecast;
  profiles: Profile[] | null;
  lang: Lang;
  t: (k: Key, vars?: Record<string, string | number>) => string;
  onDelete: () => void;
  onAlerts: (on: boolean) => void;
  onSeeMap: () => void;
}

function fmtDay(iso: string, days: number, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-PY", { day: "numeric", month: "long" }).format(addDays(iso, days));
}

function joinYears(years: number[], lang: Lang): string {
  const s = years.map(String);
  if (s.length <= 1) return s.join("");
  return `${s.slice(0, -1).join(", ")} ${lang === "en" ? "and" : "y"} ${s[s.length - 1]}`;
}

export function PlaceCard({ place, forecast, profiles, lang, t, onDelete, onAlerts, onSeeMap }: PlaceCardProps) {
  const status = useMemo(() => placeStatus(place, forecast, "ALL"), [place, forecast]);
  const alert = useMemo(() => alertState(status), [status]);
  const reached = useMemo(() => (profiles ? pastFloodsReaching(place, profiles).map((r) => r.year).sort((a, b) => a - b) : null), [place, profiles]);
  const n = (v: number | null | undefined, d = 2) => fmtNum(v == null ? null : Math.abs(v), d, lang);

  const lines: string[] = [];
  if (status.kind === "river") lines.push(t("placeRiver"));
  else if (status.kind === "high") lines.push(t("placeNever"));
  else if (status.kind === "outside") lines.push(t("placeOutside"));
  else {
    lines.push(t("placeFloodsAt", { gauge: status.nearestGauge?.name ?? "", q: n(status.floodLevel) }));
    if (status.underWaterToday) lines.push(t("placeUnder", { d: n(status.marginToday) }));
    else lines.push(t("placeMargin", { m: n(status.marginToday) }));
    if (status.cutOff) lines.push(t("placeCut"));
  }
  const outcomes: string[] = [];
  if (status.kind === "land" && !status.underWaterToday) {
    const end = fmtDay(forecast.start, forecast.days - 1, lang);
    for (const [band, key] of [["p50", "typical"], ["p90", "worse"], ["p10", "better"]] as const) {
      const d = status.firstFlood[band];
      outcomes.push(d >= 0 ? t("outcomeReaches", { outcome: t(key), date: fmtDay(forecast.start, d, lang) }) : t("outcomeNot", { outcome: t(key), date: end }));
    }
  }

  return (
    <Card>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">{place.label}</Text>
        <View style={[styles.badge, { backgroundColor: ALERT_COLOR[alert.level] }]} accessibilityLabel={t(ALERT_KEY[alert.level])}>
          <Text style={styles.badgeText}>{t(ALERT_KEY[alert.level])}</Text>
        </View>
      </View>
      <Text style={styles.coords}>{place.lat.toFixed(3)}, {place.lon.toFixed(3)}</Text>
      {lines.map((l) => (
        <Text key={l} style={styles.p}>{l}</Text>
      ))}
      {outcomes.length ? (
        <View style={{ gap: 2 }}>
          {outcomes.map((l) => (
            <Text key={l} style={styles.muted}>{l}</Text>
          ))}
        </View>
      ) : null}
      {status.kind === "land" ? (
        <Text style={styles.muted}>{reached == null ? "…" : reached.length ? t("reachedBy", { years: joinYears(reached, lang) }) : t("reachedByNone")}</Text>
      ) : null}
      <View style={styles.row}>
        <View style={styles.switchRow}>
          <Switch value={place.alerts} onValueChange={onAlerts} trackColor={{ true: colors.teal }} accessibilityLabel={t("alertMe")} />
          <Text style={styles.p}>{t("alertMe")}</Text>
        </View>
        <Pressable onPress={onSeeMap} accessibilityRole="button" style={styles.btn}>
          <Ionicons name="map-outline" size={18} color={colors.teal} />
          <Text style={styles.btnText}>{t("seeOnMap")}</Text>
        </Pressable>
        <Pressable onPress={onDelete} accessibilityRole="button" style={styles.btn}>
          <Ionicons name="trash-outline" size={18} color={colors.red} />
          <Text style={[styles.btnText, { color: colors.red }]}>{t("deletePlace")}</Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  title: { fontSize: 18, fontWeight: "600", color: colors.ink, flex: 1 },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  coords: { fontSize: 12, color: colors.muted, fontVariant: ["tabular-nums"] },
  p: { fontSize: 16, lineHeight: 23, color: colors.ink },
  muted: { fontSize: 14, lineHeight: 20, color: colors.muted },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space.md, marginTop: space.xs },
  switchRow: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44 },
  btn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 4 },
  btnText: { color: colors.teal, fontWeight: "600", fontSize: 14 },
});
