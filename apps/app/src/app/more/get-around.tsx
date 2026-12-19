/**
 * "Moverse": what is between you and where you are going. Nearby community reports (confirm or clear them),
 * shelters, and a hand-off to Google Maps or Waze with the warning that those routes do not avoid flooded
 * streets yet. In-app routing with flood exclusions arrives with the routing server (PLAN milestone 7).
 */
import { Icon as Ionicons } from "@/components/Icon";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { DEPTH_KEY, TYPE_KEY, TypeBadge, useAgo, useDistance } from "@/components/reports/common";
import { Card, Chip, H2, ListItem, NotOfficial, P, Row, Screen } from "@/components/ui";
import { distanceKm, listReports, listShelters, voteReport, type Report, type Shelter } from "@/lib/api";
import { HAS_BACKEND } from "@/lib/env";
import { useLang } from "@/lib/lang";
import { colors, space } from "@/lib/theme";

type Pos = { lat: number; lon: number };
const NEAR_KM = 3;

function useGeolocation(): { pos: Pos | null; denied: boolean; ask: () => void } {
  const [pos, setPos] = useState<Pos | null>(null);
  const [denied, setDenied] = useState(false);
  const ask = useCallback(() => {
    if (Platform.OS !== "web" || typeof navigator === "undefined" || !navigator.geolocation) return setDenied(true);
    navigator.geolocation.getCurrentPosition(
      (p) => setPos({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => setDenied(true),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 },
    );
  }, []);
  useEffect(() => {
    // only ask on open when the browser already granted it (no surprise prompt on the first visit)
    const g = typeof navigator !== "undefined" ? (navigator as Navigator & { permissions?: Permissions }).permissions : undefined;
    g?.query({ name: "geolocation" as PermissionName }).then((s) => s.state === "granted" && ask()).catch(() => undefined);
  }, [ask]);
  return { pos, denied, ask };
}

export default function GetAroundScreen() {
  const { t, lang } = useLang();
  const router = useRouter();
  const ago = useAgo();
  const dist = useDistance();
  const { pos, ask } = useGeolocation();
  const [reports, setReports] = useState<Report[] | null>(null);
  const [shelters, setShelters] = useState<Shelter[] | null>(null);
  const [backendMsg, setBackendMsg] = useState<string | null>(null);
  const [voted, setVoted] = useState<Record<string, 1 | -1 | "err">>({});
  const [dest, setDest] = useState("");

  const load = useCallback(async () => {
    const [r, s] = await Promise.all([listReports(), listShelters()]);
    if (r.ok) setReports(r.rows);
    else {
      setReports([]);
      setBackendMsg(r.reason === "no_backend" ? t("reportsNoBackendList") : t("loadError"));
    }
    setShelters(s.ok ? s.rows : []);
  }, [t]);
  useEffect(() => {
    const id = setTimeout(load, 0); // after the first paint, not inside the effect body
    return () => clearTimeout(id);
  }, [load]);

  const withDistance = useMemo(() => {
    const rows = (reports ?? []).map((r) => ({ r, km: pos ? distanceKm(pos.lat, pos.lon, r.lat, r.lon) : null }));
    if (pos) rows.sort((a, b) => (a.km ?? 0) - (b.km ?? 0));
    return rows;
  }, [reports, pos]);
  const nearby = withDistance.filter((x) => x.km != null && x.km <= NEAR_KM);

  const vote = async (id: string, v: 1 | -1) => {
    const r = await voteReport(id, v);
    setVoted((m) => ({ ...m, [id]: r.ok ? v : "err" }));
  };

  const go = (app: "google" | "waze") => {
    const q = encodeURIComponent(dest.trim());
    if (!q) return;
    const url = app === "google" ? `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=driving` : `https://waze.com/ul?q=${q}&navigate=yes`;
    Linking.openURL(url).catch(() => undefined);
  };

  const shelterStatus = (s: Shelter) => (s.status === "open" ? t("shelterOpen") : s.status === "full" ? t("shelterFull") : s.status === "closed" ? t("shelterClosed") : t("shelterUnknown"));

  return (
    <Screen title={t("getAround")}>
      <Card style={{ backgroundColor: "#fff7ed", borderColor: colors.orange }}>
        <H2>{t("beforeLeaving")}</H2>
        <P>{t("helpDuringText")}</P>
        {pos ? <P muted>{nearby.length ? t("reportsNearby", { n: nearby.length }) : t("reportsNearbyNone")}</P> : (
          <Row wrap>
            <Chip label={t("useMyLocation")} onPress={ask} />
            <Text style={{ color: colors.muted, fontSize: 13, alignSelf: "center" }}>{t("reportsLocationOff")}</Text>
          </Row>
        )}
      </Card>

      <Pressable onPress={() => router.push("/more/report")} accessibilityRole="button" style={({ pressed }) => [styles.reportBtn, pressed && { opacity: 0.8 }]}>
        <Ionicons name="megaphone-outline" size={20} color="#fff" />
        <Text style={styles.reportBtnText}>{t("makeReport")}</Text>
      </Pressable>

      <Row>
        <H2>{pos ? t("nearbyReports") : t("allReports")}</H2>
        <View style={{ flex: 1 }} />
        <Chip label={t("refresh")} onPress={load} />
      </Row>
      {backendMsg ? <P muted>{backendMsg}</P> : null}
      {reports && reports.length === 0 && !backendMsg ? <P muted>{t("noReports")}</P> : null}
      {(pos ? nearby : withDistance).length ? (
        <Card style={{ padding: 0, gap: 0 }}>
          {(pos ? nearby : withDistance).slice(0, 50).map(({ r, km }) => {
            const confirmations = Math.max(0, Math.round((r.confidence - 0.5) / 0.15));
            const v = voted[r.id];
            return (
              <View key={r.id} style={styles.reportRow}>
                <TypeBadge type={r.type} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.reportTitle}>
                    {t(TYPE_KEY[r.type])}
                    {r.depth ? ` · ${t(DEPTH_KEY[r.depth])}` : ""}
                  </Text>
                  <Text style={styles.reportSub}>
                    {ago(r.created_at)}
                    {km != null ? ` · ${dist(km)}` : ""} · {confirmations > 0 ? t("confirmedBy", { n: confirmations }) : t("unconfirmed")}
                  </Text>
                  {r.note ? <Text style={styles.reportNote}>{r.note}</Text> : null}
                  <Row wrap>
                    {v === 1 || v === -1 ? (
                      <Text style={{ color: colors.teal, fontSize: 13 }}>{t("voted")}</Text>
                    ) : (
                      <>
                        <Chip label={t("stillThere")} onPress={() => vote(r.id, 1)} />
                        <Chip label={t("gone")} onPress={() => vote(r.id, -1)} />
                      </>
                    )}
                    {v === "err" ? <Text style={{ color: colors.muted, fontSize: 13 }}>{t("loadError")}</Text> : null}
                  </Row>
                </View>
              </View>
            );
          })}
        </Card>
      ) : null}

      <H2>{t("shelters")}</H2>
      {shelters && shelters.length ? (
        <Card style={{ padding: 0, gap: 0 }}>
          {shelters.map((s) => (
            <ListItem
              key={s.id}
              title={s.name}
              subtitle={`${shelterStatus(s)}${s.capacity ? ` · ${t("capacity", { n: s.capacity })}` : ""}${pos ? ` · ${dist(distanceKm(pos.lat, pos.lon, s.lat, s.lon))}` : ""}`}
              right={<Ionicons name="navigate-outline" size={20} color={colors.muted} />}
              onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}&travelmode=driving`).catch(() => undefined)}
            />
          ))}
        </Card>
      ) : (
        <P muted>{t("noShelters")}</P>
      )}

      <Card>
        <H2>{t("goWith")}</H2>
        <Text style={{ color: colors.red, fontWeight: "600", lineHeight: 21 }}>{t("routeWarning")}</Text>
        <Text style={{ color: colors.muted, fontSize: 13 }}>{t("destination")}</Text>
        <TextInput value={dest} onChangeText={setDest} placeholder={t("destinationHint")} placeholderTextColor={colors.muted} style={styles.input} accessibilityLabel={t("destination")} />
        <Row wrap>
          <Pressable onPress={() => go("google")} disabled={!dest.trim()} accessibilityRole="link" style={({ pressed }) => [styles.goBtn, !dest.trim() && { opacity: 0.45 }, pressed && { opacity: 0.8 }]}>
            <Ionicons name="map-outline" size={18} color="#fff" />
            <Text style={styles.goText}>Google Maps</Text>
          </Pressable>
          <Pressable onPress={() => go("waze")} disabled={!dest.trim()} accessibilityRole="link" style={({ pressed }) => [styles.goBtn, { backgroundColor: "#33ccff" }, !dest.trim() && { opacity: 0.45 }, pressed && { opacity: 0.8 }]}>
            <Ionicons name="car-outline" size={18} color="#fff" />
            <Text style={styles.goText}>Waze</Text>
          </Pressable>
        </Row>
        <P muted>{t("routingLater")}</P>
      </Card>
      {!HAS_BACKEND ? <P muted>{t("helpSen")}</P> : null}
      <Text style={{ color: colors.muted, fontSize: 12 }}>{lang === "en" ? "Reports expire on their own; distances are from your rounded position." : "Los avisos caducan solos; las distancias se miden desde tu posición redondeada."}</Text>
      <NotOfficial />
    </Screen>
  );
}

const styles = StyleSheet.create({
  reportBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.orange, borderRadius: 12, minHeight: 52 },
  reportBtnText: { color: "#fff", fontWeight: "700", fontSize: 17 },
  reportRow: { flexDirection: "row", gap: space.md, padding: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, alignItems: "flex-start" },
  reportTitle: { fontSize: 16, fontWeight: "600", color: colors.ink },
  reportSub: { fontSize: 13, color: colors.muted },
  reportNote: { fontSize: 14, color: colors.ink, marginTop: 2 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 10, fontSize: 16, color: colors.ink, backgroundColor: "#fff", minHeight: 44 },
  goBtn: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#1a73e8", borderRadius: 999, paddingHorizontal: 16, minHeight: 44 },
  goText: { color: "#fff", fontWeight: "600", fontSize: 15 },
});
