const UI_PREFERENCES_ENDPOINT = '/api/ui-preferences';
const UI_PREFERENCES_META_KEY = 'zoedit-studio-ui-prefs-meta-v1';
const RESET_PENDING_KEY = 'zoedit-studio-reset-pending-v1';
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
const PERSISTED_PREFERENCE_KEYS = new Set([
  ...UI_PREFERENCE_SUFFIXES.map((suffix) => `zoedit-studio-${suffix}`),
  ...UI_PREFERENCE_SUFFIXES.map((suffix) => `zof-studio-${suffix}`),
]);
const SYNC_POLL_MS = 750;
const SYNC_DEBOUNCE_MS = 250;
const MAX_RETRY_MS = 15_000;

type UiPreferencesStore = {
  version?: number;
  updatedAt?: number;
  values?: Record<string, unknown>;
};

type UiPreferencesResponse = {
  exists?: boolean;
  preferences?: UiPreferencesStore | null;
};

let replaceOnNextSave = false;

function isPersistedPreferenceKey(key: string): boolean {
  return PERSISTED_PREFERENCE_KEYS.has(key);
}

function sortedValues(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).sort(([left], [right]) => left.localeCompare(right)),
  );
}

export function collectPersistedPreferences(): Record<string, string> {
  const values: Record<string, string> = {};
  if (typeof window === 'undefined') return values;
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key || !isPersistedPreferenceKey(key)) continue;
      const value = window.localStorage.getItem(key);
      if (value !== null) values[key] = value;
    }
  } catch {
    // localStorage may be unavailable in private mode.
  }
  return sortedValues(values);
}

function readLocalUpdatedAt(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(UI_PREFERENCES_META_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { updatedAt?: unknown };
    const value = Number(parsed.updatedAt);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function writeLocalUpdatedAt(updatedAt: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      UI_PREFERENCES_META_KEY,
      JSON.stringify({ updatedAt: Math.max(0, Math.floor(updatedAt)) }),
    );
  } catch {
    // Best-effort local metadata only.
  }
}

function applyServerValues(values: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  for (const [key, value] of Object.entries(values)) {
    if (!isPersistedPreferenceKey(key) || typeof value !== 'string') continue;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Keep hydrating the remaining keys.
    }
  }
}

export async function hydrateUiPreferencesFromServer(): Promise<void> {
  if (typeof window === 'undefined') return;
  let resetPending = false;
  try {
    resetPending = window.localStorage.getItem(RESET_PENDING_KEY) === 'true';
  } catch {
    resetPending = false;
  }
  if (resetPending) {
    replaceOnNextSave = true;
    try {
      await fetch(UI_PREFERENCES_ENDPOINT, {
        method: 'DELETE',
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      });
    } catch {
      // The next save will replace the server copy even if deletion failed.
    }
    return;
  }

  try {
    const response = await fetch(UI_PREFERENCES_ENDPOINT, {
      cache: 'no-store',
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return;
    const data = (await response.json()) as UiPreferencesResponse;
    if (!data.exists || !data.preferences?.values) return;
    const serverUpdatedAt = Number(data.preferences.updatedAt) || 0;
    const localUpdatedAt = readLocalUpdatedAt();
    if (localUpdatedAt > serverUpdatedAt) return;
    applyServerValues(data.preferences.values);
    writeLocalUpdatedAt(serverUpdatedAt || Date.now());
  } catch {
    // The app still starts from localStorage when the server is unavailable.
  }
}

export function startUiPreferencesSync(): () => void {
  if (typeof window === 'undefined') return () => {};
  let lastSyncedSnapshot = '';
  let inFlight = false;
  let lastAttemptAt = 0;
  let retryDelay = 1000;
  let timer: number | null = null;

  const snapshot = () => JSON.stringify(collectPersistedPreferences());

  const flush = async (keepalive = false) => {
    if (inFlight) return;
    const values = collectPersistedPreferences();
    const nextSnapshot = JSON.stringify(values);
    if (!nextSnapshot || (nextSnapshot === lastSyncedSnapshot && !keepalive)) return;
    if (!keepalive && Date.now() - lastAttemptAt < retryDelay) return;

    const updatedAt = Date.now();
    writeLocalUpdatedAt(updatedAt);
    inFlight = true;
    lastAttemptAt = updatedAt;
    try {
      const response = await fetch(UI_PREFERENCES_ENDPOINT, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          values,
          updatedAt,
          replace: replaceOnNextSave,
        }),
        keepalive,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json().catch(() => null)) as
        | { preferences?: UiPreferencesStore }
        | null;
      const serverUpdatedAt = Number(data?.preferences?.updatedAt);
      writeLocalUpdatedAt(
        Number.isFinite(serverUpdatedAt) && serverUpdatedAt > 0
          ? serverUpdatedAt
          : updatedAt,
      );
      lastSyncedSnapshot = nextSnapshot;
      replaceOnNextSave = false;
      retryDelay = 1000;
    } catch {
      retryDelay = Math.min(MAX_RETRY_MS, retryDelay * 2);
    } finally {
      inFlight = false;
    }
  };

  const schedule = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      void flush();
    }, SYNC_DEBOUNCE_MS);
  };

  const checkForChanges = () => {
    const nextSnapshot = snapshot();
    if (nextSnapshot && nextSnapshot !== lastSyncedSnapshot) {
      writeLocalUpdatedAt(Date.now());
      schedule();
    }
  };

  const handleBeforeUnload = () => {
    const values = collectPersistedPreferences();
    const nextSnapshot = JSON.stringify(values);
    if (!nextSnapshot || nextSnapshot === lastSyncedSnapshot) return;
    const updatedAt = Date.now();
    writeLocalUpdatedAt(updatedAt);
    void fetch(UI_PREFERENCES_ENDPOINT, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        values,
        updatedAt,
        replace: replaceOnNextSave,
      }),
      keepalive: true,
    });
  };

  const interval = window.setInterval(checkForChanges, SYNC_POLL_MS);
  window.addEventListener('storage', checkForChanges);
  window.addEventListener('beforeunload', handleBeforeUnload);
  checkForChanges();

  return () => {
    window.clearInterval(interval);
    if (timer !== null) window.clearTimeout(timer);
    window.removeEventListener('storage', checkForChanges);
    window.removeEventListener('beforeunload', handleBeforeUnload);
  };
}
