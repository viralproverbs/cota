import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { es, gn, unreviewedGuarani, type GnEntry } from "@cota/i18n";
import { Card, H2, P } from "@/components/ui";
import { useLang } from "@/lib/lang";
import { colors, space } from "@/lib/theme";

/** Every string still waiting for a Guaraní speaker, with the Spanish source and the current draft if any. */
export function GuaraniChecklist() {
  const { t } = useLang();
  const keys = unreviewedGuarani();
  const drafts = gn as Record<string, GnEntry | undefined>;
  const withDraft = keys.filter((k) => drafts[k]?.text);
  return (
    <Card>
      <H2>{t("adminGuaraniTitle")}</H2>
      <P muted>{t("adminGuaraniNote", { n: keys.length, drafts: withDraft.length })}</P>
      <View style={{ gap: space.sm }}>
        {keys.map((k) => (
          <View key={k} style={styles.row} accessibilityRole="text">
            <Text style={styles.key}>{k}</Text>
            <Text style={styles.es}>{(es as Record<string, string>)[k]}</Text>
            <Text style={[styles.gn, !drafts[k]?.text && { color: colors.muted, fontStyle: "italic" }]}>{drafts[k]?.text || t("adminGuaraniNoDraft")}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingBottom: 6, gap: 2 },
  key: { fontSize: 11, color: colors.muted, fontFamily: "monospace" },
  es: { fontSize: 14, color: colors.ink },
  gn: { fontSize: 14, color: colors.teal, fontWeight: "600" },
});
