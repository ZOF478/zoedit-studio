import type { CSSProperties } from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Package, Sparkle, TrendUp, UsersThree, XCircle } from "@phosphor-icons/react";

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
const SPARKS = [
  { left: "20%", top: "16%", size: 22, delay: 0 },
  { left: "78%", top: "30%", size: 16, delay: 40 },
  { left: "64%", top: "10%", size: 13, delay: 70 },
];
const DUST = [0, 1, 2, 3, 4];

export const Scene10 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const right = spring({ frame: Math.max(0, frame), fps, config: { damping: 17, stiffness: 105, mass: 0.9 } });
  const left = spring({ frame: Math.max(0, frame - 12), fps, config: { damping: 17, stiffness: 105, mass: 0.9 } });
  const draw = spring({ frame: Math.max(0, frame - 30), fps, config: { damping: 22, stiffness: 55, mass: 1 } });
  const bust = spring({ frame: Math.max(0, frame - 105), fps, config: { damping: 14, stiffness: 120, mass: 0.8 } });
  const settle = Math.sin(frame / 30) * 4;
  const panelHead: CSSProperties = { display: "flex", alignItems: "center", gap: 12, width: "100%", justifyContent: "center" };

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 50% 50%, ${props.primaryColor}16 0%, transparent 60%)` }} />
      <div style={{ flex: 1, height: "100%", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{
          width: "86%", height: "53%", borderRadius: 28, background: props.surfaceColor,
          border: `2px solid ${props.surfaceBorderColor}`, boxShadow: "0 26px 70px #00000050",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10,
          padding: "20px 28px", direction: props.isRtl ? "rtl" : "ltr", position: "relative",
          opacity: right, transform: `translateX(${(1 - right) * 90}px) translateY(${settle}px)`,
        }}>
          <div style={panelHead}>
            <div style={{ width: 54, height: 54, borderRadius: 16, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <TrendUp size={32} weight="duotone" color={props.primaryColor} />
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 32, fontWeight: 900, color: props.textColor }}>وعود أرباح خيالية</div>
              <div style={{ fontSize: 19, fontWeight: 700, color: props.mutedColor }}>أرقام على الورق</div>
            </div>
          </div>
          <div style={{ position: "relative", width: "100%", flex: 1, minHeight: 0 }}>
            <svg viewBox="0 0 360 220" preserveAspectRatio="xMidYMid meet" style={{ width: "100%", height: "100%", direction: "ltr", overflow: "visible" }}>
              <line x1={40} y1={188} x2={334} y2={188} stroke={props.surfaceBorderColor} strokeWidth={2} />
              <line x1={40} y1={26} x2={40} y2={188} stroke={props.surfaceBorderColor} strokeWidth={2} />
              <path d="M40 172 C 96 164 130 140 174 122 C 218 104 260 62 326 30" fill="none"
                stroke={props.primaryColor} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round"
                pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />
              <circle cx={326} cy={30} r={6 + Math.sin(frame / 12) * 1.5} fill={props.primaryColor} opacity={draw} />
              <text x={187} y={210} textAnchor="middle" fill={props.mutedColor} fontSize="15">الزمن</text>
              <text x={44} y={20} textAnchor="start" fill={props.mutedColor} fontSize="15">الأرباح</text>
            </svg>
            {SPARKS.map((s, i) => {
              const p = spring({ frame: Math.max(0, frame - 40 - s.delay), fps, config: { damping: 14, stiffness: 120, mass: 0.8 } });
              return (
                <div key={i} style={{ position: "absolute", left: s.left, top: s.top, opacity: p * (0.5 + Math.sin((frame + i * 20) / 18) * 0.3), transform: `scale(${p}) rotate(${frame / 12}deg)` }}>
                  <Sparkle size={s.size} weight="fill" color={props.primaryColor} />
                </div>
              );
            })}
            <div style={{
              position: "absolute", right: 6, top: 4, padding: "4px 12px", borderRadius: 999,
              background: props.surfaceAltColor, border: `1px solid ${props.primaryColor}`,
              color: props.primaryColor, fontSize: 17, fontWeight: 900,
              opacity: bust, transform: `rotate(-8deg) scale(${0.8 + bust * 0.2})`,
            }}>بلا أساس</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 16px", borderRadius: 999, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, color: props.surfaceAltOnColor, fontSize: 19, fontWeight: 700 }}>
            <XCircle size={20} weight="fill" color={props.primaryColor} />
            <span>الربح من الهواء</span>
          </div>
        </div>
      </div>

      <div style={{ width: 2, height: "100%", background: props.surfaceBorderColor, opacity: 0.7, flexShrink: 0 }} />

      <div style={{ flex: 1, height: "100%", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{
          width: "86%", height: "53%", borderRadius: 28, background: props.surfaceColor,
          border: `2px solid ${props.surfaceBorderColor}`, boxShadow: "0 26px 70px #00000050",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10,
          padding: "20px 28px", direction: props.isRtl ? "rtl" : "ltr", position: "relative",
          opacity: left, transform: `translateX(${(1 - left) * -90}px) translateY(${-settle}px)`,
        }}>
          <div style={panelHead}>
            <div style={{ width: 54, height: 54, borderRadius: 16, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Package size={32} weight="duotone" color={props.primaryColor} />
            </div>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 32, fontWeight: 900, color: props.textColor }}>منتج لا يجد من يشتريه</div>
              <div style={{ fontSize: 19, fontWeight: 700, color: props.mutedColor }}>مخزون راكد</div>
            </div>
          </div>
          <div style={{ position: "relative", width: "100%", flex: 1, minHeight: 0 }}>
            <svg viewBox="0 0 360 220" preserveAspectRatio="xMidYMid meet" style={{ width: "100%", height: "100%", direction: "ltr", overflow: "visible" }}>
              <ellipse cx={180} cy={190} rx={110} ry={14} fill={props.surfaceAltColor} opacity={0.8} />
              <g opacity={0.92 - bust * 0.15}>
                <polygon points="110,150 180,118 250,150 180,184" fill={props.surfaceAltColor} stroke={props.surfaceBorderColor} strokeWidth={3} strokeLinejoin="round" />
                <polygon points="110,150 180,184 180,116 110,82" fill={props.surfaceColor} stroke={props.surfaceBorderColor} strokeWidth={3} strokeLinejoin="round" />
                <polygon points="250,150 180,184 180,116 250,82" fill={props.surfaceAltColor} stroke={props.surfaceBorderColor} strokeWidth={3} strokeLinejoin="round" />
                <path d="M128 128 L162 144 L162 122 L128 106 Z" fill={props.primaryColor} opacity={0.35} />
              </g>
              <g transform="translate(238 78) rotate(12)">
                <rect x={0} y={0} width={74} height={34} rx={8} fill={props.primaryColor} />
                <text x={37} y={23} textAnchor="middle" fill={props.primaryOnColor} fontSize="16" fontWeight="800">منتج</text>
              </g>
              {DUST.map((i) => {
                const y = 160 - ((frame * 0.7 + i * 26) % 100);
                return <circle key={i} cx={120 + i * 30} cy={y} r={3.5} fill={props.mutedColor} opacity={0.5} />;
              })}
            </svg>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 16px", borderRadius: 999, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, color: props.surfaceAltOnColor, fontSize: 19, fontWeight: 700 }}>
            <UsersThree size={20} weight="fill" color={props.primaryColor} />
            <span>صفر مشترين</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
