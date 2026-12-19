import { Icon as Ionicons } from "@/components/Icon";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { fmtDate } from "@cota/i18n";
import { PlaceCard } from "@/components/places/PlaceCard";
import { usePlaceData } from "@/components/places/usePlaceData";
import { Card, H2, Loading, NotOfficial, P, Screen } from "@/components/ui";
import { HAS_BACKEND } from "@/lib/env";
import { useLang } from "@/lib/lang";
import { MAX_PLACES, type SyncState, usePlaces } from "@/lib/placesStore";
import { colors, radius, space } from "@/lib/theme";

// Loaded on demand so MapLibre stays out of the shared bundle (docs/quality.md).
const PlacePicker = React.lazy(() => import("@/components/map/MapScreen").then((m) => ({ default: m.PlacePicker })));

type Picker = { open: false } | { open: true; initial: [number, number] | null };

export default function PlacesScreen() {
  const { t, lang } = useLang();
  const router = useRouter();
  const store = usePlaces(lang);
  const [picker, setPicker] = useState<Picker>({ open: false });
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const { forecast, forecastError, profiles } = usePlaceData(store.places.length > 0 || picker.open);

  const useLocation = () => {
    if (Platform.OS !== "web" || typeof navigator === "undefined" || !navigator.geolocation) {
      setMessage(t("locationNative"));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lng = pos.coords.longitude, lat = pos.coords.latitude;
        if (lat < -27.8 || lat > -19.8 || lng < -59.3 || lng > -56.6) {
          setMessage(t("outsideArea"));
          return;
        }
        setPicker({ open: true, initial: [lng, lat] });
      },
      () => {
        setLocating(false);
        setMessage(t("locationDenied"));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  const syncText = (s: SyncState): string | null => {
    if (!HAS_BACKEND) return t("alertsNoBackend");
    if (s === "denied") return t("alertsDenied");
    if (s === "unsupported") return t("alertsUnsupported");
    if (s === "offline") return t("alertsOffline");
    if (s === "synced") return t("alertsSynced");
    return null;
  };

  const anyAlerts = store.places.some((p) => p.alerts);

  return (
    <Screen title={t("placesTitle")}>
      <NotOfficial />
      {forecast ? <P muted>{t("modelRun", { date: fmtDate(forecast.run_date, { day: "numeric", month: "long", year: "numeric" }, lang) })}</P> : null}
      <Card>
        <P>{t("placesIntro")}</P>
        <View style={styles.actions}>
          <Pressable onPress={useLocation} disabled={store.full || locating} accessibilityRole="button" style={[styles.btn, (store.full || locating) && styles.disabled]}>
            <Ionicons name="locate-outline" size={18} color="#fff" />
            <Text style={styles.btnText}>{locating ? t("locating") : t("useMyLocation")}</Text>
          </Pressable>
          <Pressable onPress={() => setPicker({ open: true, initial: null })} disabled={store.full} accessibilityRole="button" style={[styles.btn, styles.btnAlt, store.full && styles.disabled]}>
            <Ionicons name="map-outline" size={18} color={colors.teal} />
            <Text style={[styles.btnText, { color: colors.teal }]}>{t("pickOnMap")}</Text>
          </Pressable>
        </View>
        {store.full ? <P muted>{t("maxPlaces", { n: MAX_PLACES })}</P> : null}
        {message ? (
          <Pressable onPress={() => setMessage(null)} accessibilityRole="button">
            <P muted>{message}</P>
          </Pressable>
        ) : null}
      </Card>

      {store.loading ? <Loading /> : null}
      {!store.loading && store.places.length === 0 ? <P muted>{t("noPlacesYet")}</P> : null}
      {store.places.length > 0 && !forecast ? <Loading error={forecastError} /> : null}
      {forecast
        ? store.places.map((p) => (
            <PlaceCard
              key={p.id}
              place={p}
              forecast={forecast}
              profiles={profiles}
              lang={lang}
              t={t}
              onDelete={() => store.remove(p.id)}
              onAlerts={(on) => store.setAlerts(p.id, on)}
              onSeeMap={() => router.push("/")}
            />
          ))
        : null}
      {store.places.length > 0 ? <P muted>{t("allScenarios")}</P> : null}

      <Card>
        <H2>{t("alertMe")}</H2>
        <P>{t("alertsExplain")}</P>
        {anyAlerts || !HAS_BACKEND ? <P muted>{syncText(store.sync)}</P> : null}
      </Card>

      <Card>
        <H2>{t("aboutPrivacy")}</H2>
        <P muted>{t("aboutPrivacyText")}</P>
        {confirmErase ? (
          <View style={{ gap: space.sm }}>
            <P>{t("eraseAllConfirm")}</P>
            <View style={styles.actions}>
              <Pressable
                onPress={async () => {
                  await store.eraseAll();
                  setConfirmErase(false);
                  setMessage(t("eraseAllDone"));
                }}
                accessibilityRole="button"
                style={[styles.btn, { backgroundColor: colors.red }]}
              >
                <Text style={styles.btnText}>{t("confirmDelete")}</Text>
              </Pressable>
              <Pressable onPress={() => setConfirmErase(false)} accessibilityRole="button" style={[styles.btn, styles.btnAlt]}>
                <Text style={[styles.btnText, { color: colors.ink }]}>{t("cancel")}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable onPress={() => setConfirmErase(true)} accessibilityRole="button" style={[styles.btn, styles.btnAlt, { alignSelf: "flex-start" }]}>
            <Ionicons name="trash-outline" size={18} color={colors.red} />
            <Text style={[styles.btnText, { color: colors.red }]}>{t("eraseAll")}</Text>
          </Pressable>
        )}
      </Card>

      {picker.open && forecast ? (
        <React.Suspense fallback={null}>
          <PlacePicker
          initial={picker.initial}
          forecast={forecast}
          t={t}
          onCancel={() => setPicker({ open: false })}
          onSave={async (p) => {
            setPicker({ open: false });
            await store.add({ label: p.label, lat: p.lat, lon: p.lon, cell: p.cell });
          }}
        />
        </React.Suspense>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  btn: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.teal, borderRadius: radius, paddingHorizontal: 16, minHeight: 44 },
  btnAlt: { backgroundColor: colors.chip, borderWidth: 1, borderColor: colors.line },
  btnText: { color: "#fff", fontWeight: "600", fontSize: 15 },
  disabled: { opacity: 0.5 },
});
