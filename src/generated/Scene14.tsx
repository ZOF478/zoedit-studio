import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CheckCircle, Package, UsersThree, XCircle } from "@phosphor-icons/react";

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

export const Scene14 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const head = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 17, stiffness: 110, mass: 0.9 } });
  const question = spring({ frame: Math.max(0, frame - 16), fps, config: { damping: 14, stiffness: 105, mass: 0.9 } });
  const split = spring({ frame: Math.max(0, frame - 40), fps, config: { damping: 22, stiffness: 55, mass: 1 } });
  const good = spring({ frame: Math.max(0, frame - 92), fps, config: { damping: 13, stiffness: 125, mass: 0.8 } });
  const bad = spring({ frame: Math.max(0, frame - 116), fps, config: { damping: 13, stiffness: 125, mass: 0.8 } });
  const float = Math.sin(frame / 30) * 5;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 50% 50%, ${props.primaryColor}1c 0%, transparent 62%)` }} />
      <div style={{
        position: "absolute", top: "6%", left: 0, right: 0, display: "flex", flexDirection: "column",
        alignItems: "center", gap: 8, opacity: head, transform: `translateY(${(1 - head) * 26}px)`,
      }}>
        <div style={{ fontSize: 21, fontWeight: 800, color: props.primaryColor }}>سؤال واحد يفصل بينهما</div>
        <h2 style={{ margin: 0, fontSize: "clamp(32px, 3.8vw, 56px)", fontWeight: 900, color: props.textColor, textAlign: "center", lineHeight: 1.25, padding: "0 44px" }}>
          الفرق كله في سؤال واحد
        </h2>
      </div>

      <div style={{ position: "absolute", top: "22%", height: "52%", left: "50%", transform: "translateX(-50%)", width: "84%", maxWidth: 1500 }}>
        <svg viewBox="0 0 1400 600" preserveAspectRatio="xMidYMid meet" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", direction: "ltr" }}>
          <text x={700} y={470} textAnchor="middle" fill={props.primaryColor} opacity={0.12} fontSize="470" fontWeight="900"
            transform={`rotate(${Math.sin(frame / 50) * 2} 700 400)`}>؟</text>
          <path d="M700 440 C 560 500 430 520 300 548" fill="none" stroke={props.primaryColor} strokeWidth={5}
            strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - split} />
          <path d="M700 440 C 840 500 970 520 1100 548" fill="none" stroke={props.mutedColor} strokeWidth={4}
            strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - split} opacity={0.7} />
          <polygon points="0,-11 24,0 0,11" fill={props.primaryColor} opacity={Math.max(0, Math.min(1, (split - 0.7) / 0.3))}
            transform={`translate(300 548) rotate(${Math.atan2(28, -130) * (180 / Math.PI)})`} />
          <polygon points="0,-11 24,0 0,11" fill={props.mutedColor} opacity={Math.max(0, Math.min(1, (split - 0.7) / 0.3))}
            transform={`translate(1100 548) rotate(${Math.atan2(28, 130) * (180 / Math.PI)})`} />
          <g transform={`translate(700 425) scale(${question})`}>
            <circle r={54} fill={props.surfaceAltColor} stroke={props.primaryColor} strokeWidth={3} />
            <text x={0} y={12} textAnchor="middle" fill={props.primaryColor} fontSize="30" fontWeight="900" direction="rtl">الربح</text>
          </g>
        </svg>

        <div style={{
          position: "absolute", top: "2%", left: "50%", transform: `translateX(-50%) translateY(${float}px)`,
          fontSize: "clamp(30px, 3.6vw, 54px)", fontWeight: 900, color: props.textColor,
          opacity: question, whiteSpace: "nowrap",
        }}>من أين يأتي الربح؟</div>

        <div style={{
          position: "absolute", bottom: 0, left: "2%", display: "flex", alignItems: "center", gap: 12,
          padding: "12px 22px", borderRadius: 20, background: props.surfaceColor,
          border: `2px solid ${props.primaryColor}88`, boxShadow: `0 0 30px ${props.primaryColor}22`,
          opacity: question, transform: `translateY(${(1 - question) * 24}px)`,
        }}>
          <div style={{ width: 48, height: 48, borderRadius: 14, background: props.primaryColor, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Package size={30} weight="duotone" color={props.primaryOnColor} />
          </div>
          <div style={{ direction: props.isRtl ? "rtl" : "ltr" }}>
            <div style={{ fontSize: 25, fontWeight: 900, color: props.textColor }}>بيع سلعة</div>
            <div style={{ fontSize: 17, fontWeight: 600, color: props.mutedColor }}>قيمة حقيقية</div>
          </div>
          <CheckCircle size={30} weight="fill" color={props.primaryColor} style={{ opacity: good, transform: `scale(${0.6 + good * 0.4})` }} />
        </div>

        <div style={{
          position: "absolute", bottom: 0, right: "2%", display: "flex", alignItems: "center", gap: 12,
          padding: "12px 22px", borderRadius: 20, background: props.surfaceColor,
          border: `2px solid ${props.surfaceBorderColor}`,
          opacity: question * (1 - bad * 0.25), transform: `translateY(${(1 - question) * 24}px)`,
        }}>
          <div style={{ width: 48, height: 48, borderRadius: 14, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <UsersThree size={30} weight="duotone" color={props.mutedColor} />
          </div>
          <div style={{ direction: props.isRtl ? "rtl" : "ltr" }}>
            <div style={{ fontSize: 25, fontWeight: 900, color: props.textColor }}>ضم الناس</div>
            <div style={{ fontSize: 17, fontWeight: 600, color: props.mutedColor }}>مال بلا سلعة</div>
          </div>
          <XCircle size={30} weight="fill" color={props.primaryColor} style={{ opacity: bad, transform: `scale(${0.6 + bad * 0.4})` }} />
        </div>
      </div>
    </AbsoluteFill>
  );
};
