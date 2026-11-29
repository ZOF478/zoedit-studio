import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { ArrowUp, Coins, Package, User, UsersThree, XCircle } from "@phosphor-icons/react";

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
const PEOPLE = [0, 1, 2, 3, 4, 5];
const COINS = [0, 1, 2];

export const Scene3 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const pan = interpolate(frame, [0, 360], [110, -540], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const head = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 110, mass: 0.9 } });
  const sub = spring({ frame: Math.max(0, frame - 26), fps, config: { damping: 18, stiffness: 110, mass: 0.9 } });
  const route = spring({ frame: Math.max(0, frame - 40), fps, config: { damping: 20, stiffness: 65, mass: 1 } });

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
    }}>
      <div style={{
        position: "absolute", inset: 0,
        background: `radial-gradient(ellipse at 70% 40%, ${props.primaryColor}20 0%, transparent 60%),
          radial-gradient(ellipse at 15% 80%, ${props.accentColor}10 0%, transparent 55%)`,
      }} />
      <div style={{
        position: "absolute", top: "6%", left: 0, right: 0, padding: "0 6%",
        display: "flex", flexDirection: "column", alignItems: props.isRtl ? "flex-start" : "flex-end",
        gap: 10, opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: props.primaryColor, fontSize: 22, fontWeight: 800, letterSpacing: 0 }}>
          <span style={{ width: 34, height: 3, borderRadius: 3, background: props.primaryColor }} />
          <span>الآلية الحقيقية</span>
        </div>
        <h2 style={{
          margin: 0, fontSize: "clamp(34px, 4.2vw, 64px)", lineHeight: 1.28, fontWeight: 900,
          color: props.textColor, textAlign: props.isRtl ? "right" : "left", maxWidth: "80%",
          opacity: head, transform: `translateY(${(1 - head) * 34}px)`,
        }}>أموالك لا تأتي من منتج حقيقي</h2>
        <div style={{
          fontSize: "clamp(22px, 2.1vw, 34px)", fontWeight: 700, color: props.primaryColor,
          opacity: sub, transform: `translateY(${(1 - sub) * 24}px)`,
        }}>بل من أشخاص يدخلون بعدك</div>
      </div>

      <div style={{ position: "absolute", top: "31%", height: "41%", left: 0, right: 0, overflow: "hidden" }}>
        <div style={{
          width: 2400, height: "100%", display: "flex", alignItems: "center", gap: 80,
          paddingInline: 160, transform: `translateX(${pan}px)`, direction: "ltr",
        }}>
          <div style={{
            width: 560, height: 396, flexShrink: 0, borderRadius: 32, background: props.surfaceColor,
            border: `2px solid ${props.surfaceBorderColor}`, boxShadow: "0 26px 70px #00000055",
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16,
            direction: props.isRtl ? "rtl" : "ltr", padding: 30,
          }}>
            <div style={{ position: "relative" }}>
              <Package size={112} weight="duotone" color={props.mutedColor} />
              <XCircle size={56} weight="fill" color={props.primaryColor} style={{ position: "absolute", right: -14, bottom: -8 }} />
            </div>
            <div style={{ fontSize: 38, fontWeight: 900, color: props.textColor }}>لا منتج حقيقي</div>
            <div style={{ fontSize: 24, fontWeight: 600, color: props.mutedColor }}>الوعاء فارغ تماماً</div>
          </div>

          <div style={{
            width: 560, height: 396, flexShrink: 0, borderRadius: 32, background: props.surfaceColor,
            border: `2px solid ${props.primaryColor}66`, boxShadow: `0 0 50px ${props.primaryColor}22`,
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12,
            direction: props.isRtl ? "rtl" : "ltr", padding: 26,
          }}>
            <UsersThree size={92} weight="duotone" color={props.primaryColor} />
            <div style={{ fontSize: 34, fontWeight: 900, color: props.textColor }}>من يدخل بعدك يدفع</div>
            <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
              {PEOPLE.map((i) => {
                const p = spring({ frame: Math.max(0, frame - 20 - i * 12), fps, config: { damping: 14, stiffness: 130, mass: 0.8 } });
                return (
                  <div key={i} style={{
                    width: 50, height: 50, borderRadius: 15, background: props.surfaceAltColor,
                    border: `1px solid ${props.surfaceBorderColor}`, display: "flex", alignItems: "center",
                    justifyContent: "center", opacity: p, transform: `translateY(${(1 - p) * 18}px)`,
                  }}>
                    <User size={28} weight="bold" color={i % 2 === 0 ? props.primaryColor : props.surfaceAltOnColor} />
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{
            width: 560, height: 396, flexShrink: 0, borderRadius: 32, background: props.surfaceColor,
            border: `2px solid ${props.surfaceBorderColor}`, boxShadow: "0 26px 70px #00000055",
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8,
            direction: props.isRtl ? "rtl" : "ltr", padding: 24, position: "relative",
          }}>
            <ArrowUp size={34} weight="bold" color={props.primaryColor} style={{ position: "absolute", top: 24, left: 30 }} />
            <svg viewBox="0 0 300 130" preserveAspectRatio="xMidYMid meet" style={{ width: "100%", height: 130, direction: "ltr" }}>
              <path d="M40 112 C 90 112 120 40 238 26" fill="none" stroke={props.primaryColor} strokeWidth={5}
                strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - route} />
              <polygon points="238,26 214,18 220,38" fill={props.primaryColor}
                transform={`rotate(${Math.atan2(26 - 112, 238 - 120) * (180 / Math.PI)} 238 26)`} />
              {COINS.map((i) => {
                const y = 108 - ((frame * 1.9 + i * 38) % 96);
                return <circle key={i} cx={60 + i * 22} cy={y} r={8} fill={props.primaryColor} opacity={0.85} />;
              })}
            </svg>
            <Coins size={58} weight="duotone" color={props.primaryColor} />
            <div style={{ fontSize: 34, fontWeight: 900, color: props.textColor }}>أموالك تصعد</div>
            <div style={{ fontSize: 23, fontWeight: 600, color: props.mutedColor }}>إلى من هو فوقك</div>
          </div>
        </div>
      </div>

      <div style={{
        position: "absolute", bottom: "27%", left: "50%", transform: "translateX(-50%)",
        display: "flex", alignItems: "center", gap: 12, padding: "10px 24px", borderRadius: 999,
        background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`,
        color: props.surfaceAltOnColor, fontSize: 24, fontWeight: 700, opacity: exit, whiteSpace: "nowrap",
      }}>تابع مسار الأموال</div>
    </AbsoluteFill>
  );
};
