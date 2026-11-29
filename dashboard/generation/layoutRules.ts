export const STRICT_CENTERING_RULES = [
  '## STRICT CANVAS CENTERING (mandatory — never drift toward the top edge)',
  '- Every root <AbsoluteFill> and every sub-panel, split-screen column, card stage, diagram stage, and visual container MUST explicitly set display: "flex", alignItems: "center", justifyContent: "center", width: "100%", and height: "100%" unless the element is intentionally pinned to an edge (logo, watermark, corner badge, side rail).',
  '- Center the hero/focal group around the mathematical midpoint of the frame: (width / 2, height / 2) from useVideoConfig(). Use flex/grid centering or symmetric absolute coordinates; NEVER use top-heavy offsets such as top: 120, top: "12%", marginTop: 80, or padding that leaves a large empty bottom band.',
  '- In split layouts, each column is its own centered flex container: the visual column centers its artwork at that column midpoint, and the text column centers its content vertically in the same band.',
  '- Avoid asymmetric padding such as padding: "6% 8% 18%" that pushes the composition upward. Use symmetric vertical padding or justifyContent: "center" so empty space is distributed evenly above and below the visual.',
  '- Every <svg> container MUST use a symmetric viewBox centered on the artwork (for example viewBox="-W/2 -H/2 W H", or "0 0 W H" with the artwork centered at W/2, H/2), and MUST set preserveAspectRatio="xMidYMid meet".',
  '- Decorative layers may bleed off-canvas, but the primary artwork, data, chart, character, and focal object must remain centered and balanced.',
  '- This centering rule overrides any older layout hint that would push the visual upward; only an actually rendered caption bar or platform safe zone may change the usable area.',
].join('\n');

export const LANGUAGE_NEUTRAL_VISUAL_RULE = [
  '## LANGUAGE-NEUTRAL VISUAL QUALITY (mandatory for every language)',
  '- Design richness is NEVER reduced because the selected language is non-English (Arabic, Urdu, Persian, Hebrew, Hindi, Bengali, Thai, Chinese, Japanese, Korean, or any other script).',
  '- Build the EXACT SAME visual hierarchy, structured cards, icon badges, chart/diagram density, layered parallax, and multi-beat motion you would build for an English prompt.',
  '- Only the visible on-screen strings are localized. Layout structure, spacing, animation quality, decorative depth, and scene ambition must remain identical across languages.',
  '- Never degrade RTL or non-Latin output into plain filler slides, tiny single labels, transparent/missing containers, generic system fonts, or fewer motion beats.',
].join('\n');

export const CONTINUOUS_VECTOR_RULE = [
  '## CONTINUOUS VECTOR & CHART STROKES (mandatory)',
  '- Draw every chart line, curve, connector, orbit, route, and vector path as ONE continuous path (a single `<path>`, or a documented `<polyline>`) with `fill="none"`.',
  '- Animate draw-on with `pathLength={1}`, `strokeDasharray={1}`, and `strokeDashoffset={1 - progress}` only. Never use small fixed dash arrays such as "6 6" or "4 8", never use pixel-length dash arrays, and never split one series into disconnected subpaths that read as dashes.',
  '- Keep `strokeLinecap="round"`, `strokeLinejoin="round"`, and a stable `strokeWidth` for the whole draw so the line never thins, breaks, or fragments mid-animation.',
  '- When a chart has multiple series, draw each series as its own continuous path; never fragment a single series.',
].join('\n');

export const RTL_CHART_PROTECTION_RULE = [
  '## CHART DIRECTION PROTECTION (mandatory)',
  '- Charts, graphs, axes, plots, maps, and vector illustrations MUST keep a left-to-right mathematical coordinate system in every language.',
  '- Wrap each chart/map SVG and its plot container in `direction: "ltr"`, and set explicit `textAnchor` on labels. NEVER set `direction: "rtl"` on the SVG or plot container itself.',
  '- NEVER mirror a chart with `transform: "scaleX(-1)"`, `flexDirection: "row-reverse"`, negative x-scaling, or swapped x/width values when `props.isRtl` is true. Only mirror text blocks, card text alignment, and navigation icons.',
  '- Keep x coordinates increasing left-to-right, y increasing downward, Y-axis labels anchored with `textAnchor="end"`, and X-axis labels with `textAnchor="middle"` regardless of language.',
  '- RTL mode may move the whole chart card or its title to the mirrored side, but the plot, curves, axes, and data direction stay LTR and unmirrored.',
].join('\n');

export const MULTILINGUAL_TYPOGRAPHY_RULE = [
  '## MULTILINGUAL TYPOGRAPHY & TEXT LAYOUT (mandatory)',
  '- The composition already loads Cairo (Arabic + Latin) and the correct Noto Sans script font before rendering. Always inherit the shared font stack or explicitly use `\'Cairo\', \'Noto Sans\', \'Noto Sans Arabic\', system-ui, sans-serif`; never set a bare fallback such as `sans-serif` alone.',
  '- Set text direction explicitly from props: `direction: props.isRtl ? "rtl" : "ltr"` and `textAlign: props.isRtl ? "right" : "left"` (use "center" only for centered hero or kinetic text).',
  '- Use generous multiline spacing for every script: lineHeight 1.35-1.6 for body/cards and 1.2-1.35 for headlines; never go below 1.15.',
  '- Allow text to wrap instead of shrinking below 26px, and keep horizontal padding plus `overflow: "visible"`/`maxWidth: "100%"` so Arabic diacritics and tall scripts never clip or overlap.',
  '- For RTL languages prefer logical properties (`paddingInlineStart`, `paddingInlineEnd`, `marginInlineStart`, `marginInlineEnd`) over left/right.',
  '- Never add Latin letter-spacing or word-spacing hacks inside Arabic, Indic, or CJK strings; keep `letterSpacing` at 0 for non-Latin body text.',
].join('\n');

export const LAYOUT_VISUAL_QUALITY_CONTRACT = [
  LANGUAGE_NEUTRAL_VISUAL_RULE,
  CONTINUOUS_VECTOR_RULE,
  RTL_CHART_PROTECTION_RULE,
  MULTILINGUAL_TYPOGRAPHY_RULE,
].join('\n\n');

export const ABSOLUTEFILL_LAYOUT_RULES = [
  '## ABSOLUTEFILL LAYOUT RULES (mandatory)',
  '- The scene root MUST be `<AbsoluteFill style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr" }}>`. Pin edge elements with position: "absolute" instead of removing the flex centering.',
  '- Read width/height from useVideoConfig() and prefer percentage/flex layouts so the scene works at 1080x1920, 1920x1080, and 1080x1080.',
  '- Use position: "absolute" layers for decorative motion and keep all text inside a padded content column.',
  '- Use flexbox with gap/justifyContent/alignItems instead of magic pixel offsets, and clamp overflow with maxWidth: "100%".',
].join('\n');

export const CHART_GEOMETRY_RULES = [
  '## CHART & CARD GEOMETRY (mandatory spacing)',
  '- Offset every Y-axis tick label away from the axis line: use textAnchor="end" and x={axisX - 14}, and reserve at least 56px of left padding so values like 10x / 20x / 30x are never struck through by the axis stroke.',
  '- Keep all floating cards fully outside the plot rectangle, axis lines, gridlines, and data labels (minimum 24px gap). Never let a card overlap a chart line, tick, or label.',
  '- Keep axis titles outside the plot area, and never draw data labels on top of gridlines or strokes.',
].join('\n');

export const DIRECTION_ALIGNMENT_RULES = [
  '## DIRECTION & ROTATION ALIGNMENT (mandatory geometry)',
  '- Any directional object (rocket, arrow, plane, projectile, pointer) moving along a vector (dx, dy) MUST have its SVG rotation aligned to its travel angle.',
  '- Compute the angle with `Math.atan2(dy, dx) * (180 / Math.PI)` and apply it to the moving group. A rocket moving up-right must be rotated ~35–45deg clockwise, NEVER tilted left while moving right.',
  '- Match arrowheads, trails, and thrust plumes to the same vector; motion direction and rotation must never contradict each other.',
].join('\n');

export function cleanBrollPromptSection(enabled: boolean): string[] {
  if (enabled) {
    return [
      '## CLEAN B-ROLL MODE (ENABLED by the user)',
      '- Fill the frame with the primary visual at 100% width and 100% height (full-bleed) and drive it with a smooth continuous camera pan/zoom. Never box the main visual inside a small card.',
      '- TEXT MINIMIZATION RULE: remove main headlines, titles, kickers, title badges, text-only slides, prompt-echo copy, and decorative/UI-mockup text.',
      '- PRESERVE only brief essential in-scene information needed to understand the visual: short data labels, chart numbers, axis/ticks, map or route names, legend keys, and diagram annotations. Keep them small, concise, and secondary.',
      '- Do NOT reserve a top 22% headline band in this mode. The visual owns the full canvas edge-to-edge.',
      '- TRUE CENTER: because Clean B-Roll has no bottom caption/subtitle bar, the visual focal point MUST sit squarely at the true canvas center (50%, 50%). Never shift the composition upward to leave room for non-existent captions.',
      '- Fill the frame symmetrically: use flex/grid centering or symmetric padding with equal space above and below the focal artwork. Empty bottom space or a top-heavy hero is a failure.',
      '- Communicate primarily through shapes, icons, charts, maps, camera motion, light, color, and kinetic geometry. Never add filler copy or a title card.',
      '- Keep preserved chart labels readable and offset from strokes: Y-axis values use textAnchor="end" with x={axisX - 14} and at least 56px left padding.',
      '- Captions, when the user enables them, are rendered by the composition as an optional overlay. Never draw caption text inside the scene itself.',
      '- USER ASSETS ARE EXEMPT: uploaded logos and screenshots are primary visual content and MUST remain fully visible in Clean B-Roll. Only decorative text overlays, titles, and text-only slides are stripped.',
      '- Keep every floating card and 2.5D SpatialCard fully outside the plot rectangle, axis lines, gridlines, and data labels with at least a 24px gap.',
      '- This layout applies ONLY because cleanBrollMode is true. Never enable it just because the voiceover is disabled.',
    ];
  }
  return [
    '## FULL TYPOGRAPHY MODE (cleanBrollMode OFF — user-selected)',
    '- Render complete typography, scene titles, structured headers, kickers, and callout text normally, even when the voiceover is disabled.',
    '- Never hide or suppress headers merely because voiceoverEnabled is false.',
  ];
}

export function buildSafeLayoutSection(options: {
  cleanBrollMode: boolean;
  languageDirection: string;
  captionSafeBottom: number;
  captionBottomOffset: number;
}): string[] {
  const {
    cleanBrollMode,
    languageDirection,
    captionSafeBottom,
    captionBottomOffset,
  } = options;
  if (cleanBrollMode) {
    return [
      '## CLEAN B-ROLL SAFE LAYOUT (mandatory)',
      '- There is NO top headline/subtitle band. Do NOT reserve or render a top 22% header, kicker, title badge, or banner.',
      '- TRUE CENTER: with no bottom caption/subtitle bar, the primary visual focal point MUST sit at the true canvas midpoint (50%, 50%), horizontally and vertically. Never shift it upward to reserve empty bottom space.',
      '- Fill the frame symmetrically: use flex/grid centering or equal vertical padding so the artwork is balanced above and below. A top-heavy hero is a failure.',
      '- Fill the frame with the primary visual at 100% width and height and let a smooth camera pan/zoom carry the composition.',
      '- TEXT MINIMIZATION: no main title, kicker, headline, badge, text-only slide, or decorative copy. Preserve only brief in-scene data labels, chart numbers, axis values, map names, and diagram annotations required to understand the visual.',
      `- If captions are actually enabled, center within the remaining usable area above the bottom ${captionSafeBottom}% caption strip; otherwise ignore caption space entirely and use the true center.`,
      '- Never clip or collide: all visual elements and preserved labels must stay inside the full-bleed composition with generous symmetric padding.',
    ];
  }
  return [
    '## SAFE LAYOUT GRID (no overlaps, no clipping)',
    `- TOP 22%: reserve exclusively for the headline/subtitle. ${languageDirection === 'RTL' ? 'RTL' : 'LTR'} text MUST use direction: "${languageDirection.toLowerCase()}", textAlign: "${languageDirection === 'RTL' ? 'right' : 'left'}", lineHeight: 1.4, and padding: "0 48px".`,
    '- MIDDLE 50%: the main visual stage, centered horizontally and vertically within that band with maxWidth: "85%" and enough internal padding for labels. Center the focal group around the midpoint of the stage, not at a hardcoded top offset.',
    `- BOTTOM ${captionSafeBottom}%: keep completely clear for captions (offset ${captionBottomOffset}%) and the safe margin. Never place headlines, key visuals, or a character there.`,
    '- Never let any element clip off-screen or collide with the headline, subtitle, or caption safe zones. Decorative layers may bleed only when intentionally masked and never over text.',
  ];
}

export function buildRespectSafeZoneSection(options: {
  respectSafeZone: boolean;
  aspectRatio: string;
}): string[] {
  if (options.respectSafeZone !== true || options.aspectRatio !== '9:16') {
    return [];
  }
  return [
    '## RESPECT SAFE ZONE (mandatory — vertical 9:16)',
    '- Keep ALL primary typography, cards, charts, and captions centered inside the platform safe zone: content top >= 12%, content bottom <= 78%, content right edge <= 84%, content left edge >= 6%.',
    '- Never place text, buttons, badges, charts, or captions under the right-hand TikTok / Reels / Shorts action icons or the bottom description bar.',
    '- Backgrounds, gradients, and decorative layers may remain full-bleed edge-to-edge; only the content respects the safe-zone insets.',
  ];
}

export function buildNonOverlapRules(captionSafeBottom: number): string {
  return [
    '## STRICT NON-OVERLAP BOUNDING ZONES (mandatory)',
    '- Any inline SVG character or illustration must live in a dedicated column/corner, never in the center of the content grid. Pin it with an explicit wrapper such as `left: 60` or `right: 60` and a fixed width/height.',
    '- The character/illustration wrapper must NEVER overlap any text pill, badge, card, row, chart label, headline, subtitle, or caption. Reserve the column by shrinking the text/card area so the two bounding boxes are disjoint.',
    `- Keep all pills, badges, and cards inside the middle 50% stage and within \`maxWidth: "85%"\`. They must not touch the character column, the top 22% headline, or the bottom ${captionSafeBottom}% caption zone.`,
    '- Prefer separate layout regions (flex columns / absolute corners) over stacking text directly on top of illustrations. If a decorative SVG passes behind text, keep its opacity low and never position interactive content over the character.',
  ].join('\n');
}

export function buildAspectRatioRuntimeRules(aspectRatio: string): string[] {
  return [
    `Prioritize the requested aspect ratio (${aspectRatio}) while keeping the TSX responsive: read width/height from useVideoConfig(), derive isLandscape = width > height and isSquare = width === height, and use percentage/flex containers with minHeight 0 so switching to 9:16, 16:9, or 1:1 never clips or overflows.`,
    'For 16:9 use a two-column split with maxHeight 72% and at least 64px/48px safe padding; for 1:1 use compact centered/split spacing; for 9:16 use vertical stacking with at least 80px top and 112px bottom safe zones.',
    'For any 2-way split-screen/comparison/before-after/dual-panel scene: 9:16 defaults to top-and-bottom stacked halves, 16:9 defaults to left-and-right side-by-side halves, and 1:1 chooses the more balanced direction. Honor an explicit user-requested split direction when present.',
  ];
}

export type SplitScreenDirection = 'top-bottom' | 'left-right' | 'adaptive';

const TOP_BOTTOM_OVERRIDE =
  /(?:\btop\s*(?:and|&|\/|\+|to)\s*bottom\b|\btop[\s_-]*bottom\b|\bbottom\s*(?:and|&|\/|\+)\s*top\b|\bstacked?\s*(?:split|panels?|halves?|layout)\b|\bvertical(?:ly)?\s*(?:split|stack|stacked|panels?|halves?|layout)\b|\babove\s*(?:and|&|\/)\s*below\b|\bone\s+above\s+the\s+other\b|(?:فوق|أعلى|اعلى)\s*(?:و|ثم|\/|,)?\s*(?:تحت|أسفل|ادنى)|(?:تحت|أسفل)\s*(?:و|ثم|\/|,)?\s*(?:فوق|أعلى|اعلى)|(?:عمودي|رأسي|راسي|مكدس|مكدسة|فوق\s+بعضها|بعضها\s+فوق\s+بعض))/i;

const LEFT_RIGHT_OVERRIDE =
  /(?:\bleft\s*(?:and|&|\/|\+|to)\s*right\b|\bleft[\s_-]*right\b|\bright\s*(?:and|&|\/|\+)\s*left\b|\bside[\s_-]*by[\s_-]*side\b|\bhorizontal(?:ly)?\s*(?:split|panels?|halves?|layout)\b|\b(?:two|2)[\s-]*(?:columns?|panels?)\b|\bbeside\s+(?:each\s+other|one\s+another)\b|\bnext\s+to\s+each\s+other\b|(?:يمين|يسار)\s*(?:و|ثم|\/|,)?\s*(?:يسار|يمين)|(?:جانب|جنب|بجانب)\s*(?:بعض|بعضها)|(?:تقسيم|مقارنة|لوحة|نصفين)\s*(?:أفقي|افقي)|(?:أفقي|افقي)\s*(?:تقسيم|مقارنة|نصفين)|(?:عمودان|عمودين|أعمدة|اعمدة))/i;

export function detectExplicitSplitDirection(
  userPrompt: string | undefined,
): SplitScreenDirection | null {
  const text = (userPrompt ?? '').trim();
  if (!text) return null;
  if (TOP_BOTTOM_OVERRIDE.test(text)) return 'top-bottom';
  if (LEFT_RIGHT_OVERRIDE.test(text)) return 'left-right';
  return null;
}

export function defaultSplitDirection(
  aspectRatio: string,
): SplitScreenDirection {
  if (aspectRatio === '9:16') return 'top-bottom';
  if (aspectRatio === '16:9') return 'left-right';
  return 'adaptive';
}

export function resolveSplitDirection(
  aspectRatio: string,
  userPrompt?: string,
): SplitScreenDirection {
  return detectExplicitSplitDirection(userPrompt) ?? defaultSplitDirection(aspectRatio);
}

function splitDirectionLabel(direction: SplitScreenDirection): string {
  if (direction === 'top-bottom') return 'top-and-bottom stacked split';
  if (direction === 'left-right') return 'left-and-right side-by-side split';
  return 'content-led balanced split';
}

function splitDirectionConstruction(direction: SplitScreenDirection): string[] {
  if (direction === 'top-bottom') {
    return [
      '- Build the split as two equal horizontal halves: root flexDirection: "column"; every half uses flex: 1, width: "100%", minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center".',
      '- Use a clean horizontal divider (1-2px, width: "100%") between the halves. Never create narrow left/right columns for a 9:16 dual-panel scene unless the user explicitly overrides the direction.',
      '- Each half must be a full-size centered container: the focal group sits dead-center at that half\'s midpoint (50% of the half width and 50% of the half height), not at the top of the half.',
    ];
  }
  if (direction === 'left-right') {
    return [
      '- Build the split as two equal vertical halves: root flexDirection: "row"; every half uses flex: 1, height: "100%", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center".',
      '- Use a clean vertical divider (1-2px, height: "100%") between the halves. Never stack the panels top/bottom for a 16:9 dual-panel scene unless the user explicitly overrides the direction.',
      '- Each half must be a full-size centered container: the focal group sits dead-center at that half\'s midpoint (50% of the half width and 50% of the half height), not at the top of the half.',
    ];
  }
  return [
    '- For a 1:1 square, choose top/bottom when the content reads taller or as a sequence, and left/right when the content reads wider or as a direct comparison. Keep both halves exactly balanced.',
    '- Whichever direction you choose, each half must be a full-size centered container and its focal group must sit dead-center at that half\'s midpoint.',
  ];
}

export function buildSplitScreenRules(options: {
  aspectRatio: string;
  userPrompt?: string;
}): string {
  const { aspectRatio, userPrompt } = options;
  const explicit = detectExplicitSplitDirection(userPrompt);
  const direction = explicit ?? defaultSplitDirection(aspectRatio);
  const overrideLine = explicit
    ? `- The user explicitly requested a ${splitDirectionLabel(explicit)} direction. Honor it even when it differs from the aspect-ratio default.`
    : aspectRatio === '1:1'
      ? '- The user did not request a split direction. Choose top/bottom or left/right based on the visual content while keeping both halves balanced.'
      : `- The user did not request a split direction. Use the mandatory ${splitDirectionLabel(direction)} default for ${aspectRatio}.`;
  return [
    '## ASPECT-RATIO-AWARE SPLIT-SCREEN LAYOUT (mandatory)',
    '- This rule applies whenever a scene uses a 2-way split-screen, comparison, before/after, dual-panel, or two-equal-halves composition.',
    `- Active frame: ${aspectRatio}.`,
    overrideLine,
    ...splitDirectionConstruction(direction),
    '- Never mix split directions inside the same scene. A top/bottom scene uses only stacked halves; a left/right scene uses only side-by-side halves.',
    '- The divider must be clean, centered, and never overlap text, icons, charts, or focal artwork. Keep each panel inside the project safe zones.',
  ].join('\n');
}

export function buildSplitScreenPlanRule(options: {
  aspectRatio: string;
  userPrompt?: string;
}): string {
  const { aspectRatio, userPrompt } = options;
  const explicit = detectExplicitSplitDirection(userPrompt);
  const direction = explicit ?? defaultSplitDirection(aspectRatio);
  if (direction === 'top-bottom') {
    return `- For every 2-way split-screen, comparison, before/after, or dual-panel scene, plan a TOP-AND-BOTTOM stacked layout (two equal horizontal halves, horizontal divider) because the project aspect ratio is ${aspectRatio}. Use "layout": "stacked" for those scenes. Never plan narrow left/right columns${explicit ? ' — this honors the user\'s explicit top/bottom request' : ''}.`;
  }
  if (direction === 'left-right') {
    return `- For every 2-way split-screen, comparison, before/after, or dual-panel scene, plan a LEFT-AND-RIGHT side-by-side layout (two equal vertical halves, vertical divider) because the project aspect ratio is ${aspectRatio}. Use "layout": "split" for those scenes. Never plan top/bottom stacked halves${explicit ? ' — this honors the user\'s explicit left/right request' : ''}.`;
  }
  return '- For every 2-way split-screen, comparison, before/after, or dual-panel scene at 1:1, choose top/bottom or left/right based on which suits the visual content better, keep both halves exactly balanced, and set "layout" to "stacked" or "split" accordingly.';
}
