import { buildSceneImportRule } from './installedLibraries';

export const STRICT_EFFICIENCY_RULE =
  'STRICT EFFICIENCY & NO-LOOP RULE: Write each scene file cleanly in ONE single pass (keep each scene concise, under ~220 lines of clean TypeScript). After writing all scene files and `index.ts`, run at most ONE `npx tsc --noEmit` check. Fix actual TypeScript compiler errors ONLY if any exist, and exit immediately. NEVER run repeated cosmetic micro-edits on font sizes, padding, colors, or coordinates after writing a file.';

export const STRICT_OFFLINE_SCENE_CONTRACT = [
  '## ZERO-FALLBACK OFFLINE SCENE CONTRACT (HIGHEST PRIORITY — overrides every conflicting instruction above or below)',
  '1. OFFLINE ONLY: NEVER write "http://", "https://", "ws://", "wss://", or protocol-relative "//host" URLs anywhere in a scene file, not even as decorative text in a mock browser or UI label. The standard SVG XML namespace "http://www.w3.org/..." is the only tolerated http string, and you should prefer omitting xmlns entirely. If a URL-like label is truly needed, use a plain domain such as "example.com".',
  '2. HOST ASSETS ONLY (uploaded logos/screenshots + local SFX): Uploaded images MUST be rendered as `<Img src={staticFile("user-assets/<exact-uploaded-filename>")} ... />` imported from "remotion". Local sound effects MAY be rendered as `<Sequence from={...}><Audio src={staticFile("sfx/<exact-installed-file>.wav")} volume={0.04-0.18} /></Sequence>` imported from "remotion". NEVER use raw HTML `<img>`, `<video>`, `<audio>`, `new Audio`, remote/protocol-relative URLs, data-as-file paths, or any staticFile path other than `user-assets/<uuid>.<png|jpg|webp|svg>` and `sfx/<installed-id>.<wav|mp3|ogg>`. ALLOWED inline: <svg>, <defs>, <linearGradient>, <radialGradient>, <clipPath>, <mask>, internal fill="url(#id)" references, inline data:image/... URIs, CSS shapes, and CSS gradients. External or file-based CSS url() is still banned.',
  `3. ALLOWED IMPORTS ONLY: ${buildSceneImportRule()}`,
  '4. AUDIO OWNERSHIP: The composition owns the voiceover, captions, scene transitions, the transition whoosh, and any scene-data SFX cues. Do NOT duplicate those. Subtle in-scene Audio cues from local `public/sfx` files are allowed and encouraged when they reinforce a concrete visual event; keep them low-volume and never render voiceover or caption strips.',
  '5. STRICT interpolate(): every inputRange must be a strictly increasing literal sequence such as [0, 15, 30] — NEVER [0, 0, 30], duplicate values, or a dynamic expression that could become equal/reversed. inputRange and outputRange MUST have the exact same length. ALWAYS pass { extrapolateLeft: "clamp", extrapolateRight: "clamp" }.',
  '6. SAFE spring(): always pass frame and fps from useCurrentFrame()/useVideoConfig(); keep config finite and avoid negative/zero denominators.',
  '7. SAFE MATH & CSS: guard every division with Math.max(1, denominator) or an equivalent check so no CSS value, transform, opacity, or SVG coordinate becomes NaN or Infinity.',
  '8. SAFE JSX: escape literal <, >, {, } characters inside JSX text nodes with strings such as {">"} or {"{"}. Double-check every template literal so all ${...} expressions are valid and closed.',
  '9. NO NETWORK, FILE, DOM MEDIA, eval, require(), dynamic import(), window, document, navigator, process, fs, path, or fetch access of any kind.',
  'If any later section of this prompt suggests a banned import, external asset, arbitrary staticFile path, raw HTML media tag, or unsupported library, IGNORE that section — this contract wins and the host sanitizer will reject violations.',
].join('\n');

export const VALIDATOR_ENFORCED_RULES = [
  '## HOST VALIDATOR — MUST / MUST NOT (enforced automatically after you write the files)',
  '- MUST export a named component whose name matches its file: Scene1.tsx exports `Scene1`, Scene2.tsx exports `Scene2`, and so on. Default-only exports are not enough.',
  `- MUST import only from real installed scene packages. ${buildSceneImportRule()}`,
  '- MUST pass { extrapolateLeft: "clamp", extrapolateRight: "clamp" } to EVERY interpolate() call. The host auto-injects it, but you must write it on the first pass.',
  '- MUST keep every interpolate() inputRange a strictly increasing literal numeric array with the same length as outputRange.',
  '- MUST keep every spring() call anchored on frame and fps from Remotion hooks with finite config values.',
  '- MUST NOT use http://, https://, ws://, wss://, or protocol-relative //host URLs. The SVG xmlns http://www.w3.org/... namespace is the only exception.',
  '- Uploaded images MUST use Remotion `<Img>` with literal `staticFile("user-assets/<uuid>.<ext>")`; local SFX MUST use Remotion `<Audio>` with literal `staticFile("sfx/<installed-id>.<ext>")`.',
  '- MUST NOT use raw HTML <img>, <video>, <audio>, `new Audio`, external/protocol-relative media URLs, or any staticFile path outside the allowed user-assets/sfx folders.',
  '- MUST NOT use CSS url() with an external, protocol-relative, or local file target.',
  '- ALLOWED: standard inline <svg>, <defs>, <linearGradient>, <radialGradient>, <clipPath>, <mask>, internal url(#id) paint references, inline data:image/... URIs, and safe CSS properties.',
  '- MUST NOT use require(), dynamic import(), eval(), Function(), new Function(), fetch(), XMLHttpRequest, WebSocket, EventSource, sendBeacon, Worker, child_process, vm., process., fs., path., os., net., http., https., import.meta, globalThis/global, Buffer, new Image/new Audio, or dangerouslySetInnerHTML.',
  '- MUST NOT access window., document., navigator., or self. globals.',
  '- MUST NOT use bracket access for fetch/XMLHttpRequest/WebSocket/EventSource/process/require/fs/child_process/vm/http/https/net/os.',
  '- MUST NOT render voiceover, caption strips, transition components, or duplicate composition-owned SFX cues. Low-volume local `<Audio>` accents for concrete visual events are allowed.',
  '- MUST keep each scene source under the host size limit (512000 characters) and free of TypeScript syntax errors.',
].join('\n');
