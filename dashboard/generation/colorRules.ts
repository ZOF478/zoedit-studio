import {
  resolveWcagPalette,
  type WcagPalette,
  type WcagPaletteInput,
} from '../../src/utils/wcagPalette';

export const ADAPTIVE_COLOR_RULE = [
  '## ADAPTIVE BRAND SURFACES & SMART WCAG CONTRAST (mandatory)',
  '- Treat props.bgColor, props.primaryColor, and props.accentColor as brand identity anchors, not as rigid full-saturation fills. Derive darker/lighter tonal shades, subtle translucent surfaces, and neutral complements so the brand stays recognizable without washing out the composition.',
  '- Enforce a 60/30/10 hierarchy: about 60% background/depth tones (props.bgColor), about 30% derived card/surface tones (props.surfaceColor, props.surfaceAltColor), and only about 10% vivid primary/accent highlights.',
  '- Every card, icon badge, chip, callout, chart panel, legend, tooltip, and container MUST use a SOLID or at least 0.88-opacity fill from props.surfaceColor or props.surfaceAltColor. Never fill large cards with full-saturation props.accentColor or props.primaryColor.',
  '- Every text/icon on a filled shape MUST use its matching on-color: on surface -> props.surfaceOnColor (or props.textColor); on surfaceAlt -> props.surfaceAltOnColor; on an accent fill -> props.accentOnColor; on a primary fill -> props.primaryOnColor; accent-colored label on a card -> props.accentOnSurfaceColor. NEVER place accent-colored text/icons on an accent fill or reuse a near-same-hue foreground.',
  '- Contrast minimums are deterministic and non-negotiable: text >= 4.5:1, and icons, borders, chart strokes, dividers, and inner shapes >= 3:1 against the immediate parent fill. Use props.surfaceBorderColor for the 1-2px border and a soft shadow so surfaces separate from props.bgColor.',
  '- Never render cards with `transparent`, near-transparent rgba(), or background-only gradients that let the stage show through. If a gradient is desired, start from the solid surface color and keep its final opacity at 0.88 or higher.',
  '- Never drop text opacity below 0.8 as a substitute for contrast. Switch to the correct on-color token instead.',
].join('\n');

export type SceneColorResolution = {
  palette: WcagPalette;
  colorRule: string;
  promptLines: string[];
  promptBlock: string;
  scriptPrompt: string;
};

export function resolveSceneColors(
  input: WcagPaletteInput,
): SceneColorResolution {
  const palette = resolveWcagPalette(input);
  const promptLines = [
    '## ADAPTIVE BRAND PALETTE + SMART WCAG TOKENS (use these exact props)',
    `Brand anchors: background ${palette.bgColor}; primary ${palette.primaryColor}; accent ${palette.safeAccent}.`,
    `Derived depth/surfaces: bgAlt ${palette.backgroundAlt}; card ${palette.surfaceCardBg}; cardAlt ${palette.surfaceAlt}; border ${palette.surfaceBorder}.`,
    `Resolved foregrounds: text ${palette.primaryText}; headline ${palette.headlineText}; muted ${palette.secondaryText}; surfaceOn ${palette.surfaceOn}; surfaceAltOn ${palette.surfaceAltOn}; primaryOn ${palette.primaryOn}; accentOn ${palette.accentOn}; accentOnSurface ${palette.accentOnSurface}.`,
    `Verified contrast: surface text ${palette.contrast.surfaceOnSurface.toFixed(2)}:1; border ${palette.contrast.borderOnSurface.toFixed(2)}:1; on-accent ${palette.contrast.onAccent.toFixed(2)}:1.`,
    '- Use props.bgColor for the scene root. Treat props.primaryColor and props.accentColor as brand anchors, not as large full-saturation fills.',
    '- Enforce the 60/30/10 hierarchy: ~60% background/depth tones, ~30% derived card/surface tones (props.surfaceColor / props.surfaceAltColor), and only ~10% vivid primary/accent highlights.',
    '- Every text/icon on a fill MUST use the matching on-color: props.surfaceOnColor or props.surfaceAltOnColor on cards, props.accentOnColor on accent fills, props.primaryOnColor on primary fills, and props.accentOnSurfaceColor for accent-colored labels on cards. Never place accent-colored text/icons on an accent fill or use a near-same-hue foreground.',
    '- Contrast minimums: text >= 4.5:1; icons, borders, chart strokes, dividers, and inner shapes >= 3:1 against the immediate parent fill. Use props.surfaceBorderColor for card borders.',
    '- Card/container fills MUST come from props.surfaceColor or props.surfaceAltColor at solid (or >= 0.88) opacity. Never fill large cards with props.accentColor or props.primaryColor.',
    '- These hex values come from the active UI palette and MUST flow through as the exact props values. Never hardcode #1D150C, #E77B40, #0B0F17, #FBBF24, or any other fallback color when the active palette differs.',
    '- If you need translucent tints, derive them with rgba()/opacity from the matching surface or accent token rather than swapping in a different palette.',
  ];

  const scriptPrompt = `${palette.promptBlock}\nAccent=${palette.safeAccent}; accentOn=${palette.accentOn}; accentOnSurface=${palette.accentOnSurface}; primary=${palette.primaryColor}; primaryOn=${palette.primaryOn}; background=${palette.bgColor}; card=${palette.surfaceCardBg}; cardAlt=${palette.surfaceAlt}; surfaceOn=${palette.surfaceOn}; border=${palette.surfaceBorder}; text=${palette.primaryText}; muted=${palette.secondaryText}.`;

  return {
    palette,
    colorRule: ADAPTIVE_COLOR_RULE,
    promptLines,
    promptBlock: palette.promptBlock,
    scriptPrompt,
  };
}
