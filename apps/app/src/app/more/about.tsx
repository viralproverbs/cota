import React from "react";
import { Card, H2, NotOfficial, P, Screen } from "@/components/ui";
import { useLang } from "@/lib/lang";

export default function AboutScreen() {
  const { t } = useLang();
  return (
    <Screen title={t("aboutTitle")}>
      <P>{t("aboutWhat")}</P>
      <NotOfficial />
      <Card>
        <H2>{t("aboutMethod")}</H2>
        <P>{t("aboutMethodText")}</P>
        <H2>{t("aboutLimits")}</H2>
        <P>{t("aboutLimitsText")}</P>
        <H2>{t("aboutSources")}</H2>
        <P>{t("aboutSourcesText")}</P>
        <H2>{t("aboutPrivacy")}</H2>
        <P>{t("aboutPrivacyText")}</P>
      </Card>
    </Screen>
  );
}
