import { colord, extend } from "colord";
import a11yPlugin from "colord/plugins/a11y";
import mixPlugin from "colord/plugins/mix";

extend([a11yPlugin, mixPlugin]);

export type WcagPalette = {
  isDark: boolean;
  nightMood: boolean;
  bgColor: string;
  backgroundAlt: string;
  neutralSurface: string;
  surfaceCardBg: string;
  surfaceAlt: string;
  surfaceBorder: string;
  surfaceOn: string;
  surfaceAltOn: string;
  primaryColor: string;
  primaryOn: string;
  primaryOnSurface: string;
  secondaryColor: string;
  secondaryOn: string;
  safeAccent: string;
  accentOn: string;
  accentOnSurface: string;
  primaryText: string;
  headlineText: string;
  secondaryText: string;
  mutedText: string;
  captionBg: string;
  captionText: string;
  captionHighlight: string;
  captionHighlightText: string;
  glow: string;
  accentSoft: string;
  contrast: {
    headlineOnBg: number;
    accentOnBg: number;
    accentOnSurface: number;
    secondaryOnSurface: number;
    surfaceOnSurface: number;
    surfaceAltOnSurface: number;
    borderOnSurface: number;
    onAccent: number;
    onPrimary: number;
  };
  cssVariables: Record<string, string>;
  promptBlock: string;
};

export type WcagPaletteInput = {
  bgColor?: string;
  primaryColor?: string;
  accentColor?: string;
  secondaryColor?: string;
  textColor?: string;
  moodText?: string;
  surfaceColor?: string;
};

const NIGHT_MOOD =
  /(ليلاً|ليل|ليلة|ظلام|مظلم|غرفة مظلمة|غرفة معتمة|منتصف الليل|night|dark|midnight|dim|noir)/i;

const TEXT_MIN = 4.5;
const UI_MIN = 3;
const LIGHT_ON = "#FFFFFF";
const DARK_ON = "#0B0F17";

export const isNightMoodText = (text: string): boolean => NIGHT_MOOD.test(text);

const safeColor = (value: string | undefined, fallback: string): string => {
  if (!value) return fallback;
  const parsed = colord(value);
  return parsed.isValid() ? parsed.toHex() : fallback;
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const contrast = (foreground: string, background: string): number => {
  const ratio = colord(foreground).contrast(background);
  return Number.isFinite(ratio) ? ratio : 0;
};

const relativeLuminance = (value: string): number => {
  const { r, g, b } = colord(value).toRgb();
  const channel = (input: number): number => {
    const normalized = input / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

const isDarkColor = (value: string): boolean => relativeLuminance(value) < 0.42;

const hueDistance = (a: string, b: string): number => {
  const first = colord(a).toHsl().h;
  const second = colord(b).toHsl().h;
  const delta = Math.abs(first - second);
  return Math.min(delta, 360 - delta);
};

const isNearSameHue = (foreground: string, background: string): boolean => {
  const fg = colord(foreground).toHsl();
  const bg = colord(background).toHsl();
  if (fg.s < 18 || bg.s < 18) return false;
  return hueDistance(foreground, background) < 24;
};

const passesAll = (
  foreground: string,
  backgrounds: string[],
  minimum: number,
): boolean =>
  backgrounds.every((background) => contrast(foreground, background) >= minimum);

const pickNeutral = (backgrounds: string[], minimum: number): string => {
  const candidates = [LIGHT_ON, DARK_ON];
  let best = candidates[0];
  let bestScore = -1;
  for (const candidate of candidates) {
    const score =
      backgrounds.length === 0
        ? contrast(candidate, DARK_ON)
        : Math.min(
            ...backgrounds.map((background) => contrast(candidate, background)),
          );
    if (score >= minimum) return candidate;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
};

const ensureContrast = (
  foreground: string,
  backgrounds: string[],
  minimum: number,
  fallback: string,
): string => {
  if (backgrounds.length === 0) return foreground;
  if (passesAll(foreground, backgrounds, minimum)) return foreground;

  const reference = colord(backgrounds[0]);
  const lighten = reference.isDark();
  let candidate = colord(foreground);

  for (let step = 0; step < 50; step += 1) {
    candidate = lighten ? candidate.lighten(0.03) : candidate.darken(0.03);
    if (passesAll(candidate.toHex(), backgrounds, minimum)) {
      return candidate.toHex();
    }
  }

  if (passesAll(fallback, backgrounds, minimum)) return fallback;
  return pickNeutral(backgrounds, minimum);
};

const resolveOnColor = (fill: string, minimum = TEXT_MIN): string =>
  pickNeutral([fill], minimum);

const resolveOnSurfaceTint = (
  seed: string,
  surface: string,
  fallback: string,
): string => {
  if (isNearSameHue(seed, surface)) return fallback;
  return ensureContrast(seed, [surface], TEXT_MIN, fallback);
};

const ensureSurfaceStep = (
  candidate: string,
  base: string,
  lighten: boolean,
  minimum: number,
): string => {
  let current = colord(candidate);
  for (let step = 0; step < 60; step += 1) {
    const hex = current.toHex();
    if (contrast(hex, base) >= minimum) return hex;
    current = lighten ? current.lighten(0.02) : current.darken(0.02);
  }
  return current.toHex();
};

const mix = (a: string, b: string, amount: number): string =>
  colord(a).mix(b, clamp01(amount)).toHex();

const rgba = (hex: string, alpha: number): string =>
  colord(hex).alpha(clamp01(alpha)).toRgbString();

const buildPromptBlock = (
  palette: Omit<WcagPalette, "promptBlock" | "cssVariables">,
): string => {
  const vars = Object.entries({
    "--zoedit-bg": palette.bgColor,
    "--zoedit-bg-alt": palette.backgroundAlt,
    "--zoedit-neutral": palette.neutralSurface,
    "--zoedit-card-bg": palette.surfaceCardBg,
    "--zoedit-card-alt": palette.surfaceAlt,
    "--zoedit-card-border": palette.surfaceBorder,
    "--zoedit-surface-on": palette.surfaceOn,
    "--zoedit-surface-alt-on": palette.surfaceAltOn,
    "--zoedit-primary": palette.primaryColor,
    "--zoedit-primary-on": palette.primaryOn,
    "--zoedit-primary-on-surface": palette.primaryOnSurface,
    "--zoedit-secondary": palette.secondaryColor,
    "--zoedit-secondary-on": palette.secondaryOn,
    "--zoedit-text": palette.primaryText,
    "--zoedit-headline": palette.headlineText,
    "--zoedit-text-muted": palette.secondaryText,
    "--zoedit-accent": palette.safeAccent,
    "--zoedit-accent-on": palette.accentOn,
    "--zoedit-accent-on-surface": palette.accentOnSurface,
    "--zoedit-accent-soft": palette.accentSoft,
    "--zoedit-caption-bg": palette.captionBg,
    "--zoedit-caption-text": palette.captionText,
  })
    .map(([key, value]) => `${key}: ${value};`)
    .join("\n");

  return [
    "ADAPTIVE BRAND + WCAG HARMONY CONTRACT (mandatory):",
    "Use these exact CSS variables for every surface, text, icon, border and chart stroke:",
    vars,
    `Brand anchors: background ${palette.bgColor}, primary ${palette.primaryColor}, accent ${palette.safeAccent}. Keep them clearly recognizable, but derive tonal shades, translucent surfaces and neutral complements instead of filling large areas with raw saturated brand color.`,
    "Visual hierarchy is 60/30/10: about 60% background/depth tones (--zoedit-bg, --zoedit-bg-alt), about 30% derived card/surface tones (--zoedit-card-bg, --zoedit-card-alt, --zoedit-card-border), and only about 10% vivid primary/accent highlights.",
    `Background is ${palette.isDark ? "DARK" : "LIGHT"}. Headline contrast must stay >= 7:1 against --zoedit-bg. Body and secondary text must stay >= 4.5:1 against their immediate card/surface fill.`,
    "Never place a foreground on a fill without switching to the matching on-color: on primary -> --zoedit-primary-on; on accent -> --zoedit-accent-on; on a card/surface -> --zoedit-surface-on or --zoedit-text; accent-colored label on a card -> --zoedit-accent-on-surface.",
    `Minimum WCAG contrast is non-negotiable: text 4.5:1; icons, borders, chart strokes, dividers and inner shapes 3:1 against the immediate parent fill. Never allow low-contrast or near-same-hue pairings (for example blue text/icons on a blue #00A6F4 card). Current surface text ${palette.contrast.surfaceOnSurface.toFixed(2)}:1, border ${palette.contrast.borderOnSurface.toFixed(2)}:1, on-accent ${palette.contrast.onAccent.toFixed(2)}:1.`,
    "Solid or >= 0.88 opacity card fills only; never transparent cards that let the stage show through. Use --zoedit-card-border for a 1-2px edge and a soft shadow so cards separate from the background.",
    palette.nightMood
      ? "Night/dark mood is explicitly requested: keep a rich deep dark base and use light neutral text; never place faint blue/grey text on dark cards."
      : "Keep cards clearly separated from the background using the derived card fill and border tokens.",
    "Mobile typography at 1080x1920: headline 54px-68px bold (lineHeight 1.2); card body/comparison/axis labels 30px-36px semibold. Never use text below 26px.",
    "Reserve the bottom 20% (about 380px at 1920px height) as a strict safe zone for AnimatedCaption and TikTok/Reels UI. Never place cards, characters, or controls there.",
  ].join("\n");
};

export const resolveWcagPalette = (
  input: WcagPaletteInput = {},
): WcagPalette => {
  const bgColor = safeColor(input.bgColor, "#0B0F17");
  const accentSeed = safeColor(input.accentColor, "#E77B40");
  const primarySeed = safeColor(input.primaryColor, accentSeed);
  const secondarySeed = safeColor(input.secondaryColor, primarySeed);
  const tintSeed = input.surfaceColor
    ? safeColor(input.surfaceColor, secondarySeed)
    : secondarySeed;
  const moodText = input.moodText ?? "";
  const nightMood = NIGHT_MOOD.test(moodText);

  const isDark = isDarkColor(bgColor);
  const depthDirection = isDark;

  const neutralBase = isDark
    ? mix(bgColor, LIGHT_ON, 0.05)
    : mix(bgColor, "#000000", 0.035);
  const desaturatedTint = mix(
    tintSeed,
    isDark ? bgColor : LIGHT_ON,
    isDark ? 0.62 : 0.56,
  );
  let surfaceCardBg = mix(
    neutralBase,
    desaturatedTint,
    isDark ? 0.24 : 0.2,
  );
  surfaceCardBg = ensureSurfaceStep(
    surfaceCardBg,
    bgColor,
    depthDirection,
    1.18,
  );

  let surfaceAlt = mix(
    surfaceCardBg,
    isDark ? LIGHT_ON : "#000000",
    isDark ? 0.1 : 0.12,
  );
  surfaceAlt = ensureSurfaceStep(surfaceAlt, surfaceCardBg, depthDirection, 1.12);

  let backgroundAlt = mix(bgColor, tintSeed, isDark ? 0.07 : 0.045);
  backgroundAlt = ensureSurfaceStep(
    backgroundAlt,
    bgColor,
    depthDirection,
    1.06,
  );

  const neutralSurface = isDark
    ? mix(bgColor, LIGHT_ON, 0.03)
    : mix(bgColor, "#000000", 0.03);

  const brandText = safeColor(
    input.textColor,
    isDark ? LIGHT_ON : DARK_ON,
  );
  const readableText = pickNeutral(
    [bgColor, surfaceCardBg, surfaceAlt],
    TEXT_MIN,
  );
  const primaryText =
    passesAll(brandText, [bgColor, surfaceCardBg, surfaceAlt], TEXT_MIN) &&
    !isNearSameHue(brandText, surfaceCardBg)
      ? brandText
      : readableText;
  const headlineText = ensureContrast(
    primaryText,
    [bgColor],
    7,
    pickNeutral([bgColor], 7),
  );
  const surfaceOn = primaryText;
  const surfaceAltOn = ensureContrast(
    primaryText,
    [surfaceAlt],
    TEXT_MIN,
    pickNeutral([surfaceAlt], TEXT_MIN),
  );
  const secondarySeedText = mix(
    primaryText,
    surfaceCardBg,
    isDark ? 0.38 : 0.46,
  );
  const secondaryText = ensureContrast(
    secondarySeedText,
    [surfaceCardBg, bgColor],
    TEXT_MIN,
    primaryText,
  );
  const mutedText = ensureContrast(
    mix(secondaryText, surfaceCardBg, 0.2),
    [surfaceCardBg, bgColor],
    TEXT_MIN,
    secondaryText,
  );

  const primaryColor = primarySeed;
  const secondaryColor = secondarySeed;
  const safeAccent = accentSeed;

  const primaryOn = resolveOnColor(primaryColor, TEXT_MIN);
  const secondaryOn = resolveOnColor(secondaryColor, TEXT_MIN);
  const accentOn = resolveOnColor(safeAccent, TEXT_MIN);
  const primaryOnSurface = resolveOnSurfaceTint(
    primaryColor,
    surfaceCardBg,
    surfaceOn,
  );
  const accentOnSurface = resolveOnSurfaceTint(
    safeAccent,
    surfaceCardBg,
    surfaceOn,
  );

  const surfaceBorder = ensureContrast(
    mix(surfaceCardBg, isDark ? LIGHT_ON : DARK_ON, isDark ? 0.28 : 0.24),
    [surfaceCardBg, bgColor],
    UI_MIN,
    pickNeutral([surfaceCardBg, bgColor], UI_MIN),
  );

  const captionBg = rgba(
    isDark
      ? mix(bgColor, "#000000", 0.28)
      : mix(bgColor, "#000000", 0.12),
    0.92,
  );
  const captionFallback = pickNeutral([captionBg], TEXT_MIN);
  const captionText = ensureContrast(
    primaryText,
    [captionBg],
    TEXT_MIN,
    captionFallback,
  );
  const captionHighlight = resolveOnSurfaceTint(
    safeAccent,
    captionBg,
    captionFallback,
  );
  const captionHighlightText = resolveOnColor(captionHighlight, TEXT_MIN);

  const contrastStats = {
    headlineOnBg: contrast(headlineText, bgColor),
    accentOnBg: contrast(safeAccent, bgColor),
    accentOnSurface: contrast(accentOnSurface, surfaceCardBg),
    secondaryOnSurface: contrast(secondaryText, surfaceCardBg),
    surfaceOnSurface: contrast(surfaceOn, surfaceCardBg),
    surfaceAltOnSurface: contrast(surfaceAltOn, surfaceAlt),
    borderOnSurface: contrast(surfaceBorder, surfaceCardBg),
    onAccent: contrast(accentOn, safeAccent),
    onPrimary: contrast(primaryOn, primaryColor),
  };

  const base = {
    isDark,
    nightMood,
    bgColor,
    backgroundAlt,
    neutralSurface,
    surfaceCardBg,
    surfaceAlt,
    surfaceBorder,
    surfaceOn,
    surfaceAltOn,
    primaryColor,
    primaryOn,
    primaryOnSurface,
    secondaryColor,
    secondaryOn,
    safeAccent,
    accentOn,
    accentOnSurface,
    primaryText,
    headlineText,
    secondaryText,
    mutedText,
    captionBg,
    captionText,
    captionHighlight,
    captionHighlightText,
    glow: rgba(safeAccent, 0.35),
    accentSoft: rgba(safeAccent, 0.14),
    contrast: contrastStats,
  };

  return {
    ...base,
    cssVariables: {
      "--zoedit-bg": bgColor,
      "--zoedit-bg-alt": backgroundAlt,
      "--zoedit-neutral": neutralSurface,
      "--zoedit-card-bg": surfaceCardBg,
      "--zoedit-card-alt": surfaceAlt,
      "--zoedit-card-border": surfaceBorder,
      "--zoedit-surface-on": surfaceOn,
      "--zoedit-surface-alt-on": surfaceAltOn,
      "--zoedit-primary": primaryColor,
      "--zoedit-primary-on": primaryOn,
      "--zoedit-primary-on-surface": primaryOnSurface,
      "--zoedit-secondary": secondaryColor,
      "--zoedit-secondary-on": secondaryOn,
      "--zoedit-text": primaryText,
      "--zoedit-headline": headlineText,
      "--zoedit-text-muted": secondaryText,
      "--zoedit-accent": safeAccent,
      "--zoedit-accent-on": accentOn,
      "--zoedit-accent-on-surface": accentOnSurface,
      "--zoedit-accent-soft": rgba(safeAccent, 0.14),
      "--zoedit-caption-bg": captionBg,
      "--zoedit-caption-text": captionText,
    },
    promptBlock: buildPromptBlock(base),
  };
};

export const wcagCssVariableBlock = (palette: WcagPalette): string =>
  Object.entries(palette.cssVariables)
    .map(([key, value]) => `${key}: ${value};`)
    .join("\n");
