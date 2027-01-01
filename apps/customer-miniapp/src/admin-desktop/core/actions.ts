import type { Order } from './types';

/** What one "Boşqariş" button says: the texts of ManageTexts (OrderManage.kt) with a short name for the panel. */
export interface ActionText { label: string; short: string; confirm: string; effect: string; final?: boolean; danger?: boolean }
const T: Record<string, ActionText> = {
  ACCEPT: { label: 'Restoran örniga qabul qiliş', short: 'Qabul qiliş', confirm: 'Ha, qabul qilaman', effect: 'Buyurtma restoran nomidan qabul qilinadi. Restoran ilovasida körinadi, mijozga xabar boradi.' },
  REJECT: { label: 'Restoran örniga rad etiş', short: 'Rad etiş', confirm: 'Ha, rad etaman', effect: 'Buyurtma rad etiladi, mijozga sababi bilan xabar boradi.', final: true, danger: true },
  VERIFY_PAYMENT: { label: 'Pulni tasdiqlaş', short: 'Pulni tasdiqlaş', confirm: 'Ha, pul keldi', effect: 'Bank xabari şu buyurtmaga mos kelgan. Tasdiqlasangiz, taom tayyorlaş boşlanadi.' },
  START_PREPARING: { label: 'Tayyorlaşni boşlaş', short: 'Tayyorlaş', confirm: 'Ha, boşlansin', effect: 'Restoran taom tayyorlayotgani belgilanadi.' },
  MARK_READY: { label: 'Tayyor', short: 'Tayyor', confirm: 'Ha, tayyor', effect: 'Taom tayyor deb belgilanadi. Taksi yoki kuryer şunga qarab yuriladi.' },
  SELF_DELIVERED: { label: 'Restoran özi yetkazdi', short: 'Restoran yetkazdi', confirm: 'Ha, yetkazildi', effect: 'Buyurtma yopiladi.', final: true },
  PICKED_UP: { label: 'Mijoz olib ketdi', short: 'Olib ketdi', confirm: 'Ha, olib ketdi', effect: 'Buyurtma yopiladi.', final: true },
  TAXI_ACCEPT: { label: 'Taksi qabul qildi', short: 'Taksi oldi', confirm: 'Ha, qabul qildi', effect: 'Taksi kompaniyasi söravni olgani belgilanadi.' },
  TAXI_SENT: { label: 'Haydovçi yuborildi', short: 'Haydovçi yölda', confirm: 'Ha, yuborildi', effect: 'Haydovçi yölda deb belgilanadi, mijozga xabar boradi.' },
  TAXI_DELIVERED: { label: 'Yetkazildi', short: 'Yetkazildi', confirm: 'Ha, yetkazildi', effect: 'Buyurtma yopiladi va taksi örniga siz tasdiqlaganingiz yozib qöyiladi.', final: true },
  COURIER_PICKED_UP: { label: 'Kuryer taomni oldi', short: 'Kuryer oldi', confirm: 'Ha, taomni oldi', effect: 'Kuryer taomni restorandan olgani belgilanadi.' },
  COURIER_DELIVERED: { label: 'Kuryer yetkazdi', short: 'Yetkazdi', confirm: 'Ha, yetkazildi', effect: 'Buyurtma yopiladi va kuryer hisob-kitobiga yoziladi.', final: true },
  ASSIGN_COURIER: { label: 'Kuryerga biriktiriş', short: 'Kuryerga', confirm: 'Ha, kuryerga ötkazaman', effect: 'Buyurtma tanlangan kuryerning ilovasiga tuşadi. Eski taksi sörovi bölsa bekor qilinadi.' },
  SWITCH_TO_TAXI: { label: 'Taksiga ötkaziş', short: 'Taksiga', confirm: 'Ha, taksiga ötkazaman', effect: 'Buyurtma tanlangan taksi kompaniyasiga yuboriladi. Eski kuryer yetkazişi bölsa yopiladi.' },
  BACK_TO_PREPARING: { label: 'Tayyorlanmoqda holatiga qaytariş', short: 'Tayyorlaşga qaytariş', confirm: 'Ha, qaytarsin', effect: 'Buyurtma «Tayyor» dan «Tayyorlanmoqda» holatiga qaytariladi.' },
  SHORTAGE_KEEP: { label: 'Mijoz qolganini oladi', short: 'Qolganini oladi', confirm: 'Ha, qolganini oladi', effect: 'Tugagan taom buyurtmadan olinadi. Karta bilan tölangan bölsa, farqi Pul bölimida qaytariş uçun turadi. Restoranga xabar boradi.' },
  SHORTAGE_CANCEL: { label: 'Mijoz bekor qildi', short: 'Bekor qildi', confirm: 'Ha, bekor qilaman', effect: 'Taom tugagani uçun butun buyurtma bekor qilinadi. Tölangan pul Pul bölimida qaytariş uçun turadi.', final: true, danger: true },
  SHORTAGE_PAID: { label: 'Farq puli keldi', short: 'Farq puli keldi', confirm: 'Ha, pul keldi', effect: 'Mijoz qöşgan taom uçun ötkazgan qöşimça pul kartaga tuşganini tasdiqlaysiz. Buyurtma yangilanadi.' },
  REOPEN_ORDER: { label: 'Buyurtmani qayta oçiş', short: 'Qayta oçiş', confirm: 'Ha, qayta oçaman', effect: 'Yakunlangan buyurtma «Tayyor» holatiga qaytadi. Şundan söng kuryer, taksi yoki holatni özgartiriş mumkin.' },
};
/** The address is changed on the map, not by /act; it only stands among the buttons. */
export const ADDRESS = 'ADDRESS';
const ADDRESS_TEXT: ActionText = { label: 'Manzil özgardi', short: 'Manzil özgardi', confirm: 'Mijoz rozi', effect: 'Yangi joyni xaritada belgilaysiz, narxni server hisoblaydi.' };

export const actionText = (a: string): ActionText | undefined => (a === ADDRESS ? ADDRESS_TEXT : T[a]);

/** The most likely next step first (it gets the big button), going back or closing by hand last. */
const ORDER = ['VERIFY_PAYMENT', 'ACCEPT', 'SHORTAGE_KEEP', 'SHORTAGE_PAID', 'START_PREPARING', 'TAXI_ACCEPT', 'TAXI_SENT', 'COURIER_PICKED_UP', 'MARK_READY', 'PICKED_UP', 'SELF_DELIVERED',
  'COURIER_DELIVERED', 'TAXI_DELIVERED', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI', ADDRESS, 'REJECT', 'SHORTAGE_CANCEL', 'BACK_TO_PREPARING', 'REOPEN_ORDER'];

/** Buttons of an order. Codes of a newer server that we have no text for are left out rather than shown raw. */
export function buttonsOf(o: Order, urgentKind: string | null): string[] {
  const list = o.adminActions.filter(a => T[a]);
  if (o.delivery.canChangeAddress) list.push(ADDRESS);
  // A ready order that nobody took needs a courier or a taxi, not "delivered".
  const first = urgentKind === 'READY_NO_TAXI' || urgentKind === 'TAXI_NEEDS_HELP' ? (o.delivery.mode === 'TAXI' ? ['SWITCH_TO_TAXI', 'ASSIGN_COURIER'] : ['ASSIGN_COURIER', 'SWITCH_TO_TAXI']) : [];
  const rank = (a: string): number => { const f = first.indexOf(a); return f >= 0 ? f - 10 : ORDER.indexOf(a); };
  return [...list].sort((a, b) => rank(a) - rank(b));
}

/** Why the administrator pressed it: always asked, kept in the audit. */
export const REASONS: ReadonlyArray<readonly [string, string]> = [['PHONE_CONFIRMED', 'Telefonda gaplaşdim'], ['APP_DOWN', 'Ilovasi işlamayapti'], ['CUSTOMER_SAID', 'Mijoz aytdi'], ['TAXI_SAID', 'Taksi aytdi'], ['OTHER', 'Boşqa sabab']];
export const REJECT_REASONS: ReadonlyArray<readonly [string, string]> = [['UNAVAILABLE', 'Taom qolmagan'], ['CLOSED', 'Restoran yopiq'], ['OTHER', 'Boşqa sabab']];

export interface Draft { reason: string | null; rejectReason: string | null; courierId: string | null; taxiCompanyId: string | null; fee: string; note: string }
export const EMPTY_DRAFT: Draft = { reason: null, rejectReason: null, courierId: null, taxiCompanyId: null, fee: '', note: '' };
export const FEE_MAX = 500_000;

/** What is still missing before the button may be pressed; null = ready. */
export function missingOf(action: string, o: Order, d: Draft): string | null {
  if (action === 'REJECT' && !d.rejectReason) return 'Rad etiş sababini tanlang';
  if (action === 'ASSIGN_COURIER' && !d.courierId) return 'Kuryerni tanlang';
  if (action === 'ASSIGN_COURIER' && o.delivery.mode !== 'COURIER' && d.fee && (!/^\d{1,7}$/.test(d.fee) || Number(d.fee) > FEE_MAX)) return 'Yöl haqi 0 dan 500 000 sömgaça bölsin';
  if (action === 'SWITCH_TO_TAXI' && !d.taxiCompanyId) return 'Taksi kompaniyasini tanlang';
  if (!d.reason) return 'Nega siz bosayotganingizni tanlang';
  return null;
}

/** expectedStatus is the status on this screen: the server refuses when somebody was faster. */
export function actBody(action: string, o: Order, d: Draft): Record<string, unknown> {
  const note = d.note.trim();
  return {
    action, expectedStatus: o.status, reason: d.reason,
    ...(note ? { note } : {}),
    ...(action === 'REJECT' ? { rejectReason: d.rejectReason } : {}),
    ...(action === 'ASSIGN_COURIER' ? { courierId: d.courierId, ...(o.delivery.mode !== 'COURIER' && d.fee ? { deliveryFeeSom: Number(d.fee) } : {}) } : {}),
    ...(action === 'SWITCH_TO_TAXI' ? { taxiCompanyId: d.taxiCompanyId } : {}),
  };
}
