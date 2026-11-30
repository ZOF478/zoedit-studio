import {createRoot} from 'react-dom/client';
import {I18nProvider} from './i18n.tsx';
import {hydrateUiPreferencesFromServer, startUiPreferencesSync} from './utils/uiPreferences.ts';
import './index.css';

const container = document.getElementById('root');

if (!container) {
  throw new Error('Zoedit Studio root element was not found.');
}

// #root already contains a fully styled dark splash. React replaces that markup
// atomically on the first commit, so there is no intermediate white paint or shift.
async function bootstrap() {
  if (!container) return;
  await hydrateUiPreferencesFromServer();
  const {default: App} = await import('./App.tsx');
  createRoot(container).render(
    <I18nProvider>
      <App />
    </I18nProvider>,
  );
  startUiPreferencesSync();
}

void bootstrap();
