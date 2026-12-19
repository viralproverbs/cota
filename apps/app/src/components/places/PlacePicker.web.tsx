/**
 * Pick a place on the map (web). A full-screen MapLibre map with the flood overlay as of today, a centre cross,
 * a label and a save button. On save the flood cell under the cross is read from the z12 tile.
 */
import { Map as MLMap, NavigationControl, type LayerSpecification, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import React, { useEffect, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { buildColors, lut } from "@cota/engine";
import type { Key } from "@cota/i18n";
import { Chip } from "@/components/ui";
import { colors, radius, space } from "@/lib/theme";
import { FLOOD_TILE_URL, type FloodLayerApi } from "@/map/types";
import { createFloodLayer } from "@/map/FloodLayer";
import type { PickerProps, PickedPlace } from "./PlacePicker";

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const BOUNDS: [[number, number], [number, number]] = [[-59.2, -27.75], [-56.7, -19.85]];
const LABELS: { id: string; key: Key }[] = [
  { id: "home", key: "labelHome" },
  { id: "work", key: "labelWork" },
  { id: "school", key: "labelSchool" },
  { id: "other", key: "labelOther" },
];

export default function PlacePicker({ initial, forecast, onSave, onCancel, t }: PickerProps) {
  const el = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MLMap | null>(null);
  const layerRef = useRef<FloodLayerApi | null>(null);
  const [label, setLabel] = useState("home");
  const [custom, setCustom] = useState("");
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!el.current || mapRef.current) return;
    setWorkerUrl("/vendor/maplibre/maplibre-gl-worker.mjs");
    const map = new MLMap({
      container: el.current,
      style: STYLE_URL,
      center: initial ?? [-57.62, -25.29],
      zoom: initial ? 15 : 11,
      minZoom: 6,
      maxZoom: 17,
      maxBounds: BOUNDS,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), "top-right");
    mapRef.current = map;
    map.on("load", () => {
      for (const l of (map.getStyle().layers ?? []) as LayerSpecification[]) {
        if (l.type === "symbol" && map.getLayoutProperty(l.id, "text-field")) map.setLayoutProperty(l.id, "text-field", ["coalesce", ["get", "name:es"], ["get", "name"]]);
      }
      const firstSymbol = ((map.getStyle().layers ?? []) as LayerSpecification[]).find((l) => l.type === "symbol")?.id;
      const layer = createFloodLayer({ indexUrl: `${FLOOD_TILE_URL}/index.json`, tileUrl: (z, x, y) => `${FLOOD_TILE_URL}/${z}/${x}/${y}.png` });
      map.addLayer(layer, firstSymbol);
      const today = lut(forecast.gauges.map((g) => ({ chainage: g.chainage, level: g.today })));
      layer.setTables(buildColors(today, today, true), false);
      layerRef.current = layer;
      setReady(true);
    });
    return () => {
      layerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [initial, forecast]);

  const save = async () => {
    const map = mapRef.current;
    if (!map || saving) return;
    setSaving(true);
    const c = map.getCenter();
    let cell: PickedPlace["cell"] = null;
    try {
      const s = await layerRef.current?.sample(c.lng, c.lat);
      cell = s ? { code: s.code, ground: s.ground, chBin: s.chBin, pond: s.pond } : null;
    } catch {
      cell = null;
    }
    const name = label === "other" ? custom.trim() || t("labelOther") : t(LABELS.find((l) => l.id === label)!.key);
    onSave({ label: name, lat: c.lat, lon: c.lng, cell });
    setSaving(false);
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onCancel}>
      <View style={styles.root}>
        <div ref={el} style={{ position: "absolute", inset: 0 }} aria-label={t("pickerTitle")} role="application" />
        <View pointerEvents="none" style={styles.cross} accessibilityElementsHidden>
          <View style={styles.crossV} />
          <View style={styles.crossH} />
          <View style={styles.crossDot} />
        </View>
        <View style={styles.top}>
          <Text style={styles.title}>{t("pickerTitle")}</Text>
          <Text style={styles.hint}>{t("pickerHint")}</Text>
        </View>
        <View style={styles.sheet}>
          <Text style={styles.label}>{t("placeLabel")}</Text>
          <View style={styles.chips}>
            {LABELS.map((l) => (
              <Chip key={l.id} label={t(l.key)} selected={label === l.id} onPress={() => setLabel(l.id)} />
            ))}
          </View>
          {label === "other" ? (
            <TextInput value={custom} onChangeText={setCustom} placeholder={t("labelPlaceholder")} maxLength={40} style={styles.input} accessibilityLabel={t("labelPlaceholder")} />
          ) : null}
          <View style={styles.actions}>
            <Pressable onPress={onCancel} accessibilityRole="button" style={[styles.btn, styles.btnGhost]}>
              <Text style={[styles.btnText, { color: colors.ink }]}>{t("cancel")}</Text>
            </Pressable>
            <Pressable onPress={save} disabled={!ready || saving} accessibilityRole="button" style={[styles.btn, (!ready || saving) && { opacity: 0.6 }]}>
              <Text style={styles.btnText}>{t("savePlace")}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  cross: { position: "absolute", left: "50%", top: "50%", width: 0, height: 0, alignItems: "center", justifyContent: "center" },
  crossV: { position: "absolute", width: 2, height: 36, backgroundColor: colors.red, borderRadius: 1 },
  crossH: { position: "absolute", width: 36, height: 2, backgroundColor: colors.red, borderRadius: 1 },
  crossDot: { position: "absolute", width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: colors.red, backgroundColor: "rgba(255,255,255,.8)" },
  top: { position: "absolute", left: space.sm, right: 60, top: space.sm, backgroundColor: "rgba(255,255,255,.95)", borderRadius: radius, padding: space.md, gap: 2 },
  title: { fontSize: 17, fontWeight: "700", color: colors.ink },
  hint: { fontSize: 13, color: colors.muted, lineHeight: 18 },
  sheet: { position: "absolute", left: space.sm, right: space.sm, bottom: space.sm, backgroundColor: "rgba(255,255,255,.97)", borderRadius: radius, padding: space.md, gap: space.sm },
  label: { fontSize: 13, color: colors.muted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 9, padding: 10, fontSize: 16, minHeight: 44, color: colors.ink },
  actions: { flexDirection: "row", gap: space.sm, justifyContent: "flex-end" },
  btn: { backgroundColor: colors.teal, borderRadius: 999, paddingHorizontal: 18, minHeight: 44, justifyContent: "center" },
  btnGhost: { backgroundColor: colors.chip },
  btnText: { color: "#fff", fontWeight: "600", fontSize: 15 },
});
