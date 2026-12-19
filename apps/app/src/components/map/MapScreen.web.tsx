/**
 * The flood map on web: MapLibre GL JS with the OpenFreeMap basemap, the WebGL flood overlay, gauge markers,
 * a continuous timeline (six months ago → today → end of the forecast), scenario and outcome pickers,
 * tap-a-spot and gauge sheets. Phone first; the same screen works at desktop widths.
 */
import { useNavigation } from "expo-router";
import { Map as MLMap, type MapMouseEvent, Marker, NavigationControl, type LayerSpecification, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import type { Dataset, MapForecast, Recent, ScenarioId, ScenarioRow } from "@cota/data";
import { buildColors } from "@cota/engine";
import { fmtNum } from "@cota/i18n";
import { Loading } from "@/components/ui";
import { useJson } from "@/lib/data";
import { useLang } from "@/lib/lang";
import { colors, space } from "@/lib/theme";
import { FLOOD_TILE_URL, type FloodLayerApi } from "@/map/types";
import { createFloodLayer } from "./flood";
import { type Band, BANDS, Stages, dateOf, frameOf, monthTicks } from "./levels";
import { injectMapCss } from "./mapCss";
import { ATTRIBUTION_TEXT, AboutSheet, GaugeSheet, type SheetState, SpotSheet, dfmt } from "./Sheets";

const SCENARIOS: ScenarioId[] = ["ALL", "A", "B", "C", "D"];
const SPEEDS = [1, 3, 7];
const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const BOUNDS: [[number, number], [number, number]] = [[-59.2, -27.75], [-56.7, -19.85]];
const LEGEND = [
  { key: "lgWet", color: "#3b82f6" },
  { key: "lgNew", color: colors.orange },
  { key: "lgDry", color: "#94a3b8" },
  { key: "lgDeep", color: "#1d4ed8" },
  { key: "lgCut", color: "#a855f7" },
] as const;

function reducedMotion(): boolean {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function MapScreen() {
  const { t, lang } = useLang();
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const narrow = width < 560;
  const fc = useJson<MapForecast>("latest/map/forecast.json");
  const rc = useJson<Recent>("latest/readings/6m.json");
  const f = fc.data;
  const r = rc.data;
  const sc = useJson<Dataset<ScenarioRow>>(`latest/${lang === "en" ? "en" : "es"}/scenarios.json`);
  const scenName = useCallback(
    (id: ScenarioId) => (id === "ALL" ? t("scenarioAll") : (sc.data?.rows.find((r) => r.id === id)?.name ?? f?.scenarios.find((x) => x.id === id)?.name ?? id)),
    [sc.data, f, t],
  );

  useLayoutEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  const frame = useMemo(() => (f ? frameOf(f, r) : null), [f, r]);
  const stages = useMemo(() => (f ? new Stages(f, r) : null), [f, r]);

  const [day, setDay] = useState(0);
  const [scen, setScen] = useState<ScenarioId>("ALL");
  const [band, setBand] = useState<Band>("p50");
  const [showPond, setShowPond] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [sel, setSel] = useState("asuncion");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [ready, setReady] = useState(false);

  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MLMap | null>(null);
  const layerRef = useRef<FloodLayerApi | null>(null);
  const markersRef = useRef<Map<string, { marker: Marker; el: HTMLDivElement; level: HTMLElement }>>(new Map());
  const stateRef = useRef({ sel, setSheet });
  useEffect(() => {
    stateRef.current = { sel, setSheet };
  }, [sel]);

  // ---- map and layer, once the forecast is loaded
  useEffect(() => {
    if (!f || !mapEl.current || mapRef.current) return;
    injectMapCss();
    // Metro cannot bundle MapLibre's module worker; it is served as a static file (copied from node_modules into public/vendor).
    setWorkerUrl("/vendor/maplibre/maplibre-gl-worker.mjs");
    const markers = markersRef.current;
    const map = new MLMap({
      container: mapEl.current,
      style: STYLE_URL,
      center: [-57.62, -25.29],
      zoom: 11,
      minZoom: 6,
      maxZoom: 16,
      maxBounds: BOUNDS,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    if (typeof matchMedia !== "undefined" && matchMedia("(pointer:fine)").matches) map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    mapRef.current = map;

    map.on("load", () => {
      // Spanish labels where the style has them, then the local name
      for (const l of (map.getStyle().layers ?? []) as LayerSpecification[]) {
        if (l.type !== "symbol") continue;
        const tf = map.getLayoutProperty(l.id, "text-field");
        if (tf) map.setLayoutProperty(l.id, "text-field", ["coalesce", ["get", "name:es"], ["get", "name"]]);
      }
      const firstSymbol = ((map.getStyle().layers ?? []) as LayerSpecification[]).find((l) => l.type === "symbol")?.id;
      const layer = createFloodLayer({ indexUrl: `${FLOOD_TILE_URL}/index.json`, tileUrl: (z, x, y) => `${FLOOD_TILE_URL}/${z}/${x}/${y}.png` });
      map.addLayer(layer, firstSymbol);
      layerRef.current = layer;

      for (const g of f.gauges) {
        const el = document.createElement("div");
        el.className = "cota-gmk";
        el.setAttribute("role", "button");
        el.setAttribute("tabindex", "0");
        el.setAttribute("aria-label", g.name);
        const dot = document.createElement("span");
        dot.className = "dot";
        const name = document.createElement("span");
        name.textContent = g.name;
        const level = document.createElement("b");
        el.append(dot, name, level);
        const open = (ev: Event) => {
          ev.stopPropagation();
          stateRef.current.setSheet({ kind: "gauge", id: g.id });
          setSel(g.id);
        };
        el.addEventListener("click", open);
        el.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") open(ev);
        });
        const marker = new Marker({ element: el, anchor: "center" }).setLngLat([g.lon, g.lat]).addTo(map);
        markers.set(g.id, { marker, el, level });
      }
      setReady(true);
    });

    map.on("click", (e: MapMouseEvent) => {
      const layer = layerRef.current;
      const { lng, lat } = e.lngLat;
      if (!layer) {
        stateRef.current.setSheet({ kind: "spot", lng, lat, sample: null });
        return;
      }
      layer.sample(lng, lat).then((sample) => stateRef.current.setSheet({ kind: "spot", lng, lat, sample })).catch(() => stateRef.current.setSheet({ kind: "spot", lng, lat, sample: null }));
    });

    return () => {
      layerRef.current?.dispose();
      layerRef.current = null;
      markers.forEach((m) => m.marker.remove());
      markers.clear();
      map.remove();
      mapRef.current = null;
    };
  }, [f]);

  // ---- one frame: colour table + marker labels
  const raf = useRef(0);
  useEffect(() => {
    if (!f || !stages || !ready) return;
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const now = stages.at(0, scen, band);
      const then = stages.at(day, scen, band);
      layerRef.current?.setTables(buildColors(now, then, day === 0), showPond);
      const lv = stages.levels(day, scen, band);
      f.gauges.forEach((g, i) => {
        const m = markersRef.current.get(g.id);
        if (!m) return;
        m.level.textContent = `${fmtNum(lv[i].v, 2, lang)} m`;
        m.el.classList.toggle("rec", !g.short_record && lv[i].v > g.record);
        m.el.classList.toggle("sel", g.id === sel);
      });
    });
  }, [f, stages, ready, day, scen, band, showPond, lang, sel]);

  // ---- play
  useEffect(() => {
    if (!playing || !frame) return;
    const step = SPEEDS[speedIdx];
    const period = reducedMotion() ? 300 : 110;
    const id = setInterval(() => {
      setDay((d) => {
        const next = Math.min(frame.future, d + step);
        if (next >= frame.future) setPlaying(false);
        return next;
      });
    }, period);
    return () => clearInterval(id);
  }, [playing, speedIdx, frame]);

  const togglePlay = useCallback(() => {
    if (!frame) return;
    setPlaying((p) => {
      if (!p && day >= frame.future) setDay(0);
      return !p;
    });
  }, [frame, day]);

  const goTo = useCallback(
    (id: string) => {
      const g = f?.gauges.find((x) => x.id === id);
      if (!g || !mapRef.current) return;
      setSel(id);
      mapRef.current.flyTo({ center: [g.lon, g.lat], zoom: Math.max(mapRef.current.getZoom(), 12), essential: true, animate: !reducedMotion() });
    },
    [f],
  );

  if (!f || !frame || !stages) {
    return (
      <View style={[st.fill, { padding: space.md, justifyContent: "center" }]}>
        <Loading error={fc.error} />
      </View>
    );
  }

  const dt = dateOf(frame.start, day);
  const selIdx = Math.max(0, f.gauges.findIndex((g) => g.id === sel));
  const selG = f.gauges[selIdx];
  const lv = stages.levels(day, scen, band)[selIdx];
  const head = day === 0 ? t("todayIs") : day === -1 ? t("yesterday") : day === 1 ? t("tomorrow") : day < 0 ? t("daysAgo", { n: -day }) : t("inDays", { n: day });
  const delta = day === 0 ? "" : ` (${lv.v >= selG.today ? "+" : ""}${fmtNum(lv.v - selG.today, 2, lang)})`;
  const ticks = monthTicks(frame);
  const sliderValue = day + frame.past;
  const runLabel = dfmt(new Date(f.run_date + "T12:00:00"), lang, { day: "numeric", month: "long", year: "numeric" });

  return (
    <View style={st.fill}>
      <div ref={mapEl} className="cota-map" style={{ position: "absolute", inset: 0, background: "#dfe8ea" }} role="application" aria-label={t("mapTitle")} />
      {!ready ? (
        <View pointerEvents="none" style={st.busy}>
          <Text style={st.busyText}>{t("loadingMap")}</Text>
        </View>
      ) : null}

      {/* top: title and controls */}
      <View style={[st.top, narrow && { flexDirection: "column" }]} pointerEvents="box-none">
        <View style={[st.card, st.title, narrow && { flex: 0 }]}>
          <Text style={st.h1} accessibilityRole="header">{t("mapTitle")}</Text>
          <Text style={st.sub}>{t("mapSub", { date: runLabel })}</Text>
          <View style={st.rowWrap}>
            <select className="cota-select pill" aria-label={t("goTo")} value={sel} onChange={(e) => goTo(e.target.value)}>
              {f.gauges.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <Pressable accessibilityRole="button" onPress={() => setSheet({ kind: "about" })} style={({ pressed }) => [st.pill, pressed && { opacity: 0.7 }]}>
              <Text style={st.pillText}>{t("how")}</Text>
            </Pressable>
          </View>
        </View>
        <View style={[st.card, st.ctl, narrow && { alignSelf: "flex-end", width: 170 }]}>
          <View>
            <Text style={st.label} nativeID="scen-label">{t("scenario")}</Text>
            <select className="cota-select" aria-labelledby="scen-label" value={scen} onChange={(e) => setScen(e.target.value as ScenarioId)} style={{ width: "100%" }}>
              {SCENARIOS.map((id) => {
                const sc = f.scenarios.find((x) => x.id === id);
                return (
                  <option key={id} value={id}>
                    {id === "ALL" ? scenName(id) : `${scenName(id)} · ${Math.round((sc?.weight ?? 0) * 100)} %`}
                  </option>
                );
              })}
            </select>
          </View>
          <View>
            <Text style={st.label}>{t("outcome")}</Text>
            <View style={st.seg} accessibilityRole="radiogroup">
              {BANDS.map((b) => (
                <Pressable
                  key={b}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: band === b, checked: band === b }}
                  onPress={() => setBand(b)}
                  style={[st.segBtn, band === b && st.segOn]}
                >
                  <Text style={[st.segText, band === b && { color: "#fff", fontWeight: "600" }]}>{t(b === "p10" ? "better" : b === "p50" ? "typical" : "worse")}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      </View>

      {/* bottom: sheet or timeline */}
      <View style={st.bottom} pointerEvents="box-none">
        {sheet?.kind === "gauge" && f.gauges.find((g) => g.id === sheet.id) ? (
          <GaugeSheet g={f.gauges.find((g) => g.id === sheet.id)!} f={f} frame={frame} stages={stages} day={day} scen={scen} scenName={scenName(scen)} band={band} onClose={() => setSheet(null)} />
        ) : sheet?.kind === "spot" ? (
          <SpotSheet lng={sheet.lng} lat={sheet.lat} sample={sheet.sample} f={f} frame={frame} stages={stages} day={day} scen={scen} band={band} onClose={() => setSheet(null)} />
        ) : sheet?.kind === "about" ? (
          <AboutSheet onClose={() => setSheet(null)} />
        ) : (
          <View style={[st.card, st.time]} accessibilityLabel={t("mapTitle")}>
            <View style={st.trow}>
              <Pressable accessibilityRole="button" accessibilityLabel={playing ? t("pause") : t("play")} onPress={togglePlay} style={({ pressed }) => [st.play, pressed && { opacity: 0.8 }]}>
                <Text style={{ color: "#fff", fontSize: 18, lineHeight: 20 }}>{playing ? "❚❚" : "▶"}</Text>
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={st.dlabel} accessibilityLiveRegion="polite">{dfmt(dt, lang, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</Text>
                <Text style={st.dsub} numberOfLines={2}>
                  {head} · {selG.name} {fmtNum(lv.v, 2, lang)} m{delta}
                  {lv.carried ? " *" : ""}
                </Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t("speed")} onPress={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)} style={({ pressed }) => [st.pill, pressed && { opacity: 0.7 }]}>
                <Text style={st.pillText}>{SPEEDS[speedIdx]}×</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => setDay(0)} style={({ pressed }) => [st.pill, day === 0 && { borderColor: colors.teal }, pressed && { opacity: 0.7 }]}>
                <Text style={st.pillText}>{t("today")}</Text>
              </Pressable>
            </View>
            <input
              className="cota-range"
              type="range"
              min={0}
              max={frame.n - 1}
              step={1}
              value={sliderValue}
              aria-label={t("onDate")}
              aria-valuetext={dfmt(dt, lang, { day: "numeric", month: "long", year: "numeric" })}
              onChange={(e) => {
                setPlaying(false);
                setDay(Number(e.target.value) - frame.past);
              }}
            />
            <View style={st.ticks} pointerEvents="none">
              {ticks.map((tk) => (
                <Text key={tk.i} style={[st.tick, { left: `${(100 * tk.i) / (frame.n - 1)}%` }]}>
                  {dfmt(tk.date, lang, { month: "short" })}
                </Text>
              ))}
              <View style={[st.todayTick, { left: `${(100 * frame.past) / (frame.n - 1)}%` }]} />
            </View>
            <View style={st.legend}>
              {LEGEND.map((l) => (
                <View key={l.key} style={st.legendItem}>
                  <View style={[st.swatch, { backgroundColor: l.color }]} />
                  <Text style={st.legendText}>{t(l.key)}</Text>
                </View>
              ))}
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: showPond }} onPress={() => setShowPond((v) => !v)} style={st.legendItem}>
                <View style={[st.swatch, { backgroundColor: "#facc15", borderWidth: showPond ? 2 : 0, borderColor: colors.ink }]} />
                <Text style={[st.legendText, showPond && { color: colors.ink, fontWeight: "600" }]}>{t("lgPond")}</Text>
              </Pressable>
            </View>
            <Text style={st.attrib} numberOfLines={2}>{ATTRIBUTION_TEXT}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: "#dfe8ea" },
  busy: { position: "absolute", top: "45%", left: 0, right: 0, alignItems: "center" },
  busyText: { backgroundColor: "rgba(255,255,255,0.95)", color: colors.ink, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, fontSize: 13 },
  top: { position: "absolute", zIndex: 10, top: 8, left: 8, right: 8, flexDirection: "row", alignItems: "flex-start", gap: 8, maxWidth: 1100, alignSelf: "center", width: "auto" },
  card: { backgroundColor: "rgba(255,255,255,0.95)", borderRadius: 14, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  title: { flex: 1, maxWidth: 420, paddingHorizontal: 12, paddingVertical: 9, gap: 3 },
  h1: { fontSize: 16, fontWeight: "700", color: colors.ink, lineHeight: 19 },
  sub: { fontSize: 12, color: colors.muted, lineHeight: 15 },
  rowWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4, alignItems: "center" },
  ctl: { width: 210, padding: 9, gap: 6 },
  label: { fontSize: 11.5, color: colors.muted, marginBottom: 3 },
  seg: { flexDirection: "row", borderWidth: 1, borderColor: colors.line, borderRadius: 9, overflow: "hidden" },
  segBtn: { flex: 1, minHeight: 36, alignItems: "center", justifyContent: "center", paddingHorizontal: 2 },
  segOn: { backgroundColor: colors.teal },
  segText: { fontSize: 12.5, color: colors.ink },
  pill: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.chip, borderRadius: 999, paddingHorizontal: 10, minHeight: 34, justifyContent: "center" },
  pillText: { fontSize: 12.5, color: colors.ink },
  bottom: { position: "absolute", zIndex: 10, left: 8, right: 8, bottom: 8, maxWidth: 760, width: "auto", alignSelf: "center" },
  time: { paddingHorizontal: 11, paddingTop: 9, paddingBottom: 7, gap: 4 },
  trow: { flexDirection: "row", alignItems: "center", gap: 10 },
  play: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.teal, alignItems: "center", justifyContent: "center" },
  dlabel: { fontSize: 17, fontWeight: "700", color: colors.ink, lineHeight: 20 },
  dsub: { fontSize: 12.5, color: colors.muted },
  ticks: { position: "relative", height: 16, marginHorizontal: 8 },
  tick: { position: "absolute", top: 0, fontSize: 11, color: colors.muted, transform: [{ translateX: "-50%" }] },
  todayTick: { position: "absolute", top: -34, width: 2, height: 32, backgroundColor: colors.orange, transform: [{ translateX: "-50%" }], opacity: 0.7 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 2, columnGap: 12, marginTop: 2 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 22 },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  legendText: { fontSize: 12, color: colors.muted },
  attrib: { fontSize: 10, color: colors.muted, lineHeight: 12, marginTop: 2 },
});
