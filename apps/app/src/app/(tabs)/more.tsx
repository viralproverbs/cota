import Constants from "expo-constants";
import { useRouter } from "expo-router";
import React from "react";
import { Text } from "react-native";
import { LANG_NAMES, LANGS } from "@cota/i18n";
import { Card, Chip, H2, ListItem, NotOfficial, P, Row, Screen } from "@/components/ui";
import { useLang } from "@/lib/lang";
import { colors } from "@/lib/theme";

export default function MoreScreen() {
  const { t, lang, setLang } = useLang();
  const router = useRouter();
  const chevron = <Text style={{ fontSize: 22, color: colors.muted, lineHeight: 24 }} accessibilityElementsHidden>{"\u203A"}</Text>;
  return (
    <Screen title={t("tabMore")}>
      <Card style={{ padding: 0, gap: 0 }}>
        <ListItem title={t("getAround")} right={chevron} onPress={() => router.push("/more/get-around")} />
        <ListItem title={t("makeReport")} right={chevron} onPress={() => router.push("/more/report")} />
        <ListItem title={t("help")} right={chevron} onPress={() => router.push("/more/help")} />
        <ListItem title={t("about")} right={chevron} onPress={() => router.push("/more/about")} />
        <ListItem title={t("aboutPrivacy")} right={chevron} onPress={() => router.push("/more/privacy")} />
      </Card>
      <Card>
        <H2>{t("language")}</H2>
        <Row wrap>
          {LANGS.map((l) => (
            <Chip key={l} label={LANG_NAMES[l]} selected={lang === l} onPress={() => setLang(l)} />
          ))}
        </Row>
        {lang === "gn" ? <P muted>{"Guaraní: ñe'ẽ oñehesa'ỹijóva mboyve ojehecha castellano-pe. (Las frases aún no revisadas se muestran en español.)"}</P> : null}
      </Card>
      <NotOfficial />
      <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center" }}>{t("version", { v: Constants.expoConfig?.version ?? "dev" })}</Text>
    </Screen>
  );
}
