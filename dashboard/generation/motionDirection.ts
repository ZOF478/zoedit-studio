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
    '- Continuous subtle idle motion for the whole scene duration: damped spring breathing, eased interpolate() drift, pulsing rings/halos, animated SVG path dashoffset, morphing blobs, or slow orbit particles. Use only damped spring() or smooth eased interpolate() curves for breathing and gestures. Ban high-frequency sine-wave oscillation, erratic shaking, and jitter. Motion must never freeze.',
    '- Sync as many subtle SceneSfx cues as the concrete visual events warrant; there is NO fixed cue-count cap. Choose the best-fitting sounds from the entire installed SFX library for text reveals, UI interactions, chart/data reveals, card/object entrances, impacts, risers, and mid-scene transitions. Never add unsolicited generic or loud success dings, achievement bells, or celebration fanfares at the ending unless the user prompt explicitly asks for one.',
    '- Keep choreography readable: each beat should reinforce the narration instead of adding random noise.',
    '',
    '## SCENE TRANSITIONS & GENTLE EXIT EASE (mandatory)',
    '- The composition already connects scenes with @remotion/transitions (16-frame spring transitions with slide/wipe/fade) and triggers the scene-to-scene whoosh. Never build a hard cut, a scene-to-scene transition component, or a transition reset inside a scene.',
    `- The composition adds ${transitionFrames} transition frames to every scene sequence so audio and captions stay frame-accurate. Always read props.durationInFrames for timing; the contentFrames value in the scene list is only the audio-length estimate.`,
    '- End every scene with a gentle 10-frame exit ease over the final 10 frames of props.durationInFrames: interpolate(frame, [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) and apply it to the content layer opacity plus a tiny translateY/scale. Elements must never freeze abruptly.',
    '- Keep the idle motion alive until that exit ease begins; do not stop animation early or shorten the scene to compensate for the transition overlap.',
    '- The composition owns all scene transitions, the transition whoosh, the voiceover, and captions. Never import a transition package. Subtle in-scene `<Audio>` cues from local `public/sfx` files are allowed at low volume; never duplicate the composition-owned transition whoosh, voiceover, or captions.',
  ].join('\n');
}

export const ICONS_AND_CHARACTERS_PROMPT = [
  '## ICONS, OBJECTS & ARTICULATED CHARACTERS (mandatory)',
  '- PRIMARY ICON RULE: use `@iconify/react` `{ Icon }` with exact `simple-icons:*` / `logos:*` brand ids and `solar:*` / `ph:*` UI ids. Never hand-draw a primitive icon or brand/store mark when Iconify has the exact one.',
  '- Use the installed icon libraries discovered in the inventory for every UI, tech, business, symbol, map, and brand icon. Import only what you use.',
  '- Use StickmanRig for standard character actions (walking, running, pointing, lifting, celebrating). When the narration needs a precise emotional micro-action, a clean inline SVG stickman is allowed if it follows the smart acting, minimalist expression, grounded motion, and spatial separation rules.',
  '- Draw devices, clocks, maps, charts, and diagrams with the installed map/chart/shape libraries or clean inline <svg> geometry. A reference-like object must be a crisp, deliberate shape, not a crude guessed placeholder.',
  '- Build depth with CSS transforms (translateZ/scale/opacity/blur) on plain divs instead of 2.5D helper components.',
].join('\n');

export const HIGH_CRAFT_VISUAL_SYSTEM_PROMPT = [
  '## HIGH-CRAFT VISUAL SYSTEM (mandatory — no wireframes, no empty skeletons)',
  '- ABSOLUTE BAN: never render empty gray placeholder bars, wireframe boxes, skeleton loaders, blank rounded rectangles, thin empty circles, or lorem/numberless UI chrome. A card, sheet, phone screen, browser window, dashboard, or diagram with no readable micro-content is a failed scene.',
  '- Every UI surface MUST contain crisp, domain-accurate micro-content in the selected video language: real-looking names, short labels, prices, dates, times, counts, percentages, unit values, chart ticks, menu rows, status text, buttons, and meaningful icons. If exact data is not supplied, invent plausible illustrative content that fits the topic and language — never use placeholders such as TIME, VALUE, ITEM, or gray lines.',
  '- Build realistic, layered material: `backdropFilter: "blur(16px) saturate(1.3)"` glassmorphism, 1px translucent borders, inset top highlight, soft multi-layer drop shadows, radial/ambient lighting, subtle grain or fine grid texture, and believable corner radii. Surfaces must feel designed, not like a wireframe.',
  '- Build three depth planes and animate them with different speeds: background atmosphere (gradient/mesh/orbs), midground floating surfaces/diagrams, and foreground focal UI/typography. Use translate/scale/opacity/blur parallax, never a flat single-plane composition.',
  '- Use expressive Remotion spring physics with explicit finite config values (`damping`, `stiffness`, `mass`) for entrances and state changes, and `interpolate()` with strictly increasing ranges plus `{ extrapolateLeft: "clamp", extrapolateRight: "clamp" }` for all timed values. Stagger related elements by `index * 12` frames.',
  '- Real UI craft beats abstraction: a realistic product sheet, device screen, chat/notification stack, checkout, or settings row with real microcopy is required when the story is about an app or UI. Do not draw a fake wireframe of it.',
  '- Screenshots supplied in `user-assets/` must be showcased in sleek device/browser frames with 3D perspective tilt, glass chrome, soft shadow, and subtle Ken Burns zoom/pan. Never cover an actual screenshot with an empty skeleton or replace it with a fake wireframe.',
  '- PROBLEM/CLUTTER/CHAOS scenes must show genuine multi-layered overlapping pop-ups, badges, banners, alerts, cards, and notifications with real readable content, jitter/stack/collide with spring physics, then shatter, scatter, or dissolve into particles as the resolution arrives. Never represent clutter as empty thin circles, blank boxes, or gray bars.',
  '- Feature/diagram scenes must show accurate anatomy and readable labels: correct chart axes and ticks, connected diagram nodes with text, believable app navigation, and coherent iconography from the installed icon libraries.',
  '- Ban generic filler layouts: no repeated top-left kicker + centered empty card. Each scene needs a bespoke visual engine matched to its narration.',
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
  'Supported poses: "lift" | "walk" | "run" | "point" | "celebrate" | "idle". Supported props: "barbell" | "none". `progress` is a 0..1 number that smoothly drives the current action (for example bar lift height, stride energy, or arm extension). Use useCurrentFrame() + interpolate()/spring() to compute progress over props.durationInFrames.',
  'When the narration needs a more specific micro-action than the rig offers, build a custom inline SVG stickman with the same clean proportions and animate it with damped spring()/interpolate(). Keep the figure iconic: no realistic nose, ears, or detailed eyes.',
].join('\n');

export const CHARACTER_POLICY_PROMPT = [
  '## CHARACTER POLICY (context-aware stickman acting)',
  '- If a human figure strengthens the beat, use `<StickmanRig />` from "../components/StickmanRig" when its poses fit, or a clean inline SVG stickman for the exact micro-action the narration demands. Never draw a realistic human.',
  '- Infer the emotion, intent, and action from each scene narration before coding: confident pitch, confusion, shock, persuasion, sadness, thinking, speaking, warning, celebration, or explanation. Then choose posture, weight shift, head tilt, gaze direction, and hand gestures that tell that micro-story.',
  '- Animate the figure with damped spring() and smooth interpolate() by feeding `progress` and moving its wrapper. Never use high-frequency sine oscillation, shaking, or jitter.',
].join('\n');

export const SMART_STICKMAN_ACTING_PROMPT = [
  '## CONTEXT-AWARE SMART STICKMAN ACTING (mandatory when a character appears)',
  '- No hardcoded pose defaults. Before coding a character, read the exact narration and infer: emotion, intent, action, energy level, and who the character is addressing.',
  '- Translate that inference into a specific body posture, weight shift, head tilt, shoulder angle, gaze, and hand gesture. Examples of decisions: a confident pitch leans forward with an open presenting palm; confusion tilts the head and scratches the temple; shock pulls the torso back with lifted forearms; persuasion opens both hands toward the viewer; sadness drops the shoulders and lets the arms hang; thinking rests a hand at the chin; speaking keeps the torso upright with small beat gestures.',
  '- Use at most 1–2 characters per scene. Give each a clear silhouette and a distinct acting idea; never duplicate the same neutral idle pose across consecutive scenes.',
  '- The character must react to nearby visual events (chart reveal, warning, CTA) with a deliberate gaze or gesture, not random motion.',
].join('\n');

export const MINIMAL_EXPRESSION_PROMPT = [
  '## MINIMALIST GEOMETRIC FACIAL CUES (smart & adaptive)',
  '- Keep the face clean and iconic. NEVER draw a realistic nose, ears, detailed eyes, teeth, or realistic anatomy.',
  '- You MAY add ultra-simple expressive vector strokes only when the emotion needs them: a small arc for a smile or frown, 1–2 brow lines for surprise or focus, a short angled line for concern, or a tiny circle/dot pair for eyes.',
  '- For speaking beats, use a minimal mouth line/arc that pulses gently with the narration timing (damped spring or eased interpolate) instead of a realistic mouth.',
  '- Facial cues must remain secondary to posture and gesture. If a cue adds clutter, remove it and let the body acting carry the emotion.',
  '- Never animate facial strokes with high-frequency shaking; use one calm spring entrance and a slow eased pulse.',
].join('\n');

export const GROUNDED_MOTION_PROMPT = [
  '## SMOOTH, GROUNDED MOTION — ZERO JITTER (mandatory)',
  '- Anchor the character’s feet cleanly on a ground/stage plane. Use a single baseline y and keep planted feet fixed unless the action is an intentional step, jump, or walk.',
  '- Animate every transition, breathing cycle, gesture, head tilt, and mouth pulse with damped `spring()` or smooth eased `interpolate()` curves. Never use high-frequency sine waves, random offsets, or erratic shaking.',
  '- Breathing should be one slow eased cycle per scene (for example 2–4 gentle cycles across durationInFrames), never a rapid vibration.',
  '- Anticipation and follow-through are allowed, but all motion must be damped and settle. No flicker, no per-frame random jitter, no sudden teleporting of limbs.',
].join('\n');
