import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { ArrowUp, Coins, Crown, HandCoins, User } from "@phosphor-icons/react";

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
const AR = "٠١٢٣٤٥٦٧٨٩";
const ar = (n: number) => String(n).replace(/[0-9]/g, (d) => AR[Number(d)]);
const TIERS = [
  { title: "القمة تأخذ نصيباً", note: "الحصة الأكبر", coins: "٨", top: true },
  { title: "من فوقك يأخذ", note: "نصيب تلقائي", coins: "٥", top: false },
  { title: "أنت تدفع", note: "دخول جديد", coins: "٢", top: false },
  { title: "كل جديد يدفع", note: "بلا منتج", coins: "١", top: false },
];
const DOTS = [0, 1, 2, 3, 4];

export const Scene4 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const head = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 110, mass: 0.9 } });
  const beam = spring({ frame: Math.max(0, frame - 18), fps, config: { damping: 20, stiffness: 60, mass: 1 } });
  const topCoins = Math.round(interpolate(frame, [80, 150], [5, 8], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const pulse = 1 + Math.sin(frame / 16) * 0.035;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{
        position: "absolute", inset: 0,
        background: `radial-gradient(ellipse at 50% 40%, ${props.primaryColor}18 0%, transparent 58%)`,
      }} />
      <div style={{
        position: "absolute", top: "6%", left: 0, right: 0, display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center", gap: 12,
        opacity: head, transform: `translateY(${(1 - head) * 30}px)`,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 20px", borderRadius: 999, background: props.surfaceColor, border: `1px solid ${props.surfaceBorderColor}`, color: props.mutedColor, fontSize: 22, fontWeight: 700 }}>
          <HandCoins size={28} weight="duotone" color={props.primaryColor} />
          <span>تدفق المال</span>
        </div>
        <h2 style={{ margin: 0, fontSize: "clamp(38px, 4.4vw, 64px)", fontWeight: 900, color: props.textColor, textAlign: "center", lineHeight: 1.25, padding: "0 48px" }}>
          كل من يدخل يدفع
        </h2>
      </div>

      <div style={{ position: "absolute", top: "28%", height: "45%", left: 0, right: 0 }}>
        <svg viewBox="0 0 70 520" preserveAspectRatio="xMidYMid meet"
          style={{ position: "absolute", left: "9%", top: 0, width: 78, height: "100%", direction: "ltr" }}>
          <path d="M35 500 C 35 410 18 340 35 250 C 52 160 35 100 35 24" fill="none"
            stroke={props.primaryColor} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round"
            pathLength={1} strokeDasharray={1} strokeDashoffset={1 - beam} opacity={0.8} />
          <polygon points="35,24 23,46 47,46" fill={props.primaryColor} opacity={beam} />
          {DOTS.map((i) => {
            const y = 498 - ((frame * 2.1 + i * 96) % 452);
            return <circle key={i} cx={35 + Math.sin((frame + i * 30) / 18) * 9} cy={y} r={7}
              fill={props.primaryColor} opacity={0.8} />;
          })}
        </svg>
        <div style={{ position: "absolute", left: "7.4%", top: 0, width: 84, height: 84, borderRadius: 24, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${pulse})` }}>
          <ArrowUp size={38} weight="bold" color={props.primaryColor} />
        </div>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, height: "100%" }}>
          {TIERS.map((tier, i) => {
            const p = spring({ frame: Math.max(0, frame - i * 12), fps, config: { damping: 15, stiffness: 120, mass: 0.85 } });
            const isTop = tier.top;
            return (
              <div key={i} style={{
                width: "62%", maxWidth: 800, minHeight: 74, display: "flex", alignItems: "center", gap: 16,
                padding: "10px 20px", borderRadius: 22,
                background: isTop ? props.surfaceAltColor : props.surfaceColor,
                border: `2px solid ${isTop ? props.primaryColor : props.surfaceBorderColor}`,
                boxShadow: isTop ? `0 0 34px ${props.primaryColor}33` : "0 10px 30px #00000033",
                opacity: p, transform: `translateX(${(1 - p) * (props.isRtl ? 60 : -60)}px) scale(${isTop ? pulse : 1})`,
                direction: props.isRtl ? "rtl" : "ltr",
              }}>
                <div style={{
                  width: 50, height: 50, borderRadius: 15, flexShrink: 0,
                  background: isTop ? props.primaryColor : props.surfaceAltColor,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  border: `1px solid ${isTop ? props.primaryColor : props.surfaceBorderColor}`,
                }}>
                  {isTop ? <Crown size={30} weight="fill" color={props.primaryOnColor} />
                    : <User size={28} weight="bold" color={props.surfaceAltOnColor} />}
                </div>
                <div style={{ flex: 1, minWidth: 0, textAlign: props.isRtl ? "right" : "left" }}>
                  <div style={{ fontSize: 28, fontWeight: 900, color: isTop ? props.surfaceAltOnColor : props.textColor }}>{tier.title}</div>
                  <div style={{ fontSize: 19, fontWeight: 600, color: isTop ? props.primaryColor : props.mutedColor }}>{tier.note}</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 14px", borderRadius: 999, background: isTop ? `${props.primaryColor}22` : props.surfaceAltColor, color: isTop ? props.primaryColor : props.surfaceAltOnColor, fontSize: 21, fontWeight: 800 }}>
                  <Coins size={20} weight="fill" color={isTop ? props.primaryColor : props.mutedColor} />
                  <span>{isTop ? ar(topCoins) : tier.coins}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{
        position: "absolute", bottom: "27%", left: "50%", transform: "translateX(-50%)",
        padding: "9px 22px", borderRadius: 999, background: props.surfaceColor,
        border: `1px solid ${props.surfaceBorderColor}`, color: props.mutedColor,
        fontSize: 22, fontWeight: 700, whiteSpace: "nowrap",
      }}>كل طبقة تأخذ من التي تحتها</div>
    </AbsoluteFill>
  );
};
