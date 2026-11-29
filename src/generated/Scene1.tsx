import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { WarningCircle } from "@phosphor-icons/react";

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

const MARKS = [
  { left: "6%", top: "17%", size: 92, delay: 0 },
  { left: "84%", top: "27%", size: 66, delay: 30 },
  { left: "13%", top: "68%", size: 58, delay: 55 },
  { left: "76%", top: "65%", size: 96, delay: 15 },
  { left: "47%", top: "11%", size: 44, delay: 40 },
];

export const Scene1 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const kick = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 18, stiffness: 120, mass: 0.8 } });
  const line1 = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 15, stiffness: 110, mass: 0.9 } });
  const line2 = spring({ frame: Math.max(0, frame - 24), fps, config: { damping: 16, stiffness: 100, mass: 0.9 } });
  const warn = spring({ frame: Math.max(0, frame - 52), fps, config: { damping: 14, stiffness: 130, mass: 0.8 } });
  const glow = 0.5 + Math.sin(frame / 24) * 0.16;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
    }}>
      <div style={{
        position: "absolute", width: "62%", height: "75%", left: "-12%", top: "-12%",
        background: `radial-gradient(circle, ${props.primaryColor}30 0%, transparent 70%)`,
        filter: "blur(34px)", transform: `translate(${Math.sin(frame / 50) * 26}px, ${Math.cos(frame / 60) * 18}px)`,
      }} />
      <div style={{
        position: "absolute", width: "55%", height: "70%", right: "-10%", bottom: "-14%",
        background: `radial-gradient(circle, ${props.accentColor}16 0%, transparent 70%)`,
        filter: "blur(30px)", transform: `translate(${Math.cos(frame / 55) * 24}px, ${Math.sin(frame / 48) * 16}px)`,
      }} />
      {MARKS.map((m, i) => {
        const pop = spring({ frame: Math.max(0, frame - m.delay), fps, config: { damping: 16, stiffness: 90, mass: 0.8 } });
        return (
          <div key={i} style={{
            position: "absolute", left: m.left, top: m.top, fontSize: m.size, lineHeight: 1,
            color: props.primaryColor, opacity: pop * 0.18 * exit, zIndex: 0,
            transform: `translateY(${Math.sin((frame + i * 25) / 32) * 11}px) rotate(${Math.sin(frame / 45 + i) * 9}deg)`,
          }}>؟</div>
        );
      })}
      <div style={{
        position: "relative", zIndex: 2, display: "flex", flexDirection: "column", alignItems: "center",
        justifyContent: "center", gap: 26, width: "100%", height: "100%", padding: "0 6%",
        opacity: exit, transform: `translateY(${(1 - exit) * 28}px)`,
      }}>
        <div style={{
          padding: "10px 26px", borderRadius: 999, background: props.surfaceColor,
          border: `1px solid ${props.surfaceBorderColor}`, color: props.mutedColor,
          fontSize: 26, fontWeight: 600, opacity: kick, transform: `translateY(${(1 - kick) * 18}px)`,
          boxShadow: "0 10px 30px #00000033",
        }}>لو قالوا لك</div>
        <h1 style={{ margin: 0, textAlign: "center", lineHeight: 1.16, maxWidth: "100%" }}>
          <span style={{ display: "block", overflow: "hidden", paddingBottom: 10 }}>
            <span style={{
              display: "block", fontSize: "clamp(64px, 8.2vw, 150px)", fontWeight: 900, color: props.textColor,
              transform: `translateY(${(1 - line1) * 112}%)`, textShadow: "0 18px 60px #00000055",
            }}>اربح من بيتك</span>
          </span>
          <span style={{ display: "block", overflow: "hidden", paddingBottom: 18 }}>
            <span style={{
              display: "block", fontSize: "clamp(48px, 6.2vw, 112px)", fontWeight: 800, color: props.primaryColor,
              transform: `translateY(${(1 - line2) * 112}%)`, textShadow: `0 0 50px ${props.primaryColor}44`,
            }}>بدون أن تبيع شيئاً</span>
          </span>
        </h1>
        <div style={{
          display: "flex", alignItems: "center", gap: 14, padding: "14px 26px", borderRadius: 18,
          background: props.surfaceColor, border: `1px solid ${props.surfaceBorderColor}`,
          color: props.textColor, fontSize: 30, fontWeight: 700,
          opacity: warn, transform: `translateY(${(1 - warn) * 26}px) scale(${0.92 + warn * 0.08})`,
          boxShadow: `0 0 ${28 + glow * 34}px ${props.primaryColor}26`,
        }}>
          <WarningCircle size={36} weight="duotone" color={props.primaryColor} />
          <span>المشكلة تبدأ من هنا</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
