import { Stack, useLocalSearchParams } from "expo-router";
import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { Dataset, RoutingRow, ScenarioId, ScenarioRow } from "@cota/data";
import { fmtDate, fmtNum } from "@cota/i18n";
import { GaugeChart } from "@/components/river/GaugeChart";
import { Big, Card, Chip, H2, Loading, NotOfficial, P, Row, Screen } from "@/components/ui";
import { useJson } from "@/lib/data";
import { useLang } from "@/lib/lang";
import { SCENARIOS, gaugeById, lastAndChange, signed, trend, useRiverData } from "@/lib/river";
import { colors } from "@/lib/theme";

type ScenarioFull = ScenarioRow & { days_above75_p50: number; below75_p50: string };

export default function GaugeDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = useLang();
  const dl = lang === "en" ? "en" : "es";
  const { forecast, recent } = useRiverData(lang);
  const [scenario, setScenario] = useState<ScenarioId>("ALL");
  const isAsu = id === "asuncion";
  const scen = useJson<Dataset<ScenarioFull>>(isAsu ? `latest/${dl}/scenarios.json` : null);
  const routing = useJson<Dataset<RoutingRow>>(isAsu ? `latest/${dl}/routing.json` : null);

  const fc = forecast.data;
  const rc = recent.data;
  const g = gaugeById(fc, id);
  if (!fc || !rc || !g) {
    return (
      <Screen>
        <Stack.Screen options={{ title: t("gauge") }} />
        <Loading error={forecast.error ?? recent.error ?? (fc && !g ? `${t("gauge")}: ${id}` : null)} />
      </Screen>
    );
  }

  const { change } = lastAndChange(rc.gauges[g.id]);
  const sc = g.sc[scenario];
  const above = !g.short_record && g.today > g.record;
  const dShort = (iso: string) => fmtDate(iso, { day: "numeric", month: "short" }, lang);
  const dLong = (iso: string) => fmtDate(iso, { day: "numeric", month: "long" }, lang);
  const official = fc.drivers.official.stations[g.id];
  const method =
    g.method === "model" ? t("methodModel") : g.method === "level" ? t("methodLevel", { lag: Math.abs(g.lag) }) : t("methodChange", { lag: Math.abs(g.lag) });

  return (
    <Screen>
      <Stack.Screen options={{ title: g.name }} />
      <Card>
        <Row wrap>
          <Big label={`${t("today")} · ${dShort(g.today_date)}`} value={fmtNum(g.today, 2, lang)} unit="m" />
          <Big label={t("change24h")} value={change == null ? "—" : signed(change, 2, lang)} unit={change == null ? undefined : `m · ${t(trend(change))}`} />
        </Row>
        <Text style={[styles.rec, above && { color: colors.red }]}>
          {t("recordOn", { v: fmtNum(g.record, 2, lang), date: g.record_date ? dLong(g.record_date) + " " + g.record_date.slice(0, 4) : "—" })}
          {above ? ` · ${t("aboveRecord")}` : ""}
        </Text>
        {g.short_record ? <P muted>{t("shortRecordNote")}</P> : null}
      </Card>

      <Card>
        <H2>{t("forecast")}</H2>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {SCENARIOS.map((s) => {
            const w = fc.scenarios.find((x) => x.id === s)?.weight ?? 0;
            return <Chip key={s} label={s === "ALL" ? t("scenarioAll") : `${s} · ${Math.round(w * 100)} %`} selected={scenario === s} onPress={() => setScenario(s)} />;
          })}
        </ScrollView>
        {scenario !== "ALL" ? <P muted>{fc.scenarios.find((x) => x.id === scenario)?.name}</P> : null}
        <Row wrap>
          <Big label={t("crest")} value={fmtNum(sc.peak[1], 2, lang)} unit="m" />
          <Big label={t("crestDate")} value={dShort(sc.crest)} />
          {!g.short_record ? <Big label={t("chanceAboveRecord")} value={`${Math.round(sc.p_record * 100)} %`} /> : null}
        </Row>
        <P muted>{t("crestRange", { lo: fmtNum(sc.peak[0], 2, lang), hi: fmtNum(sc.peak[2], 2, lang) })}.</P>
        <GaugeChart gauge={g} recent={rc} scenario={scenario} forecastStart={fc.start} height={220} />
      </Card>

      <Card>
        <H2>{t("howComputed")}</H2>
        <P>{method}</P>
        {g.err30 != null ? <P muted>{t("testedError", { e30: fmtNum(g.err30, 2, lang), e90: g.err90 != null ? fmtNum(g.err90, 2, lang) : "—" })}</P> : null}
        <P muted>{t("gaugeZero", { z: fmtNum(g.zero, 2, lang), src: g.zero_source })}</P>
        <P muted>{t("dataNote")}</P>
      </Card>

      {official ? (
        <Card>
          <H2>{t("officialBulletin")}</H2>
          <P muted>{t("issued", { date: dLong(fc.drivers.official.issued) })} · {fc.drivers.official.source}</P>
          {fc.drivers.official.dates.map((d, k) => (
            <View key={d} style={styles.tr}>
              <Text style={styles.td}>{dLong(d)}</Text>
              <Text style={[styles.td, styles.num]}>{fmtNum(official[k], 2, lang)} m</Text>
            </View>
          ))}
          {isAsu && fc.drivers.official.foro ? <P muted>{fc.drivers.official.foro}</P> : null}
        </Card>
      ) : null}

      {isAsu && scen.data ? (
        <Card>
          <H2>{t("scenarios")}</H2>
          {scen.data.rows.map((r) => (
            <View key={r.id} style={styles.block}>
              <Text style={styles.k}>{r.name} · {t("weight")} {Math.round(r.weight * 100)} %</Text>
              <Text style={styles.v}>
                {t("crest")}: {fmtNum(r.peak_p50, 2, lang)} m ({fmtNum(r.peak_p10, 2, lang)}–{fmtNum(r.peak_p90, 2, lang)}), {dShort(r.crest_date_p50)}
              </Text>
              <Text style={styles.v}>
                {t("chanceAbove", { v: fmtNum(9.01, 2, lang) })}: {Math.round(r.p_9_01 * 100)} % · {t("chanceAbove", { v: fmtNum(8.5, 2, lang) })}: {Math.round(r.p_8_5 * 100)} %
              </Text>
              <Text style={styles.v}>
                {t("belowAgain")}: {dShort(r.below75_p50)} · {t("daysAbove75")}: {Math.round(r.days_above75_p50)}
              </Text>
            </View>
          ))}
          <P muted>{t("belowRange", { lo: dLong(scen.data.rows[0].below75_p10), hi: dLong(scen.data.rows[0].below75_p90), mid: dLong(scen.data.rows[0].below75_p50) })}</P>
        </Card>
      ) : null}

      {isAsu && routing.data ? (
        <Card>
          <H2>{t("routedTitle")}</H2>
          {routing.data.rows.map((r) => (
            <View key={r.horizon_days} style={styles.tr}>
              <Text style={[styles.td, { flex: 1.2 }]}>{dShort(r.date)}</Text>
              <Text style={[styles.td, styles.num]}>{fmtNum(r.level_m, 2, lang)} m</Text>
              <Text style={[styles.td, styles.num, { color: colors.muted }]}>{r.low_m != null && r.high_m != null ? `${fmtNum(r.low_m, 2, lang)}–${fmtNum(r.high_m, 2, lang)}` : ""}</Text>
            </View>
          ))}
          {(() => {
            const last = routing.data.rows[routing.data.rows.length - 1];
            const first = routing.data.rows[0];
            return (
              <P muted>
                {t("routedNote", { n: first.n_tests, e: `${fmtNum(first.test_rmse_m, 2, lang)}–${fmtNum(last.test_rmse_m, 2, lang)}` })}
              </P>
            );
          })()}
        </Card>
      ) : null}

      <P muted>{t("modelRun", { date: fmtDate(fc.run_date, { day: "numeric", month: "long", year: "numeric" }, lang) })}.</P>
      <NotOfficial />
    </Screen>
  );
}

const styles = StyleSheet.create({
  tr: { flexDirection: "row", gap: 8, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, alignItems: "center" },
  td: { flex: 1, fontSize: 15, color: colors.ink },
  num: { textAlign: "right", fontVariant: ["tabular-nums"] },
  block: { gap: 2, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  k: { fontSize: 15, fontWeight: "600", color: colors.ink },
  rec: { fontSize: 16, lineHeight: 23, color: colors.ink },
  v: { fontSize: 14, color: colors.muted, lineHeight: 20 },
});
