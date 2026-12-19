import React, { useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { fmtDate, fmtNum } from "@cota/i18n";
import type { ModerationAction, QueuePhoto, QueueReport } from "@/lib/adminApi";
import { useLang } from "@/lib/lang";
import { colors, radius, space } from "@/lib/theme";

type Key = Parameters<ReturnType<typeof useLang>["t"]>[0];

const TYPE_KEY: Record<string, Key> = {
  street_flooded: "adminType_street_flooded",
  road_closed: "adminType_road_closed",
  bridge_overflow: "adminType_bridge_overflow",
  sewage: "adminType_sewage",
  power_line: "adminType_power_line",
  need_help: "adminType_need_help",
  shelter_status: "adminType_shelter_status",
};

export function typeLabel(t: ReturnType<typeof useLang>["t"], type: string): string {
  const k = TYPE_KEY[type];
  return k ? t(k) : type;
}

function Button({ label, onPress, danger, disabled }: { label: string; onPress: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.btn, danger && styles.btnDanger, (pressed || disabled) && { opacity: 0.6 }]}
    >
      <Text style={[styles.btnText, danger && { color: "#fff" }]}>{label}</Text>
    </Pressable>
  );
}

export function PhotoCard({ item, busy, onAction }: { item: QueuePhoto; busy: boolean; onAction: (a: ModerationAction, reason: string) => void }) {
  const { t, lang } = useLang();
  const [reason, setReason] = useState("");
  return (
    <View style={styles.card}>
      {item.photo_url ? <Image source={{ uri: item.photo_url }} style={styles.photo} accessibilityLabel={typeLabel(t, item.type)} /> : null}
      <Text style={styles.title}>{typeLabel(t, item.type)}{item.depth ? ` · ${item.depth}` : ""}</Text>
      <Text style={styles.meta}>
        {fmtDate(item.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, lang)} · {fmtNum(item.lat, 3, lang)}, {fmtNum(item.lon, 3, lang)} · {t("adminConfidence")} {Math.round(item.confidence * 100)} %
      </Text>
      {item.note ? <Text style={styles.note}>{item.note}</Text> : null}
      <TextInput
        value={reason}
        onChangeText={setReason}
        placeholder={t("adminReason")}
        placeholderTextColor={colors.muted}
        style={styles.input}
        accessibilityLabel={t("adminReason")}
        maxLength={200}
      />
      <View style={styles.row}>
        <Button label={t("adminApprovePhoto")} onPress={() => onAction("approve_photo", reason)} disabled={busy} />
        <Button label={t("adminRemove")} onPress={() => onAction("remove", reason)} disabled={busy} danger />
        <Button label={t("adminBan")} onPress={() => onAction("ban_device", reason)} disabled={busy} danger />
      </View>
    </View>
  );
}

export function ReportRow({ item, busy, onAction }: { item: QueueReport; busy: boolean; onAction: (a: ModerationAction) => void }) {
  const { t, lang } = useLang();
  const removed = item.status === "removed";
  return (
    <View style={[styles.rowItem, removed && { opacity: 0.55 }]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{typeLabel(t, item.type)}{item.depth ? ` · ${item.depth}` : ""}</Text>
        <Text style={styles.meta}>
          {item.status} · {Math.round(item.confidence * 100)} % · {fmtDate(item.created_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, lang)} → {fmtDate(item.expires_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, lang)}
        </Text>
        {item.note ? <Text style={styles.note}>{item.note}</Text> : null}
      </View>
      {removed ? <Button label={t("adminRestore")} onPress={() => onAction("restore")} disabled={busy} /> : <Button label={t("adminRemove")} onPress={() => onAction("remove")} disabled={busy} danger />}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: radius, padding: space.md, gap: space.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  photo: { width: "100%", aspectRatio: 4 / 3, borderRadius: 8, backgroundColor: colors.chip },
  title: { fontSize: 16, fontWeight: "600", color: colors.ink },
  meta: { fontSize: 13, color: colors.muted },
  note: { fontSize: 15, color: colors.ink },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingHorizontal: 10, minHeight: 44, color: colors.ink, backgroundColor: "#fff" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  rowItem: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  btn: { minHeight: 44, paddingHorizontal: 12, justifyContent: "center", borderRadius: 8, backgroundColor: colors.chip, borderWidth: 1, borderColor: colors.line },
  btnDanger: { backgroundColor: colors.red, borderColor: colors.red },
  btnText: { fontSize: 14, fontWeight: "600", color: colors.ink },
});
