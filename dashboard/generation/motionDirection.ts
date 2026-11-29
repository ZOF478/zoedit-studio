export const VISUAL_ARCHETYPES = [
  'full-bleed kinetic typography',
  'split-screen comparison',
  'centered reveal across a large canvas',
  'minimal icon-driven beat',
  'data-first chart or diagram',
  'clean B-Roll visual',
  'timeline or process flow',
  'spatial 2.5D depth stack',
];

export const SCENE_ART_DIRECTIONS = [
  'editorial kinetic type: oversized masked headlines, clipped paper layers, bold asymmetric composition, restrained grain and light leaks',
  'spatial product stage: floating glass panels on a deep gradient, 2.5D perspective, precise rim light, slow centered depth drift',
  'data-as-object: charts and metrics built as physical glowing sculptures, continuous vector strokes, measured tick labels, no flat dashboard filler',
  'cinematic collage: layered cut-out shapes, duotone imagery blocks, kinetic ribbon transitions, confident negative space',
  'neo-brutalist motion: heavy type, hard shadows, high-contrast blocks, snappy spring choreography, deliberate grid breaks',
  'atmospheric storytelling: environmental depth, drifting particles, volumetric glow, subtle parallax planes, one strong focal object',
  'isometric process map: real spatial axes, animated connectors, sequential node reveals, crisp geometric icons',
  'editorial data essay: large pull-quote typography paired with a precise chart, fine rules, muted surfaces, one vivid accent',
];

export const CLEAN_BROLL_VISUAL_ARCHETYPES = [
  'full-bleed abstract motion field',
  'split-screen visual comparison (no captions)',
  'continuous centered motion across an unlabeled diagram',
  'icon-only kinetic beat',
  'data-shape or chart motion with only essential labels',
  'cinematic clean B-Roll visual',
  'shape-only timeline or process flow',
  'spatial 2.5D depth stack',
];

export function sceneArtDirection(index: number): string {
  return SCENE_ART_DIRECTIONS[index % SCENE_ART_DIRECTIONS.length];
}

export function visualArchetype(index: number, cleanBrollMode: boolean): string {
  return cleanBrollMode
    ? CLEAN_BROLL_VISUAL_ARCHETYPES[index % CLEAN_BROLL_VISUAL_ARCHETYPES.length]
    : VISUAL_ARCHETYPES[index % VISUAL_ARCHETYPES.length];
}

export function buildCreativeDirectionPrompt(options: {
  cleanBrollMode: boolean;
  transitionFrames: number;
}): string {
  const { cleanBrollMode, transitionFrames } = options;
  return [
    '## CREATIVE STORYTELLING MANDATE (dynamic SVG world, never static cards)',
    '- Every scene must be a rich, bespoke animated world tailored to the narration — never a static card, a lone word, or an idle placeholder.',
    '- When a scene needs a human, use StickmanRig so limbs stay articulated and smoothly animated: choose a pose that matches the narration and drive progress/interactions with interpolate() and spring().',
    '- React to hook questions with floating animated ؟ / ? question marks around the visual, then resolve them as the narration answers.',
    '- Layer hand-built SVG illustrations, charts, timelines, icons, badges, and ambient particles. Build subtle parallax depth with 2–4 layered transforms moving at different speeds.',
    cleanBrollMode
      ? '- Clean B-Roll removes main headlines, titles, and text-only slides. Do NOT render key-phrases, title cards, or decorative copy, but DO preserve brief in-scene data labels, chart numbers, axis values, map/route names, and essential diagram annotations needed to read the visual. Use keyPhrases as internal semantic anchors for shapes, icons, colors, and motion.'
      : '- Smart kinetic key-phrases: display concise, impactful 2–5 word takeaways or punctuation hooks synced to the narration. NEVER show a single isolated word. Animate the phrase as a unit (pop, slide, mask-reveal, or spring scale) and time it to the spoken beat.',
    cleanBrollMode
      ? '- Captions, when enabled, are drawn by the composition as an optional overlay; never draw caption text inside the scene.'
      : '- Use the provided keyPhrases as the semantic anchors; you may refine them to 2–5 words. When Captions are ENABLED, keep key-phrases distinct from the bottom caption strip so they do not duplicate it. When Captions are DISABLED, the kinetic key-phrases become the primary on-screen text.',
    '- Vary the visual composition aggressively between scenes: motion-graphics data diagram, timeline, comparison, symbolic metaphor, environmental storytelling, or a purposeful character beat. No two consecutive scenes should share the same layout.',
    '',
    '## ANTI-BOILERPLATE VISUAL VARIETY (mandatory)',
    '- NEVER default every scene to the same rigid skeleton (small kicker + top-left title + subtitle + centered card). That is a failure.',
    "- Adapt the composition architecture to each scene's narrative and pacing. Use the per-scene compositionArchetype as a starting point, then customize it so every scene feels custom-directed.",
    '- Vary focal placement deliberately: full-bleed kinetic typography, split-screen comparisons, centered large-canvas reveals, minimal icon-driven beats, data-first charts, or clean B-Roll scenes with no header block.',
    '- Omit the header/kicker/title block whenever it adds no meaning. Never stamp a repeated top text band from habit.',
    '- Two consecutive scenes must not share the same layout skeleton, focal point, or card grid.',
    '',
    '## MULTI-BEAT CHOREOGRAPHY (mandatory in every scene)',
    '- Every scene MUST contain at least three distinct motion beats: an entrance beat, an ongoing idle beat, and a visual state-change beat. A single fade-in is not acceptable.',
    '- Staggered spring entrances: every list item, card, badge, node, row, and icon enters with its own spring() whose delay is exactly `index * 12` frames. Never reveal a group as one block.',
    '- Continuous subtle idle motion for the whole scene duration: floating sine drift, pulsing rings/halos, animated SVG path dashoffset or morphing blobs, slow orbit particles, or breathing scale. Motion must never freeze.',
    '- Sync as many subtle SceneSfx cues as the concrete visual events warrant; there is NO fixed cue-count cap. Choose the best-fitting sounds from the entire installed SFX library for text reveals, UI interactions, chart/data reveals, card/object entrances, impacts, risers, and mid-scene transitions. Never add unsolicited generic or loud success dings, achievement bells, or celebration fanfares at the ending unless the user prompt explicitly asks for one.',
    '- Keep choreography readable: each beat should reinforce the narration instead of adding random noise.',
    '',
    '## SCENE TRANSITIONS & GENTLE EXIT EASE (mandatory)',
    '- The composition already connects scenes with @remotion/transitions (16-frame spring transitions with slide/wipe/fade) and triggers the scene-to-scene whoosh. Never build a hard cut, a scene-to-scene transition component, or a transition reset inside a scene.',
    `- The composition adds ${transitionFrames} transition frames to every scene sequence so audio and captions stay frame-accurate. Always read props.durationInFrames for timing; the contentFrames value in the scene list is only the audio-length estimate.`,
    '- End every scene with a gentle 10-frame exit ease over the final 10 frames of props.durationInFrames: interpolate(frame, [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) and apply it to the content layer opacity plus a tiny translateY/scale. Elements must never freeze abruptly.',
    '- Keep the idle motion alive until that exit ease begins; do not stop animation early or shorten the scene to compensate for the transition overlap.',
    '- The composition owns all transitions, whooshes, audio, and captions. Never import or render an SFX, audio, or transition component.',
  ].join('\n');
}

export const ICONS_AND_CHARACTERS_PROMPT = [
  '## ICONS, OBJECTS & ARTICULATED CHARACTERS (mandatory)',
  '- Use the installed icon libraries discovered in the inventory for every UI, tech, business, symbol, map, and brand icon. Import only what you use.',
  '- Use StickmanRig for any character, workout, walking, running, pointing, lifting, or celebration beat. Never hand-draw a static stickman or a generic human silhouette when StickmanRig exists.',
  '- Draw devices, clocks, maps, charts, and diagrams with the installed map/chart/shape libraries or clean inline <svg> geometry. A reference-like object must be a crisp, deliberate shape, not a crude guessed placeholder.',
  '- Build depth with CSS transforms (translateZ/scale/opacity/blur) on plain divs instead of 2.5D helper components.',
].join('\n');

export const HIGH_CRAFT_2D_MOTION_PROMPT = [
  '## HIGH-CRAFT 2D MOTION LIBRARIES (use when the story calls for it)',
  '- These are pure SVG/Canvas 2D packages. Never add WebGL, 3D scenes, network calls, or external assets to use them.',
  '',
  '### Organic variable-width freehand — `perfect-freehand`',
  '- Use `getStroke` from "perfect-freehand" for expressive hand-drawn arrows, underlines, highlighter marks, callout circles, sketch frames, whiteboard explanations, and organic motion accents on stickman beats.',
  '- Feed it a stable array of `[x, y, pressure]` points. Tune `size`, `thinning`, `smoothing`, and `streamline` deliberately: thicker pressure = heavier ink, lighter pressure = tapered expressive ends.',
  '- Generate the outline ONCE with `useMemo` from stable seeded points, then convert the returned outline to an SVG path (a local `getSvgPathFromStroke` helper using quadratic curves is ideal). Animate reveal with `pathLength`/`strokeDashoffset` or a clip/mask; NEVER regenerate random points or the stroke outline every frame.',
  '- If points must grow with the narration, make the point progression deterministic from `frame`/`interpolate()` and memoize by rounded progress or use a coarse set of precomputed stroke stages so the line cannot jitter.',
  '- Use freehand for the expressive hero gesture or annotation, not for precise data lines, axes, map borders, or road networks. Those stay geometric with d3 or inline SVG.',
  '',
  '### Duotone & multi-weight icons — `@phosphor-icons/react`',
  '- Use Phosphor for generic UI, tech, business, product, and data icons that need editorial weight or duotone layering. Example: `import { ChartLineUp, TreeStructure, Stack, Sparkle } from "@phosphor-icons/react";` then `<ChartLineUp size={64} weight="duotone" color={props.accentColor} />`.',
  '- Available weights: "thin" | "light" | "regular" | "bold" | "fill" | "duotone". Pair at most TWO weights in one scene: a duotone/fill hero icon and a regular/light supporting icon. Keep one icon family per icon cluster; do not mix Lucide and Phosphor strokes in the same row.',
  '- Use `weight="duotone"` for SaaS/explainer feature cards, layered editorial callouts, and premium product UI. Keep the tone restrained: one hero duotone icon per card, supporting icons monochrome.',
  '- Continue using `SmartIcon` for brand logos, official marks, and unknown Iconify symbols. Phosphor never replaces brand-logo handling.',
  '',
  '### Advanced data-viz geometry & hierarchy — `d3-shape`, `d3-hierarchy`, `d3-chord`',
  '- Use `d3-shape` for curved line/area charts, stacked areas, pies/arcs, symbols, and curved flow links (`curveCatmullRom`, `curveBasis`, `curveMonotoneX`, `curveNatural`, `linkHorizontal`, `linkRadial`). Generate the path string with d3, then animate it with @remotion/paths or pathLength/strokeDashoffset.',
  '- Use `d3-hierarchy` for process trees, org/decision trees, treemaps, packed circles, sunbursts/partition rings, and radial hierarchy diagrams. Build the hierarchy from real scene labels or data, run `tree()`/`treemap()`/`pack()`/`partition()` in `useMemo`, and animate nodes by depth with staggered springs.',
  '- Use `d3-chord` for relationship/chord/ribbon diagrams when the story is genuinely about many-to-many flow or connections. Keep labels legible and the ring uncluttered; do not use chords as generic decoration.',
  '- Use real data from the prompt/scene brief. If exact values are absent, use clearly illustrative values and avoid fake precision. Combine with the existing `d3-scale` for ticks/scales and `@remotion/paths` for continuous draw-on.',
  '- Compute every hierarchy/chord/curve layout deterministically in `useMemo` from stable data and canvas dimensions from `useVideoConfig()`. Never call `Math.random()` inside the render body or recreate the layout per frame.',
  '',
  '### Selection discipline',
  '- Whiteboard/stickman/explainer prompt -> organic freehand accent plus simple geometry; do not overload it with a second chart system.',
  '- SaaS/product/editorial cards -> duotone Phosphor hero icons with restrained supporting geometry.',
  '- Data/process/hierarchy/relationship prompt -> d3-shape/d3-hierarchy/d3-chord as the primary visual engine, with Phosphor only for small UI labels.',
  '- Pick at most ONE hero technique per scene and one supporting accent. Preserve the existing layout, color, safe-zone, RTL, and offline rules exactly.',
].join('\n');

export const STICKMAN_RIG_PROMPT = [
  '## STICKMAN RIG USAGE (smooth articulated human motion)',
  'import { StickmanRig } from "../components/StickmanRig";',
  '<StickmanRig pose="lift" prop="barbell" color={props.characterBody} accentColor={props.accentColor} progress={liftProgress} size={320} style={{ position: "absolute", bottom: "20%", left: "8%" }} />',
  'Supported poses: "lift" | "walk" | "run" | "point" | "celebrate" | "idle". Supported props: "barbell" | "none". `progress` is a 0..1 number that smoothly drives the current action (for example bar lift height, stride energy, or arm extension). Use useCurrentFrame() + interpolate()/spring() to compute progress over props.durationInFrames. The rig is featureless by design: never add eyes, mouth, nose, or ears.',
].join('\n');

export const CHARACTER_POLICY_PROMPT = [
  '## CHARACTER POLICY (StickmanRig)',
  '- If a human figure strengthens the beat, ALWAYS use `<StickmanRig />` from "../components/StickmanRig" with a pose that matches the action instead of drawing a static figure.',
  '- Animate the rig with spring() and interpolate() by feeding `progress` and by moving its wrapper; keep the character featureless (no eyes, mouth, nose, or ears).',
].join('\n');
