import type { Settings } from '../app/settings';

export const SUPPORT_EMAIL = 'support@s0urced.com';

/** Opens in the browser of the phone, only after a tap. The app itself never goes online. */
export const privacyPolicy = (language: Settings['language']): string =>
  `https://s0urced.com${language === 'de' ? '/de' : ''}/privacy/#openofen`;
