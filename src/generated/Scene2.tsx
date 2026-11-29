import type { CSSProperties } from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";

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

const FONT = "'Cairo', 'Noto Sans', 'Noto Sans Arabic', system-ui, sans-serif";
const ROWS = [0.18, 0.4, 0.62, 0.84];

const PyramidArt = ({ inverted, draw, crack, frame, stroke, fill, dot, primary }: {
  inverted: boolean; draw: number; crack: number; frame: number;
  stroke: string; fill: string; dot: string; primary: string;
}) => {
  const points = inverted ? "28,54 372,54 200,352" : "28,352 372,352 200,54";
  const tilt = inverted ? Math.sin(frame / 11) * 2.6 * crack : 0;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid meet"
      style={{ width: "100%", height: "100%", direction: "ltr", transform: `rotate(${tilt}deg)` }}>
      <polygon points={points} fill={fill} stroke={stroke} strokeWidth={4} strokeLinejoin="round"
        pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />
      {ROWS.map((f, r) => {
        const y = 54 + f * 298;
        const half = inverted ? 162 * (1 - f) : 162 * f;
        const n = inverted ? 4 - r : r + 1;
        return (
          <g key={r}>
            <line x1={200 - half} y1={y} x2={200 + half} y2={y} stroke={stroke} strokeOpacity={0.5} strokeWidth={2} />
            {Array.from({ length: n }, (_, i) => {
              const spread = n > 1 ? (half * 1.15) / (n - 1) : 0;
              const x = 200 + (i - (n - 1) / 2) * spread;
              return (
                <g key={i} fill={dot}>
                  <circle cx={x} cy={y - 24} r={6.5} />
                  <rect x={x - 5.5} y={y - 16} width={11} height={15} rx={5} />
                </g>
              );
            })}
          </g>
        );
      })}
      {inverted ? (
        <path d="M200 352 L185 312 L207 286 L192 248 L204 212" fill="none" stroke={primary}
          strokeWidth={5} strokeLinecap="round" strokeLinejoin="round"
          pathLength={1} strokeDasharray={1} strokeDashoffset={1 - crack} opacity={0.95} />
      ) : (
        <g opacity={Math.max(0, Math.min(1, (draw - 0.6) / 0.4))}>
          <circle cx={200} cy={200} r={26} fill={primary} opacity={0.14} />
          <path d="M186 200 L196 211 L216 188" fill="none" stroke={primary} strokeWidth={6}
            strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
};

export const Scene2 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const left = spring({ frame: Math.max(0, frame), fps, config: { damping: 17, stiffness: 110, mass: 0.9 } });
  const right = spring({ frame: Math.max(0, frame - 12), fps, config: { damping: 17, stiffness: 110, mass: 0.9 } });
  const draw = spring({ frame: Math.max(0, frame - 14), fps, config: { damping: 20, stiffness: 70, mass: 1 } });
  const crack = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 110), Math.max(1, props.durationInFrames - 40)],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const settle = Math.sin(frame / 30) * 3;

  const panel: CSSProperties = {
    height: "48%", width: "86%", borderRadius: 28, background: props.surfaceColor,
    border: `2px solid ${props.surfaceBorderColor}`, boxShadow: "0 24px 60px #00000050",
    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
    padding: "22px 30px", direction: props.isRtl ? "rtl" : "ltr", overflow: "hidden",
  };
  const head: CSSProperties = { display: "flex", alignItems: "center", gap: 14, width: "100%", justifyContent: "center" };
  const art: CSSProperties = { flex: 1, width: "100%", maxHeight: 260, minHeight: 0, margin: "6px 0" };

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 26}px)`,
    }}>
      <div style={{
        position: "absolute", inset: 0,
        background: `radial-gradient(circle at 50% 45%, ${props.primaryColor}1c 0%, transparent 62%)`,
      }} />
      <div style={{ flex: 1, height: "100%", display: "flex", alignItems: "center", justifyContent: "center", minWidth: 0 }}>
        <div style={{ ...panel, opacity: right, transform: `translateX(${(1 - right) * 90}px) translateY(${settle}px)`, borderColor: `${props.primaryColor}66` }}>
          <div style={head}>
            <div style={{ width: 58, height: 58, borderRadius: 18, background: props.surfaceAltColor, display: "flex", alignItems: "center", justifyContent: "center", border: `1px solid ${props.surfaceBorderColor}` }}>
              <WarningCircle size={34} weight="duotone" color={props.primaryColor} />
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 36, fontWeight: 900, color: props.textColor }}>التسويق الهرمي</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: props.primaryColor }}>هرم مقلوب</div>
            </div>
          </div>
          <div style={art}>
            <PyramidArt inverted draw={draw} crack={crack} frame={frame} stroke={props.primaryColor}
              fill={props.surfaceAltColor} dot={props.surfaceAltOnColor} primary={props.primaryColor} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 20px", borderRadius: 999, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, fontSize: 22, fontWeight: 700, color: props.surfaceAltOnColor }}>
            <span>{crack > 0.45 ? "ينهار" : "القاعدة تدفع"}</span>
          </div>
        </div>
      </div>
      <div style={{ width: 2, height: "46%", background: props.surfaceBorderColor, opacity: 0.8, flexShrink: 0 }} />
      <div style={{ flex: 1, height: "100%", display: "flex", alignItems: "center", justifyContent: "center", minWidth: 0 }}>
        <div style={{ ...panel, opacity: left, transform: `translateX(${(1 - left) * -90}px) translateY(${-settle}px)` }}>
          <div style={head}>
            <div style={{ width: 58, height: 58, borderRadius: 18, background: props.surfaceAltColor, display: "flex", alignItems: "center", justifyContent: "center", border: `1px solid ${props.surfaceBorderColor}` }}>
              <CheckCircle size={34} weight="duotone" color={props.primaryColor} />
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 36, fontWeight: 900, color: props.textColor }}>بيع حقيقي</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: props.accentOnSurfaceColor }}>هرم ثابت</div>
            </div>
          </div>
          <div style={art}>
            <PyramidArt inverted={false} draw={draw} crack={0} frame={frame} stroke={props.accentOnSurfaceColor}
              fill={props.surfaceAltColor} dot={props.surfaceAltOnColor} primary={props.primaryColor} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 20px", borderRadius: 999, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, fontSize: 22, fontWeight: 700, color: props.surfaceAltOnColor }}>
            <span>قيمة على الأرض</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
