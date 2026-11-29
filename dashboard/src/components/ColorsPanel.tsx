import { Palette } from 'lucide-react';
import { useI18n } from '../i18n';
import type { BrandKit } from '../types/studio';
import { ColorFormatPicker } from './ColorFormatPicker';

interface ColorsPanelProps {
  brandKit: BrandKit;
  onChangeBrandKit: (next: BrandKit) => void;
  disabled?: boolean;
}

export function ColorsPanel({
  brandKit,
  onChangeBrandKit,
  disabled = false,
}: ColorsPanelProps) {
  const { t } = useI18n();

  return (
    <section className="min-w-0 w-full max-w-full rounded-2xl border border-white/10 bg-[#0E121A] p-3.5 shadow-[0_18px_60px_-50px_rgba(56,189,248,0.7)]">
      <div className="mb-3.5 flex items-center gap-2.5">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-fuchsia-400/25 bg-fuchsia-500/12 text-fuchsia-200">
          <Palette className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-[13px] font-bold text-slate-100">
            {t('لوحة الألوان', 'Color palette')}
          </h2>
          <p className="mt-0.5 truncate text-[11px] leading-tight text-slate-500">
            {t(
              'ثلاثة ألوان هوية: الخلفية والأساسي والتمييز — مع تباين WCAG ذكي وأسطح مشتقة تلقائياً.',
              '3 brand anchors: background, primary, and accent — with smart WCAG contrast and auto-derived surfaces.'
            )}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <ColorFormatPicker
          label={t('الخلفية', 'Background')}
          value={brandKit.bgColor}
          onChange={(bgColor) => onChangeBrandKit({ ...brandKit, bgColor })}
          disabled={disabled}
          compact
        />
        <ColorFormatPicker
          label={t('الأساسي', 'Primary')}
          value={brandKit.primaryColor}
          onChange={(primaryColor) =>
            onChangeBrandKit({
              ...brandKit,
              primaryColor,
              textColor: primaryColor,
              secondaryColor: primaryColor,
            })
          }
          disabled={disabled}
          compact
        />
        <ColorFormatPicker
          label={t('التميز', 'Accent')}
          value={brandKit.accentColor}
          onChange={(accentColor) => onChangeBrandKit({ ...brandKit, accentColor })}
          disabled={disabled}
          compact
        />
      </div>
      <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
        {t(
          'ألوانك هي هوية العلامة: نشتق منها درجات أفتح وأغمق وأسطحاً هادئة، ونطبّق فحص WCAG ذكي يختار لوناً أمامياً عالي التباين لكل سطح (٤.٥:١ للنص و٣:١ للأيقونات والحدود).',
          'Your colors are the brand identity: we derive lighter/darker tones and calm surfaces, then apply smart WCAG pairing that picks a high-contrast foreground for every surface (4.5:1 for text, 3:1 for icons and borders).'
        )}
      </p>
    </section>
  );
}
