import { isAndroidApp } from './platform';
import { insideTelegram } from './telegram';

/**
 * "Put DS on the iPhone's home screen". An iPhone has no one-tap install: the customer presses Safari's own buttons, and Apple moved them twice, so the
 * guide starts from the button this very Safari shows. Everything is read from what the browser says about itself; a wrong guess only shows the wrong
 * picture, never blocks ordering.
 *
 *  menu27  Safari 27+: the page menu at the LEFT end of the address bar     menu26  Safari 26: three dots at its RIGHT end
 *  share   Safari 18 and older: the share button in the middle of the bottom bar
 *  top     iPad, and Chrome / other browsers on iOS: a share button at the top right
 *  inapp   a page opened inside Instagram, Telegram...: it cannot install, Safari has to be opened first
 *  android a phone browser on Android: the real app is on Play Market
 */
export type InstallKind = 'menu27' | 'menu26' | 'share' | 'top' | 'inapp' | 'android';

export interface Device { userAgent: string; touchPoints: number; standalone: boolean; telegramWebview: boolean }

/** An iPad calls itself a Mac; only its touch screen gives it away. */
const isIpad = (d: Device): boolean => /\biPad\b/.test(d.userAgent) || (/\bMacintosh\b/.test(d.userAgent) && d.touchPoints > 1);
export const isIos = (d: Device): boolean => /\b(?:iPhone|iPod)\b/.test(d.userAgent) || isIpad(d);

export function installKind(d: Device): InstallKind | null {
  if (d.standalone) return null; // already opened from its icon
  const ua = d.userAgent;
  if (/\bAndroid\b/i.test(ua)) return 'android';
  if (!isIos(d)) return null;
  if (d.telegramWebview || /Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|TikTok|\bLine\/|Snapchat|VKClient|OKApp/i.test(ua)) return 'inapp';
  if (/\b(?:CriOS|FxiOS|EdgiOS|OPiOS|OPT|YaBrowser)\//.test(ua)) return 'top';
  const safari = /\bVersion\/(\d+)/.exec(ua); // the iOS number itself is frozen since iOS 26, Safari's own is not
  if (!safari) return 'inapp'; // an app's built-in page: Safari always names its version
  if (isIpad(d)) return 'top';
  const v = Number(safari[1]);
  return v >= 27 ? 'menu27' : v === 26 ? 'menu26' : 'share';
}

function device(): Device {
  const w = window as unknown as { TelegramWebviewProxy?: unknown };
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    userAgent: nav.userAgent, touchPoints: nav.maxTouchPoints ?? 0, telegramWebview: w.TelegramWebviewProxy !== undefined,
    standalone: nav.standalone === true || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches),
  };
}

/** What to offer on this screen; null in the APK, in the Mini App, on a computer and in the installed web app. */
export const currentInstallKind = (): InstallKind | null => (typeof window === 'undefined' || isAndroidApp || insideTelegram() ? null : installKind(device()));

/** The web app opened from its icon on an iPhone: the page then reaches under the clock, like the APK (styles.css, [data-app]). */
export const isIosHomeScreenApp = (): boolean => { if (typeof window === 'undefined' || isAndroidApp || insideTelegram()) return false; const d = device(); return d.standalone && isIos(d); };

/** Names of the iPhone's own buttons, exactly as the phone writes them. iPhones have no Uzbek: here they are in Russian or in English. */
export type PhoneLang = 'ru' | 'en';
export const PHONE_WORDS: Record<PhoneLang, { share: string; home: string; add: string; browser: string }> = {
  ru: { share: '«Поделиться»', home: '«На экран „Домой“»', add: '«Добавить»', browser: '«Открыть в браузере»' },
  en: { share: '“Share”', home: '“Add to Home Screen”', add: '“Add”', browser: '“Open in browser”' },
};
export const phoneLang = (tag: string | undefined): PhoneLang => (/^en\b/i.test(tag ?? '') ? 'en' : 'ru');

/** Instagram's page may refuse the clipboard: then the old way, from a hidden field. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* below */ }
  const field = document.createElement('textarea');
  field.value = text; field.readOnly = true; field.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.appendChild(field);
  try { field.select(); field.setSelectionRange(0, text.length); return document.execCommand('copy'); } catch { return false; } finally { field.remove(); }
}
