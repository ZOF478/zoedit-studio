import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CheckCircle, Package, Question, UsersThree, XCircle } from "@phosphor-icons/react";
import { StickmanRig } from "../components/StickmanRig";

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

export const Scene15 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const head = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 16, stiffness: 110, mass: 0.9 } });
  const links = spring({ frame: Math.max(0, frame - 24), fps, config: { damping: 22, stiffness: 55, mass: 1 } });
  const verdict = spring({ frame: Math.max(0, frame - 98), fps, config: { damping: 13, stiffness: 125, mass: 0.8 } });
  const walk = interpolate(frame, [40, 170], [0.3, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const walkAway = Math.min(120, Math.max(0, frame - 110) * 0.8);
  const pulse = 1 + Math.sin(frame / 14) * 0.035;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", flexDirection: "row", alignItems: "center",
      justifyContent: "center", backgroundColor: props.bgColor, overflow: "hidden",
      direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 40% 48%, ${props.primaryColor}1b 0%, transparent 62%)` }} />

      <div style={{ flex: 1.25, height: "100%", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ position: "relative", width: "92%", maxWidth: 760, height: 480 }}>
          <svg viewBox="0 0 760 480" preserveAspectRatio="xMidYMid meet" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", direction: "ltr" }}>
            <path d="M380 146 C 320 220 250 270 196 322" fill="none" stroke={props.primaryColor} strokeWidth={4}
              strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - links} />
            <polygon points="0,-11 24,0 0,11" fill={props.primaryColor} opacity={Math.max(0, Math.min(1, (links - 0.7) / 0.3))}
              transform={`translate(196 322) rotate(${Math.atan2(52, -70) * (180 / Math.PI)})`} />
            <path d="M380 146 C 440 220 510 270 564 322" fill="none" stroke={props.mutedColor} strokeWidth={4}
              strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - links} opacity={0.8} />
            <polygon points="0,-11 24,0 0,11" fill={props.mutedColor} opacity={Math.max(0, Math.min(1, (links - 0.7) / 0.3))}
              transform={`translate(564 322) rotate(${Math.atan2(52, 70) * (180 / Math.PI)})`} />
          </svg>

          <div style={{
            position: "absolute", top: 0, left: "50%", transform: `translateX(-50%) scale(${pulse})`,
            width: 360, display: "flex", alignItems: "center", gap: 14, padding: "16px 20px",
            borderRadius: 22, background: props.surfaceColor, border: `2px solid ${props.primaryColor}`,
            boxShadow: `0 0 34px ${props.primaryColor}22`, opacity: head,
          }}>
            <div style={{ width: 52, height: 52, borderRadius: 15, background: props.primaryColor, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Question size={33} weight="fill" color={props.primaryOnColor} />
            </div>
            <div style={{ direction: props.isRtl ? "rtl" : "ltr", textAlign: props.isRtl ? "right" : "left" }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: props.mutedColor }}>السؤال</div>
              <div style={{ fontSize: 29, fontWeight: 900, color: props.textColor }}>من أين يأتي الربح؟</div>
            </div>
          </div>

          <div style={{
            position: "absolute", bottom: 0, left: 0, width: 290, padding: "16px 18px",
            borderRadius: 22, background: props.surfaceColor, border: `2px solid ${props.surfaceBorderColor}`,
            display: "flex", alignItems: "center", gap: 12,
            opacity: links, transform: `translateY(${(1 - links) * 26}px)`,
            direction: props.isRtl ? "rtl" : "ltr",
          }}>
            <div style={{ width: 50, height: 50, borderRadius: 14, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Package size={31} weight="duotone" color={props.primaryColor} />
            </div>
            <div style={{ flex: 1, minWidth: 0, textAlign: props.isRtl ? "right" : "left" }}>
              <div style={{ fontSize: 26, fontWeight: 900, color: props.textColor }}>بيع سلعة</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: props.primaryColor }}>حلال</div>
            </div>
            <CheckCircle size={28} weight="fill" color={props.primaryColor} style={{ opacity: verdict, transform: `scale(${0.6 + verdict * 0.4})` }} />
          </div>

          <div style={{
            position: "absolute", bottom: 0, right: 0, width: 300, padding: "16px 18px",
            borderRadius: 22, background: props.surfaceAltColor,
            border: `2px solid ${verdict > 0.4 ? props.primaryColor : props.surfaceBorderColor}`,
            display: "flex", alignItems: "center", gap: 12,
            opacity: links, transform: `translateY(${(1 - links) * 26}px) scale(${1 + verdict * 0.03})`,
            direction: props.isRtl ? "rtl" : "ltr",
          }}>
            <div style={{ width: 50, height: 50, borderRadius: 14, background: props.surfaceColor, border: `1px solid ${props.surfaceBorderColor}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <UsersThree size={31} weight="duotone" color={props.mutedColor} />
            </div>
            <div style={{ flex: 1, minWidth: 0, textAlign: props.isRtl ? "right" : "left" }}>
              <div style={{ fontSize: 25, fontWeight: 900, color: props.surfaceAltOnColor }}>ضم الناس؟ ابتعد</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: props.mutedColor }}>لا سلعة</div>
            </div>
            <XCircle size={28} weight="fill" color={props.primaryColor} style={{ opacity: verdict, transform: `scale(${0.6 + verdict * 0.4})` }} />
          </div>
        </div>
      </div>

      <div style={{ flex: 0.75, height: "100%", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
        <div style={{
          position: "absolute", bottom: "30%", width: "70%", maxWidth: 320, height: 2,
          background: props.surfaceBorderColor, opacity: 0.7,
        }} />
        <div style={{ transform: `translateX(${-walkAway}px) translateY(${Math.sin(frame / 20) * 2}px)`, opacity: head, position: "relative", zIndex: 2 }}>
          <StickmanRig pose="walk" prop="none" color={props.characterBody} accentColor={props.accentColor}
            progress={walk} size={250} style={{}} />
        </div>
        <div style={{
          position: "absolute", top: "18%", padding: "6px 18px", borderRadius: 999,
          background: props.surfaceColor, border: `1px solid ${props.surfaceBorderColor}`,
          color: props.mutedColor, fontSize: 19, fontWeight: 700, opacity: verdict,
        }}>القرار لك</div>
      </div>
    </AbsoluteFill>
  );
};
