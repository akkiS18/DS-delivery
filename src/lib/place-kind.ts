import type { RestaurantKind } from '@prisma/client';

/**
 * Restaurant.kind (owner request 2026-12-30): what customers call the place. The texts are written for a restaurant; for a shop the two words are
 * exchanged. The Uzbek endings stay right by themselves (restoranga -> do'konga, taomni -> mahsulotni). The app does the same in i18n/shop.ts.
 */
export function placeText(kind: RestaurantKind, text: string): string {
  if (kind !== 'SHOP') return text;
  return text
    .replaceAll('Restoran', 'Do‘kon').replaceAll('restoran', 'do‘kon')
    .replaceAll('Taom', 'Mahsulot').replaceAll('taom', 'mahsulot')
    .replaceAll('tayyorlanmoqda', 'yig‘ilmoqda').replaceAll('tayyorlab bera olmaydi', 'yig‘ib bera olmaydi').replaceAll('tayyorlanmayapti', 'yig‘ilmayapti')
    .replaceAll('Yoqimli ishtaha!', 'Xaridingiz uchun rahmat!');
}
