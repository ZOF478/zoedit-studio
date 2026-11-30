import { Move } from 'lucide-react';
import { useI18n } from '../i18n';
import { SearchableSelect } from './SearchableSelect';
import {
  WATERMARK_POSITIONS,
  type WatermarkPosition,
} from '../types/studio';

const POSITION_LABELS: Record<WatermarkPosition, { ar: string; en: string }> = {
  'top-left': { ar: 'أعلى اليسار', en: 'Top-Left' },
  'top-right': { ar: 'أعلى اليمين', en: 'Top-Right' },
  'bottom-left': { ar: 'أسفل اليسار', en: 'Bottom-Left' },
  'bottom-right': { ar: 'أسفل اليمين', en: 'Bottom-Right' },
};

interface WatermarkPositionPickerProps {
  value: WatermarkPosition;
  onChange: (next: WatermarkPosition) => void;
  disabled?: boolean;
  className?: string;
}

export function WatermarkPositionPicker({
  value,
  onChange,
  disabled = false,
  className = '',
}: WatermarkPositionPickerProps) {
  const { t } = useI18n();

  return (
    <div
      title={t('موضع العلامة المائية', 'Watermark position')}
      className={`inline-flex min-w-0 shrink-0 items-center gap-1.5 text-[11px] text-slate-100 disabled:opacity-40 ${className}`}
    >
      <Move className="h-3.5 w-3.5 shrink-0 text-sky-300" />
      <SearchableSelect
        className="min-w-[130px] flex-1"
        options={WATERMARK_POSITIONS.map((position) => ({
          value: position,
          label: t(POSITION_LABELS[position].ar, POSITION_LABELS[position].en),
        }))}
        value={value}
        onChange={(next) => onChange(next as WatermarkPosition)}
        disabled={disabled}
        ariaLabel={t('موضع العلامة المائية', 'Watermark position')}
        searchPlaceholder={t('ابحث عن موضع...', 'Search positions...')}
        triggerClassName="py-1 text-[11px] font-semibold"
      />
    </div>
  );
}
