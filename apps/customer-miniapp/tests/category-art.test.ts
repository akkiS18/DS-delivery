import { describe, expect, it } from 'vitest';
import { CARD_COLORS, CATEGORY_ART, categoryArtKey, normalizeCategoryName } from '../src/lib/categoryArt';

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

  it('normalizes apostrophes, case and punctuation', () => {
    expect(normalizeCategoryName("Qo'shimcha-lar!")).toBe(' qoshimcha lar ');
    expect(normalizeCategoryName('Ўғил ҚҲ')).toBe(' угил кх ');
  });

  it('has a picture for every key and readable colours', () => {
    for (const svg of Object.values(CATEGORY_ART)) expect(svg.length).toBeGreaterThan(100);
    expect(CARD_COLORS.length).toBeGreaterThanOrEqual(4);
  });
});
