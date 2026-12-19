import { useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Dataset, EventRow, Seasons, TrackRow } from "@cota/data";
import { fmtNum } from "@cota/i18n";
import { SeasonChart } from "@/components/history/SeasonChart";
import { Card, H2, Loading, NotOfficial, P, Screen } from "@/components/ui";
import { useJson } from "@/lib/data";
import { useLang } from "@/lib/lang";
import { colors, space } from "@/lib/theme";

function EventItem({ e }: { e: EventRow }) {
  const { t, lang } = useLang();
  const router = useRouter();
  const peak = e.ongoing || e.peak_m == null ? t("ongoing") : `${fmtNum(e.peak_m, 2, lang)} m`;
  return (
    <View style={styles.event} accessibilityLabel={`${e.year}, ${peak}. ${e.peak_when}. ${e.note}`}>
      <View style={styles.eventHead}>
        <Text style={styles.eventYear}>{e.year}</Text>
        <Text style={[styles.eventPeak, e.ongoing && { color: colors.teal }]}>{peak}</Text>
        {e.minor ? <Text style={styles.tag}>{t("minorFlood")}</Text> : null}
      </View>
      <Text style={styles.eventSub}>
        {[e.peak_when, e.enso, e.flood_type].filter(Boolean).join(" · ")} · {e.method === "reconstructed" ? t("reconstructed") : t("fromReadings")}
      </Text>
      {e.note ? <Text style={styles.eventNote}>{e.note}</Text> : null}
      {e.source ? (
        <Text style={styles.eventSource}>
          {t("source")}: {e.source}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push({ pathname: "/", params: { event: String(e.year) } })}
        style={({ pressed }) => [styles.mapLink, pressed && { opacity: 0.7 }]}
        hitSlop={6}
      >
        <Text style={styles.mapLinkText}>{t("seeOnMap")} →</Text>
      </Pressable>
    </View>
  );
}

export default function HistoryScreen() {
  const { t, lang } = useLang();
  const dl = lang === "en" ? "en" : "es";
  const seasons = useJson<Seasons>("latest/history/asuncion_seasons.json");
  const ev = useJson<Dataset<EventRow>>(`latest/${dl}/events.json`);
  const tr = useJson<Dataset<TrackRow>>(`latest/${dl}/track.json`);

  const scored = tr.data?.rows.filter((r) => r.error_m != null) ?? [];
  const inside = scored.filter((r) => Math.abs(r.error_m as number) < 0.3).length;

  return (
    <Screen title={t("historyTitle")}>
      <Card>
        <H2>{t("seasonTitle")}</H2>
        <P muted>{t("seasonNote")}</P>
        {seasons.data ? <SeasonChart data={seasons.data} events={ev.data?.rows} /> : <Loading error={seasons.error} />}
      </Card>

      <H2>{t("floodsList")}</H2>
      {ev.data ? (
        <Card style={{ padding: 0, gap: 0 }}>
          {[...ev.data.rows].sort((a, b) => b.year - a.year).map((e) => (
            <EventItem key={e.year} e={e} />
          ))}
        </Card>
      ) : (
        <Loading error={ev.error} />
      )}

      <Card>
        <H2>{t("cycleQuestion")}</H2>
        <P>{t("cycleAnswer")}</P>
      </Card>

      <H2>{t("officialTrack")}</H2>
      {tr.data ? (
        <>
          {scored.length ? <P>{t("trackSummary", { inside, n: scored.length })}</P> : null}
          <Card style={{ padding: 0, gap: 0 }}>
            {tr.data.rows.map((r) => {
              const err = r.error_m;
              const tone = err == null ? colors.muted : Math.abs(err) < 0.3 ? colors.teal : colors.amber;
              return (
                <View key={r.id} style={styles.track} accessible accessibilityLabel={`${r.issued}, ${r.issuer}. ${r.target}. ${r.verdict}`}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.trackTitle}>
                      {r.issued} · {r.issuer}
                    </Text>
                    <Text style={styles.trackSub}>
                      {r.target}: {r.forecast_m != null ? `${fmtNum(r.forecast_m, 2, lang)} m` : "—"} → {r.actual_m != null ? `${fmtNum(r.actual_m, 2, lang)} m` : "…"}
                    </Text>
                    {r.note ? <Text style={styles.eventNote}>{r.note}</Text> : null}
                  </View>
                  <View style={{ alignItems: "flex-end", minWidth: 72 }}>
                    <Text style={{ fontWeight: "600", color: tone, textAlign: "right" }}>{r.verdict}</Text>
                    {err != null ? (
                      <Text style={{ fontSize: 12, color: colors.muted, fontVariant: ["tabular-nums"] }}>
                        {err > 0 ? "+" : ""}
                        {fmtNum(err, 2, lang)} m
                      </Text>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </Card>
        </>
      ) : (
        <Loading error={tr.error} />
      )}
      <NotOfficial />
    </Screen>
  );
}

const styles = StyleSheet.create({
  event: { paddingVertical: 12, paddingHorizontal: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, gap: 3 },
  eventHead: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  eventYear: { fontSize: 18, fontWeight: "700", color: colors.ink },
  eventPeak: { fontSize: 18, fontWeight: "600", color: colors.ink, fontVariant: ["tabular-nums"] },
  tag: { fontSize: 12, color: colors.muted, backgroundColor: colors.chip, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
  mapLink: { alignSelf: "flex-start", minHeight: 36, justifyContent: "center", marginTop: 2 },
  mapLinkText: { color: colors.teal, fontWeight: "600", fontSize: 14 },
  eventSub: { fontSize: 14, color: colors.ink },
  eventNote: { fontSize: 13, color: colors.muted, lineHeight: 18, marginTop: 2 },
  eventSource: { fontSize: 12, color: colors.muted },
  track: { flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingVertical: 12, paddingHorizontal: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  trackTitle: { fontSize: 15, fontWeight: "500", color: colors.ink },
  trackSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
});
