import { computed } from '@preact/signals';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Store } from '../app/store';
import type { Support } from '../app/support';
import { translator } from '../i18n';
import type { Language, Translate } from '../i18n';

export interface Ui {
  readonly store: Store;
  readonly support: Support;
  readonly language: { readonly value: Language };
  readonly t: Translate;
}

export function createUi(store: Store, support: Support): Ui {
  const language = computed<Language>(() => store.settings.value.language);
  const translate = computed(() => translator(language.value));
  // Reading the signals inside `t` re-renders every component when the language changes.
  return { store, support, language, t: (key, values) => translate.value(key, values) };
}

export const UiContext = createContext<Ui | null>(null);

export function useUi(): Ui {
  const ui = useContext(UiContext);
  if (ui === null) throw new Error('UiContext is missing');
  return ui;
}

export const mmss = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export const wallClock = (at: number, language: Language): string =>
  new Date(at).toLocaleTimeString(language === 'de' ? 'de' : undefined, { hour: '2-digit', minute: '2-digit' });
