import type { Order, ShopChatRow, TicketRow } from './types';

/** Ready answers go to the customer, so they are in the spelling of the customer's app; they are put into the field, not sent. */
export function quickReplies(o: Order | null): string[] {
  const at = o?.stage === 'IN_PROGRESS' ? o.track.find(t => t.state === 'CURRENT')?.key : null;
  const first = !o || !at ? 'Assalomu alaykum! Eshitaman, qanday yordam kerak?'
    : at === 'ON_WAY' ? 'Buyurtmangiz yo‘lda, tez orada yetib boradi.'
      : at === 'READY' ? 'Buyurtmangiz tayyor, kuryer olib ketadi.'
        : at === 'ACCEPTED' ? 'Restoran buyurtmangizni tayyorlayapti.' : 'Buyurtmangizni ko‘ryapman, hozir tekshiraman.';
  return [first, 'Restoranga hozir qo‘ng‘iroq qilaman, biroz kuting.', 'Uzr, kutib qoldingiz.'];
}

/** Conversations with a restaurant first by what waits for us, then by time; what customers wrote about food is a list of its own (read only). */
export function splitShops(list: ShopChatRow[]): { ours: ShopChatRow[]; food: ShopChatRow[] } {
  const waits = (c: ShopChatRow): number => Number(c.unread > 0 || c.callWaiting);
  const by = (a: ShopChatRow, b: ShopChatRow): number => b.lastAt.localeCompare(a.lastAt);
  return { ours: list.filter(c => c.kind === 'DS').sort((a, b) => waits(b) - waits(a) || by(a, b)), food: list.filter(c => c.kind === 'FEEDBACK').sort(by) };
}
export const waitingShops = (list: ShopChatRow[]): number => list.filter(c => c.kind === 'DS' && (c.unread > 0 || c.callWaiting)).length;
export const hasOrder = (code: string | null | undefined): code is string => Boolean(code && code !== '—');
export const ticketPreview = (t: TicketRow): string => (t.lastFrom === 'ADMIN' ? `Siz: ${t.lastText}` : t.lastText);
