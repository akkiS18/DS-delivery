export { RU } from './ru';

/**
 * Words whose generated Cyrillic spelling (translit.ts) is not what a native reader expects. Key = the Uzbek Latin text, value = the Cyrillic
 * text. Not yet reviewed as a whole by a native reader; add a line here instead of changing the rule for one word.
 */
export const UZ_CYRL_OVERRIDES: Record<string, string> = {
  'Ilovani Play Marketdan yuklash': 'Иловани Play Marketдан юклаш',
};
