import de from './de.json';
import en from './en.json';

export type Language = 'de' | 'en';
export type MessageKey = keyof typeof de;
export type Translate = (key: MessageKey, values?: Readonly<Record<string, string | number>>) => string;

const messages: Record<Language, Record<MessageKey, string>> = { de, en };

export const translator = (language: Language): Translate => (key, values = {}) =>
  messages[language][key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
