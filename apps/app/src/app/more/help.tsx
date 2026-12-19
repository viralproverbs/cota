import React from "react";
import { Linking } from "react-native";
import { Card, H2, ListItem, NotOfficial, P, Screen } from "@/components/ui";
import { useLang } from "@/lib/lang";

export default function HelpScreen() {
  const { t } = useLang();
  return (
    <Screen title={t("helpTitle")}>
      <Card style={{ padding: 0, gap: 0 }}>
        <ListItem title={t("helpPolice")} onPress={() => Linking.openURL("tel:911")} />
        <ListItem title={t("helpFire")} onPress={() => Linking.openURL("tel:132")} />
        <ListItem title={t("helpSen")} onPress={() => Linking.openURL("https://www.sen.gov.py")} />
      </Card>
      <Card>
        <H2>{t("helpBefore")}</H2>
        <P>{t("helpBeforeText")}</P>
        <H2>{t("helpDuring")}</H2>
        <P>{t("helpDuringText")}</P>
        <H2>{t("helpAfter")}</H2>
        <P>{t("helpAfterText")}</P>
      </Card>
      <Card>
        <H2>{t("helpReport")}</H2>
        <P>{t("helpReportText")}</P>
      </Card>
      <NotOfficial />
    </Screen>
  );
}
