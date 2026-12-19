import React from "react";
import { Text, View } from "react-native";
import type { Summary } from "@cota/data";
import { fmtDate, fmtNum } from "@cota/i18n";
import { Big, Card, H2, ListItem, Loading, NotOfficial, P, Row, Screen } from "@/components/ui";
import { useJson } from "@/lib/data";
import { useLang } from "@/lib/lang";
import { colors } from "@/lib/theme";

const SHORT_RECORD = new Set(["Isla Margarita", "Itá Enramada", "Humaitá"]);

export default function RiverScreen() {
  const { t, lang } = useLang();
  const s = useJson<Summary>("latest/summary.json");
  if (!s.data) return <Screen title={t("riverTitle")}><Loading error={s.error} /></Screen>;
  const d = s.data;
  return (
    <Screen title={t("riverTitle")}>
      <P muted>{t("readingsOf", { date: fmtDate(d.run_date, { day: "numeric", month: "long", year: "numeric" }, lang) })}</P>
      <Card>
        <H2>{t("asuncionModel")}</H2>
        <Row wrap>
          <Big label={t("today")} value={fmtNum(d.asuncion, 2, lang)} unit="m" />
          <Big label={t("crest")} value={fmtNum(d.median_crest, 2, lang)} unit="m" />
          <Big label={t("noRainCrest")} value={fmtNum(d.no_rain, 2, lang)} unit="m" />
        </Row>
        <P muted>
          {t("crestRange", { lo: fmtNum(d.crest_p10, 2, lang), hi: fmtNum(d.crest_p90, 2, lang) })}, {t("around", { date: fmtDate(d.crest_date, { day: "numeric", month: "long" }, lang) })}. {t("chanceAboveRecord")}: {Math.round(d.p_record * 100)} %. {t("belowAgain")}: {fmtDate(d.below75_p50, { day: "numeric", month: "long" }, lang)}.
        </P>
      </Card>
      <H2>{t("gauge")}s</H2>
      <Card style={{ padding: 0, gap: 0 }}>
        {d.gauges.map((g) => {
          const short = SHORT_RECORD.has(g.name);
          const above = !short && g.today > g.record;
          return (
            <ListItem
              key={g.name}
              title={g.name}
              subtitle={`${t("crest")}: ${fmtNum(g.crest, 2, lang)} m (${fmtNum(g.crest_range[0], 2, lang)}–${fmtNum(g.crest_range[1], 2, lang)}) · ${fmtDate(g.crest_date, { day: "numeric", month: "short" }, lang)} · ${t("record")} ${fmtNum(g.record, 2, lang)} m${short ? ` (${t("shortRecord")})` : ""}`}
              right={
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={{ fontSize: 20, fontWeight: "700", color: above ? colors.red : colors.ink, fontVariant: ["tabular-nums"] }}>{fmtNum(g.today, 2, lang)} m</Text>
                  {above ? <Text style={{ fontSize: 11, color: colors.red }}>{t("aboveRecord")}</Text> : null}
                </View>
              }
            />
          );
        })}
      </Card>
      <NotOfficial />
    </Screen>
  );
}
