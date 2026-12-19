/** Six months of readings joined to the forecast band of one scenario, with the record line and today. */
import React from "react";
import { View } from "react-native";
import type { MapGauge, Recent, ScenarioId } from "@cota/data";
import { fmtNum } from "@cota/i18n";
import { Chart, Legend } from "@/components/Chart";
import { useLang } from "@/lib/lang";
import { forecastFrom, monthTicks, recordYear } from "@/lib/river";
import { colors } from "@/lib/theme";

const BAND = "rgba(37, 99, 235, 0.18)";

export function GaugeChart({ gauge, recent, scenario, forecastStart, forecastDays, height }: {
  gauge: MapGauge;
  recent: Recent;
  scenario: ScenarioId;
  forecastStart: string;
  forecastDays?: number; // cap the forecast shown (default: all)
  height?: number;
}) {
  const { t, lang } = useLang();
  const obs = recent.gauges[gauge.id] ?? [];
  const from = forecastFrom(recent, forecastStart);
  const sc = gauge.sc[scenario];
  const keep = forecastDays ? Math.min(forecastDays, sc.p50.length) : sc.p50.length;
  const n = from + keep;
  const refs = gauge.short_record ? [] : [{ y: gauge.record, label: t("recordLine", { v: fmtNum(gauge.record, 2, lang), year: recordYear(gauge) }) }];
  const label = `${gauge.name}: ${t("sixMonths")}. ${t("today")} ${fmtNum(gauge.today, 2, lang)} m. ${t("crest")} ${fmtNum(sc.peak[1], 2, lang)} m.`;
  return (
    <View style={{ gap: 6 }}>
      <Chart
        n={n}
        series={[
          { v: obs.slice(0, from + 1), color: colors.ink, width: 2 },
          { v: sc.p50.slice(0, keep), from, color: colors.blue, width: 2, dash: "5 3" },
        ]}
        bands={[{ lo: sc.p10.slice(0, keep), hi: sc.p90.slice(0, keep), from, color: BAND }]}
        refs={refs}
        marker={{ i: from, label: t("today") }}
        xTicks={monthTicks(recent.start, n, lang)}
        height={height ?? 200}
        unit="m"
        accessibilityLabel={label}
      />
      <Legend
        items={[
          { color: colors.ink, label: t("observed") },
          { color: colors.blue, label: t("median"), dash: true },
          { color: BAND, label: t("forecastBand"), fill: true },
          ...(refs.length ? [{ color: colors.red, label: t("record"), dash: true }] : []),
        ]}
      />
    </View>
  );
}
