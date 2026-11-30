import { useState } from 'react';
import { BrainCircuit, Film, Mic, Palette } from 'lucide-react';
import { useI18n } from '../i18n';
import type {
  AiModelOption,
  AiProviderId,
  AiProviderOption,
  AiScriptModelId,
  BrandKit,
  CaptionAnimationStyle,
  CaptionColors,
  ElevenLabsVoice,
  EmptyVoiceoverBehavior,
  RenderProjectSnapshot,
  ScriptLanguage,
  SfxConfig,
  TtsVoice,
  UserAsset,
  VoiceoverConfig,
} from '../types/studio';
import { AgentDirectorPanel } from './AgentDirectorPanel';
import { AudioPanel } from './AudioPanel';
import { ThemeBrandPanel } from './ThemeBrandPanel';
import { DirectorScriptPanel } from './DirectorScriptPanel';
import { MediaLibraryPanel } from './MediaLibraryPanel';

type SideTabId = 'director' | 'audio' | 'colors' | 'exports';

interface StudioSidePanelProps {
  providers: AiProviderOption[];
  models: AiModelOption[];
  selectedAiProvider: AiProviderId;
  onChangeAiProvider: (provider: AiProviderId) => void;
  selectedAiModel: AiScriptModelId;
  onChangeAiModel: (model: AiScriptModelId) => void;
  onOpenSettings: () => void;
  masterPrompt: string;
  onChangeMasterPrompt: (value: string) => void;
  userAssets: UserAsset[];
  onChangeUserAssets: (assets: UserAsset[]) => void;
  brandKit: BrandKit;
  onChangeBrandKit: (next: BrandKit) => void;
  voiceover: VoiceoverConfig;
  onChangeVoiceover: (next: VoiceoverConfig) => void;
  voices: TtsVoice[];
  loadingVoices: boolean;
  onRefreshVoices: (options?: { refresh?: boolean }) => void;
  onVoiceImported: (voice: ElevenLabsVoice) => void;
  sfx: SfxConfig;
  onChangeSfx: (next: SfxConfig) => void;
  captionsEnabled: boolean;
  onChangeCaptionsEnabled: (value: boolean) => void;
  captionStyle: CaptionAnimationStyle;
  onChangeCaptionStyle: (value: CaptionAnimationStyle) => void;
  captionColors: CaptionColors;
  onChangeCaptionColors: (next: CaptionColors) => void;
  captionBottomOffset: number;
  onChangeCaptionBottomOffset: (value: number) => void;
  captionSize: number;
  onChangeCaptionSize: (value: number) => void;
  voiceoverScript: string;
  onChangeVoiceoverScript: (value: string) => void;
  onGenerateVoiceoverScript: (options?: { rephrase?: boolean }) => void;
  isGeneratingScript?: boolean;
  scriptError?: string | null;
  scriptNotice?: string | null;
  videoIdea: string;
  onChangeVideoIdea: (value: string) => void;
  onGenerateMasterPrompt: (mode: 'prompt' | 'both') => void;
  isGeneratingPrompt?: boolean;
  promptError?: string | null;
  promptNotice?: string | null;
  targetDuration: string;
  emptyScriptPreference: EmptyVoiceoverBehavior;
  onChangeEmptyScriptPreference: (value: EmptyVoiceoverBehavior) => void;
  apiBaseUrl: string;
  sessionToken: string;
  historyKey: number;
  videoLanguage: ScriptLanguage;
  onRestoreProject?: (snapshot: RenderProjectSnapshot) => void | Promise<void>;
  disabled?: boolean;
}

export function StudioSidePanel({
  providers,
  models,
  selectedAiProvider,
  onChangeAiProvider,
  selectedAiModel,
  onChangeAiModel,
  onOpenSettings,
  masterPrompt,
  onChangeMasterPrompt,
  userAssets,
  onChangeUserAssets,
  brandKit,
  onChangeBrandKit,
  voiceover,
  onChangeVoiceover,
  voices,
  loadingVoices,
  onRefreshVoices,
  onVoiceImported,
  sfx,
  onChangeSfx,
  captionsEnabled,
  onChangeCaptionsEnabled,
  captionStyle,
  onChangeCaptionStyle,
  captionColors,
  onChangeCaptionColors,
  captionBottomOffset,
  onChangeCaptionBottomOffset,
  captionSize,
  onChangeCaptionSize,
  voiceoverScript,
  onChangeVoiceoverScript,
  onGenerateVoiceoverScript,
  isGeneratingScript = false,
  scriptError = null,
  scriptNotice = null,
  videoIdea,
  onChangeVideoIdea,
  onGenerateMasterPrompt,
  isGeneratingPrompt = false,
  promptError = null,
  promptNotice = null,
  targetDuration,
  emptyScriptPreference,
  onChangeEmptyScriptPreference,
  apiBaseUrl,
  sessionToken,
  historyKey,
  videoLanguage,
  onRestoreProject,
  disabled = false,
}: StudioSidePanelProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<SideTabId>('director');

  const tabs: Array<{ id: SideTabId; label: string; icon: typeof Mic }> = [
    { id: 'director', label: t('المخرج الذكي', 'AI Director'), icon: BrainCircuit },
    { id: 'audio', label: t('الصوت و TTS', 'Audio & TTS'), icon: Mic },
    { id: 'colors', label: t('الثيم والعلامة', 'Theme & Brand'), icon: Palette },
    { id: 'exports', label: t('التصدير والكاش', 'Exports & Cache'), icon: Film },
  ];

  return (
    <div className="flex h-full min-h-0 min-w-0 w-full max-w-full flex-col gap-2">
      <div
        role="tablist"
        aria-label={t('أقسام لوحة التحكم', 'Control panel sections')}
        className="grid shrink-0 grid-cols-2 gap-0.5 rounded-xl border border-white/[0.08] bg-[#0B0E14] p-1"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[10px] font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-sky-500/12 text-sky-100 ring-1 ring-inset ring-sky-400/30'
                  : 'text-slate-500 hover:bg-white/5 hover:text-slate-200'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-sky-300' : ''}`} />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-1 pe-0.5">
      {activeTab === 'director' ? (
        <div className="space-y-3">
          <AgentDirectorPanel
            providers={providers}
            models={models}
            selectedAiProvider={selectedAiProvider}
            onChangeAiProvider={onChangeAiProvider}
            selectedAiModel={selectedAiModel}
            onChangeAiModel={onChangeAiModel}
            onOpenSettings={onOpenSettings}
            apiBaseUrl={apiBaseUrl}
            sessionToken={sessionToken}
            disabled={disabled}
          />
          <DirectorScriptPanel
            masterPrompt={masterPrompt}
            onChangeMasterPrompt={onChangeMasterPrompt}
            videoIdea={videoIdea}
            onChangeVideoIdea={onChangeVideoIdea}
            onGenerateMasterPrompt={onGenerateMasterPrompt}
            isGeneratingPrompt={isGeneratingPrompt}
            promptError={promptError}
            promptNotice={promptNotice}
            targetDuration={targetDuration}
            userAssets={userAssets}
            onChangeUserAssets={onChangeUserAssets}
            apiBaseUrl={apiBaseUrl}
            sessionToken={sessionToken}
            voiceoverScript={voiceoverScript}
            onChangeVoiceoverScript={onChangeVoiceoverScript}
            onGenerateVoiceoverScript={onGenerateVoiceoverScript}
            isGeneratingScript={isGeneratingScript}
            scriptError={scriptError}
            scriptNotice={scriptNotice}
            voiceoverEnabled={voiceover.enabled}
            disabled={disabled}
          />
        </div>
      ) : null}

      {activeTab === 'audio' ? (
        <AudioPanel
          voiceover={voiceover}
          onChangeVoiceover={onChangeVoiceover}
          voices={voices}
          loadingVoices={loadingVoices}
          onRefreshVoices={onRefreshVoices}
          onVoiceImported={onVoiceImported}
          apiBaseUrl={apiBaseUrl}
          sessionToken={sessionToken}
          sfx={sfx}
          onChangeSfx={onChangeSfx}
          captionsEnabled={captionsEnabled}
          onChangeCaptionsEnabled={onChangeCaptionsEnabled}
          brandKit={brandKit}
          captionStyle={captionStyle}
          onChangeCaptionStyle={onChangeCaptionStyle}
          captionColors={captionColors}
          onChangeCaptionColors={onChangeCaptionColors}
          captionBottomOffset={captionBottomOffset}
          onChangeCaptionBottomOffset={onChangeCaptionBottomOffset}
          captionSize={captionSize}
          onChangeCaptionSize={onChangeCaptionSize}
          emptyScriptPreference={emptyScriptPreference}
          onChangeEmptyScriptPreference={onChangeEmptyScriptPreference}
          videoLanguage={videoLanguage}
          disabled={disabled}
        />
      ) : null}

      {activeTab === 'colors' ? (
        <ThemeBrandPanel
          brandKit={brandKit}
          onChangeBrandKit={onChangeBrandKit}
          disabled={disabled}
        />
      ) : null}

      {activeTab === 'exports' ? (
        <MediaLibraryPanel
          apiBaseUrl={apiBaseUrl}
          sessionToken={sessionToken}
          refreshKey={historyKey}
          onRestoreProject={onRestoreProject}
          disabled={disabled}
        />
      ) : null}
      </div>
    </div>
  );
}
