export const DEFAULT_WATERMARK_SIZE = 100;
export const WATERMARK_SIZE_MIN = 70;
export const WATERMARK_SIZE_MAX = 150;

export function normalizeWatermarkSize(
  value: unknown,
  fallback = DEFAULT_WATERMARK_SIZE,
): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(
    WATERMARK_SIZE_MAX,
    Math.max(WATERMARK_SIZE_MIN, Math.round(numeric)),
  );
}
