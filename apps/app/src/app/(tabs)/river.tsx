import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import type { MapGauge } from "@cota/data";
import { fmtDate, fmtNum } from "@cota/i18n";
import { GaugeChart } from "@/components/river/GaugeChart";
import { Big, Card, H2, ListItem, Loading, NotOfficial, P, Row, Screen } from "@/components/ui";
import { useLang } from "@/lib/lang";
import { lastAndChange, signed, trend, useRiverData } from "@/lib/river";
import { colors } from "@/lib/theme";

const UPSTREAM = new Set(["Ladário", "Porto Murtinho", "Paso de Patria"]);

export default function RiverScreen() {
  const { t, lang } = useLang();
  const router = useRouter();
  const { summary, forecast, recent, stations } = useRiverData(lang);
  const fc = forecast.data;
  const rc = recent.data;
  const s = summary.data;
  if (!s || !fc || !rc) return <Screen title={t("riverTitle")}><Loading error={summary.error ?? forecast.error ?? recent.error} /></Screen>;

  const asu = fc.gauges.find((g) => g.id === "asuncion");
  const asuChange = lastAndChange(rc.gauges["asuncion"]).change;
  const dateLong = (iso: string) => fmtDate(iso, { day: "numeric", month: "long" }, lang);
  const off = fc.drivers.official;
  const upstream = (stations.data?.rows ?? []).filter((r) => [...UPSTREAM].some((u) => r.station.startsWith(u)));

  return (
    <Screen title={t("riverTitle")}>
      <P muted>{t("readingsOf", { date: fmtDate(s.run_date, { day: "numeric", month: "long", year: "numeric" }, lang) })}</P>
      {summary.stale ? <Loading stale date={s.run_date} /> : null}

      <Card>
        <H2>Asunción</H2>
        <Row wrap>
          <Big label={t("today")} value={fmtNum(s.asuncion, 2, lang)} unit="m" />
          <Big label={t("change24h")} value={asuChange == null ? "—" : signed(asuChange, 2, lang)} unit={asuChange == null ? undefined : `m · ${t(trend(asuChange))}`} />
          <Big label={t("crest")} value={fmtNum(s.median_crest, 2, lang)} unit="m" />
        </Row>
        <P>
          {t("crestRange", { lo: fmtNum(s.crest_p10, 2, lang), hi: fmtNum(s.crest_p90, 2, lang) })}, {t("around", { date: dateLong(s.crest_date) })}. {t("chanceAboveRecord")}: {Math.round(s.p_record * 100)} %.
        </P>
        <P muted>
          {t("noRainCrest")}: {fmtNum(s.no_rain, 2, lang)} m ({dateLong(fc.asuncion.no_rain_date)}). {t("belowAgain")}: {dateLong(s.below75_p50)}.
        </P>
        {asu ? (
          <>
            <Text style={styles.sub}>{t("sixMonths")}</Text>
            <GaugeChart gauge={asu} recent={rc} scenario="ALL" forecastStart={fc.start} forecastDays={150} />
          </>
        ) : null}
        <P muted>{t("tapForMore")}</P>
        <ListItem title={t("asuncionModel")} subtitle={t("modelRun", { date: fmtDate(s.run_date, { day: "numeric", month: "long" }, lang) })} right={<Chevron />} onPress={() => router.push("/river/asuncion")} />
      </Card>

      <H2>{t("gauges")}</H2>
      <Card style={{ padding: 0, gap: 0 }}>
        {fc.gauges.map((g) => (
          <GaugeRow key={g.id} g={g} change={lastAndChange(rc.gauges[g.id]).change} onPress={() => router.push(`/river/${g.id}`)} />
        ))}
      </Card>

      {upstream.length ? (
        <>
          <H2>{t("upstream")}</H2>
          <Card style={{ padding: 0, gap: 0 }}>
            {upstream.map((r) => (
              <ListItem
                key={r.station}
                title={r.station}
                subtitle={`${fmtDate(r.date, { day: "numeric", month: "short" }, lang)} · ${t("noForecast")}`}
                right={
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={styles.level}>{fmtNum(r.today_m, 2, lang)} m</Text>
                    {r.change_m != null ? <Text style={styles.change}>{signed(r.change_m, 2, lang)} m</Text> : null}
                  </View>
                }
              />
            ))}
          </Card>
        </>
      ) : null}

      <H2>{t("drivers")}</H2>
      <Card>
        <Text style={styles.k}>{t("enso")}: {fc.drivers.enso.class.replace(/_/g, " ")}</Text>
        <P muted>{fc.drivers.enso.note}</P>
        <Text style={styles.k}>{t("pantanal")}: {fc.drivers.pantanal.class} · Ladário {fmtNum(fc.drivers.pantanal.ladario_m, 2, lang)} m ({fmtDate(fc.drivers.pantanal.ladario_date, { day: "numeric", month: "short" }, lang)}, {signed(fc.drivers.pantanal.trend_14d_m, 2, lang)} m / 14 d)</Text>
        <P muted>{fc.drivers.pantanal.note}</P>
      </Card>
      <Card>
        <Text style={styles.k}>{t("officialBulletin")} · {t("issued", { date: fmtDate(off.issued, { day: "numeric", month: "long" }, lang) })}</Text>
        <View style={styles.table}>
          <View style={styles.tr}>
            <Text style={[styles.th, { flex: 1.4 }]}>{t("gauge")}</Text>
            {off.dates.map((d) => <Text key={d} style={styles.th}>{fmtDate(d, { day: "numeric", month: "short" }, lang)}</Text>)}
          </View>
          {Object.entries(off.stations).map(([id, vals]) => (
            <View key={id} style={styles.tr}>
              <Text style={[styles.td, { flex: 1.4 }]}>{fc.gauges.find((g) => g.id === id)?.name ?? id}</Text>
              {vals.map((v, k) => <Text key={k} style={styles.td}>{fmtNum(v, 2, lang)} m</Text>)}
            </View>
          ))}
        </View>
        <P muted>{t("source")}: {off.source}</P>
        {off.foro ? <P muted>{off.foro}</P> : null}
      </Card>
      <P muted>{t("dataNote")} {t("modelRun", { date: fmtDate(s.run_date, { day: "numeric", month: "long", year: "numeric" }, lang) })}.</P>
      <NotOfficial />
    </Screen>
  );
}

function GaugeRow({ g, change, onPress }: { g: MapGauge; change: number | null; onPress: () => void }) {
  const { t, lang } = useLang();
  const above = !g.short_record && g.today > g.record;
  const sc = g.sc.ALL;
  return (
    <ListItem
      title={g.name}
      subtitle={`${t("crest")} ${fmtNum(sc.peak[1], 2, lang)} m (${fmtNum(sc.peak[0], 2, lang)}–${fmtNum(sc.peak[2], 2, lang)}) · ${fmtDate(sc.crest, { day: "numeric", month: "short" }, lang)} · ${t("record")} ${fmtNum(g.record, 2, lang)} m${g.short_record ? ` (${t("shortRecord")})` : ""}`}
      right={
        <View style={{ alignItems: "flex-end" }}>
          <Text style={[styles.level, above && { color: colors.red }]}>{fmtNum(g.today, 2, lang)} m</Text>
          {change != null ? <Text style={[styles.change, { color: trend(change) === "rising" ? colors.orangeText : trend(change) === "falling" ? colors.blue : colors.muted }]}>{signed(change, 2, lang)} m · {t(trend(change))}</Text> : null}
          {above ? <Text style={{ fontSize: 11, color: colors.red }}>{t("aboveRecord")}</Text> : null}
        </View>
      }
      onPress={onPress}
    />
  );
}

function Chevron() {
  return <Text style={{ color: colors.muted, fontSize: 20 }}>›</Text>;
}

const styles = StyleSheet.create({
  sub: { fontSize: 14, fontWeight: "600", color: colors.ink, marginTop: 4 },
  level: { fontSize: 20, fontWeight: "700", color: colors.ink, fontVariant: ["tabular-nums"] },
  change: { fontSize: 12, color: colors.muted, fontVariant: ["tabular-nums"] },
  k: { fontSize: 15, fontWeight: "600", color: colors.ink },
  table: { gap: 2 },
  tr: { flexDirection: "row", gap: 6, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  th: { flex: 1, fontSize: 12, color: colors.muted, textAlign: "right" },
  td: { flex: 1, fontSize: 14, color: colors.ink, textAlign: "right", fontVariant: ["tabular-nums"] },
});
