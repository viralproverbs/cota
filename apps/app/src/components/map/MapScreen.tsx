/** Native placeholder: the interactive map runs on the web until the native map decision (milestone 3 close). */
import React from "react";
import type { Summary } from "@cota/data";
import { fmtDate, fmtNum } from "@cota/i18n";
import { Big, Card, Loading, NotOfficial, P, Row, Screen } from "@/components/ui";
import { useJson } from "@/lib/data";
import { useLang } from "@/lib/lang";

export default function MapScreen() {
  const { t, lang } = useLang();
  const s = useJson<Summary>("latest/summary.json");
  return (
    <Screen title={t("mapTitle")}>
      <NotOfficial />
      <Card>
        <P>{t("mapNative")}</P>
      </Card>
      {s.data ? (
        <Card>
          <Row wrap>
            <Big label={`Asunción · ${t("today")}`} value={fmtNum(s.data.asuncion, 2, lang)} unit="m" />
            <Big label={t("crest")} value={fmtNum(s.data.median_crest, 2, lang)} unit="m" />
            <Big label={t("chanceAboveRecord")} value={`${Math.round(s.data.p_record * 100)} %`} />
          </Row>
          <P muted>
            {t("crestRange", { lo: fmtNum(s.data.crest_p10, 2, lang), hi: fmtNum(s.data.crest_p90, 2, lang) })}, {t("around", { date: fmtDate(s.data.crest_date, { day: "numeric", month: "long" }, lang) })}.{" "}
            {t("belowAgain")}: {fmtDate(s.data.below75_p50, { day: "numeric", month: "long" }, lang)}. {t("modelRun", { date: fmtDate(s.data.run_date, { day: "numeric", month: "long", year: "numeric" }, lang) })}.
          </P>
        </Card>
      ) : (
        <Loading error={s.error} />
      )}
    </Screen>
  );
}

// Re-exported so the places tab loads the picker from this same chunk: MapLibre then lives in one async
// chunk instead of the shared shell (docs/quality.md).
export { default as PlacePicker } from "@/components/places/PlacePicker";
