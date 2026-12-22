import { openExternal } from './telegram';

/** Opens a point in the phone's map application (Yandex Maps, or its web page): used where the customer walks to the restaurant. */
export const mapPointUrl = (p: { lat: number; lng: number }): string => `https://yandex.com/maps/?pt=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&z=17&l=map`;
export const openMapPoint = (p: { lat: number; lng: number }): void => { void openExternal(mapPointUrl(p)); };
