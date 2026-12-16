import { db } from '../lib/db.js';

/**
 * Owner request 2026-12-16: the menu of "Turon" (slug turon), taken from the restaurant's own online menu behind the QR on its tables
 * (zim-zim online menu, organization 673: https://menu-kafe.zim-zim.uz/673, read through its public API on 2026-12-16).
 * Names are turned from Cyrillic into the Latin spelling our other menus use; prices are the restaurant's own (the "Xizmat haqi 8 %"
 * on the table card is the hall service charge and is not added). Each line keeps the original name in a comment.
 * Idempotent: a category / dish that already exists (same name) is kept as it is, so a price the restaurant changed in its app stays.
 * Prints the plan unless --apply is given; nothing is written unless exactly one restaurant has the slug.
 *
 * Reading notes (check these with the restaurant):
 *  - Left out: 10 beers of the "BAR" group (Sarbast, Tuborg, Zatecky: no alcohol in the app), the 7 "IDISHLAR" packaging lines
 *    (Idish 2 000, 3 L 5 000, 5 L 8 000, shashlik idishlari 3 000 / 5 000 / 8 000, Bonka 1 L 5 000: how to charge them is open),
 *    and "STYX" 3 000 in Zakuska (name not readable).
 *  - The non-alcoholic BAR lines (Tarxun, Kompot) are put in "Ichimliklar".
 *  - Names that carried their price are renamed: "YAXNA ASSORTI 100/80/70" -> katta / o‘rta / kichik, "Tabaka 75" -> Tabaka,
 *    "PATIR 12000" -> Patir, "Bodom 20000" -> Bodom, "Bonute 2000" -> Bonute; "Pirojnoe 15" / "Pirojnoe 30" / "Pirojnoe" keep the price in
 *    brackets so the three stay apart.
 *  - Odd prices kept as printed: Red Bull 0,25 L 30 000 but 0,4 L 23 000; "Meva assorti 100" 100 000 but "Meva assorti katta" 80 000;
 *    Qaymoq 100 000; Ovoshnoy sho‘rva 60 000.
 *  - Guessed spellings: "КУЛ кг" -> Qo‘l, "Аччиксе" -> Achchiqse, "Серный пал" -> Serniy pal, "18+" (an energy drink) -> 18+ energetik.
 */
const APPLY = process.argv.includes('--apply');
const ACTOR = 'owner-menu-import-20261216';
const SLUG = 'turon';
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

type Dish = [name: string, priceSom: number, description?: string];

const MENU: Array<{ category: string; dishes: Dish[] }> = [
  { category: '1-taom', dishes: [
    ['Qaynatma sho‘rva (1 porsiya)', 40_000],  // КАЙНАТМА ШУРВА 1-П
    ['Qaynatma sho‘rva (0,7 porsiya)', 30_000],  // КАЙНАТМА ШУРВА 0.7П
    ['Tefteli sho‘rva (0,7 porsiya)', 30_000],  // Тефтели шўрва 0.7п
    ['Oq sho‘rva (1 porsiya)', 45_000],  // ОК ШУРВА 1П
    ['Achchiqse (1 porsiya)', 40_000],  // АЧЧИКСЕ 1-П
    ['Tefteli sho‘rva (1 porsiya)', 35_000],  // Тефтели шўрва 1п
    ['Lag‘mon', 40_000],  // ЛАГМОН
    ['Tuyoq sho‘rva (1 porsiya)', 130_000],  // Туёк шурва 1 п
    ['Qovurma lag‘mon', 40_000],  // КОВИРМА ЛАГМОН
    ['Grudinka (mol go‘shti, 1 porsiya)', 40_000],  // Грудинка 1порс (*МОЛ ГУШТИ *)
    ['Ovoshnoy sho‘rva (1 porsiya)', 60_000],  // ШУРВА ОВОШНИЙ 1П
    ['Bulyon', 5_000],  // БУЛЁН
    ['Tushonka sho‘rva (1 porsiya)', 45_000],  // Тушонка Шурва 1п
    ['Tuxum', 3_000],  // ТУХУМ
  ] },
  { category: '2-taom', dishes: [
    ['Jiz Ummakay (qo‘y go‘shti, 1 kg)', 280_000],  // Жиз Уммакай кг (куй гушт)
    ['Go‘shtli qo‘ziqorin (1 kg)', 280_000],  // Гуштли Кузикорин 1кг
    ['Qozon kabob (1 porsiya)', 80_000],  // КОЗОН КАБОБ 1п
    ['Baliq barbekyu', 80_000],  // Балик барбекю
    ['Vagora jiz (qo‘y go‘shti)', 225_000],  // Вагора жиз (куй гушти)
    ['Sazan baliq', 75_000],  // Сазан балик
    ['Tandir (qo‘y go‘shti, 1 kg)', 280_000],  // ТАНДИР КГ (КУЙ ГУШТИ)
    ['Tuxum barak', 8_000],  // Тухум барак
    ['Sho‘rva (1 kg)', 280_000],  // ШУРВА КГ
    ['Manti', 10_000],  // Манти
    ['Qo‘l (qo‘y go‘shti, 1 kg)', 225_000],  // КУЛ  кг (куй гушти)
    ['Xasip (1 kg)', 200_000],  // ХАСИП кг
    ['Qozon kabob (qo‘y go‘shti, 1 kg)', 280_000],  // КОЗОН КАБОБ КГ (=КУЙ ГУШТИ)
    ['Grudinka (mol go‘shti, 1 kg)', 280_000],  // Грудинка кг (*МОЛ ГУШТИ*)
    ['Kartoshka fri', 20_000],  // Картошка фри
    ['Shohona do‘lma', 100_000],  // Шохона дулма
    ['Tabaka', 75_000],  // Табака 75
    ['File jiz (mol go‘shti)', 230_000],  // ФЕЛЕ ЖИЗ (*МОЛ ГУШТИ*)
    ['Uyg‘ur jiz (mol go‘shti)', 230_000],  // УЙГУР ЖИЗ (*МОЛ ГУШТИ*)
    ['Jigar-quyruq', 120_000],  // ЖИГАР-КУЙРУК
    ['Myasnoy assorti', 135_000],  // Мясной Ассорти
    ['Yaxna assorti (katta)', 100_000],  // ЯХНА АССОРТИ 100
    ['Yaxna assorti (o‘rta)', 80_000],  // ЯХНА АССОРТИ 80
    ['Yaxna assorti (kichik)', 70_000],  // ЯХНА АССОРТИ 70
  ] },
  { category: 'Somsa', dishes: [
    ['Somsa tomchi', 12_000],  // СОМСА ТОМЧИ
    ['Somsa (mol go‘shti)', 15_000],  // СОМСА (*МОЛ ГУШТИ*)
    ['Somsa (qo‘y go‘shti)', 16_000],  // Сомса (*куй гушт*)
    ['Kartoshkali somsa', 5_000],  // КАРТОШКА СОМСА
  ] },
  { category: 'Shashlik', dishes: [
    ['Qiyma shashlik (katta)', 52_000],  // Катта Кийма Шашлык
    ['Qiyma shashlik (kichik)', 40_000],  // Кичкина Кийма шашлык
    ['Kuskovoy shashlik (mol go‘shti)', 60_000],  // МОЛ ГУШТИ КУСКОВОЙ катта
    ['Kuskovoy shashlik (qo‘y go‘shti)', 60_000],  // Катта Куй гошти кусковой
    ['Qovurg‘a shashlik', 70_000],  // Ковурга шашлык
    ['Steyk (1 kg)', 160_000],  // Стейк кг
    ['Jigar shashlik', 32_000],  // Жигар шашлык
    ['Krilishka shashlik', 32_000],  // Крилишка шашлык
    ['Pomidor shashlik', 15_000],  // Помидор шашлык
    ['Ovoshnoy shashlik', 15_000],  // Овошний шашлик
    ['Dumba shashlik', 38_000],  // Думба шашлык
  ] },
  { category: 'Salatlar', dishes: [
    ['Mujskoy kapriz', 40_000],  // Мужиской каприз
    ['Tropik', 35_000],  // Тропик 1п
    ['Ayron (bakal)', 5_000],  // Айрон бакал
    ['Gruzincha lavlagi', 30_000],  // Грузинча Лавлаги 1п
    ['Arabskiy salat', 40_000],  // Арабиской салат
    ['Sezar salati', 35_000],  // Цезр салати
    ['Turon salati', 35_000],  // Турон салати
    ['Nejniy salat', 40_000],  // Нежный салат
    ['Pekin', 35_000],  // Пекин
    ['Solyonoe assorti', 18_000],  // Салёни ассарти
    ['Gurman salati', 35_000],  // Гурман салати
    ['Solyonaya karam', 10_000],  // Салёние карам
    ['Achchiq-chuchuk', 18_000],  // Ачик-чучук 1 порс
    ['Solyoniy pomidor', 10_000],  // Салённий памидор
    ['Svejiy salat', 15_000],  // Свежий салат 1 порс
    ['Marinovannoe assorti', 32_000],  // Маринованное ассорти
    ['Yog‘li svejiy salat', 17_000],  // Ёгли свежий салат
    ['Zelen assorti (kichik)', 12_000],  // Зелин ассорти кичик
    ['Chakki salat', 18_000],  // Чакки салат
    ['Zelen assorti', 25_000],  // Зелин ассорти
    ['Chakki-turp', 8_000],  // Чакка-турп
    ['Ayron (kosa)', 5_000],  // Айрон Косалик
    ['Ayron (grafin)', 12_000],  // Айрон графин
    ['Sous', 2_000],  // Соус
    ['Pomidor sous', 4_000],  // Соус памедор
    ['Qatiq (stakan)', 5_000],  // Стаканли катикча
    ['Suzma', 8_000],  // Сузма 1 порс
  ] },
  { category: 'Ichimliklar', dishes: [
    ['Borjomi', 18_000],  // Боржоми
    ['Chortoq', 14_000],  // Чорток
    ['Flash', 14_000],  // Флаш
    ['18+ energetik', 12_000],  // 18+
    ['Gorilla', 14_000],  // Горилла
    ['Sok', 16_000],  // сок
    ['Adrenalin', 17_000],  // Адреналин
    ['Bexamad sok', 16_000],  // БЕХАМАД СОК
    ['Sprite 1 L', 11_000],  // Спрайт 1.0Л
    ['Sprite 1,5 L', 15_000],  // Спрайт 1.5Л
    ['Pepsi 0,5 L', 7_000],  // Пепси 0.5Л
    ['Pepsi 1 L', 12_000],  // Пепси 1.0Л
    ['Pepsi 1,5 L', 16_000],  // Пепси 1.5Л
    ['Pepsi 2 L', 20_000],  // Пепси 2.0Л
    ['Fanta 0,5 L', 7_000],  // Фанта 0.5Л
    ['Fanta 1 L', 12_000],  // Фанта 1.0Л
    ['Fanta 1,5 L', 16_000],  // Фанта 1.5Л
    ['Fanta 2 L', 20_000],  // Фанта 2.0Л
    ['Coca-Cola 0,5 L', 7_000],  // Кола 0.5Л
    ['Coca-Cola 1 L', 12_000],  // Кола 1.0Л
    ['Coca-Cola 1,5 L', 16_000],  // Кола 1.5Л
    ['Moxito', 13_000],  // Мохито
    ['Coca-Cola 2 L', 20_000],  // КОЛА 2Л
    ['Moxito (grafin)', 25_000],  // Мохито Графин
    ['Flavis', 12_000],  // флавис
    ['Red Bull 0,25 L', 30_000],  // Ред булл 0,250
    ['Suv 1,5 L', 6_000],  // сув 1.5Л
    ['Suv 1 L', 5_000],  // сув 1.0Л
    ['Fuse Tea', 11_000],  // ФУСТЕ ЧОЙ
    ['Natakhtari', 18_000],  // Натахтари
    ['Red Bull 0,4 L', 23_000],  // Ред булл 0.400
    ['Tarxun (bakal)', 5_000],  // ТАРХУН
    ['Tarxun 1 L', 10_000],  // ТАРХУН 1Л
    ['Tarxun 1,5 L', 15_000],  // ТАРХУН 1.5Л
    ['Kompot', 12_000],  // Компот
    ['Kompot (bakal)', 6_000],  // Компот бакал
  ] },
  { category: 'Non va choy', dishes: [
    ['Non', 5_000],  // НОН
    ['Sutli non', 3_000],  // НОН СУТЛИ
    ['Patir', 12_000],  // ПАТИР 12000
    ['Patir (bo‘lak)', 3_000],  // ПАТИР БУЛАК
    ['Mevali choy', 20_000],  // Мевали чой
    ['Qora choy', 3_000],  // ЧОЙ(КОРА)
    ['Qaymoq', 100_000],  // КАЙМОК
    ['Qora kofe', 5_000],  // кора кофи
    ['Ko‘k choy', 3_000],  // ЧОЙ(КУК)
    ['Saryog‘ (50 gr)', 5_000],  // САРЁК 50Г
    ['Limonli qora choy', 12_000],  // ЛЕМОН ЧОЙ КОРА
    ['Limonli ko‘k choy', 12_000],  // ЛЕМОН ЧОЙ КУК
    ['Non buxanka', 4_000],  // Нон буханка
    ['Sutli non (shashlik uchun)', 3_000],  // Сутли нон шашлык
    ['Kofe', 10_000],  // Кофе
    ['Shashlik non', 5_000],  // Шашлык нон
    ['Novvot', 5_000],  // НОВВОТ
  ] },
  { category: 'Desert', dishes: [
    ['Bonute', 2_000],  // Бонуте 2000
    ['Konfet', 7_000],  // Канфет
    ['Pirojnoe (15 000)', 15_000],  // Пирожные 15
    ['Shakar', 2_000],  // Шакар
    ['Shirinlik konfet', 16_000],  // Ширинлик конфет
    ['Alpen Gold shokolad', 15_000],  // Шокалад алпен голд
    ['Pirojnoe (30 000)', 30_000],  // Пирожные 30
    ['Shokoladnoe assorti', 20_000],  // Шокаладне ассорти
    ['Pirojnoe', 16_000],  // Пирожные
  ] },
  { category: 'Mevalar', dishes: [
    ['Banan', 8_000],  // БАНАН
    ['Kivi', 10_000],  // КИВИ
    ['Limon', 10_000],  // ЛЕМОН
    ['Mandarin', 4_000],  // МАНДАРИН
    ['Meva assorti (100 000)', 100_000],  // МЕВА АССОРТИ 100
    ['Meva assorti (katta)', 80_000],  // МЕВА АССОРТИ КАТТА
    ['Olma', 4_000],  // ОЛМА
    ['Uzum (1 kg)', 40_000],  // УЗУМ КГ
    ['Anor', 20_000],  // Анор
  ] },
  { category: 'Zakuska', dishes: [
    ['Donak', 10_000],  // Донак
    ['Qurt (dona)', 1_000],  // Курт Дона
    ['Trident', 14_000],  // ТРИДЕНТ
    ['Qurt (pachka)', 10_000],  // Курт пачка
    ['Orbit', 5_000],  // Орбит
    ['Zizi', 1_000],  // Зизи
    ['Bodom', 20_000],  // Бодом 20000
    ['Yong‘oq', 6_000],  // Ёнгок
    ['Keshyu', 20_000],  // Кешью 1п
    ['Pista', 25_000],  // Писта
    ['Serniy pal', 10_000],  // Серный пал
    ['Semechki (100 gr)', 7_000],  // Семечки 100 гр
    ['Zakuska assorti', 30_000],  // АССОРТИ ЗАКУСОК
    ['Millennium', 25_000],  // Милленниум
  ] },
];

async function main(): Promise<void> {
  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, slug: true, name: true } });
  if (!r) { log(`no restaurant with slug "${SLUG}": nothing written`); return; }
  const maxPos = (await db.category.aggregate({ where: { restaurantId: r.id }, _max: { position: true } }))._max.position ?? -1;
  let madeCats = 0; let madeDishes = 0; let keptDishes = 0;
  const seen = new Set<string>();
  for (const [ci, group] of MENU.entries()) {
    let cat = await db.category.findFirst({ where: { restaurantId: r.id, name: group.category }, select: { id: true } });
    if (!cat) {
      madeCats++;
      log(`${r.name}: category "${group.category}" (${group.dishes.length} dishes)`);
      if (APPLY) cat = await db.category.create({ data: { restaurantId: r.id, name: group.category, position: maxPos + 1 + ci }, select: { id: true } });
    }
    for (const [di, [name, priceSom, description]] of group.dishes.entries()) {
      if (seen.has(name)) throw new Error(`duplicate name in the plan: ${name}`);
      seen.add(name);
      const exists = await db.product.findFirst({ where: { restaurantId: r.id, name, archivedAt: null }, select: { id: true } });
      if (exists) { keptDishes++; continue; }
      madeDishes++;
      log(`   ${group.category} · ${name} — ${priceSom.toLocaleString('ru-RU')} so‘m${description ? ` (${description})` : ''}`);
      if (!APPLY || !cat) continue;
      const p = await db.product.create({ data: { restaurantId: r.id, categoryId: cat.id, name, priceSom, description: description ?? null, position: di + 1 } });
      await db.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_CREATED', actorSessionId: ACTOR, after: { name, priceSom } } });
    }
  }
  log(`${r.name} (${r.slug}): ${madeCats} new categories, ${madeDishes} new dishes, ${keptDishes} already there (kept)`);
  if (APPLY) await db.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'MENU_IMPORT', targetType: 'Restaurant', targetId: r.id, details: { categories: madeCats, dishes: madeDishes, kept: keptDishes } } });
  if (!APPLY) console.log('Nothing written. Add --apply to write.');
}

main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
