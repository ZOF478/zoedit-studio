import type { CSSProperties } from "react";
import {
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export type StickmanRigPose =
  | "lift"
  | "walk"
  | "run"
  | "point"
  | "celebrate"
  | "idle";

export type StickmanRigProp = "barbell" | "none";

export interface StickmanRigProps {
  pose?: StickmanRigPose;
  color?: string;
  accentColor?: string;
  prop?: StickmanRigProp;
  progress?: number;
  size?: number;
  style?: CSSProperties;
  className?: string;
}

type JointAngles = {
  shoulderLeft: number;
  shoulderRight: number;
  elbowLeft: number;
  elbowRight: number;
  hipLeft: number;
  hipRight: number;
  kneeLeft: number;
  kneeRight: number;
  torso: number;
  head: number;
};

const TAU = Math.PI * 2;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const toward = (from: number, to: number, amount: number): number =>
  from + (to - from) * clamp(amount, 0, 1);

const IDLE: JointAngles = {
  shoulderLeft: 9,
  shoulderRight: -9,
  elbowLeft: 7,
  elbowRight: -7,
  hipLeft: 4,
  hipRight: -4,
  kneeLeft: 3,
  kneeRight: 3,
  torso: 0,
  head: 0,
};

const POSES: Record<StickmanRigPose, JointAngles> = {
  idle: IDLE,
  lift: {
    shoulderLeft: 158,
    shoulderRight: -158,
    elbowLeft: -12,
    elbowRight: 12,
    hipLeft: 7,
    hipRight: -7,
    kneeLeft: 4,
    kneeRight: 4,
    torso: -3,
    head: -2,
  },
  walk: {
    shoulderLeft: 18,
    shoulderRight: -18,
    elbowLeft: 14,
    elbowRight: -14,
    hipLeft: 14,
    hipRight: -14,
    kneeLeft: 8,
    kneeRight: 8,
    torso: 2,
    head: 0,
  },
  run: {
    shoulderLeft: 34,
    shoulderRight: -34,
    elbowLeft: 38,
    elbowRight: -38,
    hipLeft: 22,
    hipRight: -22,
    kneeLeft: 18,
    kneeRight: 18,
    torso: 12,
    head: 3,
  },
  point: {
    shoulderLeft: 10,
    shoulderRight: -92,
    elbowLeft: 7,
    elbowRight: -4,
    hipLeft: 4,
    hipRight: -6,
    kneeLeft: 3,
    kneeRight: 3,
    torso: -2,
    head: -6,
  },
  celebrate: {
    shoulderLeft: 142,
    shoulderRight: -142,
    elbowLeft: -38,
    elbowRight: 38,
    hipLeft: 9,
    hipRight: -9,
    kneeLeft: 6,
    kneeRight: 6,
    torso: -5,
    head: -4,
  },
};

export const StickmanRig = ({
  pose = "idle",
  color = "#F8FAFC",
  accentColor = "#FBBF24",
  prop = "none",
  progress,
  size = 320,
  style,
  className,
}: StickmanRigProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const clampedProgress = clamp(progress ?? 1, 0, 1);
  const target = POSES[pose] ?? IDLE;

  const phase = (frame / Math.max(1, fps)) * TAU;
  const walkWave = Math.sin(phase * 1.8);
  const runWave = Math.sin(phase * 2.7);
  const breathe = Math.sin(phase * 0.55);
  const appear = spring({
    frame,
    fps,
    config: { damping: 16, mass: 0.7, stiffness: 110 },
  });

  const armRaise =
    pose === "lift" || pose === "celebrate" || pose === "point"
      ? clampedProgress
      : 1;
  const strideAmount = pose === "walk" || pose === "run" ? 0.35 + clampedProgress * 0.65 : 0;

  let shoulderLeft = toward(IDLE.shoulderLeft, target.shoulderLeft, armRaise);
  let shoulderRight =
    pose === "point"
      ? target.shoulderRight
      : toward(IDLE.shoulderRight, target.shoulderRight, armRaise);
  const elbowLeft = toward(IDLE.elbowLeft, target.elbowLeft, armRaise);
  const elbowRight =
    pose === "point"
      ? target.elbowRight
      : toward(IDLE.elbowRight, target.elbowRight, armRaise);
  let hipLeft = target.hipLeft;
  let hipRight = target.hipRight;
  let kneeLeft = target.kneeLeft;
  let kneeRight = target.kneeRight;

  if (pose === "walk") {
    shoulderLeft += walkWave * 22 * strideAmount;
    shoulderRight -= walkWave * 22 * strideAmount;
    hipLeft -= walkWave * 24 * strideAmount;
    hipRight += walkWave * 24 * strideAmount;
    kneeLeft += Math.max(0, -walkWave) * 30 * strideAmount;
    kneeRight += Math.max(0, walkWave) * 30 * strideAmount;
  } else if (pose === "run") {
    shoulderLeft += runWave * 40 * strideAmount;
    shoulderRight -= runWave * 40 * strideAmount;
    hipLeft -= runWave * 38 * strideAmount;
    hipRight += runWave * 38 * strideAmount;
    kneeLeft += Math.max(0, -runWave) * 58 * strideAmount;
    kneeRight += Math.max(0, runWave) * 58 * strideAmount;
  } else if (pose === "lift") {
    shoulderLeft += breathe * 2;
    shoulderRight -= breathe * 2;
    kneeLeft += Math.abs(breathe) * 1.5;
    kneeRight += Math.abs(breathe) * 1.5;
  } else if (pose === "celebrate") {
    const cheer = Math.abs(Math.sin(phase * 2.2));
    shoulderLeft += cheer * 8;
    shoulderRight -= cheer * 8;
    hipLeft += cheer * 3;
    hipRight -= cheer * 3;
  }

  const torso = target.torso + (pose === "walk" ? breathe * 1.2 : breathe * 0.7);
  const headTilt = target.head + breathe * 1.6;
  const bodyBob =
    pose === "walk"
      ? Math.abs(walkWave) * 4
      : pose === "run"
        ? Math.abs(runWave) * 7
        : pose === "celebrate"
          ? Math.abs(Math.sin(phase * 2.2)) * 5
          : breathe * 1.4;
  const bodyOffsetY = -bodyBob;

  const barbellY =
    prop === "barbell"
      ? pose === "lift"
        ? interpolate(clampedProgress, [0, 1], [168, 54])
        : pose === "celebrate"
          ? interpolate(clampedProgress, [0, 1], [156, 118])
          : 164
      : 0;
  const barWidth = 118;
  const plateRadius = 15;

  return (
    <svg
      viewBox="0 0 200 280"
      width={size}
      height={size * 1.4}
      className={className}
      style={{
        overflow: "visible",
        opacity: interpolate(appear, [0, 1], [0, 1]),
        transform: `translateY(${interpolate(appear, [0, 1], [26, 0])}px) scale(${interpolate(
          appear,
          [0, 1],
          [0.92, 1],
        )})`,
        ...style,
      }}
      role="img"
      aria-label={`Stickman rig (${pose})`}
    >
      <ellipse
        cx="100"
        cy="262"
        rx="48"
        ry="8"
        fill={accentColor}
        opacity={0.18}
      />

      <g transform={`translate(0 ${bodyOffsetY})`}>
        <g
          transform={`translate(100 150) rotate(${torso}) translate(-100 -150)`}
        >
          <line
            x1="100"
            y1="92"
            x2="100"
            y2="152"
            stroke={color}
            strokeWidth="11"
            strokeLinecap="round"
          />
          <circle cx="100" cy="98" r="4.5" fill={accentColor} />

          <g transform={`translate(82 98) rotate(${shoulderLeft})`}>
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="40"
              stroke={color}
              strokeWidth="9"
              strokeLinecap="round"
            />
            <circle cx="0" cy="0" r="5" fill={accentColor} />
            <g transform={`translate(0 40) rotate(${elbowLeft})`}>
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="36"
                stroke={color}
                strokeWidth="8.5"
                strokeLinecap="round"
              />
              <circle cx="0" cy="36" r="4.5" fill={accentColor} />
            </g>
          </g>

          <g transform={`translate(118 98) rotate(${shoulderRight})`}>
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="40"
              stroke={color}
              strokeWidth="9"
              strokeLinecap="round"
            />
            <circle cx="0" cy="0" r="5" fill={accentColor} />
            <g transform={`translate(0 40) rotate(${elbowRight})`}>
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="36"
                stroke={color}
                strokeWidth="8.5"
                strokeLinecap="round"
              />
              <circle cx="0" cy="36" r="4.5" fill={accentColor} />
            </g>
          </g>

          <g transform={`rotate(${headTilt} 100 78)`}>
            <circle cx="100" cy="70" r="19" fill={color} />
            <circle cx="100" cy="70" r="19" fill="none" stroke={accentColor} strokeWidth="2.5" opacity={0.55} />
            <path
              d="M100 52 C104 46 111 46 114 50"
              stroke={accentColor}
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
              opacity={0.85}
            />
          </g>
        </g>

        <g transform={`translate(88 152) rotate(${hipLeft})`}>
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="48"
            stroke={color}
            strokeWidth="10"
            strokeLinecap="round"
          />
          <circle cx="0" cy="0" r="5" fill={accentColor} />
          <g transform={`translate(0 48) rotate(${kneeLeft})`}>
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="48"
              stroke={color}
              strokeWidth="9"
              strokeLinecap="round"
            />
            <circle cx="0" cy="48" r="4.5" fill={accentColor} />
            <line
              x1="0"
              y1="50"
              x2="10"
              y2="54"
              stroke={accentColor}
              strokeWidth="7"
              strokeLinecap="round"
            />
          </g>
        </g>

        <g transform={`translate(112 152) rotate(${hipRight})`}>
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="48"
            stroke={color}
            strokeWidth="10"
            strokeLinecap="round"
          />
          <circle cx="0" cy="0" r="5" fill={accentColor} />
          <g transform={`translate(0 48) rotate(${kneeRight})`}>
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="48"
              stroke={color}
              strokeWidth="9"
              strokeLinecap="round"
            />
            <circle cx="0" cy="48" r="4.5" fill={accentColor} />
            <line
              x1="0"
              y1="50"
              x2="-10"
              y2="54"
              stroke={accentColor}
              strokeWidth="7"
              strokeLinecap="round"
            />
          </g>
        </g>
      </g>

      {prop === "barbell" ? (
        <g transform={`translate(100 ${barbellY})`}>
          <line
            x1={-barWidth / 2}
            y1="0"
            x2={barWidth / 2}
            y2="0"
            stroke={color}
            strokeWidth="6"
            strokeLinecap="round"
          />
          {[-1, 1].map((side) => (
            <g key={side}>
              <circle
                cx={side * (barWidth / 2)}
                cy="0"
                r={plateRadius}
                fill={accentColor}
                stroke={color}
                strokeWidth="2.5"
              />
              <circle
                cx={side * (barWidth / 2 + 11)}
                cy="0"
                r={plateRadius - 5}
                fill={accentColor}
                opacity={0.8}
              />
            </g>
          ))}
          <circle cx="0" cy="0" r="4" fill={color} />
        </g>
      ) : null}
    </svg>
  );
};
