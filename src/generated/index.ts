import type { ComponentType } from "react";
import { Scene1 } from "./Scene1";
import { Scene2 } from "./Scene2";

export type GeneratedSceneProps = {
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

export const GENERATED_SCENES: Record<string, ComponentType<GeneratedSceneProps>> = {
  Scene1,
  Scene2,
};
