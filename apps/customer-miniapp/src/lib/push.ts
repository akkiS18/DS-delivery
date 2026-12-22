import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { useEffect } from 'react';
import { getLang, useLang } from '../i18n';
import { api } from './api';
import { isAndroidApp } from './platform';

/**
 * Order news outside the app (APK only): "Taomingiz tayyor" and "Kuryer yetib keldi" as Android notifications (OrderPushPlugin.java,
 * DsMessagingService.java). Nothing here runs in Telegram: there the bot writes to the customer. Every failure is silent: the order screen polls anyway.
 */
interface OrderPushPlugin {
  enable(o: { ask: boolean }): Promise<{ supported: boolean; on: boolean; token: string | null }>;
  setLanguage(o: { lang: string }): Promise<void>;
  takeOpenedOrder(): Promise<{ orderId: string | null }>;
  addListener(event: 'openOrder', fn: (e: { orderId: string }) => void): Promise<PluginListenerHandle>;
}
const OrderPush = registerPlugin<OrderPushPlugin>('OrderPush');

const ASKED = 'ds.pushAsked.v1';
const asked = (): boolean => { try { return localStorage.getItem(ASKED) === '1'; } catch { return true; } };

/** ask = the customer has just ordered: Android's question is shown once in this app's life, when the reason for it is on the screen. */
export async function enableOrderPush(ask: boolean, plugin: Pick<OrderPushPlugin, 'enable'> = OrderPush, send: (token: string) => Promise<unknown> = api.setPushToken): Promise<boolean> {
  const mayAsk = ask && !asked();
  try {
    const r = await plugin.enable({ ask: mayAsk });
    if (mayAsk && r.supported) { try { localStorage.setItem(ASKED, '1'); } catch { /* storage may be unavailable */ } }
    if (!r.on || !r.token) return false;
    await send(r.token);
    return true;
  } catch { return false; }
}

/** App start: keep the language and the token fresh, and open the order of the notification that was tapped. */
export function useOrderPush(signedIn: boolean, openOrder: (id: string) => void): void {
  const lang = useLang();
  useEffect(() => { if (isAndroidApp) void OrderPush.setLanguage({ lang: getLang() }).catch(() => {}); }, [lang]);
  useEffect(() => { if (isAndroidApp && signedIn) void enableOrderPush(false); }, [signedIn]);
  useEffect(() => {
    if (!isAndroidApp || !signedIn) return;
    let handle: PluginListenerHandle | null = null;
    let gone = false;
    void OrderPush.takeOpenedOrder().then(r => { if (!gone && r.orderId) openOrder(r.orderId); }, () => {});
    void OrderPush.addListener('openOrder', e => openOrder(e.orderId)).then(h => { if (gone) void h.remove(); else handle = h; }, () => {});
    return () => { gone = true; void handle?.remove(); };
  }, [signedIn, openOrder]);
}
