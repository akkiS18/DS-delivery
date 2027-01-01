/** The Uzbek sentence for a refused call: the codes of Calls.kt that this program can meet. */
const T: Record<string, string> = {
  STALE: 'Buyurtma holati özgardi: kimdir sizdan oldin bosdi. Heç narsa qilinmadi.', INVALID_STATE: 'Buyurtma holati özgardi: kimdir sizdan oldin bosdi. Heç narsa qilinmadi.',
  ORDER_PROBLEMS: 'Menyuda muammo bor (narx yoki taom özgargan). Buni restoran hal qiladi.', RESTAURANT_CLOSED: 'Restoran hozir yopiq: qabul qilib bölmaydi.',
  TIMED_OUT: 'Javob vaqti ötib ketgan. Heç narsa qilinmadi.', REJECT_REASON_REQUIRED: 'Rad etiş sababini tanlang.', COURIER_REQUIRED: 'Kuryerni tanlang.',
  COURIER_NOT_FOUND: 'Tanlangan kuryer topilmadi.', COURIER_INACTIVE: 'Bu kuryer faol emas.', COURIER_BLOCKED: 'Bu kuryer bloklangan.',
  NO_COMPANY: 'Mos faol kompaniya topilmadi (kompaniyada ilova logini bölişi va u faol bölişi kerak).',
  ADDRESS_LOCKED: 'Bu buyurtmaning manzilini endi özgartirib bölmaydi.', FEE_ON_CARD: 'Yöl haqi kartadan tölangan: yangi narxni tizim hisoblay olmaydi.',
  NOT_ON_WAY: 'Haydovçi hali yölga çiqmagan. «Yöq, hali bormagan»ni tanlang.', NO_PRICE: 'Bu joyga narx hisoblab bölmadi. Yölga yaqinroq belgilang.',
  PRICE_CHANGED: 'Narx özgardi. Yangi narxni mijozga ayting.', POINT_INVALID: 'Nuqta notöğri. Xaritadan qayta belgilang.', ACTION_INVALID: 'Amal notöğri.',
  NOT_FOUND: 'Topilmadi. Röyxat yangilandi.', CUSTOMER_DELETED: 'Mijoz hisobini öçirgan: unga yozib bölmaydi.', TEXT_INVALID: 'Xabar 1–1000 belgi bölsin.',
  CHAT_CLOSED: 'Bu suhbat yopilgan.', CHAT_NOT_ALLOWED: 'Bu suhbatga yozib bölmaydi.', CHAT_TOO_MANY: 'Juda köp xabar. Biroz kuting.', CHAT_LIMIT: 'Juda köp xabar. Biroz kuting.', CHAT_STALE: 'Bu qönğiroq söroviga allaqaçon javob berilgan.',
  INVALID_TARGET: 'Bu administratorga ötkazib bölmaydi.', NOTE_INVALID: 'Izoh 10 dan 300 belgigaça bölsin.', ALREADY_STRUCK: 'Bu buyurtma uçun ogohlantiriş berilgan.', ORDER_INVALID: 'Buyurtma kodi notöğri.', CHANGED: 'Holat allaqaçon özgargan. Yangilandi.',
  // the checkout's own refusals (Yangi buyurtma)
  RESTORAN_YOPIQ: 'Restoran hozir yopiq.', RESTORAN_BUYURTMA_QABUL_QILMAYDI: 'Restoran hozir buyurtma olmayapti (vaqtinça yopilgan).', MAHSULOT_MAVJUD_EMAS: 'Taomlardan biri hozir sotuvda yöq. Uni olib taşlang.',
  NARX_OZGARGAN: 'Narx özgardi. Yangi summani mijozga aytib, qayta bosing.', NAQD_TOLOV_YOPIQ: 'Bu mijozga naqd tölov yopiq. Kartani tanlang.', NAQD_SUMMA_JUDA_KATTA: 'Summa naqd uçun juda katta. Kartani tanlang.',
  KOP_NAQD_BUYURTMA: 'Mijozning tugamagan naqd buyurtmasi bor. Kartani tanlang.', KOP_TOLANMAGAN_BUYURTMA: 'Mijozning tölanmagan buyurtmasi bor. Avval öşa tölansin yoki bekor qilinsin.', MIJOZ_BLOKLANGAN: 'Mijoz bloklangan.',
  HOZIR_KURYER_YOQ: 'Hozir liniyada kuryer yöq. Olib ketişni tanlaş mumkin.', KURYER_MAVJUD_EMAS: 'DS kuryer hozir mavjud emas.', KURYER_NUQTA_KERAK: 'Kuryer uçun manzilni xaritada belgilang.', KURYER_ZONA_TASHQARISIDA: 'Bu manzilga kuryer narxi yöq.',
  PIYODA_YETKAZISH_MAVJUD_EMAS: 'Bu manzilga restoran özi olib bormaydi.', OLIB_KETISH_MAVJUD_EMAS: 'Bu restorandan olib ketiş yopiq.', TOLOV_YOPIQ: 'Buyurtma qabul qiliş hozir yopiq.', RESTORAN_TOLOV_QABUL_QILMAYDI: 'Restoranda faol karta yöq.',
  RESTORAN_OLIB_KETISH_MANZILI_YOQ: 'Restoranning manzili kiritilmagan.', TAKSI_XIZMATI_MAVJUD_EMAS: 'Hozir böş taksi xizmati yöq.', XARIDOR_TOPILMADI: 'Mijoz topilmadi.', PHONE_REQUIRED: 'Mijozning telefon raqamini yozing.', ADMIN_BUYURTMA_YOPIQ: 'Serverda bu bölim yopiq.',
  // money (Pul)
  ORDER_NOT_LINKABLE: 'Bu buyurtmani endi tiklab bölmaydi: holati özgargan yoki 3 soatdan oşgan. Mijozga pulini qaytaring.', MONEY_ALREADY_HANDLED: 'Bu pul allaqaçon hal qilingan.',
  NOTHING_TO_PAY: 'Bu kun uçun ötkaziladigan summa yöq.', ALREADY_PAID: 'Bu kun allaqaçon ötkazilgan deb belgilangan. Yangilandi.', FUTURE_DAY: 'Kelajak kuni uçun belgilab bölmaydi.', NOTHING_DUE: 'Tölanişi kerak komissiya qolmagan.',
  REFERENCE_INVALID: 'Kvitansiya raqami notöğri: 4–64 belgi, içida raqam bölsin.', REFERENCE_USED: 'Bu kvitansiya boşqa qaytarişga yozilgan. Har ötkazma bitta qaytarişni isbotlaydi.', NOT_POOL: 'Bu qaytarişni restoran yuboradi.',
  CARD_NUMBER_INVALID: 'Karta raqami notöğri: bitta raqamni qayta tekşiring.', HOLDER_INVALID: 'Karta egasining ismi notöğri.', CARD_TAKEN: 'Bu karta tizimda allaqaçon bor.', ALREADY_DECIDED: 'Bu karta allaqaçon hal qilingan. Yangilandi.',
  NO_POOL_CARD: 'Faol, tasdiqlangan DS kartasi yöq. Avval karta qöşib, tasdiqlang.', OPEN_PAYMENTS: 'Hozir tölanayotgan buyurtmalar bor. Taxminan 10 daqiqadan keyin qayta bosing.', MANUAL_MODE: 'Restoran tölovni qölda tasdiqlaş rejimida: avval uni öçiring.',
  AMOUNT_INVALID: 'Summa notöğri.', BALANCE_TOO_LOW: 'Hisobida bunça pul yöq. Yangi summani köring.', REQUEST_ID_USED: 'Bu amal allaqaçon yozilgan. Hisobni köring.', FALLBACK_NOT_FOUND: 'Taksi xarajati topilmadi.',
  RANGE_TOO_WIDE: 'Davr juda uzun: köpi bilan bir yil.',
  // couriers, restaurants, offers, places, settings
  NAME_INVALID: 'Nom juda qisqa yoki juda uzun.', PHONE_INVALID: 'Telefon raqami notöğri: +998 va 9 raqam.', TRANSPORT_INVALID: 'Transport turini tanlang.', CASH_LIMIT_INVALID: 'Naqd çegarasi 0 dan 10 000 000 sömgaça bölsin.',
  COURIER_EXISTS: 'Bu telefon raqamli kuryer allaqaçon bor.', VEHICLE_INFO_INVALID: 'Transport modeli, rangi yoki raqami juda uzun.', IMAGE_INVALID: 'Rasm formati notöğri yoki juda katta.', IMAGE_NOT_TRANSPARENT: 'Rasm foni olib taşlanmagan. Foni şaffof PNG yoki WebP tanlang.',
  DELIVERY_NOT_FOUND: 'Yetkaziş topilmadi.', CANNOT_REASSIGN: 'Bu buyurtmada kuryerni endi almaştirib bölmaydi.', CANNOT_MARK_LOST: 'Bu buyurtmani «Kuryer yöqoldi» deb belgilab bölmaydi: kuryer biriktirilmagan yoki yetkaziş yopilgan.', DELIVERY_STALE: 'Buyurtma holati özgargan. Yangilandi.',
  STRIKE_KIND_INVALID: 'Ogohlantiriş turini tanlang.', STRIKE_NOT_FOUND: 'Ogohlantiriş topilmadi. Röyxat yangilandi.', SHARE_INVALID: 'DS uluşi 0 dan 50 foizgaça bölsin.', SETTING_INVALID: 'Sozlama notöğri.', FORBIDDEN: 'Bu amalga ruxsatingiz yöq.',
  NO_CENTRE: 'Avval xaritada markaz zonasini çizing.', PRICE_INVALID: 'Narx yoki masofa ruxsat etilgan oraliqda emas.', RESTAURANT_NOT_FOUND: 'Faol restoran topilmadi.', ZONE_NOT_FOUND: 'Zona topilmadi. Röyxat yangilandi.', ZONE_NAME_EXISTS: 'Bunday nomli zona allaqaçon bor.',
  ADDRESS_INVALID: 'Manzilni yozing: kamida 3 belgi.', TELEGRAM_ID_INVALID: 'Telegram ID faqat raqamlardan iborat böladi.', TELEGRAM_TAKEN: 'Bu Telegram hisobi boşqa restoranga ulangan.', BAD_OPEN_DAY: 'Oçiladigan kun notöğri. Boşqa kunni tanlang.', REMOVAL_BLOCKED: 'Tugamagan iş bor: hozir olib bölmaydi.',
  COMPANY_EXISTS: 'Bunday nomli kompaniya allaqaçon bor.', DISH_INVALID: 'Tanlangan taom menyuda topilmadi. Röyxat yangilandi.', PROMO_NO_DISHES: 'Avval aksiya taomlarini tanlang.', NUMBER_INVALID: 'Son notöğri.', DATE_INVALID: 'Sana notöğri.', BANNER_NO_IMAGE: 'Avval slaydga rasm qöying.',
  TONE_INVALID: 'Fon rangini tanlang.', TEXT_TOO_LONG: 'Yozuv juda uzun.', KIND_INVALID: 'Joy turini tanlang.', OUT_OF_AREA: 'Bu nuqta xizmat hududidan taşqarida.', LANDMARK_EXISTS: 'Şu yerda bunday nomli joy allaqaçon bor.', LANDMARK_LIMIT: 'Joylar soni çegaraga yetgan.',
  PERCENT_INVALID: 'Foiz 1 dan 25 gaça bölsin.', BLOCKED: 'Hozir yoqib bölmaydi: sabablari yozilgan.', AUTH_REQUIRED: 'Qayta kiriş kerak.',
  ALREADY_RESOLVED: 'Murojaat allaqaçon hal qilingan.', NOT_RESOLVABLE: 'Bu holatni şu yerdan yopib bölmaydi.', GONE: 'Bu holat allaqaçon öz-özidan hal bölgan.',
};

export interface Failure { status: number; error: string | null; detail: string | null; retryAfterSeconds: number | null }

export function failText(f: Failure): string {
  if (f.status === 0) return 'Internet yöq. Qayta urinib köring.';
  if (f.status === 429) return f.retryAfterSeconds ? `Juda köp uriniş. ${Math.max(1, Math.ceil(f.retryAfterSeconds / 60))} daqiqadan keyin qayta urinib köring.` : 'Juda köp uriniş. Biroz kuting.';
  if (f.error === 'NOT_YOURS') return `Bu murojaatga ${f.detail ?? 'boşqa administrator'} javob beryapti.`;
  if (f.error === 'ALREADY_CLAIMED') return `Bu murojaatni allaqaçon ${f.detail ?? 'boşqa administrator'} oldi.`;
  if (f.error === 'ZONE_OVERLAP') return `«${f.detail ?? 'boşqa'}» zonasi bilan ustma-ust tuşyapti. Umumiy çegarada uning burçaklariga yaqin qöying: nuqta yopişadi.`;
  if (f.error === 'ZONE_SHAPE_INVALID') return f.detail === 'SELF_INTERSECTING' ? 'Zona çiziqlari kesişib qolgan.' : f.detail === 'TOO_SMALL' ? 'Zona juda kiçik.' : 'Zona şakli notöğri.';
  if (f.error && T[f.error]) return T[f.error]!;
  if (f.status === 400) return 'Malumot töliq emas yoki notöğri. Tekşirib, qayta bosing.';
  return f.status >= 500 ? 'Server xatosi. Birozdan keyin qayta urinib köring.' : 'Bajarilmadi.';
}
