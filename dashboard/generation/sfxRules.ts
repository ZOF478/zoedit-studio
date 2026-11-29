import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from './installedLibraries';

export const SFX_DIR = path.join(PROJECT_ROOT, 'public', 'sfx');

export type SfxAsset = {
  id: string;
  file: string;
  durationSec: number;
  category: string;
};

export type SfxCategory =
  | 'whoosh'
  | 'pop'
  | 'click'
  | 'slide'
  | 'impact'
  | 'riser'
  | 'alert'
  | 'money'
  | 'toggle'
  | 'typing'
  | 'notification'
  | 'other';

const AUDIO_EXTENSIONS = new Set(['.wav', '.mp3', '.ogg', '.m4a', '.aac']);

const SFX_SOFT_MOOD =
  /(هادئ|تأمل|سكون|صمت|حزين|حنين|ذكرى|دافئ|calm|soft|quiet|reflective|emotional|memory|gentle|intimate)/i;

export const SFX_PIVOTAL_TYPES = new Set([
  'line-chart',
  'bar-chart',
  'circular-gauge',
  'stat-number',
  'warning-card',
  'comparison-box',
  'cta',
]);

export const SFX_AUTO_MATCH: Record<string, string> = {
  'title-hero': 'impact-soft',
  'stat-number': 'pop-soft',
  'comparison-box': 'whoosh-soft',
  'bar-chart': 'click-subtle',
  'line-chart': 'slide',
  'circular-gauge': 'impact-soft',
  'step-timeline': 'type-tick',
  'notification-card': 'click-subtle',
  'warning-card': 'impact-soft',
  'editorial-quote': 'whoosh-soft',
  'bullet-list': 'pop-soft',
  cta: 'click-subtle',
  custom: 'pop-soft',
  'generative-scene': 'whoosh-soft',
};

export const SFX_BY_TYPE: Record<string, string> = {
  'line-chart': 'slide',
  'bar-chart': 'whoosh-soft',
  'circular-gauge': 'impact-soft',
  'stat-number': 'whoosh-soft',
  'warning-card': 'impact-soft',
  'comparison-box': 'whoosh-soft',
  cta: 'click-subtle',
};

export const SILENT_SFX_BY_TYPE: Record<string, string[]> = {
  'title-hero': ['impact-soft', 'whoosh-soft', 'slide'],
  'stat-number': ['pop-soft', 'click-subtle', 'whoosh-soft'],
  'comparison-box': ['whoosh-soft', 'pop-soft', 'click-subtle'],
  'bar-chart': ['click-subtle', 'type-tick', 'whoosh-soft'],
  'line-chart': ['slide', 'whoosh-soft', 'impact-soft'],
  'circular-gauge': ['impact-soft', 'slide', 'pop-soft'],
  'step-timeline': ['type-tick', 'click-subtle', 'whoosh-soft'],
  'notification-card': ['click-subtle', 'pop-soft', 'type-tick'],
  'warning-card': ['impact-soft', 'whoosh-soft', 'slide'],
  'editorial-quote': ['whoosh-soft', 'slide', 'click-subtle'],
  'bullet-list': ['pop-soft', 'click-subtle', 'type-tick'],
  cta: ['click-subtle', 'pop-soft', 'slide'],
  custom: ['pop-soft', 'click-subtle', 'whoosh-soft'],
  'custom-tsx': ['whoosh-soft', 'click-subtle', 'slide'],
  'generative-scene': ['whoosh-soft', 'slide', 'pop-soft'],
};

export const SILENT_SFX_CALM = ['whoosh-soft', 'slide', 'click-subtle'];

export const FORBIDDEN_SFX_IDS = new Set(['ding-success', 'notification-chime']);
export { SFX_SOFT_MOOD };

function readWavDurationSec(filePath: string): number | null {
  try {
    const buffer = fs.readFileSync(filePath);
    if (
      buffer.length < 44 ||
      buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.toString('ascii', 8, 12) !== 'WAVE'
    ) {
      return null;
    }
    let offset = 12;
    let byteRate = 0;
    let dataSize = 0;
    while (offset + 8 <= buffer.length) {
      const chunkId = buffer.toString('ascii', offset, offset + 4);
      const chunkSize = buffer.readUInt32LE(offset + 4);
      const chunkStart = offset + 8;
      if (chunkId === 'fmt ' && chunkStart + 12 <= buffer.length) {
        byteRate = buffer.readUInt32LE(chunkStart + 8);
      }
      if (chunkId === 'data') {
        dataSize = Math.min(chunkSize, buffer.length - chunkStart);
        break;
      }
      offset = chunkStart + chunkSize + (chunkSize % 2);
    }
    if (!byteRate || !dataSize) return null;
    return Number((dataSize / byteRate).toFixed(3));
  } catch {
    return null;
  }
}

function categorizeSfx(id: string): SfxCategory {
  const value = id.toLowerCase();
  if (/(whoosh|swoosh|swish)/.test(value)) return 'whoosh';
  if (/(pop|bubble|blip)/.test(value)) return 'pop';
  if (/(click|tick|type|typing)/.test(value)) return 'typing';
  if (/(toggle|switch)/.test(value)) return 'toggle';
  if (/(slide|swoop)/.test(value)) return 'slide';
  if (/(riser|rise|build|sweep)/.test(value)) return 'riser';
  if (/(impact|hit|drop|bass|punch|thud)/.test(value)) return 'impact';
  if (/(alert|warning|error)/.test(value)) return 'alert';
  if (/(cash|coin|money|register)/.test(value)) return 'money';
  if (/(notify|notification|chime|bell|ding)/.test(value)) return 'notification';
  return 'other';
}

function discoverSfxAssets(sfxDir: string = SFX_DIR): SfxAsset[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(sfxDir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter(
      (entry) =>
        entry.isFile() &&
        AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()),
    )
    .map((entry) => {
      const file = entry.name;
      const id = path.basename(file, path.extname(file));
      const duration =
        path.extname(file).toLowerCase() === '.wav'
          ? readWavDurationSec(path.join(sfxDir, file))
          : null;
      return {
        id,
        file,
        durationSec: duration ?? 0.2,
        category: categorizeSfx(id),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export const SFX_ASSETS = discoverSfxAssets();
export const SFX_LIBRARY_IDS = SFX_ASSETS.map((asset) => asset.id);
export const SFX_LIBRARY_LIST = SFX_LIBRARY_IDS.join(', ');
export const SFX_CATALOG_IDS = new Set(SFX_LIBRARY_IDS);

export function buildSfxLibraryPrompt(fps: number): string {
  const frameMs = 1000 / Math.max(1, Math.round(fps));
  const lines = SFX_ASSETS.map(
    (asset) =>
      `- ${asset.id} [${asset.category}] ${asset.durationSec.toFixed(2)}s (${asset.file})`,
  );
  return [
    '## INSTALLED SOUND-EFFECTS LIBRARY (dynamically discovered, use it fully and contextually)',
    `The host scanned public/sfx and found ${SFX_ASSETS.length} local audio assets. Complete library: ${SFX_LIBRARY_LIST}.`,
    ...lines,
    '',
    '## FRAME-ACCURATE SFX PAIRING (mandatory)',
    `- The video runs at ${Math.max(1, Math.round(fps))}fps, so one frame is ${frameMs.toFixed(2)}ms. Compute every sfxCues frameOffset as Math.round(seconds * fps) relative to the scene start.`,
    '- Attach cues to concrete visual events, not arbitrary timestamps: card/object entrance on the first spring frame, text reveal on the first typed word, chart draw on the stroke start, marker/step reveal on its spring delay, camera impact on the push-in peak, and scene/mid-scene transition on the wipe/slide midpoint.',
    '- For multi-step reveals, stagger cues on the same beat grid as the animation delays (for example index * 12 frames) so audio and motion stay frame-locked.',
    '- Keep every cue at least 6 frames after scene start and at least 12 frames before the scene exits. Layer as many distinct cues as the visual actions warrant, but keep the mix subtle and below narration.',
    '- Choose short cues for UI ticks/clicks/pops and longer cues for whooshes, risers, impacts, and transitions. Never use a cue longer than the action it supports.',
    '- Only negative sound rule: do NOT add unsolicited loud/cheesy victory chimes, achievement bells, or celebratory fanfares at the very end unless the user prompt explicitly asks for one.',
  ].join('\n');
}
