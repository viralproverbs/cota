/**
 * A small line chart for river levels: lines, shaded bands, reference lines (record, alert level) and a
 * "today" marker. Pure SVG so it is light on old phones and identical on web and native. Values are
 * indexed by position (day), with null for missing days, which breaks the line instead of bridging it.
 */
import React, { useState } from "react";
import { Text, View, type LayoutChangeEvent } from "react-native";
import Svg, { Line, Path, Rect, Text as SvgText } from "react-native-svg";
import { colors } from "@/lib/theme";

export type Values = (number | null)[];

export interface Series {
  v: Values;
  color: string;
  width?: number;
  dash?: string;
  from?: number; // x index of v[0]
  label?: string;
}

export interface Band {
  lo: Values;
  hi: Values;
  color: string; // fill, use rgba
  from?: number;
}

export interface RefLine {
  y: number;
  label: string;
  color?: string;
  dash?: string;
}

export interface Tick {
  i: number;
  label: string;
}

export interface ChartProps {
  n: number; // number of x positions (days)
  series: Series[];
  bands?: Band[];
  refs?: RefLine[];
  xTicks: Tick[];
  marker?: { i: number; label: string }; // vertical "today" line
  height?: number;
  yMin?: number;
  yMax?: number;
  unit?: string;
  accessibilityLabel: string;
}

const PAD = { top: 14, right: 12, bottom: 28, left: 38 };

function finite(vs: Values): number[] {
  return vs.filter((v): v is number => v != null && isFinite(v));
}

function nice(step: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(step)));
  const f = step / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

export function Chart(p: ChartProps) {
  const [width, setWidth] = useState(340);
  const height = p.height ?? 190;
  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== width) setWidth(w);
  };

  const all = [
    ...p.series.flatMap((s) => finite(s.v)),
    ...(p.bands ?? []).flatMap((b) => [...finite(b.lo), ...finite(b.hi)]),
    ...(p.refs ?? []).map((r) => r.y),
  ];
  let lo = p.yMin ?? Math.min(...all);
  let hi = p.yMax ?? Math.max(...all);
  if (!isFinite(lo) || !isFinite(hi)) {
    lo = 0;
    hi = 1;
  }
  if (hi - lo < 0.5) {
    hi += 0.25;
    lo -= 0.25;
  }
  const padY = (hi - lo) * 0.08;
  lo -= padY;
  hi += padY;

  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (i / Math.max(1, p.n - 1)) * plotW;
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * plotH;

  const step = nice((hi - lo) / 4);
  const yTicks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) if (p.unit == null || (v - lo) / (hi - lo) < 0.94) yTicks.push(Number(v.toFixed(6)));

  const linePath = (vs: Values, from = 0) => {
    let d = "";
    let pen = false;
    vs.forEach((v, k) => {
      if (v == null || !isFinite(v)) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(from + k).toFixed(1)} ${y(v).toFixed(1)} `;
      pen = true;
    });
    return d;
  };

  const bandPath = (b: Band) => {
    const from = b.from ?? 0;
    const up: string[] = [];
    const down: string[] = [];
    b.hi.forEach((v, k) => {
      const l = b.lo[k];
      if (v == null || l == null) return;
      up.push(`${x(from + k).toFixed(1)} ${y(v).toFixed(1)}`);
      down.push(`${x(from + k).toFixed(1)} ${y(l).toFixed(1)}`);
    });
    if (!up.length) return "";
    return `M${up.join(" L")} L${down.reverse().join(" L")} Z`;
  };

  return (
    <View onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={p.accessibilityLabel} style={{ width: "100%" }}>
      <Svg width={width} height={height}>
        <Rect x={PAD.left} y={PAD.top} width={plotW} height={plotH} fill="#fff" stroke={colors.line} strokeWidth={0.5} />
        {yTicks.map((v) => (
          <React.Fragment key={`y${v}`}>
            <Line x1={PAD.left} x2={PAD.left + plotW} y1={y(v)} y2={y(v)} stroke={colors.line} strokeWidth={0.5} />
            <SvgText x={PAD.left - 5} y={y(v) + 3.5} fontSize={10} fill={colors.muted} textAnchor="end">
              {v.toFixed(step < 1 ? 1 : 0)}
            </SvgText>
          </React.Fragment>
        ))}
        {p.xTicks.map((tk) => (
          <React.Fragment key={`x${tk.i}`}>
            <Line x1={x(tk.i)} x2={x(tk.i)} y1={PAD.top + plotH} y2={PAD.top + plotH + 4} stroke={colors.muted} strokeWidth={0.5} />
            <SvgText x={x(tk.i)} y={PAD.top + plotH + 16} fontSize={10} fill={colors.muted} textAnchor="middle">
              {tk.label}
            </SvgText>
          </React.Fragment>
        ))}
        {(p.bands ?? []).map((b, k) => (
          <Path key={`b${k}`} d={bandPath(b)} fill={b.color} />
        ))}
        {(p.refs ?? []).map((r, k) => (
          <React.Fragment key={`r${k}`}>
            <Line x1={PAD.left} x2={PAD.left + plotW} y1={y(r.y)} y2={y(r.y)} stroke={r.color ?? colors.red} strokeWidth={1} strokeDasharray={r.dash ?? "4 3"} />
            <SvgText x={PAD.left + plotW - 3} y={y(r.y) - 3} fontSize={10} fill={r.color ?? colors.red} textAnchor="end">
              {r.label}
            </SvgText>
          </React.Fragment>
        ))}
        {p.marker ? (
          <>
            <Line x1={x(p.marker.i)} x2={x(p.marker.i)} y1={PAD.top} y2={PAD.top + plotH} stroke={colors.muted} strokeWidth={1} strokeDasharray="2 3" />
            <SvgText x={x(p.marker.i) + 3} y={PAD.top + 10} fontSize={10} fill={colors.muted}>
              {p.marker.label}
            </SvgText>
          </>
        ) : null}
        {p.series.map((s, k) => (
          <Path key={`s${k}`} d={linePath(s.v, s.from)} stroke={s.color} strokeWidth={s.width ?? 2} fill="none" strokeDasharray={s.dash} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {p.unit ? (
          <SvgText x={PAD.left - 5} y={PAD.top - 1} fontSize={10} fill={colors.muted} textAnchor="end">
            {p.unit}
          </SvgText>
        ) : null}
      </Svg>
    </View>
  );
}

/** Legend row for a chart. */
export function Legend({ items }: { items: { color: string; label: string; dash?: boolean; fill?: boolean }[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {items.map((it) => (
        <View key={it.label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            style={
              it.fill
                ? { width: 14, height: 10, backgroundColor: it.color, borderRadius: 2 }
                : { width: 14, height: 0, borderTopWidth: 2, borderColor: it.color, borderStyle: it.dash ? "dashed" : "solid" }
            }
          />
          <LegendText>{it.label}</LegendText>
        </View>
      ))}
    </View>
  );
}

function LegendText({ children }: { children: React.ReactNode }) {
  return <Text style={{ fontSize: 12, color: colors.muted }}>{children}</Text>;
}
