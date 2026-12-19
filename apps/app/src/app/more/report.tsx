/**
 * "Avisar": a typed community report. No account, no free text between users beyond a 140-character note,
 * coordinates rounded to ~30 m before they leave the phone, photos reviewed before anyone sees them.
 */
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, TextInput } from "react-native";
import { fmtDate } from "@cota/i18n";
import { Card, Chip, H2, NotOfficial, P, Row, Screen } from "@/components/ui";
import { DEPTH_KEY, EmergencyCard, TYPE_ICON, TYPE_KEY, reportColor } from "@/components/reports/common";
import { Icon as Ionicons } from "@/components/Icon";
import { DEPTHS, REPORT_TYPES, WATER_TYPES, inArea, submitReport, type Depth, type ReportType } from "@/lib/api";
import { HAS_BACKEND } from "@/lib/env";
import { useLang } from "@/lib/lang";
import { roundCoord } from "@/lib/places";
import { colors, space } from "@/lib/theme";

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "sent"; expires: string; photoReview: boolean } | { kind: "error"; text: string };

/** Pick a photo (web only) and return it as a downscaled JPEG base64 string plus a preview URI. */
function pickPhotoWeb(): Promise<{ base64: string; uri: string } | null> {
  return new Promise((resolve) => {
    if (Platform.OS !== "web" || typeof document === "undefined") return resolve(null);
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    (input as HTMLInputElement & { capture?: string }).capture = "environment";
    input.style.display = "none";
    input.onchange = () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return resolve(null);
      const url = URL.createObjectURL(file);
      const img = new window.Image();
      img.onload = () => {
        const max = 1280;
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL("image/jpeg", 0.8);
        URL.revokeObjectURL(url);
        resolve({ base64: data.replace(/^data:image\/jpeg;base64,/, ""), uri: data });
      };
      img.onerror = () => resolve(null);
      img.src = url;
    };
    document.body.appendChild(input);
    input.click();
  });
}

function parseCoords(s: string): { lat: number; lon: number } | null {
  const m = s.replace(/;/g, ",").split(",").map((x) => parseFloat(x.trim()));
  if (m.length < 2 || !isFinite(m[0]) || !isFinite(m[1])) return null;
  return { lat: m[0], lon: m[1] };
}

export default function ReportScreen() {
  const { t, lang } = useLang();
  const router = useRouter();
  const params = useLocalSearchParams<{ type?: string; lat?: string; lon?: string }>();
  const [type, setType] = useState<ReportType>(REPORT_TYPES.includes(params.type as ReportType) ? (params.type as ReportType) : "street_flooded");
  const [depth, setDepth] = useState<Depth | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(() => {
    const lat = parseFloat(params.lat ?? ""), lon = parseFloat(params.lon ?? "");
    return isFinite(lat) && isFinite(lon) ? { lat, lon } : null;
  });
  const [coordText, setCoordText] = useState("");
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<{ base64: string; uri: string } | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const isWater = WATER_TYPES.includes(type);
  const outside = coords ? !inArea(coords.lat, coords.lon) : false;
  const canSend = !!coords && !outside && status.kind !== "sending" && status.kind !== "sent";

  const locate = useCallback(() => {
    setLocError(null);
    if (Platform.OS !== "web" || typeof navigator === "undefined" || !navigator.geolocation) {
      setLocError(t("locationDenied"));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude });
      },
      () => {
        setLocating(false);
        setLocError(t("locationDenied"));
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  }, [t]);

  const onCoordText = (s: string) => {
    setCoordText(s);
    const c = parseCoords(s);
    if (c) setCoords(c);
  };

  const send = async () => {
    if (!coords) return;
    setStatus({ kind: "sending" });
    const r = await submitReport({ type, depth: isWater ? depth : null, lat: coords.lat, lon: coords.lon, note, photo: photo?.base64 ?? null });
    if (r.ok) setStatus({ kind: "sent", expires: r.expires_at, photoReview: r.photo_pending_review });
    else if (r.reason === "no_backend") setStatus({ kind: "error", text: `${t("noBackend")} ${t("helpReportText")}` });
    else if (r.reason === "rate_limited") setStatus({ kind: "error", text: t("tooMany") });
    else setStatus({ kind: "error", text: t("reportFailed", { reason: r.detail ?? r.reason }) });
  };

  const rounded = useMemo(() => (coords ? `${roundCoord(coords.lat).toFixed(3)}, ${roundCoord(coords.lon).toFixed(3)}` : ""), [coords]);

  return (
    <Screen title={t("reportTitle")}>
      {type === "need_help" ? <EmergencyCard /> : null}
      <P muted>{t("reportIntro")}</P>

      <Card>
        <H2>{t("reportType")}</H2>
        <Row wrap>
          {REPORT_TYPES.map((k) => (
            <Pressable
              key={k}
              onPress={() => setType(k)}
              accessibilityRole="button"
              accessibilityState={{ selected: type === k }}
              style={({ pressed }) => [styles.typeChip, type === k && { backgroundColor: reportColor(k), borderColor: reportColor(k) }, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name={TYPE_ICON[k]} size={18} color={type === k ? "#fff" : reportColor(k)} />
              <Text style={[styles.typeText, type === k && { color: "#fff" }]}>{t(TYPE_KEY[k])}</Text>
            </Pressable>
          ))}
        </Row>
        {isWater ? (
          <>
            <H2>{t("reportDepth")}</H2>
            <Row wrap>
              {DEPTHS.map((d) => (
                <Chip key={d} label={t(DEPTH_KEY[d])} selected={depth === d} onPress={() => setDepth(depth === d ? null : d)} />
              ))}
            </Row>
          </>
        ) : null}
      </Card>

      <Card>
        <H2>{t("reportWhere")}</H2>
        <Row wrap>
          <Pressable onPress={locate} accessibilityRole="button" style={({ pressed }) => [styles.btn, pressed && { opacity: 0.7 }]}>
            <Ionicons name="locate-outline" size={18} color="#fff" />
            <Text style={styles.btnText}>{locating ? t("locating") : t("useMyLocation")}</Text>
          </Pressable>
        </Row>
        {locError ? <P muted>{locError}</P> : null}
        <TextInput
          value={coordText}
          onChangeText={onCoordText}
          placeholder={t("coordsHint")}
          placeholderTextColor={colors.muted}
          style={styles.input}
          accessibilityLabel={t("coordsHint")}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {coords ? (
          <P muted>
            {rounded} · {t("roundedNote")}
          </P>
        ) : null}
        {outside ? <Text style={{ color: colors.red }}>{t("outsideArea")}</Text> : null}
      </Card>

      <Card>
        <H2>{t("reportNote")}</H2>
        <TextInput
          value={note}
          onChangeText={(s) => setNote(s.slice(0, 140))}
          multiline
          numberOfLines={3}
          style={[styles.input, { minHeight: 72, textAlignVertical: "top" }]}
          accessibilityLabel={t("reportNote")}
          maxLength={140}
        />
        <Text style={{ color: colors.muted, fontSize: 12, textAlign: "right" }}>{note.length} / 140</Text>
        {Platform.OS === "web" ? (
          <>
            <H2>{t("reportPhoto")}</H2>
            <Row wrap>
              <Pressable
                onPress={async () => {
                  const p = await pickPhotoWeb();
                  if (p) setPhoto(p);
                }}
                accessibilityRole="button"
                style={({ pressed }) => [styles.btnOutline, pressed && { opacity: 0.7 }]}
              >
                <Ionicons name="camera-outline" size={18} color={colors.teal} />
                <Text style={styles.btnOutlineText}>{t("choosePhoto")}</Text>
              </Pressable>
              {photo ? <Chip label={t("removePhoto")} onPress={() => setPhoto(null)} /> : null}
            </Row>
            {photo ? <Image source={{ uri: photo.uri }} style={{ width: "100%", height: 180, borderRadius: 10 }} resizeMode="cover" accessibilityLabel={t("reportPhoto")} /> : null}
            <P muted>{t("photoReviewNote")}</P>
          </>
        ) : null}
      </Card>

      <P muted>{t("reportRules")}</P>

      {status.kind === "sent" ? (
        <Card style={{ backgroundColor: "#ecfdf5" }}>
          <P>{t("reportSent", { date: fmtDate(status.expires, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }, lang) })}</P>
          {status.photoReview ? <P muted>{t("reportSentPhotoReview")}</P> : null}
          <Row wrap>
            <Chip label={t("getAround")} onPress={() => router.replace("/more/get-around")} />
          </Row>
        </Card>
      ) : (
        <Pressable onPress={send} disabled={!canSend} accessibilityRole="button" accessibilityState={{ disabled: !canSend }} style={({ pressed }) => [styles.send, !canSend && { opacity: 0.45 }, pressed && { opacity: 0.8 }]}>
          <Ionicons name="send" size={18} color="#fff" />
          <Text style={styles.sendText}>{status.kind === "sending" ? t("reportSending") : t("reportSend")}</Text>
        </Pressable>
      )}
      {status.kind === "error" ? (
        <Card style={{ backgroundColor: "#fff7ed" }}>
          <P>{status.text}</P>
          {!HAS_BACKEND ? <P muted>{t("helpSen")}</P> : null}
        </Card>
      ) : null}
      <NotOfficial />
    </Screen>
  );
}

const styles = StyleSheet.create({
  typeChip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.chip, borderRadius: 999, paddingHorizontal: 12, minHeight: 44 },
  typeText: { fontSize: 14, color: colors.ink },
  btn: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.teal, borderRadius: 999, paddingHorizontal: 16, minHeight: 44 },
  btnText: { color: "#fff", fontWeight: "600", fontSize: 15 },
  btnOutline: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: colors.teal, borderRadius: 999, paddingHorizontal: 16, minHeight: 44 },
  btnOutlineText: { color: colors.teal, fontWeight: "600", fontSize: 15 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10, fontSize: 16, color: colors.ink, backgroundColor: "#fff", minHeight: 44 },
  send: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.teal, borderRadius: 12, minHeight: 52, paddingHorizontal: space.md },
  sendText: { color: "#fff", fontWeight: "700", fontSize: 17 },
});
