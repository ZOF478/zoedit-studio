import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type Server as HttpServer } from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { GoogleGenAI } from '@google/genai';
import { isNightMoodText } from '../src/utils/wcagPalette';
import {
  buildStaggeredSfxCues,
  normalizeSfxCues,
} from '../src/utils/sfxCues';
import {
  buildInstalledLibrariesPrompt,
  buildSceneImportRule,
} from './generation/installedLibraries';
import {
  ABSOLUTEFILL_LAYOUT_RULES,
  CHART_GEOMETRY_RULES,
  cleanBrollPromptSection,
  DIRECTION_ALIGNMENT_RULES,
  LAYOUT_VISUAL_QUALITY_CONTRACT,
  STRICT_CENTERING_RULES,
  defaultSplitDirection,
  buildNonOverlapRules,
  buildRespectSafeZoneSection,
  buildSafeLayoutSection,
  buildSplitScreenPlanRule,
  buildSplitScreenRules,
} from './generation/layoutRules';
import {
  ADAPTIVE_COLOR_RULE,
  resolveSceneColors,
} from './generation/colorRules';
import {
  FORBIDDEN_SFX_IDS,
  SFX_AUTO_MATCH,
  SFX_BY_TYPE,
  SFX_CATALOG_IDS,
  SFX_LIBRARY_LIST,
  SFX_PIVOTAL_TYPES,
  SFX_SOFT_MOOD,
  SILENT_SFX_BY_TYPE,
  SILENT_SFX_CALM,
  buildSfxCodePrompt,
  buildSfxLibraryPrompt,
} from './generation/sfxRules';
import {
  CHARACTER_POLICY_PROMPT,
  GROUNDED_MOTION_PROMPT,
  HIGH_CRAFT_2D_MOTION_PROMPT,
  HIGH_CRAFT_VISUAL_SYSTEM_PROMPT,
  ICONS_AND_CHARACTERS_PROMPT,
  MINIMAL_EXPRESSION_PROMPT,
  SMART_STICKMAN_ACTING_PROMPT,
  STICKMAN_RIG_PROMPT,
  buildCreativeDirectionPrompt,
  sceneArtDirection,
  visualArchetype,
} from './generation/motionDirection';
import {
  STRICT_EFFICIENCY_RULE,
  STRICT_OFFLINE_SCENE_CONTRACT,
  VALIDATOR_ENFORCED_RULES,
} from './generation/sceneContracts';
import type { SfxCue } from '../src/types';
import {
  extractGeneratedTsxCode,
  injectInterpolateClamp,
  isValidGeneratedComponentName,
  sanitizeGeneratedTsx,
  type GeneratedSourceSanitizeOptions,
} from './sceneSanitizer';
import {
  DEFAULT_VIDEO_LANGUAGE,
  getVideoLanguage,
  normalizeVideoLanguage,
  videoLanguageName,
} from './src/types/languages';
import {
  clampVoiceSpeed,
  estimateWordTimings,
  getPiperCatalog,
  listEdgeVoices,
  normalizeVoiceProvider,
  synthesizeEdge,
  synthesizeElevenLabsWithTimestamps,
  synthesizePiper,
  VOICES_DIR,
  type TtsWordTiming,
  type VoiceProviderId,
} from './tts/providers';
import {
  buildUserAssetPromptLines,
  deleteUserAsset,
  ensureUserAssetsDir,
  listUserAssets,
  normalizeUserAssets,
  saveUserAssetUpload,
  updateUserAssetMeta,
  USER_ASSET_MAX_BYTES,
  USER_ASSETS_DIR,
  type UserAssetPayload,
} from './userAssets';
import {
  buildLocalMapDatasetPrompt,
  ensureMapDatasetsDir,
  listMapDatasets,
  MAP_DATASETS_DIR,
} from './mapDatasets';
import { resolveApiConfig } from './api/config';
import { createApiLogger } from './api/logger';
import { createStudioApiRuntime } from './api/runtime';
import type {
  ApiJobType,
  StudioAssetsPayload,
  StudioCore,
  StudioJobHooks,
  StudioJobResult,
  StudioProjectsPayload,
} from './api/types';
import { isApiSurfacePath } from './api/validation';
import { getLibraryInventory } from './generation/installedLibraries';

const DASHBOARD_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(DASHBOARD_DIR, '..');
const LOCAL_BIN_DIR = path.join(PROJECT_ROOT, 'node_modules', '.bin');

process.env.PATH = [LOCAL_BIN_DIR, process.env.PATH].filter(Boolean).join(path.delimiter);
const DATA_FILE = path.join(PROJECT_ROOT, 'src', 'data.json');
const AUDIO_DIR = path.join(PROJECT_ROOT, 'public', 'audio');
const SFX_DIR = path.join(PROJECT_ROOT, 'public', 'sfx');
const OUT_DIR = path.join(PROJECT_ROOT, 'out');
const REMOTION_ENTRY = path.join(PROJECT_ROOT, 'src', 'index.ts');
const PROJECT_REQUIRE = createRequire(path.join(PROJECT_ROOT, 'package.json'));
const DASHBOARD_REQUIRE = createRequire(path.join(DASHBOARD_DIR, 'package.json'));
const GENERATED_DIR = path.join(PROJECT_ROOT, 'src', 'generated');
const GENERATED_REGISTRY_FILE = path.join(GENERATED_DIR, 'index.ts');
const GENERATED_FILE_PATTERN = /^(?:CustomScene_[A-Za-z0-9_]+|Scene\d+)$/;
const ZOEDIT_HOME_DIR = path.join(os.homedir(), '.zoedit-studio');
const LEGACY_HOME_DIR = path.join(os.homedir(), ['.zof', 'studio'].join('-'));
const SETTINGS_FILE = path.join(ZOEDIT_HOME_DIR, 'settings.json');
const CURRENT_PROJECT_FILE = path.join(ZOEDIT_HOME_DIR, 'current-project.json');
const UI_PREFERENCES_FILE = path.join(ZOEDIT_HOME_DIR, 'ui-preferences.json');
const STUDIO_LOG_FILE = path.join(ZOEDIT_HOME_DIR, 'remotion-studio.log');
const USAGE_FILE = path.join(ZOEDIT_HOME_DIR, 'usage.json');

// Preserve keys and usage for users upgrading from the pre-rebrand state folder.
try {
  if (!fs.existsSync(ZOEDIT_HOME_DIR) && fs.existsSync(LEGACY_HOME_DIR)) {
    fs.cpSync(LEGACY_HOME_DIR, ZOEDIT_HOME_DIR, { recursive: true });
  }
} catch {
  // Migration is best-effort; a fresh state folder is always created later.
}
const SCENE_CACHE_DIR = path.join(OUT_DIR, 'scene-cache');
const SCENE_CACHE_INDEX_FILE = path.join(SCENE_CACHE_DIR, 'index.json');
const MEDIA_TITLES_FILE = path.join(OUT_DIR, 'media-titles.json');
const TRANSITION_DURATION_IN_FRAMES = 16;

dotenv.config({ path: path.join(PROJECT_ROOT, '.env'), quiet: true });
dotenv.config({ path: path.join(DASHBOARD_DIR, '.env'), quiet: true });

type AiProviderId = 'opencode-free' | 'deepseek' | 'openrouter' | 'kieai' | 'custom';

interface SessionKeys {
  openrouterKey?: string;
  deepseekKey?: string;
  kieaiKey?: string;
  elevenlabsKey?: string;
  customProviderKey?: string;
  updatedAt: number;
}

interface StudioSettings {
  openrouterKey: string;
  deepseekKey: string;
  kieaiKey: string;
  elevenlabsKey: string;
  customProviderName: string;
  customProviderKey: string;
  customProviderBaseUrl: string;
  aiProvider: AiProviderId;
  aiModel: string;
  voiceProvider: VoiceProviderId;
  voiceId: string;
  voiceModelId: string;
  voiceStability: number;
  voiceSimilarityBoost: number;
  voiceStyle: number;
  voiceSpeakerBoost: boolean;
  voiceSpeed: number;
  visualStyle: string;
  aspectRatio: string;
  fps: number;
  scriptLanguage: string;
  scriptDepth: string;
  creativeCodeMode: string;
  scriptPacing: string;
  captionAnimationStyle: string;
  captionColors: RenderCaptionColors;
  captionBottomOffset: number;
  captionSize: number;
  wordsPerScreen: string;
  captionsEnabled: boolean;
  respectSafeZone: boolean;
  brandKit: RenderBrandKit;
  sfxEnabled: boolean;
  sfxVolume: number;
  sfxMode: 'auto' | 'manual';
  backgroundPreset: string;
  updatedAt: number;
}

interface AiProviderDescriptor {
  id: AiProviderId;
  label: string;
  description: string;
  requiresKey: boolean;
  configured?: boolean;
}

interface AiModelDescriptor {
  id: string;
  label: string;
  provider: AiProviderId;
  providerLabel: string;
  note: string;
  isFree: boolean;
  upstream?: 'openrouter' | 'deepseek' | 'kieai' | 'custom';
}

interface OpenCodeModelEntry {
  id: string;
  label: string;
  providerId: string;
  providerLabel: string;
}

interface OpenCodeInspection {
  configPaths: string[];
  authPaths: string[];
  configFound: boolean;
  authFound: boolean;
  providers: string[];
  models: OpenCodeModelEntry[];
  keys: Record<string, string>;
}

interface ResolvedApiKeys {
  openrouterKey: string;
  deepseekKey: string;
  kieaiKey: string;
  elevenlabsKey: string;
  customProviderName: string;
  customProviderKey: string;
  customProviderBaseUrl: string;
}

interface UsageCounters {
  aiInputTokens: number;
  aiOutputTokens: number;
  aiCalls: number;
  aiUsd: number;
  aiModel: string;
  ttsCharacters: number;
  ttsCalls: number;
  ttsUsd: number;
  visualCalls: number;
  visualUsd: number;
  renderedFrames: number;
  renderJobs: number;
  renderUsd: number;
}

interface UsageStore {
  version: 1;
  projectId: string;
  project: UsageCounters;
  allTime: UsageCounters;
  updatedAt: number;
}

type UsageDelta = Partial<Omit<UsageCounters, 'aiModel'>> & { aiModel?: string };

const ELEVENLABS_USD_PER_CHAR = 0.0003;

type SceneLayout = 'split' | 'stacked' | 'overlay' | 'centered';

type CameraMove = 'slow-zoom-in' | 'slow-zoom-out' | 'pan-left' | 'pan-right' | 'push-in' | 'static';

interface RenderScenePayload {
  id: string;
  title: string;
  narration: string;
  pose: string;
  visualType: string;
  visualLabel: string;
  visualValue: string;
  visualPrompt?: string;
  visualSvg?: string;
  audioDataUrl?: string;
  audioSrc?: string;
  audioDuration?: number;
  wordTimings?: TtsWordTiming[];
  sfxId?: string;
  sfxPrompt?: string;
  sfxAt?: number;
  sfxCues?: SfxCue[];
  layout?: SceneLayout;
  camera?: CameraMove;
  background?: string;
  backgroundPreset?: string;
  visualKeywords?: string[];
  motif?: string;
  showCharacter?: boolean;
  generatedComponent?: string;
  customCodeBrief?: string;
  characters?: Array<{
    pose?: string;
    side?: 'left' | 'right';
    accessory?: 'none' | 'tie' | 'badge';
    label?: string;
    scale?: number;
    enabled?: boolean;
  }>;
  characterLayout?: 'side-by-side' | 'top-bottom';
  ambientScene?: string;
  durationSec: number;
  durationInFrames?: number;
}

type WatermarkPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

interface RenderBrandKit {
  accentColor: string;
  bgColor: string;
  textColor: string;
  primaryColor: string;
  secondaryColor: string;
  watermark: string;
  watermarkEnabled: boolean;
  watermarkPosition: WatermarkPosition;
  watermarkSize: number;
}

type CaptionColorSource =
  | 'background'
  | 'text'
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'custom';

interface RenderCaptionColors {
  background: string;
  text: string;
  highlight: string;
  backgroundSource: CaptionColorSource;
  textSource: CaptionColorSource;
  highlightSource: CaptionColorSource;
}

interface ProjectStatePayload {
  topic: string;
  scenes: RenderScenePayload[];
  userAssets?: UserAssetPayload[];
  aiProvider: AiProviderId;
  aiModel: string;
  voiceProvider: VoiceProviderId;
  voiceId: string;
  voiceModelId: string;
  voiceStability: number;
  voiceSimilarityBoost: number;
  voiceStyle: number;
  voiceSpeakerBoost: boolean;
  voiceSpeed: number;
  voiceoverEnabled: boolean;
  cleanBrollMode: boolean;
  visualStyle: string;
  aspectRatio: string;
  fps: number;
  scriptLanguage: string;
  scriptDepth: string;
  creativeCodeMode: string;
  scriptPacing: string;
  captionAnimationStyle: string;
  captionColors: RenderCaptionColors;
  captionBottomOffset: number;
  captionSize: number;
  wordsPerScreen: string;
  captionsEnabled: boolean;
  respectSafeZone: boolean;
  brandKit: RenderBrandKit;
  sfxEnabled: boolean;
  sfxVolume: number;
  sfxMode: 'auto' | 'manual';
  backgroundPreset: string;
  selectedSceneId?: string;
  fallbackScenes?: number[];
  updatedAt: number;
}

interface RenderJob {
  id: string;
  createdAt: number;
  scenes: RenderScenePayload[];
  visualStyle: string;
  aspectRatio: string;
  fps: number;
  voiceoverEnabled: boolean;
  cleanBrollMode: boolean;
  voiceProvider: VoiceProviderId;
  voiceId: string;
  modelId: string;
  voiceStability: number;
  voiceSimilarityBoost: number;
  voiceStyle: number;
  voiceSpeakerBoost: boolean;
  voiceSpeed: number;
  sfxEnabled: boolean;
  sfxVolume: number;
  sfxMode: 'auto' | 'manual';
  backgroundPreset: string;
  brandKit: RenderBrandKit;
  scriptLanguage: string;
  scriptDepth: string;
  creativeCodeMode: string;
  scriptPacing: string;
  captionAnimationStyle: string;
  captionColors: RenderCaptionColors;
  captionBottomOffset: number;
  captionSize: number;
  wordsPerScreen: string;
  captionsEnabled: boolean;
  respectSafeZone: boolean;
  enable25D: boolean;
  elevenlabsKey: string;
  uiLanguage: UiLanguage;
  title?: string;
  outputName?: string;
  userAssets?: UserAssetPayload[];
  masterPrompt?: string;
  tweakInstruction?: string;
  tweakTargetSceneIndex?: number;
  tweakTargetSceneIndexes?: number[];
  fixMode?: boolean;
  targetDuration?: ExportTargetDuration;
  fallbackUsed?: boolean;
  fallbackReason?: string;
  fallbackScenes?: number[];
  audioPrepared?: boolean;
  usage?: { ttsCharacters: number; ttsCalls: number; ttsUsd: number };
  status: 'queued' | 'rendering' | 'completed' | 'error' | 'cancelled';
  outputFile?: string;
  outputPath?: string;
  outputSize?: number;
  error?: string;
  videoData?: ParentVideoData;
}

interface SceneAudioCacheEntry {
  hash: string;
  audioSrc: string;
  audioDuration?: number;
  wordTimings?: TtsWordTiming[];
  updatedAt: number;
}

interface SceneSegmentCacheEntry {
  hash: string;
  file: string;
  startFrame: number;
  endFrame: number;
  durationSec: number;
  updatedAt: number;
}

interface SceneArtifactCacheStore {
  version: 1;
  audio: Record<string, SceneAudioCacheEntry>;
  segments: Record<string, SceneSegmentCacheEntry>;
}

type ParentScene = {
  id: string;
  kicker?: string;
  title: string;
  subtitle?: string;
  caption?: string;
  duration: number;
  durationInFrames?: number;
  audioSrc?: string;
  audioDuration?: number;
  wordTimings?: TtsWordTiming[];
  sfxSrc?: string;
  sfxAt?: number;
  sfxCues?: SfxCue[];
  layout?: SceneLayout;
  camera?: CameraMove;
  background?: string;
  backgroundPreset?: string;
  character?: {
    pose: string;
    side: 'left' | 'right';
    accessory: string;
    enabled?: boolean;
  };
  characters?: Array<{
    pose: string;
    side: 'left' | 'right';
    accessory: string;
    label?: string;
    scale?: number;
    enabled?: boolean;
  }>;
  characterLayout?: 'side-by-side' | 'top-bottom';
  ambientScene?: string;
  generatedComponent?: string;
  elements: Array<Record<string, unknown>>;
};

type ParentVideoData = {
  meta: { title: string; topic: string; description: string };
  width: number;
  height: number;
  fps: number;
  durationInFrames?: number;
  style: string;
  script_language: string;
  user_assets?: UserAssetPayload[];
  language?: string;
  script_depth?: string;
  creative_code_mode?: string;
  script_pacing?: string;
  respect_safe_zone?: boolean;
  caption?: {
    animation_style: string;
    words_per_screen: number | 'auto';
    lead_in: number;
    colors?: {
      background: string;
      text: string;
      highlight: string;
    };
    bottom_offset?: number;
    size?: number;
    enabled?: boolean;
  };
  brand_kit: Record<string, string | number | boolean>;
  sfx?: { enabled: boolean; volume: number };
  scenes: ParentScene[];
};

interface ElevenLabsModelItem {
  model_id: string;
  name: string;
  description: string;
  latencyBadge: string;
  qualityBadge: string;
  languages?: string[];
}

interface ElevenLabsVoiceItem {
  voice_id: string;
  name: string;
  gender: 'male' | 'female' | 'neutral';
  language: string;
  languages: string[];
  accent: string;
  tone: string;
  category: string;
  preview_url: string | null;
  description: string;
  source?: 'personal' | 'library';
}

const PORT = Number(process.env.PORT) || 4789;
const HOST = process.env.HOST || '127.0.0.1';
const REMOTION_STUDIO_RENDER_PORT = 9578;
const REMOTION_STUDIO_UI_PORT = Number(process.env.REMOTION_STUDIO_PORT) || 3333;
const OPENCODE_RUN_TIMEOUT_MS = 600000;
const SECRET_ENV_KEYS = [
  'OPENROUTER_API_KEY',
  'DEEPSEEK_API_KEY',
  'KIEAI_API_KEY',
  'KIE_API_KEY',
  'ELEVENLABS_API_KEY',
  'GEMINI_API_KEY',
  'CUSTOM_PROVIDER_KEY',
] as const;
const RENDER_STALL_TIMEOUT_MS = 120_000;
const RENDER_STALL_CHECK_INTERVAL_MS = 5_000;
const VISUAL_QUALITY_CONTRACT = [
  LAYOUT_VISUAL_QUALITY_CONTRACT,
  ADAPTIVE_COLOR_RULE,
].join('\n\n');

const IS_PROD = process.env.NODE_ENV === 'production';
const IS_LOOPBACK_BIND = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(HOST);

const sessionKeyStore = new Map<string, SessionKeys>();
const renderJobs = new Map<string, RenderJob>();

const ALLOWED_LOCAL_ORIGINS = new Set([
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  `http://${HOST}:${PORT}`,
]);

const ALLOWED_HOSTS = new Set([
  `localhost:${PORT}`,
  `127.0.0.1:${PORT}`,
  `[::1]:${PORT}`,
]);

const ALLOWED_STATE_ORIGINS = new Set([
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  `http://[::1]:${PORT}`,
]);

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function buildChildEnv(stripSecrets = false): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (stripSecrets) {
    for (const key of SECRET_ENV_KEYS) delete env[key];
  }
  return env;
}

const OPENROUTER_MODEL_MAP: Record<string, string> = {
  'deepseek/deepseek-v4.1-flash': 'deepseek/deepseek-v4.1-flash:free',
  'z-ai/glm-5.3-flash': 'z-ai/glm-5.3-flash:free',
  'anthropic/claude-3.5-sonnet': 'anthropic/claude-3.5-sonnet',
  'google/gemini-2.5-flash': 'google/gemini-2.5-flash',
};

const AI_PROVIDERS: AiProviderDescriptor[] = [
  {
    id: 'opencode-free',
    label: 'OpenCode Free Models',
    description: 'Free OpenCode-compatible models routed through available OpenRouter/OpenCode credentials.',
    requiresKey: false,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    description: 'Direct DeepSeek API using the saved key or the key detected from OpenCode auth.',
    requiresKey: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    description: 'OpenRouter hosted and :free models using your OpenRouter API key.',
    requiresKey: true,
  },
  {
    id: 'kieai',
    label: 'Kie.ai',
    description: 'Kie.ai OpenAI-compatible chat completions with your Kie.ai key.',
    requiresKey: true,
  },
  {
    id: 'custom',
    label: 'Custom Provider',
    description: 'Any OpenAI-compatible endpoint with a custom base URL and API key.',
    requiresKey: true,
  },
];

const FREE_MODELS: AiModelDescriptor[] = [
  {
    id: 'deepseek/deepseek-v4.1-flash:free',
    label: 'DeepSeek V4.1 Flash Free',
    provider: 'opencode-free',
    providerLabel: 'OpenCode Free Models',
    note: 'Fast free script drafting and structured JSON.',
    isFree: true,
    upstream: 'openrouter',
  },
  {
    id: 'xiaomi/mimo-v2.6-flash:free',
    label: 'MiMo V2.6 Flash Free',
    provider: 'opencode-free',
    providerLabel: 'OpenCode Free Models',
    note: 'Low-latency free model with strong multilingual output.',
    isFree: true,
    upstream: 'openrouter',
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    label: 'Nemotron 3.5 Super VL Free',
    provider: 'opencode-free',
    providerLabel: 'OpenCode Free Models',
    note: 'Free NVIDIA reasoning model for rich scene planning.',
    isFree: true,
    upstream: 'openrouter',
  },
  {
    id: 'z-ai/glm-4.5-air:free',
    label: 'GLM 4.5 Air Free',
    provider: 'opencode-free',
    providerLabel: 'OpenCode Free Models',
    note: 'Free balanced model with smooth Arabic and English dialogue.',
    isFree: true,
    upstream: 'openrouter',
  },
  {
    id: 'qwen/qwen3-235b-a22b:free',
    label: 'Qwen3 235B Free',
    provider: 'opencode-free',
    providerLabel: 'OpenCode Free Models',
    note: 'Free high-capacity OpenRouter model for detailed outlines.',
    isFree: true,
    upstream: 'openrouter',
  },
  {
    id: 'meta-llama/llama-4-maverick:free',
    label: 'Llama 4 Maverick Free',
    provider: 'opencode-free',
    providerLabel: 'OpenCode Free Models',
    note: 'Free OpenRouter model with broad general knowledge.',
    isFree: true,
    upstream: 'openrouter',
  },
  {
    id: 'mistralai/mistral-small-3.2-24b-instruct:free',
    label: 'Mistral Small 3.2 Free',
    provider: 'opencode-free',
    providerLabel: 'OpenCode Free Models',
    note: 'Free efficient model for concise scripts.',
    isFree: true,
    upstream: 'openrouter',
  },
];

const OPENROUTER_MODELS: AiModelDescriptor[] = [
  {
    id: 'anthropic/claude-3.5-sonnet',
    label: 'Claude 3.5 Sonnet',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    note: 'Premium creative writing and precise editing.',
    isFree: false,
    upstream: 'openrouter',
  },
  {
    id: 'google/gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    note: 'Fast structured JSON generation through OpenRouter.',
    isFree: false,
    upstream: 'openrouter',
  },
  {
    id: 'deepseek/deepseek-v4.1-flash:free',
    label: 'DeepSeek V4.1 Flash Free',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    note: 'OpenRouter free endpoint for DeepSeek V4.1 Flash.',
    isFree: true,
    upstream: 'openrouter',
  },
  {
    id: 'qwen/qwen3-235b-a22b:free',
    label: 'Qwen3 235B Free',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    note: 'OpenRouter free model with generous context.',
    isFree: true,
    upstream: 'openrouter',
  },
  {
    id: 'meta-llama/llama-4-maverick:free',
    label: 'Llama 4 Maverick Free',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    note: 'OpenRouter free model for general-purpose scripts.',
    isFree: true,
    upstream: 'openrouter',
  },
];

const KIEAI_MODELS: AiModelDescriptor[] = [
  {
    id: 'gpt-4o-mini',
    label: 'Kie.ai GPT-4o mini',
    provider: 'kieai',
    providerLabel: 'Kie.ai',
    note: 'Kie.ai chat completion model for concise multi-scene scripts.',
    isFree: false,
    upstream: 'kieai',
  },
  {
    id: 'deepseek-chat',
    label: 'Kie.ai DeepSeek Chat',
    provider: 'kieai',
    providerLabel: 'Kie.ai',
    note: 'Kie.ai hosted DeepSeek chat model.',
    isFree: false,
    upstream: 'kieai',
  },
];

const CUSTOM_MODELS: AiModelDescriptor[] = [
  {
    id: 'custom-model',
    label: 'Custom model',
    provider: 'custom',
    providerLabel: 'Custom Provider',
    note: 'Any model ID supported by your OpenAI-compatible endpoint.',
    isFree: false,
    upstream: 'custom',
  },
];

const ALL_AI_MODELS: AiModelDescriptor[] = [
  ...FREE_MODELS,
  ...OPENROUTER_MODELS,
  ...KIEAI_MODELS,
  ...CUSTOM_MODELS,
];

interface ProviderModelItem {
  id: string;
  label: string;
  provider: AiProviderId;
  providerLabel: string;
  note?: string;
  isFree: boolean;
  upstream?: 'openrouter' | 'deepseek' | 'kieai' | 'custom';
}

const PROVIDER_MODELS_TTL_MS = 15 * 60 * 1000;
const providerModelsCache = new Map<
  string,
  { fetchedAt: number; source: 'live' | 'curated'; models: ProviderModelItem[]; notice?: string }
>();

const normalizeProviderAlias = (raw: string): AiProviderId => {
  const value = raw.trim().toLowerCase();
  if (value === 'opencode' || value === 'opencode-free' || value === 'free') {
    return 'opencode-free';
  }
  if (value === 'kie' || value === 'kieai') return 'kieai';
  if (value === 'openrouter' || value === 'deepseek' || value === 'custom') {
    return value as AiProviderId;
  }
  return 'opencode-free';
};

const curatedProviderModels = (provider: AiProviderId): ProviderModelItem[] => {
  const source =
    provider === 'deepseek'
      ? []
      : provider === 'openrouter'
        ? OPENROUTER_MODELS
        : provider === 'kieai'
          ? KIEAI_MODELS
          : provider === 'custom'
            ? CUSTOM_MODELS
            : FREE_MODELS;
  return source.map((model) => ({
    id: model.id,
    label: model.label,
    provider: model.provider,
    providerLabel: model.providerLabel,
    note: model.note,
    isFree: model.isFree,
    upstream: model.upstream,
  }));
};

const providerLabelFor = (provider: AiProviderId): string =>
  AI_PROVIDERS.find((item) => item.id === provider)?.label || 'Provider';

function parseCustomProviderUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    hostname === '0.0.0.0' ||
    hostname === '::' ||
    hostname === 'metadata.google.internal' ||
    hostname === '100.100.100.200' ||
    /^169\.254\./.test(hostname) ||
    /^fe80:/i.test(hostname) ||
    /^::ffff:169\.254\./.test(hostname)
  ) {
    return null;
  }
  return parsed;
}

function cleanCustomProviderBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  return parseCustomProviderUrl(trimmed) ? trimmed.replace(/\/+$/, '') : '';
}

const customModelsEndpoint = (raw: string): string | null => {
  const trimmed = cleanCustomProviderBaseUrl(raw);
  if (!trimmed) return null;
  let base = trimmed.replace(/\/chat\/completions$/i, '');
  if (!/\/v\d+$/i.test(base)) base = `${base}/v1`;
  return `${base}/models`;
};

const parseModelPayload = (payload: unknown): Array<Record<string, unknown>> => {
  if (Array.isArray(payload)) {
    return payload.filter(
      (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'),
    );
  }
  if (!payload || typeof payload !== 'object') return [];
  const record = payload as Record<string, unknown>;
  for (const key of ['data', 'models', 'result']) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value.filter(
        (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'),
      );
    }
  }
  return [];
};

async function fetchProviderModelsLive(
  provider: AiProviderId,
  keys: ResolvedApiKeys,
): Promise<{ models: ProviderModelItem[]; notice?: string }> {
  const label = providerLabelFor(provider);
  let url = '';
  const headers: Record<string, string> = { Accept: 'application/json' };

  if (provider === 'openrouter') {
    if (!keys.openrouterKey) return { models: [] };
    url = 'https://openrouter.ai/api/v1/models';
    headers.Authorization = `Bearer ${keys.openrouterKey}`;
  } else if (provider === 'deepseek') {
    if (!keys.deepseekKey) return { models: [] };
    url = 'https://api.deepseek.com/models';
    headers.Authorization = `Bearer ${keys.deepseekKey}`;
  } else if (provider === 'kieai') {
    if (!keys.kieaiKey) return { models: [] };
    url = 'https://api.kie.ai/v1/models';
    headers.Authorization = `Bearer ${keys.kieaiKey}`;
  } else if (provider === 'custom') {
    if (!keys.customProviderKey || !keys.customProviderBaseUrl) return { models: [] };
    const endpoint = customModelsEndpoint(keys.customProviderBaseUrl);
    if (!endpoint) return { models: [] };
    url = endpoint;
    headers.Authorization = `Bearer ${keys.customProviderKey}`;
  } else {
    return { models: [] };
  }

  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
    if (!response.ok) {
      return { models: [], notice: `${label} HTTP ${response.status}` };
    }
    const payload = (await response.json()) as unknown;
    const entries = parseModelPayload(payload).slice(0, 500);
    const models: ProviderModelItem[] = [];
    const seen = new Set<string>();

    for (const entry of entries) {
      const id =
        typeof entry.id === 'string'
          ? entry.id
          : typeof entry.name === 'string'
            ? entry.name
            : typeof entry.model === 'string'
              ? entry.model
              : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const pricing =
        entry.pricing && typeof entry.pricing === 'object'
          ? (entry.pricing as Record<string, unknown>)
          : null;
      const parsePrice = (value: unknown): number => {
        if (typeof value === 'number') return value;
        if (typeof value !== 'string') return Number.NaN;
        const cleaned = value.replace(/[^0-9.+-]/g, '');
        return cleaned ? Number(cleaned) : Number.NaN;
      };
      const priceCandidates = [
        pricing?.prompt,
        pricing?.completion,
        pricing?.input,
        pricing?.output,
        pricing?.request,
        typeof entry.pricing === 'number' || typeof entry.pricing === 'string'
          ? entry.pricing
          : undefined,
        entry.price,
        entry.cost,
      ]
        .map(parsePrice)
        .filter((value) => Number.isFinite(value));
      const hasZeroPricing = priceCandidates.length > 0 && priceCandidates.every((value) => value <= 0);
      const isFree =
        id.endsWith(':free') ||
        entry.is_free === true ||
        entry.free === true ||
        entry.free_tier === true ||
        hasZeroPricing;
      const contextLength = Number(entry.context_length);
      const note =
        Number.isFinite(contextLength) && contextLength > 0
          ? `${new Intl.NumberFormat('en-US').format(contextLength)} ctx`
          : typeof entry.description === 'string'
            ? entry.description.slice(0, 90)
            : undefined;
      models.push({
        id,
        label:
          typeof entry.name === 'string' && entry.name.trim()
            ? entry.name.trim().slice(0, 120)
            : id,
        provider,
        providerLabel: label,
        note,
        isFree,
        upstream:
          provider === 'openrouter'
            ? 'openrouter'
            : provider === 'deepseek'
              ? 'deepseek'
              : provider === 'kieai'
                ? 'kieai'
                : 'custom',
      });
    }

    return { models };
  } catch {
    return { models: [], notice: `تعذر الاتصال بـ ${label} الآن.` };
  }
}

const DEFAULT_FREE_MODEL = FREE_MODELS[0].id;
const FREE_FALLBACK_MODELS = FREE_MODELS.map((model) => model.id);

const DEFAULT_ELEVENLABS_MODELS: ElevenLabsModelItem[] = [
  {
    model_id: 'eleven_multilingual_v2',
    name: 'Eleven Multilingual v2',
    description: 'دقة نطق عربية عالية ونبرة طبيعية للمحتوى الوثائقي والشروحات.',
    latencyBadge: 'جودة فائقة',
    qualityBadge: '29 لغة',
    languages: ['Arabic', 'English'],
  },
  {
    model_id: 'eleven_turbo_v2_5',
    name: 'Eleven Turbo v2.5',
    description: 'توازن مثالي بين سرعة التوليد ووضوح المخارج الصوتية.',
    latencyBadge: 'استجابة سريعة · ~250ms',
    qualityBadge: 'متوازن',
    languages: ['Arabic', 'English'],
  },
  {
    model_id: 'eleven_flash_v2_5',
    name: 'Eleven Flash v2.5',
    description: 'أسرع نموذج للتوليد الفوري ومعاينة المشاهد المتعددة.',
    latencyBadge: 'زمن فائق الانخفاض · ~75ms',
    qualityBadge: 'سرعة قصوى',
    languages: ['Arabic', 'English'],
  },
];

const DEFAULT_ELEVENLABS_VOICES: ElevenLabsVoiceItem[] = [
  {
    voice_id: 'pNInz6obpgDQGcFmaJgB',
    name: 'آدم — Adam',
    gender: 'male',
    language: 'Arabic',
    languages: ['Arabic'],
    accent: 'Standard',
    tone: 'وثائقي رزين',
    category: 'premade',
    preview_url: null,
    description: 'صوت رزين ومناسب للمحتوى التقني والشروحات التحليلية.',
    source: 'personal',
  },
  {
    voice_id: 'EXAVITQu4vr4xnSDxMaL',
    name: 'سارة — Sarah',
    gender: 'female',
    language: 'English',
    languages: ['English'],
    accent: 'American',
    tone: 'إخباري هادئ',
    category: 'premade',
    preview_url: null,
    description: 'نبرة هادئة ومتزنة لعرض الحقائق والمقارنات.',
    source: 'personal',
  },
  {
    voice_id: 'TX3LPaxmHKxFdv7VOQHJ',
    name: 'ليام — Liam',
    gender: 'male',
    language: 'English',
    languages: ['English'],
    accent: 'British',
    tone: 'حيوي سريع',
    category: 'premade',
    preview_url: null,
    description: 'إيقاع سريع وملائم لمقاطع الـ Reels القصيرة.',
    source: 'personal',
  },
  {
    voice_id: 'Xb7hH8MSUJpSbSDYk0k2',
    name: 'أليس — Alice',
    gender: 'female',
    language: 'English',
    languages: ['English'],
    accent: 'British',
    tone: 'تعليمي دافئ',
    category: 'premade',
    preview_url: null,
    description: 'مناسب للتبسيط العلمي والقصص التعليمية.',
    source: 'personal',
  },
];

function maskApiKey(key?: string): string {
  if (!key || key.length < 8) return '';
  return `${key.slice(0, 6)}••••${key.slice(-4)}`;
}

const DEFAULT_BRAND_KIT: RenderBrandKit = {
  accentColor: '#E77B40',
  bgColor: '#0B0F17',
  textColor: '#F8FAFC',
  primaryColor: '#38BDF8',
  secondaryColor: '#FBBF24',
  watermark: '@ZoeditStudio',
  watermarkEnabled: true,
  watermarkPosition: 'top-left',
  watermarkSize: 100,
};

const BACKGROUND_PRESET_IDS = [
  'animated-mesh',
  'kinetic-grid',
  'floating-orbs',
  'deep-wave',
  'particle-field',
  'editorial-paper',
  'neon-cyber',
  'ai-free',
] as const;

type BackgroundPresetId = (typeof BACKGROUND_PRESET_IDS)[number];

const SCENE_BACKGROUND_PRESETS = BACKGROUND_PRESET_IDS.filter(
  (preset): preset is Exclude<BackgroundPresetId, 'ai-free'> => preset !== 'ai-free',
);

const GENERATIVE_MOTIFS = ['orbit', 'network', 'flow', 'funnel', 'cycle', 'constellation'] as const;

function normalizeBackgroundPreset(value: unknown, fallback: BackgroundPresetId = 'ai-free'): BackgroundPresetId {
  return typeof value === 'string' && (BACKGROUND_PRESET_IDS as readonly string[]).includes(value)
    ? (value as BackgroundPresetId)
    : fallback;
}

const SCRIPT_DEPTH_VALUES = ['analytical', 'condensed', 'article'] as const;

function normalizeScriptDepth(value: unknown, fallback = 'analytical'): string {
  return typeof value === 'string' && (SCRIPT_DEPTH_VALUES as readonly string[]).includes(value)
    ? value
    : fallback;
}

type UiLanguage = 'ar' | 'en';

function normalizeUiLanguage(value: unknown, fallback: UiLanguage = 'ar'): UiLanguage {
  return value === 'en' || value === 'ar' ? value : fallback;
}

function uiText(job: Pick<RenderJob, 'uiLanguage'>, ar: string, en: string): string {
  return job.uiLanguage === 'en' ? en : ar;
}

function requestUiLanguage(req: Request): UiLanguage {
  const header = req.headers['x-zoedit-ui-lang'];
  const headerValue = Array.isArray(header) ? header[0] : header;
  const queryValue = req.query?.lang;
  const rawQuery = Array.isArray(queryValue) ? queryValue[0] : queryValue;
  return normalizeUiLanguage(rawQuery ?? headerValue, 'ar');
}

function requestUiText(req: Request, ar: string, en: string): string {
  return requestUiLanguage(req) === 'en' ? en : ar;
}

const CREATIVE_CODE_MODES = ['creative', 'fast'] as const;
const AMBIENT_SCENE_IDS = [
  'none',
  'night-room',
  'desk-lamp',
  'rain-window',
  'clock',
  'phone-notifications',
  'cozy-desk',
] as const;

function normalizeCreativeCodeMode(value: unknown, fallback = 'creative'): string {
  return typeof value === 'string' && (CREATIVE_CODE_MODES as readonly string[]).includes(value)
    ? value
    : fallback;
}

function normalizeAmbientScene(value: unknown): string | undefined {
  return typeof value === 'string' &&
    (AMBIENT_SCENE_IDS as readonly string[]).includes(value)
    ? value
    : undefined;
}

function normalizeSceneCharacters(
  raw: unknown,
): RenderScenePayload['characters'] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const validPoses = new Set([
    'idle',
    'walking',
    'explaining',
    'thinking',
    'shocked',
    'happy',
    'sad',
    'pointing',
    'celebrating',
    'idea',
    'facepalm',
  ]);
  const characters = raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, 3)
    .map((item) => {
      const pose = typeof item.pose === 'string' && validPoses.has(item.pose) ? item.pose : 'idle';
      const side: 'left' | 'right' | undefined =
        item.side === 'left' ? 'left' : item.side === 'right' ? 'right' : undefined;
      const accessory: 'none' | 'tie' | 'badge' =
        item.accessory === 'tie'
          ? 'tie'
          : item.accessory === 'badge'
            ? 'badge'
            : 'none';
      const label =
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim().slice(0, 48)
          : undefined;
      const scaleRaw = Number(item.scale);
      const scale = Number.isFinite(scaleRaw)
        ? Math.min(1.6, Math.max(0.4, Number(scaleRaw.toFixed(2))))
        : undefined;
      return {
        pose,
        ...(side ? { side } : {}),
        accessory,
        ...(label ? { label } : {}),
        ...(scale !== undefined ? { scale } : {}),
        enabled: item.enabled !== false,
      };
    });
  return characters.length > 0 ? characters : undefined;
}

const SCRIPT_PACING_VALUES = ['fast', 'balanced', 'auto'] as const;
const CAPTION_ANIMATION_STYLE_VALUES = [
  'auto',
  'word-by-word',
  'karaoke',
  'static',
  'word-pop-glow',
  'dynamic-karaoke',
  'smooth-chunk-slide',
  'kinetic-typewriter',
] as const;
const DEFAULT_CAPTION_BOTTOM_OFFSET = 20;
const DEFAULT_CAPTION_SIZE = 100;
const CAPTION_SIZE_MIN = 70;
const CAPTION_SIZE_MAX = 150;
const CAPTION_COLOR_SOURCES = [
  'background',
  'text',
  'primary',
  'secondary',
  'accent',
  'custom',
] as const;
const DEFAULT_CAPTION_COLORS: RenderCaptionColors = {
  background: DEFAULT_BRAND_KIT.primaryColor,
  text: DEFAULT_BRAND_KIT.textColor,
  highlight: DEFAULT_BRAND_KIT.accentColor,
  backgroundSource: 'primary',
  textSource: 'text',
  highlightSource: 'accent',
};
const WORDS_PER_SCREEN_VALUES = ['auto', '2', '3', '4', '5'] as const;

function normalizeScriptPacing(value: unknown, fallback = 'fast'): string {
  return typeof value === 'string' && (SCRIPT_PACING_VALUES as readonly string[]).includes(value)
    ? value
    : fallback;
}

function normalizeCaptionAnimationStyle(value: unknown, fallback = 'auto'): string {
  return typeof value === 'string' &&
    (CAPTION_ANIMATION_STYLE_VALUES as readonly string[]).includes(value)
    ? value
    : fallback;
}

function normalizeWordsPerScreen(value: unknown, fallback = 'auto'): string {
  const raw = typeof value === 'number' ? String(value) : value;
  return typeof raw === 'string' && (WORDS_PER_SCREEN_VALUES as readonly string[]).includes(raw)
    ? raw
    : fallback;
}

function normalizeVisualStyleValue(value: unknown, fallback = 'stickman'): string {
  const style = cleanSettingString(value, 32).toLowerCase();
  if (style === 'modern-dark' || style === 'modern_dark') return 'modern-dark';
  if (style === 'editorial-clean' || style === 'editorial_clean') return 'editorial-clean';
  if (style === 'smart-mix' || style === 'smart_mix') return 'smart-mix';
  if (style === 'stickman') return 'stickman';
  return fallback;
}

function parentCaptionStyle(value: string): string {
  switch (value) {
    case 'word-by-word':
    case 'word-pop-glow':
      return 'word_by_word';
    case 'karaoke':
    case 'dynamic-karaoke':
      return 'karaoke';
    case 'static':
    case 'smooth-chunk-slide':
      return 'static';
    case 'kinetic-typewriter':
      return 'kinetic_typewriter';
    default:
      return 'auto';
  }
}

function normalizeCaptionColorSource(
  value: unknown,
  fallback: CaptionColorSource,
): CaptionColorSource {
  return typeof value === 'string' &&
    (CAPTION_COLOR_SOURCES as readonly string[]).includes(value)
    ? (value as CaptionColorSource)
    : fallback;
}

function captionColorFromSource(
  source: CaptionColorSource,
  brandKit: RenderBrandKit,
): string {
  switch (source) {
    case 'background':
      return brandKit.bgColor;
    case 'text':
      return brandKit.textColor;
    case 'secondary':
      return brandKit.secondaryColor;
    case 'accent':
      return brandKit.accentColor;
    case 'primary':
    default:
      return brandKit.primaryColor;
  }
}

function normalizeCaptionColors(
  raw: unknown,
  brandKit: RenderBrandKit = DEFAULT_BRAND_KIT,
): RenderCaptionColors {
  const record = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hasExplicitColor = (value: unknown): boolean =>
    typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim());
  const backgroundSource = normalizeCaptionColorSource(
    record.backgroundSource,
    hasExplicitColor(record.background) ? 'custom' : 'primary',
  );
  const textSource = normalizeCaptionColorSource(
    record.textSource,
    hasExplicitColor(record.text) ? 'custom' : 'text',
  );
  const highlightSource = normalizeCaptionColorSource(
    record.highlightSource,
    hasExplicitColor(record.highlight) ? 'custom' : 'accent',
  );
  return {
    background:
      backgroundSource === 'custom'
        ? colorSetting(record.background, brandKit.primaryColor)
        : captionColorFromSource(backgroundSource, brandKit),
    text:
      textSource === 'custom'
        ? colorSetting(record.text, brandKit.textColor)
        : captionColorFromSource(textSource, brandKit),
    highlight:
      highlightSource === 'custom'
        ? colorSetting(record.highlight, brandKit.accentColor)
        : captionColorFromSource(highlightSource, brandKit),
    backgroundSource,
    textSource,
    highlightSource,
  };
}

function normalizeCaptionBottomOffset(
  value: unknown,
  fallback = DEFAULT_CAPTION_BOTTOM_OFFSET,
): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(40, Math.max(10, Math.round(numeric)));
}

function normalizeCaptionSize(
  value: unknown,
  fallback = DEFAULT_CAPTION_SIZE,
): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(
    CAPTION_SIZE_MAX,
    Math.max(CAPTION_SIZE_MIN, Math.round(numeric)),
  );
}

function parentWordsPerScreen(value: string): number | 'auto' {
  const numeric = Number.parseInt(value, 10);
  return Number.isFinite(numeric) && numeric >= 2 && numeric <= 5 ? numeric : 'auto';
}

const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  openrouterKey: '',
  deepseekKey: '',
  kieaiKey: '',
  elevenlabsKey: '',
  customProviderName: '',
  customProviderKey: '',
  customProviderBaseUrl: '',
  aiProvider: 'opencode-free',
  aiModel: DEFAULT_FREE_MODEL,
  voiceProvider: 'elevenlabs',
  voiceId: 'pNInz6obpgDQGcFmaJgB',
  voiceModelId: 'eleven_multilingual_v2',
  voiceStability: 0.5,
  voiceSimilarityBoost: 0.75,
  voiceStyle: 0,
  voiceSpeakerBoost: true,
  voiceSpeed: 1,
  visualStyle: 'stickman',
  aspectRatio: '9:16',
  fps: 60,
  scriptLanguage: 'ar',
  scriptDepth: 'analytical',
  creativeCodeMode: 'creative',
  scriptPacing: 'fast',
  captionAnimationStyle: 'auto',
  captionColors: DEFAULT_CAPTION_COLORS,
  captionBottomOffset: DEFAULT_CAPTION_BOTTOM_OFFSET,
  captionSize: DEFAULT_CAPTION_SIZE,
  wordsPerScreen: 'auto',
  captionsEnabled: true,
  respectSafeZone: true,
  brandKit: DEFAULT_BRAND_KIT,
  sfxEnabled: true,
  sfxVolume: 0.2,
  sfxMode: 'auto',
  backgroundPreset: 'ai-free',
  updatedAt: 0,
};

const AI_PROVIDER_IDS = new Set<AiProviderId>(
  AI_PROVIDERS.map((provider) => provider.id)
);

function cleanSettingString(value: unknown, maxLength = 512): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}


function readJsonFileSafe(filePath: string): unknown | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

function colorSetting(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())
    ? value.trim()
    : fallback;
}

function normalizeWatermarkPosition(value: unknown): WatermarkPosition {
  return value === 'top-right' ||
    value === 'bottom-left' ||
    value === 'bottom-right'
    ? value
    : 'top-left';
}

function normalizeWatermarkSize(value: unknown, fallback = 100): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(150, Math.max(70, Math.round(numeric)));
}

function normalizeBrandKit(raw: unknown): RenderBrandKit {
  const record = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    accentColor: colorSetting(record.accentColor, DEFAULT_BRAND_KIT.accentColor),
    bgColor: colorSetting(record.bgColor, DEFAULT_BRAND_KIT.bgColor),
    textColor: colorSetting(record.textColor, DEFAULT_BRAND_KIT.textColor),
    primaryColor: colorSetting(record.primaryColor, DEFAULT_BRAND_KIT.primaryColor),
    secondaryColor: colorSetting(record.secondaryColor, DEFAULT_BRAND_KIT.secondaryColor),
    watermark:
      typeof record.watermark === 'string'
        ? record.watermark.trim().slice(0, 60)
        : DEFAULT_BRAND_KIT.watermark,
    watermarkEnabled: record.watermarkEnabled !== false,
    watermarkPosition: normalizeWatermarkPosition(record.watermarkPosition),
    watermarkSize: normalizeWatermarkSize(record.watermarkSize),
  };
}

function brandKitWithActivePalette(rawBrand: unknown, rawPalette: unknown): RenderBrandKit {
  const brand = (rawBrand && typeof rawBrand === 'object'
    ? rawBrand
    : {}) as Record<string, unknown>;
  const palette = (rawPalette && typeof rawPalette === 'object'
    ? rawPalette
    : {}) as Record<string, unknown>;
  const pick = (value: unknown): string | undefined =>
    typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())
      ? value.trim()
      : undefined;
  const bgColor = pick(palette.background);
  const textColor = pick(palette.text);
  const primaryColor = pick(palette.primary);
  const secondaryColor = pick(palette.secondary);
  const accentColor = pick(palette.accent);
  return normalizeBrandKit({
    ...brand,
    ...(bgColor ? { bgColor } : {}),
    ...(textColor ? { textColor } : {}),
    ...(primaryColor ? { primaryColor } : {}),
    ...(secondaryColor ? { secondaryColor } : {}),
    ...(accentColor ? { accentColor } : {}),
  });
}

function normalizeStudioSettings(raw: unknown): StudioSettings {
  const record = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const providerRaw = cleanSettingString(record.aiProvider, 32) as AiProviderId;
  const modelId = cleanSettingString(record.aiModel, 160);
  const visualStyle = cleanSettingString(record.visualStyle, 32);
  const aspectRatio = cleanSettingString(record.aspectRatio, 16);
  const normalizedAspectRatio =
    aspectRatio === '16:9' || aspectRatio === '1:1' || aspectRatio === '9:16'
      ? aspectRatio
      : DEFAULT_STUDIO_SETTINGS.aspectRatio;
  const scriptLanguage = normalizeVideoLanguage(
    record.scriptLanguage ?? record.language,
    DEFAULT_VIDEO_LANGUAGE,
  );
  const brandKit = normalizeBrandKit(record.brandKit);
  return {
    openrouterKey: cleanSettingString(record.openrouterKey),
    deepseekKey: cleanSettingString(record.deepseekKey),
    kieaiKey: cleanSettingString(record.kieaiKey),
    elevenlabsKey: cleanSettingString(record.elevenlabsKey),
    customProviderName: cleanSettingString(record.customProviderName, 80),
    customProviderKey: cleanSettingString(record.customProviderKey),
    customProviderBaseUrl: cleanSettingString(record.customProviderBaseUrl, 300),
    aiProvider: AI_PROVIDER_IDS.has(providerRaw) ? providerRaw : DEFAULT_STUDIO_SETTINGS.aiProvider,
    aiModel: modelId || DEFAULT_STUDIO_SETTINGS.aiModel,
    voiceProvider: normalizeVoiceProvider(
      record.voiceProvider,
      DEFAULT_STUDIO_SETTINGS.voiceProvider,
    ),
    voiceId: cleanSettingString(record.voiceId, 64) || DEFAULT_STUDIO_SETTINGS.voiceId,
    voiceModelId:
      cleanSettingString(record.voiceModelId, 64) || DEFAULT_STUDIO_SETTINGS.voiceModelId,
    voiceStability: clampNumber(record.voiceStability, DEFAULT_STUDIO_SETTINGS.voiceStability, 0, 1),
    voiceSimilarityBoost: clampNumber(
      record.voiceSimilarityBoost,
      DEFAULT_STUDIO_SETTINGS.voiceSimilarityBoost,
      0,
      1,
    ),
    voiceStyle: clampNumber(record.voiceStyle, DEFAULT_STUDIO_SETTINGS.voiceStyle, 0, 1),
    voiceSpeakerBoost:
      typeof record.voiceSpeakerBoost === 'boolean'
        ? record.voiceSpeakerBoost
        : DEFAULT_STUDIO_SETTINGS.voiceSpeakerBoost,
    voiceSpeed: clampNumber(record.voiceSpeed, DEFAULT_STUDIO_SETTINGS.voiceSpeed, 0.7, 1.2),
    visualStyle: normalizeVisualStyleValue(visualStyle, DEFAULT_STUDIO_SETTINGS.visualStyle),
    aspectRatio: normalizedAspectRatio,
    fps: Number(record.fps) === 30 ? 30 : DEFAULT_STUDIO_SETTINGS.fps,
    scriptLanguage,
    scriptDepth: normalizeScriptDepth(
      record.scriptDepth,
      DEFAULT_STUDIO_SETTINGS.scriptDepth,
    ),
    creativeCodeMode: normalizeCreativeCodeMode(
      record.creativeCodeMode,
      DEFAULT_STUDIO_SETTINGS.creativeCodeMode,
    ),
    scriptPacing: normalizeScriptPacing(
      record.scriptPacing,
      DEFAULT_STUDIO_SETTINGS.scriptPacing,
    ),
    captionAnimationStyle: normalizeCaptionAnimationStyle(
      record.captionAnimationStyle,
      DEFAULT_STUDIO_SETTINGS.captionAnimationStyle,
    ),
    captionColors: normalizeCaptionColors(record.captionColors, brandKit),
    captionBottomOffset: normalizeCaptionBottomOffset(record.captionBottomOffset),
    captionSize: normalizeCaptionSize(record.captionSize),
    wordsPerScreen: normalizeWordsPerScreen(
      record.wordsPerScreen,
      DEFAULT_STUDIO_SETTINGS.wordsPerScreen,
    ),
    captionsEnabled: record.captionsEnabled !== false,
    respectSafeZone:
      (typeof record.respectSafeZone === 'boolean'
        ? record.respectSafeZone
        : normalizedAspectRatio === '9:16') && normalizedAspectRatio === '9:16',
    brandKit,
    sfxEnabled: record.sfxEnabled !== false,
    sfxVolume: clampNumber(record.sfxVolume, DEFAULT_STUDIO_SETTINGS.sfxVolume, 0, 1),
    sfxMode: record.sfxMode === 'manual' ? 'manual' : 'auto',
    backgroundPreset: normalizeBackgroundPreset(record.backgroundPreset),
    updatedAt: Number.isFinite(Number(record.updatedAt)) ? Number(record.updatedAt) : 0,
  };
}

function loadStudioSettings(): StudioSettings {
  const raw = readJsonFileSafe(SETTINGS_FILE);
  if (raw) return normalizeStudioSettings(raw);

  return normalizeStudioSettings({});
}

function saveStudioSettings(settings: StudioSettings): void {
  ensurePrivateStateDir();
  writeJsonFile(SETTINGS_FILE, settings);
  restrictPrivateFile(SETTINGS_FILE);
}

interface UiPreferencesStore {
  version: number;
  updatedAt: number;
  values: Record<string, string>;
}

const UI_PREFERENCE_SUFFIXES = [
  'lang',
  'master-prompt-v1',
  'voiceover-script-v1',
  'video-idea-v1',
  'voiceover-empty-pref-v1',
  'active-palette-v1',
  'sfx-v1',
  'depth-25d-v1',
  'respect-safe-zone-v1',
  'caption-settings-v1',
  'workspace-layout-v2',
  'workspace-settings-v1',
  'notification-banner-dismissed-v1',
];
const UI_PREFERENCE_ALLOWED_KEYS = new Set([
  ...UI_PREFERENCE_SUFFIXES.map((suffix) => `zoedit-studio-${suffix}`),
  ...UI_PREFERENCE_SUFFIXES.map((suffix) => `zof-studio-${suffix}`),
]);

function sanitizeUiPreferenceValues(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const values: Record<string, string> = {};
  let totalBytes = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!UI_PREFERENCE_ALLOWED_KEYS.has(key) || typeof value !== 'string') {
      continue;
    }
    totalBytes += Buffer.byteLength(value, 'utf8');
    if (totalBytes > 2 * 1024 * 1024) break;
    values[key] = value;
  }
  return values;
}

function readUiPreferences(): UiPreferencesStore | null {
  const raw = readJsonFileSafe(UI_PREFERENCES_FILE);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  return {
    version: Number.isFinite(Number(record.version)) ? Number(record.version) : 1,
    updatedAt: Number.isFinite(Number(record.updatedAt)) ? Number(record.updatedAt) : 0,
    values: sanitizeUiPreferenceValues(record.values),
  };
}

function saveUiPreferences(
  incomingValues: Record<string, string>,
  updatedAt: number,
  replace: boolean,
): UiPreferencesStore {
  ensurePrivateStateDir();
  const existing = replace ? null : readUiPreferences();
  const store: UiPreferencesStore = {
    version: 1,
    updatedAt:
      Number.isFinite(updatedAt) && updatedAt > 0 ? Math.floor(updatedAt) : Date.now(),
    values: {
      ...(existing?.values ?? {}),
      ...incomingValues,
    },
  };
  writeJsonFile(UI_PREFERENCES_FILE, store);
  restrictPrivateFile(UI_PREFERENCES_FILE);
  return store;
}

function normalizeFallbackSceneNumbers(
  value: unknown,
  sceneCount = Number.POSITIVE_INFINITY,
): number[] {
  const raw = Array.isArray(value) ? value : [];
  const unique = new Set<number>();
  for (const item of raw) {
    const numeric = Math.floor(Number(item));
    if (
      Number.isInteger(numeric) &&
      numeric >= 1 &&
      numeric <= sceneCount
    ) {
      unique.add(numeric);
    }
  }
  return Array.from(unique).sort((left, right) => left - right);
}

function mergeFallbackSceneNumbers(current: unknown, incoming: unknown): number[] {
  return normalizeFallbackSceneNumbers([
    ...(Array.isArray(current) ? current : []),
    ...(Array.isArray(incoming) ? incoming : []),
  ]);
}

function normalizeProjectState(raw: unknown): ProjectStatePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const scenesRaw = Array.isArray(record.scenes) ? record.scenes : [];
  if (scenesRaw.length === 0) return null;
  const providerRaw = cleanSettingString(record.aiProvider, 32) as AiProviderId;
  const depthForTopic = normalizeScriptDepth(record.scriptDepth, 'analytical');
  const brandKit = normalizeBrandKit(record.brandKit);
  const projectAspectRatio =
    cleanSettingString(record.aspectRatio, 16) || DEFAULT_STUDIO_SETTINGS.aspectRatio;
  const normalizedScenes = normalizeScenes(scenesRaw);
  return {
    topic: cleanSettingString(record.topic, depthForTopic === 'article' ? 20000 : 1200),
    scenes: normalizedScenes,
    userAssets: normalizeUserAssets(record.userAssets),
    aiProvider: AI_PROVIDER_IDS.has(providerRaw) ? providerRaw : studioSettings.aiProvider,
    aiModel: cleanSettingString(record.aiModel, 160) || studioSettings.aiModel,
    voiceProvider: normalizeVoiceProvider(
      record.voiceProvider,
      studioSettings.voiceProvider,
    ),
    voiceId: cleanSettingString(record.voiceId, 64) || DEFAULT_STUDIO_SETTINGS.voiceId,
    voiceModelId:
      cleanSettingString(record.voiceModelId, 64) || DEFAULT_STUDIO_SETTINGS.voiceModelId,
    voiceStability: clampNumber(record.voiceStability, DEFAULT_STUDIO_SETTINGS.voiceStability, 0, 1),
    voiceSimilarityBoost: clampNumber(
      record.voiceSimilarityBoost,
      DEFAULT_STUDIO_SETTINGS.voiceSimilarityBoost,
      0,
      1,
    ),
    voiceStyle: clampNumber(record.voiceStyle, DEFAULT_STUDIO_SETTINGS.voiceStyle, 0, 1),
    voiceSpeakerBoost:
      typeof record.voiceSpeakerBoost === 'boolean'
        ? record.voiceSpeakerBoost
        : DEFAULT_STUDIO_SETTINGS.voiceSpeakerBoost,
    voiceSpeed: clampNumber(record.voiceSpeed, DEFAULT_STUDIO_SETTINGS.voiceSpeed, 0.7, 1.2),
    voiceoverEnabled: record.voiceoverEnabled !== false,
    cleanBrollMode: record.cleanBrollMode === true,
    visualStyle: normalizeVisualStyleValue(
      record.visualStyle,
      DEFAULT_STUDIO_SETTINGS.visualStyle,
    ),
    aspectRatio: projectAspectRatio,
    fps: Number(record.fps) === 30 ? 30 : 60,
    scriptLanguage: normalizeVideoLanguage(
      record.scriptLanguage ?? record.language,
      DEFAULT_STUDIO_SETTINGS.scriptLanguage,
    ),
    scriptDepth: normalizeScriptDepth(
      record.scriptDepth,
      DEFAULT_STUDIO_SETTINGS.scriptDepth,
    ),
    creativeCodeMode: normalizeCreativeCodeMode(
      record.creativeCodeMode,
      DEFAULT_STUDIO_SETTINGS.creativeCodeMode,
    ),
    scriptPacing: normalizeScriptPacing(
      record.scriptPacing,
      DEFAULT_STUDIO_SETTINGS.scriptPacing,
    ),
    captionAnimationStyle: normalizeCaptionAnimationStyle(
      record.captionAnimationStyle,
      DEFAULT_STUDIO_SETTINGS.captionAnimationStyle,
    ),
    captionColors: normalizeCaptionColors(record.captionColors, brandKit),
    captionBottomOffset: normalizeCaptionBottomOffset(record.captionBottomOffset),
    captionSize: normalizeCaptionSize(record.captionSize),
    wordsPerScreen: normalizeWordsPerScreen(
      record.wordsPerScreen,
      DEFAULT_STUDIO_SETTINGS.wordsPerScreen,
    ),
    captionsEnabled: record.captionsEnabled !== false,
    respectSafeZone:
      (typeof record.respectSafeZone === 'boolean'
        ? record.respectSafeZone
        : projectAspectRatio === '9:16') && projectAspectRatio === '9:16',
    brandKit,
    sfxEnabled: record.sfxEnabled !== false,
    sfxVolume: clampNumber(record.sfxVolume, DEFAULT_STUDIO_SETTINGS.sfxVolume, 0, 1),
    sfxMode: record.sfxMode === 'manual' ? 'manual' : 'auto',
    backgroundPreset: normalizeBackgroundPreset(record.backgroundPreset),
    selectedSceneId: cleanSettingString(record.selectedSceneId, 120) || undefined,
    fallbackScenes: normalizeFallbackSceneNumbers(
      record.fallbackScenes,
      normalizedScenes.length,
    ),
    updatedAt: Number.isFinite(Number(record.updatedAt)) ? Number(record.updatedAt) : Date.now(),
  };
}

function readProjectState(): ProjectStatePayload | null {
  return normalizeProjectState(readJsonFileSafe(CURRENT_PROJECT_FILE));
}

function saveProjectState(project: ProjectStatePayload): void {
  ensurePrivateStateDir();
  writeJsonFile(CURRENT_PROJECT_FILE, project);
  restrictPrivateFile(CURRENT_PROJECT_FILE);
  studioSettings.aiProvider = project.aiProvider;
  studioSettings.aiModel = project.aiModel;
  studioSettings.voiceProvider = project.voiceProvider;
  studioSettings.voiceId = project.voiceId;
  studioSettings.voiceModelId = project.voiceModelId;
  studioSettings.voiceStability = project.voiceStability;
  studioSettings.voiceSimilarityBoost = project.voiceSimilarityBoost;
  studioSettings.voiceStyle = project.voiceStyle;
  studioSettings.voiceSpeakerBoost = project.voiceSpeakerBoost;
  studioSettings.voiceSpeed = project.voiceSpeed;
  studioSettings.visualStyle = project.visualStyle;
  studioSettings.aspectRatio = project.aspectRatio;
  studioSettings.fps = project.fps;
  studioSettings.scriptLanguage = project.scriptLanguage;
  studioSettings.scriptDepth = project.scriptDepth;
  studioSettings.creativeCodeMode = project.creativeCodeMode;
  studioSettings.scriptPacing = project.scriptPacing;
  studioSettings.captionAnimationStyle = project.captionAnimationStyle;
  studioSettings.captionColors = project.captionColors;
  studioSettings.captionBottomOffset = project.captionBottomOffset;
  studioSettings.captionSize = project.captionSize;
  studioSettings.wordsPerScreen = project.wordsPerScreen;
  studioSettings.captionsEnabled = project.captionsEnabled;
  studioSettings.respectSafeZone = project.respectSafeZone;
  studioSettings.brandKit = project.brandKit;
  studioSettings.sfxEnabled = project.sfxEnabled;
  studioSettings.sfxVolume = project.sfxVolume;
  studioSettings.sfxMode = project.sfxMode;
  studioSettings.backgroundPreset = project.backgroundPreset;
  studioSettings.updatedAt = Date.now();
  try {
    saveStudioSettings(studioSettings);
  } catch {
    // Project persistence should not fail if settings mirroring fails.
  }
}

function emptyUsageCounters(): UsageCounters {
  return {
    aiInputTokens: 0,
    aiOutputTokens: 0,
    aiCalls: 0,
    aiUsd: 0,
    aiModel: '',
    ttsCharacters: 0,
    ttsCalls: 0,
    ttsUsd: 0,
    visualCalls: 0,
    visualUsd: 0,
    renderedFrames: 0,
    renderJobs: 0,
    renderUsd: 0,
  };
}

function normalizeUsageCounters(raw: unknown): UsageCounters {
  const base = emptyUsageCounters();
  if (!raw || typeof raw !== 'object') return base;
  const record = raw as Record<string, unknown>;
  const number = (key: keyof UsageCounters): number => {
    const value = Number(record[key]);
    return Number.isFinite(value) && value > 0 ? value : 0;
  };
  return {
    aiInputTokens: number('aiInputTokens'),
    aiOutputTokens: number('aiOutputTokens'),
    aiCalls: number('aiCalls'),
    aiUsd: number('aiUsd'),
    aiModel: typeof record.aiModel === 'string' ? record.aiModel.slice(0, 160) : '',
    ttsCharacters: number('ttsCharacters'),
    ttsCalls: number('ttsCalls'),
    ttsUsd: number('ttsUsd'),
    visualCalls: number('visualCalls'),
    visualUsd: number('visualUsd'),
    renderedFrames: number('renderedFrames'),
    renderJobs: number('renderJobs'),
    renderUsd: number('renderUsd'),
  };
}

function loadUsageStore(): UsageStore {
  const raw = readJsonFileSafe(USAGE_FILE);
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    version: 1,
    projectId: typeof record.projectId === 'string' ? record.projectId : 'default',
    project: normalizeUsageCounters(record.project),
    allTime: normalizeUsageCounters(record.allTime),
    updatedAt: Number(record.updatedAt) || 0,
  };
}

const usageStore: UsageStore = loadUsageStore();

function saveUsageStore(): void {
  try {
    ensurePrivateStateDir();
    writeJsonFile(USAGE_FILE, usageStore);
    restrictPrivateFile(USAGE_FILE);
  } catch {
    // Usage accounting is best-effort and must never break a render.
  }
}

function currentProjectUsageKey(): string {
  const project = readProjectState();
  if (!project) return usageStore.projectId || 'default';
  const signature = `${project.topic}::${project.scenes.map((scene) => scene.id).join('|')}`;
  return crypto.createHash('sha1').update(signature).digest('hex').slice(0, 16);
}

function syncUsageProjectBucket(): void {
  const key = currentProjectUsageKey();
  if (!usageStore.projectId || usageStore.projectId === 'default') {
    usageStore.projectId = key;
    usageStore.updatedAt = Date.now();
    saveUsageStore();
    return;
  }
  if (key !== usageStore.projectId) {
    // Keep the live counters for the current studio session; the project id is
    // refreshed so a brand-new project starts from an explicit Reset.
    usageStore.projectId = key;
    usageStore.updatedAt = Date.now();
    saveUsageStore();
  }
}

function usageTotalUsd(counters: UsageCounters): number {
  return Number(
    (counters.aiUsd + counters.ttsUsd + counters.visualUsd + counters.renderUsd).toFixed(6),
  );
}

function recordUsage(delta: UsageDelta): UsageDelta {
  syncUsageProjectBucket();
  const numericKeys: Array<keyof Omit<UsageCounters, 'aiModel'>> = [
    'aiInputTokens',
    'aiOutputTokens',
    'aiCalls',
    'aiUsd',
    'ttsCharacters',
    'ttsCalls',
    'ttsUsd',
    'visualCalls',
    'visualUsd',
    'renderedFrames',
    'renderJobs',
    'renderUsd',
  ];
  for (const key of numericKeys) {
    const value = Number(delta[key]);
    if (!Number.isFinite(value) || value === 0) continue;
    usageStore.project[key] += value;
    usageStore.allTime[key] += value;
  }
  if (delta.aiModel) {
    usageStore.project.aiModel = delta.aiModel;
    usageStore.allTime.aiModel = delta.aiModel;
  }
  usageStore.updatedAt = Date.now();
  saveUsageStore();
  return delta;
}

function buildUsageResponse(): {
  ok: boolean;
  projectId: string;
  project: { usage: UsageCounters; totalUsd: number };
  allTime: { usage: UsageCounters; totalUsd: number };
  updatedAt: number;
  usageFile: string;
} {
  syncUsageProjectBucket();
  return {
    ok: true,
    projectId: usageStore.projectId,
    project: {
      usage: { ...usageStore.project },
      totalUsd: usageTotalUsd(usageStore.project),
    },
    allTime: {
      usage: { ...usageStore.allTime },
      totalUsd: usageTotalUsd(usageStore.allTime),
    },
    updatedAt: usageStore.updatedAt,
    usageFile: USAGE_FILE,
  };
}

const MODEL_PRICING_PER_MILLION: Array<{
  match: RegExp;
  input: number;
  output: number;
}> = [
  { match: /:free$/i, input: 0, output: 0 },
  { match: /deepseek-reasoner/i, input: 0.55, output: 2.19 },
  { match: /deepseek/i, input: 0.27, output: 1.1 },
  { match: /claude.*sonnet/i, input: 3, output: 15 },
  { match: /gemini.*flash/i, input: 0.3, output: 2.5 },
  { match: /gpt-4o-mini/i, input: 0.15, output: 0.6 },
  { match: /llama|qwen|mixtral|mimo|nemotron|glm/i, input: 0.2, output: 0.6 },
];

function estimateAiUsd(model: string, inputTokens: number, outputTokens: number): number {
  const pricing = MODEL_PRICING_PER_MILLION.find((entry) => entry.match.test(model)) || {
    input: 0.5,
    output: 1.5,
  };
  const usd =
    (Math.max(0, inputTokens) / 1_000_000) * pricing.input +
    (Math.max(0, outputTokens) / 1_000_000) * pricing.output;
  return Number(usd.toFixed(6));
}

let studioSettings = loadStudioSettings();

function redactSecretText(value: string): string {
  let result = value;
  const secrets = [
    studioSettings.openrouterKey,
    studioSettings.deepseekKey,
    studioSettings.kieaiKey,
    studioSettings.elevenlabsKey,
    studioSettings.customProviderKey,
    ...SECRET_ENV_KEYS.map((key) => process.env[key] || ''),
    ...Array.from(sessionKeyStore.values()).flatMap((session) => [
      session.openrouterKey || '',
      session.deepseekKey || '',
      session.kieaiKey || '',
      session.elevenlabsKey || '',
      session.customProviderKey || '',
    ]),
  ]
    .map((secret) => secret.trim())
    .filter((secret) => secret.length >= 8);
  for (const secret of new Set(secrets)) {
    result = result.split(secret).join('[REDACTED]');
  }
  return result;
}

const OPENCODE_CONFIG_PATHS = [
  path.join(os.homedir(), '.config', 'opencode', 'opencode.json'),
  path.join(os.homedir(), '.config', 'opencode', 'opencode.jsonc'),
];
const OPENCODE_AUTH_PATHS = [
  path.join(os.homedir(), '.local', 'share', 'opencode', 'auth.json'),
  path.join(os.homedir(), '.config', 'opencode', 'auth.json'),
];

function inspectOpenCode(): OpenCodeInspection {
  const providers = new Set<string>();
  const models: OpenCodeModelEntry[] = [];
  const seenModels = new Set<string>();
  const keys: Record<string, string> = {};
  let configFound = false;
  let authFound = false;

  const addModel = (
    providerId: string,
    providerLabel: string,
    modelId: string,
    modelLabel: string,
  ) => {
    const id = modelId.trim();
    if (!id || seenModels.has(id)) return;
    seenModels.add(id);
    models.push({
      id,
      label: modelLabel.trim() || id,
      providerId,
      providerLabel,
    });
  };

  const collectProviderModels = (
    providerId: string,
    providerConfig: Record<string, unknown>,
  ) => {
    const providerLabel =
      typeof providerConfig.name === 'string' && providerConfig.name.trim()
        ? providerConfig.name.trim()
        : providerId;
    const modelField = providerConfig.models;
    if (modelField && typeof modelField === 'object' && !Array.isArray(modelField)) {
      for (const [modelId, modelValue] of Object.entries(modelField)) {
        if (!modelId.trim()) continue;
        const modelRecord =
          modelValue && typeof modelValue === 'object'
            ? (modelValue as Record<string, unknown>)
            : {};
        const modelLabel =
          typeof modelRecord.name === 'string' && modelRecord.name.trim()
            ? modelRecord.name.trim()
            : typeof modelRecord.id === 'string' && modelRecord.id.trim()
              ? modelRecord.id.trim()
              : modelId;
        addModel(providerId, providerLabel, modelId, `${providerLabel} · ${modelLabel}`);
      }
    } else if (Array.isArray(modelField)) {
      for (const item of modelField) {
        if (!item || typeof item !== 'object') continue;
        const record = item as Record<string, unknown>;
        const modelId =
          typeof record.id === 'string'
            ? record.id
            : typeof record.model === 'string'
              ? record.model
              : '';
        const modelLabel =
          typeof record.name === 'string' && record.name.trim()
            ? record.name.trim()
            : modelId;
        addModel(providerId, providerLabel, modelId, `${providerLabel} · ${modelLabel}`);
      }
    }
    if (typeof providerConfig.model === 'string' && providerConfig.model.trim()) {
      const modelId = providerConfig.model.trim();
      addModel(providerId, providerLabel, modelId, `${providerLabel} · ${modelId}`);
    }
  };

  for (const configPath of OPENCODE_CONFIG_PATHS) {
    const parsed = readJsonFileSafe(configPath);
    if (!parsed || typeof parsed !== 'object') continue;
    configFound = true;
    const record = parsed as Record<string, unknown>;
    for (const field of ['provider', 'providers']) {
      const value = record[field];
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [id, providerConfig] of Object.entries(
          value as Record<string, unknown>,
        )) {
          if (!/^[a-zA-Z0-9._-]{2,64}$/.test(id)) continue;
          providers.add(id);
          if (providerConfig && typeof providerConfig === 'object') {
            collectProviderModels(id, providerConfig as Record<string, unknown>);
          }
        }
      }
    }
  }

  for (const authPath of OPENCODE_AUTH_PATHS) {
    const parsed = readJsonFileSafe(authPath);
    if (!parsed || typeof parsed !== 'object') continue;
    authFound = true;
    const record = parsed as Record<string, unknown>;
    Object.entries(record).forEach(([id, value]) => {
      if (!/^[a-zA-Z0-9._-]{2,64}$/.test(id) || !value || typeof value !== 'object') return;
      providers.add(id);
      const entry = value as Record<string, unknown>;
      const key = cleanSettingString(entry.key);
      if (key) keys[id] = key;
    });
  }

  return {
    configPaths: OPENCODE_CONFIG_PATHS,
    authPaths: OPENCODE_AUTH_PATHS,
    configFound,
    authFound,
    providers: Array.from(providers).sort(),
    models,
    keys,
  };
}

function openCodeProviderModels(opencode: OpenCodeInspection): ProviderModelItem[] {
  const seen = new Set<string>();
  const items: ProviderModelItem[] = [];
  for (const model of opencode.models) {
    if (seen.has(model.id)) continue;
    seen.add(model.id);
    items.push({
      id: model.id,
      label: model.label,
      provider: 'opencode-free',
      providerLabel: 'OpenCode',
      note: model.providerId,
      isFree: true,
      upstream:
        model.providerId === 'openrouter'
          ? 'openrouter'
          : model.providerId === 'deepseek'
            ? 'deepseek'
            : model.providerId === 'kieai'
              ? 'kieai'
              : undefined,
    });
  }
  return items;
}

function getOrCreateSessionId(req: Request): { sessionId: string; isNew: boolean } {
  const headerToken = req.header('x-zoedit-session');
  if (headerToken && /^[a-f0-9]{32,64}$/i.test(headerToken) && sessionKeyStore.has(headerToken)) {
    return { sessionId: headerToken, isNew: false };
  }
  const newToken = crypto.randomBytes(24).toString('hex');
  sessionKeyStore.set(newToken, { updatedAt: Date.now() });
  return { sessionId: newToken, isNew: true };
}

function resolveApiKeys(req?: Request): ResolvedApiKeys {
  const headerToken = req?.header('x-zoedit-session');
  const session = headerToken ? sessionKeyStore.get(headerToken) : undefined;
  const opencode = inspectOpenCode();
  const envOpenRouter = process.env.OPENROUTER_API_KEY?.trim() || '';
  const envDeepSeek = process.env.DEEPSEEK_API_KEY?.trim() || '';
  const envKieAi = process.env.KIEAI_API_KEY?.trim() || process.env.KIE_API_KEY?.trim() || '';
  const envElevenLabs = process.env.ELEVENLABS_API_KEY?.trim() || '';

  return {
    openrouterKey:
      session?.openrouterKey ||
      studioSettings.openrouterKey ||
      opencode.keys.openrouter ||
      envOpenRouter,
    deepseekKey:
      session?.deepseekKey ||
      studioSettings.deepseekKey ||
      opencode.keys.deepseek ||
      envDeepSeek,
    kieaiKey:
      session?.kieaiKey || studioSettings.kieaiKey || opencode.keys.kieai || envKieAi,
    elevenlabsKey:
      session?.elevenlabsKey || studioSettings.elevenlabsKey || envElevenLabs,
    customProviderName:
      studioSettings.customProviderName || studioSettings.customProviderBaseUrl || 'Custom provider',
    customProviderKey: session?.customProviderKey || studioSettings.customProviderKey,
    customProviderBaseUrl: studioSettings.customProviderBaseUrl,
  };
}

function providerIsConfigured(
  provider: AiProviderId,
  keys: ResolvedApiKeys,
  opencode: OpenCodeInspection
): boolean {
  if (provider === 'opencode-free') {
    return Boolean(keys.openrouterKey || keys.deepseekKey || opencode.providers.length > 0);
  }
  if (provider === 'deepseek') return Boolean(keys.deepseekKey);
  if (provider === 'openrouter') return Boolean(keys.openrouterKey);
  if (provider === 'kieai') return Boolean(keys.kieaiKey);
  return Boolean(keys.customProviderKey && keys.customProviderBaseUrl);
}

function buildSettingsResponse(req: Request, sessionId?: string) {
  const keys = resolveApiKeys(req);
  const opencode = inspectOpenCode();
  return {
    ok: true,
    sessionToken: sessionId,
    settingsFile: SETTINGS_FILE,
    projectFile: CURRENT_PROJECT_FILE,
    persisted: true,
    keysLoadedFromDisk: fs.existsSync(SETTINGS_FILE),
    openrouterConfigured: Boolean(keys.openrouterKey),
    openrouterMask: maskApiKey(keys.openrouterKey),
    deepseekConfigured: Boolean(keys.deepseekKey),
    deepseekMask: maskApiKey(keys.deepseekKey),
    kieaiConfigured: Boolean(keys.kieaiKey),
    kieaiMask: maskApiKey(keys.kieaiKey),
    elevenlabsConfigured: Boolean(keys.elevenlabsKey),
    elevenlabsMask: maskApiKey(keys.elevenlabsKey),
    customConfigured: Boolean(keys.customProviderKey && keys.customProviderBaseUrl),
    customProviderName: studioSettings.customProviderName,
    customProviderBaseUrl: studioSettings.customProviderBaseUrl,
    customProviderMask: maskApiKey(keys.customProviderKey),
    providers: AI_PROVIDERS.map((provider) => ({
      ...provider,
      configured: providerIsConfigured(provider.id, keys, opencode),
    })),
    models: ALL_AI_MODELS,
    preferences: {
      provider: studioSettings.aiProvider,
      modelId: studioSettings.aiModel,
      voiceProvider: studioSettings.voiceProvider,
      voiceId: studioSettings.voiceId,
      voiceModelId: studioSettings.voiceModelId,
      voiceStability: studioSettings.voiceStability,
      voiceSimilarityBoost: studioSettings.voiceSimilarityBoost,
      voiceStyle: studioSettings.voiceStyle,
      voiceSpeakerBoost: studioSettings.voiceSpeakerBoost,
      voiceSpeed: studioSettings.voiceSpeed,
      visualStyle: studioSettings.visualStyle,
      aspectRatio: studioSettings.aspectRatio,
      fps: studioSettings.fps,
      scriptLanguage: studioSettings.scriptLanguage,
      scriptDepth: studioSettings.scriptDepth,
      creativeCodeMode: studioSettings.creativeCodeMode,
      scriptPacing: studioSettings.scriptPacing,
      captionAnimationStyle: studioSettings.captionAnimationStyle,
      captionColors: studioSettings.captionColors,
      captionBottomOffset: studioSettings.captionBottomOffset,
      captionSize: studioSettings.captionSize,
      wordsPerScreen: studioSettings.wordsPerScreen,
      captionsEnabled: studioSettings.captionsEnabled,
      respectSafeZone: studioSettings.respectSafeZone,
      brandKit: studioSettings.brandKit,
      sfx: {
        enabled: studioSettings.sfxEnabled,
        volume: studioSettings.sfxVolume,
      },
      sfxMode: studioSettings.sfxMode,
      backgroundPreset: studioSettings.backgroundPreset,
    },
    opencode: {
      configPaths: opencode.configPaths,
      authPaths: opencode.authPaths,
      configFound: opencode.configFound,
      authFound: opencode.authFound,
      providers: opencode.providers,
    },
  };
}

const VISUAL_TYPES = new Set([
  'title-hero',
  'stat-number',
  'comparison-box',
  'bar-chart',
  'line-chart',
  'circular-gauge',
  'step-timeline',
  'notification-card',
  'warning-card',
  'editorial-quote',
  'bullet-list',
  'cta',
  'custom',
  'custom-tsx',
  'generative-scene',
]);

const LEGACY_VISUAL_TYPE_MAP: Record<string, string> = {
  'stat-card': 'stat-number',
  comparison: 'comparison-box',
  quote: 'editorial-quote',
  'chart-bar': 'bar-chart',
  'bullet-list': 'bullet-list',
  'title-hero': 'title-hero',
};

function normalizeVisualType(raw: string): string {
  const value = raw.trim().toLowerCase();
  const mapped = LEGACY_VISUAL_TYPE_MAP[value] || value;
  return VISUAL_TYPES.has(mapped) ? mapped : 'stat-number';
}

function resolveSceneSfxSrc(
  selection: string | undefined,
  visualType: string
): string | undefined {
  const autoMatch = SFX_AUTO_MATCH[normalizeVisualType(visualType)] || 'pop-soft';
  const chosen = selection === 'auto' ? autoMatch : (selection || 'none').trim();

  if (chosen === 'none' || !chosen || FORBIDDEN_SFX_IDS.has(chosen)) return undefined;
  if (SFX_CATALOG_IDS.has(chosen)) return `sfx/${chosen}.wav`;

  const candidate = chosen.replace(/^\/?sfx\//, '');
  if (
    !candidate.includes('..') &&
    /^[a-zA-Z0-9._-]+\.(mp3|wav|ogg)$/.test(candidate) &&
    fs.existsSync(path.join(SFX_DIR, candidate))
  ) {
    return `sfx/${candidate}`;
  }

  return `sfx/${autoMatch}.wav`;
}

function buildFallbackScenes(
  topic: string,
  language: string,
  depth: string = 'analytical',
  aspectRatio: string = '9:16',
): RenderScenePayload[] {
  const cleanTopic = topic.trim() || 'How AI is changing short-form video production';
  const focus = cleanTopic.replace(/^["'«»]+|["'«»]+$/g, '').slice(0, 72);
  const shortFocus = focus.split(/\s+/).slice(0, 7).join(' ');
  const makeId = () => `scene-${crypto.randomUUID().slice(0, 8)}`;
  const isEn = language === 'en';
  const comparisonLayout: SceneLayout =
    defaultSplitDirection(aspectRatio) === 'top-bottom' ? 'stacked' : 'split';

  const englishBase: RenderScenePayload[] = [
      {
        id: makeId(),
        title: `The ${shortFocus} trap`,
        narration: `Most people get ${shortFocus} wrong, and it quietly costs them more than they think.`,
        pose: 'shocked',
        visualType: 'title-hero',
        visualLabel: `The core of ${shortFocus}`,
        visualValue: focus,
        layout: 'centered',
        camera: 'push-in',
        sfxId: 'impact-soft',
        sfxAt: 0.2,
        showCharacter: true,
        durationSec: 4.2,
      },
      {
        id: makeId(),
        title: 'Effort is not the issue',
        narration: `The problem is not effort. It is the hidden sequence behind ${shortFocus}.`,
        pose: 'thinking',
        visualType: 'comparison-box',
        visualLabel: `${shortFocus}: effort vs. sequence`,
        visualValue: `Surface effort | Hidden sequence behind ${shortFocus}`,
        layout: comparisonLayout,
        camera: 'pan-left',
        sfxId: 'none',
        showCharacter: false,
        durationSec: 4.8,
      },
      {
        id: makeId(),
        title: 'The loop',
        narration: 'Watch the loop: motivation, doubt, pause, then guilt. It repeats on autopilot.',
        pose: 'explaining',
        visualType: 'generative-scene',
        visualLabel: 'The hidden loop',
        visualValue: 'Motivation | Doubt | Pause | Guilt',
        visualKeywords: ['Motivation', 'Doubt', 'Pause', 'Guilt'],
        motif: 'cycle',
        layout: 'stacked',
        camera: 'slow-zoom-out',
        sfxId: 'none',
        showCharacter: false,
        durationSec: 5.2,
      },
      {
        id: makeId(),
        title: 'One clean interrupt',
        narration: 'Name the loop, interrupt it once, and the whole pattern loses power.',
        pose: 'pointing',
        visualType: 'generative-scene',
        visualLabel: 'Break the pattern',
        visualValue: 'Name it | Interrupt it | Replace it',
        visualKeywords: ['Name it', 'Interrupt it', 'Replace it'],
        motif: 'flow',
        layout: 'overlay',
        camera: 'push-in',
        sfxId: 'none',
        showCharacter: false,
        durationSec: 4.6,
      },
      {
        id: makeId(),
        title: 'Measurable shift',
        narration: 'One small shift changes the result more than a month of random effort.',
        pose: 'celebrating',
        visualType: 'stat-number',
        visualLabel: 'One deliberate shift',
        visualValue: '+1 measurable change',
        layout: 'centered',
        camera: 'slow-zoom-in',
        sfxId: 'pop-soft',
        sfxAt: 0.3,
        showCharacter: true,
        durationSec: 4,
      },
      {
        id: makeId(),
        title: 'The warning',
        narration: 'Skip the interrupt and the same loop returns stronger tomorrow.',
        pose: 'sad',
        visualType: 'warning-card',
        visualLabel: 'The loop returns',
        visualValue: `Ignore it | Repeat ${shortFocus}`,
        layout: 'split',
        camera: 'pan-right',
        sfxId: 'none',
        showCharacter: true,
        durationSec: 4.4,
      },
      {
        id: makeId(),
        title: 'Start today',
        narration: `Pick one tiny action for ${shortFocus} today and repeat it tomorrow.`,
        pose: 'happy',
        visualType: 'cta',
        visualLabel: 'Your next step',
        visualValue: `One focused action for ${shortFocus}`,
        layout: 'centered',
        camera: 'static',
        sfxId: 'none',
        showCharacter: true,
        durationSec: 3.8,
      },
  ];

  const arabicBase: RenderScenePayload[] = [
    {
      id: makeId(),
      title: `فخ ${shortFocus}`,
      narration: `أغلب الناس يخطئون في ${shortFocus}، والثمن الحقيقي يظهر لاحقاً.`,
      pose: 'shocked',
      visualType: 'title-hero',
      visualLabel: `جوهر ${shortFocus}`,
      visualValue: focus,
      layout: 'centered',
      camera: 'push-in',
      sfxId: 'impact-soft',
      sfxAt: 0.2,
      showCharacter: true,
      durationSec: 4.2,
    },
    {
      id: makeId(),
      title: 'المشكلة ليست الجهد',
      narration: `المشكلة ليست في الجهد، بل في التسلسل الخفي وراء ${shortFocus}.`,
      pose: 'thinking',
      visualType: 'comparison-box',
      visualLabel: `${shortFocus}: الجهد مقابل التسلسل`,
      visualValue: `جهد سطحي | تسلسل خفي في ${shortFocus}`,
      layout: comparisonLayout,
      camera: 'pan-left',
      sfxId: 'none',
      showCharacter: false,
      durationSec: 4.8,
    },
    {
      id: makeId(),
      title: 'الحلقة المفرغة',
      narration: 'لاحظ الحلقة: حماس، ثم تراجع، ثم توقف، ثم ذنب. وتتكرر تلقائياً.',
      pose: 'explaining',
      visualType: 'generative-scene',
      visualLabel: 'الحلقة الخفية',
      visualValue: 'حماس | تراجع | توقف | ذنب',
      visualKeywords: ['حماس', 'تراجع', 'توقف', 'ذنب'],
      motif: 'cycle',
      layout: 'stacked',
      camera: 'slow-zoom-out',
      sfxId: 'none',
      showCharacter: false,
      durationSec: 5.2,
    },
    {
      id: makeId(),
      title: 'اقطع الحلقة',
      narration: 'سمّ الحلقة، واقطعها مرة واحدة، فيفقد النمط كله قوته.',
      pose: 'pointing',
      visualType: 'generative-scene',
      visualLabel: 'اكسر النمط',
      visualValue: 'سمّها | أوقفها | استبدلها',
      visualKeywords: ['سمّها', 'أوقفها', 'استبدلها'],
      motif: 'flow',
      layout: 'overlay',
      camera: 'push-in',
      sfxId: 'none',
      showCharacter: false,
      durationSec: 4.6,
    },
    {
      id: makeId(),
      title: 'تغيير قابل للقياس',
      narration: 'تغيير واحد صغير يغيّر النتيجة أكثر من شهر من الجهد العشوائي.',
      pose: 'celebrating',
      visualType: 'stat-number',
      visualLabel: 'خطوة واحدة مدروسة',
      visualValue: '+1 تحسّن قابل للقياس',
      layout: 'centered',
      camera: 'slow-zoom-in',
      sfxId: 'pop-soft',
      sfxAt: 0.3,
      showCharacter: true,
      durationSec: 4,
    },
    {
      id: makeId(),
      title: 'التحذير',
      narration: 'تجاهل القطع، وستعود نفس الحلقة أقوى غداً.',
      pose: 'sad',
      visualType: 'warning-card',
      visualLabel: 'الحلقة تعود',
      visualValue: `تجاهلها | كرر ${shortFocus}`,
      layout: 'split',
      camera: 'pan-right',
      sfxId: 'none',
      showCharacter: true,
      durationSec: 4.4,
    },
    {
      id: makeId(),
      title: 'ابدأ الآن',
      narration: `اختر خطوة صغيرة واحدة لـ ${shortFocus} اليوم وكررها غداً.`,
      pose: 'happy',
      visualType: 'cta',
      visualLabel: 'خطوتك التالية',
      visualValue: `إجراء واحد مركز لـ ${shortFocus}`,
      layout: 'centered',
      camera: 'static',
      sfxId: 'none',
      showCharacter: true,
      durationSec: 3.8,
    },
  ];

  const base = isEn ? englishBase : arabicBase;
  if (depth === 'condensed') {
    return base;
  }

  const deepExtras: RenderScenePayload[] = isEn
    ? [
        {
          id: makeId(),
          title: 'The hidden mechanism',
          narration: `The real mechanism behind ${shortFocus} is a feedback loop, not a lack of discipline.`,
          pose: 'explaining',
          visualType: 'generative-scene',
          visualLabel: 'Mechanism',
          visualValue: 'Trigger | Reaction | Reinforcement',
          visualKeywords: ['Trigger', 'Reaction', 'Reinforcement'],
          motif: 'flow',
          layout: 'stacked',
          camera: 'push-in',
          sfxId: 'none',
          showCharacter: false,
          durationSec: 4.5,
        },
        {
          id: makeId(),
          title: 'The costly mistake',
          narration: 'The costly mistake is fixing the symptom while leaving the trigger untouched.',
          pose: 'facepalm',
          visualType: 'warning-card',
          visualLabel: 'Common mistake',
          visualValue: 'Fix the symptom | Ignore the trigger',
          layout: 'split',
          camera: 'pan-left',
          sfxId: 'none',
          showCharacter: true,
          durationSec: 4.3,
        },
        {
          id: makeId(),
          title: 'The contrast',
          narration: 'People who win here change one variable and measure it, instead of changing everything.',
          pose: 'pointing',
          visualType: 'comparison-box',
          visualLabel: 'Before vs after',
          visualValue: 'Change everything | Change one variable',
          layout: comparisonLayout,
          camera: 'pan-right',
          sfxId: 'none',
          showCharacter: false,
          durationSec: 4.4,
        },
      ]
    : [
        {
          id: makeId(),
          title: 'الآلية الخفية',
          narration: `الآلية الحقيقية وراء ${shortFocus} حلقة تغذية راجعة، وليست نقص إرادة.`,
          pose: 'explaining',
          visualType: 'generative-scene',
          visualLabel: 'الآلية',
          visualValue: 'محفّز | رد فعل | تعزيز',
          visualKeywords: ['محفّز', 'رد فعل', 'تعزيز'],
          motif: 'flow',
          layout: 'stacked',
          camera: 'push-in',
          sfxId: 'none',
          showCharacter: false,
          durationSec: 4.5,
        },
        {
          id: makeId(),
          title: 'الخطأ المكلف',
          narration: 'الخطأ المكلف أن تعالج العَرَض وتترك المحفّز كما هو.',
          pose: 'facepalm',
          visualType: 'warning-card',
          visualLabel: 'خطأ شائع',
          visualValue: 'عالج العَرَض | تجاهل المحفّز',
          layout: 'split',
          camera: 'pan-left',
          sfxId: 'none',
          showCharacter: true,
          durationSec: 4.3,
        },
        {
          id: makeId(),
          title: 'الفارق',
          narration: 'الذين ينجحون هنا يغيّرون متغيراً واحداً ويقيسونه، لا كل شيء.',
          pose: 'pointing',
          visualType: 'comparison-box',
          visualLabel: 'قبل وبعد',
          visualValue: 'غيّر كل شيء | غيّر متغيراً واحداً',
          layout: comparisonLayout,
          camera: 'pan-right',
          sfxId: 'none',
          showCharacter: false,
          durationSec: 4.4,
        },
      ];

  return [...base.slice(0, -1), ...deepExtras, base[base.length - 1]];
}

type CurateSfxOptions = {
  voiceoverEnabled?: boolean;
  sfxEnabled?: boolean;
};

function curateSceneSfx(
  scenes: RenderScenePayload[],
  topic: string,
  options: CurateSfxOptions = {},
): RenderScenePayload[] {
  if (scenes.length === 0) return scenes;
  if (options.sfxEnabled === false) {
    return scenes.map((scene) => ({ ...scene, sfxId: 'none', sfxAt: 0, sfxCues: [] }));
  }

  const silentVisualMode = options.voiceoverEnabled === false;
  const topicNight = isNightMoodText(topic);
  const evaluations = scenes.map((scene, index) => {
    const type = normalizeVisualType(scene.visualType);
    const moodText = [
      topic,
      scene.title,
      scene.narration,
      scene.visualLabel,
      scene.visualValue,
      scene.ambientScene,
      scene.background,
    ]
      .filter(Boolean)
      .join(' ');
    const night = topicNight || isNightMoodText(moodText);
    const calm = SFX_SOFT_MOOD.test(moodText);
    const pivotal = SFX_PIVOTAL_TYPES.has(type);
    const multiStep =
      type === 'step-timeline' ||
      type === 'bullet-list' ||
      type === 'generative-scene' ||
      type === 'comparison-box';
    const explicit = Boolean(
      scene.sfxId &&
        scene.sfxId !== 'none' &&
        scene.sfxId !== 'auto' &&
        SFX_CATALOG_IDS.has(scene.sfxId),
    );
    const score =
      (type === 'line-chart' || type === 'bar-chart' || type === 'circular-gauge'
        ? 3
        : 0) +
      (pivotal ? 2 : 0) +
      (multiStep ? 1 : 0) +
      (explicit ? 2 : 0);
    return { scene, index, type, night, calm, pivotal, multiStep, explicit, score };
  });

  const chosen = new Set<number>();
  for (const entry of evaluations) {
    if (entry.explicit || (entry.scene.sfxCues && entry.scene.sfxCues.length > 0)) {
      chosen.add(entry.index);
    }
  }
  const pickWithBreathingRoom = (
    candidates: typeof evaluations,
    target: number,
  ): Set<number> => {
    const result = new Set<number>();
    for (const entry of candidates) {
      if (result.has(entry.index)) continue;
      if (result.has(entry.index - 1) || result.has(entry.index + 1)) continue;
      result.add(entry.index);
      if (result.size >= target) break;
    }
    return result;
  };

  if (silentVisualMode) {
    const target = Math.min(
      scenes.length,
      Math.max(1, Math.ceil(scenes.length * 0.6)),
    );
    const candidates = evaluations
      .slice()
      .sort(
        (a, b) =>
          Number(b.explicit) - Number(a.explicit) ||
          b.score - a.score ||
          a.index - b.index,
      );
    for (const index of pickWithBreathingRoom(candidates, target)) {
      chosen.add(index);
    }
  } else {
    const maxSfx = Math.max(1, scenes.length);
    if (!topicNight) {
      const candidates = evaluations
        .filter(
          (entry) =>
            !entry.night && !entry.calm && entry.pivotal && entry.score > 0,
        )
        .sort((a, b) => b.score - a.score || a.index - b.index);
      for (const index of pickWithBreathingRoom(candidates, maxSfx)) {
        chosen.add(index);
      }
    }
  }

  const earlySfxStart = (scene: RenderScenePayload, fallback: number): number => {
    const duration = Math.max(0.5, Number(scene.durationSec) || 0);
    const maxStart = Math.max(0.12, Math.min(1.2, duration * 0.25));
    const requested = Number(scene.sfxAt);
    const start = Number.isFinite(requested) ? requested : fallback;
    return Number(Math.min(maxStart, Math.max(0.12, start)).toFixed(2));
  };

  return scenes.map((scene, index) => {
    const entry = evaluations[index];
    if (!chosen.has(index)) {
      return { ...scene, sfxId: 'none', sfxAt: 0, sfxCues: [] };
    }

    const previousSound =
      scene.sfxId && !['auto', 'none'].includes(scene.sfxId)
        ? scene.sfxId
        : '';
    const explicitSound =
      previousSound &&
      !FORBIDDEN_SFX_IDS.has(previousSound) &&
      SFX_CATALOG_IDS.has(previousSound)
        ? previousSound
        : '';

    if (silentVisualMode) {
      const palette =
        entry.night || entry.calm
          ? SILENT_SFX_CALM
          : SILENT_SFX_BY_TYPE[entry.type] || [
              'pop-soft',
              'click-subtle',
              'whoosh-soft',
            ];
      const sound =
        explicitSound || palette[index % palette.length] || 'pop-soft';
      return {
        ...scene,
        sfxId: sound,
        sfxAt: earlySfxStart(
          scene,
          Math.min(0.45, 0.15 + (index % 4) * 0.07),
        ),
      };
    }

    const sound =
      entry.night || entry.calm
        ? SFX_BY_TYPE[entry.type] || 'whoosh-soft'
        : explicitSound || SFX_BY_TYPE[entry.type] || 'whoosh-soft';
    return {
      ...scene,
      sfxId: sound,
      sfxAt: earlySfxStart(scene, 0.2),
    };
  });
}

function hashTopic(value: string): number {
  return Array.from(value).reduce(
    (total, char, index) => (total + char.charCodeAt(0) * (index + 5)) % 100000,
    0,
  );
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}

function contentHash(value: unknown): string {
  return crypto
    .createHash('sha256')
    .update(stableStringify(value))
    .digest('hex');
}

let sceneArtifactCache: SceneArtifactCacheStore | null = null;

function loadSceneArtifactCache(): SceneArtifactCacheStore {
  if (sceneArtifactCache) return sceneArtifactCache;
  try {
    const parsed = JSON.parse(
      fs.readFileSync(SCENE_CACHE_INDEX_FILE, 'utf8'),
    ) as Partial<SceneArtifactCacheStore>;
    sceneArtifactCache = {
      version: 1,
      audio: parsed.audio && typeof parsed.audio === 'object' ? parsed.audio : {},
      segments:
        parsed.segments && typeof parsed.segments === 'object' ? parsed.segments : {},
    };
  } catch {
    sceneArtifactCache = { version: 1, audio: {}, segments: {} };
  }
  return sceneArtifactCache;
}

function saveSceneArtifactCache(): void {
  if (!sceneArtifactCache) return;
  try {
    fs.mkdirSync(SCENE_CACHE_DIR, { recursive: true });
    writeJsonFile(SCENE_CACHE_INDEX_FILE, sceneArtifactCache);
  } catch {
    // Caching must never break a render or a smart edit.
  }
}

function sceneAudioCacheHash(
  scene: RenderScenePayload,
  voice: {
    voiceProvider?: VoiceProviderId;
    voiceId: string;
    modelId: string;
    stability: number;
    similarityBoost: number;
    style: number;
    speakerBoost: boolean;
    speed: number;
  },
): string {
  return contentHash({
    narration: scene.narration,
    voiceProvider: voice.voiceProvider || 'elevenlabs',
    voiceId: voice.voiceId,
    modelId: voice.modelId,
    stability: voice.stability,
    similarityBoost: voice.similarityBoost,
    style: voice.style,
    speakerBoost: voice.speakerBoost,
    speed: voice.speed,
  });
}

function readGeneratedComponentSource(componentName: string | undefined): string | null {
  if (!componentName || !isValidGeneratedComponentName(componentName)) return null;
  try {
    return fs.readFileSync(path.join(GENERATED_DIR, `${componentName}.tsx`), 'utf8');
  } catch {
    return null;
  }
}

function sceneSegmentCacheHash(
  scene: RenderScenePayload,
  job: RenderJob,
  startFrame: number,
  endFrame: number,
): string {
  const componentSource = readGeneratedComponentSource(scene.generatedComponent);
  return contentHash({
    scene,
    generatedComponentHash: componentSource ? contentHash(componentSource) : null,
    visualStyle: job.visualStyle,
    aspectRatio: job.aspectRatio,
    fps: job.fps,
    brandKit: job.brandKit,
    scriptLanguage: job.scriptLanguage,
    scriptDepth: job.scriptDepth,
    creativeCodeMode: job.creativeCodeMode,
    scriptPacing: job.scriptPacing,
    captionAnimationStyle: job.captionAnimationStyle,
      captionColors: job.captionColors,
      captionBottomOffset: job.captionBottomOffset,
      captionSize: job.captionSize,
      wordsPerScreen: job.wordsPerScreen,
    captionsEnabled: job.captionsEnabled,
    voiceoverEnabled: job.voiceoverEnabled,
    cleanBrollMode: job.cleanBrollMode,
    respectSafeZone: job.respectSafeZone,
    sfxEnabled: job.sfxEnabled,
    transitionDurationInFrames: TRANSITION_DURATION_IN_FRAMES,
    startFrame,
    endFrame,
  });
}

function seedSceneAudioCache(
  scenes: RenderScenePayload[],
  voice: {
    voiceProvider?: VoiceProviderId;
    voiceId: string;
    modelId: string;
    stability: number;
    similarityBoost: number;
    style: number;
    speakerBoost: boolean;
    speed: number;
  },
): void {
  const cache = loadSceneArtifactCache();
  let changed = false;
  for (const scene of scenes) {
    const audioSrc = scene.audioSrc?.replace(/^\/+/, '');
    if (!audioSrc) continue;
    const hash = sceneAudioCacheHash(scene, voice);
    cache.audio[hash] = {
      hash,
      audioSrc,
      audioDuration: scene.audioDuration,
      ...(scene.wordTimings && scene.wordTimings.length > 0
        ? { wordTimings: scene.wordTimings }
        : {}),
      updatedAt: Date.now(),
    };
    changed = true;
  }
  if (changed) saveSceneArtifactCache();
}

function sceneDurationInFrames(scene: RenderScenePayload, fps: number): number {
  const explicit = Number(scene.durationInFrames);
  if (Number.isFinite(explicit) && explicit > 0) {
    return Math.max(1, Math.round(explicit));
  }
  return Math.max(1, Math.round(scene.durationSec * fps));
}

function applyPromptOnlyPacing(
  scenes: RenderScenePayload[],
  targetDuration: ExportTargetDuration | undefined,
  fps: number,
): number {
  if (scenes.length === 0) return 0;
  const effective = targetDuration && targetDuration !== 'auto' ? targetDuration : '60';
  const seconds = Number(effective);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;

  const targetFrames = Math.max(1, Math.round(seconds * fps));
  const contentFrames = Math.max(scenes.length, targetFrames);
  const weights = scenes.map((scene) => {
    const weight = Number(scene.durationSec);
    return Number.isFinite(weight) && weight > 0 ? weight : 1;
  });
  const totalWeight = weights.reduce((total, weight) => total + weight, 0) || scenes.length;
  const exactFrames = weights.map((weight) => (contentFrames * weight) / totalWeight);
  let frames = exactFrames.map((value) => Math.max(1, Math.floor(value)));
  let assigned = frames.reduce((total, value) => total + value, 0);
  const order = exactFrames
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);
  let cursor = 0;
  while (assigned < contentFrames && order.length > 0) {
    frames[order[cursor % order.length].index] += 1;
    assigned += 1;
    cursor += 1;
  }
  while (assigned > contentFrames && frames.length > 0) {
    const largest = frames.reduce(
      (best, value, index) => (value > frames[best] ? index : best),
      0,
    );
    if (frames[largest] <= 1) break;
    frames[largest] -= 1;
    assigned -= 1;
  }

  scenes.forEach((scene, index) => {
    const sceneFrames = frames[index] ?? 1;
    scene.audioSrc = undefined;
    scene.audioDataUrl = undefined;
    scene.audioDuration = undefined;
    scene.durationInFrames = sceneFrames;
    scene.durationSec = Number((sceneFrames / fps).toFixed(6));
  });

  return targetFrames;
}

function sceneWindows(scenes: RenderScenePayload[]): Array<{
  id: string;
  index: number;
  startSecond: number;
  endSecond: number;
}> {
  let cursor = 0;
  return scenes.map((scene, index) => {
    const startSecond = cursor;
    cursor += Math.max(0.1, scene.durationSec || 0);
    return {
      id: scene.id,
      index,
      startSecond: Number(startSecond.toFixed(3)),
      endSecond: Number(cursor.toFixed(3)),
    };
  });
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const h = ((hue % 360) + 360) % 360;
  const s = Math.min(100, Math.max(0, saturation)) / 100;
  const l = Math.min(100, Math.max(0, lightness)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const segment = Math.floor(h / 60) % 6;
  const rgb =
    segment === 0
      ? [c, x, 0]
      : segment === 1
        ? [x, c, 0]
        : segment === 2
          ? [0, c, x]
          : segment === 3
            ? [0, x, c]
            : segment === 4
              ? [x, 0, c]
              : [c, 0, x];
  return `#${rgb
    .map((channel) =>
      Math.round((channel + m) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

function buildAiDesign(topic: string, visualStyle: string) {
  const seed = hashTopic(topic || 'zoedit-studio');
  const hue = seed % 360;
  const dark = visualStyle === 'modern-dark' || visualStyle === 'modern_dark';
  return {
    accentColor: hslToHex(hue, 78, dark ? 58 : 46),
    bgColor: dark ? hslToHex(hue + 12, 42, 8) : hslToHex(hue + 18, 26, 96),
    secondaryColor: hslToHex(hue + 52, 72, dark ? 62 : 50),
    highlightColor: hslToHex(hue + 128, 70, dark ? 60 : 44),
    mood: ['cinematic glow', 'editorial calm', 'kinetic energy', 'deep focus', 'electric dusk'][seed % 5],
    seed,
  };
}

function applySceneVariety(
  scenes: RenderScenePayload[],
  requestedPreset: string,
  topic: string,
): RenderScenePayload[] {
  const preset = normalizeBackgroundPreset(requestedPreset);
  const seed = hashTopic(topic || scenes.map((scene) => scene.title).join(' '));
  const layouts: SceneLayout[] = ['split', 'overlay', 'stacked', 'centered'];
  const cameras: CameraMove[] = [
    'slow-zoom-in',
    'pan-left',
    'push-in',
    'slow-zoom-out',
    'pan-right',
  ];
  let previousLayout: SceneLayout | undefined;
  let previousCamera: CameraMove | undefined;
  let previousBackground: BackgroundPresetId | undefined;

  return scenes.map((scene, index) => {
    let layout = scene.layout;
    if (!layout || layout === previousLayout) {
      layout = layouts[(index + seed) % layouts.length];
      if (layout === previousLayout) {
        layout = layouts[(layouts.indexOf(layout) + 1) % layouts.length];
      }
    }
    let camera = scene.camera;
    if (!camera || camera === previousCamera) {
      camera = cameras[(index + seed) % cameras.length];
      if (camera === previousCamera) {
        camera = cameras[(cameras.indexOf(camera) + 1) % cameras.length];
      }
    }
    let backgroundPreset: BackgroundPresetId;
    if (preset === 'ai-free') {
      backgroundPreset =
        SCENE_BACKGROUND_PRESETS[(seed + index * 3) % SCENE_BACKGROUND_PRESETS.length];
      if (backgroundPreset === previousBackground) {
        const currentIndex = SCENE_BACKGROUND_PRESETS.indexOf(
          backgroundPreset as Exclude<BackgroundPresetId, 'ai-free'>,
        );
        backgroundPreset =
          SCENE_BACKGROUND_PRESETS[(currentIndex + 1) % SCENE_BACKGROUND_PRESETS.length];
      }
    } else {
      backgroundPreset = preset;
    }
    previousLayout = layout;
    previousCamera = camera;
    previousBackground = backgroundPreset;
    return {
      ...scene,
      layout,
      camera,
      backgroundPreset,
    };
  });
}

function normalizeWordTimings(raw: unknown): TtsWordTiming[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const timings: TtsWordTiming[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const word = typeof record.word === 'string' ? record.word.trim() : '';
    const start = Number(record.start);
    const end = Number(record.end);
    if (!word || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end <= start) continue;
    timings.push({
      word: word.slice(0, 120),
      start: Number(Math.max(0, start).toFixed(4)),
      end: Number(Math.max(start + 0.02, end).toFixed(4)),
    });
    if (timings.length >= 2000) break;
  }
  timings.sort((a, b) => a.start - b.start);
  return timings.length > 0 ? timings : undefined;
}

function normalizeScenes(rawScenes: unknown[]): RenderScenePayload[] {
  const validPoses = new Set([
    'idle',
    'walking',
    'explaining',
    'thinking',
    'shocked',
    'happy',
    'sad',
    'pointing',
    'celebrating',
    'idea',
    'facepalm',
  ]);
  const validLayouts = new Set<SceneLayout>(['split', 'stacked', 'overlay', 'centered']);
  const validCameras = new Set<CameraMove>([
    'slow-zoom-in',
    'slow-zoom-out',
    'pan-left',
    'pan-right',
    'push-in',
    'static',
  ]);

  return rawScenes.slice(0, 16).map((item, idx) => {
    const record = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const poseRaw = typeof record.pose === 'string' ? record.pose.toLowerCase() : 'explaining';
    const typeRaw = typeof record.visualType === 'string' ? record.visualType.toLowerCase() : 'stat-number';
    const durationRaw = Number(record.durationSec);
    const durationFramesRaw = Number(record.durationInFrames);
    const audioDataUrl = typeof record.audioDataUrl === 'string' ? record.audioDataUrl : undefined;
    const audioSrc = typeof record.audioSrc === 'string' ? record.audioSrc : undefined;
    const audioDurationRaw = Number(record.audioDuration);
    const wordTimings = normalizeWordTimings(record.wordTimings);
    const sfxIdRaw =
      typeof record.sfxId === 'string' && record.sfxId.trim()
        ? record.sfxId.trim().slice(0, 300)
        : 'none';
    const sfxId = FORBIDDEN_SFX_IDS.has(sfxIdRaw) ? 'none' : sfxIdRaw;
    const sfxPrompt =
      typeof record.sfxPrompt === 'string' && record.sfxPrompt.trim()
        ? record.sfxPrompt.trim().slice(0, 450)
        : undefined;
    const sfxAtRaw = Number(record.sfxAt);
    const sfxCues = normalizeSfxCues(record.sfxCues);
    const layoutRaw = typeof record.layout === 'string' ? record.layout.toLowerCase() : '';
    const cameraRaw = typeof record.camera === 'string' ? record.camera.toLowerCase() : '';
    const background =
      typeof record.background === 'string' && record.background.trim()
        ? record.background.trim().slice(0, 300)
        : undefined;
    const backgroundPreset =
      typeof record.backgroundPreset === 'string' && (BACKGROUND_PRESET_IDS as readonly string[]).includes(record.backgroundPreset)
        ? record.backgroundPreset
        : undefined;
    const visualKeywords = Array.isArray(record.visualKeywords)
      ? record.visualKeywords
          .filter((word): word is string => typeof word === 'string' && Boolean(word.trim()))
          .map((word) => word.trim().slice(0, 48))
          .slice(0, 6)
      : typeof record.visualKeywords === 'string'
        ? record.visualKeywords
            .split(/[|,،·]/)
            .map((word) => word.trim().slice(0, 48))
            .filter(Boolean)
            .slice(0, 6)
        : undefined;
    const motifRaw = typeof record.motif === 'string' ? record.motif.trim().toLowerCase() : '';
    const motif = (GENERATIVE_MOTIFS as readonly string[]).includes(motifRaw) ? motifRaw : undefined;
    const showCharacterRaw = record.showCharacter;
    const showCharacter =
      typeof showCharacterRaw === 'boolean' ? showCharacterRaw : undefined;
    const generatedComponentRaw =
      typeof record.generatedComponent === 'string'
        ? record.generatedComponent.trim()
        : typeof record.customComponent === 'string'
          ? record.customComponent.trim()
          : '';
    const generatedComponent = /^[A-Za-z_$][A-Za-z0-9_$]{2,64}$/.test(generatedComponentRaw)
      ? generatedComponentRaw
      : undefined;
    const customCodeBrief =
      typeof record.customCodeBrief === 'string' && record.customCodeBrief.trim()
        ? record.customCodeBrief.trim().slice(0, 1200)
        : undefined;
    const characters = normalizeSceneCharacters(record.characters);
    const characterLayoutRaw =
      typeof record.characterLayout === 'string' ? record.characterLayout.toLowerCase() : '';
    const characterLayout =
      characterLayoutRaw === 'side-by-side' || characterLayoutRaw === 'top-bottom'
        ? (characterLayoutRaw as 'side-by-side' | 'top-bottom')
        : undefined;
    const ambientScene = normalizeAmbientScene(record.ambientScene);
    const sceneId =
      typeof record.id === 'string' && /^[a-zA-Z0-9._-]{2,80}$/.test(record.id.trim())
        ? record.id.trim()
        : `scene-${crypto.randomUUID().slice(0, 8)}`;
    return {
      id: sceneId,
      title: typeof record.title === 'string' && record.title.trim() ? record.title.trim().slice(0, 80) : `المشهد ${idx + 1}`,
      narration:
        typeof record.narration === 'string' && record.narration.trim()
          ? record.narration.trim().slice(0, 600)
          : 'نص تعليق صوتي للمشهد.',
      pose: validPoses.has(poseRaw) ? poseRaw : 'explaining',
      visualType: normalizeVisualType(typeRaw),
      visualLabel:
        typeof record.visualLabel === 'string' && record.visualLabel.trim()
          ? record.visualLabel.trim().slice(0, 80)
          : 'معلومة رئيسية',
      visualValue:
        typeof record.visualValue === 'string' && record.visualValue.trim()
          ? record.visualValue.trim().slice(0, 160)
          : '100%',
      visualPrompt:
        typeof record.visualPrompt === 'string' && record.visualPrompt.trim()
          ? record.visualPrompt.trim().slice(0, 500)
          : undefined,
      visualSvg:
        typeof record.visualSvg === 'string' && record.visualSvg.trim()
          ? record.visualSvg.trim().slice(0, 20000)
          : undefined,
      audioDataUrl,
      audioSrc,
      audioDuration:
        Number.isFinite(audioDurationRaw) && audioDurationRaw > 0
          ? Number(audioDurationRaw.toFixed(3))
          : undefined,
      ...(wordTimings ? { wordTimings } : {}),
      sfxId,
      sfxPrompt,
      sfxAt: Number.isFinite(sfxAtRaw) ? Math.min(8, Math.max(0, Number(sfxAtRaw.toFixed(2)))) : 0,
      sfxCues,
      layout: validLayouts.has(layoutRaw as SceneLayout) ? (layoutRaw as SceneLayout) : undefined,
      camera: validCameras.has(cameraRaw as CameraMove) ? (cameraRaw as CameraMove) : undefined,
      background,
      backgroundPreset,
      visualKeywords: visualKeywords && visualKeywords.length > 0 ? visualKeywords : undefined,
      motif,
      showCharacter,
      generatedComponent,
      customCodeBrief,
      characters,
      characterLayout,
      ambientScene,
      durationSec:
        Number.isFinite(durationRaw) && durationRaw > 0
          ? Number(durationRaw.toFixed(3))
          : 4,
      durationInFrames:
        Number.isFinite(durationFramesRaw) && durationFramesRaw > 0
          ? Math.max(1, Math.round(durationFramesRaw))
          : undefined,
    };
  });
}

function extractJsonArray(text: string): unknown[] | null {
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { scenes?: unknown[] }).scenes)) {
      return (parsed as { scenes: unknown[] }).scenes;
    }
  } catch {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start !== -1 && end > start) {
      try {
        const sliced = JSON.parse(cleaned.slice(start, end + 1));
        if (Array.isArray(sliced)) return sliced;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function readParentData(): ParentVideoData | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as ParentVideoData;
    if (!parsed || !Array.isArray(parsed.scenes)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeJsonFile(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, filePath);
}

function restrictPrivateFile(filePath: string): void {
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Permissions are best-effort on non-POSIX filesystems.
  }
}

function ensurePrivateStateDir(): void {
  fs.mkdirSync(ZOEDIT_HOME_DIR, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(ZOEDIT_HOME_DIR, 0o700);
  } catch {
    // Permissions are best-effort on non-POSIX filesystems.
  }
}

type MediaFileInfo = {
  name: string;
  type: 'video' | 'audio' | 'sfx';
  size: number;
  modified: number;
  url: string;
  title?: string;
  downloadName?: string;
  hasState?: boolean;
  stateUrl?: string;
};

let remotionStudioProcess: ChildProcess | null = null;
let remotionStudioUiProcess: ChildProcess | null = null;
let lastStudioSpawnError: string | null = null;
const studioLifecycleVersion: Record<StudioProcessKind, number> = {
  studio: 0,
  'studio-ui': 0,
};
const studioReadyCache = new Map<StudioProcessKind, number>();
let dashboardHttpServer: HttpServer | null = null;
let apiRuntime: { shutdown: () => void } | null = null;
let dashboardShuttingDown = false;

type StudioProcessKind = 'studio' | 'studio-ui';

interface StudioLaunchResult {
  running: boolean;
  started: boolean;
  port: number;
  url: string;
  pid?: number;
  pids?: number[];
  recovered?: boolean;
  external?: boolean;
  error?: string;
}

const activeExportProcesses = new Set<ChildProcess>();
const cancelledExportJobs = new Set<string>();
const exportStreamEmitters = new Map<
  string,
  (eventName: string, payload: Record<string, unknown>) => void
>();

function trackExportProcess(child: ChildProcess): ChildProcess {
  activeExportProcesses.add(child);
  const cleanup = () => {
    activeExportProcesses.delete(child);
  };
  child.once('close', cleanup);
  child.once('error', cleanup);
  return child;
}

function killProcessTree(child: ChildProcess): void {
  if (!child || child.killed) return;
  try {
    if (child.pid && process.platform !== 'win32') {
      process.kill(-child.pid, 'SIGKILL');
      return;
    }
  } catch {
    // Fall back to killing the direct child below.
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Process already exited.
  }
}

function killAllExportProcesses(): void {
  for (const child of Array.from(activeExportProcesses)) {
    killProcessTree(child);
  }
  activeExportProcesses.clear();
}

function shutdownDashboard(exitCode = 0): void {
  if (dashboardShuttingDown) return;
  dashboardShuttingDown = true;

  try {
    apiRuntime?.shutdown();
  } catch {
    // Queue persistence is best-effort during shutdown.
  }

  const forceExit = setTimeout(() => process.exit(exitCode), 3000);
  forceExit.unref();

  try {
    killAllExportProcesses();
  } catch {
    // Best-effort cleanup.
  }

  for (const kind of ['studio', 'studio-ui'] as const) {
    const child = trackedStudioProcess(kind);
    if (isProcessAlive(child)) {
      killProcessTree(child);
    }
    setTrackedStudioProcess(kind, null);
  }

  if (!dashboardHttpServer) {
    process.exit(exitCode);
    return;
  }

  dashboardHttpServer.close(() => process.exit(exitCode));
  dashboardHttpServer.closeAllConnections?.();
}

function isExportCancelled(jobId: string): boolean {
  return cancelledExportJobs.has(jobId);
}

function throwIfExportCancelled(jobId: string): void {
  if (isExportCancelled(jobId)) {
    throw new Error('تم إيقاف عملية التصدير بواسطة المستخدم.');
  }
}

interface MediaTitleRecord {
  title: string;
  downloadName: string;
  jobId?: string;
  createdAt: number;
}

function readMediaTitleMap(): Record<string, MediaTitleRecord> {
  try {
    const raw = JSON.parse(fs.readFileSync(MEDIA_TITLES_FILE, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const result: Record<string, MediaTitleRecord> = {};
    for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Record<string, unknown>;
      if (typeof record.title !== 'string' || !record.title.trim()) continue;
      result[name] = {
        title: record.title.trim().slice(0, 140),
        downloadName:
          typeof record.downloadName === 'string' && record.downloadName.trim()
            ? record.downloadName.trim()
            : name,
        jobId: typeof record.jobId === 'string' ? record.jobId : undefined,
        createdAt: Number.isFinite(Number(record.createdAt))
          ? Number(record.createdAt)
          : Date.now(),
      };
    }
    return result;
  } catch {
    return {};
  }
}

function writeMediaTitleMap(map: Record<string, MediaTitleRecord>): void {
  const entries = Object.entries(map).sort((a, b) => b[1].createdAt - a[1].createdAt);
  const trimmed = Object.fromEntries(entries.slice(0, 500));
  writeJsonFile(MEDIA_TITLES_FILE, trimmed);
}

function slugifyToAscii(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
}

function dateStamp(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function deriveVideoTitle(job: RenderJob, prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').replace(/^[#>*\-\s]+/, '').trim();
  if (cleaned) {
    const firstSentence = cleaned.split(/(?<=[.!?])\s/)[0] || cleaned;
    const concise = firstSentence
      .replace(/^(?:create|make|generate|write|design|produce)\s+(?:a|an|the)?\s*/i, '')
      .trim();
    const title = (concise || cleaned).slice(0, 80).replace(/[\s,;:.\-]+$/, '');
    if (title) return title;
  }
  const sceneTitle = job.scenes.find((scene) => scene.title?.trim())?.title?.trim();
  return sceneTitle ? sceneTitle.slice(0, 80) : 'Zoedit Studio video';
}

function makeOutputName(title: string, jobId: string, createdAt: number): string {
  const slug = slugifyToAscii(title) || 'zoedit-studio-video';
  return `${slug}-${dateStamp(createdAt)}-${jobId.slice(0, 6)}.mp4`;
}

function renderOutputPath(job: RenderJob): string {
  return job.outputName
    ? path.join(OUT_DIR, job.outputName)
    : path.join(OUT_DIR, `${job.id}.mp4`);
}

function registerMediaTitle(fileName: string | undefined, title: string, jobId?: string): void {
  if (!fileName) return;
  const map = readMediaTitleMap();
  map[fileName] = {
    title: title.trim().slice(0, 140) || fileName,
    downloadName: fileName,
    jobId,
    createdAt: Date.now(),
  };
  try {
    writeMediaTitleMap(map);
  } catch (error) {
    console.warn('[media] failed to persist video title metadata', error);
  }
}

function projectSnapshotFileName(videoFileName: string): string {
  return `${videoFileName.replace(/\.(mp4|webm|mov|m4v)$/i, '')}.state.json`;
}

function listMediaFiles(dir: string, type: MediaFileInfo['type'], urlPrefix: string): MediaFileInfo[] {
  const titles = type === 'video' ? readMediaTitleMap() : {};
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .filter((entry) => {
        if (type === 'video') return /\.(mp4|webm|mov|m4v)$/i.test(entry.name);
        return /\.(mp3|wav|ogg|m4a|aac|flac|webm)$/i.test(entry.name);
      })
      .map((entry) => {
        const filePath = path.join(dir, entry.name);
        const stat = fs.statSync(filePath);
        const meta = titles[entry.name];
        const hasState =
          type === 'video' &&
          fs.existsSync(path.join(dir, projectSnapshotFileName(entry.name)));
        return {
          name: entry.name,
          type,
          size: stat.size,
          modified: stat.mtimeMs,
          url: `${urlPrefix}/${encodeURIComponent(entry.name)}`,
          ...(meta
            ? { title: meta.title, downloadName: meta.downloadName }
            : {}),
          ...(hasState
            ? {
                hasState: true,
                stateUrl: `/api/media/state/${encodeURIComponent(entry.name)}`,
              }
            : {}),
        };
      })
      .sort((a, b) => b.modified - a.modified);
  } catch {
    return [];
  }
}

function safeMediaName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) return null;
  return name;
}

function isPathInside(parentDir: string, candidatePath: string): boolean {
  const parent = path.resolve(parentDir);
  const candidate = path.resolve(candidatePath);
  return candidate === parent || candidate.startsWith(`${parent}${path.sep}`);
}

function collectReferencedAudio(): Set<string> {
  const referenced = new Set<string>();
  const addFromScenes = (scenes: unknown) => {
    if (!Array.isArray(scenes)) return;
    for (const item of scenes) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const candidates = [record.audioSrc, record.audioDataUrl];
      for (const candidate of candidates) {
        if (typeof candidate !== 'string') continue;
        const cleaned = candidate.replace(/^\/+/, '').replace(/^audio\//, '');
        if (cleaned && !cleaned.startsWith('data:')) referenced.add(cleaned);
      }
    }
  };
  const data = readParentData();
  addFromScenes(data?.scenes);
  const project = readProjectState();
  addFromScenes(project?.scenes);
  return referenced;
}

function checkPortOpen(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const finish = (open: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(1200);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

const STUDIO_START_TIMEOUT_MS = 45_000;
const STUDIO_START_POLL_MS = 400;

function isProcessAlive(child: ChildProcess | null): child is ChildProcess {
  return Boolean(
    child &&
      child.pid &&
      child.exitCode === null &&
      child.signalCode === null &&
      !child.killed,
  );
}

function isZombiePid(pid: number): boolean {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const state = stat.slice(stat.lastIndexOf(')') + 2).charAt(0);
    return state === 'Z' || state === 'X' || state === 'x';
  } catch {
    return false;
  }
}

function isPidRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  return !isZombiePid(pid);
}

function trackedStudioProcess(kind: StudioProcessKind): ChildProcess | null {
  return kind === 'studio' ? remotionStudioProcess : remotionStudioUiProcess;
}

function setTrackedStudioProcess(kind: StudioProcessKind, child: ChildProcess | null): void {
  if (kind === 'studio') {
    remotionStudioProcess = child;
  } else {
    remotionStudioUiProcess = child;
  }
}

function resolvePackageFile(
  requireFn: NodeJS.Require,
  packageName: string,
  relativeFile: string,
): string | null {
  try {
    const packageJson = requireFn.resolve(`${packageName}/package.json`);
    const candidate = path.join(path.dirname(packageJson), relativeFile);
    return fs.existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function resolveRemotionCli(): { command: string; args: string[] } {
  const localCli = path.join(
    PROJECT_ROOT,
    'node_modules',
    '@remotion',
    'cli',
    'remotion-cli.js',
  );
  const cliPath = fs.existsSync(localCli)
    ? localCli
    : resolvePackageFile(PROJECT_REQUIRE, '@remotion/cli', 'remotion-cli.js');
  if (!cliPath) {
    throw new Error(
      'Remotion CLI is not installed. Run `npm install -g .` again or run `npm install` inside the Zoedit Studio project directory.',
    );
  }
  return { command: process.execPath, args: [cliPath] };
}

function openStudioLogFd(): number | null {
  try {
    fs.mkdirSync(ZOEDIT_HOME_DIR, { recursive: true });
    // Open synchronously so the descriptor exists before spawn(); a lazily
    // created WriteStream has fd: null at this point and spawn() rejects it.
    return fs.openSync(STUDIO_LOG_FILE, 'a');
  } catch {
    return null;
  }
}

function spawnStudioProcess(port: number, kind: StudioProcessKind): ChildProcess {
  lastStudioSpawnError = null;
  const { command, args } = resolveRemotionCli();
  const logFd = openStudioLogFd();
  const logStdio = logFd === null ? 'ignore' : logFd;
  let child: ChildProcess;
  try {
    child = spawn(
      command,
      [
        ...args,
        'studio',
        path.relative(PROJECT_ROOT, REMOTION_ENTRY),
        '--port',
        String(port),
        '--host',
        '127.0.0.1',
        '--no-open',
        '--dark-mode',
      ],
      {
        cwd: PROJECT_ROOT,
        env: buildChildEnv(true),
        // Detached keeps Studio in its own process group so it survives the
        // dashboard request/server lifecycle and keeps running after export.
        detached: process.platform !== 'win32',
        stdio: ['ignore', logStdio, logStdio],
        windowsHide: true,
      },
    );
  } finally {
    // The child holds a duplicated descriptor; the parent copy is no longer
    // needed once spawn() returns.
    if (logFd !== null) {
      try {
        fs.closeSync(logFd);
      } catch {
        // Ignore double-close races.
      }
    }
  }

  const clearReference = () => {
    if (trackedStudioProcess(kind) === child) {
      setTrackedStudioProcess(kind, null);
      studioReadyCache.delete(kind);
    }
  };

  child.once('error', (error) => {
    lastStudioSpawnError = error instanceof Error ? error.message : String(error);
    console.error(`[studio] ${kind} failed to start:`, error);
    clearReference();
  });
  child.once('exit', (code, signal) => {
    console.warn(`[studio] ${kind} exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`);
    clearReference();
  });

  setTrackedStudioProcess(kind, child);
  child.unref();
  return child;
}

async function checkStudioHttp(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/__remotion_config`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return false;
    const config = (await response.json()) as { isRemotion?: unknown };
    return config?.isRemotion === true;
  } catch {
    return false;
  }
}

async function waitForStudio(
  port: number,
  child: ChildProcess,
  timeoutMs: number,
): Promise<'ready' | 'exited' | 'timeout'> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(child)) {
      return (await checkPortOpen(port)) && (await checkStudioHttp(port)) ? 'ready' : 'exited';
    }
    if ((await checkPortOpen(port)) && (await checkStudioHttp(port))) {
      return 'ready';
    }
    await new Promise((resolve) => setTimeout(resolve, STUDIO_START_POLL_MS));
  }
  return 'timeout';
}

const studioLaunchPromises = new Map<StudioProcessKind, Promise<StudioLaunchResult>>();

function stoppedStudioResult(kind: StudioProcessKind, port: number): StudioLaunchResult {
  return {
    running: false,
    started: false,
    port,
    url: `http://localhost:${port}`,
    error:
      kind === 'studio-ui'
        ? 'تم إيقاف Remotion Studio. أعد فتحه لبدء عملية جديدة.'
        : 'تم إيقاف عملية Remotion Studio.',
  };
}

async function ensureStudioProcess(
  kind: StudioProcessKind,
  port: number,
  timeoutMs = STUDIO_START_TIMEOUT_MS,
): Promise<StudioLaunchResult> {
  const readyAt = studioReadyCache.get(kind);
  if (readyAt && Date.now() - readyAt < 1500) {
    const tracked = trackedStudioProcess(kind);
    if (!tracked || isProcessAlive(tracked)) {
      return {
        running: true,
        started: false,
        port,
        url: `http://localhost:${port}`,
        ...(tracked && tracked.pid ? { pid: tracked.pid } : {}),
      };
    }
    studioReadyCache.delete(kind);
  }

  const inFlight = studioLaunchPromises.get(kind);
  if (inFlight) return inFlight;

  const launch = launchStudioProcess(kind, port, timeoutMs).finally(() => {
    if (studioLaunchPromises.get(kind) === launch) {
      studioLaunchPromises.delete(kind);
    }
  });
  studioLaunchPromises.set(kind, launch);
  return launch;
}

async function launchStudioProcess(
  kind: StudioProcessKind,
  port: number,
  timeoutMs: number,
): Promise<StudioLaunchResult> {
  const url = `http://localhost:${port}`;
  const lifecycle = studioLifecycleVersion[kind];
  const isCurrentLifecycle = () => studioLifecycleVersion[kind] === lifecycle;
  if (port === PORT) {
    return {
      running: false,
      started: false,
      port,
      url,
      error: 'لا يمكن تشغيل Remotion Studio على منفذ لوحة التحكم نفسه.',
    };
  }
  const tracked = trackedStudioProcess(kind);
  const trackedAlive = isProcessAlive(tracked);

  if (!trackedAlive && (await checkPortOpen(port))) {
    if (await checkStudioHttp(port)) {
      if (!isCurrentLifecycle()) return stoppedStudioResult(kind, port);
      studioReadyCache.set(kind, Date.now());
      return {
        running: true,
        started: false,
        external: true,
        port,
        url,
      };
    }
    const pids = await findPidsOnPort(port);
    return {
      running: false,
      started: false,
      port,
      url,
      pids,
      error:
        pids.length > 0
          ? `المنفذ ${port} مشغول بعملية أخرى (PID: ${pids.join(', ')}). أوقفها أو أعد تشغيل خادم Zoedit Studio ثم أعد المحاولة.`
          : `المنفذ ${port} مفتوح لكنه لا يستجيب لـ Remotion Studio. تحقق من العمليات التي تستخدمه ثم أعد المحاولة.`,
    };
  }

  if (!isCurrentLifecycle()) return stoppedStudioResult(kind, port);

  let child = trackedAlive ? tracked : null;
  if (!child) {
    try {
      child = spawnStudioProcess(port, kind);
    } catch (error) {
      return {
        running: false,
        started: false,
        port,
        url,
        error: error instanceof Error ? error.message : 'تعذر تشغيل Remotion Studio.',
      };
    }
  }

  let status = await waitForStudio(port, child, timeoutMs);
  let recovered = false;
  if (!isCurrentLifecycle()) return stoppedStudioResult(kind, port);

  if (status === 'exited') {
    // The previous launch exited early (stale instance, crash, or a port race).
    // Clear the dead reference and try exactly once more so the dashboard can
    // recover without needing a server restart.
    setTrackedStudioProcess(kind, null);
    studioReadyCache.delete(kind);
    if (!isCurrentLifecycle()) return stoppedStudioResult(kind, port);
    try {
      child = spawnStudioProcess(port, kind);
      recovered = true;
      status = await waitForStudio(port, child, timeoutMs);
      if (!isCurrentLifecycle()) return stoppedStudioResult(kind, port);
    } catch (error) {
      return {
        running: false,
        started: true,
        recovered: true,
        port,
        url,
        error: error instanceof Error ? error.message : 'تعذر تشغيل Remotion Studio.',
      };
    }
  }

  if (status === 'ready') {
    studioReadyCache.set(kind, Date.now());
    return {
      running: true,
      started: true,
      recovered,
      port,
      url,
      ...(isProcessAlive(child) && child.pid ? { pid: child.pid } : {}),
    };
  }

  return {
    running: false,
    started: true,
    recovered,
    port,
    url,
    error:
      status === 'exited'
        ? lastStudioSpawnError
          ? `توقف Remotion Studio مباشرة بعد التشغيل: ${lastStudioSpawnError}`
          : 'توقف Remotion Studio مباشرة بعد التشغيل. راجع سجل Studio ثم أعد المحاولة.'
        : `تعذر تشغيل Remotion Studio على المنفذ ${port} خلال ${Math.round(timeoutMs / 1000)} ثانية.`,
  };
}

async function ensureRemotionStudio(): Promise<StudioLaunchResult> {
  return ensureStudioProcess('studio', REMOTION_STUDIO_RENDER_PORT);
}

function findPidsOnPort(port: number): Promise<number[]> {
  const command = process.platform === 'win32' ? 'netstat' : 'lsof';
  const args =
    process.platform === 'win32' ? ['-ano', '-p', 'tcp'] : ['-ti', `tcp:${port}`, '-sTCP:LISTEN'];
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout: 5000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error && !stdout) {
          resolve([]);
          return;
        }
        const output = String(stdout || '');
        const values =
          process.platform === 'win32'
            ? output
                .split(/\r?\n/)
                .filter((line) => /\bLISTENING\b/i.test(line) && line.includes(`:${port}`))
                .map((line) => line.trim().split(/\s+/).pop())
            : output.split(/\s+/);
        const pids = values
          .map((value) => Number(value))
          .filter((value) => Number.isInteger(value) && value > 0 && value !== process.pid);
        resolve(Array.from(new Set(pids)));
      },
    );
  });
}

async function ensureRemotionStudioUi(): Promise<StudioLaunchResult> {
  return ensureStudioProcess('studio-ui', REMOTION_STUDIO_UI_PORT);
}

const STUDIO_PROXY_PREFIX = '/studio';
const STUDIO_PROXY_HOST = '127.0.0.1';

function studioProxyPath(originalUrl: string): string {
  const url = originalUrl || '/';
  if (
    url === STUDIO_PROXY_PREFIX ||
    url.startsWith(`${STUDIO_PROXY_PREFIX}/`) ||
    url.startsWith(`${STUDIO_PROXY_PREFIX}?`)
  ) {
    const stripped = url.slice(STUDIO_PROXY_PREFIX.length);
    if (!stripped) return '/';
    return stripped.startsWith('?') ? `/${stripped}` : stripped;
  }
  return url;
}

const STUDIO_CLIENT_SHIM = `<script>(function () {
  var PREFIX = '/studio';
  var pageOrigin = window.location.origin;
  function shouldPrefix(pathname) {
    return Boolean(pathname) && pathname.charAt(0) === '/' && pathname !== PREFIX && pathname.indexOf(PREFIX + '/') !== 0;
  }
  function prefixPath(pathname) {
    return shouldPrefix(pathname) ? PREFIX + pathname : pathname;
  }
  function rebase(value) {
    if (typeof value === 'string') {
      if (value.charAt(0) === '/') {
        if (value.charAt(1) === '/') return value;
        var queryIndex = value.search(/[?#]/);
        var pathname = queryIndex === -1 ? value : value.slice(0, queryIndex);
        var suffix = queryIndex === -1 ? '' : value.slice(queryIndex);
        return prefixPath(pathname || '/') + suffix;
      }
      var lowerValue = value.slice(0, 8).toLowerCase();
      if (lowerValue.indexOf('ws://') === 0 || lowerValue.indexOf('wss://') === 0) {
        try {
          var socketUrl = new URL(value);
          if (socketUrl.host === window.location.host) {
            var socketPath = prefixPath(socketUrl.pathname);
            if (socketPath !== socketUrl.pathname) {
              return socketUrl.protocol + '//' + socketUrl.host + socketPath + socketUrl.search + socketUrl.hash;
            }
          }
        } catch (error) {}
        return value;
      }
      if (lowerValue.indexOf('http://') === 0 || lowerValue.indexOf('https://') === 0) {
        try {
          var absoluteUrl = new URL(value);
          if (absoluteUrl.origin === pageOrigin) {
            var absolutePath = prefixPath(absoluteUrl.pathname);
            if (absolutePath !== absoluteUrl.pathname) {
              return absoluteUrl.origin + absolutePath + absoluteUrl.search + absoluteUrl.hash;
            }
          }
        } catch (error) {}
      }
      return value;
    }
    try {
      var url = value instanceof URL ? new URL(value.href) : new URL(String(value), pageOrigin);
      if (url.origin === pageOrigin) {
        var nextPath = prefixPath(url.pathname);
        if (nextPath !== url.pathname) return url.origin + nextPath + url.search + url.hash;
      }
    } catch (error) {}
    return value;
  }
  function rebaseRequest(input) {
    if (typeof Request !== 'undefined' && input instanceof Request) {
      var nextUrl = rebase(input.url);
      if (nextUrl !== input.url) return new Request(nextUrl, input);
    }
    return rebase(input);
  }
  var nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function (input, init) {
      return nativeFetch.call(this, rebaseRequest(input), init);
    };
  }
  if (typeof EventSource === 'function') {
    var NativeEventSource = EventSource;
    var PatchedEventSource = function (url, config) {
      return new NativeEventSource(rebase(url), config);
    };
    PatchedEventSource.prototype = NativeEventSource.prototype;
    ['CONNECTING', 'OPEN', 'CLOSED'].forEach(function (key) {
      PatchedEventSource[key] = NativeEventSource[key];
    });
    window.EventSource = PatchedEventSource;
  }
  if (typeof XMLHttpRequest === 'function') {
    var nativeOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      var args = Array.prototype.slice.call(arguments);
      args[1] = rebase(url);
      return nativeOpen.apply(this, args);
    };
  }
  if (typeof WebSocket === 'function') {
    var NativeWebSocket = WebSocket;
    var PatchedWebSocket = function (url, protocols) {
      var nextUrl = rebase(url);
      if (typeof nextUrl === 'string') {
        nextUrl = nextUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
      }
      return protocols === undefined
        ? new NativeWebSocket(nextUrl)
        : new NativeWebSocket(nextUrl, protocols);
    };
    PatchedWebSocket.prototype = NativeWebSocket.prototype;
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (key) {
      PatchedWebSocket[key] = NativeWebSocket[key];
    });
    window.WebSocket = PatchedWebSocket;
  }
  function rebaseHistoryUrl(url) {
    if (typeof url === 'string' && url.charAt(0) === '/' && url.charAt(1) !== '/') return rebase(url);
    if (url instanceof URL) return rebase(url);
    return url;
  }
  var nativePushState = window.history.pushState;
  var nativeReplaceState = window.history.replaceState;
  window.history.pushState = function (state, title, url) {
    return nativePushState.call(this, state, title, rebaseHistoryUrl(url));
  };
  window.history.replaceState = function (state, title, url) {
    return nativeReplaceState.call(this, state, title, rebaseHistoryUrl(url));
  };
})();</script>`;

function rewriteStudioHtml(html: string): string {
  let output = html;
  output = output.replace(
    /(window\.remotion_publicPath\s*=\s*)"\/"/g,
    '$1"/studio/"',
  );
  output = output.replace(/"\/static-/g, '"/studio/static-');
  output = output.replace(/"\/outputs-/g, '"/studio/outputs-');
  output = output.replace(/(\s(?:src|href)=")\/(?!\/|studio\/)/gi, '$1/studio/');
  output = output.includes('</head>')
    ? output.replace('</head>', `${STUDIO_CLIENT_SHIM}</head>`)
    : `${STUDIO_CLIENT_SHIM}${output}`;
  return output;
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function filterProxyHeaders(
  headers: http.IncomingHttpHeaders,
  overrides: Record<string, string | undefined> = {},
): http.OutgoingHttpHeaders {
  const result: http.OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    if (HOP_BY_HOP_HEADERS.has(name.toLowerCase())) continue;
    result[name] = value;
  }
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) delete result[name];
    else result[name] = value;
  }
  return result;
}

function rebaseStudioLocation(location: unknown): unknown {
  if (
    typeof location === 'string' &&
    location.startsWith('/') &&
    !location.startsWith('//') &&
    location !== STUDIO_PROXY_PREFIX &&
    !location.startsWith(`${STUDIO_PROXY_PREFIX}/`)
  ) {
    return `${STUDIO_PROXY_PREFIX}${location}`;
  }
  return location;
}

function proxyStudioRequest(req: Request, res: Response): void {
  const upstreamPath = studioProxyPath(req.originalUrl || req.url);
  const proxyRequest = http.request(
    {
      hostname: STUDIO_PROXY_HOST,
      port: REMOTION_STUDIO_UI_PORT,
      method: req.method,
      path: upstreamPath,
      headers: filterProxyHeaders(req.headers, {
        host: req.headers.host,
        'accept-encoding': 'identity',
      }),
    },
    (proxyResponse) => {
      proxyRequest.setTimeout(0);
      const statusCode = proxyResponse.statusCode || 502;
      const contentType = String(proxyResponse.headers['content-type'] || '');
      const responseHeaders = filterProxyHeaders(proxyResponse.headers, {
        'referrer-policy': 'same-origin',
        location: rebaseStudioLocation(proxyResponse.headers.location) as
          | string
          | undefined,
      });
      const isStaticAsset =
        upstreamPath.startsWith('/static-') || upstreamPath.startsWith('/outputs-');
      const shouldBufferHtml =
        contentType.includes('text/html') &&
        !isStaticAsset &&
        req.method !== 'HEAD';
      if (shouldBufferHtml) {
        const chunks: Buffer[] = [];
        proxyResponse.on('data', (chunk: Buffer) => chunks.push(chunk));
        proxyResponse.on('end', () => {
          if (res.writableEnded) return;
          const raw = Buffer.concat(chunks);
          const isStudioDocument = raw.includes('window.remotion_isStudio');
          const buffer = isStudioDocument
            ? Buffer.from(rewriteStudioHtml(raw.toString('utf8')), 'utf8')
            : raw;
          delete responseHeaders['content-length'];
          responseHeaders['content-length'] = String(buffer.length);
          responseHeaders['cache-control'] = 'no-store';
          res.writeHead(statusCode, responseHeaders);
          res.end(buffer);
        });
        proxyResponse.on('error', () => {
          if (!res.headersSent) res.statusCode = 502;
          res.destroy();
        });
        return;
      }
      res.writeHead(statusCode, responseHeaders);
      proxyResponse.on('error', () => {
        if (!res.headersSent) res.statusCode = 502;
        res.destroy();
      });
      proxyResponse.pipe(res);
    },
  );
  proxyRequest.setTimeout(60_000, () => {
    proxyRequest.destroy(new Error('Remotion Studio did not respond in time.'));
  });
  proxyRequest.on('error', (error) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.status(502).json({
      ok: false,
      error: `تعذر الوصول إلى Remotion Studio الداخلي: ${
        error instanceof Error ? error.message : String(error)
      }`,
    });
  });
  req.once('aborted', () => proxyRequest.destroy());
  res.once('close', () => {
    if (!res.writableEnded) proxyRequest.destroy();
  });
  req.pipe(proxyRequest);
}

async function handleStudioProxy(req: Request, res: Response): Promise<void> {
  try {
    if (
      req.path === STUDIO_PROXY_PREFIX &&
      (req.method === 'GET' || req.method === 'HEAD')
    ) {
      const queryIndex = req.originalUrl.indexOf('?');
      const suffix = queryIndex === -1 ? '' : req.originalUrl.slice(queryIndex);
      res.redirect(308, `${STUDIO_PROXY_PREFIX}/${suffix}`);
      return;
    }
    const studio = await ensureRemotionStudioUi();
    if (!studio.running) {
      res.status(503).type('text/plain').send(
        studio.error || 'تعذر تشغيل Remotion Studio.',
      );
      return;
    }
    proxyStudioRequest(req, res);
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'تعذر تشغيل Remotion Studio.',
    });
  }
}

function proxyStudioUpgrade(
  req: http.IncomingMessage,
  socket: import('node:stream').Duplex,
  head: Buffer,
): void {
  const destroySocket = () => {
    if (!socket.destroyed) socket.destroy();
  };
  socket.on('error', destroySocket);
  let target: net.Socket | null = null;
  let closed = false;
  socket.once('close', () => {
    closed = true;
    target?.destroy();
  });

  const originalUrl = req.url || '/';
  const host = (req.headers.host || '').trim().toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    destroySocket();
    return;
  }
  if (
    originalUrl !== STUDIO_PROXY_PREFIX &&
    !originalUrl.startsWith(`${STUDIO_PROXY_PREFIX}/`) &&
    !originalUrl.startsWith(`${STUDIO_PROXY_PREFIX}?`)
  ) {
    destroySocket();
    return;
  }
  const rawOrigin = req.headers.origin || req.headers['sec-websocket-origin'];
  if (typeof rawOrigin === 'string' && rawOrigin.trim()) {
    let origin = '';
    try {
      origin = new URL(rawOrigin).origin;
    } catch {
      origin = '';
    }
    if (!ALLOWED_STATE_ORIGINS.has(origin) && !ALLOWED_LOCAL_ORIGINS.has(origin)) {
      destroySocket();
      return;
    }
  }

  void ensureRemotionStudioUi()
    .then((studio) => {
      if (!studio.running || socket.destroyed || closed) {
        destroySocket();
        return;
      }
      target = net.connect(
        { host: STUDIO_PROXY_HOST, port: REMOTION_STUDIO_UI_PORT },
        () => {
          if (closed || socket.destroyed || !target) {
            target?.destroy();
            return;
          }
          const lines = [
            `${req.method || 'GET'} ${studioProxyPath(originalUrl)} HTTP/1.1`,
          ];
          const headers = { ...req.headers };
          for (const name of ['proxy-authenticate', 'proxy-authorization', 'te', 'trailer']) {
            delete headers[name];
          }
          for (const [name, value] of Object.entries(headers)) {
            if (value === undefined) continue;
            if (Array.isArray(value)) {
              for (const item of value) lines.push(`${name}: ${item}`);
            } else {
              lines.push(`${name}: ${value}`);
            }
          }
          target.write(`${lines.join('\r\n')}\r\n\r\n`);
          if (head.length > 0) target.write(head);
          socket.pipe(target);
          target.pipe(socket);
        },
      );
      target.on('error', destroySocket);
    })
    .catch(() => {
      destroySocket();
    });
}

async function stopRemotionStudioUi(): Promise<{
  ok: boolean;
  running: boolean;
  port: number;
  pids?: number[];
  error?: string;
}> {
  const port = REMOTION_STUDIO_UI_PORT;
  studioLifecycleVersion['studio-ui'] += 1;
  studioReadyCache.delete('studio-ui');
  const tracked = trackedStudioProcess('studio-ui');
  if (isProcessAlive(tracked)) {
    killProcessTree(tracked);
  }
  setTrackedStudioProcess('studio-ui', null);

  const pids = (await checkPortOpen(port)) ? await findPidsOnPort(port) : [];
  if (pids.length > 0 && (await checkStudioHttp(port))) {
    for (const pid of pids) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Process may already be gone.
      }
    }
  }

  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (!(await checkPortOpen(port))) {
      studioLaunchPromises.delete('studio-ui');
      return { ok: true, running: false, port };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  studioLaunchPromises.delete('studio-ui');
  return {
    ok: false,
    running: await checkPortOpen(port),
    port,
    pids,
    error: 'تعذر إيقاف Remotion Studio — ما زال المنفذ مشغولاً.',
  };
}

const ELEMENT_TO_VISUAL_TYPE: Record<string, string> = {
  hero_title: 'title-hero',
  stat_number: 'stat-number',
  comparison_box: 'comparison-box',
  bar_chart: 'bar-chart',
  line_chart: 'line-chart',
  circular_gauge: 'circular-gauge',
  step_timeline: 'step-timeline',
  notification_card: 'notification-card',
  warning_card: 'warning-card',
  editorial_quote: 'editorial-quote',
  bullet_list: 'bullet-list',
  cta: 'cta',
  custom_visual: 'custom',
  custom_tsx: 'custom-tsx',
  generative_scene: 'generative-scene',
};

function visualValueFromElement(element: Record<string, unknown>): string {
  const type = typeof element.type === 'string' ? element.type : '';
  if (type === 'stat_number' || type === 'circular_gauge') {
    const value = element.value ?? '';
    const suffix = typeof element.suffix === 'string' ? element.suffix : '';
    return `${value}${suffix}`.trim();
  }
  if (type === 'hero_title') {
    return cleanSettingString(element.subtitle || element.title, 160);
  }
  if (type === 'comparison_box') {
    const left = element.left as Record<string, unknown> | undefined;
    const right = element.right as Record<string, unknown> | undefined;
    return [left?.title, right?.title]
      .filter((item): item is string => typeof item === 'string' && Boolean(item))
      .join(' | ');
  }
  if (type === 'bar_chart') {
    const items = Array.isArray(element.items) ? element.items : [];
    return items
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const record = item as Record<string, unknown>;
        return `${record.label ?? ''} ${record.value ?? ''}`.trim();
      })
      .filter(Boolean)
      .slice(0, 6)
      .join(' | ');
  }
  if (type === 'line_chart') {
    return Array.isArray(element.points) ? element.points.join(' | ') : '';
  }
  if (type === 'step_timeline') {
    const steps = Array.isArray(element.steps) ? element.steps : [];
    return steps
      .map((step) =>
        step && typeof step === 'object'
          ? cleanSettingString((step as Record<string, unknown>).label, 80)
          : '',
      )
      .filter(Boolean)
      .slice(0, 5)
      .join(' | ');
  }
  if (type === 'notification_card') {
    return cleanSettingString(element.message || element.title, 160);
  }
  if (type === 'warning_card') {
    return [element.myth, element.truth, element.text]
      .filter((item): item is string => typeof item === 'string' && Boolean(item))
      .join(' | ')
      .slice(0, 160);
  }
  if (type === 'editorial_quote') {
    return cleanSettingString(element.quote, 160);
  }
  if (type === 'bullet_list') {
    const items = Array.isArray(element.items) ? element.items : [];
    return items
      .filter((item): item is string => typeof item === 'string' && Boolean(item))
      .slice(0, 6)
      .join(' | ');
  }
  if (type === 'cta') {
    return cleanSettingString(element.subtitle || element.buttonLabel || element.title, 160);
  }
  if (type === 'generative_scene') {
    const keywords = Array.isArray(element.keywords)
      ? element.keywords.filter((item): item is string => typeof item === 'string')
      : [];
    return cleanSettingString(element.headline || keywords.join(' | ') || element.title, 160);
  }
  if (type === 'custom_visual' || type === 'highlight_card') {
    return cleanSettingString(element.text || element.title, 160);
  }
  return '';
}

function projectFromVideoData(data: ParentVideoData): ProjectStatePayload | null {
  if (!Array.isArray(data.scenes) || data.scenes.length === 0) return null;
  const scenes: RenderScenePayload[] = data.scenes.map((scene, index) => {
    const element =
      Array.isArray(scene.elements) && scene.elements[0] && typeof scene.elements[0] === 'object'
        ? (scene.elements[0] as Record<string, unknown>)
        : {};
    const elementType = typeof element.type === 'string' ? element.type : '';
    const sfxFile = scene.sfxSrc?.replace(/^\/+/, '').replace(/^sfx\//, '').replace(/\.[a-z0-9]+$/i, '');
    return {
      id: scene.id || `scene-${crypto.randomUUID().slice(0, 8)}`,
      title: scene.title || `Scene ${index + 1}`,
      narration: scene.caption || '',
      pose: scene.character?.pose || 'explaining',
      showCharacter: Boolean(scene.character),
      visualType: ELEMENT_TO_VISUAL_TYPE[elementType] || 'stat-number',
      generatedComponent:
        elementType === 'custom_tsx' && typeof element.component === 'string'
          ? element.component
          : undefined,
      customCodeBrief:
        typeof element.text === 'string' && element.text.trim()
          ? element.text
          : undefined,
      ...(scene.characters && scene.characters.length > 0
        ? {
            characters: scene.characters.map((character) => ({
              pose: character.pose,
              side: character.side === 'left' ? 'left' : 'right',
              accessory:
                character.accessory === 'tie' || character.accessory === 'badge'
                  ? character.accessory
                  : 'none',
              ...(character.label ? { label: character.label } : {}),
              ...(character.scale !== undefined ? { scale: character.scale } : {}),
              enabled: character.enabled !== false,
            })),
            characterLayout: scene.characterLayout,
          }
        : {}),
      ...(scene.ambientScene ? { ambientScene: scene.ambientScene } : {}),
      visualLabel: scene.kicker || scene.title || `Scene ${index + 1}`,
      visualValue: visualValueFromElement(element) || scene.subtitle || scene.title || '',
      visualPrompt:
        typeof element.prompt === 'string' && element.prompt.trim() ? element.prompt : undefined,
      audioSrc: scene.audioSrc,
      audioDuration: scene.audioDuration,
      wordTimings: scene.wordTimings,
      sfxId: sfxFile && SFX_CATALOG_IDS.has(sfxFile) ? sfxFile : 'none',
      sfxAt: scene.sfxAt ?? 0,
      layout: scene.layout,
      camera: scene.camera,
      background: scene.background,
      backgroundPreset: scene.backgroundPreset,
      durationSec:
        Number.isFinite(Number(scene.duration)) && Number(scene.duration) > 0
          ? Number(scene.duration)
          : 4,
      durationInFrames:
        Number.isFinite(Number(scene.durationInFrames)) &&
        Number(scene.durationInFrames) > 0
          ? Math.max(1, Math.round(Number(scene.durationInFrames)))
          : undefined,
    };
  });

  const width = Number(data.width) || 1080;
  const height = Number(data.height) || 1920;
  const aspectRatio = width === height ? '1:1' : width > height ? '16:9' : '9:16';
  const style =
    data.style === 'modern_dark'
      ? 'modern-dark'
      : data.style === 'editorial_clean'
        ? 'editorial-clean'
        : data.style === 'smart_mix'
          ? 'smart-mix'
          : 'stickman';
  const brand = data.brand_kit || {};
  const brandKit: RenderBrandKit = {
    accentColor: colorSetting(
      brand.accent ?? brand.primary,
      DEFAULT_BRAND_KIT.accentColor,
    ),
    bgColor: colorSetting(brand.background, DEFAULT_BRAND_KIT.bgColor),
    textColor: colorSetting(brand.text, DEFAULT_BRAND_KIT.textColor),
    primaryColor: colorSetting(brand.primary, DEFAULT_BRAND_KIT.primaryColor),
    secondaryColor: colorSetting(brand.secondary, DEFAULT_BRAND_KIT.secondaryColor),
    watermark:
      typeof brand.watermark === 'string' ? brand.watermark.slice(0, 60) : DEFAULT_BRAND_KIT.watermark,
    watermarkEnabled: brand.watermark_enabled !== false,
    watermarkPosition: normalizeWatermarkPosition(brand.watermark_position),
    watermarkSize: normalizeWatermarkSize(brand.watermark_size),
  };

  return {
    topic: data.meta?.topic || '',
    scenes,
    userAssets: normalizeUserAssets(data.user_assets),
    aiProvider: studioSettings.aiProvider,
    aiModel: studioSettings.aiModel,
    voiceProvider: studioSettings.voiceProvider,
    voiceId: studioSettings.voiceId,
    voiceModelId: studioSettings.voiceModelId,
    voiceStability: studioSettings.voiceStability,
    voiceSimilarityBoost: studioSettings.voiceSimilarityBoost,
    voiceStyle: studioSettings.voiceStyle,
    voiceSpeakerBoost: studioSettings.voiceSpeakerBoost,
    voiceSpeed: studioSettings.voiceSpeed,
    voiceoverEnabled: true,
    cleanBrollMode: false,
    visualStyle: style,
    aspectRatio,
    fps: Number(data.fps) === 30 ? 30 : 60,
    scriptLanguage: normalizeVideoLanguage(
      data.script_language ?? data.language,
      DEFAULT_VIDEO_LANGUAGE,
    ),
    scriptDepth: normalizeScriptDepth(data.script_depth, 'analytical'),
    creativeCodeMode: normalizeCreativeCodeMode(data.creative_code_mode, 'creative'),
    scriptPacing: normalizeScriptPacing(data.script_pacing, 'fast'),
    captionAnimationStyle: normalizeCaptionAnimationStyle(
      data.caption?.animation_style?.replace(/_/g, '-'),
      'auto',
    ),
    captionColors: normalizeCaptionColors(data.caption?.colors, brandKit),
    captionBottomOffset: normalizeCaptionBottomOffset(data.caption?.bottom_offset),
    captionSize: normalizeCaptionSize(data.caption?.size),
    wordsPerScreen: normalizeWordsPerScreen(
      data.caption?.words_per_screen !== undefined
        ? String(data.caption.words_per_screen)
        : 'auto',
      'auto',
    ),
    captionsEnabled: data.caption?.enabled !== false,
    respectSafeZone:
      (typeof data.respect_safe_zone === 'boolean'
        ? data.respect_safe_zone
        : aspectRatio === '9:16') && aspectRatio === '9:16',
    brandKit,
    sfxEnabled: data.sfx?.enabled !== false,
    sfxVolume: clampNumber(data.sfx?.volume, DEFAULT_STUDIO_SETTINGS.sfxVolume, 0, 1),
    sfxMode: 'auto',
    backgroundPreset: normalizeBackgroundPreset(scenes[0]?.backgroundPreset),
    updatedAt: Date.now(),
  };
}

function buildProjectVideoData(project: ProjectStatePayload): ParentVideoData {
  const job: RenderJob = {
    id: `studio-${Date.now()}`,
    createdAt: Date.now(),
    scenes: project.scenes,
    userAssets: project.userAssets,
    visualStyle: project.visualStyle,
    aspectRatio: project.aspectRatio,
    fps: project.fps,
    voiceoverEnabled: project.voiceoverEnabled,
    cleanBrollMode: project.cleanBrollMode,
    respectSafeZone: project.respectSafeZone,
    voiceProvider: project.voiceProvider,
    voiceId: project.voiceId,
    modelId: project.voiceModelId,
    voiceStability: project.voiceStability,
    voiceSimilarityBoost: project.voiceSimilarityBoost,
    voiceStyle: project.voiceStyle,
    voiceSpeakerBoost: project.voiceSpeakerBoost,
    voiceSpeed: project.voiceSpeed,
    sfxEnabled: project.sfxEnabled,
    sfxVolume: project.sfxVolume,
    sfxMode: project.sfxMode,
    backgroundPreset: project.backgroundPreset,
    brandKit: project.brandKit,
    scriptLanguage: project.scriptLanguage,
    scriptDepth: project.scriptDepth,
    creativeCodeMode: project.creativeCodeMode,
    scriptPacing: project.scriptPacing,
    captionAnimationStyle: project.captionAnimationStyle,
    captionColors: project.captionColors,
    captionBottomOffset: project.captionBottomOffset,
    captionSize: project.captionSize,
    wordsPerScreen: project.wordsPerScreen,
    captionsEnabled: project.captionsEnabled,
    enable25D: false,
    elevenlabsKey: '',
    uiLanguage: 'ar',
    status: 'queued',
  };
  return buildParentVideoData(job, project.topic);
}

function numericValue(raw: string): number | string {
  const normalized = raw.replace(/[٬,]/g, '');
  const match = normalized.match(/-?\d+(?:\.\d+)?/);
  if (!match) return raw;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : raw;
}

function splitValues(raw: string): string[] {
  return raw
    .split(/\s*(?:\||\/|·|vs\.?|مقابل|\n)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function mapVisualStyle(style: string): string {
  if (style === 'modern-dark' || style === 'modern_dark') return 'modern_dark';
  if (style === 'editorial-clean' || style === 'editorial_clean') return 'editorial_clean';
  if (style === 'smart-mix' || style === 'smart_mix') return 'smart_mix';
  return 'stickman';
}

function aspectDimensions(aspectRatio: string): { width: number; height: number } {
  if (aspectRatio === '16:9') return { width: 1920, height: 1080 };
  if (aspectRatio === '1:1') return { width: 1080, height: 1080 };
  return { width: 1080, height: 1920 };
}

function firstNumber(raw: string): number | null {
  const value = numericValue(raw);
  return typeof value === 'number' ? value : null;
}

function extractNumbers(raw: string): number[] {
  const matches = raw.replace(/[٬,]/g, '').match(/-?\d+(?:\.\d+)?/g) || [];
  return matches.map(Number).filter((value) => Number.isFinite(value));
}

function parseChartItems(raw: string, fallbackLabel: string): Array<{ label: string; value: number }> {
  const parts = splitValues(raw);
  const items = parts
    .map((part, index) => {
      const number = firstNumber(part);
      if (number === null) return null;
      const label = part
        .replace(/-?\d+(?:\.\d+)?/g, '')
        .replace(/[|·:/%٪]/g, ' ')
        .trim();
      return {
        label: label || (parts.length === 1 ? fallbackLabel : `#${index + 1}`),
        value: number,
      };
    })
    .filter((item): item is { label: string; value: number } => item !== null);

  if (items.length > 0) return items.slice(0, 6);

  const numbers = extractNumbers(raw);
  if (numbers.length > 1) {
    return numbers.slice(0, 6).map((value, index) => ({
      label: parts[index]?.replace(/-?\d+(?:\.\d+)?/g, '').trim() || `#${index + 1}`,
      value,
    }));
  }

  const single = numbers[0] ?? 60;
  return [
    { label: fallbackLabel, value: single },
    { label: 'B', value: Math.round(single * 1.25) },
    { label: 'C', value: Math.round(single * 1.55) },
    { label: 'D', value: Math.round(single * 1.85) },
  ];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())
    ? value.trim()
    : fallback;
}

function buildCustomSvg(params: {
  title: string;
  prompt: string;
  accent?: string;
}): string {
  const accent = safeColor(params.accent, '#E77B40');
  const title = escapeXml(params.title.slice(0, 52));
  const seed = Array.from(params.prompt).reduce((total, char) => total + char.charCodeAt(0), 0);
  const bars = [0.42, 0.62, 0.8, 0.96].map((base, index) =>
    Math.min(0.98, Math.max(0.18, base + (((seed >> index) % 7) - 3) * 0.03))
  );
  const barWidth = 64;
  const gap = 34;
  const baseX = 250;
  const baseY = 296;
  const barShapes = bars
    .map((ratio, index) => {
      const height = Math.round(ratio * 168);
      return `<rect x="${baseX + index * (barWidth + gap)}" y="${baseY - height}" width="${barWidth}" height="${height}" rx="18" fill="${index === bars.length - 1 ? accent : '#94A3B8'}" fill-opacity="${index === bars.length - 1 ? '0.95' : '0.32'}"/>`;
    })
    .join('');
  const points = bars
    .map((ratio, index) => {
      const x = baseX + index * (barWidth + gap) + barWidth / 2;
      const y = baseY - Math.round(ratio * 168) - 18;
      return `${x},${y}`;
    })
    .join(' ');
  const dots = Array.from({ length: 7 * 4 })
    .map((_, index) => {
      const col = index % 7;
      const row = Math.floor(index / 7);
      return `<circle cx="${72 + col * 34}" cy="${86 + row * 34}" r="2.2" fill="#94A3B8" fill-opacity="0.22"/>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="400" viewBox="0 0 720 400" role="img" aria-label="${title}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.26"/>
      <stop offset="100%" stop-color="#0B1220" stop-opacity="0.08"/>
    </linearGradient>
    <linearGradient id="line" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="1"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="720" height="400" rx="32" fill="#0B1220" fill-opacity="0.92"/>
  <rect x="0" y="0" width="720" height="400" rx="32" fill="url(#bg)"/>
  ${dots}
  <path d="M72 330 H648" stroke="#94A3B8" stroke-opacity="0.28" stroke-width="2"/>
  ${barShapes}
  <polyline points="${points}" fill="none" stroke="url(#line)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="543" cy="104" r="42" fill="${accent}" fill-opacity="0.16"/>
  <circle cx="543" cy="104" r="20" fill="${accent}" fill-opacity="0.85"/>
  <text x="72" y="86" fill="#E2E8F0" font-family="'Cairo', 'Noto Sans', 'Noto Sans Arabic', system-ui, sans-serif" font-size="26" font-weight="700">${title}</text>
  <text x="72" y="120" fill="#94A3B8" font-family="'Cairo', 'Noto Sans', 'Noto Sans Arabic', system-ui, sans-serif" font-size="16" font-weight="600" letter-spacing="2">AI CUSTOM VISUAL</text>
  <text x="72" y="368" fill="#94A3B8" font-family="'Cairo', 'Noto Sans', 'Noto Sans Arabic', system-ui, sans-serif" font-size="15" font-weight="500">Generated from your prompt</text>
</svg>`;
}

function hexToRgba(hex: string, alpha: number): string {
  const safe = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#E77B40';
  const r = parseInt(safe.slice(1, 3), 16);
  const g = parseInt(safe.slice(3, 5), 16);
  const b = parseInt(safe.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha))})`;
}

const SCENE_LAYOUTS: SceneLayout[] = ['centered', 'split', 'stacked', 'overlay', 'split'];
const SCENE_CAMERAS: CameraMove[] = [
  'slow-zoom-in',
  'pan-left',
  'push-in',
  'slow-zoom-out',
  'pan-right',
];

function buildParentScene(
  scene: RenderScenePayload,
  index: number,
  accent: string,
  visualStyle: string,
  fps: number = 60,
  voiceoverEnabled: boolean = true,
  sfxEnabled: boolean = true,
): ParentScene {
  const label = scene.visualLabel || 'معلومة رئيسية';
  const value = scene.visualValue || '';
  const type = normalizeVisualType(scene.visualType);
  const dataHeavyTypes = new Set([
    'generative-scene',
    'comparison-box',
    'bar-chart',
    'line-chart',
    'circular-gauge',
    'step-timeline',
    'grid-nodes',
    'progress-bar',
  ]);
  const showCharacter =
    visualStyle === 'stickman'
      ? (scene.showCharacter ?? index === 0)
      : visualStyle === 'smart-mix'
        ? (scene.showCharacter ?? (!dataHeavyTypes.has(type) && index % 2 === 0))
        : false;
  let elements: Array<Record<string, unknown>> = [];

  if (type === 'title-hero') {
    elements = [
      {
        type: 'hero_title',
        title: label,
        subtitle: value || scene.narration,
        kicker: scene.title,
        badge: 'ZOEDIT STUDIO',
      },
    ];
  } else if (type === 'stat-number') {
    elements = [
      {
        type: 'stat_number',
        value: numericValue(value),
        label,
        icon: 'chart',
      },
    ];
  } else if (type === 'comparison-box') {
    const parts = splitValues(value);
    elements = [
      {
        type: 'comparison_box',
        title: label,
        left: {
          title: parts[0] || 'الوضع الحالي',
          icon: 'alert',
          tone: 'negative',
          points: parts.length > 2 ? parts.slice(1, -1) : [],
        },
        right: {
          title: parts[1] || value || 'النتيجة',
          icon: 'trend',
          tone: 'positive',
          points: [],
        },
      },
    ];
  } else if (type === 'bar-chart') {
    elements = [
      {
        type: 'bar_chart',
        title: label,
        items: parseChartItems(value, label),
        suffix: /%/.test(value) ? '%' : '',
      },
    ];
  } else if (type === 'line-chart') {
    let points = extractNumbers(value);
    if (points.length < 2) {
      const base = points[0] ?? 40;
      points = [Math.round(base * 0.5), Math.round(base * 0.68), Math.round(base * 0.82), base, Math.round(base * 1.2)];
    }
    elements = [
      {
        type: 'line_chart',
        title: label,
        label,
        points: points.slice(0, 8),
        suffix: /%/.test(value) ? '%' : '',
      },
    ];
  } else if (type === 'circular-gauge') {
    const number = firstNumber(value) ?? 75;
    elements = [
      {
        type: 'circular_gauge',
        title: label,
        label: /%/.test(value) ? '' : scene.narration,
        value: number,
        max: /%/.test(value) || number <= 100 ? 100 : Math.round(number * 1.2),
        suffix: /%/.test(value) ? '%' : '',
        icon: 'target',
      },
    ];
  } else if (type === 'step-timeline') {
    const steps = splitValues(value);
    elements = [
      {
        type: 'step_timeline',
        title: label,
        steps: (steps.length > 0 ? steps : [value || label]).slice(0, 5).map((step) => ({
          label: step,
        })),
      },
    ];
  } else if (type === 'notification-card') {
    elements = [
      {
        type: 'notification_card',
        app: scene.title,
        title: label,
        message: value || scene.narration,
        time: 'now',
        icon: 'spark',
        tone: 'success',
      },
    ];
  } else if (type === 'warning-card') {
    const parts = splitValues(value);
    elements = [
      {
        type: 'warning_card',
        title: label,
        badge: scene.title,
        myth: parts[0],
        truth: parts[1],
        text: parts.length > 2 ? parts.slice(2).join(' · ') : scene.narration,
        tone: 'warning',
      },
    ];
  } else if (type === 'editorial-quote') {
    elements = [
      {
        type: 'editorial_quote',
        title: scene.title,
        quote: value || scene.narration,
        author: label,
        source: 'ZOEDIT STUDIO',
      },
    ];
  } else if (type === 'bullet-list') {
    const items = splitValues(value);
    elements = [
      {
        type: 'bullet_list',
        title: label,
        icon: 'check',
        items: (items.length > 0 ? items : [value || label]).slice(0, 6),
      },
    ];
  } else if (type === 'cta') {
    elements = [
      {
        type: 'cta',
        title: label,
        subtitle: value || scene.narration,
        buttonLabel: scene.title,
        icon: 'rocket',
      },
    ];
  } else if (type === 'custom') {
    elements = [
      {
        type: 'custom_visual',
        title: label,
        text: value || scene.narration,
        prompt: scene.visualPrompt,
        svg:
          scene.visualSvg ||
          buildCustomSvg({ title: label, prompt: scene.visualPrompt || value, accent }),
        icon: 'spark',
      },
    ];
  } else if (type === 'custom-tsx') {
    const keywords =
      scene.visualKeywords && scene.visualKeywords.length > 0
        ? scene.visualKeywords
        : (splitValues(value).length > 0 ? splitValues(value) : [label, scene.title]).slice(0, 5);
    if (scene.generatedComponent) {
      elements = [
        {
          type: 'custom_tsx',
          component: scene.generatedComponent,
          title: label,
          text: value || scene.narration,
          keywords: keywords.slice(0, 5),
          data: {
            narration: scene.narration,
            visualType: scene.visualType,
            motif: scene.motif,
          },
        },
      ];
    } else {
      const motif =
        typeof scene.motif === 'string' &&
        (GENERATIVE_MOTIFS as readonly string[]).includes(scene.motif)
          ? scene.motif
          : GENERATIVE_MOTIFS[index % GENERATIVE_MOTIFS.length];
      elements = [
        {
          type: 'generative_scene',
          title: label,
          headline: value || scene.title || label,
          keywords: keywords.slice(0, 5),
          motif,
          badge: scene.title,
        },
      ];
    }
  } else if (type === 'generative-scene') {
    const keywords =
      scene.visualKeywords && scene.visualKeywords.length > 0
        ? scene.visualKeywords
        : (splitValues(value).length > 0 ? splitValues(value) : [label, scene.title]).slice(0, 5);
    const motif =
      typeof scene.motif === 'string' && (GENERATIVE_MOTIFS as readonly string[]).includes(scene.motif)
        ? scene.motif
        : GENERATIVE_MOTIFS[index % GENERATIVE_MOTIFS.length];
    elements = [
      {
        type: 'generative_scene',
        title: label,
        headline: value || scene.title || label,
        keywords: keywords.slice(0, 5),
        motif,
        badge: scene.title,
      },
    ];
  } else {
    elements = [
      {
        type: 'highlight_card',
        title: label,
        text: value || scene.narration,
        icon: 'spark',
        badge: 'ZOEDIT STUDIO',
      },
    ];
  }

  const layout = scene.layout || SCENE_LAYOUTS[index % SCENE_LAYOUTS.length];
  const camera = scene.camera || SCENE_CAMERAS[index % SCENE_CAMERAS.length];
  const background =
    scene.background ||
    [
      `linear-gradient(135deg, ${hexToRgba(accent, 0.22)} 0%, transparent 58%)`,
      `linear-gradient(215deg, ${hexToRgba(accent, 0.16)} 0%, transparent 62%)`,
      `radial-gradient(circle at 82% 18%, ${hexToRgba(accent, 0.24)} 0%, transparent 46%)`,
      `linear-gradient(160deg, transparent 20%, ${hexToRgba(accent, 0.18)} 100%)`,
    ][index % 4];

  const sceneSfxSrc = resolveSceneSfxSrc(scene.sfxId, scene.visualType);
  const sceneFrames = sceneDurationInFrames(scene, fps);
  const lastSafeCueFrame = Math.max(1, sceneFrames - Math.round(fps * 0.5));
  let sfxCues = sfxEnabled
    ? scene.sfxCues !== undefined
      ? scene.sfxCues
      : !sceneSfxSrc
        ? buildStaggeredSfxCues({
            fps,
            durationSec: scene.durationSec,
            elements,
            mode: voiceoverEnabled ? 'voiceover' : 'silent',
            camera,
          })
        : []
    : [];
  sfxCues = sfxCues.filter((cue) => cue.frameOffset < lastSafeCueFrame);

  return {
    id: scene.id,
    kicker: label,
    title: scene.title,
    subtitle: label,
    caption: scene.narration,
    duration: scene.durationSec,
    durationInFrames: sceneFrames,
    audioSrc:
      scene.audioSrc ||
      (scene.audioDataUrl?.startsWith('/audio/') ? scene.audioDataUrl.slice(1) : undefined),
    audioDuration: scene.audioDuration,
    ...(scene.wordTimings && scene.wordTimings.length > 0
      ? { wordTimings: scene.wordTimings }
      : {}),
    sfxSrc: sceneSfxSrc,
    sfxAt: scene.sfxAt,
    ...(sfxCues.length > 0 ? { sfxCues } : {}),
    layout,
    camera,
    background,
    backgroundPreset: scene.backgroundPreset,
    ...(visualStyle === 'smart-mix' || showCharacter
      ? {
          character: {
            pose: scene.pose,
            side: index % 2 === 0 ? 'left' : 'right',
            accessory: index % 3 === 0 ? 'badge' : 'tie',
            enabled: showCharacter,
          },
        }
      : {}),
    ...(visualStyle === 'stickman' || (visualStyle === 'smart-mix' && showCharacter)
      ? scene.characters && scene.characters.length > 0
        ? {
            characters: scene.characters.map((character, characterIndex) => ({
              pose: character.pose || 'idle',
              side:
                character.side ||
                (characterIndex === 0 ? 'left' : 'right'),
              accessory: character.accessory || 'none',
              ...(character.label ? { label: character.label } : {}),
              ...(character.scale !== undefined ? { scale: character.scale } : {}),
              enabled: character.enabled !== false,
            })),
            ...(scene.characterLayout
              ? { characterLayout: scene.characterLayout }
              : {}),
          }
        : {}
      : {}),
    ...(scene.ambientScene ? { ambientScene: scene.ambientScene } : {}),
    ...(scene.generatedComponent ? { generatedComponent: scene.generatedComponent } : {}),
    elements,
  };
}

function buildParentVideoData(job: RenderJob, topicOverride?: string): ParentVideoData {
  const existing = readParentData();
  const existingKit = existing?.brand_kit;
  const { width, height } = aspectDimensions(job.aspectRatio);
  const firstTitle = job.scenes[0]?.title || existing?.meta?.title || 'Zoedit Studio';
  const accent = safeColor(job.brandKit.accentColor, '#E77B40');
  const background = safeColor(job.brandKit.bgColor, '#0B0F17');
  const primary = safeColor(job.brandKit.primaryColor, accent);
  const secondary = safeColor(job.brandKit.secondaryColor, '#FBBF24');
  const text = safeColor(job.brandKit.textColor, '#F8FAFC');

  return {
    meta: {
      title: firstTitle.slice(0, 80),
      topic: topicOverride?.trim() || existing?.meta?.topic || 'zoedit-studio',
      description: job.scenes.map((scene) => scene.title).join(' · ').slice(0, 240),
    },
    width,
    height,
    fps: job.fps,
    durationInFrames:
      job.scenes.reduce(
        (total, scene) => total + sceneDurationInFrames(scene, job.fps),
        0,
      ) + (job.scenes.length > 1 ? TRANSITION_DURATION_IN_FRAMES : 0),
    style: mapVisualStyle(job.visualStyle),
    script_language: job.scriptLanguage,
    ...(job.userAssets && job.userAssets.length > 0
      ? { user_assets: job.userAssets }
      : {}),
    script_depth: job.scriptDepth,
    creative_code_mode: job.creativeCodeMode,
    script_pacing: job.scriptPacing,
    respect_safe_zone: job.respectSafeZone && job.aspectRatio === '9:16',
    caption: {
      animation_style: parentCaptionStyle(job.captionAnimationStyle),
      words_per_screen: parentWordsPerScreen(job.wordsPerScreen),
      lead_in: 0.2,
      colors: {
        background: job.captionColors.background,
        text: job.captionColors.text,
        highlight: job.captionColors.highlight,
      },
      bottom_offset: job.captionBottomOffset,
      size: job.captionSize,
      enabled: job.captionsEnabled && job.voiceoverEnabled,
    },
    brand_kit: {
      name: 'ZOEDIT',
      primary,
      secondary,
      accent,
      success:
        typeof existingKit?.success === 'string' ? existingKit.success : '#16A34A',
      danger:
        typeof existingKit?.danger === 'string' ? existingKit.danger : '#DC2626',
      background,
      text,
      muted: hexToRgba(text, 0.72),
      watermark: job.brandKit.watermark.slice(0, 60),
      watermark_enabled: job.brandKit.watermarkEnabled,
      watermark_position: job.brandKit.watermarkPosition,
      watermark_size: job.brandKit.watermarkSize,
    },
    sfx: {
      enabled: job.sfxEnabled,
      volume: job.sfxVolume,
    },
    scenes: job.scenes.map((scene, index) => {
      const parentScene = buildParentScene(
        scene,
        index,
        accent,
        job.visualStyle,
        job.fps,
        job.voiceoverEnabled,
        job.sfxEnabled,
      );
      if (job.voiceoverEnabled) return parentScene;
      return {
        ...parentScene,
        caption: '',
        audioSrc: '',
        audioDuration: undefined,
      };
    }),
  };
}

function resetActiveCompositionMetadata(job: RenderJob): ParentVideoData {
  const videoData = buildParentVideoData(job, job.masterPrompt);
  const silent = !job.voiceoverEnabled;
  if (silent) {
    for (const scene of job.scenes) {
      scene.audioSrc = '';
      scene.audioDataUrl = undefined;
      scene.audioDuration = undefined;
    }
  }
  const scenes = videoData.scenes.map((scene, index) => {
    const source = job.scenes[index];
    const durationInFrames = source
      ? sceneDurationInFrames(source, job.fps)
      : scene.durationInFrames;
    return {
      ...scene,
      duration: source ? source.durationSec : scene.duration,
      durationInFrames,
      ...(silent
        ? { caption: '', audioSrc: '', audioDuration: undefined }
        : {}),
    };
  });
  const { width, height } = aspectDimensions(job.aspectRatio);
  const caption = videoData.caption ?? {
    animation_style: 'auto',
    words_per_screen: 'auto' as const,
    lead_in: 0.2,
  };
  const next: ParentVideoData = {
    ...videoData,
    width,
    height,
    fps: job.fps,
    durationInFrames:
      scenes.reduce(
        (total, scene) => total + (scene.durationInFrames ?? 0),
        0,
      ) + (scenes.length > 1 ? TRANSITION_DURATION_IN_FRAMES : 0),
    ...(silent ? { caption: { ...caption, enabled: false } } : {}),
    scenes,
  };
  job.videoData = next;
  writeJsonFile(DATA_FILE, next);
  return next;
}

function parseRemainingTimeLabel(raw: string): number | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;

  const hours = text.match(/(\d+)\s*h/);
  const minutes = text.match(/(\d+)\s*m/);
  const seconds = text.match(/(\d+)\s*s/);
  if (hours || minutes || seconds) {
    const total =
      (hours ? Number(hours[1]) * 3600 : 0) +
      (minutes ? Number(minutes[1]) * 60 : 0) +
      (seconds ? Number(seconds[1]) : 0);
    return Number.isFinite(total) ? Math.max(0, Math.round(total)) : null;
  }

  const clock = text.match(/(\d+):(\d{1,2})(?::(\d{1,2}))?/);
  if (clock) {
    const first = Number(clock[1]);
    const second = Number(clock[2]);
    const third = clock[3] !== undefined ? Number(clock[3]) : null;
    const total =
      third !== null
        ? first * 3600 + second * 60 + third
        : first * 60 + second;
    return Number.isFinite(total) ? Math.max(0, Math.round(total)) : null;
  }

  if (/^\d+$/.test(text)) {
    return Math.max(0, Number(text));
  }
  return null;
}

function runRemotionRender(
  job: RenderJob,
  videoData: ParentVideoData,
  onProgress: (progress: number) => void,
  onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void,
  onTimeRemaining?: (remainingSec: number) => void,
  options?: {
    outputPath?: string;
    propsPath?: string;
    frameRange?: [number, number];
  },
): Promise<{ outputPath: string; outputFile: string }> {
  return new Promise((resolve, reject) => {
    if (isExportCancelled(job.id)) {
      reject(new Error('تم إيقاف عملية التصدير بواسطة المستخدم.'));
      return;
    }

    fs.mkdirSync(OUT_DIR, { recursive: true });

    const outputPath = options?.outputPath ?? renderOutputPath(job);
    const propsPath = options?.propsPath ?? path.join(OUT_DIR, `${job.id}.props.json`);
    writeJsonFile(propsPath, { data: videoData });

    let remotionCli: { command: string; args: string[] };
    try {
      remotionCli = resolveRemotionCli();
    } catch (error) {
      reject(error);
      return;
    }
    const remotionArgs = [
      ...remotionCli.args,
      'render',
      REMOTION_ENTRY,
      'MainComposition',
      outputPath,
      `--props=${propsPath}`,
      '--concurrency=2',
      '--overwrite',
    ];
    if (options?.frameRange) {
      remotionArgs.push(
        `--frames=${options.frameRange[0]}-${options.frameRange[1]}`,
        '--enforce-audio-track',
      );
    }

    const useNice = process.platform !== 'win32';
    const command = useNice ? 'nice' : remotionCli.command;
    const args = useNice
      ? ['-n', '19', remotionCli.command, ...remotionArgs]
      : remotionArgs;
    onLog(
      'info',
      `${useNice ? 'nice -n 19 ' : ''}remotion render MainComposition → ${outputPath}`,
    );

    const child = spawn(command, args, {
      cwd: PROJECT_ROOT,
      env: buildChildEnv(true),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      shell: false,
      windowsHide: true,
    });
    trackExportProcess(child);

    let lastProgress = 0;
    let stderrBuffer = '';
    let settled = false;
    let lastFrameProgressAt = Date.now();
    let stallWatchdog: ReturnType<typeof setInterval> | null = null;

    const stopStallWatchdog = () => {
      if (stallWatchdog !== null) {
        clearInterval(stallWatchdog);
        stallWatchdog = null;
      }
    };

    const terminateStalledRender = (reason: string) => {
      if (settled) return;
      settled = true;
      stopStallWatchdog();
      onLog('error', reason);
      try {
        if (child.pid && process.platform !== 'win32') {
          process.kill(-child.pid, 'SIGTERM');
        } else {
          child.kill('SIGTERM');
        }
      } catch {
        // Process already exited.
      }
      const forceKill = setTimeout(() => killProcessTree(child), 5_000);
      forceKill.unref?.();
      reject(new Error(reason));
    };

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;

      const fraction = trimmed.match(/(\d+)\s*\/\s*(\d+)/);
      if (fraction) {
        lastFrameProgressAt = Date.now();
        const rendered = Number(fraction[1]);
        const total = Number(fraction[2]);
        if (total > 0) {
          const pct = Math.min(99, Math.max(lastProgress, Math.round((rendered / total) * 100)));
          if (pct !== lastProgress) {
            lastProgress = pct;
            onProgress(pct);
          }
        }
      }

      const percent = trimmed.match(/(\d{1,3})%/);
      if (percent) {
        lastFrameProgressAt = Date.now();
        const pct = Math.min(99, Math.max(lastProgress, Number(percent[1])));
        if (pct !== lastProgress) {
          lastProgress = pct;
          onProgress(pct);
        }
      }

      const remainingMatch = trimmed.match(
        /time remaining:\s*([0-9hms:.,\s]+)/i,
      );
      if (remainingMatch && onTimeRemaining) {
        const remainingSec = parseRemainingTimeLabel(remainingMatch[1]);
        if (remainingSec !== null) onTimeRemaining(remainingSec);
      }

      if (trimmed.length < 400) {
        onLog(/error|failed|exception/i.test(trimmed) ? 'error' : 'info', trimmed);
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) handleLine(line);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBuffer += chunk.toString('utf8');
      const lines = stderrBuffer.split(/\r?\n/);
      stderrBuffer = lines.pop() || '';
      for (const line of lines) handleLine(line);
    });

    stallWatchdog = setInterval(() => {
      if (settled) return;
      if (Date.now() - lastFrameProgressAt >= RENDER_STALL_TIMEOUT_MS) {
        terminateStalledRender(
          `توقف عرض Remotion: لم تتقدّم معالجة الإطارات لمدة ${Math.round(
            RENDER_STALL_TIMEOUT_MS / 1000,
          )} ثانية. تم إنهاء العملية المتوقفة لتجنب التعليق.`,
        );
      }
    }, RENDER_STALL_CHECK_INTERVAL_MS);

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      stopStallWatchdog();
      reject(error);
    });

    child.on('close', (code) => {
      if (stderrBuffer.trim()) handleLine(stderrBuffer);
      if (settled) return;
      settled = true;
      stopStallWatchdog();
      if (code !== 0) {
        reject(new Error(`Remotion render exited with code ${code ?? 'unknown'}`));
        return;
      }
      if (!fs.existsSync(outputPath)) {
        reject(new Error('Remotion render completed without producing an output file.'));
        return;
      }
      onProgress(100);
      resolve({
        outputPath,
        outputFile: path.relative(PROJECT_ROOT, outputPath),
      });
    });
  });
}

async function concatSceneSegments(
  segmentFiles: string[],
  segmentDurations: number[],
  outputPath: string,
  fps: number,
  onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void,
  uiLanguage: UiLanguage,
): Promise<void> {
  const inputArgs = segmentFiles.flatMap((file) => ['-i', file]);
  const audioFilters = segmentFiles
    .map((_, index) => {
      const duration = Math.max(
        0.001,
        Number(segmentDurations[index] || 0),
      ).toFixed(4);
      return `[${index}:a:0]apad,atrim=0:${duration},asetpts=PTS-STARTPTS[a${index}]`;
    })
    .join(';');
  const concatInputs = segmentFiles
    .map((_, index) => `[${index}:v:0][a${index}]`)
    .join('');
  const filter = `${audioFilters};${concatInputs}concat=n=${segmentFiles.length}:v=1:a=1[v][a]`;
  onLog(
    'info',
    uiLanguage === 'en'
      ? `Merging ${segmentFiles.length} cached segments into the final video...`
      : `دمج ${segmentFiles.length} مقطعاً مخزناً في الفيديو النهائي...`,
  );
  const result = await runCommand(
    'ffmpeg',
    [
      '-y',
      ...inputArgs,
      '-filter_complex',
      filter,
      '-map',
      '[v]',
      '-map',
      '[a]',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-vsync',
      'cfr',
      '-r',
      String(Math.max(1, fps)),
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      outputPath,
    ],
    PROJECT_ROOT,
    300000,
    true,
  );
  if (!result.ok || !fs.existsSync(outputPath)) {
    try {
      fs.unlinkSync(outputPath);
    } catch {
      // Best effort cleanup.
    }
    throw new Error(result.output.slice(-1200) || 'ffmpeg concat failed');
  }
}

async function renderJobWithSceneCache(
  job: RenderJob,
  videoData: ParentVideoData,
  onProgress: (progress: number) => void,
  onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void,
  onTimeRemaining?: (remainingSec: number) => void,
): Promise<{ outputPath: string; outputFile: string }> {
  const tr = (ar: string, en: string) => uiText(job, ar, en);
  try {
    throwIfExportCancelled(job.id);
    fs.mkdirSync(SCENE_CACHE_DIR, { recursive: true });
    const cache = loadSceneArtifactCache();
    const timings: Array<{ startFrame: number; frames: number }> = [];
    let cursor = 0;
    for (const scene of job.scenes) {
      const frames = sceneDurationInFrames(scene, job.fps);
      timings.push({ startFrame: cursor, frames });
      cursor += frames;
    }
    const totalFrames = Math.max(1, cursor);
    const segmentFiles: string[] = [];
    let completedFrames = 0;
    const startedAt = Date.now();
    let cacheChanged = false;

    for (let index = 0; index < job.scenes.length; index += 1) {
      throwIfExportCancelled(job.id);
      const scene = job.scenes[index];
      const timing = timings[index];
      const endFrame = timing.startFrame + timing.frames - 1;
      const hash = sceneSegmentCacheHash(
        scene,
        job,
        timing.startFrame,
        endFrame,
      );
      const cached = cache.segments[hash];
      let segmentFile: string | undefined = cached?.file;
      if (segmentFile) {
        try {
          if (fs.statSync(segmentFile).size < 1024) segmentFile = undefined;
        } catch {
          segmentFile = undefined;
        }
      }

      if (!segmentFile) {
        const tempSuffix = `${job.id}-${crypto.randomBytes(3).toString('hex')}`;
        const tempFile = path.join(
          SCENE_CACHE_DIR,
          `${hash}.${tempSuffix}.tmp.mp4`,
        );
        const propsPath = path.join(
          SCENE_CACHE_DIR,
          `${hash}.${tempSuffix}.props.json`,
        );
        onLog(
          'info',
          tr(
            `المقطع ${index + 1}/${job.scenes.length}: تصيير الإطارات ${timing.startFrame}–${endFrame} (لا يوجد كاش مطابق).`,
            `Segment ${index + 1}/${job.scenes.length}: rendering frames ${timing.startFrame}–${endFrame} (no matching cache).`,
          ),
        );
        let segmentFraction = 0;
        const segmentProgress = (progress: number) => {
          segmentFraction = Math.min(1, Math.max(0, progress / 100));
          const doneFrames = Math.min(
            totalFrames,
            completedFrames + Math.round(timing.frames * segmentFraction),
          );
          onProgress(Math.min(99, Math.round((doneFrames / totalFrames) * 99)));
          if (onTimeRemaining && doneFrames > 0) {
            const elapsed = Math.max(0.5, (Date.now() - startedAt) / 1000);
            const rate = doneFrames / elapsed;
            if (rate > 0) {
              onTimeRemaining(
                Math.max(0, Math.round((totalFrames - doneFrames) / rate)),
              );
            }
          }
        };
        await runRemotionRender(
          job,
          videoData,
          segmentProgress,
          onLog,
          onTimeRemaining
            ? (remainingSec) => {
                const doneFrames = Math.min(
                  totalFrames,
                  completedFrames + Math.round(timing.frames * segmentFraction),
                );
                const remainingSegments = job.scenes.length - index - 1;
                onTimeRemaining(
                  Math.max(
                    0,
                    Math.round(remainingSec + remainingSegments * (remainingSec || 1)),
                  ),
                );
              }
            : undefined,
          {
            outputPath: tempFile,
            propsPath,
            frameRange: [timing.startFrame, endFrame],
          },
        );
        segmentFile = path.join(SCENE_CACHE_DIR, `${hash}.mp4`);
        fs.renameSync(tempFile, segmentFile);
        try {
          fs.unlinkSync(propsPath);
        } catch {
          // Best effort cleanup.
        }
        cache.segments[hash] = {
          hash,
          file: segmentFile,
          startFrame: timing.startFrame,
          endFrame,
          durationSec: scene.durationSec,
          updatedAt: Date.now(),
        };
        cacheChanged = true;
        saveSceneArtifactCache();
        onLog(
          'success',
          tr(
            `المقطع ${index + 1}: تم تحديث كاش المحتوى ${hash.slice(0, 10)}.`,
            `Segment ${index + 1}: content cache updated (${hash.slice(0, 10)}).`,
          ),
        );
      } else {
        onLog(
          'success',
          tr(
            `المقطع ${index + 1}: إعادة استخدام تصيير مخزن (${hash.slice(0, 10)}) — بدون إعادة معالجة.`,
            `Segment ${index + 1}: recycled cached render (${hash.slice(0, 10)}) — no re-processing.`,
          ),
        );
      }

      segmentFiles.push(segmentFile);
      completedFrames = Math.min(totalFrames, completedFrames + timing.frames);
      onProgress(Math.min(99, Math.round((completedFrames / totalFrames) * 99)));
    }

    if (cacheChanged) saveSceneArtifactCache();
    const outputPath = renderOutputPath(job);
    await concatSceneSegments(
      segmentFiles,
      timings.map((timing) => timing.frames / job.fps),
      outputPath,
      job.fps,
      onLog,
      job.uiLanguage,
    );
    onProgress(100);
    return {
      outputPath,
      outputFile: path.relative(PROJECT_ROOT, outputPath),
    };
  } catch (error) {
    if (isExportCancelled(job.id)) throw error;
    const message = error instanceof Error ? error.message : 'unknown segment cache error';
    onLog(
      'warn',
      tr(
        `تعذر مسار التصيير المقطعي (${message}) — سيتم التحويل إلى تصيير كامل آمن.`,
        `Segmented render path failed (${message}) — falling back to a safe full render.`,
      ),
    );
    return runRemotionRender(
      job,
      videoData,
      onProgress,
      onLog,
      onTimeRemaining,
    );
  }
}

function audioExtensionForMime(mime: string): string {
  const normalized = mime.toLowerCase();
  if (normalized.includes('wav')) return 'wav';
  if (normalized.includes('ogg')) return 'ogg';
  if (normalized.includes('webm')) return 'webm';
  if (normalized.includes('aac')) return 'aac';
  return 'mp3';
}

function writeAudioFile(buffer: Buffer, extension: string): string {
  const filename = `scene-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${extension}`;
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.writeFileSync(path.join(AUDIO_DIR, filename), buffer);
  return `audio/${filename}`;
}

function saveAudioDataUrl(dataUrl: string): string | null {
  const match = dataUrl.match(/^data:audio\/([a-z0-9.+-]+);base64,(.+)$/i);
  if (!match) return null;
  try {
    return writeAudioFile(Buffer.from(match[2], 'base64'), audioExtensionForMime(match[1]));
  } catch {
    return null;
  }
}

function estimateNarrationDuration(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2.5, Number((words * 0.48 + 0.8).toFixed(3)));
}

function probeAudioDuration(filePath: string): Promise<number | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const child = spawn(
        'ffprobe',
        [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'default=noprint_wrappers=1:nokey=1',
          filePath,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );
      let output = '';
      child.stdout?.on('data', (chunk: Buffer) => {
        output += chunk.toString('utf8');
      });
      child.on('error', () => finish(null));
      child.on('close', (code) => {
        if (code !== 0) {
          finish(null);
          return;
        }
        const duration = Number(output.trim().split(/\s+/)[0]);
        finish(Number.isFinite(duration) && duration > 0 ? duration : null);
      });
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish(null);
      }, 10000);
    } catch {
      finish(null);
    }
  });
}

function normalizeAudioSrc(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^\/+/, '');
  if (!cleaned) return undefined;
  if (cleaned.startsWith('audio/')) return cleaned;
  if (cleaned.startsWith('data:')) return raw;
  return cleaned;
}

function audioFilePath(audioSrc: string): string | null {
  const cleaned = audioSrc.replace(/^\/+/, '').replace(/^audio\//, '');
  if (!cleaned || cleaned.includes('\0') || path.isAbsolute(cleaned)) return null;
  const candidate = path.resolve(AUDIO_DIR, cleaned);
  return isPathInside(AUDIO_DIR, candidate) ? candidate : null;
}

async function applyMeasuredAudioDuration(
  scene: RenderScenePayload,
  explicitDuration: number | null,
  onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void,
  sceneNumber: number,
  fps: number,
  uiLanguage: UiLanguage,
): Promise<number | null> {
  let duration = explicitDuration;
  if ((!duration || duration <= 0) && scene.audioSrc) {
    const audioPath = audioFilePath(scene.audioSrc);
    duration = audioPath ? await probeAudioDuration(audioPath) : null;
  }
  if (!duration || duration <= 0) return null;
  const frames = Math.max(1, Math.ceil((duration + 0.25) * fps));
  scene.audioDuration = Number(duration.toFixed(3));
  scene.durationInFrames = frames;
  scene.durationSec = frames / fps;
  onLog(
    'info',
    uiLanguage === 'en'
      ? `Scene ${sceneNumber}: measured audio ${duration.toFixed(2)}s → durationInFrames=${frames} (${(frames / fps).toFixed(2)}s, 0.25s padding).`
      : `المشهد ${sceneNumber}: مدة الصوت الفعلية ${duration.toFixed(2)}s → durationInFrames=${frames} (${(frames / fps).toFixed(2)}s، هامش 0.25s).`,
  );
  return duration;
}

async function synthesizeElevenLabsBasic(
  job: RenderJob,
  scene: RenderScenePayload,
): Promise<{
  buffer: Buffer;
  extension: 'mp3';
  wordTimings: TtsWordTiming[];
  billedCharacters: number;
}> {
  const ttsResp = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(job.voiceId)}`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': job.elevenlabsKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text: scene.narration,
        model_id: job.modelId,
        voice_settings: {
          stability: job.voiceStability,
          similarity_boost: job.voiceSimilarityBoost,
          style: job.voiceStyle,
          use_speaker_boost: job.voiceSpeakerBoost,
          speed: job.voiceSpeed,
        },
      }),
      signal: AbortSignal.timeout(60000),
    },
  );
  if (!ttsResp.ok) {
    throw new Error(`ElevenLabs audio generation failed (${ttsResp.status}).`);
  }
  const buffer = Buffer.from(await ttsResp.arrayBuffer());
  const headerCost = Number(ttsResp.headers.get('character-cost'));
  const billedCharacters =
    Number.isFinite(headerCost) && headerCost >= 0 ? headerCost : scene.narration.length;
  return { buffer, extension: 'mp3', wordTimings: [], billedCharacters };
}

async function synthesizeSceneVoice(
  job: RenderJob,
  scene: RenderScenePayload,
  index: number,
  onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void,
): Promise<boolean> {
  const tr = (ar: string, en: string) => uiText(job, ar, en);
  if (!scene.narration.trim()) return false;
  const provider = job.voiceProvider || 'elevenlabs';
  if (provider === 'elevenlabs' && !job.elevenlabsKey) {
    onLog(
      'warn',
      tr(
        'لا يوجد مفتاح ElevenLabs — سيتم استخدام الصوت المحفوظ إن وجد.',
        'No ElevenLabs key found — using any saved audio instead.',
      ),
    );
    return false;
  }

  const providerLabel =
    provider === 'edge'
      ? 'Edge TTS'
      : provider === 'piper'
        ? 'Piper TTS'
        : 'ElevenLabs';
  try {
    let result: {
      buffer: Buffer;
      extension: 'mp3' | 'wav';
      wordTimings: TtsWordTiming[];
      billedCharacters: number;
    };
    if (provider === 'edge') {
      result = await synthesizeEdge(scene.narration, {
        voiceId: job.voiceId,
        speed: job.voiceSpeed,
      });
    } else if (provider === 'piper') {
      result = await synthesizePiper(scene.narration, {
        voiceId: job.voiceId,
        speed: job.voiceSpeed,
      });
    } else {
      try {
        result = await synthesizeElevenLabsWithTimestamps(scene.narration, {
          apiKey: job.elevenlabsKey,
          voiceId: job.voiceId,
          modelId: job.modelId,
          stability: job.voiceStability,
          similarityBoost: job.voiceSimilarityBoost,
          style: job.voiceStyle,
          speakerBoost: job.voiceSpeakerBoost,
          speed: job.voiceSpeed,
        });
      } catch {
        result = await synthesizeElevenLabsBasic(job, scene);
      }
    }

    if (result.buffer.length === 0) {
      throw new Error('Empty audio response.');
    }
    scene.audioSrc = writeAudioFile(result.buffer, result.extension);
    scene.wordTimings =
      result.wordTimings.length > 0 ? result.wordTimings : undefined;
    const billedCharacters = Math.max(0, result.billedCharacters);
    const ttsUsd =
      provider === 'elevenlabs'
        ? Number((billedCharacters * ELEVENLABS_USD_PER_CHAR).toFixed(6))
        : 0;
    job.usage = {
      ttsCharacters: (job.usage?.ttsCharacters || 0) + billedCharacters,
      ttsCalls: (job.usage?.ttsCalls || 0) + 1,
      ttsUsd: Number(((job.usage?.ttsUsd || 0) + ttsUsd).toFixed(6)),
    };
    onLog(
      'success',
      tr(
        `المشهد ${index + 1}: تم توليد صوت ${providerLabel} (${job.voiceId.slice(0, 12)}) إلى public/${scene.audioSrc} · ${billedCharacters} حرف · ${scene.wordTimings?.length || 0} توقيت كلمة.`,
        `Scene ${index + 1}: generated ${providerLabel} audio (${job.voiceId.slice(0, 12)}) into public/${scene.audioSrc} · ${billedCharacters} chars · ${scene.wordTimings?.length || 0} word timings.`,
      ),
    );
    return true;
  } catch (error) {
    onLog(
      'warn',
      tr(
        `المشهد ${index + 1}: تعذر توليد الصوت عبر ${providerLabel}${error instanceof Error ? ` (${error.message.slice(0, 120)})` : ''}.`,
        `Scene ${index + 1}: ${providerLabel} audio generation failed${error instanceof Error ? ` (${error.message.slice(0, 120)})` : ''}.`,
      ),
    );
    return false;
  }
}

async function prepareSceneAudio(
  job: RenderJob,
  onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void,
): Promise<number> {
  const tr = (ar: string, en: string) => uiText(job, ar, en);
  let generated = 0;

  if (!job.voiceoverEnabled) {
    // Silent visual mode: never call ElevenLabs and never attach a voiceover
    // track to the render. Durations stay on the visual pacing chosen in the
    // script while Foley SFX remain active. Saved project audio is untouched.
    for (let index = 0; index < job.scenes.length; index += 1) {
      const scene = job.scenes[index];
      onLog(
        'info',
        tr(
          `المشهد ${index + 1}: التعليق الصوتي مغلق — مدة بصرية ${scene.durationSec.toFixed(1)}s مع إبقاء المؤثرات.`,
          `Scene ${index + 1}: voiceover is off — visual duration ${scene.durationSec.toFixed(1)}s with SFX preserved.`,
        ),
      );
    }
    return 0;
  }

  if ((job.voiceProvider || 'elevenlabs') === 'elevenlabs' && !job.elevenlabsKey) {
    onLog(
      'warn',
      tr(
        'التعليق الصوتي مفعّل لكن مفتاح ElevenLabs غير متوفر — سيتم استخدام أي صوت محفوظ.',
        'Voiceover is on but no ElevenLabs key is available — using any saved audio.',
      ),
    );
  }

  const cache = loadSceneArtifactCache();
  const voice = {
    voiceProvider: job.voiceProvider || 'elevenlabs',
    voiceId: job.voiceId,
    modelId: job.modelId,
    stability: job.voiceStability,
    similarityBoost: job.voiceSimilarityBoost,
    style: job.voiceStyle,
    speakerBoost: job.voiceSpeakerBoost,
    speed: job.voiceSpeed,
  };
  let cacheChanged = false;

  for (let index = 0; index < job.scenes.length; index += 1) {
    const scene = job.scenes[index];
    const existing = normalizeAudioSrc(scene.audioSrc || scene.audioDataUrl);
    if (existing?.startsWith('audio/')) {
      scene.audioSrc = existing;
    } else if (scene.audioDataUrl?.startsWith('data:audio/')) {
      const saved = saveAudioDataUrl(scene.audioDataUrl);
      if (saved) {
        scene.audioSrc = saved;
        onLog(
          'info',
          tr(
            `المشهد ${index + 1}: حفظ الصوت المرفق في public/${saved}.`,
            `Scene ${index + 1}: saved attached audio to public/${saved}.`,
          ),
        );
      }
    }

    const cacheHash = sceneAudioCacheHash(scene, voice);
    const cachedAudio = cache.audio[cacheHash];
    if (cachedAudio?.audioSrc) {
      const cachedPath = audioFilePath(cachedAudio.audioSrc);
      if (cachedPath && fs.existsSync(cachedPath)) {
        scene.audioSrc = cachedAudio.audioSrc;
        if (cachedAudio.wordTimings && cachedAudio.wordTimings.length > 0) {
          scene.wordTimings = cachedAudio.wordTimings;
        }
        const appliedCached = await applyMeasuredAudioDuration(
          scene,
          cachedAudio.audioDuration ?? null,
          onLog,
          index + 1,
          job.fps,
          job.uiLanguage,
        );
        if (appliedCached) {
          if (!scene.wordTimings || scene.wordTimings.length === 0) {
            scene.wordTimings = estimateWordTimings(
              scene.narration,
              scene.audioDuration || 0,
            );
          }
          onLog(
            'success',
            tr(
              `المشهد ${index + 1}: إعادة استخدام الصوت المخزن (${cachedAudio.audioSrc}) بدون إعادة توليد.`,
              `Scene ${index + 1}: recycled cached audio (${cachedAudio.audioSrc}) without regenerating.`,
            ),
          );
          continue;
        }
      }
      delete cache.audio[cacheHash];
      cacheChanged = true;
    }

    const synthesized = await synthesizeSceneVoice(job, scene, index, onLog);
    if (synthesized) generated += 1;

    const measuredPath = scene.audioSrc ? audioFilePath(scene.audioSrc) : null;
    const measured = measuredPath
      ? await probeAudioDuration(measuredPath)
      : null;
    const applied = await applyMeasuredAudioDuration(
      scene,
      measured,
      onLog,
      index + 1,
      job.fps,
      job.uiLanguage,
    );
    if (!applied) {
      const estimate = estimateNarrationDuration(scene.narration);
      const frames = Math.max(1, Math.ceil((estimate + 0.25) * job.fps));
      scene.audioDuration = estimate;
      scene.durationInFrames = frames;
      scene.durationSec = frames / job.fps;
      onLog(
        'warn',
        tr(
          `المشهد ${index + 1}: تعذر قياس الصوت — تم تقدير ${(frames / job.fps).toFixed(2)}s من النص.`,
          `Scene ${index + 1}: could not measure audio — estimated ${(frames / job.fps).toFixed(2)}s from the script.`,
        ),
      );
    }

    if (
      scene.audioSrc &&
      (!scene.wordTimings || scene.wordTimings.length === 0) &&
      (scene.audioDuration || 0) > 0
    ) {
      scene.wordTimings = estimateWordTimings(
        scene.narration,
        scene.audioDuration || 0,
      );
    }

    if (scene.audioSrc) {
      cache.audio[cacheHash] = {
        hash: cacheHash,
        audioSrc: scene.audioSrc,
        audioDuration: scene.audioDuration,
        ...(scene.wordTimings && scene.wordTimings.length > 0
          ? { wordTimings: scene.wordTimings }
          : {}),
        updatedAt: Date.now(),
      };
      cacheChanged = true;
    }
  }

  if (cacheChanged) saveSceneArtifactCache();
  return generated;
}

const LANGUAGE_LABELS: Record<string, string> = {
  ar: 'Arabic',
  en: 'English',
  fr: 'French',
  es: 'Spanish',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  ru: 'Russian',
  hi: 'Hindi',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  tr: 'Turkish',
  nl: 'Dutch',
  pl: 'Polish',
  sv: 'Swedish',
  da: 'Danish',
  fi: 'Finnish',
  no: 'Norwegian',
  cs: 'Czech',
  el: 'Greek',
  he: 'Hebrew',
  fa: 'Persian',
  ur: 'Urdu',
  id: 'Indonesian',
  ms: 'Malay',
  vi: 'Vietnamese',
  th: 'Thai',
  uk: 'Ukrainian',
  ro: 'Romanian',
  hu: 'Hungarian',
  bg: 'Bulgarian',
  ca: 'Catalan',
  hr: 'Croatian',
  sk: 'Slovak',
  sl: 'Slovenian',
  tl: 'Filipino',
  sw: 'Swahili',
};

function normalizeLanguageLabel(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return 'Other';
  const cleaned = raw
    .trim()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[,،].*$/, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Other';
  const code = cleaned.toLowerCase().split(/[-_]/)[0];
  if (LANGUAGE_LABELS[code]) return LANGUAGE_LABELS[code];
  if (LANGUAGE_LABELS[cleaned.toLowerCase()]) return LANGUAGE_LABELS[cleaned.toLowerCase()];
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

type RawElevenLabsVoice = {
  voice_id?: string;
  name?: string;
  category?: string;
  preview_url?: string | null;
  description?: string;
  labels?: Record<string, string>;
  fine_tuning?: { language?: string; accent?: string } | null;
  verified_languages?: Array<
    string | {
      language?: string;
      language_code?: string;
      locale?: string;
      accent?: string;
    }
  >;
};

function normalizeVoiceGender(raw: unknown): 'male' | 'female' | 'neutral' {
  if (typeof raw !== 'string') return 'neutral';
  const value = raw.trim().toLowerCase();
  if (!value) return 'neutral';
  if (
    value === 'female' ||
    value === 'woman' ||
    value === 'girl' ||
    value === 'f' ||
    value.includes('أنثى') ||
    value.includes('انثى')
  ) {
    return 'female';
  }
  if (
    value === 'male' ||
    value === 'man' ||
    value === 'boy' ||
    value === 'm' ||
    value.includes('ذكر')
  ) {
    return 'male';
  }
  return 'neutral';
}

function mapElevenLabsVoice(
  raw: RawElevenLabsVoice,
  source: 'personal' | 'library'
): ElevenLabsVoiceItem {
  const labels = raw.labels || {};
  const verifiedLanguages = Array.isArray(raw.verified_languages)
    ? raw.verified_languages
        .map((item) =>
          typeof item === 'string'
            ? item
            : item.language || item.language_code || item.locale || ''
        )
        .filter(Boolean)
    : [];
  const languageSources = [
    labels.language,
    labels.locale,
    ...verifiedLanguages,
    raw.fine_tuning?.language || '',
  ];
  const languages: string[] = [];
  const seenLanguages = new Set<string>();
  for (const candidate of languageSources) {
    const label = normalizeLanguageLabel(candidate);
    if (!label || label === 'Other') continue;
    const key = label.toLowerCase();
    if (seenLanguages.has(key)) continue;
    seenLanguages.add(key);
    languages.push(label);
  }
  const language = languages[0] || 'Other';
  const gender = normalizeVoiceGender(labels.gender);
  const accentRaw = labels.accent || labels.locale || raw.fine_tuning?.accent || '';
  const accent = accentRaw
    ? accentRaw
        .split(/[-_]/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ')
    : 'Standard';
  const tone = labels.use_case || labels.descriptive || labels.style || 'Standard';

  return {
    voice_id: raw.voice_id || '',
    name: raw.name || 'Unnamed voice',
    gender,
    language,
    languages,
    accent,
    tone,
    category: raw.category || source,
    preview_url: raw.preview_url || null,
    description: raw.description || '',
    source,
  };
}

async function fetchVoicesPage(url: URL, apiKey: string): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(url, {
      headers: { 'xi-api-key': apiKey },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return null;
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function fetchElevenLabsVoiceLibrary(
  apiKey: string
): Promise<{ voices: ElevenLabsVoiceItem[]; warning?: string }> {
  const collected = new Map<string, ElevenLabsVoiceItem>();
  const addVoices = (list: unknown, source: 'personal' | 'library') => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const mapped = mapElevenLabsVoice(item as RawElevenLabsVoice, source);
      if (!mapped.voice_id || collected.has(mapped.voice_id)) continue;
      collected.set(mapped.voice_id, mapped);
    }
  };

  let nextToken = '';
  for (let page = 0; page < 10; page += 1) {
    const url = new URL('https://api.elevenlabs.io/v2/voices');
    url.searchParams.set('page_size', '100');
    if (nextToken) url.searchParams.set('next_page_token', nextToken);
    const payload = await fetchVoicesPage(url, apiKey);
    if (!payload) break;
    addVoices(payload.voices, 'personal');
    const token = typeof payload.next_page_token === 'string' ? payload.next_page_token : '';
    if (!payload.has_more && !token) break;
    if (!token) break;
    nextToken = token;
  }

  if (collected.size === 0) {
    const legacy = await fetchVoicesPage(
      new URL('https://api.elevenlabs.io/v1/voices'),
      apiKey
    );
    if (legacy) addVoices(legacy.voices, 'personal');
  }

  for (let page = 0; page < 3; page += 1) {
    const url = new URL('https://api.elevenlabs.io/v1/shared-voices');
    url.searchParams.set('page_size', '100');
    url.searchParams.set('page', String(page));
    const payload = await fetchVoicesPage(url, apiKey);
    if (!payload) break;
    const list = payload.voices;
    const before = collected.size;
    addVoices(list, 'library');
    if (!Array.isArray(list) || list.length < 100 || collected.size === before) break;
  }

  return {
    voices: Array.from(collected.values()),
    warning: collected.size === 0 ? 'تعذر جلب الأصوات الحية من ElevenLabs' : undefined,
  };
}

async function fetchElevenLabsVoiceById(
  apiKey: string,
  voiceId: string
): Promise<ElevenLabsVoiceItem | null> {
  try {
    const response = await fetch(
      `https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`,
      {
        headers: { 'xi-api-key': apiKey },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!response.ok) return null;
    const raw = (await response.json()) as RawElevenLabsVoice;
    const mapped = mapElevenLabsVoice(raw, 'personal');
    return mapped.voice_id ? mapped : null;
  } catch {
    return null;
  }
}

type ChatAttemptKind = 'openrouter' | 'deepseek' | 'kieai' | 'custom';

type ChatAttempt = {
  kind: ChatAttemptKind;
  providerLabel: string;
  model: string;
  baseUrl?: string;
};

function mapOpenRouterModel(requestedModel: string): string {
  const mapped = OPENROUTER_MODEL_MAP[requestedModel] || requestedModel;
  if (
    !mapped ||
    !mapped.includes('/') ||
    mapped === 'deepseek-chat' ||
    mapped === 'deepseek-reasoner' ||
    mapped === 'custom-model' ||
    mapped === 'gpt-4o-mini'
  ) {
    return DEFAULT_FREE_MODEL;
  }
  return mapped;
}

function mapDeepSeekModel(requestedModel: string): string {
  const mapped = OPENROUTER_MODEL_MAP[requestedModel] || requestedModel;
  if (mapped.includes('reasoner')) return 'deepseek-reasoner';
  if (mapped === 'deepseek-chat' || mapped === 'deepseek-reasoner') return mapped;
  if (mapped.startsWith('deepseek/')) {
    const model = mapped.slice('deepseek/'.length);
    if (!model || model.includes('/') || model.endsWith(':free')) return 'deepseek-chat';
    return model;
  }
  if (mapped.includes('/')) return 'deepseek-chat';
  if (/^[a-zA-Z0-9._:-]+$/.test(mapped)) return mapped;
  return 'deepseek-chat';
}

function normalizeCustomBaseUrl(raw: string): string {
  const trimmed = cleanCustomProviderBaseUrl(raw);
  if (!trimmed) return '';
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/v\d+$/i.test(trimmed)) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
}

function extractChatContent(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const message = (choices[0] as { message?: unknown }).message;
  if (message && typeof message === 'object') {
    const content = (message as { content?: unknown }).content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      const text = content
        .map((part) =>
          part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
            ? (part as { text: string }).text
            : ''
        )
        .join('');
      return text || null;
    }
  }
  const text = (choices[0] as { text?: unknown }).text;
  return typeof text === 'string' ? text : null;
}

type ChatUsage = {
  inputTokens: number;
  outputTokens: number;
  model: string;
  usd: number;
  calls: number;
};

type ChatResult = {
  content: string;
  usage: ChatUsage;
};

function readTokensFromPayload(payload: unknown): { input: number; output: number } {
  if (!payload || typeof payload !== 'object') return { input: 0, output: 0 };
  const usage = (payload as { usage?: unknown }).usage;
  if (!usage || typeof usage !== 'object') return { input: 0, output: 0 };
  const record = usage as Record<string, unknown>;
  const pick = (keys: string[]): number => {
    for (const key of keys) {
      const value = Number(record[key]);
      if (Number.isFinite(value) && value > 0) return value;
    }
    return 0;
  };
  return {
    input: pick(['prompt_tokens', 'input_tokens']),
    output: pick(['completion_tokens', 'output_tokens']),
  };
}

async function requestChatCompletion(
  attempt: ChatAttempt,
  systemPrompt: string,
  userPrompt: string,
  keys: ResolvedApiKeys
): Promise<ChatResult | null> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  let url = '';

  if (attempt.kind === 'openrouter') {
    if (!keys.openrouterKey) return null;
    url = 'https://openrouter.ai/api/v1/chat/completions';
    headers.Authorization = `Bearer ${keys.openrouterKey}`;
    headers['X-Title'] = 'Zoedit Studio';
    headers['HTTP-Referer'] = 'http://localhost:4789';
  } else if (attempt.kind === 'deepseek') {
    if (!keys.deepseekKey) return null;
    url = 'https://api.deepseek.com/chat/completions';
    headers.Authorization = `Bearer ${keys.deepseekKey}`;
  } else if (attempt.kind === 'kieai') {
    if (!keys.kieaiKey) return null;
    url = attempt.baseUrl || 'https://api.kie.ai/api/v1/chat/completions';
    headers.Authorization = `Bearer ${keys.kieaiKey}`;
  } else {
    if (!keys.customProviderKey || !keys.customProviderBaseUrl) return null;
    url = normalizeCustomBaseUrl(keys.customProviderBaseUrl);
    headers.Authorization = `Bearer ${keys.customProviderKey}`;
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: attempt.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.7,
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as unknown;
    const content = extractChatContent(payload);
    if (!content) return null;
    const tokens = readTokensFromPayload(payload);
    const inputTokens = tokens.input || Math.max(1, Math.round((systemPrompt.length + userPrompt.length) / 4));
    const outputTokens = tokens.output || Math.max(1, Math.round(content.length / 4));
    const usd = estimateAiUsd(attempt.model, inputTokens, outputTokens);
    recordUsage({
      aiInputTokens: inputTokens,
      aiOutputTokens: outputTokens,
      aiCalls: 1,
      aiUsd: usd,
      aiModel: attempt.model,
    });
    return {
      content,
      usage: { inputTokens, outputTokens, model: attempt.model, usd, calls: 1 },
    };
  } catch {
    return null;
  }
}

function rehydrateStudioSettingsFromSources(): void {
  const opencode = inspectOpenCode();
  const envOpenRouter = process.env.OPENROUTER_API_KEY?.trim() || '';
  const envDeepSeek = process.env.DEEPSEEK_API_KEY?.trim() || '';
  const envKieAi =
    process.env.KIEAI_API_KEY?.trim() || process.env.KIE_API_KEY?.trim() || '';
  const envElevenLabs = process.env.ELEVENLABS_API_KEY?.trim() || '';
  let changed = false;

  if (!studioSettings.openrouterKey) {
    const key = envOpenRouter || opencode.keys.openrouter || '';
    if (key) {
      studioSettings.openrouterKey = key;
      changed = true;
    }
  }
  if (!studioSettings.deepseekKey) {
    const key = envDeepSeek || opencode.keys.deepseek || '';
    if (key) {
      studioSettings.deepseekKey = key;
      changed = true;
    }
  }
  if (!studioSettings.kieaiKey) {
    const key = envKieAi || opencode.keys.kieai || '';
    if (key) {
      studioSettings.kieaiKey = key;
      changed = true;
    }
  }
  if (!studioSettings.elevenlabsKey && envElevenLabs) {
    studioSettings.elevenlabsKey = envElevenLabs;
    changed = true;
  }

  // Re-apply persisted values into active server memory on every boot.
  if (changed) {
    studioSettings.updatedAt = Date.now();
    try {
      saveStudioSettings(studioSettings);
    } catch {
      // Keep the in-memory values even if the home directory is read-only.
    }
  }
}



function syncGeneratedRegistry(): string[] {
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  const files = fs
    .readdirSync(GENERATED_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter(
      (name) =>
        name.endsWith('.tsx') &&
        GENERATED_FILE_PATTERN.test(name.replace(/\.tsx$/, '')) &&
        isValidGeneratedComponentName(name.replace(/\.tsx$/, '')),
    )
    .sort();
  const names = files.map((file) => file.replace(/\.tsx$/, ''));
  const importLines = names.map(
    (name) => `import { ${name} } from "./${name}";`,
  );
  const registryLines = names.map((name) => `  "${name}": ${name},`);
  const content = [
    'import type { ComponentType } from "react";',
    ...importLines,
    '',
    'export type GeneratedSceneProps = {',
    '  primaryColor: string;',
    '  primaryOnColor: string;',
    '  accentColor: string;',
    '  accentOnColor: string;',
    '  accentOnSurfaceColor: string;',
    '  secondaryColor: string;',
    '  secondaryOnColor: string;',
    '  surfaceColor: string;',
    '  surfaceOnColor: string;',
    '  surfaceAltColor: string;',
    '  surfaceAltOnColor: string;',
    '  surfaceBorderColor: string;',
    '  bgColor: string;',
    '  textColor: string;',
    '  mutedColor: string;',
    '  characterBody: string;',
    '  characterFace: string;',
    '  characterAccent: string;',
    '  characterShadow: string;',
    '  isRtl: boolean;',
    '  language: string;',
    '  title?: string;',
    '  text?: string;',
    '  keywords?: string[];',
    '  data?: Record<string, unknown>;',
    '  durationInFrames: number;',
    '  showCharacter?: boolean;',
    '};',
    '',
    'export const GENERATED_SCENES: Record<',
    '  string,',
    '  ComponentType<GeneratedSceneProps>',
    '> = {',
    ...registryLines,
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(GENERATED_REGISTRY_FILE, content, 'utf8');
  return names;
}

function writeGeneratedComponentFile(
  componentName: string,
  source: string,
  options: GeneratedSourceSanitizeOptions = {},
): { ok: boolean; errors: string[]; file?: string } {
  if (!isValidGeneratedComponentName(componentName)) {
    return { ok: false, errors: ['invalid component name'] };
  }
  const sanitized = sanitizeGeneratedTsx(source, componentName, options);
  if (!sanitized.ok) {
    return { ok: false, errors: sanitized.errors };
  }
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  const file = path.join(GENERATED_DIR, `${componentName}.tsx`);
  fs.writeFileSync(file, `${sanitized.code}\n`, 'utf8');
  syncGeneratedRegistry();
  return { ok: true, errors: [], file };
}

function removeGeneratedComponentFile(componentName: string): void {
  if (!isValidGeneratedComponentName(componentName)) return;
  const file = path.join(GENERATED_DIR, `${componentName}.tsx`);
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // Best effort cleanup.
  }
  syncGeneratedRegistry();
}

function cleanGeneratedTsxCache(): string[] {
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  const removed: string[] = [];
  for (const entry of fs.readdirSync(GENERATED_DIR, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (
      !entry.name.endsWith('.tsx') ||
      !GENERATED_FILE_PATTERN.test(entry.name.replace(/\.tsx$/, ''))
    ) {
      continue;
    }
    try {
      fs.unlinkSync(path.join(GENERATED_DIR, entry.name));
      removed.push(entry.name);
    } catch {
      // Ignore individual failures.
    }
  }
  syncGeneratedRegistry();
  return removed;
}

function sanitizeGeneratedSfxFiles(): string[] {
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  const changed: string[] = [];
  const forbiddenPattern = new RegExp(
    `(?:${Array.from(FORBIDDEN_SFX_IDS).join('|')}|achievement-bell|success-fanfare)`,
    'i',
  );
  for (const entry of fs.readdirSync(GENERATED_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.tsx')) continue;
    const file = path.join(GENERATED_DIR, entry.name);
    const source = fs.readFileSync(file, 'utf8');
    const sanitizedLines: string[] = [];
    for (const line of source.split('\n')) {
      if (forbiddenPattern.test(line)) continue;
      if (/<SceneSfx\b/.test(line)) {
        sanitizedLines.push(
          line
            .replace(/volume=\{[^}]*\}/g, 'volume={0.18}')
            .replace(/name="sparkle"/g, 'name="pop"'),
        );
        continue;
      }
      sanitizedLines.push(line);
    }
    const next = sanitizedLines.join('\n');
    if (next !== source) {
      fs.writeFileSync(file, next, 'utf8');
      changed.push(entry.name);
    }
  }
  return changed;
}

function snapshotGeneratedSceneFiles(): Map<string, string | null> {
  const snapshot = new Map<string, string | null>();
  const names = new Set<string>(['index.ts']);
  try {
    for (const entry of fs.readdirSync(GENERATED_DIR, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.tsx')) names.add(entry.name);
    }
  } catch {
    // Generated directory is optional before the first export.
  }
  for (const name of names) {
    try {
      snapshot.set(name, fs.readFileSync(path.join(GENERATED_DIR, name), 'utf8'));
    } catch {
      snapshot.set(name, null);
    }
  }
  return snapshot;
}

function restoreGeneratedSceneFiles(snapshot: Map<string, string | null>): void {
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  for (const [name, source] of snapshot) {
    const file = path.join(GENERATED_DIR, name);
    try {
      if (source === null) {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } else {
        fs.writeFileSync(file, source, 'utf8');
      }
    } catch {
      // Best effort restore.
    }
  }
  try {
    for (const entry of fs.readdirSync(GENERATED_DIR, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.tsx') && !snapshot.has(entry.name)) {
        fs.unlinkSync(path.join(GENERATED_DIR, entry.name));
      }
    }
  } catch {
    // Best effort cleanup of any files created during the tweak.
  }
  syncGeneratedRegistry();
}

function restoreGeneratedSceneFilesExcept(
  snapshot: Map<string, string | null>,
  keepComponentNames: Set<string>,
): void {
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  const keepFiles = new Set(
    Array.from(keepComponentNames, (name) => `${name.replace(/\.tsx$/, '')}.tsx`),
  );
  for (const [name, source] of snapshot) {
    if (keepFiles.has(name)) continue;
    const file = path.join(GENERATED_DIR, name);
    try {
      if (source === null) {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } else {
        fs.writeFileSync(file, source, 'utf8');
      }
    } catch {
      // Best effort restore.
    }
  }
  try {
    for (const entry of fs.readdirSync(GENERATED_DIR, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.tsx')) continue;
      if (snapshot.has(entry.name) || keepFiles.has(entry.name)) continue;
      fs.unlinkSync(path.join(GENERATED_DIR, entry.name));
    }
  } catch {
    // Best effort cleanup of files created outside the targeted scene.
  }
  syncGeneratedRegistry();
}

function resolveTweakTargetIndexes(job: RenderJob): number[] {
  const raw = Array.isArray(job.tweakTargetSceneIndexes)
    ? job.tweakTargetSceneIndexes
    : typeof job.tweakTargetSceneIndex === 'number'
      ? [job.tweakTargetSceneIndex]
      : [];
  const unique = new Set<number>();
  for (const value of raw) {
    const index = Math.floor(Number(value));
    if (Number.isInteger(index) && index >= 0 && index < job.scenes.length) {
      unique.add(index);
    }
  }
  return Array.from(unique).sort((left, right) => left - right);
}

function validateTweakSceneSources(job: RenderJob, onlyIndexes?: number[]): string[] {
  const errors: string[] = [];
  const indexes =
    Array.isArray(onlyIndexes) && onlyIndexes.length > 0
      ? onlyIndexes
      : job.scenes.map((_scene, index) => index);
  for (const index of indexes) {
    if (index < 0 || index >= job.scenes.length) continue;
    const scene = job.scenes[index];
    const name =
      scene.generatedComponent && isValidGeneratedComponentName(scene.generatedComponent)
        ? scene.generatedComponent
        : `Scene${index + 1}`;
    const source = readGeneratedComponentSource(name);
    if (!source) {
      errors.push(`${name}: missing generated scene file`);
      continue;
    }
    const sanitized = sanitizeGeneratedTsx(source, name, {
      allowInternalComponents: true,
    });
    if (!sanitized.ok) {
      errors.push(`${name}: ${sanitized.errors.slice(0, 4).join(' | ')}`);
    }
  }
  return errors;
}

function runCommand(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  track = false,
): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const child = execFile(
      command,
      args,
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 20 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          output: `${stdout || ''}\n${stderr || ''}`,
        });
      },
    );
    if (track) trackExportProcess(child);
  });
}

async function runRootTypeScriptCheck(): Promise<{ ok: boolean; output: string }> {
  const tscPath =
    resolvePackageFile(PROJECT_REQUIRE, 'typescript', 'lib/tsc.js') ||
    resolvePackageFile(DASHBOARD_REQUIRE, 'typescript', 'lib/tsc.js');
  if (!tscPath) {
    return {
      ok: false,
      output:
        'TypeScript compiler is not installed. Run `npm --prefix dashboard install --legacy-peer-deps` or reinstall Zoedit Studio.',
    };
  }
  return runCommand(process.execPath, [tscPath, '--noEmit'], PROJECT_ROOT, 180000);
}

function generatedTypeScriptErrors(output: string): string {
  return output
    .split(/\r?\n/)
    .filter((line) => /src[\\/]generated[\\/]/.test(line))
    // TS6133 is an unused-local/import warning. It never breaks rendering and
    // must not force a scene back to a fallback template.
    .filter((line) => !/error TS6133\b/.test(line))
    .slice(0, 40)
    .join('\n');
}

function buildLocalCustomSceneSource(
  componentName: string,
  options: { cleanBrollMode?: boolean } = {},
): string {
  const variant = Array.from(componentName).reduce(
    (sum, character) => sum + character.charCodeAt(0),
    0,
  );
  return buildFallbackSceneSource(componentName, variant, options);
}

async function requestCustomSceneCode(options: {
  scene: RenderScenePayload;
  componentName: string;
  scriptLanguage: string;
  aspectRatio: string;
  attempts: ChatAttempt[];
  keys: ResolvedApiKeys;
  wcagPrompt?: string;
  previousCode?: string;
  compilerErrors?: string;
  targetFilePath?: string;
  selfHeal?: boolean;
  userAssets?: UserAssetPayload[];
  masterPrompt?: string;
  artDirection?: string;
  sceneIndex?: number;
  sceneCount?: number;
}): Promise<string | null> {
  const { scene, componentName, scriptLanguage, aspectRatio, attempts, keys } =
    options;
  const languageMeta = getVideoLanguage(scriptLanguage);
  const localMapPrompt = buildLocalMapDatasetPrompt(
    [
      options.masterPrompt,
      scene.title,
      scene.narration,
      scene.customCodeBrief,
      scene.visualPrompt,
      (scene.visualKeywords || []).join(' '),
    ]
      .filter((value): value is string => Boolean(value && value.trim()))
      .join(' '),
  );
  const userAssetPromptLines = buildUserAssetPromptLines(options.userAssets || []);
  const sfxCueSummary =
    scene.sfxCues && scene.sfxCues.length > 0
      ? scene.sfxCues
          .map(
            (cue) =>
              `${cue.sound}@${Math.round(cue.frameOffset)}f (composition-owned)`,
          )
          .join(', ')
      : 'none';
  const systemPrompt = [
    'You are a senior Remotion + React engineer writing a single self-contained TSX scene component.',
    'Return ONLY the complete TSX module. No markdown fences, no commentary.',
    STRICT_OFFLINE_SCENE_CONTRACT,
    VALIDATOR_ENFORCED_RULES,
    'If a Previous attempt and Compiler errors are supplied, fix ONLY the exact reported error(s) in that existing code, preserve all unrelated working parts, and return the complete corrected TSX module. Never switch to a banned import, asset, or offline-rule violation.',
    ...(options.selfHeal && options.targetFilePath
      ? [
          `SELF-HEAL TARGET: overwrite exactly ${options.targetFilePath} with the complete corrected module. Do not create, rename, or edit any other scene file. After overwriting, re-run \`npx tsc --noEmit\`; the host sanitizer runs automatically on that exact file before validation. Then stop.`,
        ]
      : []),
    buildSceneImportRule(),
    buildInstalledLibrariesPrompt(),
    HIGH_CRAFT_VISUAL_SYSTEM_PROMPT,
    HIGH_CRAFT_2D_MOTION_PROMPT,
    SMART_STICKMAN_ACTING_PROMPT,
    MINIMAL_EXPRESSION_PROMPT,
    GROUNDED_MOTION_PROMPT,
    CHARACTER_POLICY_PROMPT,
    buildNonOverlapRules(36),
    buildSfxCodePrompt(),
    ...(localMapPrompt ? [localMapPrompt, ''] : []),
    ...(userAssetPromptLines.length > 0 ? [...userAssetPromptLines, ''] : []),
    'The file must export exactly one named component: ' + componentName + '.',
    'Use this exact Props shape:',
    'type Props = { primaryColor: string; primaryOnColor: string; accentColor: string; accentOnColor: string; accentOnSurfaceColor: string; secondaryColor: string; secondaryOnColor: string; surfaceColor: string; surfaceOnColor: string; surfaceAltColor: string; surfaceAltOnColor: string; surfaceBorderColor: string; bgColor: string; textColor: string; mutedColor: string; characterBody: string; characterFace: string; characterAccent: string; characterShadow: string; isRtl: boolean; language: string; title?: string; text?: string; keywords?: string[]; data?: Record<string, unknown>; durationInFrames: number; showCharacter?: boolean; };',
    'Animate continuously across the entire durationInFrames with useCurrentFrame(), useVideoConfig(), spring(), and interpolate(). Never leave a static frame.',
    `The composition owns the voiceover, captions, transitions, and any pre-curated cues (${sfxCueSummary}). Do not duplicate those. You may add subtle in-scene Audio accents from local public/sfx when a concrete visual event deserves one; keep volume low and never render voiceover or captions.`,
    'Use the dynamically discovered installed libraries above for icons, maps, charts, shapes, animation, typography, and data. Brand/store/social marks must use @iconify/react Icon with exact simple-icons/logos ids. Use the internal StickmanRig for standard human action; a clean inline SVG stickman is allowed only for precise emotional micro-acting. Draw only capabilities that no installed library covers.',
    ...(options.masterPrompt
      ? [
          '',
          '## MASTER PROMPT (the single source of creative truth)',
          options.masterPrompt,
          '',
        ]
      : []),
    `## SCENE ROLE IN THE SET${options.sceneCount ? ` (${(options.sceneIndex ?? 0) + 1} of ${options.sceneCount})` : ''}`,
    options.artDirection
      ? `Art-direction amplifier for this scene: ${options.artDirection}. Follow the master prompt first, then use this direction to keep the scene visually distinct from the other scenes.`
      : 'Make this scene visually distinct from the other scenes; never reuse a generic card skeleton.',
    'Do NOT default to progress-bar, checklist, or KPI-card filler. A progress bar is allowed only when it represents a genuinely quantitative value in the master prompt; otherwise build a topic-specific metaphor, diagram, data sculpture, or product stage.',
    VISUAL_QUALITY_CONTRACT,
    STRICT_CENTERING_RULES,
    buildSplitScreenRules({
      aspectRatio,
      userPrompt: options.masterPrompt,
    }),
    'Strictly apply the brand anchors (bgColor, primaryColor, accentColor) and the pre-derived surface tokens (surfaceColor, surfaceAltColor, surfaceBorderColor). Use surfaceOnColor, surfaceAltOnColor, accentOnColor, primaryOnColor, and accentOnSurfaceColor for foregrounds on fills. Respect isRtl for text direction and composition.',
    `Write every visible label in ${languageMeta.name} (${languageMeta.native}), direction ${languageMeta.dir.toUpperCase()}; never leave English placeholders such as TIME or VALUE when the video language is not English.`,
    languageMeta.code === 'en'
      ? 'The video language is English: every visible label and caption must be English. Never emit Arabic text anywhere in the scene.'
      : `The video language is ${languageMeta.name}: never emit Arabic copy unless ${languageMeta.name} is Arabic, and never emit English placeholders.`,
    `Primary aspect ratio: ${aspectRatio}. Optimize density, visual scale, and hierarchy for this ratio first.`,
    'Use useVideoConfig() to stay responsive across every aspect ratio: const { width, height } = useVideoConfig(); const isLandscape = width > height; const isSquare = width === height; const isPortrait = height > width. Never hardcode a single frame size.',
    'Build layouts with relative units (%, flex, minHeight: 0, overflow: hidden) instead of fixed pixel offsets so the scene cannot overflow when the aspect ratio changes before export.',
    '16:9 landscape: switch to a balanced horizontal two-column split (visuals/charts/character on one side, headline and callout card on the other), keep the content block within maxHeight 72%, and use safe padding of at least 64px horizontal / 48px vertical so heads never touch the top edge and bottom cards never clip.',
    '1:1 square: use compact centered or split spacing with proportional typography and character scaling so every element fits without overlapping.',
    '9:16 portrait: use clean vertical stacking with generous top/bottom safe zones (at least 80px top and 112px bottom) clear of player controls.',
    'Reserve the bottom 22% of the frame for AnimatedCaption; never place critical content there.',
    'Silent/Foley-only scenes must remain visually complete without music or voiceover.',
    'TypeScript strict mode and noUnusedLocals are enabled: every import and local must be used and all values typed.',
    options.wcagPrompt || '',
  ].join('\n');
  const userPrompt = [
    `Scene title: ${scene.title}`,
    `Narration: ${scene.narration}`,
    `Visual label: ${scene.visualLabel}`,
    `Visual value: ${scene.visualValue}`,
    `Brief: ${scene.customCodeBrief || scene.visualPrompt || scene.narration}`,
    `Keywords: ${(scene.visualKeywords || []).join(' | ')}`,
    `Language: ${languageMeta.name} (${languageMeta.native}) — ${languageMeta.dir.toUpperCase()}`,
    `Aspect ratio: ${aspectRatio}`,
    options.previousCode
      ? `Previous attempt:\n${options.previousCode}\n\nCompiler errors:\n${options.compilerErrors || 'none'}`
      : 'Write the first version now.',
  ].join('\n');

  for (const attempt of attempts.slice(0, 3)) {
    const result = await requestChatCompletion(
      attempt,
      systemPrompt,
      userPrompt,
      keys,
    );
    if (!result) continue;
    const code = extractGeneratedTsxCode(result.content);
    if (code) return code;
  }
  return null;
}

async function generateAndValidateCustomScene(options: {
  scene: RenderScenePayload;
  componentName: string;
  scriptLanguage: string;
  aspectRatio: string;
  attempts: ChatAttempt[];
  keys: ResolvedApiKeys;
  wcagPrompt?: string;
  userAssets?: UserAssetPayload[];
  masterPrompt?: string;
  artDirection?: string;
  sceneIndex?: number;
  sceneCount?: number;
  cleanBrollMode?: boolean;
}): Promise<{ ok: boolean; source: 'ai' | 'library-template' | 'none'; errors: string[] }> {
  let previousCode = '';
  let compilerErrors = '';
  for (let round = 0; round < 3; round += 1) {
    const aiCode = await requestCustomSceneCode({
      ...options,
      previousCode: previousCode || undefined,
      compilerErrors: compilerErrors || undefined,
    });
    if (!aiCode) break;
    const written = writeGeneratedComponentFile(options.componentName, aiCode, {
      allowInternalComponents: true,
    });
    if (written.ok) {
      const check = await runRootTypeScriptCheck();
      const generatedErrors = generatedTypeScriptErrors(check.output);
      if (!generatedErrors) {
        return { ok: true, source: 'ai', errors: [] };
      }
      compilerErrors = generatedErrors;
      previousCode = aiCode;
    } else {
      compilerErrors = written.errors.join('\n');
      previousCode = aiCode;
    }
    removeGeneratedComponentFile(options.componentName);
  }

  const localSource = buildLocalCustomSceneSource(options.componentName, {
    cleanBrollMode: options.cleanBrollMode === true,
  });
  const localWritten = writeGeneratedComponentFile(
    options.componentName,
    localSource,
    { allowInternalComponents: true },
  );
  if (localWritten.ok) {
    const check = await runRootTypeScriptCheck();
    const generatedErrors = generatedTypeScriptErrors(check.output);
    if (!generatedErrors) {
      return { ok: true, source: 'library-template', errors: [] };
    }
    removeGeneratedComponentFile(options.componentName);
    return {
      ok: false,
      source: 'none',
      errors: [generatedErrors],
    };
  }
  return { ok: false, source: 'none', errors: localWritten.errors };
}

function makeGeneratedComponentName(sceneId: string, index: number): string {
  const cleaned = sceneId.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 36);
  return `CustomScene_${cleaned || 'scene'}_${index}`;
}

async function maybeGenerateCreativeScenes(
  scenes: RenderScenePayload[],
  options: {
    creativeCodeMode: string;
    scriptLanguage: string;
    aspectRatio: string;
    attempts: ChatAttempt[];
    keys: ResolvedApiKeys;
    wcagPrompt?: string;
    userAssets?: UserAssetPayload[];
  },
): Promise<{ scenes: RenderScenePayload[]; generated: string[]; failed: string[] }> {
  if (options.creativeCodeMode !== 'creative') {
    return { scenes, generated: [], failed: [] };
  }
  const generated: string[] = [];
  const failed: string[] = [];
  const candidates = scenes
    .map((scene, index) => ({ scene, index }))
    .filter(({ scene }) => {
      return (
        scene.visualType === 'custom-tsx' ||
        (scene.visualType === 'custom' && Boolean(scene.customCodeBrief))
      );
    })
    .slice(0, 3);

  for (const { scene, index } of candidates) {
    const componentName = makeGeneratedComponentName(scene.id, index);
    const result = await generateAndValidateCustomScene({
      scene,
      componentName,
      scriptLanguage: options.scriptLanguage,
      aspectRatio: options.aspectRatio,
      attempts: options.attempts,
      keys: options.keys,
      wcagPrompt: options.wcagPrompt,
      userAssets: options.userAssets,
    });
    if (result.ok) {
      scene.generatedComponent = componentName;
      scene.visualType = 'custom-tsx';
      generated.push(componentName);
    } else {
      scene.generatedComponent = undefined;
      scene.visualType = 'generative-scene';
      if (!scene.visualKeywords || scene.visualKeywords.length === 0) {
        scene.visualKeywords = [scene.title, scene.visualLabel, 'Action'].filter(Boolean);
      }
      if (!scene.motif) scene.motif = 'flow';
      failed.push(componentName);
    }
  }
  return { scenes, generated, failed };
}

function buildChatAttempts(
  provider: AiProviderId,
  model: string,
  keys: ResolvedApiKeys,
): ChatAttempt[] {
  const attempts: ChatAttempt[] = [];
  const seen = new Set<string>();
  const push = (attempt: ChatAttempt) => {
    const signature = `${attempt.kind}:${attempt.model}:${attempt.baseUrl || ''}`;
    if (seen.has(signature)) return;
    seen.add(signature);
    attempts.push(attempt);
  };
  const pushOpenRouter = (requested: string) => {
    if (!keys.openrouterKey) return;
    push({
      kind: 'openrouter',
      providerLabel: 'OpenRouter',
      model: mapOpenRouterModel(requested),
    });
  };
  const pushDeepSeek = (requested: string) => {
    if (!keys.deepseekKey) return;
    push({
      kind: 'deepseek',
      providerLabel: 'DeepSeek',
      model: mapDeepSeekModel(requested),
    });
  };
  const pushKieAi = (requested: string) => {
    if (!keys.kieaiKey) return;
    push({
      kind: 'kieai',
      providerLabel: 'Kie.ai',
      model: KIEAI_MODELS.some((item) => item.id === requested)
        ? requested
        : KIEAI_MODELS[0].id,
      baseUrl: 'https://api.kie.ai/api/v1/chat/completions',
    });
  };
  const pushCustom = (requested: string) => {
    if (!keys.customProviderKey || !keys.customProviderBaseUrl) return;
    push({
      kind: 'custom',
      providerLabel: keys.customProviderName,
      model: requested || 'custom-model',
    });
  };

  if (provider === 'opencode-free') {
    const primaryOpenRouter = mapOpenRouterModel(model);
    pushOpenRouter(model);
    pushDeepSeek(model);
    FREE_FALLBACK_MODELS.filter((item) => item !== primaryOpenRouter)
      .slice(0, 2)
      .forEach(pushOpenRouter);
  } else if (provider === 'deepseek') {
    pushDeepSeek(model);
    pushOpenRouter(model);
  } else if (provider === 'openrouter') {
    pushOpenRouter(model);
    pushDeepSeek(model);
  } else if (provider === 'kieai') {
    pushKieAi(model);
    pushOpenRouter(model);
    pushDeepSeek(model);
  } else {
    pushCustom(model);
    pushOpenRouter(model);
    pushDeepSeek(model);
    pushKieAi(model);
  }
  pushOpenRouter(model);
  pushDeepSeek(model);
  pushKieAi(model);
  pushCustom(model);
  return attempts;
}

const SMART_EDIT_VISUAL_KEYS = [
  'pose',
  'visualType',
  'visualLabel',
  'visualValue',
  'visualPrompt',
  'visualSvg',
  'layout',
  'camera',
  'background',
  'backgroundPreset',
  'visualKeywords',
  'motif',
  'showCharacter',
  'customCodeBrief',
  'characters',
  'characterLayout',
  'ambientScene',
  'sfxCues',
  'sfxAt',
] as const;

function compactSceneForPrompt(scene: RenderScenePayload): Record<string, unknown> {
  const {
    audioDataUrl: _audioDataUrl,
    visualSvg: _visualSvg,
    ...rest
  } = scene;
  return rest;
}

function pickSmartEditTsx(record: Record<string, unknown>): string {
  for (const key of [
    'tsxCode',
    'generatedCode',
    'componentCode',
    'customTsx',
    'tsx',
  ]) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

type ExportTargetDuration = `${number}` | 'auto';

const PROMPT_ONLY_SINGLE_SCENE_MAX_SECONDS = 8;
const PROMPT_ONLY_TWO_SCENE_MAX_SECONDS = 15;
type ExportStepId = 'audio' | 'code' | 'render';

const EXPORT_LOCK_TTL_MS = 3 * 60 * 60 * 1000;

let activeExportLock: { jobId: string; startedAt: number } | null = null;

function exportLockIsActive(): boolean {
  if (!activeExportLock) return false;
  if (Date.now() - activeExportLock.startedAt > EXPORT_LOCK_TTL_MS) {
    activeExportLock = null;
    return false;
  }
  return true;
}

function acquireExportLock(jobId: string): boolean {
  if (exportLockIsActive()) return false;
  activeExportLock = { jobId, startedAt: Date.now() };
  return true;
}

function releaseExportLock(jobId: string): void {
  if (activeExportLock?.jobId === jobId) {
    activeExportLock = null;
  }
}

function cancelActiveExport(reason: string): string | null {
  const jobId = activeExportLock?.jobId;
  if (!jobId) return null;
  cancelJobExecution(jobId, reason);
  return jobId;
}

function normalizeTargetDuration(value: unknown): ExportTargetDuration {
  if (value === 'auto') return 'auto';
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) {
    return String(Math.min(600, Math.max(1, Math.round(numeric)))) as ExportTargetDuration;
  }
  return 'auto';
}

function exportSceneCount(
  prompt: string,
  targetDuration: ExportTargetDuration,
  voiceoverEnabled: boolean,
): number {
  if (!voiceoverEnabled) {
    if (targetDuration === 'auto') return 4;
    const seconds = Number(targetDuration);
    if (!Number.isFinite(seconds) || seconds <= 0) return 4;
    if (seconds <= PROMPT_ONLY_SINGLE_SCENE_MAX_SECONDS) return 1;
    if (seconds <= PROMPT_ONLY_TWO_SCENE_MAX_SECONDS) return 2;
    return Math.min(6, Math.max(3, Math.round(seconds / 15)));
  }
  if (targetDuration === '3' || targetDuration === '5') return 1;
  if (targetDuration === '8') return 2;
  if (targetDuration === '12' || targetDuration === '15') return 3;
  if (targetDuration === '30') return 6;
  if (targetDuration === '45') return 8;
  if (targetDuration === '60') return 10;
  if (targetDuration === '90') return 14;
  const seconds = Number(targetDuration);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(16, Math.max(1, Math.round(seconds / 6)));
  }
  const words = prompt.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(16, Math.max(5, Math.ceil(words / 16)));
}

const SCRIPT_DOMAIN_TLDS = [
  'com',
  'net',
  'org',
  'io',
  'ai',
  'co',
  'dev',
  'app',
] as const;

const DOMAIN_DOT_SPACING_PATTERN = new RegExp(
  `([\\p{L}\\p{N}][\\p{L}\\p{N}-]*)\\.\\s+(${SCRIPT_DOMAIN_TLDS.join('|')})(?![\\p{L}\\p{N}])`,
  'giu',
);

function normalizeDomainDotSpacing(rawText: string): string {
  return rawText.replace(DOMAIN_DOT_SPACING_PATTERN, '$1.$2');
}

function splitScriptSentences(rawText: string): string[] {
  const text = normalizeDomainDotSpacing(
    rawText
      .replace(/\r/g, ' ')
      .replace(/[\t\n]+/g, ' ')
      .replace(/ {2,}/g, ' ')
      .trim(),
  );
  if (!text) return [];
  // Only break after real sentence-ending punctuation that is followed by
  // whitespace or the end of the string. Domain dots such as "example.net"
  // (including accidental "example. net" spacing, normalized above) are
  // followed by a TLD, which is never a sentence boundary.
  return text
    .split(/(?<=[.!?؟。！])(?=\s|$)/u)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function splitScriptIntoChunks(prompt: string, count: number): string[] {
  const text = prompt.replace(/\r/g, ' ').trim();
  if (!text) return [];
  const sentences = splitScriptSentences(text);

  const chunks: string[] = [];
  if (sentences.length >= count) {
    const targetLength = text.length / count;
    let current: string[] = [];
    let currentLength = 0;
    for (const sentence of sentences) {
      const remainingSentences = sentences.length - (chunks.length + 1);
      const shouldFlush =
        current.length > 0 &&
        (currentLength >= targetLength || chunks.length + 1 === count);
      if (shouldFlush && chunks.length + 1 < count) {
        chunks.push(current.join(' '));
        current = [];
        currentLength = 0;
      }
      current.push(sentence);
      currentLength += sentence.length + 1;
      if (chunks.length + 1 === count && remainingSentences >= 0) {
        chunks.push(current.join(' '));
        current = [];
        currentLength = 0;
        break;
      }
    }
    if (current.length > 0 && chunks.length < count) {
      chunks.push(current.join(' '));
    }
  }

  if (chunks.length === 0) {
    const words = text.split(/\s+/).filter(Boolean);
    const perChunk = Math.max(1, Math.ceil(words.length / count));
    for (let index = 0; index < count; index += 1) {
      const slice = words.slice(index * perChunk, (index + 1) * perChunk);
      if (slice.length > 0) chunks.push(slice.join(' '));
    }
  }

  while (chunks.length < count) {
    const longest = chunks.reduce(
      (best, chunk, index) =>
        chunk.length > (chunks[best]?.length || 0) ? index : best,
      0,
    );
    const words = (chunks[longest] || text).split(/\s+/).filter(Boolean);
    if (words.length <= 1) break;
    const midpoint = Math.ceil(words.length / 2);
    chunks[longest] = words.slice(0, midpoint).join(' ');
    chunks.splice(longest + 1, 0, words.slice(midpoint).join(' '));
  }

  return chunks.slice(0, count);
}

function sceneTitleFromNarration(
  narration: string,
  index: number,
  used: Set<string>,
): string {
  const cleaned = narration
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ').filter(Boolean).slice(0, 7);
  let title = words.join(' ') || `Scene ${index + 1}`;
  title = title.slice(0, 72).trim();
  if (used.has(title.toLowerCase())) {
    title = `${title} ${index + 1}`;
  }
  used.add(title.toLowerCase());
  return title;
}

function splitSpokenScriptIntoBeats(script: string): string[] {
  const text = script.replace(/\r/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const sentences = splitScriptSentences(text).filter((part) =>
    /[\p{L}\p{N}]/u.test(part),
  );

  const beats: string[] = [];
  const flushClauses = (sentence: string) => {
    const clauses = sentence
      .split(/(?<=[،,;؛:])\s+|\s+[—–]\s+/u)
      .map((part) => part.trim())
      .filter((part) => /[\p{L}\p{N}]/u.test(part));
    if (clauses.length <= 1) {
      beats.push(sentence);
      return;
    }
    let current: string[] = [];
    let currentWords = 0;
    const flush = () => {
      if (current.length > 0) {
        beats.push(current.join(' '));
        current = [];
        currentWords = 0;
      }
    };
    for (const clause of clauses) {
      const words = clause.split(/\s+/).filter(Boolean).length;
      if (currentWords > 0 && currentWords + words > 30) flush();
      current.push(clause);
      currentWords += words;
    }
    flush();
  };

  for (const sentence of sentences) {
    const words = sentence.split(/\s+/).filter(Boolean).length;
    if (words > 34) {
      flushClauses(sentence);
    } else {
      beats.push(sentence);
    }
  }
  return beats;
}

function buildVoiceoverScenePlan(
  script: string,
): Array<{ title: string; narration: string; durationSec: number }> {
  const beats = splitSpokenScriptIntoBeats(script);
  const usedTitles = new Set<string>();
  return beats.map((narration, index) => {
    const words = narration.split(/\s+/).filter(Boolean).length;
    return {
      title: sceneTitleFromNarration(narration, index, usedTitles),
      narration,
      durationSec: Math.max(2, Number((words * 0.4 + 0.25).toFixed(2))),
    };
  });
}

function buildExportScenePlan(
  prompt: string,
  targetDuration: ExportTargetDuration,
  voiceoverEnabled: boolean,
): Array<{ title: string; narration: string; durationSec: number }> {
  const effectiveTarget = targetDuration === 'auto' && !voiceoverEnabled ? '60' : targetDuration;
  const count = exportSceneCount(prompt, effectiveTarget, voiceoverEnabled);
  const chunks = splitScriptIntoChunks(prompt, count);
  const targetSeconds =
    effectiveTarget === 'auto' ? null : Number(effectiveTarget);
  const usedTitles = new Set<string>();

  return chunks.map((narration, index) => {
    const words = narration.split(/\s+/).filter(Boolean).length;
    const estimate = Math.max(2.6, Number((words * 0.48 + 0.8).toFixed(2)));
    const durationSec = targetSeconds
      ? Number((targetSeconds / Math.max(1, chunks.length)).toFixed(3))
      : estimate;
    return {
      title: sceneTitleFromNarration(narration, index, usedTitles),
      narration,
      durationSec,
    };
  });
}

const EXPLICIT_SCENE_MARKER_PATTERN =
  /(^|[\n\r]|[.,;:!?]\s+)(?:SCENE|SHOT|BEAT|Scene|Shot|Beat|المشهد|مشهد)\s*#?\s*(\d{1,2})(?=\s|[:：\-–—),;]|\.(?!\w)|$)/giu;

function extractExplicitSceneBeats(prompt: string): string[] {
  const text = prompt.replace(/\r/g, "\n");
  const matches = Array.from(text.matchAll(EXPLICIT_SCENE_MARKER_PATTERN));
  if (matches.length < 2) return [];
  const beats: string[] = [];
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const start = (match.index ?? 0) + match[0].length;
    const end =
      index + 1 < matches.length
        ? (matches[index + 1].index ?? text.length)
        : text.length;
    const segment = text
      .slice(start, end)
      .replace(/^[\s:：\-–—.,;)]+/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (/[\p{L}\p{N}]/u.test(segment)) beats.push(segment);
  }
  return beats;
}

function explicitBeatSeconds(beat: string): number | null {
  const keyed = beat.match(
    /(?:duration|durationSeconds|length|المدة|مدة)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:s\b|sec\b|seconds?\b|ثانية|ثواني|ثوان|ث)/iu,
  );
  if (keyed) {
    const value = Number(keyed[1]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  const english = beat.match(/(\d+(?:\.\d+)?)\s*(?:s\b|sec\b|secs\b|seconds?\b)/iu);
  if (english) {
    const value = Number(english[1]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  const arabic = beat.match(
    /(\d+(?:\.\d+)?)\s*(?:ثانية|ثواني|ثوان|ث)(?![\u0600-\u06FF])/u,
  );
  if (arabic) {
    const value = Number(arabic[1]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

function buildExplicitScenePlan(
  beats: string[],
  targetDuration: ExportTargetDuration,
): Array<{ title: string; narration: string; durationSec: number }> {
  const targetSeconds =
    targetDuration === "auto" ? null : Number(targetDuration);
  const weights = beats.map((beat) => {
    const seconds = explicitBeatSeconds(beat);
    if (seconds !== null) return seconds;
    const words = beat.split(/\s+/).filter(Boolean).length;
    return Math.max(1.5, Number((words * 0.42 + 0.6).toFixed(2)));
  });
  const totalWeight = weights.reduce((total, weight) => total + weight, 0) || beats.length;
  const usedTitles = new Set<string>();
  return beats.map((narration, index) => {
    const weight = weights[index] ?? 1;
    const durationSec =
      targetSeconds !== null && Number.isFinite(targetSeconds) && targetSeconds > 0
        ? Number(((targetSeconds * weight) / totalWeight).toFixed(3))
        : Number(weight.toFixed(2));
    return {
      title: sceneTitleFromNarration(narration, index, usedTitles),
      narration,
      durationSec,
    };
  });
}

function exportSfxId(index: number): string {
  const catalog = [
    'whoosh-soft',
    'pop-soft',
    'click-subtle',
    'type-tick',
    'slide',
    'impact-soft',
  ];
  return catalog[index % catalog.length];
}

function buildExportScenes(options: {
  jobId: string;
  prompt: string;
  targetDuration: ExportTargetDuration;
  voiceoverEnabled: boolean;
  sfxEnabled: boolean;
  language: string;
  spokenScript?: string;
}): RenderScenePayload[] {
  const scriptForVoiceover =
    options.voiceoverEnabled && options.spokenScript?.trim()
      ? options.spokenScript.trim()
      : '';
  const explicitBeats = scriptForVoiceover
    ? []
    : extractExplicitSceneBeats(options.prompt);
  const plan = scriptForVoiceover
    ? buildVoiceoverScenePlan(scriptForVoiceover)
    : explicitBeats.length >= 2
      ? buildExplicitScenePlan(explicitBeats, options.targetDuration)
      : buildExportScenePlan(
          options.prompt,
          options.targetDuration,
          options.voiceoverEnabled,
        );

  return plan.map((item, index) => {
    const keyPhrase = item.title
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 5)
      .join(' ');
    return {
      id: `scene-${options.jobId}-${index + 1}`,
      title: item.title,
      narration: item.narration,
      pose: index % 2 === 0 ? 'explaining' : 'pointing',
      visualType: 'custom-tsx',
      visualLabel: item.title,
      visualValue: keyPhrase || item.title,
      customCodeBrief: item.narration,
      visualKeywords: keyPhrase ? [keyPhrase] : [item.title],
      showCharacter: index === 0 || index === plan.length - 1,
      durationSec: item.durationSec,
      backgroundPreset: 'ai-free',
      ...(options.sfxEnabled
        ? {
            sfxId: exportSfxId(index),
            sfxAt: 0.15,
          }
        : {}),
    };
  });
}

function buildProjectStateFromJob(job: RenderJob): ProjectStatePayload | null {
  return normalizeProjectState({
    topic: job.masterPrompt || job.scenes.map((scene) => scene.narration).join(' '),
    scenes: job.scenes,
    userAssets: job.userAssets,
    aiProvider: studioSettings.aiProvider,
    aiModel: studioSettings.aiModel,
    voiceProvider: job.voiceProvider,
    voiceId: job.voiceId,
    voiceModelId: job.modelId,
    voiceStability: job.voiceStability,
    voiceSimilarityBoost: job.voiceSimilarityBoost,
    voiceStyle: job.voiceStyle,
    voiceSpeakerBoost: job.voiceSpeakerBoost,
    voiceSpeed: job.voiceSpeed,
    voiceoverEnabled: job.voiceoverEnabled,
    cleanBrollMode: job.cleanBrollMode,
    visualStyle: job.visualStyle,
    aspectRatio: job.aspectRatio,
    fps: job.fps,
    scriptLanguage: job.scriptLanguage,
    scriptDepth: job.scriptDepth,
    creativeCodeMode: 'creative',
    scriptPacing: job.scriptPacing,
    captionAnimationStyle: job.captionAnimationStyle,
    captionColors: job.captionColors,
    captionBottomOffset: job.captionBottomOffset,
    captionSize: job.captionSize,
    wordsPerScreen: job.wordsPerScreen,
    captionsEnabled: job.captionsEnabled,
    respectSafeZone: job.respectSafeZone,
    brandKit: job.brandKit,
    sfxEnabled: job.sfxEnabled,
    sfxVolume: job.sfxVolume,
    sfxMode: job.sfxMode,
    backgroundPreset: job.backgroundPreset,
    selectedSceneId: job.scenes[0]?.id,
    fallbackScenes: normalizeFallbackSceneNumbers(
      job.fallbackScenes,
      job.scenes.length,
    ),
    updatedAt: Date.now(),
  });
}

function syncExportProject(job: RenderJob): void {
  try {
    const project = buildProjectStateFromJob(job);
    if (project) saveProjectState(project);
  } catch {
    // Project persistence must never interrupt an export.
  }
}

function saveRenderProjectSnapshot(job: RenderJob): void {
  if (!job.outputFile) return;
  try {
    const videoFile = path.basename(job.outputFile);
    const project = buildProjectStateFromJob(job) || readProjectState();
    const totalDurationSec = job.scenes.reduce(
      (total, scene) => total + scene.durationSec,
      0,
    );
    const generatedNames = expectedGeneratedNamesForJob(job);
    const generatedSources: Record<string, string> = {};
    for (const name of generatedNames) {
      const source = readGeneratedComponentSource(name);
      if (source) generatedSources[name] = source;
    }
    const snapshot = {
      version: 1,
      createdAt: Date.now(),
      jobId: job.id,
      title: job.title || deriveVideoTitle(job, job.masterPrompt || ''),
      masterPrompt: job.masterPrompt || project?.topic || '',
      voiceoverScript: job.scenes
        .map((scene) => scene.narration)
        .filter((line) => Boolean(line && line.trim()))
        .join('\n\n'),
      targetDuration: job.targetDuration ?? 'auto',
      fps: job.fps,
      aspectRatio: job.aspectRatio,
      enable25D: job.enable25D,
      totalDurationSec,
      totalFrames: job.scenes.reduce(
        (total, scene) => total + sceneDurationInFrames(scene, job.fps),
        0,
      ),
      project,
      scenes: job.scenes.map((scene, index) => ({
        index: index + 1,
        ...scene,
      })),
      generatedScenes: generatedNames.map((component, index) => ({
        index: index + 1,
        component,
        file: `src/generated/${component}.tsx`,
        exists: fs.existsSync(path.join(GENERATED_DIR, `${component}.tsx`)),
      })),
      generatedSources,
      rendered: {
        file: videoFile,
        url: `/api/media/video/${encodeURIComponent(videoFile)}`,
        title: job.title || undefined,
        sizeBytes: job.outputSize ?? null,
      },
    };
    writeJsonFile(path.join(OUT_DIR, projectSnapshotFileName(videoFile)), snapshot);
  } catch (error) {
    console.warn('[media] failed to save project snapshot for render', error);
  }
}

function expectedGeneratedSceneNames(count: number): string[] {
  return Array.from({ length: Math.max(1, count) }, (_, index) => `Scene${index + 1}`);
}

function buildFallbackLayoutMarkup(variantIndex: number): string {
  const safeIndex = Number.isFinite(variantIndex)
    ? Math.abs(Math.floor(variantIndex))
    : 0;
  switch (safeIndex % 4) {
    case 1:
      return `
      <div style={{ width: "82%", maxWidth: 860, display: "flex", flexDirection: "column", gap: 18, textAlign: align, opacity: enter, transform: "translateY(" + (1 - enter) * 44 + "px)" }}>
        <div style={{ fontSize: 58, fontWeight: 900, lineHeight: 1.1, color: props.textColor }}>{title}</div>
        {keywords.map((word, index) => {
          const itemEnter = spring({ frame: frame - index * 14 - 6, fps, config: { damping: 16, mass: 0.6, stiffness: 120 } });
          const done = progress > (index + 1) / (keywords.length + 1);
          return (
            <div key={word + index} style={{ display: "flex", alignItems: "center", gap: 18, padding: "20px 24px", borderRadius: 22, background: props.surfaceColor, border: "1.5px solid " + props.surfaceBorderColor, boxShadow: "0 18px 48px rgba(0,0,0,0.28)", opacity: itemEnter, transform: "translateY(" + (1 - itemEnter) * 28 + "px)" }}>
              <div style={{ width: 46, height: 46, borderRadius: 14, border: "2px solid " + (done ? props.accentOnSurfaceColor : props.mutedColor + "55"), display: "flex", alignItems: "center", justifyContent: "center", background: done ? props.accentColor : props.surfaceAltColor, color: done ? props.accentOnColor : props.accentOnSurfaceColor, fontSize: 24, fontWeight: 900 }}>{done ? "✓" : ""}</div>
              <div style={{ flex: 1, fontSize: 28, fontWeight: 700, color: props.textColor }}>{word}</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: props.mutedColor }}>{done ? "100%" : "..."}</div>
            </div>
          );
        })}
        {text ? <div style={{ fontSize: 26, fontWeight: 600, lineHeight: 1.5, color: props.mutedColor }}>{text}</div> : null}
        <div style={{ height: 10, borderRadius: 999, background: props.mutedColor + "22", overflow: "hidden" }}>
          <div style={{ width: Math.round(progress * 100) + "%", height: "100%", background: props.accentColor }} />
        </div>
      </div>
      `;
    case 2:
      return `
      <div style={{ width: "84%", maxWidth: 900, display: "flex", flexDirection: "column", gap: 20, textAlign: align, opacity: enter, transform: "translateY(" + (1 - enter) * 40 + "px)" }}>
        <div style={{ fontSize: 58, fontWeight: 900, lineHeight: 1.1, color: props.textColor }}>{title}</div>
        {text ? <div style={{ fontSize: 26, fontWeight: 600, lineHeight: 1.5, color: props.mutedColor }}>{text}</div> : null}
        {keywords.map((word, index) => {
          const value = Math.max(0.08, Math.min(1, progress * ((index + 1) / keywords.length)));
          return (
            <div key={word + index} style={{ display: "flex", flexDirection: "column", gap: 10, padding: "18px 22px", borderRadius: 22, background: props.surfaceColor, border: "1.5px solid " + props.surfaceBorderColor, boxShadow: "0 18px 48px rgba(0,0,0,0.28)" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: props.textColor, fontSize: 26, fontWeight: 700 }}>
                <span>{word}</span>
                <span style={{ color: props.accentOnSurfaceColor }}>{Math.round(value * 100)}%</span>
              </div>
              <div style={{ height: 18, borderRadius: 999, background: props.mutedColor + "22", overflow: "hidden" }}>
                <div style={{ width: Math.round(value * 100) + "%", height: "100%", borderRadius: 999, background: index % 2 === 0 ? props.accentColor : props.characterAccent }} />
              </div>
            </div>
          );
        })}
      </div>
      `;
    case 3:
      return `
      <div style={{ width: "86%", maxWidth: 920, display: "flex", flexDirection: "column", gap: 20, textAlign: align, opacity: enter, transform: "translateY(" + (1 - enter) * 44 + "px)" }}>
        <div style={{ fontSize: 58, fontWeight: 900, lineHeight: 1.1, color: props.textColor }}>{title}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 18 }}>
          {keywords.map((word, index) => {
            const itemEnter = spring({ frame: frame - index * 12, fps, config: { damping: 15, mass: 0.6, stiffness: 130 } });
            const pulse = 1 + Math.sin(frame / 12 + index) * 0.04;
            return (
              <div key={word + index} style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: props.isRtl ? "flex-end" : "flex-start", padding: "24px 22px", borderRadius: 24, background: props.surfaceColor, border: "1.5px solid " + props.surfaceBorderColor, boxShadow: "0 18px 48px rgba(0,0,0,0.28)", opacity: itemEnter, transform: "translateY(" + (1 - itemEnter) * 24 + "px) scale(" + itemEnter * pulse + ")" }}>
                <div style={{ width: 52, height: 52, borderRadius: 18, background: props.surfaceAltColor, border: "1.5px solid " + props.surfaceBorderColor, display: "flex", alignItems: "center", justifyContent: "center", color: props.accentOnSurfaceColor, fontSize: 24, fontWeight: 900 }}>{String(index + 1).padStart(2, "0")}</div>
                <div style={{ fontSize: 26, fontWeight: 800, color: props.textColor }}>{word}</div>
              </div>
            );
          })}
        </div>
        {text ? <div style={{ fontSize: 25, fontWeight: 600, lineHeight: 1.5, color: props.mutedColor }}>{text}</div> : null}
        <div style={{ height: 10, borderRadius: 999, background: props.mutedColor + "22", overflow: "hidden" }}>
          <div style={{ width: Math.round(progress * 100) + "%", height: "100%", background: props.accentColor }} />
        </div>
      </div>
      `;
    default:
      return `
      <div style={{ width: "84%", maxWidth: 900, borderRadius: 32, background: props.surfaceColor, border: "1.5px solid " + props.surfaceBorderColor, boxShadow: "0 40px 120px rgba(0,0,0,0.35)", opacity: enter, transform: "translateY(" + (1 - enter) * 60 + "px) scale(" + (0.92 + enter * 0.08) + ")", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "18px 24px", borderBottom: "1px solid " + props.surfaceBorderColor, background: props.surfaceAltColor }}>
          {[0, 1, 2].map((dot) => (
            <div key={"dot-" + dot} style={{ width: 16, height: 16, borderRadius: 999, background: dot === 0 ? props.accentColor : props.mutedColor, opacity: dot === 0 ? 0.9 : 0.4 }} />
          ))}
          <div style={{ flex: 1, height: 34, borderRadius: 999, background: props.surfaceColor, border: "1px solid " + props.surfaceBorderColor, display: "flex", alignItems: "center", padding: "0 16px", color: props.textColor, fontSize: 20, fontWeight: 600 }}>{title}</div>
        </div>
        <div style={{ padding: "40px 44px", display: "flex", flexDirection: "column", gap: 20, textAlign: align }}>
          <div style={{ fontSize: 62, fontWeight: 900, lineHeight: 1.1, color: props.textColor }}>{title}</div>
          {text ? <div style={{ fontSize: 30, fontWeight: 600, lineHeight: 1.5, color: props.mutedColor }}>{text}</div> : null}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: props.isRtl ? "flex-end" : "flex-start" }}>
            {keywords.map((word, index) => {
              const itemEnter = spring({ frame: frame - index * 12, fps, config: { damping: 16, mass: 0.6, stiffness: 120 } });
              return (
                <div key={word + index} style={{ padding: "10px 20px", borderRadius: 999, border: "1.5px solid " + props.surfaceBorderColor, background: props.surfaceAltColor, color: props.textColor, fontSize: 26, fontWeight: 700, boxShadow: "0 12px 32px rgba(0,0,0,0.24)", opacity: itemEnter, transform: "translateY(" + (1 - itemEnter) * 20 + "px)" }}>{word}</div>
              );
            })}
          </div>
          <div style={{ height: 12, borderRadius: 999, background: props.mutedColor + "22", overflow: "hidden" }}>
            <div style={{ width: Math.round(progress * 100) + "%", height: "100%", background: props.accentColor }} />
          </div>
        </div>
      </div>
      `;
  }
}

function buildCleanBrollFallbackSceneSource(
  componentName: string,
  variantIndex = 0,
): string {
  const safeIndex = Number.isFinite(variantIndex)
    ? Math.abs(Math.floor(variantIndex))
    : 0;
  const variant = safeIndex % 4;
  const gradientId = `${componentName}CleanGradient`;
  const glowId = `${componentName}CleanGlow`;
  return `import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

// ZOEDIT_FALLBACK_LAYOUT_CLEAN_BROLL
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

export const ${componentName} = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const progress = interpolate(frame, [0, Math.max(1, props.durationInFrames - 1)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const enter = spring({ frame, fps, config: { damping: 16, mass: 0.7, stiffness: 90 } });
  const exit = interpolate(frame, [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const drift = Math.sin((frame / Math.max(1, fps)) * 1.35);
  const pulse = 0.5 + Math.sin((frame / Math.max(1, fps)) * 2.1) * 0.5;
  const variant = ${variant};
  const ringCount = 5 + variant;
  const barCount = 14;
  const centerX = width / 2;
  const centerY = height / 2;
  const baseRadius = Math.min(width, height);

  return (
    <AbsoluteFill style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: props.bgColor, overflow: "hidden", direction: props.isRtl ? "rtl" : "ltr" }}>
      <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 42%, " + props.accentColor + "3d 0%, transparent 58%)" }} />
      <div style={{ position: "absolute", inset: 0, opacity: exit, transform: "translateY(" + (1 - exit) * -12 + "px) scale(" + (0.97 + enter * 0.03) + ")" }}>
        <svg width={width} height={height} viewBox={"0 0 " + width + " " + height} preserveAspectRatio="xMidYMid meet" style={{ position: "absolute", inset: 0, direction: "ltr" }}>
          <defs>
            <linearGradient id="${gradientId}" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={props.accentColor} stopOpacity={0.95} />
              <stop offset="55%" stopColor={props.secondaryColor} stopOpacity={0.65} />
              <stop offset="100%" stopColor={props.characterAccent} stopOpacity={0.9} />
            </linearGradient>
            <radialGradient id="${glowId}" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={props.accentColor} stopOpacity={0.55} />
              <stop offset="100%" stopColor={props.accentColor} stopOpacity={0} />
            </radialGradient>
          </defs>
          <circle cx={centerX} cy={centerY} r={baseRadius * (0.32 + enter * 0.06)} fill={"url(#${glowId})"} opacity={0.7 + pulse * 0.25} />
          {Array.from({ length: ringCount }).map((_, index) => {
            const ringProgress = Math.max(0, Math.min(1, progress * 1.35 - index * 0.08));
            const radius = baseRadius * (0.12 + index * 0.075) + drift * 8;
            return (
              <circle key={"ring-" + index} cx={centerX} cy={centerY} r={radius} fill="none" stroke={"url(#${gradientId})"} strokeWidth={2 + (index % 3)} strokeOpacity={0.18 + ringProgress * 0.5} strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - ringProgress} transform={"rotate(" + (index * 22 + progress * 140) + " " + centerX + " " + centerY + ")"} />
            );
          })}
          {variant % 2 === 0 ? (
            <path d={"M " + width * 0.08 + " " + height * 0.7 + " C " + width * 0.32 + " " + (height * 0.7 + drift * 60) + ", " + width * 0.62 + " " + (height * 0.3 - drift * 60) + ", " + width * 0.92 + " " + height * 0.44} fill="none" stroke={"url(#${gradientId})"} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - progress} />
          ) : (
            <g>
              {Array.from({ length: barCount }).map((_, index) => {
                const barProgress = Math.max(0, Math.min(1, progress * 1.5 - index * 0.045));
                const wave = Math.abs(Math.sin(index * 0.9 + (frame / Math.max(1, fps)) * 2));
                const barHeight = height * 0.12 * (0.25 + wave * 0.75) * barProgress;
                return (
                  <rect key={"bar-" + index} x={width * 0.12 + index * ((width * 0.76) / barCount)} y={height * 0.66 - barHeight / 2} width={Math.max(6, ((width * 0.76) / barCount) * 0.45)} height={barHeight} rx={6} fill={"url(#${gradientId})"} opacity={0.85} />
                );
              })}
            </g>
          )}
        </svg>
        <div style={{ position: "absolute", left: "8%", top: "12%", width: "84%", height: "76%", border: "1px solid " + props.secondaryColor + "33", borderRadius: 36, boxShadow: "0 0 0 1px " + props.accentColor + "22 inset" }} />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(120deg, transparent 35%, " + props.accentColor + "1f 50%, transparent 65%)", transform: "translateX(" + (-30 + progress * 60) + "%)" }} />
      </div>
    </AbsoluteFill>
  );
};
`;
}

function buildFallbackSceneSource(
  componentName: string,
  variantIndex = 0,
  options: { cleanBrollMode?: boolean } = {},
): string {
  if (options.cleanBrollMode === true) {
    return buildCleanBrollFallbackSceneSource(componentName, variantIndex);
  }
  const layout = buildFallbackLayoutMarkup(variantIndex);
  return `import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Stickman } from "../components/Stickman";
import { SceneSfx } from "../components/SceneSfx";

// ZOEDIT_FALLBACK_LAYOUT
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

export const ${componentName} = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const progress = interpolate(frame, [0, Math.max(1, props.durationInFrames - 1)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const enter = spring({ frame, fps, config: { damping: 18, mass: 0.7, stiffness: 90 } });
  const beat = Math.sin((frame / Math.max(1, fps)) * 1.8);
  const title = props.title?.trim() || "Zoedit Studio";
  const text = props.text?.trim() || "";
  const keywords = (props.keywords && props.keywords.length > 0 ? props.keywords : [title]).slice(0, 4);
  const align = props.isRtl ? "right" : "left";
  const rtl = props.isRtl ? "rtl" : "ltr";
  const exit = interpolate(frame, [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <AbsoluteFill style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: props.bgColor, fontFamily: "'Cairo', 'Noto Sans', 'Noto Sans Arabic', system-ui, sans-serif", overflow: "hidden", direction: rtl }}>
      <SceneSfx name="pop" frame={12} volume={0.18} />
      <SceneSfx name="whoosh" frame={48} volume={0.16} />
      <div style={{ position: "absolute", inset: 0, opacity: exit, transform: "translateY(" + (1 - exit) * -10 + "px)" }}>
        <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 18%, " + props.accentColor + "33 0%, transparent 62%)" }} />
        <div style={{ position: "absolute", top: "14%", left: "50%", width: 580 + beat * 26, height: 580 + beat * 26, marginLeft: -(580 + beat * 26) / 2, borderRadius: "50%", border: "2px solid " + props.accentColor + "22" }} />
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: "6% 8%" }}>
${layout}
        </div>
        {props.showCharacter ? (
          <div style={{ position: "absolute", bottom: "10%", [props.isRtl ? "left" : "right"]: 56, width: 200, height: 300 }}>
            <Stickman pose="explaining" color={props.characterBody} faceColor={props.characterFace} accent={props.characterAccent} shadow={props.characterShadow} />
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
`;
}

function buildAssetShowcaseSceneSource(
  componentName: string,
  assets: UserAssetPayload[],
  variantIndex = 0,
  options: { cleanBrollMode?: boolean } = {},
): string {
  const cleanBroll = options.cleanBrollMode === true;
  const contentPadding = cleanBroll ? "10% 8%" : "7% 8%";
  const headingState = cleanBroll
    ? ''
    : `  const title = props.title?.trim() || "Zoedit Studio";
  const keywords = (props.keywords && props.keywords.length > 0 ? props.keywords : [title]).slice(0, 4);
  const align = props.isRtl ? "right" : "left";`;
  const headingBlock = cleanBroll
    ? ''
    : `        <div style={{ width: "100%", maxWidth: 980, textAlign: align, opacity: enter, transform: "translateY(" + (1 - enter) * 36 + "px)" }}>
          <div style={{ fontSize: 60, fontWeight: 900, lineHeight: 1.08, color: props.textColor }}>{title}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: props.isRtl ? "flex-end" : "flex-start", marginTop: 16 }}>
            {keywords.map((word, index) => {
              const itemEnter = spring({ frame: frame - index * 10 - 4, fps, config: { damping: 16, mass: 0.6, stiffness: 120 } });
              return (
                <div key={word + index} style={{ padding: "9px 18px", borderRadius: 999, border: "1.5px solid " + props.surfaceBorderColor, background: props.surfaceAltColor, color: props.textColor, fontSize: 24, fontWeight: 700, opacity: itemEnter, transform: "translateY(" + (1 - itemEnter) * 18 + "px)" }}>{word}</div>
              );
            })}
          </div>
        </div>`;
  const selected = assets.slice(0, 6);
  const assetLines = selected
    .map(
      (asset) =>
        `  { src: "user-assets/${asset.filename}", role: "${asset.role}", note: ${JSON.stringify(
          asset.note || asset.originalName || '',
        )} },`,
    )
    .join('\n');
  const tilt = 6 + (Math.abs(Math.floor(variantIndex)) % 3) * 3;
  return `import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { SceneSfx } from "../components/SceneSfx";

// ZOEDIT_ASSET_SHOWCASE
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

type ShowcaseAsset = {
  src: string;
  role: "logo" | "screenshot";
  note: string;
};

const ASSETS: ShowcaseAsset[] = [
${assetLines}
];

export const ${componentName} = (props: Props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const progress = interpolate(frame, [0, Math.max(1, props.durationInFrames - 1)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const enter = spring({ frame, fps, config: { damping: 17, mass: 0.65, stiffness: 95 } });
  const exit = interpolate(frame, [Math.max(0, props.durationInFrames - 10), Math.max(1, props.durationInFrames - 1)], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
${headingState}
  const rtl = props.isRtl ? "rtl" : "ltr";
  const logos = ASSETS.filter((asset) => asset.role === "logo");
  const screenshots = ASSETS.filter((asset) => asset.role === "screenshot");
  const drift = Math.sin((frame / Math.max(1, fps)) * 1.6);
  const tilt = ${tilt};

  return (
    <AbsoluteFill style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: props.bgColor, fontFamily: "'Cairo', 'Noto Sans', 'Noto Sans Arabic', system-ui, sans-serif", overflow: "hidden", direction: rtl }}>
      <SceneSfx name="pop" frame={10} volume={0.18} />
      <SceneSfx name="whoosh" frame={Math.round(props.durationInFrames * 0.45)} volume={0.14} />
      <AbsoluteFill style={{ background: "radial-gradient(circle at 50% 18%, " + props.accentColor + "38 0%, transparent 60%)" }} />
      <div style={{ position: "absolute", top: "12%", left: "50%", width: 620 + drift * 24, height: 620 + drift * 24, marginLeft: -(620 + drift * 24) / 2, borderRadius: "50%", border: "2px solid " + props.accentColor + "22" }} />
      <div style={{ position: "absolute", inset: 0, opacity: exit, transform: "translateY(" + (1 - exit) * -12 + "px) scale(" + (0.985 + enter * 0.015) + ")", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 26, padding: "${contentPadding}" }}>
${headingBlock}

        {logos.length > 0 ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 34, flexWrap: "wrap", width: "100%" }}>
            {logos.map((asset, index) => {
              const logoEnter = spring({ frame: frame - 8 - index * 12, fps, config: { damping: 14, mass: 0.7, stiffness: 110 } });
              const pulse = 1 + Math.sin(frame / 14 + index) * 0.025;
              return (
                <div key={asset.src} style={{ position: "relative", width: 300, height: 300, display: "flex", alignItems: "center", justifyContent: "center", opacity: logoEnter, transform: "scale(" + logoEnter * pulse + ") rotate(" + drift * 1.2 + "deg)" }}>
                  <div style={{ position: "absolute", inset: 22, borderRadius: "50%", background: "radial-gradient(circle, " + props.accentColor + "55 0%, transparent 68%)", filter: "blur(6px)" }} />
                  <div style={{ position: "absolute", inset: 34, borderRadius: "50%", border: "1.5px solid " + props.secondaryColor + "66" }} />
                  <Img src={staticFile(asset.src)} style={{ position: "relative", maxWidth: "72%", maxHeight: "72%", objectFit: "contain", filter: "drop-shadow(0 24px 48px rgba(0,0,0,0.42))" }} />
                </div>
              );
            })}
          </div>
        ) : null}

        {screenshots.length > 0 ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 26, flexWrap: "wrap", width: "100%", perspective: 1400 }}>
            {screenshots.map((asset, index) => {
              const shotEnter = spring({ frame: frame - 14 - index * 12, fps, config: { damping: 15, mass: 0.7, stiffness: 100 } });
              const kenBurns = 1 + progress * 0.045;
              return (
                <div key={asset.src} style={{ width: "100%", maxWidth: screenshots.length > 1 ? 520 : 900, opacity: shotEnter, transform: "rotateX(" + (tilt - 2) + "deg) rotateY(" + (props.isRtl ? tilt : -tilt) + "deg) translateY(" + (1 - shotEnter) * 40 + "px) scale(" + (0.92 + shotEnter * 0.08) + ")", transformStyle: "preserve-3d" }}>
                  <div style={{ borderRadius: 26, overflow: "hidden", background: props.surfaceColor, border: "1.5px solid " + props.surfaceBorderColor, boxShadow: "0 42px 110px rgba(0,0,0,0.55), 0 0 0 1px " + props.accentColor + "22 inset", backdropFilter: "blur(18px) saturate(1.35)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 20px", background: props.surfaceAltColor, borderBottom: "1px solid " + props.accentColor + "33" }}>
                      {[0, 1, 2].map((dot) => (
                        <div key={"dot-" + dot} style={{ width: 12, height: 12, borderRadius: 999, background: dot === 0 ? props.accentColor : props.mutedColor, opacity: dot === 0 ? 0.9 : 0.45 }} />
                      ))}
                      <div style={{ flex: 1, height: 30, borderRadius: 999, background: props.surfaceColor, border: "1px solid " + props.secondaryColor + "44", display: "flex", alignItems: "center", padding: "0 14px", color: props.mutedColor, fontSize: 15, fontWeight: 700, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", direction: "ltr" }}>
                        {asset.note || "product preview"}
                      </div>
                    </div>
                    <div style={{ padding: 12, background: props.bgColor }}>
                      <Img src={staticFile(asset.src)} style={{ width: "100%", maxHeight: 620, objectFit: "contain", borderRadius: 16, transform: "scale(" + kenBurns + ") translateY(" + ((progress - 0.5) * -14) + "px)" }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
`;
}

function expectedGeneratedNamesForJob(job: RenderJob): string[] {
  return job.scenes.map((scene, index) =>
    scene.generatedComponent && isValidGeneratedComponentName(scene.generatedComponent)
      ? scene.generatedComponent
      : `Scene${index + 1}`,
  );
}

function fallbackSceneNumbersForNames(job: RenderJob, names: string[]): number[] {
  const expected = expectedGeneratedNamesForJob(job);
  const numbers = new Set<number>();
  for (const name of names) {
    const byName = expected.indexOf(name);
    if (byName >= 0) {
      numbers.add(byName + 1);
      continue;
    }
    const match = name.match(/^Scene(\d+)$/);
    if (!match) continue;
    const numeric = Number(match[1]);
    if (numeric >= 1 && numeric <= job.scenes.length) numbers.add(numeric);
  }
  return normalizeFallbackSceneNumbers(Array.from(numbers), job.scenes.length);
}

function generatedSceneVariantIndexes(job: RenderJob): Map<string, number> {
  const variants = new Map<string, number>();
  job.scenes.forEach((scene, index) => {
    const name =
      scene.generatedComponent &&
      isValidGeneratedComponentName(scene.generatedComponent)
        ? scene.generatedComponent
        : `Scene${index + 1}`;
    if (!variants.has(name)) variants.set(name, index);
  });
  return variants;
}

function generatedErrorComponentNames(errors: string): Set<string> {
  const names = new Set<string>();
  for (const line of errors.split(/\r?\n/)) {
    const match = line.match(
      /src[\\/]generated[\\/]([A-Za-z_$][A-Za-z0-9_$]*)\.tsx/,
    );
    if (match && match[1] !== 'index') names.add(match[1]);
  }
  return names;
}

async function selfHealGeneratedScene(options: {
  job: RenderJob;
  index: number;
  name: string;
  source: string;
  error: string;
  attempts: ChatAttempt[];
  keys: ResolvedApiKeys;
  onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void;
}): Promise<{ ok: boolean; errors: string[]; source?: string }> {
  const scene = options.job.scenes[options.index];
  if (!scene || options.attempts.length === 0 || !options.source.trim()) {
    return { ok: false, errors: [`${options.name}: self-heal retry could not start`] };
  }
  const targetFilePath = path
    .join('src', 'generated', `${options.name}.tsx`)
    .replace(/\\/g, '/');
  options.onLog(
    'warn',
    `Self-heal retry for ${options.name} using the exact validation error: ${options.error.slice(0, 500)}`,
  );
  options.onLog(
    'info',
    `Self-heal will overwrite exactly ${targetFilePath}, then re-run the sanitizer and npx tsc --noEmit.`,
  );
  const healed = await requestCustomSceneCode({
    scene,
    componentName: options.name,
    scriptLanguage: options.job.scriptLanguage,
    aspectRatio: options.job.aspectRatio,
    attempts: options.attempts,
    keys: options.keys,
    userAssets: options.job.userAssets,
    masterPrompt: options.job.masterPrompt,
    artDirection: sceneArtDirection(options.index),
    sceneIndex: options.index,
    sceneCount: options.job.scenes.length,
    previousCode: options.source,
    compilerErrors: options.error,
    targetFilePath,
    selfHeal: true,
  });
  const repairedSource = injectInterpolateClamp(options.source);
  const correctedSource = healed || repairedSource;
  if (!correctedSource || correctedSource === options.source && !healed) {
    return {
      ok: false,
      errors: [`${options.name}: self-heal retry produced no corrected code`],
    };
  }
  if (!healed) {
    options.onLog(
      'info',
      `Self-heal pre-pass repaired ${options.name} locally with interpolate() clamp options.`,
    );
  }
  const written = writeGeneratedComponentFile(options.name, correctedSource, {
    allowInternalComponents: true,
  });
  if (!written.ok) {
    options.onLog(
      'warn',
      `Self-heal retry for ${options.name} still failed sanitization: ${written.errors.slice(0, 3).join(' | ')}`,
    );
    return {
      ok: false,
      errors: written.errors.map((error) => `${options.name}: ${error}`),
    };
  }
  const check = await runRootTypeScriptCheck();
  const escapedName = options.name.replace(/[$]/g, '\\$');
  const targetErrorPattern = new RegExp(
    `src[\\\\/]generated[\\\\/]${escapedName}\\.tsx`,
  );
  const remainingErrors = generatedTypeScriptErrors(check.output)
    .split(/\r?\n/)
    .filter((line) => targetErrorPattern.test(line))
    .join('\n');
  if (remainingErrors) {
    options.onLog(
      'warn',
      `Self-heal retry for ${options.name} still failed TypeScript: ${remainingErrors.slice(0, 500)}`,
    );
    return { ok: false, errors: [`${options.name}: ${remainingErrors}`] };
  }
  options.onLog('success', `Self-healed ${options.name} after one targeted retry.`);
  return { ok: true, errors: [], source: correctedSource };
}

async function repairFailingGeneratedScenes(
  job: RenderJob,
  errors: string,
  options: {
    attempts: ChatAttempt[];
    keys: ResolvedApiKeys;
    onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void;
  },
): Promise<{ changedNames: string[]; healedNames: string[]; fallbackNames: string[] }> {
  const failing = generatedErrorComponentNames(errors);
  const healedNames: string[] = [];
  const fallbackNames: string[] = [];
  if (failing.size === 0) {
    return { changedNames: [], healedNames, fallbackNames };
  }
  const variants = generatedSceneVariantIndexes(job);
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  for (const name of failing) {
    if (!isValidGeneratedComponentName(name)) continue;
    const index = variants.get(name) ?? 0;
    const source = readGeneratedSceneSource(name);
    if (source) {
      const escapedName = name.replace(/[$]/g, '\\$');
      const targetErrorPattern = new RegExp(
        `src[\\\\/]generated[\\\\/]${escapedName}\\.tsx`,
      );
      const exactErrors =
        errors
          .split(/\r?\n/)
          .filter((line) => targetErrorPattern.test(line))
          .join('\n') || errors;
      const healed = await selfHealGeneratedScene({
        job,
        index,
        name,
        source,
        error: exactErrors,
        attempts: options.attempts,
        keys: options.keys,
        onLog: options.onLog,
      });
      if (healed.ok) {
        healedNames.push(name);
        continue;
      }
      options.onLog(
        'warn',
        `Self-heal retry failed for ${name}; falling back to its distinct built-in template.`,
      );
    }
    const variant = variants.get(name) ?? 0;
    console.log(
      `[export] replacing only failing generated scene ${name} with its distinct fallback layout.`,
    );
    fs.writeFileSync(
      path.join(GENERATED_DIR, `${name}.tsx`),
      buildFallbackSceneSource(name, variant, {
        cleanBrollMode: job.cleanBrollMode,
      }),
      'utf8',
    );
    fallbackNames.push(name);
  }
  const changedNames = [...healedNames, ...fallbackNames];
  if (changedNames.length > 0) syncGeneratedRegistry();
  return { changedNames, healedNames, fallbackNames };
}

function attachGeneratedComponents(job: RenderJob, preserveExisting = false): void {
  job.scenes.forEach((scene, index) => {
    const existing =
      preserveExisting &&
      scene.generatedComponent &&
      isValidGeneratedComponentName(scene.generatedComponent) &&
      fs.existsSync(path.join(GENERATED_DIR, `${scene.generatedComponent}.tsx`))
        ? scene.generatedComponent
        : `Scene${index + 1}`;
    scene.generatedComponent = existing;
    scene.visualType = 'custom-tsx';
    scene.customCodeBrief = scene.customCodeBrief || scene.narration;
    if (!scene.visualKeywords || scene.visualKeywords.length === 0) {
      scene.visualKeywords = scene.title.split(/\s+/).slice(0, 5);
    }
  });
}

function readGeneratedSceneSource(componentName: string): string | null {
  try {
    return fs.readFileSync(path.join(GENERATED_DIR, `${componentName}.tsx`), 'utf8');
  } catch {
    return null;
  }
}

function listGeneratedSceneComponentNames(): string[] {
  try {
    return fs
      .readdirSync(GENERATED_DIR, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.tsx'))
      .map((entry) => entry.name.replace(/\.tsx$/, ''))
      .filter(
        (name) =>
          GENERATED_FILE_PATTERN.test(name) && isValidGeneratedComponentName(name),
      )
      .sort();
  } catch {
    return [];
  }
}

function sanitizeGeneratedSceneFiles(names: string[]): {
  changed: string[];
  broken: string[];
} {
  const changed: string[] = [];
  const broken: string[] = [];
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  for (const name of Array.from(new Set(names))) {
    if (!isValidGeneratedComponentName(name)) continue;
    const source = readGeneratedSceneSource(name);
    if (source === null) continue;
    const sanitized = sanitizeGeneratedTsx(source, name, {
      allowInternalComponents: true,
    });
    if (sanitized.code && sanitized.code !== source.trim()) {
      try {
        fs.writeFileSync(
          path.join(GENERATED_DIR, `${name}.tsx`),
          `${sanitized.code}\n`,
          'utf8',
        );
        changed.push(name);
      } catch {
        // Keep the original file when the deterministic rewrite cannot be saved.
      }
    }
    if (!sanitized.ok) {
      broken.push(`${name}: ${sanitized.errors.slice(0, 4).join(' | ')}`);
    }
  }
  if (changed.length > 0) syncGeneratedRegistry();
  return { changed, broken };
}

const NEGATIVE_SCENE_PATTERN =
  /(problem|pain|clutter|chaos|mess|overwhelm|frustrat|annoy|distract|advert|spam|noise|before|mistake|warning|risk|struggle|tired|waste|confus|broken|fail|slow|سئمت|مشكل|فوضى|ازدحام|إعلان|اعلان|مزعج|إزعاج|ازعاج|متعب|صعب|ضياع|خطأ|أخطاء|تحذير|خطر|فشل|بطيء|مزدحم)/i;

function sceneLooksNegative(scene: RenderScenePayload | undefined): boolean {
  if (!scene) return false;
  const copy = [
    scene.title,
    scene.narration,
    scene.visualLabel,
    scene.visualValue,
    scene.customCodeBrief,
    scene.visualPrompt,
    ...(scene.visualKeywords || []),
  ]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .join(' ');
  return NEGATIVE_SCENE_PATTERN.test(copy);
}

function preferredBrandRevealIndex(scenes: RenderScenePayload[]): number {
  if (scenes.length === 0) return 0;
  const firstPositive = scenes.findIndex((scene) => !sceneLooksNegative(scene));
  return firstPositive >= 0 ? firstPositive : 0;
}

function preferredHeroOutroIndex(scenes: RenderScenePayload[]): number {
  if (scenes.length === 0) return 0;
  for (let index = scenes.length - 1; index >= 0; index -= 1) {
    if (!sceneLooksNegative(scenes[index])) return index;
  }
  return scenes.length - 1;
}

function preferredFeatureIndexes(
  scenes: RenderScenePayload[],
  excluded: Set<number>,
): number[] {
  const middle = Math.floor(scenes.length / 2);
  const ordered: number[] = [];
  for (let offset = 0; offset < scenes.length; offset += 1) {
    for (const candidate of [middle + offset, middle - offset]) {
      if (
        candidate >= 0 &&
        candidate < scenes.length &&
        !ordered.includes(candidate)
      ) {
        ordered.push(candidate);
      }
    }
  }
  const positive = ordered.filter(
    (index) => !excluded.has(index) && !sceneLooksNegative(scenes[index]),
  );
  if (positive.length > 0) return positive;
  const remaining = ordered.filter((index) => !excluded.has(index));
  return remaining.length > 0 ? remaining : ordered;
}

function assetFilenamesInSource(source: string | null | undefined): Set<string> {
  const result = new Set<string>();
  if (!source) return result;
  const pattern = /user-assets\/[a-f0-9-]{36}\.(?:png|jpe?g|webp|svg)/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    result.add(match[0].split('/')[1]);
  }
  return result;
}

function ensureUserAssetsRendered(job: RenderJob): {
  injected: UserAssetPayload[];
  stillMissing: UserAssetPayload[];
} {
  const assets = job.userAssets || [];
  if (assets.length === 0) return { injected: [], stillMissing: [] };
  const names = expectedGeneratedNamesForJob(job);
  const sources = names.map((name) => readGeneratedSceneSource(name));
  const byFilename = new Map(assets.map((asset) => [asset.filename, asset]));
  const brandRevealIndex = preferredBrandRevealIndex(job.scenes);
  const heroOutroIndex = preferredHeroOutroIndex(job.scenes);
  const featureIndexes = preferredFeatureIndexes(
    job.scenes,
    new Set([brandRevealIndex, heroOutroIndex]),
  );
  const logos = assets.filter((asset) => asset.role === 'logo');
  const screenshots = assets.filter((asset) => asset.role === 'screenshot');
  const pending = new Map<number, UserAssetPayload[]>();
  const addPending = (index: number, asset: UserAssetPayload) => {
    if (index < 0 || index >= names.length) return;
    const existing = pending.get(index) || [];
    if (!existing.some((item) => item.filename === asset.filename)) {
      pending.set(index, [...existing, asset]);
    }
  };

  if (job.scenes.length === 1) {
    for (const asset of assets) {
      if (!assetFilenamesInSource(sources[0]).has(asset.filename)) {
        addPending(0, asset);
      }
    }
  } else {
    for (const logo of logos) {
      if (!assetFilenamesInSource(sources[brandRevealIndex]).has(logo.filename)) {
        addPending(brandRevealIndex, logo);
      }
      if (!assetFilenamesInSource(sources[heroOutroIndex]).has(logo.filename)) {
        addPending(heroOutroIndex, logo);
      }
    }

    const featureTargets =
      featureIndexes.length > 0 ? featureIndexes : [brandRevealIndex, heroOutroIndex];
    let cursor = 0;
    for (const shot of screenshots) {
      const alreadyFeatured = featureTargets.some((index) =>
        assetFilenamesInSource(sources[index]).has(shot.filename),
      );
      if (alreadyFeatured) continue;
      const target = featureTargets[cursor % featureTargets.length];
      addPending(target, shot);
      cursor += 1;
    }
  }

  const injected: UserAssetPayload[] = [];
  const failed: UserAssetPayload[] = [];
  for (const [index, missingAssets] of pending.entries()) {
    const name = names[index];
    const scene = job.scenes[index];
    if (!name || !scene) {
      failed.push(...missingAssets);
      continue;
    }
    const existingFilenames = assetFilenamesInSource(sources[index]);
    const existingAssets = Array.from(existingFilenames)
      .map((filename) => byFilename.get(filename))
      .filter((asset): asset is UserAssetPayload => Boolean(asset));
    const assetsToShow = [
      ...existingAssets,
      ...missingAssets.filter((asset) => !existingFilenames.has(asset.filename)),
    ];
    const written = writeGeneratedComponentFile(
      name,
      buildAssetShowcaseSceneSource(name, assetsToShow, index, {
        cleanBrollMode: job.cleanBrollMode,
      }),
      { allowInternalComponents: true, allowHostAssets: true },
    );
    if (written.ok) {
      scene.generatedComponent = name;
      scene.visualType = 'custom-tsx';
      injected.push(
        ...missingAssets.filter((asset) => !existingFilenames.has(asset.filename)),
      );
    } else {
      failed.push(...missingAssets);
    }
  }
  return { injected, stillMissing: failed };
}

async function finalizeGeneratedSceneSet(
  job: RenderJob,
  options: {
    attempts: ChatAttempt[];
    keys: ResolvedApiKeys;
    onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void;
    initialFailure?: string;
  },
): Promise<{ fallbackUsed: boolean; fallbackReason?: string; aiScenes: string[]; templateScenes: string[] }> {
  const expected = Array.from(new Set(expectedGeneratedNamesForJob(job)));
  const broken: Array<{ index: number; name: string; reason: string }> = [];
  for (let index = 0; index < expected.length; index += 1) {
    const name = expected[index];
    const source = readGeneratedSceneSource(name);
    if (!source) {
      broken.push({ index, name, reason: 'scene file was not written' });
      continue;
    }
    const sanitized = sanitizeGeneratedTsx(source, name, {
      allowInternalComponents: true,
    });
    if (!sanitized.ok) {
      broken.push({ index, name, reason: sanitized.errors.slice(0, 3).join(' | ') });
      continue;
    }
    if (sanitized.code !== source.trim()) {
      try {
        fs.writeFileSync(path.join(GENERATED_DIR, `${name}.tsx`), `${sanitized.code}\n`, 'utf8');
      } catch {
        // Non-fatal: the existing file still passes validation.
      }
    }
  }

  if (broken.length === 0) {
    return { fallbackUsed: false, aiScenes: [], templateScenes: [] };
  }

  const aiScenes: string[] = [];
  const templateScenes: string[] = [];
  const errors: string[] = [];
  if (options.initialFailure) errors.push(options.initialFailure);
  errors.push(...broken.map((item) => `${item.name}: ${item.reason}`));
  if (options.attempts.length === 0) {
    errors.push('No AI provider was configured for the scene-generation fallback.');
  }

  for (const item of broken) {
    const scene = job.scenes[item.index];
    if (!scene) continue;
    let generated = false;
    const brokenSource = readGeneratedSceneSource(item.name);
    if (brokenSource && options.attempts.length > 0) {
      const healed = await selfHealGeneratedScene({
        job,
        index: item.index,
        name: item.name,
        source: brokenSource,
        error: item.reason,
        attempts: options.attempts,
        keys: options.keys,
        onLog: options.onLog,
      });
      if (healed.ok) {
        aiScenes.push(item.name);
        generated = true;
        options.onLog(
          'success',
          `Self-healed ${item.name} with one targeted retry after: ${item.reason}.`,
        );
      } else {
        errors.push(...healed.errors);
        options.onLog(
          'warn',
          `Self-heal retry failed for ${item.name}; falling back to its built-in template.`,
        );
      }
    } else if (!brokenSource && options.attempts.length > 0) {
      const result = await generateAndValidateCustomScene({
        scene,
        componentName: item.name,
        scriptLanguage: job.scriptLanguage,
        aspectRatio: job.aspectRatio,
        attempts: options.attempts,
        keys: options.keys,
        userAssets: job.userAssets,
        masterPrompt: job.masterPrompt,
        artDirection: sceneArtDirection(item.index),
        sceneIndex: item.index,
        sceneCount: job.scenes.length,
        cleanBrollMode: job.cleanBrollMode,
      });
      if (result.ok && result.source === 'ai') {
        aiScenes.push(item.name);
        generated = true;
        options.onLog(
          'info',
          `Recovered ${item.name} with a live AI scene after: ${item.reason}.`,
        );
      } else if (result.ok && result.source === 'library-template') {
        templateScenes.push(item.name);
        generated = true;
        errors.push(`${item.name}: ${result.errors.join(' | ') || 'AI fallback used a built-in template'}`);
      } else if (result.errors.length > 0) {
        errors.push(`${item.name}: ${result.errors.slice(0, 2).join(' | ')}`);
      }
    }

    if (!generated) {
      const localSource = buildFallbackSceneSource(item.name, item.index, {
        cleanBrollMode: job.cleanBrollMode,
      });
      const written = writeGeneratedComponentFile(item.name, localSource, {
        allowInternalComponents: true,
      });
      if (written.ok) {
        templateScenes.push(item.name);
      } else {
        errors.push(`${item.name}: ${written.errors.join(' | ')}`);
      }
    }
  }

  syncGeneratedRegistry();
  const fallbackUsed = templateScenes.length > 0;
  const uniqueErrors = Array.from(new Set(errors.filter(Boolean)));
  const reason = fallbackUsed
    ? `Scene generation fell back to built-in templates for ${templateScenes.join(', ')}${
        uniqueErrors.length > 0 ? ` — ${uniqueErrors.slice(0, 3).join(' | ')}` : '.'
      }`
    : undefined;
  return { fallbackUsed, fallbackReason: reason, aiScenes, templateScenes };
}

function captionStyleDisplayName(value: string): string {
  switch (value) {
    case 'word-by-word':
    case 'word-pop-glow':
      return 'word-by-word pop/reveal';
    case 'karaoke':
    case 'dynamic-karaoke':
      return 'karaoke active-word highlight';
    case 'static':
    case 'smooth-chunk-slide':
      return 'static clean subtitle block';
    case 'kinetic-typewriter':
      return 'kinetic typewriter';
    default:
      return 'word-by-word pop/reveal';
  }
}

function buildOpenCodeScenePrompt(job: RenderJob): string {
  const languageMeta = getVideoLanguage(job.scriptLanguage);
  const languageName = languageMeta.name;
  const languageDirection = languageMeta.dir.toUpperCase();
  const localMapPrompt = buildLocalMapDatasetPrompt(
    [
      job.masterPrompt,
      ...job.scenes.flatMap((scene) => [
        scene.title,
        scene.narration,
        scene.customCodeBrief,
        scene.visualPrompt,
      ]),
    ]
      .filter((value): value is string => Boolean(value && value.trim()))
      .join(' '),
  );
  const resolved = resolveSceneColors({
    bgColor: job.brandKit.bgColor,
    primaryColor: job.brandKit.primaryColor,
    accentColor: job.brandKit.accentColor,
    secondaryColor: job.brandKit.secondaryColor,
    textColor: job.brandKit.textColor,
    surfaceColor: job.brandKit.secondaryColor,
    moodText: job.scenes.map((scene) => scene.title).join(' '),
  });
  const userAssetPromptLines = buildUserAssetPromptLines(job.userAssets || []);
  const characterMomentIndices = new Set<number>();
  if (job.scenes.length > 0) {
    characterMomentIndices.add(0);
    if (job.scenes.length > 1) {
      characterMomentIndices.add(job.scenes.length - 1);
    }
  }
  const sceneLines = job.scenes
    .map((scene, index) => {
      const frames = sceneDurationInFrames(scene, job.fps);
      const renderedFrames =
        job.scenes.length > 1
          ? frames + TRANSITION_DURATION_IN_FRAMES
          : frames;
      return [
        `Scene${index + 1}`,
        job.cleanBrollMode
          ? `concept (internal semantic anchor — NEVER render it as a header): ${scene.title}`
          : `title: ${scene.title}`,
        `narration: ${scene.narration}`,
        job.cleanBrollMode
          ? `keyPhrases (internal semantic anchors only — NEVER render as text): ${(scene.visualKeywords?.length ? scene.visualKeywords : [scene.visualLabel]).join(' | ')}`
          : `keyPhrases: ${(scene.visualKeywords?.length ? scene.visualKeywords : [scene.visualLabel]).join(' | ')}`,
        `compositionArchetype: ${visualArchetype(index, job.cleanBrollMode)} (adapt to the narration — never reuse the previous scene skeleton)`,
        `durationSeconds: ${scene.durationSec.toFixed(2)}`,
        `contentFrames: ${frames}`,
        `renderedDurationInFrames: ${renderedFrames}`,
        `actingCue: infer emotion, intent, and action from this narration before choosing any pose or gesture`,
        `character: ${
          characterMomentIndices.has(index)
            ? 'context-aware stickman allowed when a human gesture strengthens the beat; infer posture, weight shift, head tilt, and hand gesture from the narration'
            : 'optional — add a minimalist stickman only if the narration expresses a clear emotion, intent, or action that body language clarifies; otherwise pure kinetic motion graphics'
        }`,
      ].join(' | ');
    })
    .join('\n');

  const promptOnlyShortForm =
    !job.voiceoverEnabled &&
    job.scenes.length <= 1 &&
    (job.masterPrompt ? extractExplicitSceneBeats(job.masterPrompt).length : 0) < 2 &&
    job.targetDuration !== undefined &&
    job.targetDuration !== 'auto' &&
    Number(job.targetDuration) <= PROMPT_ONLY_SINGLE_SCENE_MAX_SECONDS;
  const promptOnlySection = !job.voiceoverEnabled
    ? promptOnlyShortForm
      ? [
          '## PROMPT-ONLY SHORT-FORM DIRECTOR MODE (SINGLE SCENE)',
          '- Render exactly one cohesive, high-impact motion-graphics scene (Scene1.tsx) derived directly from the MASTER PROMPT. Do not split the idea across multiple files.',
          '- Build a complete three-act arc inside the single scene: a bold entrance in the first 20% of props.durationInFrames, a sustained main-action sequence for the middle 55–65%, and a graceful exit ease over the final 10 frames.',
          '- Choreograph at least three distinct visual beats (hook reveal, mechanism/action, payoff) with staggered springs, continuous idle motion, and clear state changes. Never hold a static frame.',
          '- The composition owns the voiceover, captions, and transitions. You may add subtle in-scene Audio accents from local public/sfx at low volume when a visual beat deserves one; never render voiceover or captions.',
          '- Make the scene read as a finished short-form visual even with no narration or captions: kinetic key-phrases and animated graphics must carry the full message.',
        ]
      : [
          '## PROMPT-ONLY MULTI-BEAT DIRECTOR MODE',
          `- Plan ${job.scenes.length} distinct visual beats directly from the MASTER PROMPT, distributed evenly across the total duration already listed below.`,
          '- Keep each scene focused on ONE core visual idea with a crisp entrance, a sustained main action, and a gentle exit ease over its final 10 frames. Never overload a single scene with complex multi-step choreography.',
          '- Keep the story flowing scene-to-scene without narration: kinetic key-phrases, diagrams, and visual metaphors must communicate the full idea.',
          '- The composition owns the voiceover, captions, and transitions. You may add subtle in-scene Audio accents from local public/sfx at low volume; keep each beat visually self-sufficient and never render voiceover or captions.',
        ]
    : [];

  const allowedImportsRule = `${buildSceneImportRule()} Prefer "../components/StickmanRig" for human action. Declare the Props type inline instead of importing "./index" or "./types".`;
  const { width, height } = aspectDimensions(job.aspectRatio);
  const totalDurationSeconds = job.scenes.reduce(
    (total, scene) => total + scene.durationSec,
    0,
  );
  const hardConstraintSection = [
    '## HARD CONSTRAINT LOCK — TOP-BAR SETTINGS (highest priority, must match exactly)',
    `- durationSeconds: ${Number(totalDurationSeconds.toFixed(2))} (${job.scenes.length} scene${job.scenes.length === 1 ? '' : 's'} with the exact per-scene durations listed above).`,
    `- aspectRatio: ${job.aspectRatio} (${width}x${height}).`,
    `- fps: ${job.fps}.`,
    `- language: ${languageName} (${languageMeta.native}); direction: ${languageDirection}.`,
    '- Never contradict these constraints, never re-time the scenes, and never swap the aspect ratio, fps, language, or direction.',
    '- Preserve the exact per-scene contentFrames values listed above; do not merge scenes or collapse multiple beats into one file.',
  ];
  const watermarkRule = job.brandKit.watermarkEnabled
    ? `Global watermark is ENABLED ("${job.brandKit.watermark}") and is drawn by the composition. Do not draw a second watermark.`
    : 'Global watermark is DISABLED. Do not draw any watermark.';
  const captionStyleName = captionStyleDisplayName(job.captionAnimationStyle);
  const captionSizeLift = Math.round(Math.max(0, job.captionSize - 100) / 10);
  const captionSafeBottom = Math.min(
    52,
    Math.max(28, job.captionBottomOffset + 8 + captionSizeLift),
  );
  const captionDirectionSection = [
    '## CAPTION DIRECTION (composition-owned)',
    `- Caption animation style selected by the user: ${captionStyleName}. The composition renders it; do not rebuild caption animation inside scene files.`,
    `- Caption colors are locked: pill ${job.captionColors.background}, base text ${job.captionColors.text}, active-word highlight ${job.captionColors.highlight}. Do not override them.`,
    `- Caption vertical height is ${job.captionBottomOffset}% from the bottom and caption size is ${job.captionSize}% of the base scale. Keep every scene element above the bottom ${captionSafeBottom}% caption/safe zone.`,
    '- Never render duplicate subtitle text inside the scene when captions are enabled; let the composition own the caption strip.',
  ];
  const safeLayoutSection = buildSafeLayoutSection({
    cleanBrollMode: job.cleanBrollMode,
    languageDirection,
    captionSafeBottom,
    captionBottomOffset: job.captionBottomOffset,
  });
  const respectSafeZoneSection = buildRespectSafeZoneSection({
    respectSafeZone: job.respectSafeZone === true,
    aspectRatio: job.aspectRatio,
  });

  return [
    'You are the creative motion-graphics engineer for Zoedit Studio.',
    'Work inside the project root and create a complete bespoke Remotion scene set from the master prompt below.',
    '',
    STRICT_EFFICIENCY_RULE,
    '',
    STRICT_OFFLINE_SCENE_CONTRACT,
    '',
    VALIDATOR_ENFORCED_RULES,
    '',
    '## MASTER PROMPT (single source of truth)',
    job.masterPrompt,
    '',
    ...hardConstraintSection,
    '',
    ...(promptOnlySection.length > 0 ? [...promptOnlySection, ''] : []),
    VISUAL_QUALITY_CONTRACT,
    '',
    STRICT_CENTERING_RULES,
    '',
    buildSplitScreenRules({
      aspectRatio: job.aspectRatio,
      userPrompt: job.masterPrompt,
    }),
    '',
    buildCreativeDirectionPrompt({
      cleanBrollMode: job.cleanBrollMode,
      transitionFrames: TRANSITION_DURATION_IN_FRAMES,
    }),
    '',
    ICONS_AND_CHARACTERS_PROMPT,
    '',
    HIGH_CRAFT_VISUAL_SYSTEM_PROMPT,
    '',
    HIGH_CRAFT_2D_MOTION_PROMPT,
    '',
    STICKMAN_RIG_PROMPT,
    '',
    SMART_STICKMAN_ACTING_PROMPT,
    '',
    MINIMAL_EXPRESSION_PROMPT,
    '',
    GROUNDED_MOTION_PROMPT,
    '',
    buildSfxLibraryPrompt(job.fps),
    '',
    buildInstalledLibrariesPrompt(),
    '',
    ...(userAssetPromptLines.length > 0 ? [...userAssetPromptLines, ''] : []),
    ...(localMapPrompt ? [localMapPrompt, ''] : []),
    '## SPEED CONTRACT — DO NOT INSPECT THE CODEBASE',
    '- NEVER read, print, copy, or reference `.env` files, `.env.*`, `.zoedit-studio`, settings/auth files, API keys, tokens, or credentials. Never place secrets in generated code or logs.',
    '- Do NOT run `cat`, `sed`, `head`, `tail`, `rg`, `grep`, `ls`, or any file-reading command on src/components/Stickman.tsx, src/components/SilhouetteActor.tsx, src/components/SmartIcon.tsx, src/types.ts, src/theme.ts, src/config.ts, src/data.json, or package.json.',
    '- After writing the files, run at most ONE `npx tsc --noEmit` check and fix actual compiler errors only. Do not run `npm`, build, test, or render commands. The host validates and renders after you finish.',
    '- Go straight to writing the files below with the write tool. No exploration step, no plan file.',
    '',
    '## OUTPUT FILES (exactly these, no other files)',
    ...job.scenes.map((_, index) => `- src/generated/Scene${index + 1}.tsx`),
    '- src/generated/index.ts',
    '',
    'Each Scene file must export exactly one named component matching its file name (Scene1, Scene2, ...).',
    'Prefer declaring the Props type inline in each scene. If you reuse the shared type, use `import type { GeneratedSceneProps } from "./index";` — use a type-only import and never `./index.ts`.',
    '',
    '## CONCISE CODE CONTRACT',
    '- Keep each scene component clean, modular, and concise: target 80–140 lines per scene file.',
    '- Extract tiny local helper components/functions instead of repeating markup, and avoid dead code or unused imports.',
    '- Write src/generated/index.ts IMMEDIATELY after writing all scene files. Do not re-read, explore, or re-write scenes before writing the index.',
    '',
    '## src/generated/index.ts EXPORT CONTRACT (copy this shape exactly)',
    'import type { ComponentType } from "react";',
    'import { Scene1 } from "./Scene1";',
    'import { Scene2 } from "./Scene2";',
    '// ...one import per scene file you wrote...',
    '',
    'export type GeneratedSceneProps = {',
    '  primaryColor: string;',
    '  primaryOnColor: string;',
    '  accentColor: string;',
    '  accentOnColor: string;',
    '  accentOnSurfaceColor: string;',
    '  secondaryColor: string;',
    '  secondaryOnColor: string;',
    '  surfaceColor: string;',
    '  surfaceOnColor: string;',
    '  surfaceAltColor: string;',
    '  surfaceAltOnColor: string;',
    '  surfaceBorderColor: string;',
    '  bgColor: string;',
    '  textColor: string;',
    '  mutedColor: string;',
    '  characterBody: string;',
    '  characterFace: string;',
    '  characterAccent: string;',
    '  characterShadow: string;',
    '  isRtl: boolean;',
    '  language: string;',
    '  title?: string;',
    '  text?: string;',
    '  keywords?: string[];',
    '  data?: Record<string, unknown>;',
    '  durationInFrames: number;',
    '  showCharacter?: boolean;',
    '};',
    '',
    'export const GENERATED_SCENES: Record<string, ComponentType<GeneratedSceneProps>> = {',
    '  Scene1,',
    '  Scene2,',
    '  // ...every scene you wrote...',
    '};',
    '',
    CHARACTER_POLICY_PROMPT,
    '',
    ABSOLUTEFILL_LAYOUT_RULES,
    '',
    STRICT_CENTERING_RULES,
    '',
    ...safeLayoutSection,
    '',
    ...respectSafeZoneSection,
    '',
    ...captionDirectionSection,
    '',
    ...cleanBrollPromptSection(job.cleanBrollMode),
    '',
    buildNonOverlapRules(captionSafeBottom),
    '',
    CHART_GEOMETRY_RULES,
    '',
    DIRECTION_ALIGNMENT_RULES,
    '',
    '## EXACT SCENES AND TIMING',
    sceneLines,
    '',
    '## VIDEO LANGUAGE & ON-SCREEN COPY (mandatory)',
    `- Selected video language: ${languageName} (${languageMeta.native}); text direction: ${languageDirection}.`,
    `- Write EVERY visible string in ${languageName}: scene titles, key-phrases, axis titles, tick labels, legends, cards, badges, callouts, buttons, and UI mockup text.`,
    '- Never leave English placeholder labels such as TIME, VALUE, TOTAL, GROWTH, or REVENUE when a non-English language is selected. Translate them (for Arabic: الزمن / القيمة / الإجمالي / النمو / الإيرادات).',
    languageMeta.code === 'en'
      ? '- The video language is English: all visible strings must be English. Never output Arabic text anywhere in the scene.'
      : `- The video language is ${languageName}: never output Arabic text unless the selected language is Arabic.`,
    '- This localization is mandatory even when voiceoverEnabled is false; a silent video must keep all on-screen copy in the selected language.',
    `- Use props.isRtl with direction: "${languageDirection.toLowerCase()}" and the matching ${languageDirection === 'RTL' ? 'right' : 'left'} alignment for all ${languageName} text.`,
    '',
    '## VIDEO SETTINGS',
    `Aspect ratio: ${job.aspectRatio} (${width}x${height})`,
    `FPS: ${job.fps}`,
    `Language: ${languageName} (${languageMeta.native}) — ${languageDirection}`,
    '',
    ...resolved.promptLines,
    `Voiceover: ${job.voiceoverEnabled ? 'ENABLED (audio is handled by the composition)' : 'DISABLED (silent visual pacing)'}`,
    `Captions: ${job.captionsEnabled && job.voiceoverEnabled ? 'ENABLED (the composition draws captions)' : 'DISABLED (do not draw caption text)'}`,
    `SFX: ${job.sfxEnabled ? 'ENABLED (the composition plays SFX; design visual accents that match)' : 'DISABLED'}`,
    watermarkRule,
    '',
    '## PROPS CONTRACT (must match exactly)',
    'type Props = {',
    '  primaryColor: string; primaryOnColor: string;',
    '  accentColor: string; accentOnColor: string; accentOnSurfaceColor: string;',
    '  secondaryColor: string; secondaryOnColor: string;',
    '  surfaceColor: string; surfaceOnColor: string;',
    '  surfaceAltColor: string; surfaceAltOnColor: string; surfaceBorderColor: string;',
    '  bgColor: string; textColor: string; mutedColor: string;',
    '  characterBody: string; characterFace: string; characterAccent: string; characterShadow: string;',
    '  isRtl: boolean; language: string; title?: string; text?: string; keywords?: string[];',
    '  data?: Record<string, unknown>; durationInFrames: number; showCharacter?: boolean;',
    '};',
    '',
    '## HARD DESIGN RULES',
    '- Use free-form React/Remotion JSX and animated inline <svg> scenes and props. Do not use fixed card templates.',
    '- Inline SVG characters: keep the head smooth and clean with NO realistic nose, ears, detailed eyes, or teeth. Ultra-simple expressive vector strokes (a brow line, a small mouth arc, a minimal mouth pulse during speech) are allowed when the emotion or action needs them. Never draw complex or realistic faces.',
    '- Keep any human figure minimalist and iconic; express identity and emotion through context, posture, gesture, and minimal facial cues, not anatomical detail.',
    '- Build custom topic metaphors and story-driven props that match the master prompt. Avoid repetitive text cards.',
    '- DO NOT use progress-bar, checklist, or generic KPI-card layouts as a fallback scene. A progress bar is allowed only when it represents a genuinely quantitative value from the master prompt. Every scene needs a topic-specific metaphor, diagram, data sculpture, product stage, or editorial composition.',
    `- Scene art-direction amplifier: ${sceneArtDirection(0)}, ${sceneArtDirection(1)}, ${sceneArtDirection(2)} — rotate deliberately so no two consecutive scenes share a skeleton.`,
    '- Every scene — with or without an inline character — must include at least one custom SVG prop, diagram, animated icon, chart, UI mockup, or kinetic typographic composition, plus layered parallax background depth.',
    '- NEVER use a flat single-color backdrop. The scene root may use props.bgColor as the base underlay, but it must be covered by a rich animated background stack: multi-stop brand gradients, ambient glow orbs, subtle mesh/grid/particle/noise texture, and optional 2.5D parallax planes. Vary this background architecture between consecutive scenes and keep typography/focal elements crisp above it.',
    ...(job.cleanBrollMode
      ? ['- Clean B-Roll: no main headlines/titles/text-only slides, but keep brief essential in-scene labels, chart numbers, axis values, and diagram annotations.']
      : ['- Show 2–5 word kinetic key-phrases synced to the narration; never render a lone isolated word as the main visual.']),
    ...(job.cleanBrollMode
      ? ['- Clean B-Roll is ON: remove main headlines, titles, kickers, badges, and text-only slides. Preserve only brief essential in-scene data labels, chart numbers, axis values, map names, legend keys, and diagram annotations. The concept line in the scene list is internal only. Center the primary visual at the true canvas midpoint (50%, 50%) unless a real caption strip is rendered; never leave empty bottom space by drifting upward.']
      : ['- Never show the same title twice on screen. Each scene should have a single clear headline at most.']),
    '- Use the provided brand colors, keep text contrast high, and respect RTL/LTR direction.',
    '- Language parity: the design complexity, card structure, chart richness, and animation beats are IDENTICAL for every language; only the visible copy changes. This applies in full to clean B-Roll mode and silent prompt-only mode too.',
    '- Animate continuously across the entire durationInFrames using useCurrentFrame(), useVideoConfig(), spring(), and interpolate(). Never freeze.',
    '- Every scene must be responsive to the aspect ratio using useVideoConfig(); no overflow and no fixed single-frame assumptions.',
    `- Keep critical content out of the bottom ${captionSafeBottom}% safe zone.`,
    '',
    '## IMPORT RESTRICTIONS',
    allowedImportsRule,
    '- Never use fs, path, child_process, os, net, http, https, process, eval, new Function, fetch, XMLHttpRequest, WebSocket, require(), or dynamic import().',
    '- TypeScript strict mode and noUnusedLocals are enabled: every import and local must be used and fully typed.',
    '- Return only real files written to disk. Do not return markdown fences or commentary.',
  ].join('\n');
}

function buildOpenCodeTweakPrompt(job: RenderJob, instruction: string): string {
  const languageMeta = getVideoLanguage(job.scriptLanguage);
  const languageName = languageMeta.name;
  const languageDirection = languageMeta.dir.toUpperCase();
  const localMapPrompt = buildLocalMapDatasetPrompt(
    [
      job.masterPrompt,
      instruction,
      ...job.scenes.flatMap((scene) => [scene.title, scene.narration]),
    ]
      .filter((value): value is string => Boolean(value && value.trim()))
      .join(' '),
  );
  const resolved = resolveSceneColors({
    bgColor: job.brandKit.bgColor,
    primaryColor: job.brandKit.primaryColor,
    accentColor: job.brandKit.accentColor,
    secondaryColor: job.brandKit.secondaryColor,
    textColor: job.brandKit.textColor,
    surfaceColor: job.brandKit.secondaryColor,
    moodText: instruction,
  });
  const expectedNames = expectedGeneratedNamesForJob(job);
  const targetIndexes = resolveTweakTargetIndexes(job);
  const sceneFiles = (targetIndexes.length > 0
    ? targetIndexes.map((index) => ({ scene: job.scenes[index], index }))
    : job.scenes.map((scene, index) => ({ scene, index }))
  ).map(({ scene, index }) => {
    const name =
      expectedNames[index] ||
      (scene.generatedComponent && isValidGeneratedComponentName(scene.generatedComponent)
        ? scene.generatedComponent
        : `Scene${index + 1}`);
    const keyPhrases = (scene.visualKeywords?.length
      ? scene.visualKeywords
      : [scene.visualLabel]
    )
      .filter(Boolean)
      .join(' | ');
    return `- src/generated/${name}.tsx — ${job.cleanBrollMode ? 'concept (internal, never render as header)' : 'title'}: ${scene.title} | narration: ${scene.narration} | keyPhrases: ${keyPhrases} | durationSeconds: ${scene.durationSec.toFixed(2)}`;
  });
  const targetNames = targetIndexes.map((index) => expectedNames[index]);
  const targetedRules =
    targetIndexes.length > 0
      ? [
          `- ISOLATED PATCH: edit ONLY these targeted scene file(s): ${targetNames
            .map((name) => `src/generated/${name}.tsx`)
            .join(', ')}.`,
          '- Do NOT edit, rewrite, create, delete, or rename any other scene file.',
          '- Do NOT touch src/generated/index.ts, src/components/*, src/data.json, src/config.ts, or any shared core file.',
          '- Reuse the existing voiceover, scene timings, narration, and every other cached segment exactly as they are.',
        ]
      : [
          '- Edit only the existing scene files listed below. Do NOT create, delete, or rename files.',
          '- Do NOT touch src/components/*, src/data.json, src/config.ts, or any shared core file.',
        ];
  const fixModeSection = job.fixMode
    ? [
        '## FIX MODE — CLEAN REGENERATION OF TARGETED SCENES',
        '- Regenerate each targeted scene cleanly from its exact voiceover segment text, title, keyPhrases, and duration listed above instead of patching fragments.',
        '- Replace the entire contents of each targeted file with a coherent, self-contained scene that follows the smart stickman acting, minimalist expression, grounded motion, and strict spatial separation rules below.',
        '- Ignore TypeScript TS6133 unused-local/unused-import warnings. Remove genuinely unused imports/variables where practical, but never fail or abandon the fix because of TS6133.',
        '- Keep every non-targeted scene file, src/generated/index.ts, shared components, audio, and timing byte-for-byte untouched.',
      ]
    : [];
  const { width, height } = aspectDimensions(job.aspectRatio);
  const userAssetPromptLines = buildUserAssetPromptLines(job.userAssets || []);
  const allowedTweakImports = `${buildSceneImportRule()} Prefer "../components/StickmanRig" for human action. Declare the Props type inline; never import a shared type.`;
  const tweakHardConstraints = [
    '## HARD CONSTRAINT LOCK — TOP-BAR SETTINGS (must stay exact)',
    `- durationSeconds: ${Number(job.scenes.reduce((total, scene) => total + scene.durationSec, 0).toFixed(2))} across the existing scene files.`,
    `- aspectRatio: ${job.aspectRatio} (${width}x${height}); fps: ${job.fps}; language: ${languageName} (${languageMeta.native}); direction: ${languageDirection}.`,
    '- Never re-time scenes, merge files, change the aspect ratio/fps/language/direction, or contradict the active top-bar settings.',
  ];

  return [
    'You are the surgical Remotion scene editor for Zoedit Studio.',
    job.fixMode
      ? 'Repair and cleanly regenerate ONLY the targeted generated scene files below. Never touch the rest of the project.'
      : 'Apply a quick visual/motion tweak to the EXISTING generated scene files below. This is not a full regeneration.',
    '',
    STRICT_EFFICIENCY_RULE,
    '',
    STRICT_OFFLINE_SCENE_CONTRACT,
    '',
    VALIDATOR_ENFORCED_RULES,
    '',
    '## REQUESTED TWEAK',
    instruction,
    '',
    ...targetedRules,
    '',
    ...(fixModeSection.length > 0 ? [...fixModeSection, ''] : []),
    '## FILES TO EDIT IN PLACE',
    ...sceneFiles,
    '',
    ...tweakHardConstraints,
    '',
    VISUAL_QUALITY_CONTRACT,
    '',
    STRICT_CENTERING_RULES,
    '',
    buildSplitScreenRules({
      aspectRatio: job.aspectRatio,
      userPrompt: `${job.masterPrompt ?? ''}\n${instruction}`,
    }),
    '',
    buildInstalledLibrariesPrompt(),
    '',
    HIGH_CRAFT_VISUAL_SYSTEM_PROMPT,
    '',
    HIGH_CRAFT_2D_MOTION_PROMPT,
    '',
    SMART_STICKMAN_ACTING_PROMPT,
    '',
    MINIMAL_EXPRESSION_PROMPT,
    '',
    GROUNDED_MOTION_PROMPT,
    '',
    ...(userAssetPromptLines.length > 0 ? [...userAssetPromptLines, ''] : []),
    ...(localMapPrompt ? [localMapPrompt, ''] : []),
    buildSfxLibraryPrompt(job.fps),
    '',
    '## HARD RULES',
    '- Edit only the listed src/generated/*.tsx files. Do NOT create, delete, or rename files.',
    '- Do NOT edit src/generated/index.ts or any other project file unless a listed scene file does not exist yet.',
    '- Preserve each component export name, narration text, titles, scene durations, and all audio behavior.',
    '- If you use any theme token, extend that file\'s local Props type with the matching fields from `primaryColor, primaryOnColor, accentColor, accentOnColor, accentOnSurfaceColor, secondaryColor, secondaryOnColor, surfaceColor, surfaceOnColor, surfaceAltColor, surfaceAltOnColor, surfaceBorderColor` (the composition always supplies them). Never remove existing props.',
    '- Preserve audioSrc, audioDataUrl, and durationInFrames usage exactly; never add or remove voiceover logic.',
    '- Keep every scene file clean, modular, and concise: target 80–140 lines and reuse small local helpers.',
    '- Use useCurrentFrame(), useVideoConfig(), spring(), and interpolate() so motion stays continuous for the whole scene.',
    '- Preserve the gentle 10-frame exit ease at the end of props.durationInFrames (opacity plus a tiny translateY/scale); never let the scene freeze before the composition transitions out.',
    '- Never add a scene-to-scene whoosh at frame 0 or a hard cut: the composition owns @remotion/transitions and the transition whoosh.',
    job.cleanBrollMode
      ? `- Clean B-Roll is ON: remove main headlines, titles, kickers, badges, and text-only slides, but preserve brief essential in-scene data labels, chart numbers, axis values, map names, legend keys, and diagram annotations. Do not reserve a top 22% headline band. When no caption strip is actually rendered, center the visual focal point at the true canvas midpoint (50%, 50%); never shift it upward for empty caption space. Only when optional composition captions are enabled, keep the bottom ${Math.min(46, Math.max(28, job.captionBottomOffset + 8))}% clear and center within the remaining area.`
      : `- Keep critical content out of the bottom ${Math.min(46, Math.max(28, job.captionBottomOffset + 8))}% safe zone (caption offset ${job.captionBottomOffset}%); reserve the top 22% for RTL/LTR headline and subtitle text and respect RTL spacing when the video language is RTL.`,
    ...(job.respectSafeZone === true && job.aspectRatio === '9:16'
      ? [
          '- Respect Safe Zone is ON: keep ALL typography, cards, charts, and captions inside top >= 12%, bottom <= 78%, right <= 84%, left >= 6%. Never place content under the right-hand TikTok / Reels / Shorts action icons or the bottom description bar; backgrounds may stay full-bleed.',
        ]
      : []),
    '- Never stamp one boilerplate skeleton across scenes: keep each scene\'s focal placement and composition architecture distinct and custom-directed (full-bleed type, split-screen, centered camera motion, icon beat, data-first chart, or clean B-Roll).',
    `- Preserve the caption direction exactly: style ${captionStyleDisplayName(job.captionAnimationStyle)}; pill ${job.captionColors.background}; base text ${job.captionColors.text}; active highlight ${job.captionColors.highlight}. Never hardcode different caption colors.`,
    '- Keep the multi-beat choreography: staggered spring entrances delayed by `index * 12` frames and continuous idle motion. The composition owns the voiceover, captions, transitions, and pre-curated SFX cues; you may add subtle in-scene Audio accents from local public/sfx at low volume without duplicating those.',
    '- If a character is present, reserve a dedicated character zone (a fixed column or corner pinned with `left: 60` or `right: 60`) and keep typography/cards in a separate zone with dark translucent backing. Never place the stickman behind or on top of main text, a text pill, badge, card, or caption.',
    '- Use the dynamically discovered icon/map/chart/shape libraries above and StickmanRig for standard human action; a clean inline SVG stickman is allowed only for precise emotional micro-acting that the rig cannot express.',
    ...cleanBrollPromptSection(job.cleanBrollMode),
    ...resolved.promptLines,
    '- Build depth with CSS transforms (translateZ/scale/opacity/blur) on plain divs instead of 2.5D helper components.',
    '- Preserve or upgrade each targeted scene background into a rich animated stack: multi-stop brand gradients, ambient glow, subtle mesh/grid/particle texture, and gentle parallax. Never leave or introduce a flat single-color background.',
    '',
    allowedTweakImports,
    '- Declare the Props type inline. Never import a shared type from "./index" or "./types".',
    '- Never use fs, path, child_process, os, net, http, https, process, eval, new Function, fetch, XMLHttpRequest, WebSocket, require(), or dynamic import().',
    '- After editing the files, run at most ONE `npx tsc --noEmit` check and fix actual compiler errors only. Do not run npm, build, test, or render commands. The host validates and renders after you finish.',
    '- Read only the listed scene files you must edit, then write them back immediately. No exploration step, no plan file.',
    '',
    CHART_GEOMETRY_RULES,
    '',
    '## VIDEO LANGUAGE & ON-SCREEN COPY (mandatory)',
    `- Selected video language: ${languageName} (${languageMeta.native}); text direction: ${languageDirection}.`,
    `- Keep EVERY visible label in ${languageName}: titles, key-phrases, axis titles, ticks, legends, cards, badges, callouts, buttons, and UI mockup text. Never revert to English placeholders such as TIME, VALUE, or TOTAL.`,
    `- Localize even when voiceover is disabled; use props.isRtl with direction: "${languageDirection.toLowerCase()}" and ${languageDirection === 'RTL' ? 'right' : 'left'} alignment.`,
    '',
    '## VIDEO SETTINGS',
    `Aspect ratio: ${job.aspectRatio} (${width}x${height})`,
    `FPS: ${job.fps}`,
    `Language: ${languageName} (${languageMeta.native}) — ${languageDirection}`,
    `Voiceover: ${job.voiceoverEnabled ? 'ENABLED (reuse existing audio)' : 'DISABLED (silent visual pacing)'}`,
    `Captions: ${job.captionsEnabled ? 'ENABLED (the composition draws captions)' : 'DISABLED (do not draw caption text)'}`,
    '',
    'Return only real files written to disk. Do not return markdown fences or commentary.',
  ].join('\n');
}

function runOpenCodeExport(
  job: RenderJob,
  prompt: string,
  onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = [
      'run',
      '--auto',
      '--dir',
      PROJECT_ROOT,
      '--title',
      `Zoedit Export ${job.id.slice(0, 8)}`,
      prompt,
    ];
    onLog('info', 'opencode run --auto (headless) starting…');
    const agentEnv: NodeJS.ProcessEnv = { ...process.env };
    for (const key of SECRET_ENV_KEYS) delete agentEnv[key];
    const child = spawn('opencode', args, {
      cwd: PROJECT_ROOT,
      env: agentEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    trackExportProcess(child);
    let settled = false;
    let lineCount = 0;
    let buffer = '';
    const timer = setTimeout(() => {
      if (settled) return;
      killProcessTree(child);
      settled = true;
      reject(new Error('opencode run timed out after 600 seconds.'));
    }, OPENCODE_RUN_TIMEOUT_MS);

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      lineCount += 1;
      if (lineCount > 220) return;
      if (trimmed.length > 500) return;
      onLog(
        /error|failed|exception|denied/i.test(trimmed) ? 'warn' : 'info',
        `[opencode] ${trimmed}`,
      );
    };

    const handleChunk = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) handleLine(line);
    };

    child.stdout?.on('data', handleChunk);
    child.stderr?.on('data', handleChunk);

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (buffer.trim()) handleLine(buffer);
      if (code !== 0) {
        reject(new Error(`opencode run exited with code ${code ?? 'unknown'}`));
        return;
      }
      resolve();
    });
  });
}

async function validateGeneratedScenes(): Promise<{ ok: boolean; errors: string }> {
  const check = await runRootTypeScriptCheck();
  const errors = generatedTypeScriptErrors(check.output);
  return { ok: !errors, errors };
}

// ---------------------------------------------------------------------------
// Shared job builders and pipeline runners.
// The dashboard SSE endpoints and the REST API / MCP job queue all call these
// exact functions, so generation and rendering never diverge between surfaces.
// ---------------------------------------------------------------------------

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'),
    ) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function isDashboardUiEnabled(): boolean {
  const raw = (process.env.ZOEDIT_DASHBOARD ?? '').trim().toLowerCase();
  return !['0', 'false', 'off', 'no'].includes(raw);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function summarizeFailure(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

type ExportJobBody = {
  prompt?: unknown;
  targetDuration?: unknown;
  aspectRatio?: unknown;
  fps?: unknown;
  brandKit?: unknown;
  palette?: unknown;
  voiceoverEnabled?: unknown;
  voiceProvider?: unknown;
  voiceId?: unknown;
  modelId?: unknown;
  stability?: unknown;
  similarityBoost?: unknown;
  style?: unknown;
  speakerBoost?: unknown;
  speed?: unknown;
  sfxEnabled?: unknown;
  sfxVolume?: unknown;
  scriptLanguage?: unknown;
  language?: unknown;
  captionsEnabled?: unknown;
  captionStyle?: unknown;
  captionAnimationStyle?: unknown;
  captionColors?: unknown;
  captionBottomOffset?: unknown;
  captionSize?: unknown;
  enable25D?: unknown;
  cleanBrollMode?: unknown;
  respectSafeZone?: unknown;
  tweakInstruction?: unknown;
  targetSceneId?: unknown;
  targetSceneIndex?: unknown;
  targetSceneIds?: unknown;
  targetSceneIndexes?: unknown;
  fixMode?: unknown;
  voiceoverScript?: unknown;
  userAssets?: unknown;
  uiLanguage?: unknown;
};

type RenderJobBody = {
  topic?: unknown;
  scenes?: unknown;
  userAssets?: unknown;
  visualStyle?: unknown;
  aspectRatio?: unknown;
  fps?: unknown;
  voiceoverEnabled?: unknown;
  cleanBrollMode?: unknown;
  respectSafeZone?: unknown;
  voiceProvider?: unknown;
  voiceId?: unknown;
  modelId?: unknown;
  stability?: unknown;
  similarityBoost?: unknown;
  style?: unknown;
  speakerBoost?: unknown;
  speed?: unknown;
  sfxEnabled?: unknown;
  sfxVolume?: unknown;
  sfxMode?: unknown;
  backgroundPreset?: unknown;
  brandKit?: unknown;
  scriptLanguage?: unknown;
  language?: unknown;
  scriptDepth?: unknown;
  creativeCodeMode?: unknown;
  scriptPacing?: unknown;
  captionAnimationStyle?: unknown;
  captionStyle?: unknown;
  captionColors?: unknown;
  captionBottomOffset?: unknown;
  captionSize?: unknown;
  wordsPerScreen?: unknown;
  captionsEnabled?: unknown;
  uiLanguage?: unknown;
};

type ExportJobBuildResult =
  | {
      ok: true;
      job: RenderJob;
      scenes: RenderScenePayload[];
      targetDuration: ExportTargetDuration | undefined;
      topic: string;
    }
  | { ok: false; status: number; error: string };

function buildExportJob(body: ExportJobBody, keys: ResolvedApiKeys): ExportJobBuildResult {
  const prompt =
    typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 24000) : '';
  const approvedVoiceoverScript =
    typeof body.voiceoverScript === 'string'
      ? body.voiceoverScript.trim().slice(0, 24000)
      : '';
  const tweakInstruction =
    typeof body.tweakInstruction === 'string'
      ? body.tweakInstruction.trim().slice(0, 1200)
      : '';
  const project = tweakInstruction ? readProjectState() : null;
  const requestLanguage = normalizeUiLanguage(body.uiLanguage);
  const requestText = (ar: string, en: string) => (requestLanguage === 'en' ? en : ar);
  if (tweakInstruction && (!project || project.scenes.length === 0)) {
    return { ok: false, status: 400, error: requestText(
        'لا توجد مشاهد مولّدة لتعديلها. أنشئ فيديو أولاً ثم استخدم التعديل السريع.',
        'There are no generated scenes to edit. Create a video first, then use Quick Tweak.',
      ) };
  }
  if (!prompt && !tweakInstruction) {
    return { ok: false, status: 400, error: requestText(
        'يرجى كتابة برومبت الفيديو الرئيسي أولاً.',
        'Please write the main video prompt first.',
      ) };
  }
  if (tweakInstruction && project) {
    project.scenes.forEach((scene, index) => {
      if (
        !scene.generatedComponent &&
        fs.existsSync(path.join(GENERATED_DIR, `Scene${index + 1}.tsx`))
      ) {
        scene.generatedComponent = `Scene${index + 1}`;
      }
    });
    const missing = project.scenes.filter(
      (scene) =>
        !scene.generatedComponent ||
        !isValidGeneratedComponentName(scene.generatedComponent) ||
        !fs.existsSync(path.join(GENERATED_DIR, `${scene.generatedComponent}.tsx`)),
    );
    if (missing.length > 0) {
      return { ok: false, status: 400, error: requestText(
          'ملفات المشاهد المولّدة غير موجودة. أعد إنشاء الفيديو أولاً ثم استخدم التعديل السريع.',
          'The generated scene files are missing. Regenerate the video first, then use Quick Tweak.',
        ) };
    }
  }

  const { elevenlabsKey } = keys;
  const jobId = crypto.randomUUID();
  const targetDuration = tweakInstruction
    ? undefined
    : normalizeTargetDuration(body.targetDuration);
  const projectAspect = project?.aspectRatio;
  const aspectRatio =
    body.aspectRatio === '16:9' || body.aspectRatio === '1:1' || body.aspectRatio === '9:16'
      ? body.aspectRatio
      : projectAspect === '16:9' || projectAspect === '1:1' || projectAspect === '9:16'
        ? projectAspect
        : studioSettings.aspectRatio;
  const requestedFps = Number(body.fps);
  const projectFps = project?.fps;
  const fps =
    requestedFps === 30 || requestedFps === 60
      ? requestedFps
      : projectFps === 30 || projectFps === 60
        ? projectFps
        : 60;
  const brandKit = brandKitWithActivePalette(
    body.brandKit ?? project?.brandKit ?? studioSettings.brandKit,
    body.palette,
  );
  const voiceoverEnabled = tweakInstruction
    ? typeof body.voiceoverEnabled === 'boolean'
      ? body.voiceoverEnabled
      : Boolean(project?.voiceoverEnabled)
    : Boolean(body.voiceoverEnabled);
  const sfxEnabled = tweakInstruction
    ? typeof body.sfxEnabled === 'boolean'
      ? body.sfxEnabled
      : Boolean(project?.sfxEnabled)
    : Boolean(body.sfxEnabled);
  const requestedSfxVolume = Number(body.sfxVolume);
  const sfxVolume = Number.isFinite(requestedSfxVolume)
    ? Math.min(1, Math.max(0, requestedSfxVolume))
    : project?.sfxVolume ?? studioSettings.sfxVolume;
  const scriptLanguage = normalizeVideoLanguage(
    body.language ?? body.scriptLanguage,
    normalizeVideoLanguage(project?.scriptLanguage, studioSettings.scriptLanguage),
  );
  const captionsEnabled =
    (tweakInstruction
      ? typeof body.captionsEnabled === 'boolean'
        ? body.captionsEnabled
        : Boolean(project?.captionsEnabled)
      : Boolean(body.captionsEnabled)) && voiceoverEnabled;
  const captionAnimationStyle = normalizeCaptionAnimationStyle(
    body.captionStyle ??
      body.captionAnimationStyle ??
      (tweakInstruction ? project?.captionAnimationStyle : undefined),
    project?.captionAnimationStyle || studioSettings.captionAnimationStyle,
  );
  const captionColors = normalizeCaptionColors(
    body.captionColors ??
      (tweakInstruction ? project?.captionColors : undefined) ??
      studioSettings.captionColors,
    brandKit,
  );
  const captionBottomOffset = normalizeCaptionBottomOffset(
    body.captionBottomOffset ??
      (tweakInstruction ? project?.captionBottomOffset : undefined) ??
      studioSettings.captionBottomOffset,
    DEFAULT_CAPTION_BOTTOM_OFFSET,
  );
  const captionSize = normalizeCaptionSize(
    body.captionSize ??
      (tweakInstruction ? project?.captionSize : undefined) ??
      studioSettings.captionSize,
    DEFAULT_CAPTION_SIZE,
  );
  const enable25D = body.enable25D === true;
  const cleanBrollMode = tweakInstruction
    ? typeof body.cleanBrollMode === 'boolean'
      ? body.cleanBrollMode
      : Boolean(project?.cleanBrollMode)
    : body.cleanBrollMode === true;
  const respectSafeZone =
    (typeof body.respectSafeZone === 'boolean'
      ? body.respectSafeZone
      : tweakInstruction
        ? Boolean(project?.respectSafeZone)
        : aspectRatio === '9:16') && aspectRatio === '9:16';
  const scenes =
    tweakInstruction && project
      ? project.scenes
      : buildExportScenes({
          jobId,
          prompt,
          targetDuration: targetDuration ?? 'auto',
          voiceoverEnabled,
          sfxEnabled,
          language: scriptLanguage,
          spokenScript: voiceoverEnabled
            ? approvedVoiceoverScript || prompt
            : undefined,
        });

  const fixMode = body.fixMode === true && Boolean(tweakInstruction);
  let tweakTargetSceneIndexes: number[] = [];
  if (tweakInstruction) {
    const requestedTargetSceneIds = [
      ...(Array.isArray(body.targetSceneIds) ? body.targetSceneIds : []),
      ...(typeof body.targetSceneId === 'string' ? [body.targetSceneId] : []),
    ]
      .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
      .map((value) => value.trim());
    const idTargets: number[] = [];
    for (const requestedId of requestedTargetSceneIds) {
      const byId = scenes.findIndex((scene) => scene.id === requestedId);
      if (byId >= 0) idTargets.push(byId);
    }
    if (idTargets.length > 0) {
      tweakTargetSceneIndexes.push(...idTargets);
    } else {
      const requestedTargetSceneIndexes = [
        ...(Array.isArray(body.targetSceneIndexes) ? body.targetSceneIndexes : []),
        ...(body.targetSceneIndex !== undefined ? [body.targetSceneIndex] : []),
      ];
      for (const raw of requestedTargetSceneIndexes) {
        const requestedIndex = Math.floor(Number(raw));
        if (
          Number.isInteger(requestedIndex) &&
          requestedIndex >= 1 &&
          requestedIndex <= scenes.length
        ) {
          tweakTargetSceneIndexes.push(requestedIndex - 1);
        }
      }
    }
    if (fixMode && tweakTargetSceneIndexes.length === 0) {
      const fallbackNumbers = normalizeFallbackSceneNumbers(
        project?.fallbackScenes,
        scenes.length,
      );
      tweakTargetSceneIndexes = fallbackNumbers.map((sceneNumber) => sceneNumber - 1);
    }
    tweakTargetSceneIndexes = Array.from(new Set(tweakTargetSceneIndexes)).sort(
      (left, right) => left - right,
    );
  }
  const tweakTargetSceneIndex = tweakTargetSceneIndexes[0];
  const initialFallbackScenes = tweakInstruction
    ? normalizeFallbackSceneNumbers(project?.fallbackScenes, scenes.length)
    : [];

  if (!tweakInstruction && !voiceoverEnabled) {
    applyPromptOnlyPacing(scenes, targetDuration, fps);
  }

  const requestedUserAssets = normalizeUserAssets(
    body.userAssets ?? (tweakInstruction ? project?.userAssets : undefined),
  );

  const job: RenderJob = {
    id: jobId,
    createdAt: Date.now(),
    scenes,
    userAssets: requestedUserAssets,
    visualStyle: 'stickman',
    aspectRatio,
    fps,
    voiceoverEnabled,
    cleanBrollMode,
    respectSafeZone,
    voiceProvider: normalizeVoiceProvider(
      body.voiceProvider,
      project?.voiceProvider ?? studioSettings.voiceProvider,
    ),
    voiceId:
      typeof body.voiceId === 'string' && body.voiceId.trim()
        ? body.voiceId.trim()
        : project?.voiceId || studioSettings.voiceId,
    modelId:
      typeof body.modelId === 'string' && body.modelId.trim()
        ? body.modelId.trim()
        : project?.voiceModelId || studioSettings.voiceModelId,
    voiceStability: clampNumber(
      body.stability,
      project?.voiceStability ?? studioSettings.voiceStability,
      0,
      1,
    ),
    voiceSimilarityBoost: clampNumber(
      body.similarityBoost,
      project?.voiceSimilarityBoost ?? studioSettings.voiceSimilarityBoost,
      0,
      1,
    ),
    voiceStyle: clampNumber(
      body.style,
      project?.voiceStyle ?? studioSettings.voiceStyle,
      0,
      1,
    ),
    voiceSpeakerBoost:
      typeof body.speakerBoost === 'boolean'
        ? body.speakerBoost
        : (project?.voiceSpeakerBoost ?? studioSettings.voiceSpeakerBoost),
    voiceSpeed: clampNumber(
      body.speed,
      project?.voiceSpeed ?? studioSettings.voiceSpeed,
      0.7,
      1.2,
    ),
    sfxEnabled,
    sfxVolume,
    sfxMode: 'auto',
    backgroundPreset: project?.backgroundPreset || 'ai-free',
    brandKit,
    scriptLanguage,
    scriptDepth: project?.scriptDepth || studioSettings.scriptDepth,
    creativeCodeMode: project?.creativeCodeMode || 'creative',
    scriptPacing: project?.scriptPacing || studioSettings.scriptPacing,
    captionAnimationStyle,
    captionColors,
    captionBottomOffset,
    captionSize,
    wordsPerScreen: project?.wordsPerScreen || studioSettings.wordsPerScreen,
    captionsEnabled,
    enable25D,
    elevenlabsKey,
    uiLanguage: normalizeUiLanguage(body.uiLanguage),
    masterPrompt: prompt || project?.topic || '',
    tweakInstruction: tweakInstruction || undefined,
    tweakTargetSceneIndex,
    tweakTargetSceneIndexes:
      tweakTargetSceneIndexes.length > 0 ? tweakTargetSceneIndexes : undefined,
    fixMode,
    targetDuration,
    fallbackScenes: initialFallbackScenes,
    status: 'queued',
  };

  const videoTitle = deriveVideoTitle(job, prompt || project?.topic || '');
  job.title = videoTitle;
  job.outputName = makeOutputName(videoTitle, job.id, job.createdAt);

  return { ok: true, job, scenes, targetDuration, topic: prompt || project?.topic || '' };
}

type RenderJobBuildResult =
  | { ok: true; job: RenderJob; topic: string }
  | { ok: false; status: number; error: string };

function buildRenderJob(body: RenderJobBody, keys: ResolvedApiKeys): RenderJobBuildResult {
  const requestLanguage = normalizeUiLanguage(body.uiLanguage);
  const requestText = (ar: string, en: string) => (requestLanguage === 'en' ? en : ar);
  if (!Array.isArray(body.scenes) || body.scenes.length === 0) {
    return { ok: false, status: 400, error: requestText(
        'يجب وجود مشهد واحد على الأقل للتصيير.',
        'At least one scene is required to render.',
      ) };
  }

  const brandRaw = (body.brandKit && typeof body.brandKit === 'object'
    ? body.brandKit
    : {}) as Record<string, unknown>;
  const brandKit: RenderBrandKit = {
    accentColor: safeColor(brandRaw.accentColor, '#E77B40'),
    bgColor: safeColor(brandRaw.bgColor, '#0B0F17'),
    textColor: safeColor(brandRaw.textColor, DEFAULT_BRAND_KIT.textColor),
    primaryColor: safeColor(brandRaw.primaryColor, DEFAULT_BRAND_KIT.primaryColor),
    secondaryColor: safeColor(brandRaw.secondaryColor, DEFAULT_BRAND_KIT.secondaryColor),
    watermark:
      typeof brandRaw.watermark === 'string' ? brandRaw.watermark.trim().slice(0, 60) : '',
    watermarkEnabled: brandRaw.watermarkEnabled !== false,
    watermarkPosition: normalizeWatermarkPosition(brandRaw.watermarkPosition),
    watermarkSize: normalizeWatermarkSize(brandRaw.watermarkSize),
  };

  const { elevenlabsKey } = keys;
  const jobId = crypto.randomUUID();
  const fps = Number(body.fps) === 30 ? 30 : 60;
  const requestedSfxVolume = Number(body.sfxVolume);
  const sfxVolume = Number.isFinite(requestedSfxVolume)
    ? Math.min(1, Math.max(0, requestedSfxVolume))
    : DEFAULT_STUDIO_SETTINGS.sfxVolume;
  const requestedBackgroundPreset = normalizeBackgroundPreset(
    body.backgroundPreset,
    normalizeBackgroundPreset(studioSettings.backgroundPreset),
  );
  const topic = cleanSettingString(
    body.topic,
    normalizeScriptDepth(body.scriptDepth, 'analytical') === 'article' ? 20000 : 1200,
  );
  const requestedSfxMode = body.sfxMode === 'manual' ? 'manual' : 'auto';
  const requestVoiceoverEnabled = Boolean(body.voiceoverEnabled);
  const requestSfxEnabled = Boolean(body.sfxEnabled);
  const renderScenes = applySceneVariety(
    normalizeScenes(body.scenes),
    requestedBackgroundPreset,
    topic,
  );
  const curatedScenes =
    requestedSfxMode === 'manual'
      ? renderScenes
      : curateSceneSfx(renderScenes, topic, {
          voiceoverEnabled: requestVoiceoverEnabled,
          sfxEnabled: requestSfxEnabled,
        });
  const renderAspectRatio =
    typeof body.aspectRatio === 'string' ? body.aspectRatio : '9:16';
  const respectSafeZone =
    (typeof body.respectSafeZone === 'boolean'
      ? body.respectSafeZone
      : renderAspectRatio === '9:16') && renderAspectRatio === '9:16';
  const job: RenderJob = {
    id: jobId,
    createdAt: Date.now(),
    scenes: curatedScenes,
    userAssets: normalizeUserAssets(body.userAssets),
    visualStyle: normalizeVisualStyleValue(body.visualStyle, studioSettings.visualStyle),
    aspectRatio: renderAspectRatio,
    fps,
    voiceoverEnabled: Boolean(body.voiceoverEnabled),
    cleanBrollMode: body.cleanBrollMode === true,
    respectSafeZone,
    voiceProvider: normalizeVoiceProvider(
      body.voiceProvider,
      studioSettings.voiceProvider,
    ),
    voiceId: typeof body.voiceId === 'string' ? body.voiceId : studioSettings.voiceId,
    modelId: typeof body.modelId === 'string' ? body.modelId : studioSettings.voiceModelId,
    voiceStability: clampNumber(body.stability, studioSettings.voiceStability, 0, 1),
    voiceSimilarityBoost: clampNumber(
      body.similarityBoost,
      studioSettings.voiceSimilarityBoost,
      0,
      1,
    ),
    voiceStyle: clampNumber(body.style, studioSettings.voiceStyle, 0, 1),
    voiceSpeakerBoost:
      typeof body.speakerBoost === 'boolean'
        ? body.speakerBoost
        : studioSettings.voiceSpeakerBoost,
    voiceSpeed: clampNumber(body.speed, studioSettings.voiceSpeed, 0.7, 1.2),
    sfxEnabled: Boolean(body.sfxEnabled),
    sfxVolume,
    sfxMode: requestedSfxMode,
    backgroundPreset: requestedBackgroundPreset,
    brandKit,
    scriptLanguage: normalizeVideoLanguage(
      body.language ?? body.scriptLanguage,
      studioSettings.scriptLanguage,
    ),
    scriptDepth: normalizeScriptDepth(body.scriptDepth, studioSettings.scriptDepth),
    creativeCodeMode: normalizeCreativeCodeMode(
      body.creativeCodeMode,
      studioSettings.creativeCodeMode,
    ),
    scriptPacing: normalizeScriptPacing(body.scriptPacing, studioSettings.scriptPacing),
    captionAnimationStyle: normalizeCaptionAnimationStyle(
      body.captionStyle ?? body.captionAnimationStyle,
      studioSettings.captionAnimationStyle,
    ),
    captionColors: normalizeCaptionColors(
      body.captionColors ?? studioSettings.captionColors,
      brandKit,
    ),
    captionBottomOffset: normalizeCaptionBottomOffset(
      body.captionBottomOffset ?? studioSettings.captionBottomOffset,
    ),
    captionSize: normalizeCaptionSize(
      body.captionSize ?? studioSettings.captionSize,
    ),
    wordsPerScreen: normalizeWordsPerScreen(
      body.wordsPerScreen,
      studioSettings.wordsPerScreen,
    ),
    captionsEnabled:
      Boolean(body.captionsEnabled) && Boolean(body.voiceoverEnabled),
    enable25D: false,
    elevenlabsKey,
    uiLanguage: normalizeUiLanguage(body.uiLanguage),
    status: 'queued',
  };

  const videoTitle = deriveVideoTitle(job, topic);
  job.title = videoTitle;
  job.outputName = makeOutputName(videoTitle, job.id, job.createdAt);

  return { ok: true, job, topic };
}

async function prepareRenderJobForRender(
  job: RenderJob,
  topic: string,
  onLog?: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void,
): Promise<{ generatedAudio: number; plannedFrames: number; usage: UsageDelta }> {
  // Generate the selected ElevenLabs voice for EVERY scene before Remotion starts.
  // Each scene duration is then measured from the produced MP3 with ffprobe.
  const prepLog = (level: 'info' | 'success' | 'warn' | 'error', message: string) => {
    const prefix = level === 'error' ? '[render:error]' : '[render]';
    console.log(`${prefix} ${redactSecretText(message)}`);
    onLog?.(level, message);
  };
  const generatedAudio = await prepareSceneAudio(job, prepLog);
  job.audioPrepared = true;

  const plannedFrames = job.scenes.reduce(
    (total, scene) => total + sceneDurationInFrames(scene, job.fps),
    0,
  );
  const renderUsage: UsageDelta = {
    ttsCharacters: job.usage?.ttsCharacters || 0,
    ttsCalls: job.usage?.ttsCalls || 0,
    ttsUsd: job.usage?.ttsUsd || 0,
    renderedFrames: plannedFrames,
    renderJobs: 1,
    renderUsd: 0,
  };
  recordUsage(renderUsage);

  const videoData = buildParentVideoData(job);
  job.videoData = videoData;
  writeJsonFile(DATA_FILE, videoData);

  const project = normalizeProjectState({
    topic:
      topic ||
      readProjectState()?.topic ||
      readParentData()?.meta?.topic ||
      '',
    scenes: job.scenes,
    userAssets: job.userAssets,
    voiceProvider: job.voiceProvider,
    voiceId: job.voiceId,
    voiceModelId: job.modelId,
    voiceStability: job.voiceStability,
    voiceSimilarityBoost: job.voiceSimilarityBoost,
    voiceStyle: job.voiceStyle,
    voiceSpeakerBoost: job.voiceSpeakerBoost,
    voiceSpeed: job.voiceSpeed,
    voiceoverEnabled: job.voiceoverEnabled,
    cleanBrollMode: job.cleanBrollMode,
    visualStyle: job.visualStyle,
    aspectRatio: job.aspectRatio,
    fps: job.fps,
    scriptLanguage: job.scriptLanguage,
    scriptDepth: job.scriptDepth,
    creativeCodeMode: job.creativeCodeMode,
    scriptPacing: job.scriptPacing,
    captionAnimationStyle: job.captionAnimationStyle,
    captionColors: job.captionColors,
    captionBottomOffset: job.captionBottomOffset,
    captionSize: job.captionSize,
    wordsPerScreen: job.wordsPerScreen,
    captionsEnabled: job.captionsEnabled,
    respectSafeZone: job.respectSafeZone,
    brandKit: job.brandKit,
    sfxEnabled: job.sfxEnabled,
    sfxVolume: job.sfxVolume,
    sfxMode: job.sfxMode,
    backgroundPreset: job.backgroundPreset,
    updatedAt: Date.now(),
  });
  if (project) saveProjectState(project);

  return { generatedAudio, plannedFrames, usage: renderUsage };
}

interface ExportPipelineHooks {
  keys: ResolvedApiKeys;
  onStep: (
    step: ExportStepId,
    status: 'pending' | 'active' | 'completed' | 'error',
    progress: number,
  ) => void;
  onLog: (
    step: ExportStepId,
    level: 'info' | 'success' | 'warn' | 'error',
    message: string,
  ) => void;
  onEvent: (eventName: string, payload: Record<string, unknown>) => void;
  onComplete: () => void;
}

async function runExportJobPipeline(job: RenderJob, hooks: ExportPipelineHooks): Promise<void> {
  const tr = (ar: string, en: string) => uiText(job, ar, en);
  try {
    const exportKeys = hooks.keys;
    throwIfExportCancelled(job.id);
    // Step 1 — Audio & exact timing.
    hooks.onStep('audio', 'active', 5);
    hooks.onLog(
      'audio',
      'info',
      job.tweakInstruction
        ? tr(
            `التعديل السريع على ${job.scenes.length} مشاهد — الحفاظ على التوقيت والصوت الحاليين.`,
            `Quick tweak across ${job.scenes.length} scenes — preserving current timing and audio.`,
          )
        : job.voiceoverEnabled
          ? tr(
              `تقسيم السكربت الصوتي المعتمد إلى ${job.scenes.length} مشاهد/جمل كاملة — المدة تُحسب من صوت ElevenLabs الفعلي بدون تمديد.`,
              `Splitting the approved voiceover script into ${job.scenes.length} complete scenes/sentences — duration follows the real generated audio with no padding.`,
            )
          : tr(
              `وضع الإخراج البصري المباشر من البرومبت الرئيسي إلى ${job.scenes.length} مشهداً — المدة المستهدفة: ${
                job.targetDuration === 'auto'
                  ? 'تلقائية'
                  : `${job.targetDuration}s`
              } (بدون تعليق صوتي).`,
              `Visual-only mode from the master prompt into ${job.scenes.length} scenes — target duration: ${
                job.targetDuration === 'auto'
                  ? 'auto'
                  : `${job.targetDuration}s`
              } (no voiceover).`,
            ),
    );
    if (job.tweakInstruction) {
      const missingAudio = job.scenes.some(
        (scene) =>
          job.voiceoverEnabled &&
          !normalizeAudioSrc(scene.audioSrc || scene.audioDataUrl),
      );
      if (missingAudio) {
        hooks.onLog(
          'audio',
          'info',
          tr(
            'التعديل السريع: بعض المشاهد لا تملك صوتاً محفوظاً — سيتم تجهيز الصوت المفقود فقط.',
            'Quick tweak: some scenes have no saved audio — only the missing audio will be prepared.',
          ),
        );
        const generated = await prepareSceneAudio(job, (level, message) =>
          hooks.onLog('audio', level, message),
        );
        hooks.onLog(
          'audio',
          'success',
          tr(
            `تم تجهيز ${generated} مقطع صوتي مفقود مع إعادة استخدام الصوت المخزن للمشاهد الأخرى.`,
            `Prepared ${generated} missing audio segment(s) while reusing cached audio for the other scenes.`,
          ),
        );
      } else {
        hooks.onLog(
          'audio',
          'success',
          job.voiceoverEnabled
            ? tr(
                'التعديل السريع: إعادة استخدام التعليق الصوتي الحالي بالكامل دون إعادة توليد.',
                'Quick tweak: reusing the full current voiceover without regenerating.',
              )
            : tr(
                'التعديل السريع: وضع الإخراج البصري المباشر — الحفاظ على التوقيت البصري الحالي دون TTS.',
                'Quick tweak: visual-only mode — preserving current visual timing without TTS.',
              ),
        );
      }
      job.audioPrepared = true;
    } else if (job.voiceoverEnabled) {
      const generated = await prepareSceneAudio(job, (level, message) =>
        hooks.onLog('audio', level, message),
      );
      job.audioPrepared = true;
      hooks.onLog(
        'audio',
        'success',
        tr(
          `تم تجهيز ${generated} مقطع صوتي عبر ElevenLabs وقياس المدد الفعلية لكل مشهد.`,
          `Prepared ${generated} voiceover audio segment(s) and measured the real duration of every scene.`,
        ),
      );
      if (job.usage) {
        recordUsage({
          ttsCharacters: job.usage.ttsCharacters,
          ttsCalls: job.usage.ttsCalls,
          ttsUsd: job.usage.ttsUsd,
        });
      }
    } else {
      const totalSeconds =
        job.targetDuration === 'auto' ? 60 : Number(job.targetDuration);
      applyPromptOnlyPacing(job.scenes, job.targetDuration, job.fps);
      job.audioPrepared = true;
      hooks.onLog(
        'audio',
        'success',
        tr(
          `وضع الإخراج البصري المباشر — بدون TTS، تم ضبط ${job.scenes.length} مشهداً على ${Math.round(
            totalSeconds * job.fps,
          )} إطاراً (${totalSeconds}s @ ${job.fps}fps).`,
          `Visual-only mode — no TTS; set ${job.scenes.length} scenes to ${Math.round(
            totalSeconds * job.fps,
          )} frames (${totalSeconds}s @ ${job.fps}fps).`,
        ),
      );
    }

    const plannedFrames = job.scenes.reduce(
      (total, scene) => total + sceneDurationInFrames(scene, job.fps),
      0,
    );
    hooks.onLog(
      'audio',
      'success',
      tr(
        `التوقيت النهائي: ${plannedFrames} إطاراً بمعدل ${job.fps}fps.`,
        `Final timing: ${plannedFrames} frames at ${job.fps}fps.`,
      ),
    );
    syncExportProject(job);
    resetActiveCompositionMetadata(job);
    hooks.onStep('audio', 'completed', 30);
    throwIfExportCancelled(job.id);

    // Step 2 — Real opencode headless scene coding.
    hooks.onStep('code', 'active', 34);
    const generatedSnapshot = job.tweakInstruction
      ? snapshotGeneratedSceneFiles()
      : null;
    if (job.tweakInstruction) {
      hooks.onLog(
        'code',
        'info',
        tr(
          'التعديل السريع: opencode سيعدل مشاهد src/generated الحالية دون إعادة توليدها.',
          'Quick tweak: opencode will edit the current src/generated scenes without regenerating them.',
        ),
      );
    } else {
      hooks.onLog(
        'code',
        'info',
        tr(
          'تشغيل opencode headless لكتابة مشاهد Remotion مخصصة في src/generated/.',
          'Running opencode headless to write bespoke Remotion scenes in src/generated/.',
        ),
      );
      const removed = cleanGeneratedTsxCache();
      if (removed.length > 0) {
        hooks.onLog(
          'code',
          'info',
          tr(
            `تنظيف ${removed.length} مكوّن مولّد سابق.`,
            `Cleaned ${removed.length} previously generated component(s).`,
          ),
        );
      }
    }
    const openCodePrompt = job.tweakInstruction
      ? buildOpenCodeTweakPrompt(job, job.tweakInstruction)
      : buildOpenCodeScenePrompt(job);
    let codeProgress = 34;
    const codeProgressTimer = setInterval(() => {
      if (isExportCancelled(job.id)) return;
      codeProgress = Math.min(
        68,
        codeProgress + Math.max(1, Math.round((68 - codeProgress) * 0.12)),
      );
      hooks.onStep('code', 'active', codeProgress);
    }, 1500);
    let openCodeFailure = '';
    try {
      await runOpenCodeExport(job, openCodePrompt, (level, message) =>
        hooks.onLog('code', level, message),
      );
    } catch (error) {
      clearInterval(codeProgressTimer);
      if (job.tweakInstruction && generatedSnapshot) {
        restoreGeneratedSceneFiles(generatedSnapshot);
      }
      if (isExportCancelled(job.id)) throw error;
      const message =
        error instanceof Error
          ? error.message
          : tr('فشل تشغيل opencode.', 'opencode failed to run.');
      openCodeFailure = message;
      hooks.onLog('code', 'error', message);
      if (job.tweakInstruction) throw error;
      hooks.onLog(
        'code',
        'warn',
        tr(
          'تعذر تشغيل opencode — سيتم بناء المشاهد عبر مولّد المشاهد الاحتياطي، وسيظهر تنبيه واضح إن استخدمنا القوالب الافتراضية.',
          'opencode could not run — switching to the scene-generation fallback. A clear warning will appear if built-in templates are used.',
        ),
      );
    } finally {
      clearInterval(codeProgressTimer);
    }
    throwIfExportCancelled(job.id);

    const preValidationSanitize = sanitizeGeneratedSceneFiles(
      listGeneratedSceneComponentNames(),
    );
    if (preValidationSanitize.changed.length > 0) {
      hooks.onLog(
        'code',
        'info',
        tr(
          `تم تطبيق الإصلاح التلقائي قبل التحقق على ${preValidationSanitize.changed.join(', ')}.`,
          `Applied deterministic pre-validation fixes to ${preValidationSanitize.changed.join(', ')}.`,
        ),
      );
    }

    const sanitizedSfxFiles = sanitizeGeneratedSfxFiles();
    if (sanitizedSfxFiles.length > 0) {
      hooks.onLog(
        'code',
        'info',
        tr(
          `تم تنظيف مؤثرات المشاهد لتبقى ناعمة ومتزامنة مع الحركة دون أي جرس أو نغمة نهاية (${sanitizedSfxFiles.length} ملف).`,
          `Sanitized scene SFX to stay event-synced and subtle with no ending bells or fanfares (${sanitizedSfxFiles.length} file(s)).`,
        ),
      );
    }

    if (job.tweakInstruction) {
      const targetIndexes = resolveTweakTargetIndexes(job);
      if (targetIndexes.length > 0 && generatedSnapshot) {
        const targetNames = targetIndexes
          .map((index) => expectedGeneratedNamesForJob(job)[index])
          .filter((name): name is string => Boolean(name));
        restoreGeneratedSceneFilesExcept(
          generatedSnapshot,
          new Set(targetNames),
        );
      }
      const sourceErrors = validateTweakSceneSources(
        job,
        targetIndexes.length > 0 ? targetIndexes : undefined,
      );
      if (sourceErrors.length > 0) {
        restoreGeneratedSceneFiles(generatedSnapshot!);
        throw new Error(
          tr(
            `فشل التحقق من ملفات التعديل السريع وتم استرجاع النسخة السابقة: ${sourceErrors.join(' | ')}`,
            `Quick-tweak source validation failed and the previous version was restored: ${sourceErrors.join(' | ')}`,
          ),
        );
      }
      const validation = await validateGeneratedScenes();
      if (!validation.ok) {
        restoreGeneratedSceneFiles(generatedSnapshot!);
        throw new Error(
          tr(
            `فشل التحقق من TypeScript للتعديل السريع وتم استرجاع النسخة السابقة: ${validation.errors}`,
            `Quick-tweak TypeScript validation failed and the previous version was restored: ${validation.errors}`,
          ),
        );
      }
      attachGeneratedComponents(job, true);
      if (targetIndexes.length > 0) {
        const targetComponentNames = expectedGeneratedNamesForJob(job);
        const changedTargetIndexes = targetIndexes.filter((index) => {
          const componentName = targetComponentNames[index];
          if (!componentName) return false;
          const before = generatedSnapshot?.get(`${componentName}.tsx`);
          const after = readGeneratedComponentSource(componentName);
          return Boolean(after && after !== before && !after.includes('ZOEDIT_FALLBACK'));
        });
        const targetSceneNumbers = changedTargetIndexes.map((index) => index + 1);
        const targetSet = new Set(targetSceneNumbers);
        const previousFallbacks = normalizeFallbackSceneNumbers(
          job.fallbackScenes,
          job.scenes.length,
        );
        const remainingFallbacks = previousFallbacks.filter(
          (sceneNumber) => !targetSet.has(sceneNumber),
        );
        if (remainingFallbacks.length !== previousFallbacks.length) {
          job.fallbackScenes = remainingFallbacks;
          hooks.onEvent('fallback', {
            used: job.fallbackScenes.length > 0,
            reason: job.fallbackScenes.length > 0 ? job.fallbackReason || null : null,
            sceneNumbers: job.fallbackScenes,
            clearedScenes: targetSceneNumbers.filter((sceneNumber) =>
              previousFallbacks.includes(sceneNumber),
            ),
          });
          hooks.onLog(
            'code',
            'success',
            tr(
              `تم اجتياز التحقق للمشاهد ${targetSceneNumbers.join(', ')} — أُزيل تنبيه القالب الاحتياطي من الخط الزمني.`,
              `Scenes ${targetSceneNumbers.join(', ')} passed validation cleanly — their fallback warnings were removed from the timeline.`,
            ),
          );
        }
      }
    } else {
      const fallbackAttempts = buildChatAttempts(
        studioSettings.aiProvider,
        studioSettings.aiModel,
        exportKeys,
      );
      const finalizeResult = await finalizeGeneratedSceneSet(job, {
        attempts: fallbackAttempts,
        keys: exportKeys,
        onLog: (level, message) => hooks.onLog('code', level, message),
        initialFailure: openCodeFailure || undefined,
      });
      if (finalizeResult.aiScenes.length > 0) {
        hooks.onLog(
          'code',
          'success',
          tr(
            `تم إنقاذ ${finalizeResult.aiScenes.length} مشهداً عبر مولّد الذكاء الاصطناعي الاحتياطي (${finalizeResult.aiScenes.join(', ')}).`,
            `Recovered ${finalizeResult.aiScenes.length} scene(s) with the AI scene-generation fallback (${finalizeResult.aiScenes.join(', ')}).`,
          ),
        );
      }
      if (finalizeResult.fallbackUsed) {
        job.fallbackUsed = true;
        job.fallbackReason =
          finalizeResult.fallbackReason ||
          tr(
            'تعذر توليد مشاهد مخصصة، فتم استخدام القوالب الافتراضية.',
            'Bespoke scene generation failed, so the built-in templates were used.',
          );
        const newFallbackScenes = fallbackSceneNumbersForNames(
          job,
          finalizeResult.templateScenes,
        );
        job.fallbackScenes = mergeFallbackSceneNumbers(
          job.fallbackScenes,
          newFallbackScenes,
        );
        hooks.onEvent('fallback', {
          used: true,
          reason: job.fallbackReason,
          templateScenes: finalizeResult.templateScenes,
          sceneNumbers: job.fallbackScenes,
          newSceneNumbers: newFallbackScenes,
        });
        hooks.onLog(
          'code',
          'warn',
          tr(
            `تنبيه: تم التحويل إلى القوالب الافتراضية — ${job.fallbackReason}`,
            `Warning: fell back to built-in templates — ${job.fallbackReason}`,
          ),
        );
      }

      const assetResult = ensureUserAssetsRendered(job);
      if (assetResult.injected.length > 0) {
        hooks.onLog(
          'code',
          'success',
          tr(
            `تم ضمان ظهور كل أصول المستخدم في المشاهد: ${assetResult.injected
              .map((asset) => asset.originalName || asset.filename)
              .join(', ')}.`,
            `Guaranteed every uploaded asset is rendered on screen: ${assetResult.injected
              .map((asset) => asset.originalName || asset.filename)
              .join(', ')}.`,
          ),
        );
      }
      if (assetResult.stillMissing.length > 0) {
        hooks.onLog(
          'code',
          'warn',
          tr(
            `تعذر إدراج بعض الأصول المرفوعة: ${assetResult.stillMissing
              .map((asset) => asset.originalName || asset.filename)
              .join(', ')}.`,
            `Could not place some uploaded assets: ${assetResult.stillMissing
              .map((asset) => asset.originalName || asset.filename)
              .join(', ')}.`,
          ),
        );
      }

      let validation = await validateGeneratedScenes();
      if (!validation.ok) {
        console.log(
          `[export] generated scenes failed TypeScript validation:\n${validation.errors}`,
        );
        hooks.onLog(
          'code',
          'warn',
          tr(
            `مشاهد opencode لم تجتز TypeScript — سيتم إصلاح المشاهد المتأثرة فقط. ${validation.errors}`,
            `Generated scenes failed TypeScript — repairing only the affected scenes. ${validation.errors}`,
          ),
        );
        const repairResult = await repairFailingGeneratedScenes(
          job,
          validation.errors,
          {
            attempts: fallbackAttempts,
            keys: exportKeys,
            onLog: (level, message) => hooks.onLog('code', level, message),
          },
        );
        let changedNames = repairResult.changedNames;
        if (
          changedNames.length === 0 &&
          /src[\\/]generated[\\/]index\.ts/.test(validation.errors)
        ) {
          syncGeneratedRegistry();
          changedNames = ['index.ts'];
        }
        if (changedNames.length > 0) {
          validation = await validateGeneratedScenes();
        }
        if (!validation.ok) {
          console.log(
            `[export] generated scenes still failed after targeted repair:\n${validation.errors}`,
          );
          throw new Error(
            tr(
              `تعذر التحقق من مشاهد Remotion المولّدة بعد إصلاح المشاهد المتأثرة فقط: ${validation.errors}`,
              `Could not validate the generated Remotion scenes after repairing only the affected scenes: ${validation.errors}`,
            ),
          );
        }
        const healedSceneNames = repairResult.healedNames.filter(
          (name) => name !== 'index.ts',
        );
        if (healedSceneNames.length > 0) {
          hooks.onLog(
            'code',
            'success',
            tr(
              `تم إصلاح المشاهد ${healedSceneNames.join(', ')} تلقائياً بعد محاولة إصلاح واحدة موجهة.`,
              `Self-healed scenes ${healedSceneNames.join(', ')} with one targeted retry.`,
            ),
          );
        }
        const fallbackSceneNames = repairResult.fallbackNames.filter(
          (name) => name !== 'index.ts',
        );
        if (fallbackSceneNames.length > 0) {
          job.fallbackUsed = true;
          job.fallbackReason =
            job.fallbackReason ||
            tr(
              `تم إصلاح المشاهد المتأثرة (${fallbackSceneNames.join(', ')}) بقوالب بديلة بعد فشل محاولة الإصلاح التلقائي.`,
              `Repaired the affected scenes (${fallbackSceneNames.join(', ')}) with fallback templates after the self-heal retry also failed.`,
            );
          const newFallbackScenes = fallbackSceneNumbersForNames(
            job,
            fallbackSceneNames,
          );
          job.fallbackScenes = mergeFallbackSceneNumbers(
            job.fallbackScenes,
            newFallbackScenes,
          );
          hooks.onEvent('fallback', {
            used: true,
            reason: job.fallbackReason,
            templateScenes: fallbackSceneNames,
            sceneNumbers: job.fallbackScenes,
            newSceneNumbers: newFallbackScenes,
          });
          hooks.onLog(
            'code',
            'warn',
            tr(
              `تنبيه: تم إصلاح المشاهد ${fallbackSceneNames.join(', ')} بقوالب بديلة — ${validation.errors}`,
              `Warning: repaired scenes ${fallbackSceneNames.join(', ')} with fallback templates — ${validation.errors}`,
            ),
          );
        }
        const repairedAssets = ensureUserAssetsRendered(job);
        if (repairedAssets.injected.length > 0) {
          hooks.onLog(
            'code',
            'success',
            tr(
              `أعيد إدراج أصول المستخدم بعد الإصلاح: ${repairedAssets.injected
                .map((asset) => asset.originalName || asset.filename)
                .join(', ')}.`,
              `Reinserted uploaded assets after repair: ${repairedAssets.injected
                .map((asset) => asset.originalName || asset.filename)
                .join(', ')}.`,
            ),
          );
        }
        if (repairedAssets.injected.length > 0) {
          const postAssetValidation = await validateGeneratedScenes();
          if (!postAssetValidation.ok) {
            throw new Error(
              tr(
                `تعذر التحقق من مشاهد أصول المستخدم بعد الإصلاح: ${postAssetValidation.errors}`,
                `Could not validate the user-asset scenes after repair: ${postAssetValidation.errors}`,
              ),
            );
          }
        }
        hooks.onLog(
          'code',
          healedSceneNames.length > 0 && fallbackSceneNames.length === 0
            ? 'success'
            : 'warn',
          tr(
            `تمت معالجة المشاهد المتأثرة فقط (${changedNames.join(', ')}): إصلاح تلقائي ${healedSceneNames.length} وقالب احتياطي ${fallbackSceneNames.length}.`,
            `Handled only the affected scenes (${changedNames.join(', ')}): ${healedSceneNames.length} self-healed, ${fallbackSceneNames.length} fallback.`,
          ),
        );
      }
      attachGeneratedComponents(job);
    }
    syncExportProject(job);
    const videoData = buildParentVideoData(job, job.masterPrompt);
    job.videoData = videoData;
    writeJsonFile(DATA_FILE, videoData);

    let generatedChars = 0;
    for (const scene of job.scenes) {
      if (!scene.generatedComponent) continue;
      try {
        generatedChars += fs.statSync(
          path.join(GENERATED_DIR, `${scene.generatedComponent}.tsx`),
        ).size;
      } catch {
        // ignore
      }
    }
    const inputTokens = Math.max(1, Math.round(openCodePrompt.length / 4));
    const outputTokens = Math.max(1, Math.round(generatedChars / 4));
    recordUsage({
      aiInputTokens: inputTokens,
      aiOutputTokens: outputTokens,
      aiCalls: 1,
      aiUsd: estimateAiUsd(studioSettings.aiModel, inputTokens, outputTokens),
      aiModel: studioSettings.aiModel,
    });
    hooks.onLog(
      'code',
      'success',
      job.tweakInstruction
        ? tr(
            `تم تطبيق التعديل السريع على ${job.scenes.length} مشهداً مع الحفاظ على الصوت الحالي.`,
            `Applied the quick tweak across ${job.scenes.length} scenes while preserving current audio.`,
          )
        : tr(
            `opencode كتب ${job.scenes.length} مشهداً مخصصاً وأُضيفت إلى سجل src/generated.`,
            `opencode wrote ${job.scenes.length} bespoke scenes and registered them in src/generated.`,
          ),
    );
    hooks.onStep('code', 'completed', 70);
    throwIfExportCancelled(job.id);

    // Step 3 — Render final MP4 and register it.
    hooks.onStep('render', 'active', 74);
    const renderVideoData = buildParentVideoData(job, job.masterPrompt);
    job.videoData = renderVideoData;
    writeJsonFile(DATA_FILE, renderVideoData);
    const renderFrames = job.scenes.reduce(
      (total, scene) => total + sceneDurationInFrames(scene, job.fps),
      0,
    );
    recordUsage({
      renderedFrames: renderFrames,
      renderJobs: 1,
      renderUsd: 0,
    });
    hooks.onLog(
      'render',
      'info',
      tr(
        `بدء تصيير MainComposition (${job.aspectRatio} @ ${job.fps}fps).`,
        `Starting MainComposition render (${job.aspectRatio} @ ${job.fps}fps).`,
      ),
    );

    const result = await renderJobWithSceneCache(
      job,
      renderVideoData,
      (progress) => {
        hooks.onStep('render', 'active', Math.min(99, 74 + Math.round(progress * 0.25)));
      },
      (level, message) => hooks.onLog('render', level, message),
      (remainingSec) => hooks.onEvent('time', { remainingSec, updatedAt: Date.now() }),
    );

    job.status = 'completed';
    job.outputPath = result.outputPath;
    job.outputFile = result.outputFile;
    try {
      job.outputSize = fs.statSync(result.outputPath).size;
    } catch {
      job.outputSize = undefined;
    }
    registerMediaTitle(job.outputName, job.title || job.masterPrompt || job.id, job.id);
    syncExportProject(job);
    saveRenderProjectSnapshot(job);
    hooks.onStep('render', 'completed', 100);
    hooks.onLog(
      'render',
      'success',
      tr(
        `اكتمل التصدير: ${result.outputFile}`,
        `Export complete: ${result.outputFile}`,
      ),
    );
    hooks.onComplete();
  } catch (error) {
    if (isExportCancelled(job.id)) {
      job.status = 'cancelled';
      job.error = tr(
        'تم إيقاف عملية التصدير بواسطة المستخدم.',
        'Export was cancelled by the user.',
      );
      hooks.onEvent('cancelled', { jobId: job.id, message: job.error });
    } else {
      job.status = 'error';
      job.error =
        error instanceof Error
          ? error.message
          : tr('فشلت عملية التصدير.', 'Export failed.');
      hooks.onEvent('error', { message: job.error });
    }
  } finally {
    exportStreamEmitters.delete(job.id);
    releaseExportLock(job.id);
  }
}

interface RenderPipelineHooks {
  onStep: (event: {
    step: 'script' | 'voices' | 'sync' | 'render';
    status: 'pending' | 'active' | 'completed' | 'error';
    progress: number;
  }) => void;
  onLog: (
    step: 'script' | 'voices' | 'sync' | 'render',
    level: 'info' | 'success' | 'warn' | 'error',
    message: string,
  ) => void;
  onEvent: (eventName: string, payload: Record<string, unknown>) => void;
  onComplete: () => void;
}

async function runRenderJobPipeline(job: RenderJob, hooks: RenderPipelineHooks): Promise<void> {
  const tr = (ar: string, en: string) => uiText(job, ar, en);
  const buildTimings = () => {
    let cursorFrame = 0;
    return job.scenes.map((scene, index) => {
      const frames = sceneDurationInFrames(scene, job.fps);
      const startFrame = cursorFrame;
      cursorFrame += frames;
      return { index: index + 1, id: scene.id, startFrame, durationInFrames: frames };
    });
  };
  let timings = buildTimings();
  let totalDurationSec = job.scenes.reduce((acc, s) => acc + s.durationSec, 0);
  let totalFrames = Math.round(totalDurationSec * job.fps);

  const refreshTimings = () => {
    timings = buildTimings();
    totalDurationSec = job.scenes.reduce((acc, s) => acc + s.durationSec, 0);
    totalFrames = timings.reduce((total, timing) => total + timing.durationInFrames, 0);
  };

  hooks.onStep({ step: 'script', status: 'active', progress: 10 });
  hooks.onLog(
    'script',
    'info',
    tr(
      `تجهيز ${job.scenes.length} مشاهد في src/data.json بنمط ${job.visualStyle}`,
      `Preparing ${job.scenes.length} scenes in src/data.json using ${job.visualStyle} style`,
    ),
  );
  let videoData = buildParentVideoData(job);
  job.videoData = videoData;
  writeJsonFile(DATA_FILE, videoData);
  hooks.onStep({ step: 'script', status: 'completed', progress: 25 });
  hooks.onLog(
    'script',
    'success',
    tr(
      'تمت مزامنة السكربت مع src/data.json في مشروع Remotion.',
      'Script synced with src/data.json in the Remotion project.',
    ),
  );

  hooks.onStep({ step: 'voices', status: 'active', progress: 35 });
  if (job.voiceoverEnabled) {
    hooks.onLog(
      'voices',
      'info',
      tr(
        `المسار الصوتي ${job.modelId} جاهز للصوت ${job.voiceId.slice(0, 8)} عبر public/audio.`,
        `Voice track (${job.voiceProvider}) is ready for voice ${job.voiceId.slice(0, 12)} via public/audio.`,
      ),
    );
  } else {
    hooks.onLog(
      'voices',
      'warn',
      tr(
        'التعليق الصوتي معطّل — سيتم التصيير بدون تعليق صوتي.',
        'Voiceover is disabled — rendering without voiceover.',
      ),
    );
  }
  const audioCount = job.audioPrepared
    ? job.scenes.filter((scene) => Boolean(scene.audioSrc)).length
    : await prepareSceneAudio(job, (level, message) =>
        hooks.onLog('voices', level, message),
      );
  if (job.audioPrepared) {
    hooks.onLog(
      'voices',
      'success',
      tr(
        `تم تجهيز ${audioCount} ملف صوتي عبر ElevenLabs قبل بدء التصيير مع قياس المدد الفعلية.`,
        `Prepared ${audioCount} voiceover audio file(s) before rendering with measured real durations.`,
      ),
    );
  }
  videoData = buildParentVideoData(job);
  job.videoData = videoData;
  writeJsonFile(DATA_FILE, videoData);
  refreshTimings();
  hooks.onStep({ step: 'voices', status: 'completed', progress: 50 });
  hooks.onLog(
    'voices',
    'success',
    tr(
      `تم تجهيز ${audioCount} ملف صوتي في public/audio وربطها بـ src/data.json.`,
      `Prepared ${audioCount} audio file(s) in public/audio and linked them to src/data.json.`,
    ),
  );

  hooks.onStep({ step: 'sync', status: 'active', progress: 60 });
  hooks.onLog(
    'sync',
    'info',
    tr(
      `الجدول الزمني: ${totalFrames} إطاراً بمعدل ${job.fps}fps (${totalDurationSec.toFixed(1)} ثانية).`,
      `Timeline: ${totalFrames} frames at ${job.fps}fps (${totalDurationSec.toFixed(1)} seconds).`,
    ),
  );
  hooks.onLog(
    'sync',
    job.sfxEnabled ? 'success' : 'warn',
    job.sfxEnabled
      ? tr(
          `المؤثرات الصوتية مفعّلة بمستوى ${Math.round(job.sfxVolume * 100)}% باستخدام public/sfx.`,
          `SFX are enabled at ${Math.round(job.sfxVolume * 100)}% using public/sfx.`,
        )
      : tr(
          'المؤثرات الصوتية معطّلة لهذا التصيير.',
          'SFX are disabled for this render.',
        ),
  );
  hooks.onStep({ step: 'sync', status: 'completed', progress: 75 });
  hooks.onLog(
    'sync',
    'success',
    tr(
      `اكتملت مزامنة ${timings.length} مشاهد مع MainComposition.`,
      `Synced ${timings.length} scenes with MainComposition.`,
    ),
  );

  hooks.onStep({ step: 'render', status: 'active', progress: 82 });
  hooks.onLog(
    'render',
    'info',
    tr(
      `بدء remotion render MainComposition (${job.aspectRatio} @ ${job.fps}fps, concurrency=2)...`,
      `Starting remotion render MainComposition (${job.aspectRatio} @ ${job.fps}fps, concurrency=2)...`,
    ),
  );

  try {
    const result = await renderJobWithSceneCache(
      job,
      videoData,
      (progress) => {
        hooks.onStep({
          step: 'render',
          status: 'active',
          progress: Math.min(99, 82 + Math.round(progress * 0.17)),
        });
      },
      (level, message) => hooks.onLog('render', level, message),
      (remainingSec) =>
        hooks.onEvent('time', {
          remainingSec,
          updatedAt: Date.now(),
        }),
    );

    job.status = 'completed';
    job.outputPath = result.outputPath;
    job.outputFile = result.outputFile;
    try {
      job.outputSize = fs.statSync(result.outputPath).size;
    } catch {
      job.outputSize = undefined;
    }
    registerMediaTitle(job.outputName, job.title || job.id, job.id);

    hooks.onStep({ step: 'render', status: 'completed', progress: 100 });
    hooks.onLog(
      'render',
      'success',
      tr(
        `اكتمل تصيير MainComposition إلى ${result.outputFile}.`,
        `MainComposition render complete: ${result.outputFile}.`,
      ),
    );
    hooks.onComplete();
  } catch (error) {
    job.status = 'error';
    job.error =
      error instanceof Error
        ? error.message
        : tr('فشل تصيير Remotion.', 'Remotion render failed.');
    hooks.onStep({ step: 'render', status: 'error', progress: 100 });
    hooks.onLog('render', 'error', job.error);
    hooks.onEvent('error', { message: job.error });
  }
}

const API_CANCELLED_REASON = 'Job was cancelled.';

function cancelJobExecution(jobId: string, reason: string): boolean {
  const job = renderJobs.get(jobId);
  const holdsExportLock = activeExportLock?.jobId === jobId;
  if (!job && !holdsExportLock) return false;

  cancelledExportJobs.add(jobId);
  killAllExportProcesses();

  if (job && job.status !== 'completed') {
    job.status = 'cancelled';
    job.error = reason;
  }

  const emit = exportStreamEmitters.get(jobId);
  if (emit) {
    emit('cancelled', { jobId, message: reason });
  }

  releaseExportLock(jobId);
  return true;
}

async function executeStudioJob(
  type: ApiJobType,
  body: Record<string, unknown>,
  hooks: StudioJobHooks,
): Promise<StudioJobResult> {
  const cancelledResult = (error?: string | null): StudioJobResult => ({
    status: 'cancelled',
    error: error || API_CANCELLED_REASON,
    title: null,
    output: null,
  });
  const failedResult = (error: string, title: string | null = null): StudioJobResult => ({
    status: 'failed',
    error,
    title,
    output: null,
  });

  // Respect the single-slot render lock shared with the dashboard export/render routes.
  while (exportLockIsActive()) {
    if (hooks.isCancelled()) return cancelledResult();
    await delay(1500);
  }
  if (hooks.isCancelled()) return cancelledResult();

  let job: RenderJob;
  let topic = '';
  if (type === 'render') {
    const built = buildRenderJob(body as RenderJobBody, resolveApiKeys());
    if (!built.ok) return failedResult(built.error);
    job = built.job;
    topic = built.topic;
  } else {
    const built = buildExportJob(body as ExportJobBody, resolveApiKeys());
    if (!built.ok) return failedResult(built.error);
    job = built.job;
    topic = built.topic;
  }

  if (!acquireExportLock(job.id)) {
    return failedResult('Another export started while this job was waiting. Submit the job again.');
  }
  hooks.onRenderJobCreated(job.id);
  renderJobs.set(job.id, job);

  if (hooks.isCancelled()) {
    releaseExportLock(job.id);
    return cancelledResult();
  }

  try {
    if (type === 'render') {
      await prepareRenderJobForRender(job, topic, (level, message) =>
        hooks.onLog('voices', level, message),
      );
      await runRenderJobPipeline(job, {
        onStep: (event) => hooks.onStep(event.step, event.status, event.progress),
        onLog: (step, level, message) => hooks.onLog(step, level, message),
        onEvent: hooks.onEvent,
        onComplete: hooks.onComplete,
      });
    } else {
      job.status = 'rendering';
      await runExportJobPipeline(job, {
        keys: resolveApiKeys(),
        onStep: hooks.onStep,
        onLog: hooks.onLog,
        onEvent: hooks.onEvent,
        onComplete: hooks.onComplete,
      });
    }
  } catch (error) {
    job.status = 'error';
    job.error = summarizeFailure(error, 'Video job failed.');
  } finally {
    releaseExportLock(job.id);
  }

  if (job.status === 'completed') {
    const outputPath = job.outputPath || renderOutputPath(job);
    const file = job.outputFile || path.relative(PROJECT_ROOT, outputPath);
    return {
      status: 'completed',
      error: null,
      title: job.title || null,
      output: {
        file,
        name: job.outputName || path.basename(outputPath),
        sizeBytes: job.outputSize ?? null,
      },
    };
  }
  if (job.status === 'cancelled' || hooks.isCancelled()) {
    return { ...cancelledResult(job.error), title: job.title || null };
  }
  return failedResult(job.error || 'Video job failed.', job.title || null);
}

function listStudioProjects(): StudioProjectsPayload {
  const project = readProjectState();
  const videos = listMediaFiles(OUT_DIR, 'video', '/api/media/video');
  return {
    current: project
      ? {
          topic: project.topic,
          sceneCount: project.scenes.length,
          aspectRatio: project.aspectRatio,
          fps: project.fps,
          updatedAt: project.updatedAt,
          voiceoverEnabled: project.voiceoverEnabled,
          scenes: project.scenes.slice(0, 40).map((scene, index) => ({
            index: index + 1,
            id: scene.id,
            title: scene.title,
            durationSec: scene.durationSec,
            generatedComponent: scene.generatedComponent ?? null,
          })),
        }
      : null,
    renders: videos.slice(0, 100).map((video) => ({
      name: video.name,
      title: video.title ?? null,
      sizeBytes: video.size,
      modifiedAt: video.modified,
      url: video.url,
      hasProjectState: Boolean(video.hasState),
      ...(video.downloadName ? { downloadName: video.downloadName } : {}),
    })),
  };
}

function listStudioAssets(): StudioAssetsPayload {
  let sfxFiles: string[] = [];
  try {
    sfxFiles = fs
      .readdirSync(SFX_DIR, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /[.](wav|mp3|ogg|m4a)$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch {
    sfxFiles = [];
  }

  let audioFiles: string[] = [];
  try {
    audioFiles = listMediaFiles(AUDIO_DIR, 'audio', '/audio').map((file) => file.name);
  } catch {
    audioFiles = [];
  }

  let userAssets: StudioAssetsPayload['userAssets'] = [];
  try {
    userAssets = listUserAssets().map((asset) => ({
      id: asset.id,
      filename: asset.filename,
      originalName: asset.originalName,
      mimeType: asset.mimeType,
      size: asset.size,
      role: asset.role,
      note: asset.note,
      url: asset.url,
      createdAt: asset.createdAt,
    }));
  } catch {
    userAssets = [];
  }

  let mapDatasets: StudioAssetsPayload['mapDatasets'] = [];
  try {
    mapDatasets = listMapDatasets()
      .slice(0, 48)
      .map((dataset) => ({
        id: dataset.id,
        filename: dataset.filename,
        format: dataset.format,
        featureCount: dataset.featureCount,
      }));
  } catch {
    mapDatasets = [];
  }

  let icons: StudioAssetsPayload['icons'] = { libraries: [], sceneImportableCount: 0 };
  try {
    const inventory = getLibraryInventory();
    icons = {
      libraries: inventory.sceneLibraries
        .filter((library) => library.category === 'icons')
        .map((library) => ({
          name: library.name,
          version: library.version,
          description: library.description ?? '',
        })),
      sceneImportableCount: inventory.sceneLibraries.length,
    };
  } catch {
    icons = { libraries: [], sceneImportableCount: 0 };
  }

  return {
    userAssets,
    sfx: { catalog: Array.from(SFX_CATALOG_IDS), files: sfxFiles },
    audio: { count: audioFiles.length, files: audioFiles.slice(0, 100) },
    icons,
    mapDatasets,
  };
}

const studioCore: StudioCore = {
  validateJobRequest(type, body) {
    if (type === 'generate') {
      const built = buildExportJob(body as ExportJobBody, resolveApiKeys());
      return built.ok ? { ok: true } : { ok: false, status: built.status, error: built.error };
    }
    const built = buildRenderJob(body as RenderJobBody, resolveApiKeys());
    return built.ok ? { ok: true } : { ok: false, status: built.status, error: built.error };
  },
  expandCurrentProject(body) {
    const project = readProjectState();
    if (!project || project.scenes.length === 0) return null;
    const rest: Record<string, unknown> = { ...body };
    delete rest.project;
    const defaults: Record<string, unknown> = {
      visualStyle: project.visualStyle,
      aspectRatio: project.aspectRatio,
      fps: project.fps,
      voiceoverEnabled: project.voiceoverEnabled,
      cleanBrollMode: project.cleanBrollMode,
      respectSafeZone: project.respectSafeZone,
      voiceProvider: project.voiceProvider,
      voiceId: project.voiceId,
      modelId: project.voiceModelId,
      stability: project.voiceStability,
      similarityBoost: project.voiceSimilarityBoost,
      style: project.voiceStyle,
      speakerBoost: project.voiceSpeakerBoost,
      speed: project.voiceSpeed,
      sfxEnabled: project.sfxEnabled,
      sfxVolume: project.sfxVolume,
      sfxMode: project.sfxMode,
      backgroundPreset: project.backgroundPreset,
      brandKit: project.brandKit,
      scriptLanguage: project.scriptLanguage,
      scriptDepth: project.scriptDepth,
      creativeCodeMode: project.creativeCodeMode,
      scriptPacing: project.scriptPacing,
      captionStyle: project.captionAnimationStyle,
      captionColors: project.captionColors,
      captionBottomOffset: project.captionBottomOffset,
      captionSize: project.captionSize,
      wordsPerScreen: project.wordsPerScreen,
      captionsEnabled: project.captionsEnabled,
      userAssets: project.userAssets,
      topic: project.topic,
    };
    return { ...defaults, ...rest, scenes: project.scenes };
  },
  executeJob: executeStudioJob,
  cancelJobExecution,
  listProjects: listStudioProjects,
  listAssets: listStudioAssets,
};

async function startServer() {
  process.once('SIGHUP', () => shutdownDashboard(129));
  process.once('SIGINT', () => shutdownDashboard(130));
  process.once('SIGTERM', () => shutdownDashboard(143));

  const launcherPid = Number(process.env.ZOEDIT_LAUNCHER_PID);
  if (Number.isInteger(launcherPid) && launcherPid > 1) {
    const launcherWatchdog = setInterval(() => {
      if (isPidRunning(launcherPid)) return;
      console.warn('[lifecycle] launcher process exited; stopping dashboard and Remotion Studio.');
      shutdownDashboard(0);
    }, 2000);
    launcherWatchdog.unref();
  }

  rehydrateStudioSettingsFromSources();
  ensurePrivateStateDir();
  const persistedUiPreferences = readUiPreferences();
  if (persistedUiPreferences) {
    try {
      saveUiPreferences(
        persistedUiPreferences.values,
        persistedUiPreferences.updatedAt,
        true,
      );
    } catch {
      // A read-only state directory must not block startup.
    }
  }
  for (const stateFile of [SETTINGS_FILE, CURRENT_PROJECT_FILE, UI_PREFERENCES_FILE, USAGE_FILE]) {
    if (fs.existsSync(stateFile)) restrictPrivateFile(stateFile);
  }
  if (!fs.existsSync(CURRENT_PROJECT_FILE)) {
    const existingData = readParentData();
    if (existingData) {
      const seededProject = projectFromVideoData(existingData);
      if (seededProject) {
        try {
          saveProjectState(seededProject);
        } catch {
          // Seeding current-project.json is best-effort.
        }
      }
    }
  }
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.mkdirSync(SFX_DIR, { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  ensureUserAssetsDir();
  ensureMapDatasetsDir();
  syncGeneratedRegistry();

  const app = express();
  app.disable('x-powered-by');

  app.use((req: Request, res: Response, next: NextFunction) => {
    const apiSurface = isApiSurfacePath(req.path);
    const host = (req.headers.host || '').trim().toLowerCase();
    if (!apiSurface && !ALLOWED_HOSTS.has(host)) {
      res.status(403).type('text/plain').send('Forbidden');
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    );
    if (
      req.path.startsWith('/api/settings') ||
      req.path.startsWith('/api/live-balances') ||
      req.path.startsWith('/api/usage') ||
      req.path.startsWith('/api/project') ||
      apiSurface
    ) {
      res.setHeader('Cache-Control', 'no-store');
    }

    if (apiSurface) {
      // Machine clients (REST API / MCP) authenticate with a bearer token instead
      // of browser origin checks, so they work behind Nginx/Cloudflare or locally.
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
      res.setHeader('Vary', 'Origin');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Accept, x-api-key, mcp-session-id, mcp-protocol-version, last-event-id',
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    if (STATE_CHANGING_METHODS.has(req.method)) {
      const source = req.headers.origin || req.headers.referer;
      let requestOrigin = '';
      if (typeof source === 'string') {
        try {
          requestOrigin = new URL(source).origin;
        } catch {
          requestOrigin = '';
        }
      }
      if (!ALLOWED_STATE_ORIGINS.has(requestOrigin)) {
        res.status(403).type('text/plain').send('Forbidden');
        return;
      }
    }

    const origin = req.headers.origin;
    if (origin && ALLOWED_LOCAL_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-zoedit-session, x-zoedit-ui-lang');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.all(
    [STUDIO_PROXY_PREFIX, `${STUDIO_PROXY_PREFIX}/*`],
    handleStudioProxy,
  );

  app.use(express.json({ limit: '2mb' }));

  app.use('/audio', express.static(AUDIO_DIR, { fallthrough: false }));
  app.use('/sfx', express.static(SFX_DIR, { fallthrough: false }));
  app.use(
    '/user-assets',
    express.static(USER_ASSETS_DIR, {
      fallthrough: false,
      maxAge: '1h',
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:");
      },
    }),
  );

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      app: 'zoedit-studio',
      host: HOST,
      port: PORT,
      service: 'Zoedit Studio API',
      projectRoot: PROJECT_ROOT,
      dataFile: path.relative(PROJECT_ROOT, DATA_FILE),
      audioDir: path.relative(PROJECT_ROOT, AUDIO_DIR),
      sfxDir: path.relative(PROJECT_ROOT, SFX_DIR),
      mapDatasetsDir: path.relative(PROJECT_ROOT, MAP_DATASETS_DIR),
      sfxCatalog: Array.from(SFX_CATALOG_IDS),
    });
  });

  app.get('/api/data', (_req: Request, res: Response) => {
    const data = readParentData();
    if (!data) {
      res.status(500).json({ error: 'تعذر قراءة src/data.json من مشروع Remotion.' });
      return;
    }
    res.json(data);
  });

  app.put('/api/data', (req: Request, res: Response) => {
    const body = (req.body || {}) as { data?: unknown; scenes?: unknown };
    const nextData = body.data && typeof body.data === 'object' ? body.data : body;
    if (!nextData || typeof nextData !== 'object' || !Array.isArray((nextData as { scenes?: unknown }).scenes)) {
      res.status(400).json({ error: 'بنية data.json غير صالحة: يجب وجود مصفوفة scenes.' });
      return;
    }
    writeJsonFile(DATA_FILE, nextData);
    res.json({ ok: true, file: path.relative(PROJECT_ROOT, DATA_FILE), data: nextData });
  });

  app.post('/api/data', (req: Request, res: Response) => {
    const body = (req.body || {}) as { data?: unknown; scenes?: unknown };
    const nextData = body.data && typeof body.data === 'object' ? body.data : body;
    if (!nextData || typeof nextData !== 'object' || !Array.isArray((nextData as { scenes?: unknown }).scenes)) {
      res.status(400).json({ error: 'بنية data.json غير صالحة: يجب وجود مصفوفة scenes.' });
      return;
    }
    writeJsonFile(DATA_FILE, nextData);
    res.json({ ok: true, file: path.relative(PROJECT_ROOT, DATA_FILE), data: nextData });
  });

  app.get('/api/audio', (_req: Request, res: Response) => {
    try {
      const files = fs
        .readdirSync(AUDIO_DIR, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name);
      res.json({ dir: path.relative(PROJECT_ROOT, AUDIO_DIR), files });
    } catch {
      res.json({ dir: path.relative(PROJECT_ROOT, AUDIO_DIR), files: [] });
    }
  });

  app.get('/api/sfx', (_req: Request, res: Response) => {
    try {
      const files = fs
        .readdirSync(SFX_DIR, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name);
      res.json({ dir: path.relative(PROJECT_ROOT, SFX_DIR), files, catalog: Array.from(SFX_CATALOG_IDS) });
    } catch {
      res.json({ dir: path.relative(PROJECT_ROOT, SFX_DIR), files: [], catalog: Array.from(SFX_CATALOG_IDS) });
    }
  });

  app.get('/api/ui-preferences', (_req: Request, res: Response) => {
    const preferences = readUiPreferences();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      exists: Boolean(preferences),
      preferences,
    });
  });

  const handleSaveUiPreferences = (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      values?: unknown;
      updatedAt?: unknown;
      replace?: unknown;
    };
    const values = sanitizeUiPreferenceValues(body.values);
    const updatedAt = Number(body.updatedAt);
    const store = saveUiPreferences(values, updatedAt, body.replace === true);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      preferences: store,
    });
  };

  app.put('/api/ui-preferences', handleSaveUiPreferences);
  app.post('/api/ui-preferences', handleSaveUiPreferences);

  app.delete('/api/ui-preferences', (_req: Request, res: Response) => {
    try {
      fs.rmSync(UI_PREFERENCES_FILE, { force: true });
    } catch {
      // Reset is best-effort if the state directory is read-only.
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.get('/api/settings', (req: Request, res: Response) => {
    const { sessionId } = getOrCreateSessionId(req);
    res.json(buildSettingsResponse(req, sessionId));
  });

  app.get('/api/settings/status', (req: Request, res: Response) => {
    const { sessionId } = getOrCreateSessionId(req);
    res.json(buildSettingsResponse(req, sessionId));
  });

  app.get('/api/usage', (_req: Request, res: Response) => {
    res.json(buildUsageResponse());
  });

  app.post('/api/usage/reset', (req: Request, res: Response) => {
    const body = (req.body || {}) as { scope?: unknown };
    const scope = body.scope === 'project' ? 'project' : 'all';
    usageStore.project = emptyUsageCounters();
    if (scope === 'all') usageStore.allTime = emptyUsageCounters();
    usageStore.updatedAt = Date.now();
    saveUsageStore();
    res.json({ ...buildUsageResponse(), scope });
  });

  app.get('/api/live-balances', async (req: Request, res: Response) => {
    const keys = resolveApiKeys(req);
    const uiLanguage = requestUiLanguage(req);
    const text = (ar: string, en: string) => (uiLanguage === 'en' ? en : ar);
    const elevenlabs: {
      configured: boolean;
      ok: boolean;
      characterCount?: number;
      characterLimit?: number;
      remaining?: number;
      tier?: string;
      resetsAt?: string;
      error?: string;
      hint?: string;
    } = { configured: Boolean(keys.elevenlabsKey), ok: false };

    if (keys.elevenlabsKey) {
      try {
        const resp = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
          headers: { 'xi-api-key': keys.elevenlabsKey },
          signal: AbortSignal.timeout(12000),
        });
        if (resp.ok) {
          const data = (await resp.json()) as Record<string, unknown>;
          const count = Number(data.character_count);
          const limit = Number(data.character_limit);
          elevenlabs.ok = true;
          elevenlabs.characterCount = Number.isFinite(count) ? count : 0;
          elevenlabs.characterLimit = Number.isFinite(limit) ? limit : 0;
          elevenlabs.remaining =
            Number.isFinite(count) && Number.isFinite(limit) ? Math.max(0, limit - count) : 0;
          elevenlabs.tier = typeof data.tier === 'string' ? data.tier : undefined;
          const resetUnix = Number(data.next_character_count_reset_unix);
          if (Number.isFinite(resetUnix) && resetUnix > 0) {
            elevenlabs.resetsAt = new Date(resetUnix * 1000).toISOString();
          }
        } else if (resp.status === 401 || resp.status === 403) {
          elevenlabs.hint = text(
            'فعّل صلاحية User: Read في مفتاح ElevenLabs لعرض الرصيد المتبقي.',
            'Enable the User: Read scope on your ElevenLabs key to show the remaining quota.',
          );
        } else {
          elevenlabs.error = `ElevenLabs HTTP ${resp.status}`;
        }
      } catch {
        elevenlabs.error = text(
          'تعذر الاتصال بـ ElevenLabs الآن.',
          'Could not connect to ElevenLabs right now.',
        );
      }
    }

    const llm: {
      provider: 'openrouter' | 'deepseek' | 'custom' | 'none';
      configured: boolean;
      ok: boolean;
      remainingUsd?: number | null;
      usedUsd?: number | null;
      limitUsd?: number | null;
      currency?: string;
      label?: string;
      error?: string;
    } = { provider: 'none', configured: false, ok: false };

    const preferDeepSeek =
      studioSettings.aiProvider === 'deepseek' && Boolean(keys.deepseekKey);
    if (keys.openrouterKey && !preferDeepSeek) {
      llm.provider = 'openrouter';
      llm.configured = true;
      try {
        const resp = await fetch('https://openrouter.ai/api/v1/auth/key', {
          headers: { Authorization: `Bearer ${keys.openrouterKey}` },
          signal: AbortSignal.timeout(12000),
        });
        if (resp.ok) {
          const payload = (await resp.json()) as { data?: Record<string, unknown> };
          const data = payload.data || {};
          const usage = typeof data.usage === 'number' ? data.usage : null;
          const limit = typeof data.limit === 'number' ? data.limit : null;
          const remaining = typeof data.limit_remaining === 'number' ? data.limit_remaining : null;
          llm.ok = true;
          llm.label =
            typeof data.label === 'string' && data.label.trim()
              ? data.label
              : 'OpenRouter';
          llm.usedUsd = usage;
          llm.limitUsd = limit;
          llm.remainingUsd =
            remaining !== null
              ? remaining
              : limit !== null && usage !== null
                ? Number((limit - usage).toFixed(6))
                : null;
          llm.currency = 'USD';
        } else {
          llm.error = `OpenRouter HTTP ${resp.status}`;
        }
      } catch {
        llm.error = text(
          'تعذر الاتصال بـ OpenRouter الآن.',
          'Could not connect to OpenRouter right now.',
        );
      }
    } else if (keys.deepseekKey) {
      llm.provider = 'deepseek';
      llm.configured = true;
      try {
        const resp = await fetch('https://api.deepseek.com/user/balance', {
          headers: { Authorization: `Bearer ${keys.deepseekKey}` },
          signal: AbortSignal.timeout(12000),
        });
        if (resp.ok) {
          const payload = (await resp.json()) as {
            is_available?: boolean;
            balance_infos?: Array<Record<string, unknown>>;
          };
          const info = Array.isArray(payload.balance_infos) ? payload.balance_infos[0] : undefined;
          const total = Number(info?.total_balance);
          llm.ok = true;
          llm.label = payload.is_available === false
            ? text('DeepSeek (غير متاح)', 'DeepSeek (unavailable)')
            : 'DeepSeek';
          llm.remainingUsd = Number.isFinite(total) ? total : null;
          llm.currency = typeof info?.currency === 'string' ? info.currency : 'CNY';
        } else {
          llm.error = `DeepSeek HTTP ${resp.status}`;
        }
      } catch {
        llm.error = text(
          'تعذر الاتصال بـ DeepSeek الآن.',
          'Could not connect to DeepSeek right now.',
        );
      }
    }

    res.json({ ok: true, fetchedAt: Date.now(), elevenlabs, llm });
  });

  app.get('/api/provider-models', async (req: Request, res: Response) => {
    const provider = normalizeProviderAlias(String(req.query.provider || 'opencode-free'));
    const refresh = String(req.query.refresh || '0') === '1';
    const keys = resolveApiKeys(req);
    const cacheKey =
      provider === 'custom'
        ? `${provider}:${keys.customProviderBaseUrl || ''}`
        : provider;
    const cached = providerModelsCache.get(cacheKey);

    if (!refresh && cached && Date.now() - cached.fetchedAt < PROVIDER_MODELS_TTL_MS) {
      res.json({
        ok: true,
        provider,
        source: cached.source,
        fetchedAt: cached.fetchedAt,
        cached: true,
        models: cached.models,
        notice: cached.notice,
      });
      return;
    }

    let models: ProviderModelItem[] = [];
    let source: 'live' | 'curated' = 'curated';
    let notice: string | undefined;

    if (provider === 'opencode-free') {
      const opencode = inspectOpenCode();
      const discovered = openCodeProviderModels(opencode);
      if (discovered.length > 0) {
        models = discovered;
        source = 'live';
        notice = 'نماذج OpenCode المكتشفة من ملفات الإعدادات المحلية.';
      }
    } else {
      const live = await fetchProviderModelsLive(provider, keys);
      models = live.models;
      notice = live.notice;
      if (models.length > 0) source = 'live';
    }

    if (models.length === 0) {
      models = curatedProviderModels(provider);
      source = 'curated';
      notice =
        notice ||
        (provider === 'opencode-free'
          ? 'لم يتم العثور على نماذج في إعدادات OpenCode — تم استخدام القائمة الاحتياطية.'
          : 'تم استخدام القائمة الاحتياطية المنسّقة.');
    }

    const fetchedAt = Date.now();
    providerModelsCache.set(cacheKey, { fetchedAt, source, models, notice });
    res.json({
      ok: true,
      provider,
      source,
      fetchedAt,
      cached: false,
      models,
      notice,
    });
  });

  app.get('/api/media', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      videos: listMediaFiles(OUT_DIR, 'video', '/api/media/video'),
      audio: listMediaFiles(AUDIO_DIR, 'audio', '/audio'),
      sfx: listMediaFiles(SFX_DIR, 'sfx', '/sfx'),
      dirs: {
        videos: OUT_DIR,
        audio: AUDIO_DIR,
        sfx: SFX_DIR,
      },
    });
  });

  app.get('/api/media/video/:file', (req: Request, res: Response) => {
    const name = safeMediaName(req.params.file);
    if (!name || !/\.(mp4|webm|mov|m4v)$/i.test(name)) {
      res.status(400).json({ error: 'اسم ملف الفيديو غير صالح.' });
      return;
    }
    const filePath = path.resolve(OUT_DIR, name);
    if (!isPathInside(OUT_DIR, filePath)) {
      res.status(400).json({ error: 'مسار ملف الفيديو غير صالح.' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'ملف الفيديو غير موجود.' });
      return;
    }
    res.sendFile(filePath);
  });

  app.post('/api/media/state/:file', (req: Request, res: Response) => {
    if (exportLockIsActive()) {
      res.status(409).json({ error: 'لا يمكن استعادة جلسة أثناء تصدير نشط.' });
      return;
    }
    const name = safeMediaName(req.params.file);
    if (!name || !/\.(mp4|webm|mov|m4v)$/i.test(name)) {
      res.status(400).json({ error: 'اسم ملف الفيديو غير صالح.' });
      return;
    }
    const stateName = projectSnapshotFileName(name);
    const statePath = path.resolve(OUT_DIR, stateName);
    if (!isPathInside(OUT_DIR, statePath)) {
      res.status(400).json({ error: 'مسار ملف الحالة غير صالح.' });
      return;
    }
    try {
      const realStatePath = fs.realpathSync(statePath);
      if (!isPathInside(OUT_DIR, realStatePath)) {
        res.status(400).json({ error: 'مسار ملف الحالة غير صالح.' });
        return;
      }
    } catch {
      res.status(404).json({ error: 'لا توجد حالة مشروع محفوظة لهذا الفيديو.' });
      return;
    }
    const snapshot = readJsonFileSafe(statePath);
    if (!snapshot || typeof snapshot !== 'object') {
      res.status(404).json({ error: 'لا توجد حالة مشروع محفوظة لهذا الفيديو.' });
      return;
    }
    const record = snapshot as Record<string, unknown>;
    const project = normalizeProjectState(record.project);
    if (project) {
      try {
        saveProjectState(project);
      } catch {
        // Loading can still proceed from the snapshot even if mirroring fails.
      }
    }
    const generatedSources =
      record.generatedSources && typeof record.generatedSources === 'object'
        ? (record.generatedSources as Record<string, unknown>)
        : {};
    const restoredSources = new Map<string, string>();
    for (const [componentName, source] of Object.entries(generatedSources)) {
      if (!isValidGeneratedComponentName(componentName) || typeof source !== 'string') {
        continue;
      }
      const sanitized = sanitizeGeneratedTsx(source, componentName, {
        allowInternalComponents: true,
      });
      if (!sanitized.ok) continue;
      restoredSources.set(componentName, sanitized.code);
    }
    let restoredComponents = 0;
    try {
      fs.mkdirSync(GENERATED_DIR, { recursive: true });
      for (const entry of fs.readdirSync(GENERATED_DIR, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const componentName = entry.name.replace(/\.tsx$/i, '');
        if (
          !/\.tsx$/i.test(entry.name) ||
          !isValidGeneratedComponentName(componentName) ||
          restoredSources.has(componentName)
        ) {
          continue;
        }
        fs.rmSync(path.join(GENERATED_DIR, entry.name), { force: true });
      }
      for (const [componentName, source] of restoredSources) {
        fs.writeFileSync(
          path.join(GENERATED_DIR, `${componentName}.tsx`),
          source,
          'utf8',
        );
        restoredComponents += 1;
      }
    } catch {
      // Best-effort generated scene restoration.
    }
    syncGeneratedRegistry();
    res.json({
      restoredComponents,
      ok: true,
      stateFile: stateName,
      project,
      snapshot,
    });
  });

  const handleDeleteMedia = (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      type?: unknown;
      file?: unknown;
      cleanUnused?: unknown;
      cleanUnusedAudio?: unknown;
      cleanGenerated?: unknown;
      includeSfx?: unknown;
    };
    const cleanUnused = Boolean(body.cleanUnused || body.cleanUnusedAudio);
    const generatedRemoved = body.cleanGenerated ? cleanGeneratedTsxCache() : [];
    const deleted: string[] = generatedRemoved.map((name) => `generated/${name}`);
    if (body.cleanGenerated && !cleanUnused) {
      res.json({ ok: true, deleted, cleaned: deleted.length });
      return;
    }

    if (cleanUnused) {
      const referenced = collectReferencedAudio();
      const audioFiles = listMediaFiles(AUDIO_DIR, 'audio', '/audio');
      for (const file of audioFiles) {
        if (referenced.has(file.name)) continue;
        try {
          fs.unlinkSync(path.join(AUDIO_DIR, file.name));
          deleted.push(`audio/${file.name}`);
        } catch {
          // ignore individual failures
        }
      }
      if (body.includeSfx) {
        const project = readProjectState();
        const usedSfx = new Set<string>();
        const data = readParentData();
        const addSfx = (scenes: unknown) => {
          if (!Array.isArray(scenes)) return;
          for (const scene of scenes) {
            if (!scene || typeof scene !== 'object') continue;
            const sfx = (scene as Record<string, unknown>).sfxSrc;
            if (typeof sfx === 'string') usedSfx.add(sfx.replace(/^\/+/, '').replace(/^sfx\//, ''));
          }
        };
        addSfx(data?.scenes);
        addSfx(project?.scenes);
        for (const file of listMediaFiles(SFX_DIR, 'sfx', '/sfx')) {
          if (usedSfx.has(file.name)) continue;
          try {
            fs.unlinkSync(path.join(SFX_DIR, file.name));
            deleted.push(`sfx/${file.name}`);
          } catch {
            // ignore individual failures
          }
        }
      }
      res.json({ ok: true, deleted, cleaned: deleted.length });
      return;
    }

    const type = body.type === 'video' || body.type === 'sfx' ? body.type : 'audio';
    const name = safeMediaName(body.file);
    if (!name) {
      res.status(400).json({ error: 'اسم الملف غير صالح.' });
      return;
    }
    const allowedExtension =
      type === 'video'
        ? /\.(mp4|webm|mov|m4v)$/i.test(name)
        : /\.(mp3|wav|ogg|m4a|aac|flac|webm)$/i.test(name);
    if (!allowedExtension) {
      res.status(400).json({ error: 'نوع الملف غير صالح لهذا القسم.' });
      return;
    }
    const dir = type === 'video' ? OUT_DIR : type === 'sfx' ? SFX_DIR : AUDIO_DIR;
    const filePath = path.resolve(dir, name);
    if (!isPathInside(dir, filePath)) {
      res.status(400).json({ error: 'مسار الملف غير صالح.' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'الملف غير موجود.' });
      return;
    }
    try {
      fs.unlinkSync(filePath);
      if (type === 'video') {
        try {
          const statePath = path.join(OUT_DIR, projectSnapshotFileName(name));
          if (fs.existsSync(statePath)) fs.unlinkSync(statePath);
        } catch {
          // State cleanup is best effort.
        }
        const titles = readMediaTitleMap();
        if (titles[name]) {
          delete titles[name];
          try {
            writeMediaTitleMap(titles);
          } catch {
            // Metadata cleanup is best effort.
          }
        }
      }
      res.json({ ok: true, deleted: [`${type}/${name}`] });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'تعذر حذف الملف.',
      });
    }
  };

  app.delete('/api/media', handleDeleteMedia);
  app.post('/api/media/delete', handleDeleteMedia);

  const handleOpenRemotionStudio = async (req: Request, res: Response) => {
    const body = (req.body || {}) as { data?: unknown; project?: unknown };
    let project: ProjectStatePayload | null = null;

    if (body.project && typeof body.project === 'object') {
      project = normalizeProjectState(body.project);
    }
    if (!project) project = readProjectState();

    let videoData: ParentVideoData | null = null;
    if (
      body.data &&
      typeof body.data === 'object' &&
      Array.isArray((body.data as { scenes?: unknown[] }).scenes)
    ) {
      videoData = body.data as ParentVideoData;
    } else if (project) {
      videoData = buildProjectVideoData(project);
    }

    if (videoData) {
      writeJsonFile(DATA_FILE, videoData);
    } else if (!fs.existsSync(DATA_FILE)) {
      res.status(400).json({ error: 'لا توجد بيانات مشروع لمزامنتها مع Remotion Studio.' });
      return;
    }

    const studio = await ensureRemotionStudio();
    if (!studio.running) {
      res.status(503).json({
        ok: false,
        ...studio,
        port: REMOTION_STUDIO_RENDER_PORT,
        error:
          studio.error ||
          `تعذر تشغيل Remotion Studio على المنفذ ${REMOTION_STUDIO_RENDER_PORT}. تحقق من حالة المنفذ ثم أعد المحاولة.`,
        dataFile: path.relative(PROJECT_ROOT, DATA_FILE),
        projectFile: CURRENT_PROJECT_FILE,
      });
      return;
    }
    res.json({
      ok: true,
      ...studio,
      port: REMOTION_STUDIO_RENDER_PORT,
      dataFile: path.relative(PROJECT_ROOT, DATA_FILE),
      projectFile: CURRENT_PROJECT_FILE,
    });
  };

  app.post('/api/open-remotion-studio', handleOpenRemotionStudio);
  app.post('/api/studio/open', handleOpenRemotionStudio);

  app.post('/api/remotion-studio/start', async (_req: Request, res: Response) => {
    const studio = await ensureRemotionStudioUi();
    if (!studio.running) {
      res.status(503).json({
        ok: false,
        ...studio,
        error: studio.error || `تعذر تشغيل Remotion Studio على المنفذ ${REMOTION_STUDIO_UI_PORT}.`,
      });
      return;
    }
    res.json({ ok: true, ...studio });
  });

  app.post('/api/remotion-studio/stop', async (_req: Request, res: Response) => {
    const stopped = await stopRemotionStudioUi();
    res.status(stopped.ok ? 200 : 503).json({
      ...stopped,
      ...(stopped.ok ? {} : { error: `تعذر إيقاف Remotion Studio على المنفذ ${REMOTION_STUDIO_UI_PORT}.` }),
    });
  });

  app.get('/api/remotion-studio/status', async (_req: Request, res: Response) => {
    const port = REMOTION_STUDIO_UI_PORT;
    const tracked = trackedStudioProcess('studio-ui');
    const trackedAlive = isProcessAlive(tracked);
    const portOpen = await checkPortOpen(port);
    const running = portOpen ? await checkStudioHttp(port) : false;
    const pids = portOpen && !running ? await findPidsOnPort(port) : [];
    res.json({
      ok: true,
      running,
      starting: trackedAlive && !running,
      port,
      url: `http://localhost:${port}`,
      ...(trackedAlive && tracked.pid ? { pid: tracked.pid } : {}),
      external: running && !trackedAlive,
      ...(portOpen && !running && !trackedAlive
        ? {
            error: `المنفذ ${port} مفتوح لكنه لا يستجيب لـ Remotion Studio. قد تحتاج إلى استعادة العملية.`,
            pids,
          }
        : {}),
    });
  });

  const handleGeneratedSceneStatus = (_req: Request, res: Response) => {
    const project = readProjectState();
    const projectScenes = project?.scenes || [];
    const fallbackScenes = normalizeFallbackSceneNumbers(
      project?.fallbackScenes,
      projectScenes.length,
    );
    const fallbackSet = new Set(fallbackScenes);
    const generatedScenes = projectScenes
      .map((scene, index) => {
        const component =
          scene.generatedComponent && isValidGeneratedComponentName(scene.generatedComponent)
            ? scene.generatedComponent
            : `Scene${index + 1}`;
        return {
          id: scene.id,
          title: scene.title,
          index: index + 1,
          component,
          durationSec: scene.durationSec,
          hasAudio: Boolean(scene.audioSrc || scene.audioDataUrl),
          exists: fs.existsSync(path.join(GENERATED_DIR, `${component}.tsx`)),
          fallback: fallbackSet.has(index + 1),
        };
      })
      .filter((scene) => scene.exists);
    res.json({
      ok: true,
      hasGenerated:
        generatedScenes.length > 0 && generatedScenes.length === projectScenes.length,
      count: generatedScenes.length,
      totalScenes: projectScenes.length,
      scenes: generatedScenes,
      fallbackScenes,
      updatedAt: project?.updatedAt ?? null,
    });
  };

  app.get('/api/generated/status', handleGeneratedSceneStatus);
  app.get('/api/generated', handleGeneratedSceneStatus);

  app.get('/api/project', (_req: Request, res: Response) => {
    const project = readProjectState();
    res.json({
      ok: true,
      projectFile: CURRENT_PROJECT_FILE,
      exists: Boolean(project),
      project,
    });
  });

  const handleSaveProject = (req: Request, res: Response) => {
    const body = (req.body || {}) as { project?: unknown; data?: unknown };
    const project = normalizeProjectState(
      body.project && typeof body.project === 'object' ? body.project : body,
    );
    if (!project) {
      res.status(400).json({ error: 'بنية المشروع غير صالحة: يجب وجود مصفوفة scenes.' });
      return;
    }
    saveProjectState(project);
    res.json({
      ok: true,
      projectFile: CURRENT_PROJECT_FILE,
      updatedAt: project.updatedAt,
      project,
    });
  };

  app.put('/api/project', handleSaveProject);
  app.post('/api/project', handleSaveProject);

  app.get('/api/map-datasets', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      directory: path.relative(PROJECT_ROOT, MAP_DATASETS_DIR),
      datasets: listMapDatasets(),
    });
  });

  app.get('/api/user-assets', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      assets: listUserAssets(),
      maxFileBytes: USER_ASSET_MAX_BYTES,
    });
  });

  app.post(
    '/api/user-assets',
    express.raw({ type: () => true, limit: '9mb' }),
    (req: Request, res: Response) => {
      if (!Buffer.isBuffer(req.body)) {
        res.status(415).json({
          error: requestUiText(
            req,
            'يجب إرسال بيانات الصورة الخام مع نوع MIME صحيح.',
            'Send the raw image bytes with a valid MIME type.',
          ),
        });
        return;
      }
      const result = saveUserAssetUpload({
        buffer: req.body,
        mimeType: String(req.headers['content-type'] || ''),
        originalName: String(req.headers['x-zoedit-filename'] || 'image'),
        role: typeof req.query.role === 'string' ? req.query.role : undefined,
        note: typeof req.query.note === 'string' ? req.query.note : undefined,
      });
      if ('status' in result && 'error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json({ ok: true, asset: result.asset });
    },
  );

  app.patch('/api/user-assets/:id', (req: Request, res: Response) => {
    const body = (req.body || {}) as { role?: unknown; note?: unknown };
    const asset = updateUserAssetMeta(String(req.params.id || ''), {
      role: body.role,
      note: body.note,
    });
    if (!asset) {
      res.status(404).json({
        error: requestUiText(req, 'لم يتم العثور على الصورة.', 'Image asset was not found.'),
      });
      return;
    }
    res.json({ ok: true, asset });
  });

  app.delete('/api/user-assets/:id', (req: Request, res: Response) => {
    if (!deleteUserAsset(String(req.params.id || ''))) {
      res.status(404).json({
        error: requestUiText(req, 'لم يتم العثور على الصورة.', 'Image asset was not found.'),
      });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/settings/sync', async (req: Request, res: Response) => {
    const { sessionId } = getOrCreateSessionId(req);
    const session = sessionKeyStore.get(sessionId) || { updatedAt: Date.now() };
    const body = (req.body || {}) as {
      openrouterKey?: unknown;
      deepseekKey?: unknown;
      kieaiKey?: unknown;
      elevenlabsKey?: unknown;
      customProviderName?: unknown;
      customProviderKey?: unknown;
      customProviderBaseUrl?: unknown;
      aiProvider?: unknown;
      aiModel?: unknown;
      voiceProvider?: unknown;
      voiceId?: unknown;
      voiceModelId?: unknown;
      voiceStability?: unknown;
      voiceSimilarityBoost?: unknown;
      voiceStyle?: unknown;
      voiceSpeakerBoost?: unknown;
      voiceSpeed?: unknown;
      visualStyle?: unknown;
      aspectRatio?: unknown;
      fps?: unknown;
      scriptLanguage?: unknown;
      language?: unknown;
      scriptDepth?: unknown;
      creativeCodeMode?: unknown;
      scriptPacing?: unknown;
      captionAnimationStyle?: unknown;
      captionStyle?: unknown;
      captionColors?: unknown;
      captionBottomOffset?: unknown;
      captionSize?: unknown;
      wordsPerScreen?: unknown;
      captionsEnabled?: unknown;
      respectSafeZone?: unknown;
      brandKit?: unknown;
      sfxEnabled?: unknown;
      sfxVolume?: unknown;
      sfxMode?: unknown;
      backgroundPreset?: unknown;
      clearOpenrouter?: boolean;
      clearDeepseek?: boolean;
      clearKieai?: boolean;
      clearElevenlabs?: boolean;
      clearCustom?: boolean;
    };

    if (body.clearOpenrouter) studioSettings.openrouterKey = '';
    else if (cleanSettingString(body.openrouterKey)) {
      studioSettings.openrouterKey = cleanSettingString(body.openrouterKey);
    }

    if (body.clearDeepseek) studioSettings.deepseekKey = '';
    else if (cleanSettingString(body.deepseekKey)) {
      studioSettings.deepseekKey = cleanSettingString(body.deepseekKey);
    }

    if (body.clearKieai) studioSettings.kieaiKey = '';
    else if (cleanSettingString(body.kieaiKey)) {
      studioSettings.kieaiKey = cleanSettingString(body.kieaiKey);
    }

    if (body.clearElevenlabs) studioSettings.elevenlabsKey = '';
    else if (cleanSettingString(body.elevenlabsKey)) {
      studioSettings.elevenlabsKey = cleanSettingString(body.elevenlabsKey);
    }

    if (body.clearCustom) {
      studioSettings.customProviderKey = '';
    } else if (cleanSettingString(body.customProviderKey)) {
      studioSettings.customProviderKey = cleanSettingString(body.customProviderKey);
    }

    if (typeof body.customProviderName === 'string') {
      studioSettings.customProviderName = cleanSettingString(body.customProviderName, 80);
    }
    if (typeof body.customProviderBaseUrl === 'string') {
      studioSettings.customProviderBaseUrl = cleanCustomProviderBaseUrl(
        cleanSettingString(body.customProviderBaseUrl, 300),
      );
    }

    if (typeof body.aiProvider === 'string' && AI_PROVIDER_IDS.has(body.aiProvider as AiProviderId)) {
      studioSettings.aiProvider = body.aiProvider as AiProviderId;
    }
    if (cleanSettingString(body.aiModel, 160)) {
      studioSettings.aiModel = cleanSettingString(body.aiModel, 160);
    }
    if (body.voiceProvider !== undefined) {
      studioSettings.voiceProvider = normalizeVoiceProvider(
        body.voiceProvider,
        studioSettings.voiceProvider,
      );
    }
    if (cleanSettingString(body.voiceId, 64)) {
      studioSettings.voiceId = cleanSettingString(body.voiceId, 64);
    }
    if (cleanSettingString(body.voiceModelId, 64)) {
      studioSettings.voiceModelId = cleanSettingString(body.voiceModelId, 64);
    }
    if (body.voiceStability !== undefined) {
      studioSettings.voiceStability = clampNumber(
        body.voiceStability,
        studioSettings.voiceStability,
        0,
        1,
      );
    }
    if (body.voiceSimilarityBoost !== undefined) {
      studioSettings.voiceSimilarityBoost = clampNumber(
        body.voiceSimilarityBoost,
        studioSettings.voiceSimilarityBoost,
        0,
        1,
      );
    }
    if (body.voiceStyle !== undefined) {
      studioSettings.voiceStyle = clampNumber(body.voiceStyle, studioSettings.voiceStyle, 0, 1);
    }
    if (typeof body.voiceSpeakerBoost === 'boolean') {
      studioSettings.voiceSpeakerBoost = body.voiceSpeakerBoost;
    }
    if (body.voiceSpeed !== undefined) {
      studioSettings.voiceSpeed = clampNumber(body.voiceSpeed, studioSettings.voiceSpeed, 0.7, 1.2);
    }
    if (typeof body.visualStyle === 'string') {
      studioSettings.visualStyle = normalizeVisualStyleValue(
        body.visualStyle,
        studioSettings.visualStyle,
      );
    }
    if (body.aspectRatio === '9:16' || body.aspectRatio === '16:9' || body.aspectRatio === '1:1') {
      studioSettings.aspectRatio = body.aspectRatio as string;
    }
    if (Number(body.fps) === 30 || Number(body.fps) === 60) {
      studioSettings.fps = Number(body.fps);
    }
    const requestedLanguage = normalizeVideoLanguage(
      body.scriptLanguage ?? body.language,
      '',
    );
    if (requestedLanguage) {
      studioSettings.scriptLanguage = requestedLanguage;
    }
    if (body.scriptDepth !== undefined) {
      studioSettings.scriptDepth = normalizeScriptDepth(
        body.scriptDepth,
        studioSettings.scriptDepth,
      );
    }
    if (body.creativeCodeMode !== undefined) {
      studioSettings.creativeCodeMode = normalizeCreativeCodeMode(
        body.creativeCodeMode,
        studioSettings.creativeCodeMode,
      );
    }
    if (body.scriptPacing !== undefined) {
      studioSettings.scriptPacing = normalizeScriptPacing(
        body.scriptPacing,
        studioSettings.scriptPacing,
      );
    }
    if (body.captionStyle !== undefined || body.captionAnimationStyle !== undefined) {
      studioSettings.captionAnimationStyle = normalizeCaptionAnimationStyle(
        body.captionStyle ?? body.captionAnimationStyle,
        studioSettings.captionAnimationStyle,
      );
    }
    if (body.wordsPerScreen !== undefined) {
      studioSettings.wordsPerScreen = normalizeWordsPerScreen(
        body.wordsPerScreen,
        studioSettings.wordsPerScreen,
      );
    }
    if (typeof body.captionsEnabled === 'boolean') {
      studioSettings.captionsEnabled = body.captionsEnabled;
    }
    if (typeof body.respectSafeZone === 'boolean') {
      studioSettings.respectSafeZone = body.respectSafeZone;
    }
    if (body.brandKit && typeof body.brandKit === 'object') {
      studioSettings.brandKit = normalizeBrandKit(body.brandKit);
    }
    if (body.captionColors !== undefined) {
      studioSettings.captionColors = normalizeCaptionColors(
        body.captionColors,
        studioSettings.brandKit,
      );
    }
    if (body.captionBottomOffset !== undefined) {
      studioSettings.captionBottomOffset = normalizeCaptionBottomOffset(
        body.captionBottomOffset,
        studioSettings.captionBottomOffset,
      );
    }
    if (body.captionSize !== undefined) {
      studioSettings.captionSize = normalizeCaptionSize(
        body.captionSize,
        studioSettings.captionSize,
      );
    }
    if (typeof body.sfxEnabled === 'boolean') {
      studioSettings.sfxEnabled = body.sfxEnabled;
    }
    if (body.sfxVolume !== undefined) {
      studioSettings.sfxVolume = clampNumber(body.sfxVolume, studioSettings.sfxVolume, 0, 1);
    }
    if (body.sfxMode === 'auto' || body.sfxMode === 'manual') {
      studioSettings.sfxMode = body.sfxMode;
    }
    if (body.backgroundPreset !== undefined) {
      studioSettings.backgroundPreset = normalizeBackgroundPreset(body.backgroundPreset);
    }

    studioSettings.updatedAt = Date.now();
    saveStudioSettings(studioSettings);

    session.openrouterKey = studioSettings.openrouterKey;
    session.deepseekKey = studioSettings.deepseekKey;
    session.kieaiKey = studioSettings.kieaiKey;
    session.elevenlabsKey = studioSettings.elevenlabsKey;
    session.customProviderKey = studioSettings.customProviderKey;
    session.updatedAt = Date.now();
    sessionKeyStore.set(sessionId, session);

    const effective = resolveApiKeys(req);
    let elevenlabsVerified = false;
    if (effective.elevenlabsKey) {
      try {
        const check = await fetch('https://api.elevenlabs.io/v1/models', {
          headers: { 'xi-api-key': effective.elevenlabsKey },
          signal: AbortSignal.timeout(5000),
        });
        elevenlabsVerified = check.ok;
      } catch {
        elevenlabsVerified = false;
      }
    }

    res.json({
      ...buildSettingsResponse(req, sessionId),
      elevenlabsVerified,
    });
  });

  app.get('/api/elevenlabs/models', async (req: Request, res: Response) => {
    const { elevenlabsKey } = resolveApiKeys(req);
    if (!elevenlabsKey) {
      res.json({ source: 'catalog', models: DEFAULT_ELEVENLABS_MODELS });
      return;
    }

    try {
      const response = await fetch('https://api.elevenlabs.io/v1/models', {
        headers: { 'xi-api-key': elevenlabsKey },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        res.json({ source: 'catalog', models: DEFAULT_ELEVENLABS_MODELS, warning: 'تعذر التحقق من مفتاح ElevenLabs' });
        return;
      }
      const payload = (await response.json()) as unknown;
      const data = Array.isArray(payload)
        ? (payload as Array<{
            model_id?: string;
            name?: string;
            description?: string;
            can_do_text_to_speech?: boolean;
            languages?: Array<unknown>;
          }>)
        : [];

      const ttsModels = data
        .filter((m) => m.can_do_text_to_speech === true && m.model_id)
        .map((m) => {
          const id = m.model_id || '';
          const languages = Array.from(
            new Set(
              (Array.isArray(m.languages) ? m.languages : [])
                .map((language) => {
                  if (typeof language === 'string') return language;
                  if (language && typeof language === 'object') {
                    const record = language as Record<string, unknown>;
                    return (
                      record.language ||
                      record.language_code ||
                      record.locale ||
                      record.name ||
                      ''
                    );
                  }
                  return '';
                })
                .map((language) => normalizeLanguageLabel(language))
                .filter((language) => language && language !== 'Other'),
            ),
          );
          let latencyBadge = 'استجابة قياسية';
          let qualityBadge = `${languages.length || m.languages?.length || 0} لغة`;
          if (id.includes('flash')) {
            latencyBadge = 'زمن فائق الانخفاض · ~75ms';
            qualityBadge = 'سرعة قصوى';
          } else if (id.includes('turbo')) {
            latencyBadge = 'استجابة سريعة · ~250ms';
            qualityBadge = 'متوازن';
          } else if (id.includes('multilingual_v2')) {
            latencyBadge = 'جودة فائقة';
            qualityBadge = 'متعدد اللغات';
          }
          if (!languages.length) qualityBadge = 'جميع النماذج الصوتية';
          return {
            model_id: id,
            name: m.name || id,
            description: m.description || 'نموذج توليد صوتي من ElevenLabs',
            latencyBadge,
            qualityBadge,
            languages,
          };
        });

      res.json({
        source: 'live',
        models: ttsModels.length > 0 ? ttsModels : DEFAULT_ELEVENLABS_MODELS,
      });
    } catch {
      res.json({
        source: 'catalog',
        models: DEFAULT_ELEVENLABS_MODELS,
        warning: 'تعذر الاتصال بـ ElevenLabs، تم استخدام النماذج الاحتياطية',
      });
    }
  });

  app.get('/api/elevenlabs/voices', async (req: Request, res: Response) => {
    const { elevenlabsKey } = resolveApiKeys(req);
    if (!elevenlabsKey) {
      res.json({ source: 'catalog', voices: DEFAULT_ELEVENLABS_VOICES });
      return;
    }

    try {
      const { voices, warning } = await fetchElevenLabsVoiceLibrary(elevenlabsKey);
      if (voices.length === 0) {
        res.json({
          source: 'catalog',
          voices: DEFAULT_ELEVENLABS_VOICES,
          warning: warning || 'تعذر جلب الأصوات الحية',
        });
        return;
      }
      res.json({
        source: 'live',
        voices,
        total: voices.length,
        personalCount: voices.filter((voice) => voice.source === 'personal').length,
        libraryCount: voices.filter((voice) => voice.source === 'library').length,
      });
    } catch {
      res.json({ source: 'catalog', voices: DEFAULT_ELEVENLABS_VOICES });
    }
  });

  app.get('/api/tts/voices', async (req: Request, res: Response) => {
    const provider = normalizeVoiceProvider(
      typeof req.query.provider === 'string' ? req.query.provider : undefined,
      'edge',
    );
    if (provider === 'edge') {
      const result = await listEdgeVoices({
        refresh: req.query.refresh === '1' || req.query.refresh === 'true',
      });
      res.json({
        ok: true,
        provider,
        source: result.source,
        total: result.voices.length,
        voices: result.voices,
        ...(result.warning ? { warning: result.warning } : {}),
      });
      return;
    }
    if (provider === 'piper') {
      const voices = getPiperCatalog();
      res.json({
        ok: true,
        provider,
        source: 'catalog',
        total: voices.length,
        voices,
        voicesDir: VOICES_DIR,
      });
      return;
    }

    const { elevenlabsKey } = resolveApiKeys(req);
    if (!elevenlabsKey) {
      res.json({
        ok: true,
        provider,
        source: 'catalog',
        total: DEFAULT_ELEVENLABS_VOICES.length,
        voices: DEFAULT_ELEVENLABS_VOICES.map((voice) => ({
          ...voice,
          provider: 'elevenlabs',
        })),
      });
      return;
    }
    try {
      const { voices, warning } = await fetchElevenLabsVoiceLibrary(elevenlabsKey);
      const output =
        voices.length > 0
          ? voices.map((voice) => ({ ...voice, provider: 'elevenlabs' }))
          : DEFAULT_ELEVENLABS_VOICES.map((voice) => ({
              ...voice,
              provider: 'elevenlabs',
            }));
      res.json({
        ok: true,
        provider,
        source: voices.length > 0 ? 'live' : 'catalog',
        total: output.length,
        voices: output,
        ...(warning && voices.length === 0 ? { warning } : {}),
      });
    } catch {
      res.json({
        ok: true,
        provider,
        source: 'catalog',
        total: DEFAULT_ELEVENLABS_VOICES.length,
        voices: DEFAULT_ELEVENLABS_VOICES.map((voice) => ({
          ...voice,
          provider: 'elevenlabs',
        })),
      });
    }
  });

  app.get('/api/tts/status', async (_req: Request, res: Response) => {
    const piperVoices = getPiperCatalog();
    const edge = await listEdgeVoices();
    res.json({
      ok: true,
      voicesDir: VOICES_DIR,
      piper: {
        catalogCount: piperVoices.length,
        installedCount: piperVoices.filter((voice) => voice.installed).length,
        installed: piperVoices
          .filter((voice) => voice.installed)
          .map((voice) => voice.voice_id),
      },
      edge: {
        catalogCount: edge.voices.length,
        source: edge.source,
      },
    });
  });

  app.post('/api/tts/preview', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      provider?: unknown;
      text?: unknown;
      voiceId?: unknown;
      modelId?: unknown;
      stability?: unknown;
      similarityBoost?: unknown;
      style?: unknown;
      speakerBoost?: unknown;
      speed?: unknown;
      voiceoverEnabled?: unknown;
      uiLanguage?: unknown;
    };
    const ttsText = (ar: string, en: string) =>
      normalizeUiLanguage(body.uiLanguage ?? requestUiLanguage(req)) === 'en' ? en : ar;
    const provider = normalizeVoiceProvider(body.provider, 'elevenlabs');
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1500) : '';
    const speed = clampVoiceSpeed(body.speed, 1);
    const wordsCount = text.split(/\s+/).filter(Boolean).length;
    const durationEstimateSec = Math.max(
      2.5,
      Number((wordsCount * 0.48 + 0.8).toFixed(1)),
    );
    if (!text) {
      res.status(400).json({
        error: ttsText('النص الصوتي مطلوب', 'Voice text is required.'),
      });
      return;
    }
    if (body.voiceoverEnabled === false) {
      res.json({
        source: 'none',
        audioDataUrl: null,
        durationEstimateSec,
        characters: 0,
        notice: ttsText(
          'الوضع الصامت مفعّل — لم يتم توليد أي صوت.',
          'Silent mode is on — no audio was generated.',
        ),
      });
      return;
    }

    try {
      let result: {
        buffer: Buffer;
        extension: 'mp3' | 'wav';
        wordTimings: TtsWordTiming[];
        billedCharacters: number;
      };
      if (provider === 'edge') {
        const voiceId =
          typeof body.voiceId === 'string' && /^[A-Za-z0-9-]{2,80}$/.test(body.voiceId)
            ? body.voiceId
            : 'en-US-AriaNeural';
        result = await synthesizeEdge(text, { voiceId, speed });
      } else if (provider === 'piper') {
        const voiceId =
          typeof body.voiceId === 'string' ? body.voiceId.slice(0, 120) : '';
        if (!voiceId) {
          res.status(400).json({
            error: ttsText('اختر صوت Piper أولاً.', 'Select a Piper voice first.'),
          });
          return;
        }
        result = await synthesizePiper(text, { voiceId, speed });
      } else {
        const { elevenlabsKey } = resolveApiKeys(req);
        if (!elevenlabsKey) {
          res.json({
            source: 'browser-tts',
            audioDataUrl: null,
            durationEstimateSec,
            notice: ttsText(
              'مفتاح ElevenLabs غير مضاف — يتم تشغيل معاينة صوتية محلية.',
              'ElevenLabs key is not configured — using a local voice preview.',
            ),
          });
          return;
        }
        const voiceId =
          typeof body.voiceId === 'string' &&
          /^[a-zA-Z0-9_-]{4,64}$/.test(body.voiceId)
            ? body.voiceId
            : 'pNInz6obpgDQGcFmaJgB';
        const modelId =
          typeof body.modelId === 'string' && body.modelId.trim()
            ? body.modelId.trim().slice(0, 64)
            : 'eleven_multilingual_v2';
        const stability = clampNumber(body.stability, 0.5, 0, 1);
        const similarityBoost = clampNumber(body.similarityBoost, 0.75, 0, 1);
        const style = clampNumber(body.style, 0, 0, 1);
        const speakerBoost =
          typeof body.speakerBoost === 'boolean' ? body.speakerBoost : true;
        try {
          result = await synthesizeElevenLabsWithTimestamps(text, {
            apiKey: elevenlabsKey,
            voiceId,
            modelId,
            stability,
            similarityBoost,
            style,
            speakerBoost,
            speed,
          });
        } catch {
          const ttsResp = await fetch(
            `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
            {
              method: 'POST',
              headers: {
                'xi-api-key': elevenlabsKey,
                'Content-Type': 'application/json',
                Accept: 'audio/mpeg',
              },
              body: JSON.stringify({
                text,
                model_id: modelId,
                voice_settings: {
                  stability,
                  similarity_boost: similarityBoost,
                  style,
                  use_speaker_boost: speakerBoost,
                  speed,
                },
              }),
              signal: AbortSignal.timeout(30000),
            },
          );
          if (!ttsResp.ok) {
            res.json({
              source: 'browser-tts',
              audioDataUrl: null,
              durationEstimateSec,
              notice: ttsText(
                `تعذر التوليد عبر ElevenLabs (${ttsResp.status}).`,
                `Could not generate with ElevenLabs (${ttsResp.status}).`,
              ),
            });
            return;
          }
          result = {
            buffer: Buffer.from(await ttsResp.arrayBuffer()),
            extension: 'mp3',
            wordTimings: [],
            billedCharacters:
              Number(ttsResp.headers.get('character-cost')) || text.length,
          };
        }
      }

      const audioSrc = writeAudioFile(result.buffer, result.extension);
      const billedCharacters = Math.max(0, result.billedCharacters);
      const ttsUsd =
        provider === 'elevenlabs'
          ? Number((billedCharacters * ELEVENLABS_USD_PER_CHAR).toFixed(6))
          : 0;
      recordUsage({
        ttsCharacters: billedCharacters,
        ttsCalls: 1,
        ttsUsd,
      });
      res.json({
        source: provider,
        audioDataUrl: `/${audioSrc}`,
        audioFile: `public/${audioSrc}`,
        durationEstimateSec,
        characters: billedCharacters,
        wordTimings: result.wordTimings,
        usage: { ttsCharacters: billedCharacters, ttsCalls: 1, ttsUsd },
      });
    } catch (error) {
      res.status(502).json({
        error: ttsText(
          `تعذر توليد الصوت: ${error instanceof Error ? error.message.slice(0, 160) : 'خطأ غير معروف'}`,
          `Could not generate audio: ${error instanceof Error ? error.message.slice(0, 160) : 'unknown error'}`,
        ),
      });
    }
  });

  const handleFetchVoiceById = async (req: Request, res: Response) => {
    const { elevenlabsKey } = resolveApiKeys(req);
    const voiceId = String(req.params.voiceId || '').trim();

    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(voiceId)) {
      res.status(400).json({
        error: requestUiText(req, 'معرّف الصوت غير صالح.', 'Invalid voice ID.'),
      });
      return;
    }
    if (!elevenlabsKey) {
      res.status(400).json({
        error: requestUiText(
          req,
          'مفتاح ElevenLabs غير مضاف لجلب الصوت المباشر.',
          'ElevenLabs key is not configured for live voice lookup.',
        ),
      });
      return;
    }

    const voice = await fetchElevenLabsVoiceById(elevenlabsKey, voiceId);
    if (!voice) {
      res.status(404).json({
        error: requestUiText(
          req,
          'لم يتم العثور على الصوت بهذا المعرّف في ElevenLabs.',
          'No ElevenLabs voice was found for this ID.',
        ),
      });
      return;
    }

    res.json({ source: 'live', voice });
  };

  app.get('/api/elevenlabs/voices/:voiceId', handleFetchVoiceById);
  app.get('/api/elevenlabs/voice/:voiceId', handleFetchVoiceById);

  app.post('/api/elevenlabs/tts', async (req: Request, res: Response) => {
    const { elevenlabsKey } = resolveApiKeys(req);
    const body = (req.body || {}) as {
      text?: unknown;
      voiceId?: unknown;
      modelId?: unknown;
      stability?: unknown;
      similarityBoost?: unknown;
      style?: unknown;
      speakerBoost?: unknown;
      speed?: unknown;
      voiceoverEnabled?: unknown;
      uiLanguage?: unknown;
    };

    const ttsText = (ar: string, en: string) =>
      normalizeUiLanguage(body.uiLanguage ?? requestUiLanguage(req)) === 'en' ? en : ar;
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1500) : '';
    const voiceId = typeof body.voiceId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(body.voiceId) ? body.voiceId : 'pNInz6obpgDQGcFmaJgB';
    const modelId = typeof body.modelId === 'string' && body.modelId.trim() ? body.modelId.trim().slice(0, 64) : 'eleven_multilingual_v2';
    const stability = Math.min(1, Math.max(0, Number(body.stability ?? 0.5)));
    const similarityBoost = Math.min(1, Math.max(0, Number(body.similarityBoost ?? 0.75)));
    const style = Math.min(1, Math.max(0, Number(body.style ?? 0)));
    const speakerBoost = typeof body.speakerBoost === 'boolean' ? body.speakerBoost : true;
    const speed = Math.min(1.2, Math.max(0.7, Number(body.speed ?? 1)));

    if (!text) {
      res.status(400).json({
        error: ttsText('النص الصوتي مطلوب', 'Voice text is required.'),
      });
      return;
    }

    const wordsCount = text.split(/\s+/).filter(Boolean).length;
    const durationEstimateSec = Math.max(2.5, Number((wordsCount * 0.48 + 0.8).toFixed(1)));

    if (body.voiceoverEnabled === false) {
      res.json({
        source: 'none',
        audioDataUrl: null,
        durationEstimateSec,
        characters: 0,
        usage: { ttsCharacters: 0, ttsCalls: 0, ttsUsd: 0 },
        notice: ttsText(
          'الوضع الصامت مفعّل — لم يتم استدعاء ElevenLabs ولن يتم استهلاك أي رصيد.',
          'Silent mode is on — ElevenLabs was not called and no quota was used.',
        ),
      });
      return;
    }

    if (!elevenlabsKey) {
      res.json({
        source: 'browser-tts',
        audioDataUrl: null,
        durationEstimateSec,
        notice: ttsText(
          'مفتاح ElevenLabs غير مضاف — يتم تشغيل معاينة صوتية محلية.',
          'ElevenLabs key is not configured — using a local voice preview.',
        ),
      });
      return;
    }

    try {
      const ttsResp = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
        method: 'POST',
        headers: {
          'xi-api-key': elevenlabsKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: modelId,
          voice_settings: {
            stability,
            similarity_boost: similarityBoost,
            style,
            use_speaker_boost: speakerBoost,
            speed,
          },
        }),
        signal: AbortSignal.timeout(20000),
      });

      if (!ttsResp.ok) {
        const errText = await ttsResp.text();
        res.json({
          source: 'browser-tts',
          audioDataUrl: null,
          durationEstimateSec,
          notice: ttsText(
            `تعذر التوليد عبر ElevenLabs (${ttsResp.status}): ${errText.slice(0, 120)}`,
            `Could not generate with ElevenLabs (${ttsResp.status}): ${errText.slice(0, 120)}`,
          ),
        });
        return;
      }

      const arrayBuffer = await ttsResp.arrayBuffer();
      const filename = `tts-${voiceId.slice(0, 8)}-${Date.now()}.mp3`;
      const audioPath = path.join(AUDIO_DIR, filename);
      fs.mkdirSync(AUDIO_DIR, { recursive: true });
      fs.writeFileSync(audioPath, Buffer.from(arrayBuffer));

      const headerCost = Number(ttsResp.headers.get('character-cost'));
      const billedCharacters =
        Number.isFinite(headerCost) && headerCost >= 0 ? headerCost : text.length;
      const ttsUsd = Number((billedCharacters * ELEVENLABS_USD_PER_CHAR).toFixed(6));
      recordUsage({
        ttsCharacters: billedCharacters,
        ttsCalls: 1,
        ttsUsd,
      });

      res.json({
        source: 'elevenlabs',
        audioDataUrl: `/audio/${encodeURIComponent(filename)}`,
        audioFile: path.relative(PROJECT_ROOT, audioPath),
        durationEstimateSec,
        characters: billedCharacters,
        usage: { ttsCharacters: billedCharacters, ttsCalls: 1, ttsUsd },
      });
    } catch {
      res.json({
        source: 'browser-tts',
        audioDataUrl: null,
        durationEstimateSec,
        notice: ttsText(
          'انتهت مهلة الاتصال بخدمة ElevenLabs، تم تفعيل المعاينة المحلية.',
          'The ElevenLabs request timed out; using the local preview instead.',
        ),
      });
    }
  });

  app.post('/api/elevenlabs/sfx', async (req: Request, res: Response) => {
    const { elevenlabsKey } = resolveApiKeys(req);
    const body = (req.body || {}) as {
      prompt?: unknown;
      text?: unknown;
      durationSeconds?: unknown;
    };

    const prompt =
      typeof body.prompt === 'string'
        ? body.prompt.trim().slice(0, 450)
        : typeof body.text === 'string'
          ? body.text.trim().slice(0, 450)
          : '';
    const requestedDuration = Number(body.durationSeconds);
    const durationSeconds = Number.isFinite(requestedDuration)
      ? Math.min(22, Math.max(0.5, Number(requestedDuration.toFixed(2))))
      : 3;

    if (prompt.length < 3) {
      res.status(400).json({ error: 'يرجى كتابة وصف واضح للمؤثر الصوتي (3 أحرف على الأقل).' });
      return;
    }

    if (!elevenlabsKey) {
      res.status(400).json({
        error: 'مفتاح ElevenLabs غير مضاف. أضفه من الإعدادات لتوليد مؤثرات مخصصة.',
      });
      return;
    }

    try {
      const sfxResp = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
        method: 'POST',
        headers: {
          'xi-api-key': elevenlabsKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: prompt,
          duration_seconds: durationSeconds,
          prompt_influence: 0.3,
        }),
        signal: AbortSignal.timeout(45000),
      });

      if (!sfxResp.ok) {
        const errText = await sfxResp.text();
        res.status(502).json({
          error: `تعذر توليد المؤثر عبر ElevenLabs (${sfxResp.status}): ${errText.slice(0, 160)}`,
        });
        return;
      }

      const buffer = Buffer.from(await sfxResp.arrayBuffer());
      fs.mkdirSync(SFX_DIR, { recursive: true });
      const filename = `ai-sfx-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.mp3`;
      const sfxPath = path.join(SFX_DIR, filename);
      fs.writeFileSync(sfxPath, buffer);

      res.json({
        source: 'elevenlabs',
        sfxUrl: `/sfx/${encodeURIComponent(filename)}`,
        fileName: filename,
        file: path.relative(PROJECT_ROOT, sfxPath),
        durationSeconds,
      });
    } catch {
      res.status(502).json({
        error: 'انتهت مهلة الاتصال بخدمة ElevenLabs لتوليد المؤثر الصوتي.',
      });
    }
  });

  function countSpokenWords(script: string): number {
    return script.trim().split(/\s+/).filter(Boolean).length;
  }

  function estimateSpokenDurationSec(script: string): number {
    const words = countSpokenWords(script);
    if (words === 0) return 0;
    return Math.round((words / 2.5) * 10) / 10;
  }

  type ScriptWordBudget = {
    min: number;
    max: number;
    target: number;
    sentences: string;
  };

  function scriptWordBudget(target: ExportTargetDuration): ScriptWordBudget {
    if (target === '3') {
      return { min: 5, max: 9, target: 7, sentences: '1 to 2' };
    }
    if (target === '5') {
      return { min: 9, max: 14, target: 12, sentences: '2 to 3' };
    }
    if (target === '8') {
      return { min: 15, max: 22, target: 19, sentences: '2 to 3' };
    }
    if (target === '12') {
      return { min: 24, max: 32, target: 28, sentences: '3 to 4' };
    }
    if (target === '15') {
      return { min: 30, max: 40, target: 35, sentences: '3 to 4' };
    }
    if (target === '30') {
      return { min: 55, max: 70, target: 62, sentences: '4 to 5' };
    }
    if (target === '45') {
      return { min: 90, max: 110, target: 100, sentences: '5 to 7' };
    }
    if (target === '90') {
      return { min: 195, max: 215, target: 205, sentences: '10 to 12' };
    }
    const seconds = Number(target);
    if (Number.isFinite(seconds) && seconds > 0) {
      const targetWords = Math.max(5, Math.round(seconds * 2.2));
      const sentences = Math.max(1, Math.round(seconds / 4));
      return {
        min: Math.max(4, Math.round(targetWords * 0.85)),
        max: Math.round(targetWords * 1.15),
        target: targetWords,
        sentences: `${sentences} to ${sentences + 1}`,
      };
    }
    return { min: 125, max: 145, target: 135, sentences: '7 to 8' };
  }

  function scriptTargetWords(target: ExportTargetDuration): number {
    return scriptWordBudget(target).target;
  }

  function splitSpokenSentences(text: string): string[] {
    return splitScriptSentences(text);
  }

  function enforceScriptWordBudget(
    script: string,
    budget: ScriptWordBudget,
  ): string {
    const text = script.trim();
    if (!text || countSpokenWords(text) <= budget.max) return text;

    const kept: string[] = [];
    let total = 0;
    for (const sentence of splitSpokenSentences(text)) {
      const words = countSpokenWords(sentence);
      if (total + words > budget.max) {
        const remaining = budget.max - total;
        if (remaining > 0) {
          const clipped = sentence
            .split(/\s+/)
            .slice(0, remaining)
            .join(' ')
            .replace(/[،,;:.!?؟。！]+$/, '');
          if (clipped) kept.push(`${clipped}.`);
        }
        break;
      }
      kept.push(sentence);
      total += words;
    }

    const trimmed = kept.join(' ').replace(/\s+/g, ' ').trim();
    return trimmed || text;
  }

  function normalizeVoiceoverScript(raw: string): string {
    let text = raw.trim();
    const fenced = text.match(/```(?:[a-z]*)?\s*\n?([\s\S]*?)```/i);
    if (fenced?.[1]) text = fenced[1];
    text = text
      .replace(/^\s*(?:script|voiceover|voice-over|narration|spoken script|السكربت(?:\s+الصوتي)?|التعليق الصوتي)\s*[:：-]\s*/i, '')
      .replace(/\*\*|__|`/g, '')
      .replace(/^[ \t]*[-*•]\s+/gm, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return normalizeDomainDotSpacing(text);
  }

  function buildLocalVoiceoverScript(
    topic: string,
    language: string,
    targetWords: number,
    budget: ScriptWordBudget = scriptWordBudget('60'),
  ): string {
    const core = topic.replace(/\s+/g, ' ').trim().replace(/[.!?؟]+$/, '');
    const shortCore = core.length > 150 ? `${core.slice(0, 147).trim()}…` : core;
    const openers =
      language === 'en'
        ? [
            `What if ${shortCore} is the one idea that changes how you see everything?`,
            'At first it looks simple, but the real result appears once you understand how it works from the inside.',
            `Most people treat ${shortCore} as a single step, when it is really a chain of small, deliberate decisions.`,
            'Start with one clear action, then measure the result after a full week instead of guessing.',
            'When those small steps add up, you feel the difference in time, effort, and outcome.',
            'The takeaway is simple: do not wait for perfect conditions. Start now and improve what you already have.',
          ]
        : [
            `ماذا لو كان ${shortCore} هو الفكرة التي تغيّر نظرتك بالكامل؟`,
            'في البداية يبدو الأمر بسيطاً، لكن النتيجة الحقيقية تظهر عندما تفهم كيف يعمل من الداخل.',
            `معظم الناس يتعاملون مع ${shortCore} كخطوة واحدة، بينما هو في الحقيقة سلسلة من القرارات الصغيرة والمدروسة.`,
            'ابدأ بخطوة واحدة واضحة، ثم قِس النتيجة بعد أسبوع كامل بدلاً من التخمين.',
            'وعندما تتراكم هذه الخطوات، ستلاحظ فرقاً ملموساً في الوقت والجهد والنتيجة.',
            'الخلاصة بسيطة: لا تنتظر الظروف المثالية، ابدأ الآن وحسّن ما لديك تدريجياً.',
          ];
    const extensions =
      language === 'en'
        ? [
            'Write down the first step today, give it a deadline, and let the next decision become easier.',
            'Look at the last time you tried: what exactly stopped you, and what would make the next attempt easier?',
            'Clarity beats intensity, so choose one measurable action and repeat it until it becomes automatic.',
            'Track what changes, keep what works, and remove the step that adds friction without adding value.',
          ]
        : [
            'اكتب أول خطوة اليوم، وحدّد لها موعداً نهائياً، وستصبح الخطوة التالية أسهل.',
            'فكّر في آخر مرة حاولت فيها: ما الذي أوقفك بالتحديد، وما الذي سيجعل المحاولة القادمة أسهل؟',
            'الوضوح أهم من الحماس، لذلك اختر خطوة واحدة قابلة للقياس وكرّرها حتى تصبح تلقائية.',
            'راقب ما يتغيّر، واحتفظ بما ينجح، واحذف الخطوة التي تضيف تعقيداً بلا قيمة.',
          ];
    let script = openers.join(' ');
    if (countSpokenWords(script) < targetWords * 0.55) {
      script += ` ${extensions[0]}`;
    }
    let extensionIndex = 1;
    while (
      countSpokenWords(script) < budget.min &&
      extensionIndex < extensions.length * 3
    ) {
      script += ` ${extensions[extensionIndex % extensions.length]}`;
      extensionIndex += 1;
    }
    return enforceScriptWordBudget(script, budget);
  }

  type VoiceoverScriptBody = {
    topic?: unknown;
    language?: unknown;
    provider?: unknown;
    modelId?: unknown;
    scriptLanguage?: unknown;
    targetDuration?: unknown;
    rephrase?: unknown;
    previousScript?: unknown;
    mode?: unknown;
  };

  async function handleVoiceoverScriptGeneration(
    req: Request,
    res: Response,
    body: VoiceoverScriptBody,
  ): Promise<void> {
    const scriptUiText = (ar: string, en: string) => requestUiText(req, ar, en);
    const topic =
      typeof body.topic === 'string' ? body.topic.trim().slice(0, 12000) : '';
    if (!topic) {
      res.status(400).json({
        error: scriptUiText(
          'يرجى إدخال موضوع الفيديو أو الفكرة أولاً.',
          'Please enter the video topic or idea first.',
        ),
      });
      return;
    }
    const scriptLanguage = normalizeVideoLanguage(
      body.scriptLanguage ?? body.language,
      studioSettings.scriptLanguage,
    );
    const outputLanguage = videoLanguageName(scriptLanguage);
    const targetDuration = normalizeTargetDuration(body.targetDuration);
    const targetBudget = scriptWordBudget(targetDuration);
    const targetWords = targetBudget.target;
    const rephrase = body.rephrase === true;
    const previousScript =
      typeof body.previousScript === 'string'
        ? normalizeVoiceoverScript(body.previousScript.slice(0, 12000))
        : '';
    const providerCandidate =
      typeof body.provider === 'string' ? body.provider : studioSettings.aiProvider;
    const requestedProvider = AI_PROVIDER_IDS.has(providerCandidate as AiProviderId)
      ? (providerCandidate as AiProviderId)
      : studioSettings.aiProvider;
    const requestedModel =
      (typeof body.modelId === 'string' && body.modelId.trim()
        ? body.modelId.trim()
        : studioSettings.aiModel) || DEFAULT_FREE_MODEL;

    const systemPrompt = [
      `You are a world-class ${outputLanguage} voiceover scriptwriter for short-form video.`,
      `Write ONLY the final spoken voiceover script in ${outputLanguage}.`,
      `Target length: STRICTLY ${targetBudget.min} to ${targetBudget.max} words for a ${targetDuration === 'auto' ? '60' : targetDuration}-second video (about ${targetWords} words), calibrated to a realistic speaking speed.`,
      `Structure the script as ${targetBudget.sentences} cohesive spoken sentences, each carrying one concrete idea.`,
      `Hard limit: the final script must stay at or below ${targetBudget.max} words and at or above ${targetBudget.min} words. Do not pad with filler to reach the lower bound.`,
      'Use natural, engaging, conversational language that sounds excellent when read aloud.',
      'Use proper punctuation (؟, !, .) and short clauses that a narrator can breathe between.',
      'Open with a strong hook, develop the idea with a concrete mechanism or example, and close with a clear takeaway.',
      'Do NOT include headings, timestamps, scene numbers, speaker labels, stage directions, bullet points, markdown, emojis, or explanations.',
      'Do NOT output a JSON object or an array. Output plain spoken text only.',
      rephrase
        ? 'The user wants a fresh rephrase of their approved script: preserve the same core meaning and approximate length, but rewrite it with different wording and rhythm.'
        : 'Expand the user topic/brief into a complete, polished spoken script.',
    ].join('\n');

    const userPrompt = rephrase && previousScript
      ? `Topic/brief: ${topic}\n\nApproved script to rephrase:\n${previousScript}\n\nReturn only the rewritten ${outputLanguage} spoken voiceover script.`
      : `Topic/brief: ${topic}\n\nReturn only the complete ${outputLanguage} spoken voiceover script.`;

    const keys = resolveApiKeys(req);
    const attempts = buildChatAttempts(requestedProvider, requestedModel, keys);
    let lastProviderLabel = '';
    let lastModel = '';
    let usage = { aiInputTokens: 0, aiOutputTokens: 0, aiCalls: 0, aiUsd: 0, aiModel: '' };

    for (const attempt of attempts) {
      lastProviderLabel = attempt.providerLabel;
      lastModel = attempt.model;
      const result = await requestChatCompletion(attempt, systemPrompt, userPrompt, keys);
      if (!result) continue;
      const script = enforceScriptWordBudget(
        normalizeVoiceoverScript(result.content),
        targetBudget,
      );
      if (countSpokenWords(script) < 10) continue;
      usage = {
        aiInputTokens: usage.aiInputTokens + result.usage.inputTokens,
        aiOutputTokens: usage.aiOutputTokens + result.usage.outputTokens,
        aiCalls: usage.aiCalls + result.usage.calls,
        aiUsd: Number((usage.aiUsd + result.usage.usd).toFixed(6)),
        aiModel: result.usage.model,
      };
      res.json({
        script,
        wordCount: countSpokenWords(script),
        estimatedDurationSec: estimateSpokenDurationSec(script),
        targetDuration,
        targetWords,
        language: scriptLanguage,
        source: attempt.kind,
        providerUsed: attempt.providerLabel,
        modelUsed: attempt.model,
        fallbackUsed:
          requestedProvider !== 'opencode-free' && attempt.kind !== requestedProvider,
        usage,
      });
      return;
    }

    const script = buildLocalVoiceoverScript(
      topic,
      scriptLanguage === 'ar' ? 'ar' : 'en',
      targetWords,
      targetBudget,
    );
    res.json({
      script,
      wordCount: countSpokenWords(script),
      estimatedDurationSec: estimateSpokenDurationSec(script),
      targetDuration,
      targetWords,
      language: scriptLanguage,
      source: 'template',
      providerUsed: 'Local spoken-script template',
      modelUsed: lastModel || requestedModel,
      fallbackUsed: true,
      usage,
      notice: scriptUiText(
        `تعذر الوصول إلى مزودي الذكاء الاصطناعي لموضوع "${topic.slice(0, 60)}". تم توليد مسودة صوتية محلية؛ تحقق من مفتاح API في الإعدادات للحصول على توليد حي.`,
        `No AI provider was reachable for "${topic.slice(0, 60)}". Generated a local spoken draft; verify your API key in settings for live output.`,
      ),
      lastProviderLabel: lastProviderLabel || undefined,
    });
  }

  const handleGenerateScript = async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      topic?: unknown;
      provider?: unknown;
      modelId?: unknown;
      visualStyle?: unknown;
      aspectRatio?: unknown;
      scriptLanguage?: unknown;
      language?: unknown;
      scriptDepth?: unknown;
      creativeCodeMode?: unknown;
      scriptPacing?: unknown;
      backgroundPreset?: unknown;
      brandKit?: unknown;
      voiceoverEnabled?: unknown;
      captionsEnabled?: unknown;
      sfxEnabled?: unknown;
      sfxVolume?: unknown;
      targetDuration?: unknown;
      rephrase?: unknown;
      previousScript?: unknown;
      mode?: unknown;
      userAssets?: unknown;
    };

    if (body.mode !== 'scenes') {
      await handleVoiceoverScriptGeneration(req, res, body);
      return;
    }

    const requestedScriptDepth = normalizeScriptDepth(
      body.scriptDepth,
      normalizeScriptDepth(studioSettings.scriptDepth),
    );
    const topicLimit = requestedScriptDepth === 'article' ? 20000 : 1200;
    const topic =
      typeof body.topic === 'string' ? body.topic.trim().slice(0, topicLimit) : '';
    const providerCandidate =
      typeof body.provider === 'string' ? body.provider : studioSettings.aiProvider;
    const requestedProvider = AI_PROVIDER_IDS.has(providerCandidate as AiProviderId)
      ? (providerCandidate as AiProviderId)
      : studioSettings.aiProvider;
    const requestedModel =
      (typeof body.modelId === 'string' && body.modelId.trim()
        ? body.modelId.trim()
        : studioSettings.aiModel) || DEFAULT_FREE_MODEL;
    const visualStyle = normalizeVisualStyleValue(body.visualStyle, 'stickman');
    const aspectRatio = typeof body.aspectRatio === 'string' ? body.aspectRatio : '9:16';
    const scriptLanguage = normalizeVideoLanguage(
      body.scriptLanguage ?? body.language,
      studioSettings.scriptLanguage,
    );
    const outputLanguage = videoLanguageName(scriptLanguage);
    const targetDuration = normalizeTargetDuration(body.targetDuration);
    const targetBudget = scriptWordBudget(targetDuration);
    const targetDurationLabel =
      targetDuration === 'auto' ? '60' : targetDuration;
    const scriptDepth = requestedScriptDepth;
    const creativeCodeMode = normalizeCreativeCodeMode(
      body.creativeCodeMode,
      normalizeCreativeCodeMode(studioSettings.creativeCodeMode),
    );
    const scriptPacing = normalizeScriptPacing(
      body.scriptPacing,
      normalizeScriptPacing(studioSettings.scriptPacing),
    );
    const sceneCountRule =
      scriptDepth === 'condensed'
        ? 'Produce exactly 6 to 7 micro-scenes (about 30 seconds total).'
        : scriptDepth === 'article'
          ? 'Produce as many micro-scenes as required to cover every fact, number, argument and nuance in the supplied text (usually 10 to 16, never fewer than 9).'
          : 'Produce 9 to 12 micro-scenes (about 60 seconds total) for a deep, investigative explanation.';
    const wordRule =
      scriptDepth === 'article'
        ? '10-18 words per scene'
        : '10-16 words per scene';
    const durationRule =
      scriptDepth === 'condensed'
        ? '3.5-4.5 seconds per scene'
        : '4-5 seconds per scene';
    const pacingGuidance =
      scriptPacing === 'balanced'
        ? 'Delivery rhythm: balanced and clear, but still no dead air and no filler.'
        : scriptPacing === 'auto'
          ? 'Delivery rhythm: choose the strongest cadence for each beat while keeping the required micro-scene count.'
          : 'Delivery rhythm: urgent, punchy and dense, with a micro-hook at the end of every scene.';
    const depthGuidance =
      scriptDepth === 'article'
        ? 'Treat the user-supplied topic/text as the sole authoritative source. Extract and structure ALL specific facts, data points, arguments, examples and nuances from it. Do not oversimplify, invent, or omit details; compress the language, never the substance.'
        : scriptDepth === 'condensed'
          ? 'Compress a genuinely deep explanation into a high-impact summary. Keep the causal mechanism and at least one concrete number, contrast and mistake, but move faster than the analytical mode.'
          : 'Build a deep, investigative explanation. Move beyond surface advice into the underlying psychological, scientific or practical mechanism: why it works, how it actually works, what it costs, and what to do about it.';
    const backgroundPreset = normalizeBackgroundPreset(
      body.backgroundPreset,
      normalizeBackgroundPreset(studioSettings.backgroundPreset),
    );
    const aiDesign = buildAiDesign(topic, visualStyle);
    const brandForPrompt =
      body.brandKit && typeof body.brandKit === 'object'
        ? normalizeBrandKit(body.brandKit)
        : null;
    const colorResolution = resolveSceneColors({
      bgColor: brandForPrompt?.bgColor ?? aiDesign.bgColor,
      primaryColor: brandForPrompt?.primaryColor,
      accentColor: brandForPrompt?.accentColor ?? aiDesign.accentColor,
      secondaryColor: brandForPrompt?.secondaryColor,
      textColor: brandForPrompt?.textColor,
      surfaceColor: brandForPrompt?.secondaryColor,
      moodText: topic,
    });
    const wcag = colorResolution.palette;
    const wcagPrompt = colorResolution.scriptPrompt;
    const silentVisualMode = body.voiceoverEnabled === false;
    const sfxEnabledForScript = body.sfxEnabled !== false;
    const captionsHidden = silentVisualMode || body.captionsEnabled === false;
    const requestedUserAssets = normalizeUserAssets(body.userAssets);
    const userAssetLines = buildUserAssetPromptLines(requestedUserAssets);
    const localMapPrompt = buildLocalMapDatasetPrompt(topic);

    if (!topic) {
      res.status(400).json({ error: 'يرجى إدخال موضوع الفيديو أو الفكرة أولاً.' });
      return;
    }

    const systemPrompt = [
      `You are an expert ${outputLanguage} short-form video scriptwriter and Remotion motion director.`,
      `The user's exact topic is: "${topic}".`,
      'Write a completely custom script for that exact topic. Do not reuse generic placeholder scenes.',
      ...(userAssetLines.length > 0 ? [...userAssetLines, ''] : []),
      ...(localMapPrompt ? [localMapPrompt, ''] : []),
      `Create a deeply researched, non-superficial ${outputLanguage} short-form script for visualStyle="${visualStyle}" and aspectRatio="${aspectRatio}".`,
      `Design each scene for the primary ${aspectRatio} frame first, then keep it responsive: 16:9 favors a balanced horizontal two-column split (visual/chart/character beside headline and callout), 1:1 favors compact centered or split spacing with proportional type, and 9:16 favors clean vertical stacking with generous top/bottom safe zones. Never pack a scene so tightly that it clips when the aspect ratio changes.`,
      buildSplitScreenPlanRule({ aspectRatio, userPrompt: topic }),
      `SCRIPT DEPTH MODE: ${scriptDepth}. ${depthGuidance}`,
      sceneCountRule,
      `TOTAL SPOKEN BUDGET: the combined narration across all scenes must stay within ${targetBudget.min}-${targetBudget.max} words so the spoken audio matches the selected ${targetDurationLabel}-second duration. Trim narration rather than exceeding the ceiling.`,
      `Each micro-scene must contain ONE concrete idea and ${wordRule}; ${durationRule}.`,
      `BAN all generic filler, shallow platitudes and cliché intros. Never open with "في عالم اليوم", "هل تساءلت يوماً", "In today's world", "Have you ever wondered", "Did you know", or similar. Start with a concrete tension, surprising fact, or high-stakes consequence.`,
      'Every scene must add new information: a mechanism, a specific number/statistic, a real-world contrast, a common mistake, or an actionable step. Never repeat the same insight in different words.',
      'Across the script, include at least: one root-cause mechanism ("why and how it actually works"), one concrete number or data point, one before/after contrast, one common mistake, and a clear actionable takeaway.',
      'Connect scenes with smooth narrative micro-hooks: the last beat of each scene must create a reason to watch the next 4 seconds.',
      'Pacing and retention: no static exposition, no bloated paragraphs, no summarising what was just said. Every 4-5 seconds introduces a fresh visual beat and a concrete idea.',
      silentVisualMode
        ? 'PURE SILENT VISUAL MODE: there is no voiceover and no bottom subtitle bar. Every scene must communicate on its own through rich kinetic infographics, split comparisons, step cards, charts, and bold on-screen visual labels. Put the core message directly in visualLabel/visualValue and keep narration only as an internal script note.'
        : captionsHidden
          ? 'SUBTITLES ARE HIDDEN: the voiceover remains active, but no bottom caption strip will render. Move the essential message into bold on-screen visualLabel/visualValue text and visual storytelling while keeping narration for the spoken track.'
          : 'Captions are visible as short bottom chunks, so keep narration and visual labels tightly aligned.',
      'Creative direction is mandatory: every scene must feel visually different. Do not repeat the same visualType, pose, layout, or camera move twice in a row.',
      'Language-neutral visual quality is mandatory: plan the SAME structured cards, icon badges, chart/diagram density, layered motion, and visual hierarchy for every language. Only localize visible strings; never simplify the design because the language is Arabic, Hebrew, Hindi, or another non-Latin script.',
      'Assign each micro-scene a visual composition and a step-by-step animated beat that matches the exact insight being spoken. Use comparison-box for contrasts, generative-scene with flow/cycle motifs for processes and loops, step-timeline for sequences, stat-number for data, warning-card for mistakes, and cta for the action step.',
      'Visual craft is mandatory in every scene plan: describe realistic UI cards/sheets/device screens with readable domain micro-content, layered depth and glass surfaces. NEVER plan empty wireframes, skeleton loaders, blank gray bars, thin empty circles, or placeholder rows. Problem/clutter beats must plan genuine overlapping pop-ups/badges/notifications with real microcopy that visibly shatter or dissolve into particles as the solution arrives.',
      'Brand/store/social marks in the plan must be represented by real Iconify ids (`simple-icons:*` / `logos:*`), and refined UI glyphs by `solar:*` / `ph:*`; never plan a hand-drawn approximation of a real brand mark.',
      visualStyle === 'smart-mix'
        ? 'For AI Smart Mix, set "showCharacter" per scene: true only when an expressive faceless character genuinely helps the emotional beat; false when data, flow, comparison, or pure motion graphics communicate better.'
        : visualStyle === 'stickman'
          ? 'Stickman is SELECTIVE, not mandatory: set "showCharacter": true only for the opening hook and/or closing CTA (at most 1-2 scenes) where a human gesture adds clear value. Set false for at least 60-70% of scenes and carry them with pure kinetic motion graphics, animated SVG icons, UI mockups, data charts, glowing cards, kinetic typography, and geometric transitions.'
          : 'The selected style is pure motion graphics. Never rely on a character; use typography, geometry, data and diagram motion only.',
      'Return ONLY a valid JSON array (no markdown fences) where each object has:',
      `- "title": short ${outputLanguage} scene title (2-5 words)`,
      `- "narration": one crisp spoken ${outputLanguage} sentence with ${wordRule} and a concrete idea`,
      '- "pose": one of "idle", "walking", "explaining", "thinking", "shocked", "happy", "sad", "pointing", "celebrating", "idea", "facepalm" — choose an expressive, scene-appropriate state',
      creativeCodeMode === 'creative'
        ? '- "visualType": one of "custom-tsx", "generative-scene", "title-hero", "stat-number", "comparison-box", "bar-chart", "line-chart", "circular-gauge", "step-timeline", "notification-card", "warning-card", "editorial-quote", "bullet-list", "cta", "custom" — vary the composition across scenes'
        : '- "visualType": one of "generative-scene", "title-hero", "stat-number", "comparison-box", "bar-chart", "line-chart", "circular-gauge", "step-timeline", "notification-card", "warning-card", "editorial-quote", "bullet-list", "cta", "custom" — never use custom-tsx in fast mode',
      creativeCodeMode === 'creative'
        ? 'At least one scene must use "visualType": "custom-tsx" for bespoke storytelling beyond built-in primitives, with a detailed "customCodeBrief" describing the exact motion, composition, characters, ambient environment, and visual metaphor. Keep the rest of the scenes in built-in types.'
        : 'Use only built-in declarative visual types. Never request custom TSX generation.',
      '- "customCodeBrief": optional detailed visual code brief when visualType is "custom-tsx"',
      '- "ambientScene": optional one of "none", "night-room", "desk-lamp", "rain-window", "clock", "phone-notifications", "cozy-desk" — use for lifestyle/emotional atmosphere',
      '- "characters": optional array of 1-3 faceless character objects like {"pose":"idle","side":"left","accessory":"none","label":"..."} for multi-character split-screen storytelling',
      '- "characterLayout": optional "side-by-side" or "top-bottom" when multiple characters are used',
      '- Use "generative-scene" for at least two scenes. It renders a unique multi-layered animated SVG diagram with sequential node reveals, flowing connectors, and kinetic typography.',
      `- "visualLabel": short ${outputLanguage} label shown on the graphic`,
      '- "visualValue": concise metric, short phrase, or the kinetic headline shown prominently',
      '- "visualKeywords": when using "generative-scene", provide 3-5 short topic-specific labels for the animated nodes (array of strings)',
      '- "motif": when using "generative-scene", choose one of "orbit", "network", "flow", "funnel", "cycle", "constellation"',
      '- "showCharacter": boolean per scene (required for smart-mix, optional otherwise)',
      '- "customCodeBrief": optional detailed visual brief for bespoke custom-tsx scenes',
      '- "ambientScene": optional environmental layer id (night-room, desk-lamp, rain-window, clock, phone-notifications, cozy-desk)',
      '- "characters": optional array of up to 3 faceless characters for multi-character staging',
      '- "characterLayout": optional "side-by-side" or "top-bottom" for multi-character staging',
      '- "visualPrompt": optional custom visual prompt when visualType is "custom"',
      '- "layout": one of "split", "stacked", "overlay", "centered" — never repeat the same layout in two consecutive scenes',
      '- "camera": one of "slow-zoom-in", "slow-zoom-out", "pan-left", "pan-right", "push-in", "static" — vary the camera motion. Zoom moves must stay centered on the frame or focal subject and must never be combined with a sideways pan; use "static" or subtle element motion for full-screen layouts instead of unnecessary zoom.',
      '- "backgroundPreset": choose one of "animated-mesh", "kinetic-grid", "floating-orbs", "deep-wave", "particle-field", "editorial-paper", "neon-cyber" for EVERY scene. Never leave a flat single-color backdrop, never repeat the same preset in consecutive scenes, and match the preset to the scene mood and brand palette.',
      `- "sfxId": default to "none". Attach any fitting primary SFX from the full installed library when it matches a real visual action: ${SFX_LIBRARY_LIST}. Never use an unsolicited victory chime or fanfare at the very end unless the user prompt explicitly asks for one.`,
      '- "sfxCues": optional array of as many frame-synced cues as the scene needs (no fixed cap), using frameOffset = Math.round(seconds * fps) relative to the scene start, e.g. [{"frameOffset": 12, "sound": "type-tick"}, {"frameOffset": 34, "sound": "pop-soft"}]. Pair cues with concrete beats: text/typing, UI clicks/toggles, chart/data reveals, card/object entrances, camera push/pan peaks, marker/step reveals, impacts, risers, whooshes, and mid-scene transitions. Keep the mix subtle and avoid an unsolicited fanfare at the ending.',
      '- "sfxAt": primary trigger offset in seconds (0.12 to 1.2 only) when sfxId is not "none"; keep it early in the scene with at least 0.5s of breathing room before the end.',
      `- "durationSec": number between ${scriptDepth === 'condensed' ? '3.5 and 4.5' : '4 and 5.5'} (the render pipeline will replace it with the measured ElevenLabs MP3 duration)`,
      'Output the JSON array only. It must contain no commentary, no markdown, and no repeated scenes.',
    ].join('\n');

    const keys = resolveApiKeys(req);
    const attempts: ChatAttempt[] = [];
    const seenAttempts = new Set<string>();
    const pushAttempt = (attempt: ChatAttempt) => {
      const signature = `${attempt.kind}:${attempt.model}:${attempt.baseUrl || ''}`;
      if (seenAttempts.has(signature)) return;
      seenAttempts.add(signature);
      attempts.push(attempt);
    };
    const pushOpenRouter = (model: string) => {
      if (!keys.openrouterKey) return;
      pushAttempt({
        kind: 'openrouter',
        providerLabel: 'OpenRouter',
        model: mapOpenRouterModel(model),
      });
    };
    const pushDeepSeek = (model: string) => {
      if (!keys.deepseekKey) return;
      pushAttempt({
        kind: 'deepseek',
        providerLabel: 'DeepSeek',
        model: mapDeepSeekModel(model),
      });
    };
    const pushKieAi = (model: string) => {
      if (!keys.kieaiKey) return;
      const normalized = KIEAI_MODELS.some((item) => item.id === model)
        ? model
        : KIEAI_MODELS[0].id;
      pushAttempt({
        kind: 'kieai',
        providerLabel: 'Kie.ai',
        model: normalized,
        baseUrl: 'https://api.kie.ai/api/v1/chat/completions',
      });
    };
    const pushCustom = (model: string) => {
      if (!keys.customProviderKey || !keys.customProviderBaseUrl) return;
      pushAttempt({
        kind: 'custom',
        providerLabel: keys.customProviderName,
        model: model || 'custom-model',
      });
    };

    if (requestedProvider === 'opencode-free') {
      const primaryModel = mapOpenRouterModel(requestedModel);
      pushOpenRouter(requestedModel);
      pushDeepSeek(requestedModel);
      FREE_FALLBACK_MODELS.filter((model) => model !== primaryModel)
        .slice(0, 2)
        .forEach(pushOpenRouter);
    } else if (requestedProvider === 'deepseek') {
      pushDeepSeek(requestedModel);
      pushOpenRouter(requestedModel);
    } else if (requestedProvider === 'openrouter') {
      pushOpenRouter(requestedModel);
      pushDeepSeek(requestedModel);
    } else if (requestedProvider === 'kieai') {
      pushKieAi(requestedModel);
      pushOpenRouter(requestedModel);
      pushDeepSeek(requestedModel);
    } else {
      pushCustom(requestedModel);
      pushOpenRouter(requestedModel);
      pushDeepSeek(requestedModel);
      pushKieAi(requestedModel);
    }

    pushOpenRouter(requestedModel);
    pushDeepSeek(requestedModel);
    pushKieAi(requestedModel);
    pushCustom(requestedModel);

    const userPrompt = `Requested topic: ${topic}\nWrite every scene specifically about this exact topic.`;
    const sfxOptions = {
      voiceoverEnabled: !silentVisualMode,
      sfxEnabled: sfxEnabledForScript,
    };
    const finalizeScenes = async (parsed: unknown[]) => {
      const normalized = curateSceneSfx(
        applySceneVariety(normalizeScenes(parsed), backgroundPreset, topic),
        topic,
        sfxOptions,
      );
      const result = await maybeGenerateCreativeScenes(normalized, {
        creativeCodeMode,
        scriptLanguage,
        aspectRatio,
        attempts,
        keys,
        wcagPrompt,
        userAssets: requestedUserAssets,
      });
      return {
        ...result,
        scenes: curateSceneSfx(result.scenes, topic, sfxOptions),
      };
    };
    let lastAttempt: ChatAttempt | null = null;
    const aiUsage: ChatUsage = { inputTokens: 0, outputTokens: 0, model: '', usd: 0, calls: 0 };

    for (const attempt of attempts) {
      lastAttempt = attempt;
      const result = await requestChatCompletion(attempt, systemPrompt, userPrompt, keys);
      if (!result) continue;
      aiUsage.inputTokens += result.usage.inputTokens;
      aiUsage.outputTokens += result.usage.outputTokens;
      aiUsage.usd += result.usage.usd;
      aiUsage.calls += result.usage.calls;
      aiUsage.model = result.usage.model;
      const parsed = extractJsonArray(result.content);
      if (parsed && parsed.length > 0) {
        const usingFallback =
          requestedProvider !== 'opencode-free' && attempt.kind !== requestedProvider;
        const finalized = await finalizeScenes(parsed);
        res.json({
          source: attempt.kind,
          providerUsed: attempt.providerLabel,
          requestedProvider,
          modelUsed: attempt.model,
          fallbackUsed: usingFallback,
          scenes: finalized.scenes,
          generatedScenes: finalized.generated,
          generationFallbacks: finalized.failed,
          scriptDepth,
          creativeCodeMode,
          scriptPacing,
          design: backgroundPreset === 'ai-free' ? aiDesign : undefined,
          usage: {
            aiInputTokens: aiUsage.inputTokens,
            aiOutputTokens: aiUsage.outputTokens,
            aiCalls: aiUsage.calls,
            aiUsd: Number(aiUsage.usd.toFixed(6)),
            aiModel: aiUsage.model,
          },
          notice: usingFallback
            ? `تم استخدام ${attempt.providerLabel} (${attempt.model}) بعد تعذر المزود المحدد.`
            : undefined,
        });
        return;
      }
    }

    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiKey && geminiKey !== 'MY_GEMINI_API_KEY') {
      try {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const geminiResp = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: `${systemPrompt}\n\nRequested topic: ${topic}`,
        });
        const geminiText = geminiResp.text || '';
        const parsed = extractJsonArray(geminiText);
        if (parsed && parsed.length > 0) {
          const geminiInput = Math.max(1, Math.round((systemPrompt.length + topic.length) / 4));
          const geminiOutput = Math.max(1, Math.round(geminiText.length / 4));
          const geminiUsd = estimateAiUsd('gemini-2.5-flash', geminiInput, geminiOutput);
          recordUsage({
            aiInputTokens: geminiInput,
            aiOutputTokens: geminiOutput,
            aiCalls: 1,
            aiUsd: geminiUsd,
            aiModel: 'gemini-2.5-flash',
          });
          const finalized = await finalizeScenes(parsed);
          res.json({
            source: 'gemini',
            providerUsed: 'Gemini',
            requestedProvider,
            modelUsed: 'gemini-2.5-flash',
            fallbackUsed: true,
            scenes: finalized.scenes,
            generatedScenes: finalized.generated,
            generationFallbacks: finalized.failed,
            scriptDepth,
            creativeCodeMode,
            scriptPacing,
            design: backgroundPreset === 'ai-free' ? aiDesign : undefined,
            usage: {
              aiInputTokens: geminiInput,
              aiOutputTokens: geminiOutput,
              aiCalls: 1,
              aiUsd: geminiUsd,
              aiModel: 'gemini-2.5-flash',
            },
          });
          return;
        }
      } catch {
        // Fall through to the topic-tailored local fallback
      }
    }

    const fallbackFinalized = await finalizeScenes(
      buildFallbackScenes(
        topic,
        scriptLanguage === 'ar' ? 'ar' : 'en',
        scriptDepth,
        aspectRatio,
      ),
    );
    res.json({
      source: 'template',
      providerUsed: 'Local topic template',
      requestedProvider,
      modelUsed: lastAttempt?.model || requestedModel,
      fallbackUsed: true,
      scenes: fallbackFinalized.scenes,
      generatedScenes: fallbackFinalized.generated,
      generationFallbacks: fallbackFinalized.failed,
      scriptDepth,
      creativeCodeMode,
      scriptPacing,
      design: backgroundPreset === 'ai-free' ? aiDesign : undefined,
      notice:
        scriptLanguage === 'ar'
          ? `تعذر الوصول إلى مزودي الذكاء الاصطناعي لموضوع "${topic}". تم توليد مسودة محلية مخصصة للموضوع؛ تحقق من مفاتيح API في الإعدادات للحصول على توليد حي.`
          : `No AI provider was reachable for "${topic}". Generated a topic-tailored local draft; add or verify an API key in settings for live model output.`,
    });
  };

  const MASTER_PROMPT_TECHNICAL_LABEL =
    /^(?:(?:duration(?:Seconds|_seconds)?|total[ _]?duration|aspect[ _]?ratio|resolution|frame[ _]?rate|fps|language|script[ _]?language|on[ _-]?screen[ _-]?(?:copy|language)|text[ _-]?direction|direction|depth[ _-]?mode|enable25D|2\.5\s*D|3D)\b\s*[:=–—-])/i;

  const stripTechnicalMasterPromptLines = (text: string): string =>
    text
      .split(/\r?\n/)
      .filter((line) => {
        const trimmed = line.trim();
        if (!trimmed) return true;
        const normalizedLine = trimmed.replace(/^[\s>#*_`~\-–—•]+/, '').trim();
        if (!normalizedLine) return true;
        if (MASTER_PROMPT_TECHNICAL_LABEL.test(normalizedLine)) return false;
        if (
          /^(?:hard\s+(?:constraints?|top-bar\s+settings)|technical\s+settings|video\s+settings)\b/i.test(
            normalizedLine,
          )
        ) {
          return false;
        }
        if (
          /(?:durationSeconds|duration_seconds|aspectRatio|frameRate)\s*=/i.test(
            normalizedLine,
          )
        ) {
          return false;
        }
        const technicalHits = (
          normalizedLine.match(
            /\b(?:duration|seconds?|aspect[ _]?ratio|resolution|fps|frame[ _]?rate|language|text[ _]?direction|direction|RTL|LTR|2\.5\s*D|25D|depth[ _]?mode)\b/gi,
          ) || []
        ).length;
        if (technicalHits >= 3) return false;
        if (
          technicalHits >= 2 &&
          /^(?:create|make|render|produce|generate|format)\b/i.test(normalizedLine)
        ) {
          return false;
        }
        return true;
      })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

  const normalizeMasterPromptText = (raw: string): string =>
    stripTechnicalMasterPromptLines(
      raw
        .replace(/```[A-Za-z0-9_-]*\s*/g, '')
        .replace(/```/g, '')
        .replace(/^\s*(?:master\s*prompt|البرومبت الرئيسي)\s*[:：-]\s*/i, '')
        .trim(),
    ).slice(0, 16000);

  const buildLocalMasterPrompt = (idea: string): string =>
    [
      `Creative master prompt for: ${idea}`,
      '',
      'Audience: people who care about the idea and need a fast, concrete payoff.',
      'Hook: open with a bold, specific tension or surprising claim immediately — no generic introduction.',
      'Narrative flow: move from tension to a concrete mechanism or demonstration, then land a clear takeaway.',
      'Scene plan: 5–7 distinct beats with one idea each; label every beat explicitly with "SCENE 1 —", "SCENE 2 —", "SCENE 3 —" so the scene splitter can preserve each beat.',
      'Visual scene descriptions: rich custom motion graphics, layered parallax, topic-specific SVG diagrams, precise charts, and smooth spring choreography. Real UI surfaces need readable micro-content and glass depth, never empty wireframes, skeleton loaders, or gray placeholder bars. Avoid generic cards, progress bars, and repeated skeletons.',
      'On-screen text ideas: short, concrete phrases attached to each visual or diagram — never floating caption-style strips or lower-center pills.',
      'Pacing: energetic, readable, and continuous — every scene needs an entrance, an idle beat, and a state change.',
      'Asset handling: uploaded logos must appear only in a positive brand-reveal beat AND the positive hero outro (never in a problem/pain/clutter/negative scene), rendered via the exact uploaded file. Uploaded screenshots must appear in feature/benefit scenes inside sleek glassmorphic device frames. Never omit an uploaded asset and never replace it with a hand-drawn mark.',
    ].join('\n');

  const handleGenerateMasterPrompt = async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      idea?: unknown;
      provider?: unknown;
      modelId?: unknown;
      targetDuration?: unknown;
      aspectRatio?: unknown;
      fps?: unknown;
      direction?: unknown;
      scriptLanguage?: unknown;
      language?: unknown;
      voiceoverEnabled?: unknown;
      userAssets?: unknown;
    };
    const uiLanguage = requestUiLanguage(req);
    const requestText = (ar: string, en: string) => (uiLanguage === 'en' ? en : ar);
    const idea =
      typeof body.idea === 'string' ? body.idea.trim().slice(0, 4000) : '';
    if (!idea) {
      res.status(400).json({
        error: requestText(
          'اكتب فكرة الفيديو أولاً قبل توليد البرومبت الرئيسي.',
          'Write your video idea first before generating the master prompt.',
        ),
      });
      return;
    }

    const requestedUserAssets = normalizeUserAssets(body.userAssets);
    const userAssetLines = buildUserAssetPromptLines(requestedUserAssets);
    const localMapPrompt = buildLocalMapDatasetPrompt(idea);
    const providerCandidate =
      typeof body.provider === 'string' ? body.provider : studioSettings.aiProvider;
    const requestedProvider = AI_PROVIDER_IDS.has(providerCandidate as AiProviderId)
      ? (providerCandidate as AiProviderId)
      : studioSettings.aiProvider;
    const requestedModel =
      (typeof body.modelId === 'string' && body.modelId.trim()
        ? body.modelId.trim()
        : studioSettings.aiModel) || DEFAULT_FREE_MODEL;

    const systemPrompt = [
      'You are a senior creative director and prompt engineer for an AI motion-graphics video studio.',
      'Turn the user idea into ONE complete MASTER PROMPT that another AI scene generator can execute directly.',
      'Return ONLY the master prompt text. No markdown fences, no commentary, no settings block, no vague summary.',
      'Write ONLY creative content: the hook, narrative flow, visual scene descriptions, on-screen text ideas, and pacing.',
      'NEVER include technical video settings anywhere in the master prompt — no duration or seconds, aspect ratio, resolution, frame rate/fps, language, text direction (RTL/LTR), depth mode, 2.5D/3D, or similar setup values. The studio applies the user\'s active setup controls automatically, so do not mention, repeat, or invent them.',
      'Do not echo technical preferences from the idea and do not add a constraints header or metadata line. Focus purely on the story and visuals.',
      'The master prompt MUST specify:',
      '- A bold hook and core message, the target audience, and the emotional payoff.',
      '- A narrative flow from tension to a concrete mechanism or demonstration and a clear takeaway.',
      '- A scene-by-scene beat sheet with one distinct visual idea per scene and no repeated layout skeleton.',
      '- EXPLICIT SCENE MARKERS: every beat must start on a new line with "SCENE 1 —", "SCENE 2 —", "SCENE 3 —" (continuing in order) so the renderer can split each beat into its own Scene{N}.tsx file. Never hide multiple beats inside one paragraph.',
      '- Visual direction: topic-specific metaphors, diagrams, data visualization, kinetic typography, layered parallax, continuous motion, and deliberate color usage.',
      '- Visual craft is mandatory: describe realistic, layered UI/product surfaces with readable domain micro-content, not empty wireframes, skeleton loaders, blank gray bars, placeholder rows, or thin empty circles. Problem/clutter beats must describe genuine overlapping pop-ups/badges/notifications with real microcopy that shatter or dissolve into particles.',
      '- Brand/store/social marks must be called out as real Iconify ids (`simple-icons:*` / `logos:*`), with refined UI glyphs from `solar:*` / `ph:*`; never describe a hand-drawn approximation of a real brand mark.',
      '- Hard prohibition on generic progress-bar/checklist/KPI-card filler unless the idea is genuinely about measurement.',
      '- On-screen text ideas: short, concrete phrases that belong to each visual diagram, title, or structured element — never floating caption-style strips or lower-center pills.',
      '- Asset handling: uploaded logos appear ONLY in the positive brand-reveal and hero-outro beats (never in a problem/pain/clutter/negative scene); uploaded screenshots appear in feature scenes inside sleek glassmorphic device frames. Never omit or replace an uploaded asset.',
      'Write the master prompt in English for maximum model reliability.',
      ...(userAssetLines.length > 0 ? ['', ...userAssetLines] : []),
      ...(localMapPrompt ? ['', localMapPrompt] : []),
    ].join('\n');

    const userPrompt = [
      `User idea: ${idea}`,
      'Return a creative-only master prompt about this idea. Do not include any production settings or setup values; the studio applies them separately.',
      'Use explicit SCENE 1, SCENE 2, SCENE 3… markers for every beat.',
      requestedUserAssets.length > 0
        ? `Uploaded assets: ${requestedUserAssets
            .map((asset) => `${asset.role} (${asset.originalName || asset.filename})`)
            .join('; ')}`
        : 'No uploaded assets.',
      'Return the final master prompt only.',
    ].join('\n');

    const keys = resolveApiKeys(req);
    const attempts = buildChatAttempts(requestedProvider, requestedModel, keys);
    const usage = { aiInputTokens: 0, aiOutputTokens: 0, aiCalls: 0, aiUsd: 0, aiModel: '' };

    for (const attempt of attempts) {
      const result = await requestChatCompletion(attempt, systemPrompt, userPrompt, keys);
      if (!result) continue;
      usage.aiInputTokens += result.usage.inputTokens;
      usage.aiOutputTokens += result.usage.outputTokens;
      usage.aiCalls += result.usage.calls;
      usage.aiUsd += result.usage.usd;
      usage.aiModel = result.usage.model;
      const prompt = normalizeMasterPromptText(result.content);
      if (prompt.length < 40) continue;
      const usingFallback =
        requestedProvider !== 'opencode-free' && attempt.kind !== requestedProvider;
      if (usage.aiCalls > 0) {
        recordUsage({
          aiInputTokens: usage.aiInputTokens,
          aiOutputTokens: usage.aiOutputTokens,
          aiCalls: usage.aiCalls,
          aiUsd: Number(usage.aiUsd.toFixed(6)),
          aiModel: usage.aiModel,
        });
      }
      res.json({
        prompt,
        source: attempt.kind,
        providerUsed: attempt.providerLabel,
        requestedProvider,
        modelUsed: attempt.model,
        fallbackUsed: usingFallback,
        usage: {
          ...usage,
          aiUsd: Number(usage.aiUsd.toFixed(6)),
        },
        notice: usingFallback
          ? requestText(
              `تم استخدام ${attempt.providerLabel} بعد تعذر المزود المحدد.`,
              `Used ${attempt.providerLabel} after the selected provider was unavailable.`,
            )
          : undefined,
      });
      return;
    }

    const prompt = buildLocalMasterPrompt(idea);
    res.json({
      prompt,
      source: 'template',
      providerUsed: 'Local master-prompt template',
      requestedProvider,
      modelUsed: requestedModel,
      fallbackUsed: true,
      usage,
      notice: requestText(
        'تعذر الوصول إلى مزودي الذكاء الاصطناعي. تم إنشاء برومبت محلي منظم يمكنك تعديله؛ أضف مفتاح API في الإعدادات للحصول على إخراج حي.',
        'No AI provider was reachable. Generated a structured local prompt you can edit; add or verify an API key in settings for live output.',
      ),
    });
  };

  app.post('/api/prompt/generate', handleGenerateMasterPrompt);
  app.post('/api/script/generate', handleGenerateScript);
  app.post('/api/generate-script', handleGenerateScript);

  app.post('/api/scenes/smart-edit', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      scenes?: unknown;
      startSecond?: unknown;
      endSecond?: unknown;
      targetSceneId?: unknown;
      instruction?: unknown;
      visualStyle?: unknown;
      brandKit?: unknown;
      language?: unknown;
      scriptLanguage?: unknown;
      aspectRatio?: unknown;
      voiceoverEnabled?: unknown;
      sfxEnabled?: unknown;
      provider?: unknown;
      modelId?: unknown;
    };

    if (!Array.isArray(body.scenes) || body.scenes.length === 0) {
      res.status(400).json({ error: 'يجب وجود مشهد واحد على الأقل للتعديل الجزئي.' });
      return;
    }

    const instruction =
      typeof body.instruction === 'string' ? body.instruction.trim().slice(0, 1200) : '';
    if (!instruction) {
      res.status(400).json({ error: 'يرجى كتابة التعديل المطلوب لهذا الجزء فقط.' });
      return;
    }

    const scenes = normalizeScenes(body.scenes);
    const rawScenes = body.scenes as unknown[];
    const rawById = new Map<string, Record<string, unknown>>();
    for (const item of rawScenes) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      if (typeof record.id === 'string') rawById.set(record.id, record);
    }
    const windows = sceneWindows(scenes);
    const totalDuration = windows[windows.length - 1]?.endSecond ?? 0;
    const startRaw = Number(body.startSecond);
    const endRaw = Number(body.endSecond);
    const hasRange =
      Number.isFinite(startRaw) &&
      Number.isFinite(endRaw) &&
      Math.max(0, endRaw) > Math.max(0, startRaw);
    const requestedStart = Number.isFinite(startRaw)
      ? Math.min(totalDuration, Math.max(0, startRaw))
      : 0;
    const requestedEnd = Number.isFinite(endRaw)
      ? Math.min(totalDuration, Math.max(0, endRaw))
      : totalDuration;
    const targetSceneId =
      typeof body.targetSceneId === 'string' ? body.targetSceneId.trim() : '';

    const targetIndices = new Set<number>();
    if (targetSceneId) {
      const found = scenes.findIndex((scene) => scene.id === targetSceneId);
      if (found >= 0) targetIndices.add(found);
    }
    if (hasRange) {
      for (const window of windows) {
        if (
          window.endSecond > requestedStart &&
          window.startSecond < requestedEnd
        ) {
          targetIndices.add(window.index);
        }
      }
    }
    const orderedTargets = Array.from(targetIndices).sort((a, b) => a - b);
    if (orderedTargets.length === 0) {
      res.status(400).json({
        error: 'لم يتم العثور على مشهد يطابق النطاق الزمني أو المشهد المحدد.',
      });
      return;
    }

    const firstTarget = orderedTargets[0];
    const lastTarget = orderedTargets[orderedTargets.length - 1];
    const effectiveStart = hasRange
      ? requestedStart
      : windows[firstTarget].startSecond;
    const effectiveEnd = hasRange
      ? requestedEnd
      : windows[lastTarget].endSecond;
    const visualStyle = normalizeVisualStyleValue(
      body.visualStyle,
      studioSettings.visualStyle,
    );
    const brandKit = normalizeBrandKit(body.brandKit ?? studioSettings.brandKit);
    const language = normalizeVideoLanguage(
      body.language ?? body.scriptLanguage,
      studioSettings.scriptLanguage,
    );
    const aspectRatio =
      typeof body.aspectRatio === 'string' ? body.aspectRatio : '9:16';
    const wcag = resolveSceneColors({
      bgColor: brandKit.bgColor,
      primaryColor: brandKit.primaryColor,
      accentColor: brandKit.accentColor,
      secondaryColor: brandKit.secondaryColor,
      textColor: brandKit.textColor,
      surfaceColor: brandKit.secondaryColor,
      moodText: instruction,
    }).palette;

    const promptTargets = orderedTargets.map((sceneIndex, order) => {
      const scene = scenes[sceneIndex];
      return {
        order,
        id: scene.id,
        globalSceneIndex: sceneIndex,
        range: windows[sceneIndex],
        scene: compactSceneForPrompt(scene),
        currentTsxCode:
          readGeneratedComponentSource(scene.generatedComponent) || undefined,
      };
    });
    const contextBefore =
      firstTarget > 0
        ? {
            id: scenes[firstTarget - 1].id,
            title: scenes[firstTarget - 1].title,
            narration: scenes[firstTarget - 1].narration.slice(0, 180),
          }
        : null;
    const contextAfter =
      lastTarget < scenes.length - 1
        ? {
            id: scenes[lastTarget + 1].id,
            title: scenes[lastTarget + 1].title,
            narration: scenes[lastTarget + 1].narration.slice(0, 180),
          }
        : null;

    const systemPrompt = [
      'You are a surgical Remotion scene editor for Zoedit Studio.',
      'You receive ONLY the targeted scene(s) plus tiny before/after context. Never rewrite the whole video.',
      'Return exactly one JSON array (no markdown fences, no commentary). Each object must represent one targeted scene and must keep the same "id".',
      'Preserve every non-target scene exactly as-is. Never touch narration, title, durationSec, audio files, audioSrc, audioDataUrl, or audioDuration.',
      'Only update surgical visual fields: pose, visualType, visualLabel, visualValue, visualPrompt, visualSvg, layout, camera, background, backgroundPreset, visualKeywords, motif, showCharacter, customCodeBrief, characters, characterLayout, ambientScene, sfxCues, sfxAt.',
      'Keep the overall video duration identical. Do not change durationSec.',
      `For Custom TSX updates, include a complete self-contained TSX module in "tsxCode". ${buildSceneImportRule()} Prefer "../components/StickmanRig" for human action. Do NOT import shared types or Node builtins. Uploaded images MUST use Remotion <Img> with literal staticFile("user-assets/<uuid>.<ext>"); local SFX MAY use Remotion <Audio> with literal staticFile("sfx/<installed-id>.<ext>"). Never use raw HTML <img>/<video>/<audio>, new Audio, external or local-file CSS url(), external URLs, protocol-relative // URLs, fs, path, child_process, os, net, http, https, process, eval, new Function, fetch, XMLHttpRequest, WebSocket, require(), dynamic import(), or dangerouslySetInnerHTML. Standard SVG <defs>/<linearGradient>/<radialGradient>/<clipPath>/<mask>, internal url(#id) paint references, and inline data:image/... URIs are allowed.`,
      'The TSX module must export exactly one named component with the same component name as the existing generatedComponent when provided.',
      'Declare a local Props type that includes at least: primaryColor, primaryOnColor, accentColor, accentOnColor, accentOnSurfaceColor, secondaryColor, secondaryOnColor, surfaceColor, surfaceOnColor, surfaceAltColor, surfaceAltOnColor, surfaceBorderColor, bgColor, textColor, mutedColor, characterBody, characterFace, characterAccent, characterShadow (all string), isRtl (boolean), language (string), optional title/text/keywords/data/showCharacter, and durationInFrames (number). The composition always supplies these.',
      'Use useCurrentFrame(), useVideoConfig(), spring(), and interpolate() so the segment stays animated. Set direction from props.isRtl for every language, not only Arabic.',
      `Prioritize the requested aspect ratio (${aspectRatio}) while keeping the TSX responsive: read width/height from useVideoConfig(), derive isLandscape = width > height and isSquare = width === height, and use percentage/flex containers with minHeight 0 so switching to 9:16, 16:9, or 1:1 never clips or overflows.`,
      'For 16:9 use a two-column split with maxHeight 72% and at least 64px/48px safe padding; for 1:1 use compact centered/split spacing; for 9:16 use vertical stacking with at least 80px top and 112px bottom safe zones.',
      'Reserve the bottom 22% for captions. Use as many event-synced SFX cues per scene as the visual actions warrant (no fixed cap), choosing any fitting id from the full installed SFX library with sfxCues frameOffset values relative to the scene start. Sync text/typing to ticks, UI/card entrances to clicks/pops, charts/data to ticks or reveals, and mid-scene transitions to whooshes. Never place an unsolicited victory chime or fanfare at the ending unless the user explicitly requested it.',
      buildInstalledLibrariesPrompt(),
      HIGH_CRAFT_VISUAL_SYSTEM_PROMPT,
      buildSfxCodePrompt(),
      VISUAL_QUALITY_CONTRACT,
      STRICT_CENTERING_RULES,
      buildSplitScreenRules({ aspectRatio, userPrompt: instruction }),
      wcag.promptBlock,
    ].join('\n');

    const userPrompt = JSON.stringify(
      {
        instruction,
        language,
        visualStyle,
        aspectRatio,
        brandKit,
        voiceoverEnabled: body.voiceoverEnabled !== false,
        sfxEnabled: body.sfxEnabled !== false,
        targetWindow: {
          startSecond: effectiveStart,
          endSecond: effectiveEnd,
          totalDuration,
        },
        contextBefore,
        contextAfter,
        targetedScenes: promptTargets,
      },
      null,
      2,
    );

    const providerCandidate =
      typeof body.provider === 'string' ? body.provider : studioSettings.aiProvider;
    const requestedProvider = AI_PROVIDER_IDS.has(providerCandidate as AiProviderId)
      ? (providerCandidate as AiProviderId)
      : studioSettings.aiProvider;
    const requestedModel =
      (typeof body.modelId === 'string' && body.modelId.trim()
        ? body.modelId.trim()
        : studioSettings.aiModel) || DEFAULT_FREE_MODEL;
    const keys = resolveApiKeys(req);
    const attempts = buildChatAttempts(requestedProvider, requestedModel, keys);

    const usage: ChatUsage = {
      inputTokens: 0,
      outputTokens: 0,
      model: '',
      usd: 0,
      calls: 0,
    };
    let lastProvider = '';

    for (const attempt of attempts) {
      const result = await requestChatCompletion(
        attempt,
        systemPrompt,
        userPrompt,
        keys,
      );
      if (!result) continue;
      usage.inputTokens += result.usage.inputTokens;
      usage.outputTokens += result.usage.outputTokens;
      usage.usd += result.usage.usd;
      usage.calls += result.usage.calls;
      usage.model = result.usage.model;
      lastProvider = attempt.providerLabel;

      const parsed = extractJsonArray(result.content);
      if (!parsed || parsed.length === 0) continue;
      const records = parsed.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === 'object' && !Array.isArray(item),
      );
      if (records.length === 0) continue;
      const byId = new Map<string, Record<string, unknown>>();
      for (const record of records) {
        if (typeof record.id === 'string') byId.set(record.id, record);
      }

      const updates = new Map<number, Record<string, unknown>>();
      orderedTargets.forEach((sceneIndex, order) => {
        const scene = scenes[sceneIndex];
        const record =
          byId.get(scene.id) || records[order] || records[0] || null;
        if (record) updates.set(sceneIndex, record);
      });

      const tsxUpdates: Array<{
        sceneIndex: number;
        componentName: string;
        code: string;
        filePath: string;
        existed: boolean;
        previousSource: string | null;
      }> = [];
      const tsxErrors: string[] = [];

      for (const [sceneIndex, record] of updates) {
        const scene = scenes[sceneIndex];
        const tsxCode = pickSmartEditTsx(record);
        if (!tsxCode) continue;
        const componentName =
          scene.generatedComponent &&
          isValidGeneratedComponentName(scene.generatedComponent)
            ? scene.generatedComponent
            : makeGeneratedComponentName(scene.id, sceneIndex);
        const sanitized = sanitizeGeneratedTsx(tsxCode, componentName, {
          allowInternalComponents: true,
        });
        if (!sanitized.ok) {
          tsxErrors.push(
            `${scene.id}: ${sanitized.errors.slice(0, 4).join(' | ')}`,
          );
          continue;
        }
        const filePath = path.join(GENERATED_DIR, `${componentName}.tsx`);
        let previousSource: string | null = null;
        try {
          previousSource = fs.readFileSync(filePath, 'utf8');
        } catch {
          previousSource = null;
        }
        tsxUpdates.push({
          sceneIndex,
          componentName,
          code: sanitized.code,
          filePath,
          existed: previousSource !== null,
          previousSource,
        });
      }

      if (tsxErrors.length > 0) {
        res.status(422).json({
          error:
            language === 'ar'
              ? 'تم رفض كود TSX المخصص لأنه لم يجتز فحص الأمان أو التحقق النحوي.'
              : 'The custom TSX was rejected because it failed the security sandbox or syntax validation.',
          details: tsxErrors,
        });
        return;
      }

      const writtenFiles: Array<{
        filePath: string;
        existed: boolean;
        previousSource: string | null;
      }> = [];
      let writeFailed = false;
      for (const update of tsxUpdates) {
        const written = writeGeneratedComponentFile(
          update.componentName,
          update.code,
          { allowInternalComponents: true },
        );
        if (!written.ok) {
          tsxErrors.push(
            `${update.componentName}: ${written.errors.slice(0, 4).join(' | ')}`,
          );
          writeFailed = true;
          break;
        }
        writtenFiles.push({
          filePath: update.filePath,
          existed: update.existed,
          previousSource: update.previousSource,
        });
      }

      if (!writeFailed && writtenFiles.length > 0) {
        const check = await runRootTypeScriptCheck();
        const generatedErrors = generatedTypeScriptErrors(check.output);
        if (generatedErrors) {
          tsxErrors.push(generatedErrors);
          writeFailed = true;
        }
      }

      if (writeFailed) {
        for (const backup of writtenFiles.reverse()) {
          try {
            if (backup.existed && backup.previousSource !== null) {
              fs.writeFileSync(backup.filePath, backup.previousSource, 'utf8');
            } else if (!backup.existed && fs.existsSync(backup.filePath)) {
              fs.unlinkSync(backup.filePath);
            }
          } catch {
            // Best effort restore.
          }
        }
        syncGeneratedRegistry();
        res.status(422).json({
          error:
            language === 'ar'
              ? 'فشل التحقق من كود TSX المعدّل، وتم استرجاع النسخة السابقة دون تغيير المشاهد.'
              : 'The updated TSX failed validation. The previous version was restored and no scenes were changed.',
          details: tsxErrors,
        });
        return;
      }

      const tsxByScene = new Map(
        tsxUpdates.map((update) => [update.sceneIndex, update.componentName]),
      );
      const changedSceneIds: string[] = [];
      const finalScenes: unknown[] = scenes.map((original, sceneIndex) => {
        const rawOriginal = rawById.get(original.id) || original;
        if (!updates.has(sceneIndex)) {
          return rawOriginal;
        }
        const record = updates.get(sceneIndex)!;
        const patch: Record<string, unknown> = {};
        for (const key of SMART_EDIT_VISUAL_KEYS) {
          if (Object.prototype.hasOwnProperty.call(record, key)) {
            patch[key] = record[key];
          }
        }
        const mergedRaw: Record<string, unknown> = {
          ...rawOriginal,
          ...patch,
          id: original.id,
          title: original.title,
          narration: original.narration,
          durationSec: original.durationSec,
          audioSrc: original.audioSrc,
          audioDataUrl: original.audioDataUrl,
          audioDuration: original.audioDuration,
        };
        const generatedComponent = tsxByScene.get(sceneIndex);
        if (generatedComponent) {
          mergedRaw.generatedComponent = generatedComponent;
          mergedRaw.visualType = 'custom-tsx';
        }
        const normalized = normalizeScenes([mergedRaw])[0] || original;
        normalized.id = original.id;
        normalized.title = original.title;
        normalized.narration = original.narration;
        normalized.durationSec = original.durationSec;
        normalized.audioSrc = original.audioSrc;
        normalized.audioDataUrl = original.audioDataUrl;
        normalized.audioDuration = original.audioDuration;
        if (normalized.visualType === 'custom-tsx' && !normalized.generatedComponent) {
          normalized.visualType =
            original.visualType === 'custom-tsx'
              ? 'generative-scene'
              : original.visualType;
        }
        changedSceneIds.push(original.id);
        return { ...rawOriginal, ...normalized };
      });

      const projectVoice = readProjectState();
      seedSceneAudioCache(scenes, {
        voiceProvider:
          projectVoice?.voiceProvider || studioSettings.voiceProvider,
        voiceId: projectVoice?.voiceId || studioSettings.voiceId,
        modelId: projectVoice?.voiceModelId || studioSettings.voiceModelId,
        stability: projectVoice?.voiceStability ?? studioSettings.voiceStability,
        similarityBoost:
          projectVoice?.voiceSimilarityBoost ??
          studioSettings.voiceSimilarityBoost,
        style: projectVoice?.voiceStyle ?? studioSettings.voiceStyle,
        speakerBoost:
          projectVoice?.voiceSpeakerBoost ?? studioSettings.voiceSpeakerBoost,
        speed: projectVoice?.voiceSpeed ?? studioSettings.voiceSpeed,
      });

      res.json({
        ok: true,
        scenes: finalScenes,
        targetSceneIds: orderedTargets.map((index) => scenes[index].id),
        changedSceneIds,
        startSecond: Number(effectiveStart.toFixed(3)),
        endSecond: Number(effectiveEnd.toFixed(3)),
        targetSceneId: targetSceneId || undefined,
        providerUsed: attempt.providerLabel,
        modelUsed: attempt.model,
        usage: {
          aiInputTokens: usage.inputTokens,
          aiOutputTokens: usage.outputTokens,
          aiCalls: usage.calls,
          aiUsd: Number(usage.usd.toFixed(6)),
          aiModel: usage.model,
        },
        notice:
          language === 'ar'
            ? `تم التعديل الجزئي على ${changedSceneIds.length} مشهد فقط (${effectiveStart.toFixed(1)}s – ${effectiveEnd.toFixed(1)}s) مع الحفاظ على بقية الفيديو والصوت والكاش.`
            : `Surgically updated ${changedSceneIds.length} scene(s) between ${effectiveStart.toFixed(1)}s and ${effectiveEnd.toFixed(1)}s while preserving the rest of the video, audio, and cache.`,
      });
      return;
    }

    res.status(502).json({
      error:
        language === 'ar'
          ? 'تعذر الوصول إلى مزودي الذكاء الاصطناعي لتطبيق التعديل الجزئي. تحقق من المفاتيح في الإعدادات.'
          : 'Could not reach an AI provider for the surgical edit. Verify the keys in settings.',
      providerUsed: lastProvider || undefined,
    });
  });

  app.post('/api/visual/suggest', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      prompt?: unknown;
      topic?: unknown;
      modelId?: unknown;
      scriptLanguage?: unknown;
      language?: unknown;
    };

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 500) : '';
    const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 300) : '';
    const scriptLanguage = normalizeVideoLanguage(
      body.scriptLanguage ?? body.language,
      studioSettings.scriptLanguage,
    );
    const outputLanguage = videoLanguageName(scriptLanguage);
    const requestedModel = typeof body.modelId === 'string' ? body.modelId : 'deepseek/deepseek-v4.1-flash';

    if (!prompt) {
      res.status(400).json({ error: 'وصف العنصر البصري المخصص مطلوب.' });
      return;
    }

    const iconSet = new Set([
      'money', 'chart', 'heart', 'clock', 'brain', 'shield', 'rocket', 'target',
      'wallet', 'piggybank', 'trend', 'alert', 'check', 'x', 'lock', 'book',
      'bulb', 'calendar', 'coin', 'home', 'car', 'trophy', 'globe', 'users',
      'phone', 'star', 'arrow', 'spark', 'scale', 'bank', 'graduation', 'coffee',
      'briefcase', 'key', 'cloud',
    ]);

    let title =
      prompt.split(/[.!?،؟\n]/)[0].slice(0, 52) ||
      (scriptLanguage === 'ar' ? 'عنصر بصري مخصص' : 'Custom visual');
    let text = prompt.slice(0, 160);
    let icon = 'spark';
    let source: 'openrouter' | 'template' = 'template';
    let visualUsage: UsageDelta | undefined;

    const { openrouterKey } = resolveApiKeys(req);
    if (openrouterKey) {
      const openrouterModel = OPENROUTER_MODEL_MAP[requestedModel] || requestedModel;
      const systemPrompt = [
        `You are a visual director designing a single custom SVG card for a ${outputLanguage} short video.`,
        'Return ONLY a compact JSON object with keys:',
        '- "title": 2-6 word card title',
        '- "text": one crisp supporting sentence (max 140 chars)',
        '- "icon": one of money, chart, heart, clock, brain, shield, rocket, target, wallet, piggybank, trend, alert, check, lock, book, bulb, calendar, coin, home, car, trophy, globe, users, phone, star, arrow, spark, scale, bank, graduation, coffee, briefcase, key, cloud',
        'Do not return markdown fences or SVG markup.',
      ].join('\n');

      try {
        const orResp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${openrouterKey}`,
            'Content-Type': 'application/json',
            'X-Title': 'Zoedit Studio',
          },
          body: JSON.stringify({
            model: openrouterModel,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: `Topic: ${topic || 'general'}\nVisual prompt: ${prompt}` },
            ],
            temperature: 0.6,
          }),
          signal: AbortSignal.timeout(20000),
        });

        if (orResp.ok) {
          const orData = (await orResp.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            usage?: unknown;
          };
          const parsed = extractJsonObject(orData.choices?.[0]?.message?.content || '');
          if (parsed) {
            if (typeof parsed.title === 'string' && parsed.title.trim()) {
              title = parsed.title.trim().slice(0, 52);
            }
            if (typeof parsed.text === 'string' && parsed.text.trim()) {
              text = parsed.text.trim().slice(0, 160);
            }
            if (typeof parsed.icon === 'string' && iconSet.has(parsed.icon)) {
              icon = parsed.icon;
            }
            source = 'openrouter';
            const tokens = readTokensFromPayload(orData);
            const visualUsd = estimateAiUsd(
              openrouterModel,
              tokens.input || Math.max(1, Math.round((systemPrompt.length + prompt.length) / 4)),
              tokens.output || Math.max(1, Math.round(text.length / 4)),
            );
            visualUsage = { visualCalls: 1, visualUsd };
            recordUsage(visualUsage);
          }
        }
      } catch {
        // Fall back to the deterministic local visual
      }
    }

    const accent = '#E77B40';
    res.json({
      source,
      usage: visualUsage,
      suggestion: {
        title,
        text,
        icon,
        svg: buildCustomSvg({ title, prompt, accent }),
      },
    });
  });

  app.post('/api/export/start', async (req: Request, res: Response) => {
    const body = (req.body || {}) as ExportJobBody;
    const requestLanguage = normalizeUiLanguage(body.uiLanguage);
    const requestText = (ar: string, en: string) => (requestLanguage === 'en' ? en : ar);
    const built = buildExportJob(body, resolveApiKeys(req));
    if (!built.ok) {
      res.status(built.status).json({ error: built.error });
      return;
    }
    const { job, scenes, targetDuration } = built;

    if (exportLockIsActive()) {
      res.status(409).json({
        error: requestText(
          'هناك مهمة تصدير قيد التنفيذ بالفعل. انتظر اكتمالها قبل البدء من جديد.',
          'An export job is already running. Wait for it to finish before starting again.',
        ),
      });
      return;
    }

    if (!acquireExportLock(job.id)) {
      res.status(409).json({
        error: requestText(
          'هناك مهمة تصدير قيد التنفيذ بالفعل. انتظر اكتمالها قبل البدء من جديد.',
          'An export job is already running. Wait for it to finish before starting again.',
        ),
      });
      return;
    }

    try {
      resetActiveCompositionMetadata(job);
      syncExportProject(job);
    } catch (error) {
      releaseExportLock(job.id);
      console.error('[export] failed to reset active composition metadata', error);
      res.status(500).json({
        error: requestText(
          'تعذر تحديث بيانات التركيب النشط قبل بدء التصدير. أعد المحاولة.',
          'Could not refresh the active composition before starting the export. Try again.',
        ),
      });
      return;
    }

    renderJobs.set(job.id, job);
    res.json({
      jobId: job.id,
      mode: job.tweakInstruction ? 'tweak' : 'full',
      targetDuration,
      fps: job.fps,
      aspectRatio: job.aspectRatio,
      totalScenes: scenes.length,
      totalDurationSec: scenes.reduce((total, scene) => total + scene.durationSec, 0),
      outputFile: path.relative(PROJECT_ROOT, renderOutputPath(job)),
      title: job.title || null,
      outputName: job.outputName || null,
    });
  });

  app.post('/api/export/cancel', (req: Request, res: Response) => {
    const cancelBody = (req.body || {}) as { jobId?: unknown; uiLanguage?: unknown };
    const cancelText = (ar: string, en: string) =>
      normalizeUiLanguage(cancelBody.uiLanguage ?? requestUiLanguage(req)) === 'en' ? en : ar;
    const requestedJobId =
      typeof cancelBody.jobId === 'string' ? String(cancelBody.jobId) : '';
    const activeJobId = activeExportLock?.jobId || '';
    if (!activeJobId || (requestedJobId && requestedJobId !== activeJobId)) {
      res.status(404).json({
        error: cancelText(
          'لا توجد عملية تصدير قيد التنفيذ لإيقافها.',
          'There is no active export job to cancel.',
        ),
      });
      return;
    }

    const jobId = cancelActiveExport(
      cancelText(
        'تم إيقاف عملية التصدير بواسطة المستخدم.',
        'Export was cancelled by the user.',
      ),
    );
    res.json({ ok: true, jobId });
  });

  app.get('/api/export/stream/:jobId', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const job = renderJobs.get(jobId);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    if (!job) {
      res.write(
        `event: error\ndata: ${JSON.stringify({
          message: requestUiText(
            req,
            'لم يتم العثور على مهمة تصدير.',
            'Export job was not found.',
          ),
        })}\n\n`,
      );
      res.end();
      return;
    }

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const sendEvent = (eventName: string, payload: Record<string, unknown>) => {
      if (closed) return;
      const safePayload =
        typeof payload.message === 'string'
          ? { ...payload, message: redactSecretText(payload.message) }
          : payload;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(safePayload)}\n\n`);
    };
    const sendLog = (
      step: ExportStepId,
      level: 'info' | 'success' | 'warn' | 'error',
      message: string,
    ) => sendEvent('log', { step, level, message: redactSecretText(message) });
    const sendStep = (
      step: ExportStepId,
      status: 'pending' | 'active' | 'completed' | 'error',
      progress: number,
    ) => sendEvent('step', { step, status, progress });
    const tr = (ar: string, en: string) => uiText(job, ar, en);

    const buildTimings = () =>
      job.scenes.map((scene, index) => ({
        index: index + 1,
        id: scene.id,
        durationInFrames: sceneDurationInFrames(scene, job.fps),
        generatedComponent: scene.generatedComponent,
      }));

    const emitComplete = () => {
      const timings = buildTimings();
      sendEvent('complete', {
        jobId: job.id,
        totalFrames: timings.reduce((total, timing) => total + timing.durationInFrames, 0),
        totalDurationSec: job.scenes.reduce((total, scene) => total + scene.durationSec, 0),
        fps: job.fps,
        timings,
        outputFile: job.outputFile || null,
        outputName: job.outputName || null,
        title: job.title || null,
        outputUrl: job.status === 'completed' ? `/api/render/output/${job.id}` : null,
        fileSizeBytes: job.outputSize ?? null,
        fallbackUsed:
          job.fallbackUsed === true || (job.fallbackScenes?.length ?? 0) > 0,
        fallbackReason: job.fallbackReason || null,
        fallbackScenes: normalizeFallbackSceneNumbers(
          job.fallbackScenes,
          job.scenes.length,
        ),
      });
    };

    if (job.status === 'completed') {
      emitComplete();
      res.end();
      return;
    }
    if (job.status === 'cancelled') {
      sendEvent('cancelled', {
        jobId: job.id,
        message: job.error || tr('تم إيقاف عملية التصدير.', 'Export was cancelled.'),
      });
      res.end();
      return;
    }
    if (job.status === 'error') {
      sendEvent('error', {
        message: job.error || tr('فشلت عملية التصدير.', 'Export failed.'),
      });
      res.end();
      return;
    }
    if (job.status === 'rendering') {
      sendLog(
        'render',
        'info',
        tr(
          'مهمة التصدير قيد التنفيذ بالفعل — في انتظار اكتمالها...',
          'The export job is already running — waiting for it to finish...',
        ),
      );
      const poll = setInterval(() => {
        if (job.status === 'completed') {
          clearInterval(poll);
          emitComplete();
          if (!closed) res.end();
        } else if (job.status === 'cancelled') {
          clearInterval(poll);
          sendEvent('cancelled', {
            jobId: job.id,
            message: job.error || tr('تم إيقاف عملية التصدير.', 'Export was cancelled.'),
          });
          if (!closed) res.end();
        } else if (job.status === 'error') {
          clearInterval(poll);
          sendEvent('error', {
            message: job.error || tr('فشلت عملية التصدير.', 'Export failed.'),
          });
          if (!closed) res.end();
        }
      }, 500);
      req.on('close', () => clearInterval(poll));
      return;
    }

    job.status = 'rendering';
    exportStreamEmitters.set(job.id, sendEvent);

    const runPipeline = async () => {
      try {
        await runExportJobPipeline(job, {
          keys: resolveApiKeys(req),
          onStep: sendStep,
          onLog: sendLog,
          onEvent: sendEvent,
          onComplete: emitComplete,
        });
      } finally {
        if (!closed) res.end();
      }
    };

    void runPipeline();
  });

  app.post('/api/render/start', async (req: Request, res: Response) => {
    const body = (req.body || {}) as RenderJobBody;
    const requestLanguage = normalizeUiLanguage(body.uiLanguage);
    const requestText = (ar: string, en: string) => (requestLanguage === 'en' ? en : ar);
    if (exportLockIsActive()) {
      res.status(409).json({
        error: requestText(
          'هناك مهمة تصدير قيد التنفيذ بالفعل. انتظر اكتمالها قبل البدء من جديد.',
          'An export job is already running. Wait for it to finish before starting again.',
        ),
      });
      return;
    }

    const built = buildRenderJob(body, resolveApiKeys(req));
    if (!built.ok) {
      res.status(built.status).json({ error: built.error });
      return;
    }
    const { job, topic } = built;

    // Prepare voiceover audio and project state exactly like the original route.
    const prepared = await prepareRenderJobForRender(job, topic);
    renderJobs.set(job.id, job);
    res.json({
      jobId: job.id,
      fps: job.fps,
      totalScenes: job.scenes.length,
      generatedAudio: prepared.generatedAudio,
      audioPrepared: true,
      totalDurationSec: job.scenes.reduce((total, scene) => total + scene.durationSec, 0),
      dataFile: path.relative(PROJECT_ROOT, DATA_FILE),
      outputFile: path.relative(PROJECT_ROOT, renderOutputPath(job)),
      title: job.title || null,
      outputName: job.outputName || null,
      usage: prepared.usage,
      usageSummary: buildUsageResponse(),
    });
  });

  app.get('/api/render/output/:jobId', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '').trim();
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(jobId)) {
      res.status(400).json({ error: 'معرّف مهمة التصيير غير صالح.' });
      return;
    }
    const job = renderJobs.get(jobId);
    const outputPath = path.resolve(job?.outputPath || path.join(OUT_DIR, `${jobId}.mp4`));
    if (!isPathInside(OUT_DIR, outputPath)) {
      res.status(403).json({ error: 'مسار ملف التصيير خارج مجلد الإخراج المسموح.' });
      return;
    }

    if (!fs.existsSync(outputPath)) {
      res.status(404).json({ error: 'ملف التصيير غير موجود بعد.' });
      return;
    }

    res.sendFile(outputPath);
  });

  app.get('/api/render/status/:jobId', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const job = renderJobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'لم يتم العثور على مهمة التصيير.' });
      return;
    }
    res.json({
      jobId: job.id,
      status: job.status,
      outputFile: job.outputFile || null,
      outputName: job.outputName || null,
      title: job.title || null,
      outputUrl: job.status === 'completed' ? `/api/render/output/${job.id}` : null,
      error: job.error || null,
    });
  });

  app.get('/api/render/stream/:jobId', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const job = renderJobs.get(jobId);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    if (!job) {
      res.write(`event: error\ndata: ${JSON.stringify({ message: 'لم يتم العثور على مهمة التصيير.' })}\n\n`);
      res.end();
      return;
    }

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const sendEvent = (eventName: string, payload: Record<string, unknown>) => {
      if (closed) return;
      const safePayload =
        typeof payload.message === 'string'
          ? { ...payload, message: redactSecretText(payload.message) }
          : payload;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(safePayload)}\n\n`);
    };

    const sendLog = (
      step: 'script' | 'voices' | 'sync' | 'render',
      level: 'info' | 'success' | 'warn' | 'error',
      message: string,
    ) => {
      sendEvent('log', { step, level, message: redactSecretText(message) });
    };
    const tr = (ar: string, en: string) => uiText(job, ar, en);

    const buildTimings = () => {
      let cursorFrame = 0;
      return job.scenes.map((scene, index) => {
        const frames = sceneDurationInFrames(scene, job.fps);
        const startFrame = cursorFrame;
        cursorFrame += frames;
        return { index: index + 1, id: scene.id, startFrame, durationInFrames: frames };
      });
    };
    let timings = buildTimings();
    let totalDurationSec = job.scenes.reduce((acc, s) => acc + s.durationSec, 0);
    let totalFrames = Math.round(totalDurationSec * job.fps);

    const refreshTimings = () => {
      timings = buildTimings();
      totalDurationSec = job.scenes.reduce((acc, s) => acc + s.durationSec, 0);
      totalFrames = timings.reduce((total, timing) => total + timing.durationInFrames, 0);
    };

    const emitComplete = () => {
      refreshTimings();
      sendEvent('complete', {
        jobId: job.id,
        totalFrames,
        totalDurationSec,
        fps: job.fps,
        timings,
        outputFile: job.outputFile || null,
        outputName: job.outputName || null,
        title: job.title || null,
        outputUrl: job.status === 'completed' ? `/api/render/output/${job.id}` : null,
        fileSizeBytes: job.outputSize ?? null,
      });
    };

    if (job.status === 'completed') {
      emitComplete();
      res.end();
      return;
    }

    if (job.status === 'error') {
      sendEvent('error', {
        message: job.error || tr('فشلت عملية التصيير.', 'Render failed.'),
      });
      res.end();
      return;
    }

    if (job.status === 'rendering') {
      sendLog(
        'render',
        'info',
        tr(
          'مهمة التصيير قيد التنفيذ بالفعل — في انتظار اكتمالها...',
          'The render job is already running — waiting for it to finish...',
        ),
      );
      const poll = setInterval(() => {
        if (job.status === 'completed') {
          clearInterval(poll);
          emitComplete();
          if (!closed) res.end();
        } else if (job.status === 'error') {
          clearInterval(poll);
          sendEvent('error', {
            message: job.error || tr('فشلت عملية التصيير.', 'Render failed.'),
          });
          if (!closed) res.end();
        }
      }, 500);
      req.on('close', () => clearInterval(poll));
      return;
    }

    job.status = 'rendering';

    const runPipeline = async () => {
      try {
        await runRenderJobPipeline(job, {
          onStep: (event) => sendEvent('step', { ...event }),
          onLog: sendLog,
          onEvent: sendEvent,
          onComplete: emitComplete,
        });
      } finally {
        if (!closed) res.end();
      }
    };

    void runPipeline();
  });

  // REST API (/api/v1) + MCP server (/mcp) reuse the exact same core functions as
  // the dashboard routes above through the shared studioCore adapter.
  const apiConfig = resolveApiConfig(process.env, {
    projectRoot: PROJECT_ROOT,
    host: HOST,
    port: PORT,
  });
  const apiLogger = createApiLogger(apiConfig.logLevel);
  apiRuntime = createStudioApiRuntime({
    app,
    core: studioCore,
    config: apiConfig,
    logger: apiLogger,
    version: readPackageVersion(),
  });
  apiLogger.info(
    `REST API: http://${HOST}:${PORT}/api/v1 · MCP: ${
      apiConfig.mcpEnabled ? 'POST /mcp + GET /mcp/sse' : 'disabled'
    } · concurrency: ${apiConfig.maxConcurrentRenders} · DATA_DIR: ${apiConfig.dataDir}`,
  );
  if (apiConfig.apiKey) {
    apiLogger.info(
      'API_KEY is set: /api/v1 (except /health) and /mcp require "Authorization: Bearer <API_KEY>".',
    );
  }

  const distDir = path.join(DASHBOARD_DIR, 'dist');
  const dashboardDisabled = !isDashboardUiEnabled();
  const useBuiltDashboard =
    !dashboardDisabled && IS_PROD && fs.existsSync(path.join(distDir, 'index.html'));
  if (dashboardDisabled) {
    apiLogger.info('Dashboard UI disabled (ZOEDIT_DASHBOARD=0); serving the REST API and MCP only.');
    app.get('*', (_req: Request, res: Response) => {
      res.status(404).json({
        error: 'Not found. The dashboard UI is disabled (ZOEDIT_DASHBOARD=0); use /api/v1 or /mcp.',
      });
    });
  } else if (useBuiltDashboard) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    if (IS_PROD) {
      console.warn(
        '[dashboard] production build assets are missing; starting the Vite dev server so the first launch still works.',
      );
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: DASHBOARD_DIR,
      server: { middlewareMode: true, host: HOST, port: PORT },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  if (!IS_LOOPBACK_BIND) {
    console.warn(
      `[security] HOST=${HOST} is not loopback. The dashboard and Remotion Studio will be reachable from other machines; use an SSH tunnel instead whenever possible.`,
    );
  }
  dashboardHttpServer = app.listen(PORT, HOST, () => {
    console.log(`Zoedit Studio server listening on http://${HOST}:${PORT}`);
    console.log(`Remotion project: ${PROJECT_ROOT}`);
  });
  dashboardHttpServer.on('upgrade', proxyStudioUpgrade);
}

void startServer();
