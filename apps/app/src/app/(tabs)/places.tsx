import React from "react";
import { Card, NotOfficial, P, Screen } from "@/components/ui";
import { useLang } from "@/lib/lang";

export default function PlacesScreen() {
  const { t } = useLang();
  return (
    <Screen title={t("placesTitle")}>
      <Card>
        <P>{t("placesComing")}</P>
      </Card>
      <NotOfficial />
    </Screen>
  );
}
