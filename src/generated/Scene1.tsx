import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { geoMercator, type GeoPermissibleObjects } from "d3-geo";

type Props = {
  primaryColor: string; primaryOnColor: string;
  accentColor: string; accentOnColor: string; accentOnSurfaceColor: string;
  secondaryColor: string; secondaryOnColor: string;
  surfaceColor: string; surfaceOnColor: string;
  surfaceAltColor: string; surfaceAltOnColor: string; surfaceBorderColor: string;
  bgColor: string; textColor: string; mutedColor: string;
  characterBody: string; characterFace: string; characterAccent: string; characterShadow: string;
  isRtl: boolean; language: string; title?: string; text?: string; keywords?: string[];
  data?: Record<string, unknown>; durationInFrames: number; showCharacter?: boolean;
};

const W = 1920;
const H = 1080;
const FONT = "'Cairo','Noto Sans',system-ui,sans-serif";

const BORDER: number[][] = [
  [-9.8, 31.4], [-9.35, 32.4], [-9.2, 33.2], [-8.6, 33.9], [-7.7, 34.1], [-6.9, 34.6],
  [-6.3, 35.1], [-5.9, 35.78], [-5.3, 35.9], [-4.5, 35.6], [-3.6, 35.3], [-2.9, 35.1],
  [-2.2, 35.1], [-1.8, 34.7], [-1.6, 33.6], [-1.1, 32.6], [-1.2, 31.6], [-2.0, 30.9],
  [-3.1, 30.5], [-3.8, 30.9], [-4.8, 30.5], [-6.0, 29.8], [-7.5, 29.3], [-8.7, 28.8],
  [-9.6, 29.4], [-10.2, 29.9], [-9.9, 30.7], [-9.8, 31.4],
];

const land = { type: "Polygon", coordinates: [BORDER] };
const projection = geoMercator().fitExtent([[150, 150], [1770, 900]], land as unknown as GeoPermissibleObjects);
const project = (lon: number, lat: number): [number, number] => {
  const p = projection([lon, lat]);
  return p ? [p[0], p[1]] : [0, 0];
};

const T = project(-5.8, 35.78);
const CH = project(-5.27, 35.17);
const FEZ = project(-5.0, 34.03);
const WIDE = project(-5.7, 32.4);

const LAND_D = `M ${BORDER.map((p) => project(p[0], p[1]))
  .map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
  .join(" L ")} Z`;

const smoothPath = (pts: number[][]): string => {
  if (pts.length < 2) return "";
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
};

const ROUTE_D = smoothPath([T, CH, FEZ]);
const xs = Array.from({ length: 34 }, (_, i) => -1400 + i * 140);
const ys = Array.from({ length: 28 }, (_, i) => -900 + i * 140);

const Pin = ({ x, y, color, on, pulse, scale }: { x: number; y: number; color: string; on: string; pulse: number; scale: number }) => (
  <div style={{ position: "absolute", left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, width: 0, height: 0, opacity: scale, transform: `scale(${scale})` }}>
    <div style={{ position: "absolute", left: -34, top: -34, width: 68, height: 68, borderRadius: "50%", border: `2px solid ${color}`, opacity: 0.45, transform: `scale(${pulse})` }} />
    <svg width={60} height={78} viewBox="0 0 60 78" style={{ position: "absolute", left: -30, top: -72, overflow: "visible" }}>
      <path d="M30 2 C15 2 4 14 4 29 C4 48 30 74 30 74 C30 74 56 48 56 29 C56 14 45 2 30 2 Z" fill={color} stroke={on} strokeWidth={2} />
      <circle cx={30} cy={27} r={9} fill={on} />
    </svg>
  </div>
);

const MapLabel = ({ x, y, text, bg, on, border, dot, opacity }: { x: number; y: number; text: string; bg: string; on: string; border: string; dot: string; opacity: number }) => (
  <div style={{ position: "absolute", left: `${Math.max(8, Math.min(92, (x / W) * 100))}%`, top: `${Math.max(6, Math.min(92, (y / H) * 100))}%`, transform: "translate(-50%,-50%)", opacity, padding: "10px 18px", borderRadius: 14, background: bg, border: `1px solid ${border}`, color: on, fontFamily: FONT, fontSize: 23, fontWeight: 700, lineHeight: 1.3, whiteSpace: "nowrap", boxShadow: "0 10px 30px rgba(4,12,20,0.45)" }}>
    <span style={{ color: dot, marginInlineEnd: 9 }}>●</span>{text}
  </div>
);

export const Scene1 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const exit = interpolate(frame, [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const s = interpolate(frame, [0, 80, 200, 300, 440], [1.04, 1.05, 2.75, 2.7, 2.4], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cx = interpolate(frame, [0, 80, 200, 300, 440], [WIDE[0], WIDE[0], T[0], T[0], FEZ[0]], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cy = interpolate(frame, [0, 80, 200, 300, 440], [WIDE[1], WIDE[1], T[1], T[1], FEZ[1]], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const route = interpolate(frame, [210, 432], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const tIn = spring({ frame, fps, delay: 90, config: { damping: 200, mass: 0.8 } });
  const fIn = spring({ frame, fps, delay: 402, config: { damping: 200, mass: 0.8 } });
  const tLabel = interpolate(frame, [112, 142], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const fLabel = interpolate(frame, [418, 442], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const pulse = 1 + 0.16 * Math.sin(frame / 9);

  const tsx = W / 2 + (T[0] - cx) * s;
  const tsy = H / 2 + (T[1] - cy) * s;
  const fsx = W / 2 + (FEZ[0] - cx) * s;
  const fsy = H / 2 + (FEZ[1] - cy) * s;

  const dots = Array.from({ length: 18 }, (_, i) => (
    <circle key={i} cx={(i * 137) % W} cy={((i * 211) % H) + Math.sin(frame / 22 + i) * 14} r={1.5 + (i % 3)} fill={props.primaryColor} opacity={0.1 + (i % 4) * 0.04} />
  ));

  return (
    <AbsoluteFill style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr" }}>
      <AbsoluteFill style={{ opacity: exit, transform: `translateY(${(1 - exit) * 14}px)` }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
          <defs>
            <radialGradient id="s1-sea" cx="50%" cy="45%" r="70%">
              <stop offset="0%" stopColor={props.surfaceAltColor} stopOpacity={0.55} />
              <stop offset="100%" stopColor={props.bgColor} stopOpacity={0} />
            </radialGradient>
            <linearGradient id="s1-route" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={props.accentColor} />
              <stop offset="100%" stopColor={props.primaryColor} />
            </linearGradient>
            <filter id="s1-glow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="12" />
            </filter>
          </defs>

          <rect width={W} height={H} fill={props.bgColor} />
          <circle cx={W / 2} cy={H / 2} r={760} fill="url(#s1-sea)" />

          <g transform={`translate(${W / 2 - s * cx} ${H / 2 - s * cy}) scale(${s})`}>
            {xs.map((x) => <line key={`x${x}`} x1={x} y1={-1200} x2={x} y2={2400} stroke={props.surfaceBorderColor} strokeWidth={1} opacity={0.14} />)}
            {ys.map((y) => <line key={`y${y}`} x1={-1500} y1={y} x2={3400} y2={y} stroke={props.surfaceBorderColor} strokeWidth={1} opacity={0.14} />)}
            <circle cx={FEZ[0]} cy={FEZ[1]} r={110} fill="none" stroke={props.primaryColor} strokeWidth={1} opacity={0.16} />
            <circle cx={FEZ[0]} cy={FEZ[1]} r={175} fill="none" stroke={props.primaryColor} strokeWidth={1} opacity={0.1} />
            <path d={LAND_D} fill={props.surfaceColor} stroke={props.surfaceBorderColor} strokeWidth={2} />
            <path d={LAND_D} fill="none" stroke={props.primaryColor} strokeWidth={6} opacity={0.18} filter="url(#s1-glow)" />
            <path d={ROUTE_D} fill="none" stroke={props.primaryColor} strokeWidth={16} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - route} opacity={0.4} filter="url(#s1-glow)" />
            <path d={ROUTE_D} fill="none" stroke="url(#s1-route)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - route} />
            <circle cx={T[0]} cy={T[1]} r={9} fill={props.accentColor} />
            <circle cx={FEZ[0]} cy={FEZ[1]} r={9} fill={props.accentColor} />
          </g>

          {dots}
        </svg>

        <Pin x={tsx} y={tsy} color={props.primaryColor} on={props.primaryOnColor} pulse={pulse} scale={tIn} />
        <Pin x={fsx} y={fsy} color={props.primaryColor} on={props.primaryOnColor} pulse={pulse} scale={fIn} />
        <MapLabel x={tsx} y={tsy - 108} text="TANGIER — Gateway to the North" bg={props.surfaceColor} on={props.surfaceOnColor} border={props.surfaceBorderColor} dot={props.primaryColor} opacity={tLabel} />
        <MapLabel x={fsx} y={fsy - 108} text="FEZ — Cultural Heart" bg={props.surfaceColor} on={props.surfaceOnColor} border={props.surfaceBorderColor} dot={props.primaryColor} opacity={fLabel} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
