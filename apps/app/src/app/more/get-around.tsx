import React from "react";
import { Card, NotOfficial, P, Screen } from "@/components/ui";
import { useLang } from "@/lib/lang";

export default function GetAroundScreen() {
  const { t } = useLang();
  return (
    <Screen title={t("getAround")}>
      <Card>
        <P>{t("helpReportText")}</P>
        <P>{t("helpDuringText")}</P>
      </Card>
      <NotOfficial />
    </Screen>
  );
}
