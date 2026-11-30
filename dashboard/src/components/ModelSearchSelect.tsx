import {useCallback, useEffect, useMemo, useState} from 'react';
import {useI18n} from '../i18n';
import type {
  AiModelOption,
  AiProviderId,
  ProviderModelOption,
  ProviderModelsResponse,
} from '../types/studio';
import {SearchableSelect, type SearchableSelectOption} from './SearchableSelect';

interface ModelSearchSelectProps {
  apiBaseUrl: string;
  sessionToken: string;
  provider: AiProviderId;
  selectedModel: string;
  fallbackModels: AiModelOption[];
  onChangeModel: (modelId: string) => void;
}

type DisplayModel = Pick<ProviderModelOption, 'id' | 'label' | 'isFree' | 'note'>;

export function ModelSearchSelect({
  apiBaseUrl,
  sessionToken,
  provider,
  selectedModel,
  fallbackModels,
  onChangeModel,
}: ModelSearchSelectProps) {
  const {t} = useI18n();
  const [remoteModels, setRemoteModels] = useState<DisplayModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualModel, setManualModel] = useState('');

  const curated = useMemo<DisplayModel[]>(
    () =>
      fallbackModels
        .filter((model) => model.provider === provider)
        .map((model) => ({
          id: model.id,
          label: model.label,
          isFree: model.isFree,
          note: model.note,
        })),
    [fallbackModels, provider],
  );

  const loadModels = useCallback(
    async (refresh: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const headers: Record<string, string> = {};
        if (sessionToken) headers['x-zoedit-session'] = sessionToken;
        const res = await fetch(
          `${apiBaseUrl}/provider-models?provider=${encodeURIComponent(provider)}&refresh=${
            refresh ? 1 : 0
          }`,
          {headers},
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as ProviderModelsResponse;
        setRemoteModels(
          (data.models || []).map((model) => ({
            id: model.id,
            label: model.label,
            isFree: model.isFree,
            note: model.note,
          })),
        );
      } catch {
        setRemoteModels([]);
        setError(
          t(
            'تعذر جلب النماذج الحية — يتم استخدام القائمة الاحتياطية.',
            'Could not fetch live models — using the curated fallback list.',
          ),
        );
      } finally {
        setLoading(false);
      }
    },
    [apiBaseUrl, provider, sessionToken, t],
  );

  useEffect(() => {
    void loadModels(false);
  }, [loadModels]);

  const models = remoteModels.length > 0 ? remoteModels : curated;
  const options = useMemo<SearchableSelectOption[]>(() => {
    const mapped = models.map((model) => ({
      value: model.id,
      label: model.label,
      description: model.note,
      meta: model.id,
      isFree: model.isFree,
    }));
    if (selectedModel && !mapped.some((option) => option.value === selectedModel)) {
      return [
        {
          value: selectedModel,
          label: selectedModel,
          meta: selectedModel,
          isFree: selectedModel.endsWith(':free'),
        },
        ...mapped,
      ];
    }
    return mapped;
  }, [models, selectedModel]);

  const manualFooter = (
    <div className="flex min-w-0 items-center gap-1.5">
      <input
        type="text"
        dir="ltr"
        value={manualModel}
        onChange={(event) => setManualModel(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && manualModel.trim()) {
            event.preventDefault();
            onChangeModel(manualModel.trim());
            setManualModel('');
          }
        }}
        placeholder={t('Model ID يدوي...', 'Manual Model ID...')}
        className="w-full min-w-0 rounded-lg border border-white/10 bg-[#0B0E14] px-2.5 py-1.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
      />
      <button
        type="button"
        disabled={!manualModel.trim()}
        onClick={() => {
          onChangeModel(manualModel.trim());
          setManualModel('');
        }}
        className="shrink-0 rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1.5 text-[10px] font-semibold text-sky-100 hover:bg-sky-500/25 disabled:opacity-40 cursor-pointer"
      >
        {t('استخدام', 'Use')}
      </button>
    </div>
  );

  return (
    <SearchableSelect
      options={options}
      value={selectedModel}
      onChange={onChangeModel}
      placeholder={t('اختر نموذجاً', 'Select a model')}
      searchPlaceholder={t('ابحث عن نموذج...', 'Search models...')}
      emptyMessage={t('لا توجد نماذج مطابقة.', 'No matching models.')}
      pricing
      loading={loading}
      onRefresh={() => void loadModels(true)}
      refreshing={loading}
      footer={manualFooter}
      errorText={error}
      ariaLabel={t('بحث النماذج', 'Search models')}
    />
  );
}
