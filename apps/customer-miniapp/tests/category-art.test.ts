import { describe, expect, it } from 'vitest';
import { CARD_COLORS, CATEGORY_ART, categoryArtKey, isShopMenu, normalizeCategoryName } from '../src/lib/categoryArt';

describe('categoryArtKey', () => {
  it('picks the picture for the category names our restaurants use', () => {
    const cases: Array<[string, string]> = [
      ['Osh', 'osh'], ['Kabob va osh', 'osh'], ['LAVASH', 'lavash'], ['TANDIR LAVASH', 'lavash'], ['Donar va pita', 'lavash'],
      ['Burgerlar', 'burger'], ['Pitsa', 'pizza'], ['Kabob va shashlik', 'shashlik'], ['Shashliklar', 'shashlik'],
      ['1-chi ovqatlar', 'soup'], ['1-ovqatlar', 'soup'], ['2-chi ovqatlar', 'main'], ['2-ovqatlar', 'main'], ['3-chi ovqatlar', 'meat'],
      ['Salatlar', 'salad'], ['Somsa', 'somsa'], ['Somsa va qo‘shimchalar', 'somsa'], ['Hot-dog va sendvich', 'hotdog'], ['Fri va souslar', 'fries'],
      ['File va qanotcha', 'chicken'], ['Yaxna ichimliklar', 'drink'], ['Issiq ichimliklar', 'coffee'], ['Shokoladlar', 'chocolate'],
      ['Shokolad pastalari', 'chocolate'], ['Konfetlar', 'candy'], ['AKSIYA', 'promo'], ["Lag'mon", 'noodles'], ['Uyg‘urcha lag‘mon', 'noodles'],
      ['Muzqaymoq', 'icecream'], ['Shirinliklar', 'dessert'], ['Tortlar', 'dessert'], ['Non', 'bread'], ['Baliq', 'fish'], ['Nonushta', 'breakfast'],
      ['Manti', 'manti'], ['Chuchvara', 'manti'], ['Boshqa taomlar', 'main'],
    ];
    for (const [name, key] of cases) expect([name, categoryArtKey(name)]).toEqual([name, key]);
  });

  it('reads Uzbek Cyrillic and Russian names too', () => {
    expect(categoryArtKey('Ош')).toBe('osh');
    expect(categoryArtKey('Шўрвалар')).toBe('soup');
    expect(categoryArtKey('Лағмон')).toBe('noodles');
    expect(categoryArtKey('Ичимликлар')).toBe('drink');
    expect(categoryArtKey('Напитки')).toBe('drink');
    expect(categoryArtKey('Пицца')).toBe('pizza');
    expect(categoryArtKey('Салаты')).toBe('salad');
    expect(categoryArtKey('Акция')).toBe('promo');
  });

  it('does not take a word that only contains a short one ("osh" in "oshqovoq", "non" in "nonushta")', () => {
    expect(categoryArtKey('Oshqovoq somsa')).toBe('somsa');
    expect(categoryArtKey('Nonushta')).toBe('breakfast');
    expect(categoryArtKey('Oshxona maxsus')).toBe('dish');
  });

  it('gives an unknown name the covered dish', () => {
    expect(categoryArtKey('Xyz')).toBe('dish');
    expect(categoryArtKey('')).toBe('dish');
  });

  // Tinchlik market (owner 2026-12-30): "lavash" on the bread shelf, a covered dish on shampoo and notebooks.
  const SHOP: Array<[string, string]> = [
    ['Mevalar va sabzavotlar', 'fruit'], ['Non va bulochkalar', 'bread'], ['Sut mahsulotlari va tuxum', 'milk'], ['Pishloq va sariyog‘', 'cheese'], ['Yogurtlar', 'yogurt'],
    ['Glazurli siroklar', 'sirok'], ['Kolbasa va sosiskalar', 'sausage'], ['Go‘sht, tovuq va baliq', 'rawmeat'], ['Muzlatilgan mahsulotlar', 'frozen'], ['Sendvich va burgerlar', 'burger'],
    ['Yormalar va dukkaklilar', 'grain'], ['Un, shakar va xamir mahsulotlari', 'flour'], ['Makaronlar', 'pasta'], ['Tez tayyor lapsha', 'noodles'], ['O‘simlik yog‘i', 'oil'],
    ['Ziravorlar, tuz va sirka', 'spice'], ['Ketchup, mayonez, souslar', 'ketchup'], ['Konservalar', 'can'], ['Murabbo, shokolad pasta, quyultirilgan sut', 'jam'], ['Quruq nonushta va bo‘tqalar', 'cereal'],
    ['Choylar', 'tea'], ['Kofe va kakao', 'coffee'], ['Suv', 'water'], ['Gazli ichimliklar', 'soda'], ['Sharbatlar va kokteyllar', 'drink'], ['Sovuq choy va energetiklar', 'energy'],
    ['Shokolad va batonchiklar', 'chocolate'], ['Konfetlar', 'candy'], ['Marmelad, zefir, jele', 'gummy'], ['Saqich, draje, chupa-chups', 'gum'], ['Pechenye va pryaniklar', 'cookie'], ['Vaflilar', 'wafer'],
    ['Keks, rulet, kruassan', 'croissant'], ['Tort va pirojnoyelar', 'dessert'], ['Sharq shirinliklari va asal', 'honey'], ['Muzqaymoqlar', 'icecream'], ['Chipslar va popkorn', 'chips'], ['Suxariklar', 'crouton'],
    ['Semechka, yong‘oq, quruq meva', 'nuts'], ['Bolalar ozuqasi va parvarishi', 'baby'], ['Tagliklar (pampers)', 'diaper'], ['Nam salfetkalar', 'wipes'], ['Qog‘oz mahsulotlari', 'paper'],
    ['Kir yuvish vositalari', 'laundry'], ['Tozalash vositalari', 'cleaning'], ['Havo xushbo‘ylagichi', 'freshener'], ['Shampun va balzamlar', 'shampoo'], ['Sovun va dush geli', 'soap'],
    ['Tish pastasi va cho‘tkalar', 'tooth'], ['Dezodorantlar', 'deodorant'], ['Ayollar gigiyenasi', 'pads'], ['Soch bo‘yog‘i va parvarishi', 'hair'], ['Yuz va tana parvarishi', 'cream'], ['Kosmetika', 'makeup'],
    ['Atirlar', 'perfume'], ['Soqol olish vositalari', 'razor'], ['Uy-ro‘zg‘or buyumlari', 'household'], ['Daftar va ruchkalar', 'stationery'], ['O‘yinchoqlar va kinder tuxumlar', 'toy'],
    ['Paypoq, sochiq va kiyim', 'clothes'], ['Sovg‘a va bayram', 'gift'],
  ];
  it('gives every group of the shop its own picture', () => {
    for (const [name, key] of SHOP) expect([name, categoryArtKey(name)]).toEqual([name, key]);
  });

  it('leaves the names of restaurants alone', () => {
    const cases: Array<[string, string]> = [['Non va choy', 'bread'], ['Kofe va choy', 'coffee'], ['Pishloqli pitsa', 'pizza'], ['File va qanotcha', 'chicken'], ['Pirojniylar', 'dessert'], ['Bolalar uchun', 'dish'], ['Mevalar', 'fruit']];
    for (const [name, key] of cases) expect([name, categoryArtKey(name)]).toEqual([name, key]);
  });

  it('knows a shop from a restaurant by its groups', () => {
    expect(isShopMenu(SHOP.map(([name]) => name))).toBe(true);
    expect(isShopMenu(['AKSIYA', 'Shokoladlar', 'Yormalar va dukkaklilar', 'Un, makaron, lapsha', 'Konservalar', 'Kir yuvish vositalari'])).toBe(true); // Asl Market
    expect(isShopMenu(['1-taom', '2-taom', 'Somsa', 'Shashlik', 'Salatlar', 'Ichimliklar', 'Non va choy', 'Desert', 'Mevalar', 'Zakuska'])).toBe(false); // Turon
    expect(isShopMenu(['Tortlar', 'Pirojniylar', 'Non va patir'])).toBe(false);
    expect(isShopMenu([])).toBe(false);
  });

  it('normalizes apostrophes, case and punctuation', () => {
    expect(normalizeCategoryName("Qo'shimcha-lar!")).toBe(' qoshimcha lar ');
    expect(normalizeCategoryName('Ўғил ҚҲ')).toBe(' угил кх ');
  });

  it('has a picture for every key and readable colours', () => {
    for (const svg of Object.values(CATEGORY_ART)) expect(svg.length).toBeGreaterThan(100);
    expect(CARD_COLORS.length).toBeGreaterThanOrEqual(4);
  });
});
