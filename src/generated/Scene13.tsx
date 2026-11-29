import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CheckCircle, Package } from "@phosphor-icons/react";
import { scaleLinear } from "d3-scale";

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
const BX = 120;
const BW = 800;
const BAR_Y = 74;
const BAR_H = 86;

export const Scene13 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const card = spring({ frame: Math.max(0, frame), fps, config: { damping: 18, stiffness: 100, mass: 0.95 } });
  const grow = spring({ frame: Math.max(0, frame - 16), fps, config: { damping: 22, stiffness: 60, mass: 1 } });
  const product = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 13, stiffness: 120, mass: 0.8 } });
  const check = spring({ frame: Math.max(0, frame - 100), fps, config: { damping: 13, stiffness: 125, mass: 0.8 } });
  const shimmer = (frame % 120) / 120;
  const x = scaleLinear().domain([0, 100]).range([BX, BX + BW]);
  const cost = x(58) - BX;
  const effort = x(82) - x(58);
  const profit = x(100) - x(82);
  const tickVals = [0, 25, 50, 75, 100];
  const legend = [
    { label: "تكلفة السلعة", value: "٥٨", color: props.surfaceAltColor, on: props.surfaceAltOnColor },
    { label: "قيمة الجهد", value: "٢٤", color: props.primaryColor, on: props.primaryOnColor },
    { label: "ربح عادل", value: "١٨", color: props.accentColor, on: props.accentOnColor },
  ];

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 50% 46%, ${props.primaryColor}18 0%, transparent 62%)` }} />
      <div style={{
        position: "absolute", top: "6%", left: 0, right: 0, display: "flex", flexDirection: "column",
        alignItems: "center", gap: 8, opacity: card, transform: `translateY(${(1 - card) * 26}px)`,
      }}>
        <div style={{ fontSize: 21, fontWeight: 800, color: props.primaryColor }}>الطريق الحلال</div>
        <h2 style={{ margin: 0, fontSize: "clamp(34px, 4vw, 58px)", fontWeight: 900, color: props.textColor, textAlign: "center", lineHeight: 1.25, padding: "0 44px" }}>
          بيع سلعة حقيقية
        </h2>
      </div>

      <div style={{
        width: "84%", maxWidth: 1500, height: "50%", borderRadius: 30, background: props.surfaceColor,
        border: `2px solid ${props.surfaceBorderColor}`, boxShadow: "0 30px 80px #00000055",
        display: "flex", flexDirection: "column", padding: "18px 34px", gap: 8,
        opacity: card, transform: `scale(${0.95 + card * 0.05})`,
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", direction: props.isRtl ? "rtl" : "ltr" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 16px", borderRadius: 999, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, color: props.surfaceAltOnColor, fontSize: 19, fontWeight: 700 }}>
            <span style={{ width: 8, height: 8, borderRadius: 8, background: props.primaryColor }} />
            <span>مثال توضيحي</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, opacity: product, transform: `translateY(${(1 - product) * 16}px)` }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: props.primaryColor, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Package size={28} weight="duotone" color={props.primaryOnColor} />
            </div>
            <span style={{ fontSize: 24, fontWeight: 800, color: props.textColor }}>سلعة حقيقية</span>
            <span style={{ fontSize: 22, fontWeight: 900, color: props.primaryColor, padding: "3px 12px", borderRadius: 999, background: `${props.primaryColor}18` }}>١٠٠ ريال</span>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, direction: "ltr" }}>
          <svg viewBox="0 0 1000 260" preserveAspectRatio="xMidYMid meet" style={{ width: "100%", height: "100%", direction: "ltr" }}>
            <defs>
              <clipPath id="s13clip"><rect x={BX} y={BAR_Y - 6} width={BW * grow} height={BAR_H + 12} /></clipPath>
            </defs>
            <rect x={BX} y={BAR_Y} width={BW} height={BAR_H} rx={14} fill={props.surfaceAltColor} opacity={0.55} />
            <g clipPath="url(#s13clip)">
              <rect x={BX} y={BAR_Y} width={cost} height={BAR_H} fill={props.surfaceAltColor} />
              <rect x={BX + cost} y={BAR_Y} width={effort} height={BAR_H} fill={props.primaryColor} />
              <rect x={BX + cost + effort} y={BAR_Y} width={profit} height={BAR_H} fill={props.accentColor} />
              <rect x={BX + BW * shimmer} y={BAR_Y} width={3} height={BAR_H} fill={props.accentColor} opacity={0.35} />
              <text x={BX + cost / 2} y={BAR_Y + 54} textAnchor="middle" fill={props.surfaceAltOnColor} fontSize="22" fontWeight="800">تكلفة ٥٨</text>
              <text x={BX + cost + effort / 2} y={BAR_Y + 54} textAnchor="middle" fill={props.primaryOnColor} fontSize="20" fontWeight="800">جهد ٢٤</text>
              <text x={BX + cost + effort + profit / 2} y={BAR_Y + 54} textAnchor="middle" fill={props.accentOnColor} fontSize="20" fontWeight="800">ربح ١٨</text>
            </g>
            <line x1={BX} y1={BAR_Y + BAR_H + 42} x2={BX + BW} y2={BAR_Y + BAR_H + 42} stroke={props.surfaceBorderColor} strokeWidth={2} />
            {tickVals.map((t) => (
              <g key={t}>
                <line x1={x(t)} y1={BAR_Y + BAR_H + 34} x2={x(t)} y2={BAR_Y + BAR_H + 50} stroke={props.surfaceBorderColor} strokeWidth={2} />
                <text x={x(t)} y={BAR_Y + BAR_H + 76} textAnchor="middle" fill={props.mutedColor} fontSize="18">{ar(`${t}`)}</text>
              </g>
            ))}
            <text x={BX + BW / 2} y={BAR_Y + BAR_H + 106} textAnchor="middle" fill={props.mutedColor} fontSize="18">السعر بالريال</text>
            <g opacity={check} transform={`translate(${BX + BW - 10} ${BAR_Y - 40}) scale(${0.8 + check * 0.2})`}>
              <circle r={24} fill={props.surfaceAltColor} stroke={props.primaryColor} strokeWidth={2} />
              <path d="M-9 0 L-3 7 L10 -8" fill="none" stroke={props.primaryColor} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
            </g>
          </svg>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 22, direction: props.isRtl ? "rtl" : "ltr", flexWrap: "wrap" }}>
          {legend.map((l, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 12px", borderRadius: 999, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, color: props.surfaceAltOnColor, fontSize: 18, fontWeight: 700 }}>
              <span style={{ width: 13, height: 13, borderRadius: 4, background: l.color, border: `1px solid ${l.on}55` }} />
              <span>{l.label}</span>
              <span style={{ color: l.color === props.accentColor ? props.accentColor : props.primaryColor }}>{l.value}</span>
            </div>
          ))}
        </div>
      </div>

      <div style={{
        position: "absolute", bottom: "27%", left: "50%", transform: "translateX(-50%)",
        display: "flex", alignItems: "center", gap: 10, padding: "9px 24px", borderRadius: 999,
        background: props.surfaceAltColor, border: `1px solid ${props.primaryColor}55`,
        color: props.surfaceAltOnColor, fontSize: 22, fontWeight: 700, whiteSpace: "nowrap",
        opacity: 0.65 + check * 0.35,
      }}>
        <CheckCircle size={24} weight="fill" color={props.primaryColor} />
        <span>ربح مقابل جهد</span>
      </div>
    </AbsoluteFill>
  );
};
