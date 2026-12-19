/**
 * The few icons the app needs, as inline SVG strokes (24 px grid). Replaces the Ionicons font, which cost
 * 206 KB gzipped on first open (docs/quality.md). Names keep the Ionicons spelling so call sites read the same.
 */
import React from "react";
import Svg, { Circle, Line, Path, Polyline, Rect } from "react-native-svg";

export type IconName =
  | "locate-outline"
  | "map-outline"
  | "trash-outline"
  | "car-outline"
  | "megaphone-outline"
  | "navigate-outline"
  | "camera-outline"
  | "send"
  | "call"
  | "flame"
  | "water-outline"
  | "ban-outline"
  | "trail-sign-outline"
  | "warning-outline"
  | "flash-outline"
  | "medkit-outline"
  | "home-outline";

export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

export function Icon({ name, size = 20, color = "#0f1d1f" }: IconProps) {
  const s = { stroke: color, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  let body: React.ReactNode;
  switch (name) {
    case "locate-outline":
      body = (
        <>
          <Circle cx={12} cy={12} r={6} {...s} />
          <Circle cx={12} cy={12} r={1.5} fill={color} />
          <Line x1={12} y1={2} x2={12} y2={5} {...s} />
          <Line x1={12} y1={19} x2={12} y2={22} {...s} />
          <Line x1={2} y1={12} x2={5} y2={12} {...s} />
          <Line x1={19} y1={12} x2={22} y2={12} {...s} />
        </>
      );
      break;
    case "map-outline":
      body = (
        <>
          <Path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" {...s} />
          <Line x1={9} y1={4} x2={9} y2={18} {...s} />
          <Line x1={15} y1={6} x2={15} y2={20} {...s} />
        </>
      );
      break;
    case "trash-outline":
      body = (
        <>
          <Path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" {...s} />
        </>
      );
      break;
    case "car-outline":
      body = (
        <>
          <Path d="M3 13l2-6h14l2 6v5H3z" {...s} />
          <Circle cx={7.5} cy={17} r={1.5} {...s} />
          <Circle cx={16.5} cy={17} r={1.5} {...s} />
          <Line x1={3} y1={13} x2={21} y2={13} {...s} />
        </>
      );
      break;
    case "megaphone-outline":
      body = (
        <>
          <Path d="M3 10v4h3l8 4V6l-8 4z" {...s} />
          <Path d="M17 9a4 4 0 010 6" {...s} />
          <Line x1={7} y1={14} x2={8} y2={19} {...s} />
        </>
      );
      break;
    case "navigate-outline":
      body = <Path d="M21 3L3 10.5l8 2.5 2.5 8z" {...s} />;
      break;
    case "camera-outline":
      body = (
        <>
          <Path d="M4 8h3l2-2h6l2 2h3v11H4z" {...s} />
          <Circle cx={12} cy={13} r={3.5} {...s} />
        </>
      );
      break;
    case "send":
      body = <Path d="M3 11l18-8-8 18-2-8z" fill={color} stroke={color} strokeWidth={1} strokeLinejoin="round" />;
      break;
    case "call":
      body = <Path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z" fill={color} />;
      break;
    case "flame":
      body = <Path d="M12 2c1 4 5 6 5 11a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-10z" fill={color} />;
      break;
    case "water-outline":
      body = <Path d="M12 3c3 4.5 6 8 6 11.5a6 6 0 01-12 0C6 11 9 7.5 12 3z" {...s} />;
      break;
    case "ban-outline":
      body = (
        <>
          <Circle cx={12} cy={12} r={9} {...s} />
          <Line x1={5.5} y1={5.5} x2={18.5} y2={18.5} {...s} />
        </>
      );
      break;
    case "trail-sign-outline":
      body = (
        <>
          <Path d="M4 6h13l3 3-3 3H4z" {...s} />
          <Path d="M20 13H7l-3 3 3 3h13z" {...s} />
          <Line x1={12} y1={2} x2={12} y2={6} {...s} />
          <Line x1={12} y1={19} x2={12} y2={22} {...s} />
        </>
      );
      break;
    case "warning-outline":
      body = (
        <>
          <Path d="M12 3L2 21h20z" {...s} />
          <Line x1={12} y1={9} x2={12} y2={14} {...s} />
          <Circle cx={12} cy={17.5} r={1} fill={color} />
        </>
      );
      break;
    case "flash-outline":
      body = <Path d="M13 2L4 14h7l-1 8 9-12h-7z" {...s} />;
      break;
    case "medkit-outline":
      body = (
        <>
          <Rect x={3} y={7} width={18} height={13} rx={2} {...s} />
          <Path d="M9 7V4h6v3" {...s} />
          <Line x1={12} y1={10.5} x2={12} y2={16.5} {...s} />
          <Line x1={9} y1={13.5} x2={15} y2={13.5} {...s} />
        </>
      );
      break;
    case "home-outline":
      body = (
        <>
          <Path d="M3 11l9-7 9 7" {...s} />
          <Path d="M5 10v10h14V10" {...s} />
          <Polyline points="10,20 10,14 14,14 14,20" {...s} />
        </>
      );
      break;
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {body}
    </Svg>
  );
}

export default Icon;
