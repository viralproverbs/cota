import React from "react";
import { Text, View } from "react-native";
import type { Dataset, EventRow, TrackRow } from "@cota/data";
import { fmtNum } from "@cota/i18n";
import { Card, H2, ListItem, Loading, P, Screen } from "@/components/ui";
import { useJson } from "@/lib/data";
import { useLang } from "@/lib/lang";
import { colors } from "@/lib/theme";

export default function HistoryScreen() {
  const { t, lang } = useLang();
  const dl = lang === "en" ? "en" : "es";
  const ev = useJson<Dataset<EventRow>>(`latest/${dl}/events.json`);
  const tr = useJson<Dataset<TrackRow>>(`latest/${dl}/track.json`);
  return (
    <Screen title={t("historyTitle")}>
      {ev.data ? (
        <Card style={{ padding: 0, gap: 0 }}>
          {[...ev.data.rows].sort((a, b) => b.year - a.year).map((e) => (
            <ListItem
              key={e.year}
              title={`${e.year} · ${e.peak_m != null ? `${fmtNum(e.peak_m, 2, lang)} m` : t("ongoing")}`}
              subtitle={`${e.peak_when} · ${e.enso} · ${e.flood_type} · ${e.method === "reconstructed" ? t("reconstructed") : t("fromReadings")}${e.note ? `\n${e.note}` : ""}`}
              right={<Text style={{ fontSize: 12, color: colors.muted, maxWidth: 90 }}>{e.source}</Text>}
            />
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
        <Card style={{ padding: 0, gap: 0 }}>
          {tr.data.rows.map((r) => (
            <ListItem
              key={r.id}
              title={`${r.issued} · ${r.issuer}`}
              subtitle={`${r.target}: ${r.forecast_m != null ? `${fmtNum(r.forecast_m, 2, lang)} m` : "—"} → ${r.actual_m != null ? `${fmtNum(r.actual_m, 2, lang)} m` : "…"}${r.note ? `\n${r.note}` : ""}`}
              right={
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={{ fontWeight: "600", color: r.error_m == null ? colors.muted : Math.abs(r.error_m) < 0.3 ? colors.teal : colors.amber }}>{r.verdict}</Text>
                  {r.error_m != null ? <Text style={{ fontSize: 12, color: colors.muted }}>{r.error_m > 0 ? "+" : ""}{fmtNum(r.error_m, 2, lang)} m</Text> : null}
                </View>
              }
            />
          ))}
        </Card>
      ) : (
        <Loading error={tr.error} />
      )}
    </Screen>
  );
}
