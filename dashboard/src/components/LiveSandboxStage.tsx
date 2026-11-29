import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Maximize2, Shapes } from 'lucide-react';
import { useI18n } from '../i18n';
import { getVideoLanguage } from '../types/languages';
import type {
  BrandKit,
  CaptionAnimationStyle,
  CaptionColors,
  WatermarkPosition,
} from '../types/studio';
import {
  resolveCaptionColors,
  resolveCaptionStyle,
} from '../utils/captionColors';
import {
  SafeZoneOverlay,
  SafeZoneSwitcher,
  type SafeZoneMode,
} from './SafeZoneOverlay';
import {
  PREVIEW_ASPECT_RESOLUTIONS,
  PreviewStageShell,
} from './PreviewStageShell';

const SAMPLE_CAPTION_AR = 'هكذا سيظهر نص الترجمة في الفيديو';
const SAMPLE_CAPTION_EN = 'This is how your captions will look';

const WATERMARK_CORNER_STYLES: Record<WatermarkPosition, CSSProperties> = {
  'top-left': { top: '5%', left: '5%' },
  'top-right': { top: '5%', right: '5%' },
  'bottom-left': { bottom: '5%', left: '5%' },
  'bottom-right': { bottom: '5%', right: '5%' },
};

interface SandboxCaptionsProps {
  brandKit: BrandKit;
  captionStyle: CaptionAnimationStyle;
  captionColors: CaptionColors;
  captionBottomOffset: number;
  captionSize: number;
  enabled: boolean;
  rtl: boolean;
  sampleLanguage: string;
}

function SandboxCaptions({
  brandKit,
  captionStyle,
  captionColors,
  captionBottomOffset,
  captionSize,
  enabled,
  rtl,
  sampleLanguage,
}: SandboxCaptionsProps) {
  const resolvedStyle = resolveCaptionStyle(captionStyle);
  const text = sampleLanguage === 'ar' ? SAMPLE_CAPTION_AR : SAMPLE_CAPTION_EN;
  const words = text.split(' ');
  const scale = Math.min(1.5, Math.max(0.7, captionSize / 100));
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
    if (!enabled || resolvedStyle === 'static' || words.length === 0) return;
    const timer = window.setInterval(() => {
      setActiveIndex((previous) => (previous + 1) % words.length);
    }, 680);
    return () => window.clearInterval(timer);
  }, [enabled, resolvedStyle, words.length, text]);

  if (!enabled) return null;

  const colors = resolveCaptionColors(captionColors, brandKit);
  const highlightIndex =
    resolvedStyle === 'static' ? -1 : activeIndex % words.length;

  return (
    <div
      className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-[6%]"
      style={{ bottom: `${captionBottomOffset}%` }}
      dir={rtl ? 'rtl' : 'ltr'}
    >
      <div
        className="zoe-caption-pill inline-flex max-w-full items-center justify-center rounded-full px-3.5 py-2 backdrop-blur-sm sm:px-4"
        style={{
          backgroundColor: colors.background,
          border: `1px solid ${colors.text}33`,
          boxShadow: `0 14px 44px -20px ${colors.background}`,
          padding: `${Math.round(8 * scale)}px ${Math.round(14 * scale)}px`,
          maxWidth: `${Math.min(96, 88 * scale)}%`,
        }}
      >
        <p
          className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center font-extrabold leading-snug"
          style={{ fontSize: `calc(clamp(9px, 1.35vw, 16px) * ${scale})` }}
        >
          {words.map((word, index) => {
            const isActive = index === highlightIndex;
            return (
              <span
                key={`${text}-${index}`}
                className="zoe-caption-word inline-block"
                style={{
                  color: isActive ? colors.highlight : colors.text,
                  transform:
                    isActive && resolvedStyle === 'word-by-word'
                      ? 'translateY(-1px) scale(1.08)'
                      : 'translateY(0) scale(1)',
                  textShadow: isActive ? `0 0 16px ${colors.highlight}` : 'none',
                }}
              >
                {word}
              </span>
            );
          })}
        </p>
      </div>
    </div>
  );
}

interface LiveSandboxStageProps {
  aspectRatio: string;
  brandKit: BrandKit;
  captionStyle: CaptionAnimationStyle;
  captionColors: CaptionColors;
  captionBottomOffset: number;
  captionSize: number;
  captionsEnabled: boolean;
  watermarkEnabled: boolean;
  watermarkText: string;
  watermarkPosition: WatermarkPosition;
  respectSafeZone: boolean;
  enable25D: boolean;
  cleanBrollMode: boolean;
  language?: string;
  fps?: number;
  embedded?: boolean;
}

export function LiveSandboxStage({
  aspectRatio,
  brandKit,
  captionStyle,
  captionColors,
  captionBottomOffset,
  captionSize,
  captionsEnabled,
  watermarkEnabled,
  watermarkText,
  watermarkPosition,
  respectSafeZone,
  enable25D,
  cleanBrollMode,
  language = 'ar',
  fps = 60,
  embedded = false,
}: LiveSandboxStageProps) {
  const { t, isRtl } = useI18n();
  const [frameMode, setFrameMode] = useState<SafeZoneMode>('none');
  const resolution =
    PREVIEW_ASPECT_RESOLUTIONS[aspectRatio] ?? PREVIEW_ASPECT_RESOLUTIONS['9:16'];
  const isPortrait = aspectRatio === '9:16';

  useEffect(() => {
    if (!isPortrait && frameMode !== 'none') setFrameMode('none');
  }, [frameMode, isPortrait]);

  const background = brandKit.bgColor;
  const primary = brandKit.primaryColor;
  const accent = brandKit.accentColor;
  const languageMeta = getVideoLanguage(language);
  const isRtlLanguage = languageMeta.dir === 'rtl';
  const safeActive =
    isPortrait && (respectSafeZone || frameMode !== 'none');
  const safeGuideMode: SafeZoneMode = !isPortrait
    ? 'none'
    : frameMode !== 'none'
      ? frameMode
      : respectSafeZone
        ? 'universal'
        : 'none';
  const bottomZone = Math.min(40, Math.max(18, Math.round(captionBottomOffset)));
  const effectiveCaptionBottom = safeActive
    ? Math.max(captionBottomOffset, bottomZone)
    : captionBottomOffset;
  const contentInsetStyle: CSSProperties = safeActive
    ? { top: '10%', right: '14%', bottom: `${bottomZone}%`, left: '4%' }
    : { inset: 0 };
  const safeCornerStyles: Record<WatermarkPosition, CSSProperties> = {
    'top-left': { top: '12%', left: '6%' },
    'top-right': { top: '12%', right: '17%' },
    'bottom-left': { bottom: `${Math.min(80, bottomZone + 3)}%`, left: '6%' },
    'bottom-right': { bottom: `${Math.min(80, bottomZone + 3)}%`, right: '17%' },
  };
  const watermarkCorner =
    (safeActive ? safeCornerStyles : WATERMARK_CORNER_STYLES)[watermarkPosition] ??
    WATERMARK_CORNER_STYLES['top-left'];
  const watermarkScale = Math.min(
    1.5,
    Math.max(0.7, (brandKit.watermarkSize ?? 100) / 100),
  );

  return (
    <PreviewStageShell
      title={t('مساحة المعاينة الحية', 'Live sandbox')}
      icon={
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-300">
          <Shapes className="h-3.5 w-3.5" />
        </span>
      }
      metadata={
        <>
          {aspectRatio} · {fps}fps · {t('أشكال وحركة', 'Shapes & motion')}
        </>
      }
      aspectRatio={aspectRatio}
      embedded={embedded}
      actions={
        <>
          {isPortrait ? (
            <SafeZoneSwitcher mode={frameMode} onChange={setFrameMode} />
          ) : null}
          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#0B0E14] px-2.5 py-1 text-[10px] font-semibold text-slate-300">
            <Maximize2 className="h-3 w-3 text-slate-400" />
            {resolution.width}×{resolution.height}
          </span>
        </>
      }
    >
      <div
        className="relative h-full w-full overflow-hidden"
        style={{
          backgroundColor: background,
          direction: isRtl ? 'rtl' : 'ltr',
          perspective: enable25D ? '1300px' : undefined,
          perspectiveOrigin: '50% 45%',
        }}
      >
        <div
          className={`absolute inset-0 ${enable25D ? 'zoe-depth-far' : 'opacity-60'}`}
          style={{
            backgroundImage: `linear-gradient(${primary}16 1px, transparent 1px), linear-gradient(90deg, ${primary}16 1px, transparent 1px)`,
            backgroundSize: isPortrait ? '44px 44px' : '64px 64px',
          }}
        />
        <div
          className={`absolute inset-0 ${enable25D ? 'zoe-depth-mid' : ''}`}
          style={{
            background: `radial-gradient(circle at 50% 38%, ${accent}40 0%, transparent 58%), radial-gradient(circle at 18% 82%, ${primary}2e 0%, transparent 46%)`,
          }}
        />

        <div
          className="absolute"
          style={{
            ...contentInsetStyle,
            transformStyle: enable25D ? 'preserve-3d' : undefined,
          }}
        >
          <div
            className={`absolute inset-0 ${enable25D ? 'zoe-depth-mid' : ''}`}
            style={{ transformStyle: enable25D ? 'preserve-3d' : undefined }}
          >
          <div
            className="zoe-sandbox-orbit absolute left-1/2 top-1/2 rounded-full border"
            style={{
              width: '58%',
              aspectRatio: '1 / 1',
              borderColor: `${accent}66`,
              marginLeft: '-29%',
              marginTop: '-29%',
              animationDuration: '22s',
            }}
          >
            <span
              className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ backgroundColor: accent, boxShadow: `0 0 18px ${accent}` }}
            />
          </div>
          <div
            className="zoe-sandbox-orbit absolute left-1/2 top-1/2 rounded-full border border-dashed"
            style={{
              width: '40%',
              aspectRatio: '1 / 1',
              borderColor: `${primary}73`,
              marginLeft: '-20%',
              marginTop: '-20%',
              animationDirection: 'reverse',
              animationDuration: '14s',
            }}
          >
            <span
              className="absolute left-0 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ backgroundColor: primary }}
            />
          </div>

          <div
            className="zoe-sandbox-pulse absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
            style={{
              width: isPortrait ? '34%' : '26%',
              aspectRatio: '1 / 1',
              backgroundColor: primary,
              boxShadow: `0 0 0 12px ${accent}2e, 0 24px 70px ${accent}59`,
            }}
          >
            <div
              className="zoe-sandbox-spin h-1/2 w-1/2 rounded-[28%]"
              style={{
                backgroundColor: accent,
                borderRadius: '38% 62% 44% 56% / 52% 40% 60% 48%',
                animationDuration: '10s',
              }}
            />
          </div>
          </div>

          <div
            className={`absolute inset-0 ${enable25D ? 'zoe-depth-near' : ''}`}
            style={{ transformStyle: enable25D ? 'preserve-3d' : undefined }}
          >
          <div
            className="zoe-sandbox-float absolute rounded-[22%] border-2"
            style={{
              left: '12%',
              top: '15%',
              width: isPortrait ? '15%' : '11%',
              aspectRatio: '1 / 1',
              backgroundColor: `${primary}2e`,
              borderColor: accent,
              animationDuration: '6.4s',
            }}
          />

          <div
            className="zoe-sandbox-float absolute rounded-full border"
            style={{
              right: '10%',
              top: '20%',
              width: isPortrait ? '17%' : '12%',
              aspectRatio: '1 / 1',
              borderColor: primary,
              borderWidth: 5,
              backgroundColor: `${accent}1f`,
              animationDelay: '-2.1s',
              animationDuration: '7.6s',
            }}
          />

          <svg
            className="zoe-sandbox-float absolute"
            viewBox="0 0 100 100"
            style={{
              left: '13%',
              bottom: '20%',
              width: isPortrait ? '18%' : '13%',
              animationDelay: '-1.2s',
              animationDuration: '8.2s',
            }}
            aria-hidden="true"
          >
            <polygon
              points="50,8 94,86 6,86"
              fill={accent}
              stroke={primary}
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </svg>

          <div
            className="absolute flex items-end gap-2"
            style={{ right: '12%', bottom: '18%', height: '22%' }}
          >
            {[0.45, 0.75, 0.55, 1, 0.68].map((height, index) => (
              <span
                key={index}
                className="zoe-sandbox-bar block w-2.5 rounded-full sm:w-3.5"
                style={{
                  height: `${height * 100}%`,
                  backgroundColor: index % 2 === 0 ? primary : accent,
                  animationDelay: `${index * 0.16}s`,
                  transformOrigin: 'bottom',
                }}
              />
            ))}
          </div>

          <div
            className="zoe-sandbox-drift absolute h-2.5 w-2.5 rounded-full"
            style={{ left: '30%', top: '32%', backgroundColor: accent, animationDuration: '9s' }}
          />
          <div
            className="zoe-sandbox-drift absolute h-2 w-2 rounded-full"
            style={{
              right: '28%',
              top: '58%',
              backgroundColor: primary,
              animationDelay: '-3s',
              animationDuration: '11s',
            }}
          />
          <div
            className="zoe-sandbox-drift absolute h-3 w-3 rounded-full"
            style={{
              left: '62%',
              top: '24%',
              backgroundColor: accent,
              animationDelay: '-5s',
              animationDuration: '8s',
            }}
          />

          {cleanBrollMode ? null : (
            <>
              <div
                className="absolute left-1/2 top-[10%] -translate-x-1/2 rounded-full border px-3 py-1 text-[10px] font-black uppercase tracking-[0.24em]"
                style={{
                  borderColor: `${accent}59`,
                  backgroundColor: `${background}cc`,
                  color: primary,
                }}
              >
                {t('هندسة حركية', 'Kinetic geometry')}
              </div>

              <div
                className="absolute bottom-[9%] left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1.5 text-[10px] font-bold"
                style={{ backgroundColor: accent, color: background }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: background }}
                />
                {t('خلفية + أساسي + تمييز', 'Background + Primary + Accent')}
              </div>
            </>
          )}
          </div>
        </div>

        {watermarkEnabled && watermarkText.trim() ? (
          <div
            className="pointer-events-none absolute z-30"
            style={watermarkCorner}
            dir="auto"
          >
            <span
              className="inline-flex items-center whitespace-nowrap rounded-full border font-bold tracking-wide shadow-lg backdrop-blur-md"
              style={{
                borderColor: `${accent}66`,
                backgroundColor: `${background}cc`,
                color: brandKit.textColor,
                gap: `${Math.round(6 * watermarkScale)}px`,
                fontSize: `calc(clamp(8px, 1vw, 12px) * ${watermarkScale})`,
                padding: `${Math.round(4 * watermarkScale)}px ${Math.round(
                  10 * watermarkScale,
                )}px`,
              }}
            >
              <span
                className="shrink-0 rounded-full"
                style={{
                  backgroundColor: accent,
                  width: `${Math.round(6 * watermarkScale)}px`,
                  height: `${Math.round(6 * watermarkScale)}px`,
                }}
                aria-hidden="true"
              />
              {watermarkText}
            </span>
          </div>
        ) : null}

        <SandboxCaptions
          brandKit={brandKit}
          captionStyle={captionStyle}
          captionColors={captionColors}
          captionBottomOffset={effectiveCaptionBottom}
          captionSize={captionSize}
          enabled={captionsEnabled}
          rtl={isRtlLanguage}
          sampleLanguage={languageMeta.code}
        />

        {isPortrait ? (
          <SafeZoneOverlay mode={safeGuideMode} captionBottomOffset={bottomZone} />
        ) : null}
      </div>
    </PreviewStageShell>
  );
}
