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

const CW = 960;
const CHH = 1080;
const FONT = "'Cairo','Noto Sans',system-ui,sans-serif";

const BORDER: number[][] = [
  [-9.8, 31.4], [-9.35, 32.4], [-9.2, 33.2], [-8.6, 33.9], [-7.7, 34.1], [-6.9, 34.6],
  [-6.3, 35.1], [-5.9, 35.78], [-5.3, 35.9], [-4.5, 35.6], [-3.6, 35.3], [-2.9, 35.1],
  [-2.2, 35.1], [-1.8, 34.7], [-1.6, 33.6], [-1.1, 32.6], [-1.2, 31.6], [-2.0, 30.9],
  [-3.1, 30.5], [-3.8, 30.9], [-4.8, 30.5], [-6.0, 29.8], [-7.5, 29.3], [-8.7, 28.8],
  [-9.6, 29.4], [-10.2, 29.9], [-9.9, 30.7], [-9.8, 31.4],
];

const land = { type: "Polygon", coordinates: [BORDER] };
const projection = geoMercator().fitExtent([[55, 150], [905, 900]], land as unknown as GeoPermissibleObjects);
const project = (lon: number, lat: number): [number, number] => {
  const p = projection([lon, lat]);
  return p ? [p[0], p[1]] : [0, 0];
};

const T = project(-5.8, 35.78);
const CH = project(-5.27, 35.17);
const FEZ = project(-5.0, 34.03);
const KHEN = project(-5.67, 32.94);
const BENI = project(-6.36, 32.34);
const MAR = project(-7.99, 31.63);
const WIDE = project(-5.6, 32.4);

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

const FULL_ROUTE = smoothPath([T, CH, FEZ, KHEN, BENI, MAR]);
const xs = Array.from({ length: 18 }, (_, i) => -700 + i * 130);
const ys = Array.from({ length: 20 }, (_, i) => -500 + i * 120);

const STAGES = [
  { name: "TANGIER", km: "0 km", y: 130 },
  { name: "FEZ", km: "380 km", y: 385 },
  { name: "MARRAKECH", km: "900 km", y: 640 },
];

const MarrakechLabel = ({ x, y, text, bg, on, border, dot, opacity }: { x: number; y: number; text: string; bg: string; on: string; border: string; dot: string; opacity: number }) => (
  <div style={{ position: "absolute", left: `${Math.max(12, Math.min(88, (x / CW) * 100))}%`, top: `${Math.max(8, Math.min(88, (y / CHH) * 100))}%`, transform: "translate(-50%,-50%)", opacity, padding: "10px 16px", borderRadius: 14, background: bg, border: `1px solid ${border}`, color: on, fontFamily: FONT, fontSize: 21, fontWeight: 700, lineHeight: 1.3, whiteSpace: "nowrap", boxShadow: "0 10px 26px rgba(4,12,20,0.45)" }}>
    <span style={{ color: dot, marginInlineEnd: 8 }}>●</span>{text}
  </div>
);

export const Scene2 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const exit = interpolate(frame, [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const s = interpolate(frame, [0, 120, 260, 430], [2.2, 2.0, 0.95, 0.92], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cx = interpolate(frame, [0, 120, 260, 430], [FEZ[0], MAR[0], WIDE[0], WIDE[0]], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cy = interpolate(frame, [0, 120, 260, 430], [FEZ[1], MAR[1], WIDE[1], WIDE[1]], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const route = interpolate(frame, [10, 150], [0.43, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const mIn = spring({ frame, fps, delay: 140, config: { damping: 200, mass: 0.8 } });
  const mLabel = interpolate(frame, [162, 190], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const line = interpolate(frame, [0, 70], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const pulse = 1 + 0.16 * Math.sin(frame / 9);

  const msx = CW / 2 + (MAR[0] - cx) * s;
  const msy = CHH / 2 + (MAR[1] - cy) * s;
  const tsx = CW / 2 + (T[0] - cx) * s;
  const tsy = CHH / 2 + (T[1] - cy) * s;
  const fsx = CW / 2 + (FEZ[0] - cx) * s;
  const fsy = CHH / 2 + (FEZ[1] - cy) * s;

  const dots = Array.from({ length: 12 }, (_, i) => (
    <circle key={i} cx={(i * 173) % CW} cy={((i * 197) % CHH) + Math.sin(frame / 24 + i) * 12} r={1.5 + (i % 3)} fill={props.primaryColor} opacity={0.1 + (i % 3) * 0.05} />
  ));

  return (
    <AbsoluteFill style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr" }}>
      <AbsoluteFill style={{ flexDirection: "row", opacity: exit, transform: `translateY(${(1 - exit) * 14}px)` }}>

        <div style={{ flex: 1, height: "100%", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", position: "relative", overflow: "hidden" }}>
          <svg viewBox={`0 0 ${CW} ${CHH}`} preserveAspectRatio="xMidYMid meet" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
            <defs>
              <radialGradient id="s2-sea" cx="50%" cy="48%" r="72%">
                <stop offset="0%" stopColor={props.surfaceAltColor} stopOpacity={0.55} />
                <stop offset="100%" stopColor={props.bgColor} stopOpacity={0} />
              </radialGradient>
              <linearGradient id="s2-route" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={props.accentColor} />
                <stop offset="100%" stopColor={props.primaryColor} />
              </linearGradient>
              <filter id="s2-glow" x="-60%" y="-60%" width="220%" height="220%">
                <feGaussianBlur stdDeviation="10" />
              </filter>
            </defs>
            <rect width={CW} height={CHH} fill={props.bgColor} />
            <circle cx={CW / 2} cy={CHH / 2} r={540} fill="url(#s2-sea)" />
            <g transform={`translate(${CW / 2 - s * cx} ${CHH / 2 - s * cy}) scale(${s})`}>
              {xs.map((x) => <line key={`x${x}`} x1={x} y1={-800} x2={x} y2={1600} stroke={props.surfaceBorderColor} strokeWidth={1} opacity={0.14} />)}
              {ys.map((y) => <line key={`y${y}`} x1={-800} y1={y} x2={1700} y2={y} stroke={props.surfaceBorderColor} strokeWidth={1} opacity={0.14} />)}
              <path d={LAND_D} fill={props.surfaceColor} stroke={props.surfaceBorderColor} strokeWidth={2} />
              <path d={FULL_ROUTE} fill="none" stroke={props.surfaceBorderColor} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" opacity={0.3} />
              <path d={FULL_ROUTE} fill="none" stroke={props.primaryColor} strokeWidth={16} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - route} opacity={0.4} filter="url(#s2-glow)" />
              <path d={FULL_ROUTE} fill="none" stroke="url(#s2-route)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - route} />
              <circle cx={T[0]} cy={T[1]} r={8} fill={props.accentColor} />
              <circle cx={FEZ[0]} cy={FEZ[1]} r={8} fill={props.accentColor} />
              <circle cx={MAR[0]} cy={MAR[1]} r={9} fill={props.accentColor} />
            </g>
            {dots}
          </svg>

          <div style={{ position: "absolute", left: `${(tsx / CW) * 100}%`, top: `${(tsy / CHH) * 100}%`, transform: "translate(-50%,-50%)", fontFamily: FONT, fontSize: 15, fontWeight: 700, color: props.mutedColor, opacity: 0.85 }}>TANGIER</div>
          <div style={{ position: "absolute", left: `${(fsx / CW) * 100}%`, top: `${(fsy / CHH) * 100}%`, transform: "translate(-50%,-50%)", fontFamily: FONT, fontSize: 15, fontWeight: 700, color: props.mutedColor, opacity: 0.85 }}>FEZ</div>

          <div style={{ position: "absolute", left: `${(msx / CW) * 100}%`, top: `${(msy / CHH) * 100}%`, width: 0, height: 0, opacity: mIn, transform: `scale(${mIn})` }}>
            <div style={{ position: "absolute", left: -32, top: -32, width: 64, height: 64, borderRadius: "50%", border: `2px solid ${props.primaryColor}`, opacity: 0.45, transform: `scale(${pulse})` }} />
            <svg width={56} height={72} viewBox="0 0 60 78" style={{ position: "absolute", left: -28, top: -66, overflow: "visible" }}>
              <path d="M30 2 C15 2 4 14 4 29 C4 48 30 74 30 74 C30 74 56 48 56 29 C56 14 45 2 30 2 Z" fill={props.primaryColor} stroke={props.primaryOnColor} strokeWidth={2} />
              <circle cx={30} cy={27} r={9} fill={props.primaryOnColor} />
            </svg>
          </div>
          <MarrakechLabel x={msx} y={msy - 100} text="MARRAKECH — The Red City" bg={props.surfaceColor} on={props.surfaceOnColor} border={props.surfaceBorderColor} dot={props.primaryColor} opacity={mLabel} />
        </div>

        <div style={{ flex: 1, height: "100%", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", position: "relative", borderInlineStart: `1px solid ${props.surfaceBorderColor}` }}>
          <div style={{ width: "86%", height: "80%", borderRadius: 28, background: props.surfaceColor, border: `1px solid ${props.surfaceBorderColor}`, boxShadow: "0 18px 50px rgba(4,12,20,0.4)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg viewBox="0 0 700 780" preserveAspectRatio="xMidYMid meet" style={{ width: "88%", height: "88%", overflow: "visible" }}>
              <defs>
                <linearGradient id="s2-spine" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={props.accentColor} />
                  <stop offset="100%" stopColor={props.primaryColor} />
                </linearGradient>
              </defs>
              <path d="M 150 130 L 150 640" fill="none" stroke={props.surfaceBorderColor} strokeWidth={3} strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - line} />
              <path d="M 150 130 L 150 640" fill="none" stroke="url(#s2-spine)" strokeWidth={7} strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - line} opacity={0.9} />
              <circle cx={150} cy={130 + ((Math.sin(frame / 28) + 1) / 2) * 510} r={6} fill={props.accentColor} opacity={0.85} />

              {STAGES.map((st, i) => {
                const a = spring({ frame, fps, delay: i * 12, config: { damping: 18, mass: 0.7 } });
                return (
                  <g key={st.name} opacity={a} transform={`translate(${(1 - a) * 40} 0)`}>
                    <circle cx={150} cy={st.y} r={26} fill={props.surfaceAltColor} stroke={props.surfaceBorderColor} strokeWidth={2} />
                    <circle cx={150} cy={st.y} r={11} fill={i === 2 ? props.accentColor : props.primaryColor} />
                    <text x={205} y={st.y - 6} fill={props.surfaceOnColor} fontFamily={FONT} fontSize={30} fontWeight={700} textAnchor="start" dominantBaseline="middle">{st.name}</text>
                    <text x={205} y={st.y + 30} fill={props.mutedColor} fontFamily={FONT} fontSize={18} fontWeight={600} textAnchor="start" dominantBaseline="middle">{st.km} · BY ROAD</text>
                  </g>
                );
              })}
              <text x={150} y={720} fill={props.mutedColor} fontFamily={FONT} fontSize={16} fontWeight={600} textAnchor="middle" opacity={0.85}>SOUTHWEST JOURNEY</text>
            </svg>
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
