import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Coins, Package, UserPlus, WarningCircle } from "@phosphor-icons/react";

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

export const Scene9 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const head = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 16, stiffness: 110, mass: 0.9 } });
  const bandA = spring({ frame: Math.max(0, frame - 18), fps, config: { damping: 15, stiffness: 105, mass: 0.9 } });
  const bandB = spring({ frame: Math.max(0, frame - 34), fps, config: { damping: 15, stiffness: 105, mass: 0.9 } });
  const stamp = spring({ frame: Math.max(0, frame - 88), fps, config: { damping: 12, stiffness: 140, mass: 0.8 } });
  const drift = Math.sin(frame / 34) * 5;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
    }}>
      <div style={{
        position: "absolute", inset: "-20%",
        background: `repeating-linear-gradient(115deg, transparent 0 90px, ${props.primaryColor}0d 90px 92px)`,
        transform: `translateX(${Math.sin(frame / 60) * 18}px)`,
      }} />
      <div style={{ position: "absolute", width: "65%", height: "75%", right: "-15%", top: "-15%", background: `radial-gradient(circle, ${props.primaryColor}24 0%, transparent 65%)`, filter: "blur(30px)" }} />

      <div style={{
        position: "relative", zIndex: 2, width: "88%", maxWidth: 1320, display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center", gap: 18, opacity: exit, transform: `translateY(${(1 - exit) * 26}px)`,
      }}>
        <div style={{
          display: "flex", alignItems: "center", gap: 10, color: props.primaryColor,
          fontSize: 22, fontWeight: 800, opacity: head, transform: `translateY(${(1 - head) * 20}px)`,
        }}>
          <WarningCircle size={26} weight="duotone" color={props.primaryColor} />
          <span>علامتان لا تخطئهما</span>
        </div>
        <h2 style={{
          margin: 0, fontSize: "clamp(48px, 6vw, 92px)", fontWeight: 900, color: props.textColor,
          lineHeight: 1.15, textAlign: "center", letterSpacing: 0,
          opacity: head, transform: `translateY(${(1 - head) * 34}px)`,
        }}>العلامات واضحة</h2>

        <div style={{
          width: "94%", display: "flex", alignItems: "center", gap: 24, padding: "18px 30px",
          borderRadius: 26, background: props.surfaceColor, border: `2px solid ${props.primaryColor}66`,
          boxShadow: `0 24px 60px #00000055, 0 0 34px ${props.primaryColor}18`,
          opacity: bandA, transform: `translateX(${(1 - bandA) * -110}px) rotate(-2deg) translateY(${drift}px)`,
          direction: props.isRtl ? "rtl" : "ltr",
        }}>
          <div style={{ fontSize: 70, fontWeight: 900, color: props.primaryColor, opacity: 0.35, lineHeight: 1, direction: "ltr" }}>01</div>
          <div style={{ width: 74, height: 74, borderRadius: 22, background: props.primaryColor, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <UserPlus size={44} weight="duotone" color={props.primaryOnColor} />
          </div>
          <div style={{ flex: 1, minWidth: 0, textAlign: props.isRtl ? "right" : "left" }}>
            <div style={{ fontSize: "clamp(30px, 3vw, 44px)", fontWeight: 900, color: props.textColor }}>عمولة على التجنيد</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: props.mutedColor }}>الربح من ضم الناس لا من البيع</div>
          </div>
          <Coins size={48} weight="duotone" color={props.primaryColor} />
        </div>

        <div style={{
          width: "94%", display: "flex", alignItems: "center", gap: 24, padding: "18px 30px",
          borderRadius: 26, background: props.surfaceAltColor, border: `2px solid ${props.surfaceBorderColor}`,
          boxShadow: "0 24px 60px #00000055",
          opacity: bandB, transform: `translateX(${(1 - bandB) * 110}px) rotate(1.5deg) translateY(${-drift}px)`,
          direction: props.isRtl ? "rtl" : "ltr",
        }}>
          <div style={{ fontSize: 70, fontWeight: 900, color: props.surfaceAltOnColor, opacity: 0.3, lineHeight: 1, direction: "ltr" }}>02</div>
          <div style={{ width: 74, height: 74, borderRadius: 22, background: props.surfaceColor, border: `2px solid ${props.primaryColor}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Package size={44} weight="duotone" color={props.primaryColor} />
          </div>
          <div style={{ flex: 1, minWidth: 0, textAlign: props.isRtl ? "right" : "left" }}>
            <div style={{ fontSize: "clamp(30px, 3vw, 44px)", fontWeight: 900, color: props.surfaceAltOnColor }}>شراء إجباري لمخزون</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: props.mutedColor }}>تدفع أولاً قبل أن تبدأ</div>
          </div>
          <WarningCircle size={48} weight="duotone" color={props.primaryColor} />
        </div>

        <div style={{
          display: "flex", alignItems: "center", gap: 10, padding: "9px 26px", borderRadius: 999,
          background: props.surfaceColor, border: `2px solid ${props.primaryColor}`,
          color: props.primaryColor, fontSize: 24, fontWeight: 900,
          opacity: stamp, transform: `scale(${0.8 + stamp * 0.2})`,
          boxShadow: `0 0 30px ${props.primaryColor}33`,
        }}>النموذج مكشوف</div>
      </div>
    </AbsoluteFill>
  );
};
