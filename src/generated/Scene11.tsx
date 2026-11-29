import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Scales } from "@phosphor-icons/react";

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
const COINS = [0, 1, 2, 3, 4, 5];
const FALL = [0, 1, 2, 3, 4, 5];

const Person = ({ x, y, color }: { x: number; y: number; color: string }) => (
  <g fill={color}>
    <circle cx={x} cy={y} r={19} />
    <rect x={x - 16} y={y + 26} width={32} height={54} rx={16} />
  </g>
);

export const Scene11 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const head = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 110, mass: 0.9 } });
  const pan = interpolate(frame, [0, 330], [120, -430], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const route = spring({ frame: Math.max(0, frame - 24), fps, config: { damping: 22, stiffness: 50, mass: 1 } });
  const seal = spring({ frame: Math.max(0, frame - 70), fps, config: { damping: 13, stiffness: 120, mass: 0.85 } });
  const tilt = -7 + Math.sin(frame / 26) * 1.6;
  const pulse = 1 + Math.sin(frame / 14) * 0.03;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 45% 45%, ${props.primaryColor}1e 0%, transparent 62%)` }} />
      <div style={{
        position: "absolute", top: "6%", left: 0, right: 0, padding: "0 6%", display: "flex",
        flexDirection: "column", alignItems: props.isRtl ? "flex-start" : "flex-end", gap: 10,
        opacity: head, transform: `translateY(${(1 - head) * 26}px)`,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: props.primaryColor, fontSize: 21, fontWeight: 800 }}>
          <Scales size={28} weight="duotone" color={props.primaryColor} />
          <span>الحكم الشرعي</span>
        </div>
        <h2 style={{ margin: 0, fontSize: "clamp(34px, 4.4vw, 62px)", fontWeight: 900, color: props.textColor, lineHeight: 1.28, textAlign: props.isRtl ? "right" : "left", maxWidth: "82%" }}>
          أكل أموال الناس بالباطل
        </h2>
      </div>

      <div style={{ position: "absolute", top: "24%", height: "52%", left: 0, right: 0, overflow: "hidden" }}>
        <div style={{ width: 2400, height: "100%", transform: `translateX(${pan}px)`, direction: "ltr" }}>
          <svg viewBox="0 0 2400 900" preserveAspectRatio="xMidYMid meet" style={{ width: 2400, height: "100%", direction: "ltr", overflow: "visible" }}>
            <text x={520} y={250} textAnchor="middle" fill={props.primaryColor} opacity={0.06} fontSize="150" fontWeight="900" direction="rtl">أموال الناس</text>
            <text x={1980} y={250} textAnchor="middle" fill={props.primaryColor} opacity={0.07} fontSize="150" fontWeight="900" direction="rtl">الباطل</text>

            <path d="M540 620 C 780 540 900 500 1030 470 C 1300 400 1500 470 1800 520" fill="none"
              stroke={props.primaryColor} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round"
              pathLength={1} strokeDasharray={1} strokeDashoffset={1 - route} opacity={0.55} />
            <polygon points="1800,520 1758,500 1764,538" fill={props.primaryColor} opacity={route}
              transform="rotate(8 1800 520)" />

            <Person x={300} y={470} color={props.mutedColor} />
            <Person x={420} y={500} color={props.mutedColor} />
            <Person x={540} y={470} color={props.mutedColor} />
            <text x={420} y={690} textAnchor="middle" fill={props.mutedColor} fontSize="28" fontWeight="700" direction="rtl">أموال الناس</text>

            {COINS.map((i) => (
              <g key={i} transform={`translate(${560 + i * 34} ${590 - i * 16})`} opacity={0.9}>
                <circle r={13} fill={props.primaryColor} />
                <circle r={6} fill={props.primaryOnColor} opacity={0.55} />
              </g>
            ))}

            <g transform={`rotate(${tilt} 1200 310)`}>
              <line x1={950} y1={310} x2={1450} y2={310} stroke={props.primaryColor} strokeWidth={12} strokeLinecap="round" />
              <circle cx={1200} cy={310} r={20} fill={props.primaryColor} />
              <line x1={950} y1={310} x2={950} y2={430} stroke={props.surfaceBorderColor} strokeWidth={3} />
              <line x1={1450} y1={310} x2={1450} y2={430} stroke={props.surfaceBorderColor} strokeWidth={3} />
              <path d="M890 430 Q950 500 1010 430 Z" fill={props.surfaceAltColor} stroke={props.primaryColor} strokeWidth={3} />
              <path d="M1390 430 Q1450 500 1510 430 Z" fill={props.surfaceAltColor} stroke={props.surfaceBorderColor} strokeWidth={3} />
              {COINS.map((i) => (
                <circle key={i} cx={918 + (i % 3) * 24} cy={444 - Math.floor(i / 3) * 18} r={11} fill={props.primaryColor} />
              ))}
              <g transform="translate(1450 420)">
                <rect x={-28} y={-22} width={56} height={40} rx={5} fill={props.surfaceColor} stroke={props.surfaceBorderColor} strokeWidth={2} />
                <line x1={-16} y1={-8} x2={16} y2={-8} stroke={props.mutedColor} strokeWidth={2} />
                <line x1={-16} y1={2} x2={10} y2={2} stroke={props.mutedColor} strokeWidth={2} />
              </g>
            </g>
            <line x1={1200} y1={330} x2={1200} y2={720} stroke={props.primaryColor} strokeWidth={10} strokeLinecap="round" />
            <polygon points="1120,720 1280,720 1240,780 1160,780" fill={props.surfaceAltColor} stroke={props.primaryColor} strokeWidth={4} strokeLinejoin="round" />

            {FALL.map((i) => {
              const y = 470 + ((frame * 1.6 + i * 34) % 210);
              return <circle key={i} cx={930 + i * 17 + Math.sin((frame + i * 20) / 14) * 10} cy={y} r={9} fill={props.primaryColor} opacity={0.75} />;
            })}

            <g transform={`translate(1980 520) scale(${seal * pulse})`} opacity={seal}>
              <circle r={152} fill={props.surfaceAltColor} stroke={props.primaryColor} strokeWidth={6} />
              <circle r={130} fill="none" stroke={props.primaryColor} strokeWidth={2} opacity={0.6} />
              <text x={0} y={24} textAnchor="middle" fill={props.primaryColor} fontSize="92" fontWeight="900" direction="rtl">حرام</text>
            </g>
          </svg>
        </div>
      </div>

      <div style={{
        position: "absolute", bottom: "27%", left: "50%", transform: "translateX(-50%)",
        padding: "9px 22px", borderRadius: 999, background: props.surfaceColor,
        border: `1px solid ${props.surfaceBorderColor}`, color: props.mutedColor,
        fontSize: 22, fontWeight: 700, whiteSpace: "nowrap",
      }}>المال يُؤخذ بغير حق</div>
    </AbsoluteFill>
  );
};
