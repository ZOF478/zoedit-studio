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
const AR = "٠١٢٣٤٥٦٧٨٩";
const ar = (s: string) => s.replace(/[0-9]/g, (d) => AR[Number(d)]);
const STEPS = [
  { x: 140, count: 1000, h: 232 },
  { x: 350, count: 200, h: 184 },
  { x: 560, count: 40, h: 136 },
  { x: 770, count: 8, h: 88 },
  { x: 980, count: 0, h: 18 },
];

export const Scene7 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const head = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 110, mass: 0.9 } });
  const lineDraw = spring({ frame: Math.max(0, frame - 10), fps, config: { damping: 22, stiffness: 55, mass: 1 } });
  const collapse = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 90), Math.max(1, props.durationInFrames - 30)],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const warnPulse = 1 + Math.sin(frame / 14) * 0.05;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 65% 45%, ${props.primaryColor}18 0%, transparent 60%)` }} />
      <div style={{
        position: "absolute", top: "6%", left: 0, right: 0, display: "flex", flexDirection: "column",
        alignItems: "center", gap: 8, opacity: head, transform: `translateY(${(1 - head) * 26}px)`,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: props.primaryColor, fontSize: 21, fontWeight: 800 }}>
          <span style={{ width: 30, height: 3, borderRadius: 3, background: props.primaryColor }} />
          <span>نهاية السلسلة</span>
          <span style={{ width: 30, height: 3, borderRadius: 3, background: props.primaryColor }} />
        </div>
        <h2 style={{ margin: 0, fontSize: "clamp(30px, 3.6vw, 52px)", fontWeight: 900, color: props.textColor, textAlign: "center", lineHeight: 1.25, padding: "0 44px" }}>
          آخر الطبقات لا تجد من يدفع
        </h2>
      </div>

      <div style={{
        width: "86%", maxWidth: 1600, height: "51%", marginTop: "5%", borderRadius: 30,
        background: props.surfaceColor, border: `2px solid ${props.surfaceBorderColor}`,
        boxShadow: "0 30px 80px #00000050", display: "flex", flexDirection: "column", padding: "18px 30px 12px",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", direction: props.isRtl ? "rtl" : "ltr", padding: "0 8px" }}>
          <span style={{ fontSize: 23, fontWeight: 800, color: props.textColor }}>تسلسل الطبقات</span>
          <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 19, fontWeight: 700, color: props.mutedColor }}>
            <WarningCircle size={22} weight="duotone" color={props.primaryColor} />
            عدد القادرين على الدفع
          </span>
        </div>
        <div style={{ flex: 1, minHeight: 0, direction: "ltr" }}>
          <svg viewBox="0 0 1200 430" preserveAspectRatio="xMidYMid meet" style={{ width: "100%", height: "100%", direction: "ltr", overflow: "visible" }}>
            <path d="M80 340 L1060 340" fill="none" stroke={props.surfaceBorderColor} strokeWidth={4}
              strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - lineDraw} />
            {STEPS.map((s, i) => {
              const p = spring({ frame: Math.max(0, frame - i * 12 - 12), fps, config: { damping: 14, stiffness: 110, mass: 0.85 } });
              const h = s.h * p;
              const top = 340 - h;
              const last = i === STEPS.length - 1;
              return (
                <g key={i}>
                  <rect x={s.x - 38} y={top} width={76} height={h} rx={14}
                    fill={props.surfaceAltColor} stroke={last ? props.primaryColor : props.surfaceBorderColor} strokeWidth={2} opacity={0.95} />
                  <circle cx={s.x} cy={top} r={last ? 19 * warnPulse : 16} fill={last ? props.primaryColor : props.surfaceColor}
                    stroke={props.primaryColor} strokeWidth={3} opacity={p} />
                  {last ? (
                    <g stroke={props.primaryOnColor} strokeWidth={4} strokeLinecap="round" opacity={p}>
                      <line x1={s.x - 7} y1={top - 7} x2={s.x + 7} y2={top + 7} />
                      <line x1={s.x + 7} y1={top - 7} x2={s.x - 7} y2={top + 7} />
                    </g>
                  ) : (
                    <text x={s.x} y={top - 30} textAnchor="middle" fill={props.primaryColor} fontSize="26" fontWeight="800" opacity={p}>{ar(`${s.count}`)}</text>
                  )}
                  <text x={s.x} y={376} textAnchor="middle" fill={props.mutedColor} fontSize="19">مستوى {ar(`${i + 1}`)}</text>
                </g>
              );
            })}
            <g transform={`rotate(${collapse * 26} 1120 300) translate(0 ${collapse * 20})`} opacity={0.9}>
              <polygon points="1120,172 1068,300 1172,300" fill={props.surfaceAltColor} stroke={collapse > 0.3 ? props.primaryColor : props.surfaceBorderColor} strokeWidth={4} strokeLinejoin="round" />
              <path d="M1120 172 L1112 214 L1128 244 L1116 274" fill="none" stroke={props.primaryColor} strokeWidth={3} strokeLinecap="round" opacity={collapse} />
            </g>
            <text x={1120} y={124} textAnchor="middle" fill={props.primaryColor} fontSize="24" fontWeight="800" opacity={collapse}>ينهار الهرم</text>
          </svg>
        </div>
      </div>
    </AbsoluteFill>
  );
};
