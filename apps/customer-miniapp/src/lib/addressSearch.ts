import { distanceMeters, type Landmark } from './landmarks';
import { editDistance, words } from './searchText';

/**
 * "Ped kollej yonida, 3-uy" -> the landmark it names (owner 2026-12-27): a customer who only writes the address still gets a spot on the map to
 * confirm, instead of the middle of the town. A guess is worse than no answer here (the courier would drive to it), so a street or a district that
 * only shares its name with a place, a house number that looks like a school's, and two places that fit equally well all give nothing.
 */

const SUFFIX = /(?:larining|laridan|larida|lariga|sining|lari|ining|sidan|sida|siga|sini|idan|ida|iga|ini|ning|gacha|lar|dan|si|ni|da|ga|i)$/;
/** "bozorining", "bozori" and "bozor" are one word. */
function stem(w: string): string {
  const s = w.replace(SUFFIX, '');
  return s.length >= 3 ? s : w;
}
const stems = (text: string): string[] => words(text.replace(/(\d)(\p{L})/gu, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2')).map(stem);
const setOf = (text: string): Set<string> => new Set(stems(text));

/** Words that say what kind of thing it is, or belong to every address of the district: they never decide. */
const GENERIC = setOf('paxtachi ziyovuddin tuman shahar uy xonadon kvartira qavat restoran kafe magazin do‘kon market food aka katta sonli yon yaqin old orqa ro‘para');
/** What an ordinary address puts between a number and its word: "25-sonli maktab", "maktab № 25". */
const NUMBER_FILLER = setOf('sonli son nomer raqamli');
/** A street, a neighbourhood or a village: the word before it is ITS name, not a place's ("Turon ko‘chasi" is not the Turon restaurant). */
const AREA_WORD = /^(?:koch|kuch|mahal|mfy|kishlok|ulis|tupik)/;
/** Named by one word even when the sign says more ("Paxtachi Dehqon Bozori"), as long as the town has one of them. */
const KEY = setOf('bozor shifoxona police');
const SYNONYMS = new Map<string, string>([
  ['kasalxona', 'shifoxona'], ['bolnitsa', 'shifoxona'], ['gospital', 'shifoxona'], ['militsiya', 'police'], ['politsiya', 'police'], ['rinok', 'bozor'],
  ['shkola', 'maktab'], ['mechet', 'masjid'], ['kolledj', 'kollej'], ['mavze', 'dom'],
].map(([from, to]) => [stems(from!)[0]!, stems(to!)[0]!]));

const isNumber = (w: string): boolean => /^\d+$/.test(w);

function alike(typed: string, name: string): boolean {
  if (typed === name) return true;
  if (isNumber(typed) || isNumber(name) || typed[0] !== name[0]) return false;
  const shorter = Math.min(typed.length, name.length);
  const slips = shorter >= 8 ? 2 : shorter >= 5 ? 1 : 0;
  return slips > 0 && editDistance(typed, name, slips) <= slips;
}

/** `whole`: named after a person, so the person's name alone is not the place (any Sardor's house). */
interface Named { place: Landmark; main: string[]; aside: string[]; whole: boolean }

function named(place: Landmark): Named {
  const aside = [...place.name.matchAll(/\(([^)]*)\)/g)].flatMap(m => stems(m[1]!)).filter(w => !GENERIC.has(w));
  const all = stems(place.name.replace(/\([^)]*\)/g, ' '));
  const whole = all.includes('aka');
  const main = all.filter(w => (whole ? w !== 'aka' : !GENERIC.has(w)));
  return { place, main: main.length ? main : all, aside, whole };
}

/** Enough of the name was written for it to be this place (the share of its rarer words). */
const ENOUGH = 0.6;
/** Two equally good answers this close together are one spot for a courier. */
const SAME_SPOT_METERS = 250;

/** The landmark the written address names, or null when none does (or when it could be more than one). */
export function findByAddress(list: readonly Landmark[], addressText: string): Landmark | null {
  const raw = stems(addressText).map(w => SYNONYMS.get(w) ?? w).filter(w => !NUMBER_FILLER.has(w));
  const typed = raw.map((w, i) => (raw[i + 1] !== undefined && AREA_WORD.test(raw[i + 1]!) ? '' : w));
  const places = list.map(named);
  const seen = new Map<string, number>();
  for (const p of places) for (const w of new Set([...p.main, ...p.aside])) seen.set(w, (seen.get(w) ?? 0) + 1);
  const weight = (w: string): number => 1 / (seen.get(w) ?? 1);

  const found: Array<{ place: Landmark; sum: number; share: number }> = [];
  for (const p of places) {
    const every = [...p.main, ...p.aside];
    const written = (w: string): boolean => (isNumber(w)
      // A number counts only next to its own word: "21-uy, maktab yonida" is not school 21.
      ? typed.some((x, i) => x === w && [typed[i - 1], typed[i + 1]].some(n => n && !isNumber(n) && every.some(e => !isNumber(e) && alike(n, e))))
      : typed.some(x => x !== '' && alike(x, w)));
    const total = p.main.reduce((s, w) => s + weight(w), 0);
    const mainHit = p.main.filter(written), asideHit = p.aside.filter(written);
    // A numbered place is only itself by its number: "maktab yonida" fits four schools.
    if (p.main.some(w => isNumber(w) && !mainHit.includes(w)) && !mainHit.some(w => KEY.has(w))) continue;
    if (p.whole && mainHit.length < p.main.length) continue;
    const share = mainHit.reduce((s, w) => s + weight(w), 0) / total;
    const wholeAside = p.aside.length > 0 && asideHit.length === p.aside.length && (p.aside.length > 1 || mainHit.length > 0) && !p.aside.every(isNumber);
    if (share < ENOUGH && !wholeAside && !mainHit.some(w => KEY.has(w) && seen.get(w) === 1)) continue;
    found.push({ place: p.place, sum: [...mainHit, ...asideHit].reduce((s, w) => s + weight(w), 0), share });
  }
  found.sort((a, b) => b.sum - a.sum || b.share - a.share || a.place.name.localeCompare(b.place.name));
  const [best, ...others] = found;
  if (!best) return null;
  const rival = others.find(o => o.sum === best.sum && o.share === best.share && distanceMeters(o.place, best.place) > SAME_SPOT_METERS);
  return rival ? null : best.place;
}
