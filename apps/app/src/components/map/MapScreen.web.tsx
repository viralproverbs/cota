/**
 * The flood map on web: MapLibre GL JS with the OpenFreeMap basemap, the WebGL flood overlay, gauge markers,
 * a continuous timeline (six months ago → today → end of the forecast), scenario and outcome pickers,
 * tap-a-spot and gauge sheets, and past floods replayed on the same map or drawn as a hatch over today's.
 * Phone first; the same screen works at desktop widths.
 */
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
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
import { attachReportsLayer, type ReportsLayerHandle } from "./ReportsLayer";
import { SAT_FILL, SAT_LINE, attachSatLayer, type SatLayerHandle } from "./SatLayer";
import { useSat } from "./useSat";
import { HAS_BACKEND } from "@/lib/env";
import { listReports } from "@/lib/api";
import { type Band, BANDS, ReplayStages, Stages, dateOf, frameOf, monthTicks, replayFrame } from "./levels";
import { injectMapCss } from "./mapCss";
import { ReplayPicker, peakDate } from "./replay/ReplayPicker";
import { usePastPeaks, useReplayEvent, useReplayIndex } from "./replay/useReplays";
import { ATTRIBUTION_TEXT, AboutSheet, GaugeSheet, type Replay, type SheetState, SpotSheet, dfmt, satDate } from "./Sheets";
import { platformName } from "./replay/satellite";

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

const SAT_KEY = "cota:sat";
function savedSatOn(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(SAT_KEY) === "1";
  } catch {
    return false;
  }
}

function reducedMotion(): boolean {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function MapScreen() {
  const { t, lang } = useLang();
  const navigation = useNavigation();
  const router = useRouter();
  const params = useLocalSearchParams<{ event?: string }>();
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

  const [scen, setScen] = useState<ScenarioId>("ALL");
  const [band, setBand] = useState<Band>("p50");
  const [showPond, setShowPond] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [sel, setSel] = useState("asuncion");
  const [sheet, setSheet] = useState<SheetState>(null);
  const [ready, setReady] = useState(false);
  // satellite water layer: off on first open, the choice is remembered
  const [satOn, setSatOnState] = useState<boolean>(savedSatOn);
  const setSatOn = (on: boolean) => {
    setSatOnState(on);
    try {
      localStorage.setItem(SAT_KEY, on ? "1" : "0");
    } catch {
      /* private mode: keep it for this visit */
    }
  };
  const [satView, setSatView] = useState<{ date: string; platform: "sentinel-1" | "sentinel-2" } | null>(null);

  // ---- past floods: the replay comes from the URL (?event=1983), so a link opens straight into it
  const index = useReplayIndex();
  const wanted = typeof params.event === "string" ? params.event : null;
  const replayId = wanted && index?.some((row) => row.id === wanted) ? wanted : null;
  const [compareId, setCompareId] = useState<string | null>(null);
  const replayEv = useReplayEvent(replayId);
  const compareEv = useReplayEvent(compareId);
  const replay = useMemo<Replay | null>(() => (replayEv ? { ev: replayEv, stages: new ReplayStages(replayEv) } : null), [replayEv]);
  const compare = useMemo<Replay | null>(() => (compareEv ? { ev: compareEv, stages: new ReplayStages(compareEv) } : null), [compareEv]);
  const chooseReplay = (id: string | null) => {
    setPlaying(false);
    setSheet(null);
    if (id) router.setParams({ event: id });
    else router.replace("/");
  };
  const pastPeaks = usePastPeaks(index, sheet?.kind === "spot");
  // a satellite pass from this week says nothing about a past flood: the layer is hidden in replays
  const satShown = satOn && !replayId;
  const sat = useSat(satShown);

  const liveFrame = useMemo(() => (f ? frameOf(f, r) : null), [f, r]);
  const stages = useMemo(() => (f ? new Stages(f, r) : null), [f, r]);
  const frame = replay ? replayFrame(replay.ev) : liveFrame;

  // the selected day belongs to a timeline: entering a replay lands on its peak day, leaving goes back to today
  const timelineKey = replay ? replay.ev.id : "live";
  const [dayState, setDayState] = useState<{ key: string; day: number }>({ key: "live", day: 0 });
  const day = dayState.key === timelineKey ? dayState.day : replay ? replay.ev.peak_day : 0;
  const setDay = useCallback(
    (next: number | ((d: number) => number)) =>
      setDayState((prev) => {
        const cur = prev.key === timelineKey ? prev.day : replay ? replay.ev.peak_day : 0;
        return { key: timelineKey, day: typeof next === "function" ? next(cur) : next };
      }),
    [timelineKey, replay],
  );

  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MLMap | null>(null);
  const layerRef = useRef<FloodLayerApi | null>(null);
  const reportsRef = useRef<ReportsLayerHandle | null>(null);
  const satRef = useRef<SatLayerHandle | null>(null);
  const satRefresh = useRef<() => void>(() => undefined);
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

      // satellite water: added after the flood overlay, so it draws above it and below the labels
      satRef.current = attachSatLayer(map, firstSymbol);
      let satTimer: ReturnType<typeof setTimeout> | null = null;
      map.on("moveend", () => {
        if (satTimer) clearTimeout(satTimer);
        satTimer = setTimeout(() => satRefresh.current(), 300);
      });

      // community reports (milestone 7): drawn above the flood overlay, refreshed per viewport when the backend exists
      if (HAS_BACKEND) {
        const reports: ReportsLayerHandle = attachReportsLayer(map);
        reportsRef.current = reports;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const refresh = () => {
          const b = map.getBounds();
          listReports({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }).then((r) => {
            if (r.ok) reports.update(r.rows);
          });
        };
        map.on("moveend", () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(refresh, 400);
        });
        refresh();
      }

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
      satRef.current = null;
      layerRef.current?.dispose();
      layerRef.current = null;
      markers.forEach((m) => m.marker.remove());
      markers.clear();
      map.remove();
      mapRef.current = null;
    };
  }, [f]);

  // ---- one frame: colour table + marker labels (live forecast or a past flood)
  const raf = useRef(0);
  useEffect(() => {
    if (!f || !stages || !ready) return;
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const now = replay ? replay.stages.at(0) : stages.at(0, scen, band);
      const then = replay ? replay.stages.at(day) : stages.at(day, scen, band);
      layerRef.current?.setTables(buildColors(now, then, day === 0), showPond);
      const lv = replay ? null : stages.levels(day, scen, band);
      f.gauges.forEach((g, i) => {
        const m = markersRef.current.get(g.id);
        if (!m) return;
        const v = replay ? replay.stages.levelOf(g.id, day)?.v ?? NaN : lv![i].v;
        m.level.textContent = isFinite(v) ? `${fmtNum(v, 2, lang)} m` : "—";
        m.el.classList.toggle("rec", !g.short_record && v > g.record);
        m.el.classList.toggle("sel", g.id === sel);
      });
    });
  }, [f, stages, ready, day, scen, band, showPond, lang, sel, replay]);

  // ---- compare hatch: where a past flood's peak reached
  useEffect(() => {
    if (!ready) return;
    if (!compare) {
      layerRef.current?.setCompare(null);
      return;
    }
    const peak = compare.stages.peak;
    layerRef.current?.setCompare(buildColors(peak, peak, true));
  }, [compare, ready]);

  // ---- satellite water: show/hide, and load the cells on screen (on toggle and on every moveend)
  const { cellsInView, loadCells, index: satIndex } = sat;
  useEffect(() => {
    const layer = satRef.current;
    const map = mapRef.current;
    if (!ready || !layer || !map) return;
    layer.setVisible(satShown);
    if (!satShown) {
      satRefresh.current = () => undefined;
      return;
    }
    let alive = true;
    satRefresh.current = () => {
      const b = map.getBounds();
      const cells = cellsInView({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
      const newest = [...cells].sort((a, c) => c.date.localeCompare(a.date))[0];
      setSatView(newest ? { date: newest.date, platform: newest.platform } : null);
      loadCells(cells).then((data) => {
        if (alive) satRef.current?.setCells(data);
      });
    };
    satRefresh.current();
    return () => {
      alive = false;
    };
  }, [ready, satShown, satIndex, cellsInView, loadCells]);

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
  }, [playing, speedIdx, frame, setDay]);

  const togglePlay = () => {
    if (!frame) return;
    if (!playing && day >= frame.future) setDay(0);
    setPlaying(!playing);
  };

  const goTo = useCallback(
    (id: string) => {
      const g = f?.gauges.find((x) => x.id === id);
      if (!g || !mapRef.current) return;
      setSel(id);
      mapRef.current.flyTo({ center: [g.lon, g.lat], zoom: Math.max(mapRef.current.getZoom(), 12), essential: true, animate: !reducedMotion() });
    },
    [f],
  );

  if (!f || !frame || !stages || !liveFrame) {
    return (
      <View style={[st.fill, { padding: space.md, justifyContent: "center" }]}>
        <Loading error={fc.error} />
      </View>
    );
  }

  const dt = dateOf(frame.start, day);
  const selIdx = Math.max(0, f.gauges.findIndex((g) => g.id === sel));
  const selG = f.gauges[selIdx];
  const liveLv = stages.levels(Math.min(day, liveFrame.future), scen, band)[selIdx];
  const replayLv = replay ? replay.stages.levelOf(selG.id, day) : null;
  const lvV = replay ? (replayLv?.v ?? NaN) : liveLv.v;
  const head = replay
    ? day === 0 && replay.ev.days > 1
      ? t("replayStart")
      : t("replayDay", { n: day + 1 })
    : day === 0 ? t("todayIs") : day === -1 ? t("yesterday") : day === 1 ? t("tomorrow") : day < 0 ? t("daysAgo", { n: -day }) : t("inDays", { n: day });
  const delta = replay || day === 0 ? "" : ` (${liveLv.v >= selG.today ? "+" : ""}${fmtNum(liveLv.v - selG.today, 2, lang)})`;
  const marker = replay ? (replayLv && !replayLv.observed ? " *" : "") : liveLv.carried ? " *" : "";
  const ticks = monthTicks(frame);
  const sliderValue = day + frame.past;
  const runLabel = dfmt(new Date(f.run_date + "T12:00:00"), lang, { day: "numeric", month: "long", year: "numeric" });
  const singleDay = !!replay && replay.ev.days <= 1;
  const replayTitle = replay
    ? `${t("replayOf", { year: replay.ev.year })}${replay.ev.peak_m != null ? ` · ${t("replayPeak", { v: fmtNum(replay.ev.peak_m, 2, lang), date: peakDate(replay.ev.peak_date, lang) })}` : ""}`
    : null;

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
        <View style={[st.card, st.title, narrow && { flex: 0 }, replay && st.titleReplay]}>
          <Text style={st.h1} accessibilityRole="header">{replayTitle ?? t("mapTitle")}</Text>
          <Text style={st.sub}>
            {replay ? (replay.ev.method === "reconstructed" ? (lang === "en" ? replay.ev.note_en : replay.ev.note_es) : replay.ev.interpolated_gauges.length ? t("interpolatedTag", { n: replay.ev.interpolated_gauges.length }) : t("fromReadings")) : t("mapSub", { date: runLabel })}
          </Text>
          <View style={st.rowWrap}>
            {replay ? (
              <Pressable accessibilityRole="button" onPress={() => chooseReplay(null)} style={({ pressed }) => [st.pill, st.pillOn, pressed && { opacity: 0.7 }]}>
                <Text style={[st.pillText, { color: "#fff", fontWeight: "600" }]}>{t("backToToday")}</Text>
              </Pressable>
            ) : null}
            <select className="cota-select pill" aria-label={t("goTo")} value={sel} onChange={(e) => goTo(e.target.value)}>
              {f.gauges.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: !!replay || !!compare }} onPress={() => setSheet({ kind: "replays" })} style={({ pressed }) => [st.pill, (replay || compare) && { borderColor: colors.red }, pressed && { opacity: 0.7 }]}>
              <Text style={st.pillText}>{t("replaysTitle")}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setSheet({ kind: "about" })} style={({ pressed }) => [st.pill, pressed && { opacity: 0.7 }]}>
              <Text style={st.pillText}>{t("how")}</Text>
            </Pressable>
          </View>
        </View>
        {!replay ? (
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
        ) : null}
      </View>

      {/* bottom: sheet or timeline */}
      <View style={st.bottom} pointerEvents="box-none">
        {sheet?.kind === "gauge" && f.gauges.find((g) => g.id === sheet.id) ? (
          <GaugeSheet g={f.gauges.find((g) => g.id === sheet.id)!} f={f} frame={frame} stages={stages} day={day} scen={scen} scenName={scenName(scen)} band={band} replay={replay} onClose={() => setSheet(null)} />
        ) : sheet?.kind === "spot" ? (
          <SpotSheet
            lng={sheet.lng}
            lat={sheet.lat}
            sample={sheet.sample}
            f={f}
            frame={frame}
            stages={stages}
            day={day}
            scen={scen}
            band={band}
            replay={replay}
            compare={compare}
            pastPeaks={pastPeaks}
            satHere={satShown ? sat.atPoint(sheet.lng, sheet.lat) : null}
            satLive={sat.validation}
            onClose={() => setSheet(null)}
          />
        ) : sheet?.kind === "about" ? (
          <AboutSheet f={f} satLive={sat.validation} satIndex={sat.index} onClose={() => setSheet(null)} />
        ) : sheet?.kind === "replays" && index ? (
          <ReplayPicker rows={index} replayId={replayId} compareId={compareId} onReplay={chooseReplay} onCompare={(id) => setCompareId(id)} onClose={() => setSheet(null)} />
        ) : (
          <View style={[st.card, st.time]} accessibilityLabel={t("mapTitle")}>
            <View style={st.trow}>
              <Pressable accessibilityRole="button" accessibilityLabel={playing ? t("pause") : t("play")} disabled={singleDay} onPress={togglePlay} style={({ pressed }) => [st.play, singleDay && { opacity: 0.4 }, pressed && { opacity: 0.8 }]}>
                <Text style={{ color: "#fff", fontSize: 18, lineHeight: 20 }}>{playing ? "❚❚" : "▶"}</Text>
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={st.dlabel} accessibilityLiveRegion="polite">{dfmt(dt, lang, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</Text>
                <Text style={st.dsub} numberOfLines={2}>
                  {head} · {selG.name} {isFinite(lvV) ? `${fmtNum(lvV, 2, lang)} m` : "—"}
                  {delta}
                  {marker}
                </Text>
              </View>
              {!singleDay ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t("speed")} onPress={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)} style={({ pressed }) => [st.pill, pressed && { opacity: 0.7 }]}>
                  <Text style={st.pillText}>{SPEEDS[speedIdx]}×</Text>
                </Pressable>
              ) : null}
              {replay ? (
                <Pressable accessibilityRole="button" onPress={() => setDay(replay.ev.peak_day)} style={({ pressed }) => [st.pill, day === replay.ev.peak_day && { borderColor: colors.teal }, pressed && { opacity: 0.7 }]}>
                  <Text style={st.pillText}>{t("peak")}</Text>
                </Pressable>
              ) : (
                <Pressable accessibilityRole="button" onPress={() => setDay(0)} style={({ pressed }) => [st.pill, day === 0 && { borderColor: colors.teal }, pressed && { opacity: 0.7 }]}>
                  <Text style={st.pillText}>{t("today")}</Text>
                </Pressable>
              )}
            </View>
            {singleDay ? (
              <Text style={st.dsub}>{t("singleDay")}</Text>
            ) : (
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
            )}
            {!singleDay ? (
              <View style={st.ticks} pointerEvents="none">
                {ticks.map((tk) => (
                  <Text key={tk.i} style={[st.tick, { left: `${(100 * tk.i) / (frame.n - 1)}%` }]}>
                    {dfmt(tk.date, lang, { month: "short" })}
                  </Text>
                ))}
                <View style={[st.todayTick, { left: `${(100 * (replay ? replay.ev.peak_day : frame.past)) / (frame.n - 1)}%` }]} />
              </View>
            ) : null}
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
              {!replay ? (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: satOn }}
                  accessibilityHint={satView ? t("satLayerHint", { platform: platformName(satView.platform), date: satDate(satView.date, lang) }) : undefined}
                  onPress={() => setSatOn(!satOn)}
                  style={st.legendItem}
                >
                  <View style={[st.swatch, { backgroundColor: SAT_FILL, opacity: satOn ? 0.9 : 0.45, borderWidth: satOn ? 2 : 1, borderColor: satOn ? colors.ink : SAT_LINE }]} />
                  <Text style={[st.legendText, satOn && { color: colors.ink, fontWeight: "600" }]}>
                    {satOn && satView ? t("lgSat", { date: satDate(satView.date, lang) }) : t("lgSatNoDate")}
                  </Text>
                </Pressable>
              ) : null}
              {compare ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t("compareOff")} onPress={() => setCompareId(null)} style={st.legendItem}>
                  <View style={[st.swatch, st.hatch]} />
                  <Text style={[st.legendText, { color: colors.red, fontWeight: "600" }]}>{t("lgCompare", { year: compare.ev.year })} ×</Text>
                </Pressable>
              ) : null}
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
  titleReplay: { borderWidth: 2, borderColor: colors.red },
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
  pillOn: { backgroundColor: colors.teal, borderColor: colors.teal },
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
  hatch: { backgroundColor: "rgba(220,38,38,0.25)", borderWidth: 1.5, borderColor: colors.red },
  legendText: { fontSize: 12, color: colors.muted },
  attrib: { fontSize: 10, color: colors.muted, lineHeight: 12, marginTop: 2 },
});

// Re-exported so the places tab loads the picker from this same chunk: MapLibre then lives in one async
// chunk instead of the shared shell (docs/quality.md).
export { default as PlacePicker } from "@/components/places/PlacePicker";
