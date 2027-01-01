import type { PlaceKind } from '../lib/types';

/**
 * Restaurant.kind = SHOP (owner request 2026-12-30): customers read "do‘kon" and "mahsulot", not "restoran" and "taom". Every text of the app is
 * written for a restaurant; for a shop two words are exchanged, and the endings stay right by themselves in all three languages
 * (restoranga -> do‘konga, ресторана -> магазина). Texts about cooking say something else: they are written out in SHOP_TEXT, by the usual key.
 */
export const shopUz = (key: string): string => SHOP_TEXT[key]?.uz ?? key
  .replace(/Restoran/g, 'Do‘kon').replace(/restoran/g, 'do‘kon').replace(/Taom/g, 'Mahsulot').replace(/taom/g, 'mahsulot');
export const shopRu = (key: string, ru: string): string => SHOP_TEXT[key]?.ru ?? ru.replace(/Ресторан/g, 'Магазин').replace(/ресторан/g, 'магазин');

export const isShop = (kind: PlaceKind | null | undefined): boolean => kind === 'SHOP';

/** uz absent = the exchanged words are fine; ru absent = the Russian text has no word about food. */
export const SHOP_TEXT: Record<string, { uz?: string; ru?: string }> = {
  // menu
  'Boshqa taomlar': { ru: 'Другие товары' },
  'Taomlar': { ru: 'Товары' },
  '{n} ta taom': { ru: 'Товаров: {n}' },
  'Bu toifada mahsulot yo‘q': { ru: 'В этой категории нет товаров' },
  'Hozircha taom yo‘q': { ru: 'Пока товаров нет' },
  'Menyuni ko‘rishingiz mumkin.': { uz: 'Mahsulotlarni ko‘rishingiz mumkin.', ru: 'Товары можно посмотреть.' },
  'Savatda boshqa restorandan mahsulotlar bor. Savatni tozalab, bu restorandan boshlaymizmi?': { uz: 'Savatda boshqa joydan mahsulotlar bor. Savatni tozalab, bu do‘kondan boshlaymizmi?', ru: 'В корзине есть товары из другого места. Очистить корзину и начать с этого магазина?' },
  'Restoranda ovqatlangan yoki buyurtma qilgan har kim baho bera oladi.': { uz: 'Do‘kondan xarid qilgan har kim baho bera oladi.', ru: 'Оценить может каждый, кто покупал в магазине.' },
  // basket and checkout
  'Restoran menyusidan taom tanlang': { uz: 'Do‘kondan mahsulot tanlang', ru: 'Выберите товары в магазине' },
  'Bu mahsulot mavjud emas — olib tashlang.': { ru: 'Этого товара нет в наличии — уберите его.' },
  'Bu taomlar endi menyuda yo‘q': { uz: 'Bu mahsulotlar endi sotuvda yo‘q', ru: 'Этих товаров больше нет в продаже' },
  '{n} ta taom endi menyuda yo‘q': { uz: '{n} ta mahsulot endi sotuvda yo‘q', ru: 'Товаров, которых больше нет в продаже: {n}' },
  'Savatdagi mahsulotlardan biri hozir mavjud emas. Savatni yangilang.': { ru: 'Одного из товаров в корзине сейчас нет в наличии. Обновите корзину.' },
  'Yana taom qo‘shish': { ru: 'Добавить ещё товар' },
  'Boshqa taom tanlash': { ru: 'Выбрать другой товар' },
  'Taom': { uz: 'Mahsulotlar', ru: 'Товары' },
  'Taomni qanday olasiz?': { uz: 'Buyurtmani qanday olasiz?' },
  'Taomni olganda': { uz: 'Buyurtmani olganda' },
  // the order
  'Tayyorlanmoqda': { uz: 'Yig‘ilmoqda', ru: 'Собирается' },
  'Taom tayyor': { uz: 'Buyurtma tayyor', ru: 'Заказ готов' },
  'Tasdiqlaganingizdan keyin restoran tayyorlashni boshlaydi.': { uz: 'Tasdiqlaganingizdan keyin do‘kon yig‘ishni boshlaydi.', ru: 'После вашего подтверждения магазин начнёт собирать заказ.' },
  'Oshxona': { uz: 'Yig‘ish', ru: 'Сборка' },
  'Taom tayyorlanyapti': { uz: 'Buyurtmangiz yig‘ilyapti', ru: 'Заказ собирают' },
  'Taom tayyorlanyapti. {sum}ni kassada berasiz.': { uz: 'Buyurtmangiz yig‘ilyapti. {sum}ni kassada berasiz.', ru: 'Заказ собирают. {sum} отдадите на кассе.' },
  'Taom tayyorlanyapti. {sum}ni taomni olganda naqd berasiz.': { uz: 'Buyurtmangiz yig‘ilyapti. {sum}ni buyurtmani olganda naqd berasiz.', ru: 'Заказ собирают. {sum} отдадите наличными при получении.' },
  '{name} buyurtmani qabul qilsa, taom tayyorlana boshlaydi': { uz: '{name} buyurtmani qabul qilsa, yig‘ishni boshlaydi', ru: 'Когда «{name}» примет заказ, его начнут собирать' },
  'Tasdiqlangach taom tayyorlana boshlaydi. Holat o‘zi yangilanadi.': { uz: 'Tasdiqlangach buyurtma yig‘ila boshlaydi. Holat o‘zi yangilanadi.', ru: 'После подтверждения заказ начнут собирать. Статус обновится сам.' },
  'Pulingiz keldi. Restoran qabul qilsa, taom tayyorlana boshlaydi.': { uz: 'Pulingiz keldi. Do‘kon qabul qilsa, buyurtma yig‘ila boshlaydi.', ru: 'Деньги пришли. Когда магазин примет заказ, его начнут собирать.' },
  'Taom hali tayyorlanmadi, hech narsa to‘lamaysiz.': { uz: 'Buyurtma hali yig‘ilmadi, hech narsa to‘lamaysiz.', ru: 'Заказ ещё не собирали, платить ничего не нужно.' },
  'Taom tayyorlanmaydi, hech narsa to‘lamaysiz.': { uz: 'Hech narsa to‘lamaysiz.', ru: 'Платить ничего не нужно.' },
  'Restoran buyurtmani vaqtida tasdiqlamadi. Taom tayyorlanmaydi, hech narsa to‘lamaysiz.': { uz: 'Do‘kon buyurtmani vaqtida tasdiqlamadi. Hech narsa to‘lamaysiz.', ru: 'Магазин не подтвердил заказ вовремя. Платить ничего не нужно.' },
  'Restoran buyurtmani bekor qildi: taom narxi o‘zgargan.': { ru: 'Магазин отменил заказ: цена товара изменилась.' },
  'Restoran buyurtmani bekor qildi: hozir tayyorlab bera olmaydi.': { uz: 'Do‘kon buyurtmani bekor qildi: hozir yig‘ib bera olmaydi.', ru: 'Магазин отменил заказ: сейчас не может его собрать.' },
  'Taomingiz tayyor': { uz: 'Buyurtmangiz tayyor' },
  'Taomni oldingizmi?': { uz: 'Buyurtmani oldingizmi?' },
  'Taomni oldim': { uz: 'Buyurtmani oldim' },
  'Taomni kutib oling': { uz: 'Buyurtmani kutib oling' },
  'Taomni oldi, sizga kelyapti': { uz: 'Buyurtmani oldi, sizga kelyapti' },
  'Taomga {sum} naqd berasiz': { ru: 'За товары отдадите {sum} наличными' },
  'Unga taom uchun {food}, yo‘l uchun {way} berasiz': { uz: 'Unga mahsulotlar uchun {food}, yo‘l uchun {way} berasiz', ru: 'Отдайте ему {food} за товары и {way} за доставку' },
  '{sum}ni taomni olganda naqd berasiz.': { uz: '{sum}ni buyurtmani olganda naqd berasiz.' },
  'Naqd ham bo‘ladi: {sum}ni taomni olganda berasiz.': { uz: 'Naqd ham bo‘ladi: {sum}ni buyurtmani olganda berasiz.', ru: 'Можно и наличными: отдадите {sum} при получении.' },
  'Taomlaringiz savatga qaytadi. O‘zgartirib, qayta yuborasiz.': { ru: 'Товары вернутся в корзину. Измените и отправите заново.' },
  'Boshqa taom tanlamoqchiman': { ru: 'Хочу выбрать другой товар' },
  // a good ran out
  'Taom tugabdi: javobingiz kerak': { ru: 'Товар закончился: нужен ваш ответ' },
  'Uzr so‘raymiz. Qolgan taomlar bor. Nima qilaylik?': { ru: 'Просим прощения. Остальные товары есть. Что делаем?' },
  'Menyudan taom qo‘shish': { uz: 'Boshqa mahsulot qo‘shish', ru: 'Добавить другой товар' },
  'Taom qo‘shish': { ru: 'Добавить товар' },
  'Faqat hozir sotuvda bor taomlar ko‘rinadi.': { ru: 'Показаны только товары, которые сейчас есть.' },
  'Bu buyurtmada 1+1 aksiya bor, shuning uchun qolgan taomlarni o‘zgartirib bo‘lmaydi: shu holicha olasiz yoki bekor qilasiz.': { ru: 'В этом заказе акция 1+1, поэтому остальные товары изменить нельзя: возьмите как есть или отмените.' },
  'Kamida bitta taom qolsin yoki menyudan boshqasini tanlang.': { uz: 'Kamida bitta mahsulot qolsin yoki boshqasini tanlang.', ru: 'Оставьте хотя бы один товар или выберите другой.' },
  'Tanlagan taomingiz hozir yo‘q. Boshqasini tanlang.': { ru: 'Выбранного товара сейчас нет. Выберите другой.' },
  'Bu buyurtmaga qo‘shimcha to‘lov qilib bo‘lmaydi. Arzonroq taom tanlang.': { ru: 'Доплатить за этот заказ нельзя. Выберите товар подешевле.' },
  'Naqd buyurtma uchun summa juda katta bo‘lib ketdi. Kamroq taom tanlang.': { ru: 'Для оплаты наличными сумма слишком большая. Выберите меньше товаров.' },
  // rating and messages
  'Yoqimli ishtaha!': { uz: 'Xaridingiz uchun rahmat!', ru: 'Спасибо за покупку!' },
  '{name} taomi qanday?': { uz: '{name} mahsulotlari qanday?', ru: 'Как вам товары из «{name}»?' },
  'Restoran taomini baholang': { uz: 'Do‘kon mahsulotlarini baholang', ru: 'Оцените товары магазина' },
  'Taomni baholang': { uz: 'Mahsulotlarni baholang', ru: 'Оцените товары' },
  'Taomni baholash': { uz: 'Mahsulotlarni baholash', ru: 'Оценка товаров' },
  'Taom yoqdimi?': { uz: 'Mahsulotlar yoqdimi?', ru: 'Вам понравились товары?' },
  'Noto‘g‘ri taom': { ru: 'Не тот товар' },
  'Mazasiz': { uz: 'Sifatsiz', ru: 'Плохое качество' },
  'Kech tayyorlandi': { uz: 'Kech yig‘ildi', ru: 'Долго собирали' },
  'taom haqida': { ru: 'о товаре' },
};
