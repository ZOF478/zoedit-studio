import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { UsersThree } from "@phosphor-icons/react";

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
const ar = (s: string) => s.replace(/[0-9]/g, (d) => AR[Number(d)]).replace(".", "٫");
const CX = 450;
const CY = 300;
const rad = (a: number) => (a * Math.PI) / 180;
const MAINS = [-90, -18, 54, 126, 198].map((a) => ({
  x: CX + Math.cos(rad(a)) * 162, y: CY + Math.sin(rad(a)) * 162, a,
}));
const LEAVES = MAINS.flatMap((m, mi) =>
  [-24, 0, 24].map((off) => ({
    x: m.x + Math.cos(rad(m.a + off)) * 76,
    y: m.y + Math.sin(rad(m.a + off)) * 76,
    mi,
  }))
);
const fmt = (v: number) => {
  if (v >= 1000000000) return ar(`${(v / 1000000000).toFixed(1)} مليار`);
  if (v >= 1000000) return ar(`${(v / 1000000).toFixed(1)} مليون`);
  if (v >= 1000) return ar(`${Math.round(v / 1000)} ألف`);
  return ar(`${v}`);
};

export const Scene6 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );
  const head = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 110, mass: 0.9 } });
  const levelFloat = interpolate(frame, [30, 220], [1, 10], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const level = Math.max(1, Math.min(10, Math.round(levelFloat)));
  const final = spring({ frame: Math.max(0, frame - 214), fps, config: { damping: 14, stiffness: 110, mass: 0.8 } });
  const ring = 1 + Math.sin(frame / 22) * 0.025;
  const treeTilt = Math.sin(frame / 44) * 1.6;

  return (
    <AbsoluteFill style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr", fontFamily: FONT,
      opacity: exit, transform: `translateY(${(1 - exit) * 24}px)`,
    }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse at 50% 52%, ${props.primaryColor}1e 0%, transparent 62%)` }} />
      <div style={{
        position: "absolute", top: "5%", left: 0, right: 0, display: "flex", flexDirection: "column",
        alignItems: "center", gap: 8, opacity: head, transform: `translateY(${(1 - head) * 28}px)`,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: props.primaryColor, fontSize: 21, fontWeight: 800 }}>
          <span style={{ width: 28, height: 3, borderRadius: 3, background: props.primaryColor }} />
          <span>سلسلة لا تتوقف</span>
          <span style={{ width: 28, height: 3, borderRadius: 3, background: props.primaryColor }} />
        </div>
        <h2 style={{ margin: 0, fontSize: "clamp(32px, 3.8vw, 56px)", fontWeight: 900, color: props.textColor, lineHeight: 1.25, padding: "0 40px", textAlign: "center" }}>
          كل شخص يجلب خمسة
        </h2>
        <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "6px 20px", borderRadius: 999, background: props.surfaceColor, border: `2px solid ${final > 0.4 ? props.primaryColor : props.surfaceBorderColor}` }}>
          <span style={{ fontSize: 19, fontWeight: 700, color: props.mutedColor }}>المستوى {ar(`${level}`)}</span>
          <span style={{ width: 1, height: 22, background: props.surfaceBorderColor }} />
          <span style={{ fontSize: 27, fontWeight: 900, color: props.primaryColor }}>{fmt(Math.pow(5, level))}</span>
        </div>
      </div>

      <div style={{
        position: "absolute", top: "25%", left: "50%", width: "56%", height: "46%",
        transform: `translateX(-50%) rotate(${treeTilt}deg)`, transformOrigin: "50% 50%",
      }}>
        <svg viewBox="0 0 900 600" preserveAspectRatio="xMidYMid meet" style={{ width: "100%", height: "100%", direction: "ltr", overflow: "visible" }}>
          <circle cx={CX} cy={CY} r={250 * ring} fill="none" stroke={props.primaryColor} strokeWidth={1} opacity={0.08} />
          <circle cx={CX} cy={CY} r={190 * ring} fill="none" stroke={props.primaryColor} strokeWidth={1} opacity={0.1} />
          {MAINS.map((m, mi) => {
            const p = spring({ frame: Math.max(0, frame - 8 - mi * 12), fps, config: { damping: 20, stiffness: 70, mass: 1 } });
            return (
              <path key={mi} d={`M${CX} ${CY} L${m.x} ${m.y}`} fill="none" stroke={props.primaryColor} strokeWidth={3.5}
                strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} opacity={0.8} />
            );
          })}
          {LEAVES.map((l, li) => {
            const m = MAINS[l.mi];
            const p = spring({ frame: Math.max(0, frame - 48 - li * 12), fps, config: { damping: 20, stiffness: 70, mass: 1 } });
            return (
              <path key={li} d={`M${m.x} ${m.y} L${l.x} ${l.y}`} fill="none" stroke={props.mutedColor} strokeWidth={2}
                strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} opacity={0.55} />
            );
          })}
          {MAINS.map((m, mi) => {
            const p = spring({ frame: Math.max(0, frame - mi * 12), fps, config: { damping: 13, stiffness: 120, mass: 0.8 } });
            return <circle key={mi} cx={m.x} cy={m.y} r={17 * p * (1 + final * 0.12)} fill={props.primaryColor} opacity={0.95} />;
          })}
          {LEAVES.map((l, li) => {
            const p = spring({ frame: Math.max(0, frame - 40 - li * 12), fps, config: { damping: 14, stiffness: 120, mass: 0.8 } });
            return <circle key={li} cx={l.x} cy={l.y} r={9 * p} fill={props.surfaceAltOnColor} opacity={0.7} />;
          })}
          <circle cx={CX} cy={CY} r={30 + final * 4} fill={props.primaryColor} />
          <circle cx={CX} cy={CY} r={48 + final * 6} fill="none" stroke={props.primaryColor} strokeWidth={2} opacity={0.35 + final * 0.35} />
        </svg>
        <div style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)", display: "flex", alignItems: "center", justifyContent: "center", width: 64, height: 64 }}>
          <UsersThree size={38} weight="fill" color={props.primaryOnColor} />
        </div>
      </div>

      <div style={{
        position: "absolute", bottom: "27%", left: "50%", transform: "translateX(-50%)",
        display: "flex", alignItems: "center", gap: 10, padding: "9px 22px", borderRadius: 999,
        background: props.surfaceAltColor, border: `1px solid ${props.surfaceBorderColor}`,
        color: props.surfaceAltOnColor, fontSize: 22, fontWeight: 700, whiteSpace: "nowrap",
      }}>العدد يتضاعف بلا سلعة</div>
    </AbsoluteFill>
  );
};
