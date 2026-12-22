import { Markup } from 'telegraf';

/**
 * Coloured inline buttons (Bot API 9.4, `style`). Telegraf 4.16 has no type for the field but sends it as it is; a Telegram app that does not
 * know it draws the normal button. One meaning per colour in every bot screen:
 *   green = the confirming / good answer, red = refuse, stop, delete or cancel, blue = the main way on.
 * Navigation ("Orqaga", "Yangilash") and lists of equal choices stay plain, otherwise the colour says nothing.
 */
type CallbackButton = ReturnType<typeof Markup.button.callback>;
type WebAppButton = ReturnType<typeof Markup.button.webApp>;
export type ButtonStyle = 'success' | 'danger' | 'primary';

const paint = <B extends object>(button: B, style: ButtonStyle): B => ({ ...button, style });

export const okButton = (text: string, data: string): CallbackButton => paint(Markup.button.callback(text, data), 'success');
export const dangerButton = (text: string, data: string): CallbackButton => paint(Markup.button.callback(text, data), 'danger');
export const mainButton = (text: string, data: string): CallbackButton => paint(Markup.button.callback(text, data), 'primary');
export const mainWebAppButton = (text: string, url: string): WebAppButton => paint(Markup.button.webApp(text, url), 'primary');
