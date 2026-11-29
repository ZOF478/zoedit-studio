import { useMemo } from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { area, curveMonotoneX, line } from "d3-shape";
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
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const DATA = LEVELS.map((lvl) => ({ lvl, val: Math.pow(5, lvl) }));
const W = 1000;
const H = 430;
const M = { l: 132, r: 48, t: 40, b: 70 };

export const Scene5 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const card = spring({ frame: Math.max(0, frame), fps, config: { damping: 18, stiffness: 100, mass: 0.95 } });
  const draw = spring({ frame: Math.max(0, frame - 12), fps, config: { damping: 22, stiffness: 55, mass: 1 } });
  const marker = spring({ frame: Math.max(0, frame - 92), fps, config: { damping: 13, stiffness: 120, mass: 0.8 } });
  const glow = 0.55 + Math.sin(frame / 20) * 0.2;

  const geom = useMemo(() => {
    const max = DATA[DATA.length - 1].val;
    const x = scaleLinear().domain([1, 10]).range([M.l, W - M.r]);
    const y = scaleLinear().domain([0, max]).range([H - M.b, M.t]);
    const lineGen = line<{ lvl: number; val: number }>()
      .x((d) => x(d.lvl)).y((d) => y(d.val)).curve(curveMonotoneX);
    const areaGen = area<{ lvl: number; val: number }>()
      .x((d) => x(d.lvl)).y0(H - M.b).y1((d) => y(d.val)).curve(curveMonotoneX);
    return {
      x, y, max,
      path: lineGen(DATA) ?? "",
      area: areaGen(DATA) ?? "",
      ticks: [0, 0.25, 0.5, 0.75, 1].map((f) => f * max),
    };
  }, []);

  const fmt = (v: number) => {
    if (v === 0) return "٠";
    if (v >= 1000000) return ar(`${(v / 1000000).toFixed(1).replace(".", "٫")} مليون`);
    if (v >= 1000) return ar(`${Math.round(v / 1000)} ألف`);
    return ar(`${v}`);
  };
  const endX = geom.x(10);
  const endY = geom.y(geom.max);

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 26}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 50% 45%, ${props.primaryColor}1a 0%, transparent 62%)` }} />
      <div style={{
        width: "82%", maxWidth: 1500, height: "56%", borderRadius: 30, background: props.surfaceColor,
        border: `2px solid ${props.surfaceBorderColor}`, boxShadow: "0 30px 80px #00000055",
        display: "flex", flexDirection: "column", padding: "20px 34px",
        opacity: card, transform: `scale(${0.94 + card * 0.06})`,
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, direction: props.isRtl ? "rtl" : "ltr" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ width: 10, height: 10, borderRadius: 10, background: props.primaryColor, boxShadow: `0 0 16px ${props.primaryColor}` }} />
            <span style={{ fontSize: 24, fontWeight: 800, color: props.mutedColor }}>النمو الأسّي</span>
          </div>
          <div style={{ fontSize: 26, fontWeight: 900, color: props.primaryColor, background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`, borderRadius: 12, padding: "4px 16px", direction: "ltr" }}>٥^ن</div>
        </div>

        <div style={{ flex: 1, minHeight: 0, direction: "ltr" }}>
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" style={{ width: "100%", height: "100%", direction: "ltr" }}>
            <defs>
              <linearGradient id="s5area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={props.primaryColor} stopOpacity="0.3" />
                <stop offset="100%" stopColor={props.primaryColor} stopOpacity="0" />
              </linearGradient>
            </defs>
            {geom.ticks.map((t, i) => {
              const ty = geom.y(t);
              return (
                <g key={i}>
                  <line x1={M.l} y1={ty} x2={W - M.r} y2={ty} stroke={props.surfaceBorderColor} strokeWidth={1} opacity={0.45} />
                  <text x={M.l - 14} y={ty + 7} textAnchor="end" fill={props.mutedColor} fontSize="18">{fmt(t)}</text>
                </g>
              );
            })}
            <line x1={M.l} y1={H - M.b} x2={W - M.r} y2={H - M.b} stroke={props.surfaceBorderColor} strokeWidth={2} />
            <line x1={M.l} y1={M.t} x2={M.l} y2={H - M.b} stroke={props.surfaceBorderColor} strokeWidth={2} />
            <path d={geom.area} fill="url(#s5area)" opacity={draw} />
            <path d={geom.path} fill="none" stroke={props.primaryColor} strokeWidth={5}
              strokeLinecap="round" strokeLinejoin="round"
              pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />
            {[1, 3, 5, 7, 10].map((lvl) => (
              <text key={lvl} x={geom.x(lvl)} y={H - M.b + 30} textAnchor="middle" fill={props.mutedColor} fontSize="18">{ar(`${lvl}`)}</text>
            ))}
            <text x={(M.l + W - M.r) / 2} y={H - 12} textAnchor="middle" fill={props.mutedColor} fontSize="19">المستوى</text>
            <text x={M.l} y={M.t - 14} textAnchor="start" fill={props.mutedColor} fontSize="19">عدد الأشخاص</text>

            <circle cx={endX} cy={endY} r={26} fill={props.primaryColor} opacity={marker * (0.14 + glow * 0.12)} />
            <circle cx={endX} cy={endY} r={7} fill={props.primaryColor} opacity={marker} />
            <g opacity={marker}>
              <rect x={M.l + 24} y={M.t + 6} width={250} height={84} rx={16} fill={props.surfaceAltColor} stroke={props.surfaceBorderColor} />
              <text x={M.l + 44} y={M.t + 40} textAnchor="start" fill={props.mutedColor} fontSize="19">بعد ١٠ مستويات</text>
              <text x={M.l + 44} y={M.t + 74} textAnchor="start" fill={props.primaryColor} fontSize="30" fontWeight="800">{fmt(geom.max)}</text>
            </g>
          </svg>
        </div>
      </div>

      <div style={{
        position: "absolute", top: "7%", left: 0, right: 0, textAlign: "center",
        fontSize: "clamp(30px, 3.4vw, 52px)", fontWeight: 900, color: props.textColor,
        opacity: card, transform: `translateY(${(1 - card) * 24}px)`, padding: "0 48px",
      }}>الرياضيات تكشف النهاية</div>
    </AbsoluteFill>
  );
};
