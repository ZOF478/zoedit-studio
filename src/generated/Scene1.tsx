import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

type Props = {
  primaryColor: string;
  primaryOnColor: string;
  accentColor: string;
  accentOnColor: string;
  accentOnSurfaceColor: string;
  secondaryColor: string;
  secondaryOnColor: string;
  surfaceColor: string;
  surfaceOnColor: string;
  surfaceAltColor: string;
  surfaceAltOnColor: string;
  surfaceBorderColor: string;
  bgColor: string;
  textColor: string;
  mutedColor: string;
  characterBody: string;
  characterFace: string;
  characterAccent: string;
  characterShadow: string;
  isRtl: boolean;
  language: string;
  title?: string;
  text?: string;
  keywords?: string[];
  data?: Record<string, unknown>;
  durationInFrames: number;
  showCharacter?: boolean;
};

export const Scene1 = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 18, mass: 0.7, stiffness: 90 } });
  const progress = interpolate(
    frame,
    [0, Math.max(1, props.durationInFrames - 1)],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const exit = interpolate(
    frame,
    [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const isVertical = height >= width;
  const titleSize = isVertical ? width * 0.105 : width * 0.062;
  const bodySize = isVertical ? width * 0.034 : width * 0.021;
  const drift = interpolate(progress, [0, 1], [0, 1]);
  const title = props.title?.trim() || "Welcome to Zoedit Studio";
  const text =
    props.text?.trim() ||
    "Start with an idea, generate a script, then export a custom-coded video.";
  const chips = (props.keywords?.length ? props.keywords : ["Welcome", "Zoedit Studio", "Create"]).slice(0, 3);
  const align = props.isRtl ? "right" : "left";

  return (
    <AbsoluteFill
      style={{
        width: "100%",
        height: "100%",
        overflow: "hidden",
        backgroundColor: props.bgColor,
        color: props.textColor,
        direction: props.isRtl ? "rtl" : "ltr",
        fontFamily: "'Cairo', 'Noto Sans', 'Noto Sans Arabic', system-ui, sans-serif",
        transformOrigin: "46% 50%"
      }}
    >
      <AbsoluteFill
        style={{
          background: `linear-gradient(135deg, ${props.bgColor} 0%, ${props.surfaceColor} 48%, ${props.primaryColor}24 100%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          width: "72%",
          aspectRatio: "1 / 1",
          borderRadius: "50%",
          left: `${8 + drift * 4}%`,
          top: `${4 - drift * 3}%`,
          background: `radial-gradient(circle, ${props.primaryColor}52 0%, transparent 68%)`,
          filter: "blur(28px)",
          opacity: 0.9,
        }}
      />
      <div
        style={{
          position: "absolute",
          width: "58%",
          aspectRatio: "1 / 1",
          borderRadius: "50%",
          right: `${2 - drift * 4}%`,
          bottom: `${6 + drift * 2}%`,
          background: `radial-gradient(circle, ${props.accentColor}42 0%, transparent 70%)`,
          filter: "blur(34px)",
          opacity: 0.85,
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: `repeating-linear-gradient(0deg, ${props.surfaceBorderColor} 0 1px, transparent 1px 64px), repeating-linear-gradient(90deg, ${props.surfaceBorderColor} 0 1px, transparent 1px 64px)`,
          opacity: 0.18,
          transform: `translateY(${interpolate(progress, [0, 1], [0, -32])}px)`,
          translate: "153px 6.2px"
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: isVertical ? "0 9%" : "0 8%",
          gap: isVertical ? 26 : 18,
          textAlign: align as "left" | "right",
          opacity: enter * exit,
          transform: `translateY(${(1 - enter) * 36}px) scale(${0.97 + enter * 0.03})`,
        }}
      >
        <div
          style={{
            alignSelf: props.isRtl ? "flex-end" : "flex-start",
            padding: `${isVertical ? 10 : 8}px ${isVertical ? 20 : 16}px`,
            borderRadius: 999,
            border: `1px solid ${props.surfaceBorderColor}`,
            background: `${props.primaryColor}20`,
            color: props.primaryColor,
            fontSize: isVertical ? 24 : 16,
            fontWeight: 800,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          Zoedit Studio
        </div>
        <div
          style={{
            maxWidth: "92%",
            fontSize: titleSize,
            fontWeight: 900,
            lineHeight: 1.08,
            letterSpacing: "-0.03em",
            color: props.textColor,
            textShadow: `0 18px 60px ${props.primaryColor}33`,
          }}
        >
          {title}
        </div>
        <div
          style={{
            maxWidth: "78%",
            fontSize: bodySize,
            fontWeight: 600,
            lineHeight: 1.55,
            color: props.mutedColor,
          }}
        >
          {text}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: props.isRtl ? "flex-end" : "flex-start" }}>
          {chips.map((chip, index) => {
            const chipEnter = spring({
              frame: frame - index * 10 - 8,
              fps,
              config: { damping: 18, mass: 0.6, stiffness: 120 },
            });
            return (
              <div
                key={`${chip}-${index}`}
                style={{
                  padding: `${isVertical ? 9 : 7}px ${isVertical ? 18 : 14}px`,
                  borderRadius: 999,
                  border: `1px solid ${props.surfaceBorderColor}`,
                  background: props.surfaceAltColor,
                  color: props.textColor,
                  fontSize: isVertical ? 22 : 15,
                  fontWeight: 700,
                  opacity: chipEnter,
                  transform: `translateY(${(1 - chipEnter) * 16}px)`,
                }}
              >
                {chip}
              </div>
            );
          })}
        </div>
        <div
          style={{
            width: `${Math.round(interpolate(progress, [0, 0.7], [0, 100], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }))}%`,
            maxWidth: "64%",
            height: 6,
            marginTop: isVertical ? 16 : 12,
            borderRadius: 999,
            background: `linear-gradient(90deg, ${props.primaryColor}, ${props.accentColor}, ${props.secondaryColor})`,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};
