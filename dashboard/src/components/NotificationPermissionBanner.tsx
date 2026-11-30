import { Bell, BellOff, X } from 'lucide-react';
import { useI18n } from '../i18n';
import type { NotificationPermissionState } from '../utils/notifications';

interface NotificationPermissionBannerProps {
  permission: NotificationPermissionState;
  onEnable: () => void;
  onDismiss: () => void;
}

export function NotificationPermissionBanner({
  permission,
  onEnable,
  onDismiss,
}: NotificationPermissionBannerProps) {
  const { t } = useI18n();
  if (permission === 'granted' || permission === 'unsupported') return null;

  const blocked = permission === 'denied';

  return (
    <div
      className={`inline-flex h-8 max-w-[220px] shrink-0 items-center gap-1 rounded-lg border px-1.5 text-[10px] font-semibold ${
        blocked
          ? 'border-amber-400/35 bg-amber-500/12 text-amber-100'
          : 'border-sky-400/35 bg-sky-500/12 text-sky-100'
      }`}
      title={
        blocked
          ? t(
              'إشعارات سطح المكتب محظورة — اسمح بها من إعدادات المتصفح.',
              'Desktop notifications are blocked — allow them in your browser settings.'
            )
          : t(
              'فعّل إشعارات سطح المكتب لتصلك رسالة عند اكتمال التصيير.',
              'Enable desktop notifications to get alerted when rendering completes.'
            )
      }
    >
      {blocked ? (
        <BellOff className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Bell className="h-3.5 w-3.5 shrink-0" />
      )}
      <button
        type="button"
        onClick={blocked ? undefined : onEnable}
        disabled={blocked}
        className="min-w-0 truncate px-0.5 text-start transition-colors hover:text-white disabled:cursor-default disabled:hover:text-inherit cursor-pointer disabled:opacity-80"
      >
        {blocked
          ? t('الإشعارات محظورة', 'Notifications blocked')
          : t('فعّل الإشعارات', 'Enable notifications')}
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('إخفاء', 'Dismiss')}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-current opacity-70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
