/**
 * Asunción, this flood season against past ones, on one axis: day of the season (1 September = day 0).
 * The current season shows the observed line and the forecast band; past seasons can be toggled.
 */
import React, { useMemo, useState } from "react";
import { View } from "react-native";
import type { EventRow, SeasonPast, Seasons } from "@cota/data";
import { fmtDate, fmtNum } from "@cota/i18n";
import { type Band, Chart, Legend, type RefLine, type Series } from "@/components/Chart";
import { Chip, P, Row } from "@/components/ui";
import { useLang } from "@/lib/lang";
import { colors } from "@/lib/theme";

const PAST_COLORS = ["#ea580c", "#2563eb", "#7c3aed", "#0891b2", "#ca8a04", "#db2777", "#4b5563"];
const DEFAULT_ON = new Set([1983, 1992, 2016, 2019]);
const TEAL_FILL = "rgba(11, 93, 99, 0.18)";

/** First day of each month of the season (Sep..Aug), as day indices from 1 September of `startYear`. */
function monthTicks(startYear: number, lang: string) {
  const start = new Date(startYear, 8, 1);
  const fmt = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-PY", { month: "short" });
  const ticks = [];
  for (let m = 0; m < 12; m++) {
    const d = new Date(startYear, 8 + m, 1);
    const i = Math.round((d.getTime() - start.getTime()) / 86_400_000);
    ticks.push({ i, label: fmt.format(d).replace(".", "") });
  }
  return ticks;
}

/** Peak for a past season: the file's own value, else the flood in `events` whose peak falls inside that season
 *  (the 2015-16 flood peaked on 31 Dec 2015, so it is the 2015 event but the 2016 season). */
function peakOf(p: SeasonPast, events: EventRow[] | undefined): { m: number; date: string } | null {
  if (p.peak_m != null && p.peak_date) return { m: p.peak_m, date: p.peak_date };
  const e = events?.find((x) => x.peak_m != null && x.peak_date && (x.year === p.season || x.year === p.season - 1) && x.peak_date >= `${p.season - 1}-09`);
  return e && e.peak_m != null && e.peak_date ? { m: e.peak_m, date: e.peak_date } : null;
}

function fmtPeakDate(date: string, lang: string) {
  if (date.length === 4) return date;
  const monthOnly = date.length === 7;
  return fmtDate(monthOnly ? `${date}-15` : date, monthOnly ? { month: "short", year: "numeric" } : { day: "numeric", month: "short", year: "numeric" }, lang as "es" | "en" | "gn");
}

export function SeasonChart({ data, events }: { data: Seasons; events?: EventRow[] }) {
  const { t, lang } = useLang();
  const [on, setOn] = useState<Set<number>>(() => new Set(data.past.filter((p) => DEFAULT_ON.has(p.season)).map((p) => p.season)));
  const toggle = (season: number) =>
    setOn((prev) => {
      const next = new Set(prev);
      if (next.has(season)) next.delete(season);
      else next.add(season);
      return next;
    });

  const colorOf = useMemo(() => {
    const m = new Map<number, string>();
    data.past.forEach((p, k) => m.set(p.season, PAST_COLORS[k % PAST_COLORS.length]));
    return m;
  }, [data.past]);

  const cur = data.current;
  const from = cur.forecast.from;
  const startYear = cur.season - 1;
  const seasonLabel = t("thisSeason", { a: startYear, b: String(cur.season).slice(2) });

  const series: Series[] = [
    ...data.past
      .filter((p) => on.has(p.season))
      .map<Series>((p) => ({ v: p.v, color: colorOf.get(p.season) ?? colors.muted, width: 1.5, label: String(p.season) })),
    { v: cur.forecast.p50, from, color: colors.teal, width: 2, dash: "5 4", label: t("median") },
    { v: cur.obs, color: colors.teal, width: 2.5, label: seasonLabel },
  ];
  const bands: Band[] = [{ lo: cur.forecast.p10, hi: cur.forecast.p90, from, color: TEAL_FILL }];
  const refs: RefLine[] = [
    { y: data.record_m, label: t("recordLine", { v: fmtNum(data.record_m, 2, lang), year: data.record_date ? data.record_date.slice(0, 4) : "" }), color: colors.red },
  ];
  const ticks = monthTicks(startYear, lang);
  const todayIndex = Math.min(from, cur.obs.length - 1);

  const legend = [
    { color: colors.teal, label: `${t("observed")} ${seasonLabel}` },
    { color: colors.teal, label: t("median"), dash: true },
    { color: TEAL_FILL, label: t("forecastBand"), fill: true },
    ...data.past
      .filter((p) => on.has(p.season))
      .map((p) => {
        const pk = peakOf(p, events);
        return {
          color: colorOf.get(p.season) ?? colors.muted,
          label: pk ? `${p.season}: ${t("peakOn", { v: fmtNum(pk.m, 2, lang), date: fmtPeakDate(pk.date, lang) })}` : String(p.season),
        };
      }),
  ];

  const shownPast = data.past.filter((p) => on.has(p.season)).map((p) => p.season).join(", ");
  const a11y = `${t("seasonTitle")}. ${seasonLabel}: ${t("observed")} ${fmtNum(cur.obs.filter((v) => v != null).at(-1) ?? null, 2, lang)} m, ${t("median")} ${fmtNum(Math.max(...cur.forecast.p50), 2, lang)} m. ${shownPast}`;

  return (
    <View style={{ gap: 10 }}>
      <Row wrap>
        {data.past.map((p) => (
          <Chip
            key={p.season}
            label={p.minor ? `${p.season} · ${t("minorFlood")}` : String(p.season)}
            selected={on.has(p.season)}
            onPress={() => toggle(p.season)}
          />
        ))}
      </Row>
      <Chart n={data.days} series={series} bands={bands} refs={refs} xTicks={ticks} marker={{ i: todayIndex, label: t("today") }} unit="m" height={220} accessibilityLabel={a11y} />
      <Legend items={legend} />
      <P muted>{t("dataNote")}</P>
    </View>
  );
}
