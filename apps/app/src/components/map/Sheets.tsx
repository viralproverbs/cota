/** Bottom sheets of the map: a gauge, a tapped spot, and how the map works. Plain React Native, so they run anywhere. */
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { MapForecast, MapGauge, ScenarioId } from "@cota/data";
import { fmtNum, type Lang } from "@cota/i18n";
import { spotInfo, zeroAt } from "@cota/engine";
import { NotOfficial, P } from "@/components/ui";
import { useLang } from "@/lib/lang";
import { colors, radius, space } from "@/lib/theme";
import type { FloodSample } from "@/map/types";
import { type Band, type Frame, type Stages, confidenceAt, dateOf, nearestGauge } from "./levels";

/** Shown under the legend and in the About sheet; replaces MapLibre's attribution control, which overlapped the cards. */
export const ATTRIBUTION_TEXT =
  "© OpenStreetMap contributors · OpenFreeMap · OpenMapTiles · Terreno: FABDEM v1-2, Univ. of Bristol (CC BY-NC-SA 4.0) · Escalas: DMH Paraguay · Agua: JRC Global Surface Water";

export type SheetState =
  | { kind: "gauge"; id: string }
  | { kind: "spot"; lng: number; lat: number; sample: FloodSample | null }
  | { kind: "about" }
  | null;

export function dfmt(d: Date, lang: Lang, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-PY", opts).format(d);
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const { t } = useLang();
  return (
    <View style={s.sheet} accessibilityViewIsModal accessibilityRole="summary" testID="map-sheet">
      <View style={s.sheetHead}>
        <Text style={s.h2} accessibilityRole="header" numberOfLines={2}>{title}</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t("close")} style={({ pressed }) => [s.close, pressed && { opacity: 0.7 }]} hitSlop={6}>
          <Text style={{ fontSize: 22, lineHeight: 24, color: colors.ink }}>×</Text>
        </Pressable>
      </View>
      <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: space.sm, paddingBottom: space.sm }}>{children}</ScrollView>
    </View>
  );
}

function KV({ items }: { items: { label: string; value: string; sub?: string }[] }) {
  return (
    <View style={s.kv}>
      {items.map((it) => (
        <View key={it.label} style={s.kvCell}>
          <Text style={s.kvLabel}>{it.label}</Text>
          <Text style={s.kvValue}>{it.value}</Text>
          {it.sub ? <Text style={s.kvLabel}>{it.sub}</Text> : null}
        </View>
      ))}
    </View>
  );
}

export function GaugeSheet({ g, f, frame, stages, day, scen, scenName, band, onClose }: {
  g: MapGauge; f: MapForecast; frame: Frame; stages: Stages; day: number; scen: ScenarioId; scenName: string; band: Band; onClose: () => void;
}) {
  const { t, lang } = useLang();
  const router = useRouter();
  const sc = g.sc[scen];
  const lv = stages.levels(day, scen, band)[f.gauges.indexOf(g)];
  const peak = sc.peak[{ p10: 0, p50: 1, p90: 2 }[band]];
  const rec = g.short_record
    ? `${fmtNum(g.record, 2, lang)} m · ${t("shortRecord")}`
    : t("recordOn", { v: fmtNum(g.record, 2, lang), date: dfmt(new Date(g.record_date + "T12:00:00"), lang, { day: "numeric", month: "long", year: "numeric" }) });
  const method = g.method === "model" ? t("methodModel") : g.method === "level" ? t("methodLevel", { lag: Math.abs(g.lag) }) : t("methodChange", { lag: Math.abs(g.lag) });
  return (
    <Sheet title={g.name} onClose={onClose}>
      <Text style={s.muted}>{scenName}</Text>
      <KV
        items={[
          { label: t("readNow"), value: `${fmtNum(g.today, 2, lang)} m`, sub: dfmt(new Date(g.today_date + "T12:00:00"), lang, { day: "numeric", month: "short" }) },
          { label: t("onDate"), value: `${fmtNum(lv.v, 2, lang)} m`, sub: dfmt(dateOf(frame.start, day), lang, { day: "numeric", month: "short" }) + (lv.carried ? " *" : "") },
          { label: t("crest"), value: `${fmtNum(peak, 2, lang)} m`, sub: `${fmtNum(sc.peak[0], 2, lang)}–${fmtNum(sc.peak[2], 2, lang)} · ${dfmt(new Date(sc.crest + "T12:00:00"), lang, { day: "numeric", month: "short" })}` },
        ]}
      />
      {lv.carried ? <Text style={s.muted}>* {t("carried")}</Text> : null}
      <P>
        {rec}
        {g.short_record ? "" : ` · ${t("chanceAboveRecord")}: ${Math.round(sc.p_record * 100)} %`}
      </P>
      <Text style={s.h3}>{t("howComputed")}</Text>
      <P>{method}</P>
      {g.err30 != null && g.err90 != null ? <P muted>{t("testedError", { e30: fmtNum(g.err30, 2, lang), e90: fmtNum(g.err90, 2, lang) })}</P> : null}
      <P muted>
        {t("gaugeZero", { z: fmtNum(g.zero, 2, lang), src: g.zero_source })} {t("waterSurface", { v: fmtNum(g.zero + g.today, 2, lang) })}
      </P>
      <Pressable accessibilityRole="button" onPress={() => router.push(`/river/${g.id}`)} style={({ pressed }) => [s.btn, pressed && { opacity: 0.8 }]}>
        <Text style={s.btnText}>{t("seeGauge")}</Text>
      </Pressable>
    </Sheet>
  );
}

export function SpotSheet({ lng, lat, sample, f, frame, stages, day, scen, band, onClose }: {
  lng: number; lat: number; sample: FloodSample | null; f: MapForecast; frame: Frame; stages: Stages; day: number; scen: ScenarioId; band: Band; onClose: () => void;
}) {
  const { t, lang } = useLang();
  const lines: string[] = [];
  let conf: "high" | "medium" | "low" | null = null;
  if (!sample) lines.push(t("spotHigh"));
  else {
    const zero = zeroAt(sample.chBin * 10, f.gauges);
    const info = spotInfo(sample.code, sample.ground, sample.chBin, sample.pond, (d) => stages.at(d, scen, band), frame.future + 1, day, zero);
    conf = confidenceAt(f.gauges, sample.chBin);
    if (info === "river") lines.push(t("spotRiver"));
    else if (info === "high") lines.push(t("spotHigh"));
    else {
      const near = nearestGauge(f.gauges, sample.chBin * 10);
      if (info.depthOn != null) lines.push(info.depthOn >= 0 ? t("spotUnder", { d: fmtNum(info.depthOn, 1, lang) }) : t("spotDry", { d: fmtNum(-info.depthOn, 1, lang) }));
      if (info.floodLevel != null && info.floodLevelAsl != null)
        lines.push(t("spotFloodsAt", { gauge: near.name, v: fmtNum(info.floodLevel, 2, lang), asl: fmtNum(info.floodLevelAsl, 1, lang) }));
      if (info.firstFloodDay != null) {
        if (info.firstFloodDay === 0) lines.push(t("spotAlready"));
        else if (info.firstFloodDay > 0) lines.push(t("spotFirst", { date: dfmt(dateOf(frame.start, info.firstFloodDay), lang, { day: "numeric", month: "long" }) }));
        else lines.push(t("spotNever", { date: dfmt(dateOf(frame.start, frame.future), lang, { day: "numeric", month: "long", year: "numeric" }) }));
      }
      if (info.cutOff) lines.push(t("spotCut"));
      if (info.pond) lines.push(t("spotPond"));
      if (info.ground != null) lines.push(t("spotGround", { v: fmtNum(info.ground, 1, lang) }));
      lines.push(t("nearestGauge", { gauge: near.name }));
    }
  }
  return (
    <Sheet title={t("spotTitle")} onClose={onClose}>
      <Text style={s.muted}>
        {t("coords")}: {lat.toFixed(3)}, {lng.toFixed(3)}
      </Text>
      {lines.map((l, i) => (
        <P key={i}>{l}</P>
      ))}
      {conf ? <P muted>{t(conf === "high" ? "confHigh" : conf === "medium" ? "confMedium" : "confLow")}</P> : null}
      <Text style={s.muted}>{t("notOfficialShort")}</Text>
    </Sheet>
  );
}

export function AboutSheet({ onClose }: { onClose: () => void }) {
  const { t } = useLang();
  return (
    <Sheet title={t("how")} onClose={onClose}>
      <P>{t("lgWet")}: {t("lgDeep").toLowerCase()}. {t("lgNew")}, {t("lgDry").toLowerCase()}.</P>
      <Text style={s.h3}>{t("aboutMethod")}</Text>
      <P>{t("aboutMethodText")}</P>
      <Text style={s.h3}>{t("aboutLimits")}</Text>
      <P>{t("aboutLimitsText")}</P>
      <Text style={s.h3}>{t("aboutSources")}</Text>
      <P muted>{t("aboutSourcesText")}</P>
      <Text style={s.muted}>{ATTRIBUTION_TEXT}</Text>
      <NotOfficial />
    </Sheet>
  );
}

const s = StyleSheet.create({
  sheet: { backgroundColor: "rgba(255,255,255,0.97)", borderRadius: 14, padding: space.md, gap: space.sm, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  sheetHead: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  h2: { flex: 1, fontSize: 20, fontWeight: "700", color: colors.ink, lineHeight: 24 },
  h3: { fontSize: 15, fontWeight: "600", color: colors.ink, marginTop: space.sm },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.chip, alignItems: "center", justifyContent: "center" },
  kv: { flexDirection: "row", gap: space.sm },
  kvCell: { flex: 1, backgroundColor: colors.chip, borderRadius: 10, padding: 8 },
  kvLabel: { fontSize: 12, color: colors.muted },
  kvValue: { fontSize: 20, fontWeight: "700", color: colors.ink, lineHeight: 24, fontVariant: ["tabular-nums"] },
  muted: { fontSize: 13, color: colors.muted },
  btn: { backgroundColor: colors.teal, borderRadius: radius, minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: space.sm },
  btnText: { color: "#fff", fontWeight: "600", fontSize: 15 },
});
