import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { HandCoins, Package, WarningDiamond, XCircle } from "@phosphor-icons/react";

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
const NODES = [
  { x: 198, title: "غرر ومخاطرة", sub: "بلا وضوح", kind: "risk" },
  { x: 550, title: "ربح معلّق", sub: "على القادمين", kind: "money" },
  { x: 902, title: "لا سلعة", sub: "لا قيمة حقيقية", kind: "product" },
];

export const Scene12 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const head = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 110, mass: 0.9 } });
  const links = spring({ frame: Math.max(0, frame - 24), fps, config: { damping: 22, stiffness: 55, mass: 1 } });
  const bust = spring({ frame: Math.max(0, frame - 110), fps, config: { damping: 13, stiffness: 130, mass: 0.8 } });
  const pulse = 1 + Math.sin(frame / 16) * 0.035;
  const drift = Math.sin(frame / 34) * 6;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 50% 48%, ${props.primaryColor}1c 0%, transparent 60%)` }} />
      <div style={{
        position: "absolute", top: "6%", left: 0, right: 0, display: "flex", flexDirection: "column",
        alignItems: "center", gap: 8, opacity: head, transform: `translateY(${(1 - head) * 26}px)`,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: props.primaryColor, fontSize: 21, fontWeight: 800 }}>
          <WarningDiamond size={26} weight="duotone" color={props.primaryColor} />
          <span>ثلاثة عناصر تكشفه</span>
        </div>
        <h2 style={{ margin: 0, fontSize: "clamp(34px, 4vw, 58px)", fontWeight: 900, color: props.textColor, textAlign: "center", lineHeight: 1.25, padding: "0 44px" }}>
          ربح بلا قيمة حقيقية
        </h2>
      </div>

      <div style={{ position: "absolute", top: "27%", height: "40%", left: "50%", transform: "translateX(-50%)", width: "72%", maxWidth: 1240 }}>
        <svg viewBox="0 0 1100 380" preserveAspectRatio="xMidYMid meet" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", direction: "ltr" }}>
          <path d="M330 190 C 380 120 465 120 500 186" fill="none" stroke={props.primaryColor} strokeWidth={4}
            strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - links} opacity={0.75} />
          <polygon points="500,186 474,174 478,200" fill={props.primaryColor} opacity={links} transform="rotate(48 500 186)" />
          <path d="M700 186 C 760 250 840 250 884 196" fill="none" stroke={props.surfaceBorderColor} strokeWidth={4}
            strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - links} opacity={0.9} />
          <polygon points="884,196 858,186 862,212" fill={props.mutedColor} opacity={links} transform="rotate(-52 884 196)" />
        </svg>

        {NODES.map((n, i) => {
          const p = spring({ frame: Math.max(0, frame - i * 12), fps, config: { damping: 14, stiffness: 115, mass: 0.85 } });
          const center = n.kind === "money";
          const bad = n.kind === "product";
          const iconColor = center ? props.primaryColor : bad ? props.mutedColor : props.primaryColor;
          return (
            <div key={i} style={{
              position: "absolute", left: `${(n.x / 1100) * 100}%`, top: "50%",
              width: center ? 214 : 194, height: center ? 214 : 194, borderRadius: "50%",
              transform: `translate(-50%, -50%) translateY(${(1 - p) * 30 + (i % 2 === 0 ? drift : -drift)}px) scale(${(center ? pulse : 1) * (0.8 + p * 0.2)})`,
              background: center ? props.surfaceAltColor : props.surfaceColor,
              border: `3px solid ${center ? props.primaryColor : bad && bust > 0.4 ? props.mutedColor : props.surfaceBorderColor}`,
              boxShadow: center ? `0 0 44px ${props.primaryColor}44` : "0 20px 50px #00000044",
              display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
              gap: 6, opacity: p * (bad ? 1 - bust * 0.18 : 1), direction: props.isRtl ? "rtl" : "ltr",
            }}>
              <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 76, height: 76, borderRadius: "50%", background: center ? `${props.primaryColor}22` : props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}` }}>
                {bad ? <Package size={48} weight="duotone" color={iconColor} />
                  : center ? <HandCoins size={52} weight="duotone" color={iconColor} />
                    : <WarningDiamond size={48} weight="duotone" color={iconColor} />}
              </div>
              <div style={{ fontSize: center ? 27 : 24, fontWeight: 900, color: center ? props.surfaceAltOnColor : props.textColor }}>{n.title}</div>
              <div style={{ fontSize: 17, fontWeight: 600, color: props.mutedColor }}>{n.sub}</div>
              {bad ? (
                <div style={{
                  position: "absolute", right: 8, top: 8, width: 44, height: 44, borderRadius: "50%",
                  background: props.surfaceAltColor, border: `2px solid ${props.primaryColor}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  opacity: bust, transform: `scale(${0.6 + bust * 0.4})`,
                }}>
                  <XCircle size={30} weight="fill" color={props.primaryColor} />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div style={{
        position: "absolute", bottom: "27%", left: "50%", transform: "translateX(-50%)",
        display: "flex", alignItems: "center", gap: 10, padding: "9px 24px", borderRadius: 999,
        background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`,
        color: props.surfaceAltOnColor, fontSize: 22, fontWeight: 700, whiteSpace: "nowrap",
      }}>الربح من القادمين لا من سلعة</div>
    </AbsoluteFill>
  );
};
