import { textOf } from '../i18n';
import { ApiError } from './api';
import type { CheckoutIssue, PlaceKind, PublicPricing, QuoteLine } from './types';
import { opensText, som } from './format';

export type ErrorKind = 'PRICE' | 'CLOSED' | 'UNAVAILABLE' | 'PHONE' | 'NETWORK' | 'AUTH' | 'LIMIT' | 'NO_TAXI' | 'NO_PICKUP' | 'NO_COURIER' | 'CASH' | 'VALIDATION' | 'OTHER';
export interface Described {
  kind: ErrorKind;
  message: string;
  retryable: boolean;
  currentLines?: QuoteLine[];
  currentTotalSom?: number;
  currentDeliveryFeeSom?: number | null;
  /** The fee model the server uses now: the cart is re-priced with it, so a second tap sends the right total. */
  pricing?: PublicPricing;
  unavailableIds?: string[];
}

/** One place that turns every backend refusal into a customer message and the action the screen should take. */
export function describeCheckoutError(e: unknown, kind?: PlaceKind | null): Described {
  const t = textOf(kind);
  if (!(e instanceof ApiError)) return { kind: 'OTHER', message: t('Kutilmagan xatolik. Qayta urinib ko‘ring.'), retryable: true };
  const d = (e.details ?? {}) as { currentLines?: QuoteLine[]; currentTotalSom?: number; currentDeliveryFeeSom?: number | null; pricing?: PublicPricing; issues?: CheckoutIssue[] };
  switch (e.code) {
    case 'NARX_OZGARGAN':
      return {
        kind: 'PRICE', retryable: true,
        message: t('Narxlar o‘zgargan. Yangi jami: {total}. Buyurtma yaratilmadi va pul olinmadi.', { total: d.currentTotalSom !== undefined ? som(d.currentTotalSom) : t('savatni ko‘ring') }),
        ...(d.currentLines ? { currentLines: d.currentLines } : {}),
        ...(d.currentTotalSom !== undefined ? { currentTotalSom: d.currentTotalSom } : {}),
        ...(d.currentDeliveryFeeSom !== undefined ? { currentDeliveryFeeSom: d.currentDeliveryFeeSom } : {}),
        ...(d.pricing ? { pricing: d.pricing } : {}),
      };
    case 'MAHSULOT_MAVJUD_EMAS':
      return {
        kind: 'UNAVAILABLE', retryable: false, message: t('Savatdagi mahsulotlardan biri hozir mavjud emas. Savatni yangilang.'),
        unavailableIds: (d.issues ?? []).flatMap(i => (i.kind === 'PRODUCT_UNAVAILABLE' ? [i.productId] : [])),
      };
    case 'RESTORAN_BUYURTMA_QABUL_QILMAYDI':
      return { kind: 'CLOSED', retryable: false, message: t('Restoran hozir buyurtma qabul qilmayapti (pauza). Birozdan keyin urinib ko‘ring.') };
    case 'RESTORAN_YOPIQ': {
      const next = (d.issues ?? []).flatMap(i => (i.kind === 'RESTAURANT_CLOSED' ? [i.opensNext] : []))[0] ?? null;
      return { kind: 'CLOSED', retryable: false, message: t('Restoran hozir yopiq. {opens}.', { opens: opensText(next) }) };
    }
    case 'TAKSI_XIZMATI_MAVJUD_EMAS':
      return { kind: 'NO_TAXI', retryable: true, message: t('Hozir yetkazib beradigan kuryer yo‘q. Birozdan keyin urinib ko‘ring; pul olinmadi.') };
    case 'RESTORAN_OLIB_KETISH_MANZILI_YOQ':
      return { kind: 'CLOSED', retryable: false, message: t('Restoran hozircha buyurtma qabul qila olmaydi. Keyinroq urinib ko‘ring.') };
    case 'RESTORAN_TOLOV_QABUL_QILMAYDI':
      return { kind: 'CLOSED', retryable: false, message: t('Restoran hozircha to‘lov qabul qila olmaydi. Keyinroq urinib ko‘ring; pul olinmadi.') };
    case 'TOLOV_YOPIQ':
      return { kind: 'CLOSED', retryable: false, message: t('Buyurtma qabul qilish hozircha yopiq. Keyinroq urinib ko‘ring; pul olinmadi.') };
    case 'KOP_TOLANMAGAN_BUYURTMA':
      return { kind: 'LIMIT', retryable: false, message: t('To‘lanmagan buyurtmangiz bor. Avval uni to‘lang yoki bekor qiling, keyin yangisini bering.') };
    case 'OLIB_KETISH_MAVJUD_EMAS':
      return { kind: 'NO_PICKUP', retryable: false, message: t('Bu restoranda hozir o‘zingiz olib ketish mumkin emas. Yetkazish usulini tanlang; buyurtma yaratilmadi va pul olinmadi.') };
    case 'PIYODA_YETKAZISH_MAVJUD_EMAS':
      return { kind: 'OTHER', retryable: false, message: t('Bu restoran piyoda yetkazmaydi. Boshqa yetkazish usulini tanlang; buyurtma yaratilmadi va pul olinmadi.') };
    case 'HOZIR_KURYER_YOQ':
      return { kind: 'NO_COURIER', retryable: true, message: t('Hozir bo‘sh kuryer yo‘q. Olib ketish yoki piyoda yetkazishni tanlashingiz mumkin; pul olinmadi.') };
    case 'KURYER_MAVJUD_EMAS':
      return { kind: 'NO_COURIER', retryable: true, message: t('DS kuryer xizmati hozircha o‘chiq. Boshqa yetkazish usulini tanlang; pul olinmadi.') };
    case 'KURYER_ZONA_TASHQARISIDA':
      return { kind: 'NO_COURIER', retryable: false, message: t('Manzil DS kuryer zonasidan tashqarida. Boshqa yetkazish usulini tanlang; pul olinmadi.') };
    case 'KURYER_NUQTA_KERAK':
      return { kind: 'VALIDATION', retryable: false, message: t('Yetkazish narxini hisoblash uchun xaritada manzil nuqtasini belgilang.') };
    case 'NAQD_TOLOV_YOPIQ':
      return { kind: 'CASH', retryable: false, message: t('Naqd to‘lov hozircha o‘chirilgan. Karta orqali to‘lang.') };
    case 'NAQD_SUMMA_JUDA_KATTA':
      return { kind: 'CASH', retryable: false, message: t('Bu summa naqd to‘lov uchun juda katta. Karta orqali to‘lang yoki savatni kamaytiring.') };
    case 'KOP_NAQD_BUYURTMA':
      return { kind: 'CASH', retryable: false, message: t('Sizda tugallanmagan naqd buyurtmalar bor. Ular yetkazilgach yangisini bera olasiz.') };
    case 'MIJOZ_BLOKLANGAN':
      return { kind: 'OTHER', retryable: false, message: t('Hisobingiz bo‘yicha hozircha buyurtma berib bo‘lmaydi. Aniqlashtirish uchun «Yordam» bo‘limiga yozing.') };
    case 'NAQD_MUMKIN_EMAS':
      return { kind: 'CASH', retryable: false, message: t('Bu buyurtmani naqd to‘lovga o‘tkazib bo‘lmaydi.') };
    case 'BUYURTMA_OZGARGAN':
      return { kind: 'OTHER', retryable: false, message: t('Buyurtma holati o‘zgardi. Yangi holatini ko‘ring.') };
    case 'PHONE_REQUIRED':
      return { kind: 'PHONE', retryable: false, message: t('Telefon raqamini kiriting.') };
    case 'BUYURTMA_SUMMASI_JUDA_KATTA':
      return { kind: 'VALIDATION', retryable: false, message: t('Buyurtma summasi juda katta. Savatni kamaytiring.') };
    case 'ADDRESS_NOT_FOUND':
      return { kind: 'VALIDATION', retryable: false, message: t('Saqlangan manzil topilmadi. Manzilni qayta tanlang.') };
    case 'Validation failed':
      return { kind: 'VALIDATION', retryable: false, message: t('Kiritilgan ma’lumotlarni tekshiring (telefon yoki manzil noto‘g‘ri).') };
    case 'TOO_MANY_REQUESTS':
      return { kind: 'LIMIT', retryable: true, message: e.retryAfterSeconds ? t('Juda ko‘p urinish. {n} soniyadan keyin qayta urinib ko‘ring.', { n: e.retryAfterSeconds }) : t('Juda ko‘p urinish. Birozdan keyin qayta urinib ko‘ring.') };
    case 'UNAUTHENTICATED':
    case 'NO_TELEGRAM':
      return { kind: 'AUTH', retryable: false, message: t('Seans tugagan. Ilovani Telegram ichidan qayta oching.') };
    case 'NETWORK':
      return { kind: 'NETWORK', retryable: true, message: t('Internet aloqasi yo‘q yoki server javob bermadi. Buyurtma yaratilgan bo‘lishi mumkin — qayta urinsangiz takroriy buyurtma bo‘lmaydi.') };
    default:
      return { kind: 'OTHER', retryable: e.status >= 500, message: e.status >= 500 ? t('Serverda xatolik. Birozdan keyin qayta urinib ko‘ring.') : t('Amalni bajarib bo‘lmadi.') };
  }
}
