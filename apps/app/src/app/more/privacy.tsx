import React from "react";
import { Card, H2, P, Screen } from "@/components/ui";
import { PRIVACY, PRIVACY_VERSION } from "@/content/privacy";
import { useLang } from "@/lib/lang";

export default function PrivacyScreen() {
  const { t, lang } = useLang();
  const sections = PRIVACY[lang === "en" ? "en" : "es"];
  return (
    <Screen title={t("aboutPrivacy")}>
      <P muted>{PRIVACY_VERSION}</P>
      {sections.map((s) => (
        <Card key={s.title}>
          <H2>{s.title}</H2>
          {s.body.map((b, i) => (
            <P key={i}>{b}</P>
          ))}
        </Card>
      ))}
    </Screen>
  );
}
