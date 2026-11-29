import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { TrendDown, Trophy } from "@phosphor-icons/react";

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
const LAYERS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const DOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export const Scene8 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const head = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 110, mass: 0.9 } });
  const reveal = spring({ frame: Math.max(0, frame - 130), fps, config: { damping: 16, stiffness: 90, mass: 0.9 } });
  const float = Math.sin(frame / 28) * 8;
  const turn = Math.sin(frame / 70) * 7;
  const winnerPulse = 1 + Math.sin(frame / 12) * 0.06;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 50% 55%, ${props.primaryColor}1c 0%, transparent 60%)` }} />
      <div style={{
        position: "absolute", top: "5%", left: 0, right: 0, display: "flex", flexDirection: "column",
        alignItems: "center", gap: 8, opacity: head, transform: `translateY(${(1 - head) * 26}px)`,
      }}>
        <div style={{ fontSize: 21, fontWeight: 800, color: props.primaryColor }}>المحصلة النهائية</div>
        <h2 style={{ margin: 0, fontSize: "clamp(32px, 3.8vw, 56px)", fontWeight: 900, color: props.textColor, textAlign: "center", lineHeight: 1.25, padding: "0 44px" }}>
          ٩٩ من كل ١٠٠ يخسرون
        </h2>
      </div>

      <div style={{ position: "absolute", top: "26%", height: "44%", left: 0, right: 0, display: "flex", alignItems: "center", justifyContent: "center", perspective: 1100 }}>
        <div style={{
          position: "relative", width: 660, height: 360, transformStyle: "preserve-3d",
          transform: `rotateX(12deg) rotateY(${turn}deg) translateY(${float}px)`,
        }}>
          <div style={{ position: "absolute", left: "50%", top: "82%", width: 560, height: 70, transform: "translateX(-50%)", borderRadius: "50%", background: "#00000055", filter: "blur(18px)", opacity: 0.5 }} />
          {LAYERS.map((l) => {
            const p = spring({ frame: Math.max(0, frame - l * 12), fps, config: { damping: 15, stiffness: 110, mass: 0.85 } });
            const isWinner = l === 9;
            return (
              <div key={l} style={{
                position: "absolute", left: 20, right: 20, top: 38 + l * 17, height: 74,
                display: "flex", alignItems: "center", justifyContent: "center", gap: 13,
                borderRadius: 16,
                background: isWinner ? props.surfaceAltColor : props.surfaceColor,
                border: `2px solid ${isWinner ? props.primaryColor : props.surfaceBorderColor}`,
                boxShadow: isWinner ? `0 0 ${24 + reveal * 26}px ${props.primaryColor}66` : "0 8px 20px #00000044",
                opacity: p * (isWinner ? 1 : 1 - reveal * 0.22),
                transform: `translateY(${(1 - p) * 46}px) translateZ(${l * 11}px)`,
                transformStyle: "preserve-3d",
              }}>
                {DOTS.map((d) => {
                  const hero = isWinner && d === 4;
                  return (
                    <div key={d} style={{
                      width: hero ? 20 + reveal * 8 : 18, height: hero ? 20 + reveal * 8 : 18,
                      borderRadius: "50%",
                      background: hero ? props.primaryColor : props.mutedColor,
                      opacity: hero ? 1 : 0.55,
                      boxShadow: hero ? `0 0 22px ${props.primaryColor}` : "none",
                      transform: hero ? `scale(${winnerPulse})` : "none",
                    }} />
                  );
                })}
                {isWinner ? (
                  <div style={{
                    position: "absolute", right: -24, top: -18, padding: "3px 12px", borderRadius: 999,
                    background: props.primaryColor, color: props.primaryOnColor, fontSize: 18, fontWeight: 900,
                    opacity: reveal, transform: `scale(${0.7 + reveal * 0.3})`,
                  }}>١٪</div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <div style={{
        position: "absolute", bottom: "27%", left: "50%", transform: "translateX(-50%)",
        display: "flex", alignItems: "center", gap: 14, whiteSpace: "nowrap", opacity: 0.6 + reveal * 0.4,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 18px", borderRadius: 999, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, color: props.surfaceAltOnColor, fontSize: 21, fontWeight: 700 }}>
          <TrendDown size={24} weight="bold" color={props.primaryColor} />
          <span>الغالبية تخسر</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 18px", borderRadius: 999, background: props.surfaceAltColor, border: `1px solid ${props.primaryColor}`, color: props.surfaceAltOnColor, fontSize: 21, fontWeight: 700 }}>
          <Trophy size={24} weight="fill" color={props.primaryColor} />
          <span>القمة تربح</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
