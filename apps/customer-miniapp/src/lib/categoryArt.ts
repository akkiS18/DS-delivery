/**
 * Category cards (owner request 2026-12-02): every menu category is a coloured card with a drawn food picture on the right. The restaurant photos all
 * have their own background, so the cards use these flat pictures instead, chosen from the category's name. Pure data, no React: tested in
 * tests/category-art.test.ts and shown by components/CategoryCard.tsx.
 */

import { SHOP_ART, SHOP_RULES, type ShopArtKey } from './categoryArtShop';

export type ArtKey = ShopArtKey
  | 'promo' | 'oneplus' | 'lavash' | 'soup' | 'noodles' | 'osh' | 'burger' | 'pizza' | 'hotdog' | 'fries' | 'chicken' | 'shashlik' | 'meat'
  | 'salad' | 'somsa' | 'manti' | 'fish' | 'breakfast' | 'bread' | 'coffee' | 'drink' | 'icecream' | 'chocolate' | 'candy' | 'dessert' | 'main' | 'dish';

/**
 * The first rule with a matching word wins, so the order matters ("Kabob va osh" is osh, "Issiq ichimliklar" is coffee, "TANDIR LAVASH" is lavash).
 * A word written ' osh ' must be the whole word; ' kabob' only has to start a word ("kaboblar").
 * Names are compared after normalize(): lower case, no apostrophes, Uzbek Cyrillic letters folded (ў->у, қ->к, ғ->г, ҳ->х), anything else -> space.
 */
const RULES: ReadonlyArray<readonly [ArtKey, readonly string[]]> = [
  ['promo', [' aksiya', ' akciya', ' акци', ' chegirma', ' скидк', ' 1 1 ']],
  ['lavash', [' lavash', ' лаваш', ' donar', ' doner', ' донер', ' дёнер', ' дунер', ' shaurma', ' shaverma', ' шаурм', ' шаверм', ' shawarma', ' pita ', ' пита ', ' wrap', ' kesadil', ' кесадил', ' tortilla']],
  ['soup', [' 1 chi ', ' 1 ovqat', ' birinchi', ' shorva', ' shurva', ' suyuq', ' soup', ' суп', ' шурва', ' шорва', ' шурпа', ' борщ', ' перв', ' mastava', ' мастава', ' moshxorda', ' мошхурда', ' биринчи']],
  ['noodles', [' lagmon', ' lagman', ' лагмон', ' лагман', ' ugra', ' угра', ' лапш', ' lapsha', ' noodle', ' norin', ' норин']],
  ['osh', [' osh ', ' palov', ' plov', ' ош ', ' палов', ' плов']],
  ['burger', [' burger', ' бургер', ' gamburger', ' chizburger', ' kombo', ' combo', ' комбо', ' set ', ' сет ']],
  ['pizza', [' pitsa', ' pizza', ' pitstsa', ' пицц', ' питса']],
  ['hotdog', [' hot dog', ' hotdog', ' хот дог', ' хотдог', ' sendvich', ' sandwich', ' сэндвич', ' сендвич', ' sosiska', ' сосиск', ' klab ', ' club ']],
  ['fries', [' fri ', ' fries', ' фри ', ' kartoshka fri', ' sous', ' соус', ' nagget', ' наггет']],
  ['chicken', [' file', ' филе', ' qanot', ' канот', ' tovuq', ' товук', ' chicken', ' крыл', ' курин', ' куриц', ' strips', ' стрипс', ' kfc', ' broyler']],
  ['shashlik', [' shashlik', ' шашлик', ' kabob', ' kabab', ' кабоб', ' кабаб', ' kebab', ' кебаб', ' grill', ' гриль', ' mangal', ' мангал', ' lyulya', ' люля']],
  ['meat', [' 3 chi ', ' 3 ovqat', ' uchinchi', ' учинчи', ' jiz ', ' жиз ', ' qozon', ' козон', ' kazan', ' казан', ' gosht', ' гушт', ' мяс', ' steak', ' стейк', ' tandir', ' тандир']],
  ['salad', [' salat', ' салат', ' salad', ' sabzavot', ' сабзавот', ' овощ']],
  ['somsa', [' somsa', ' samsa', ' сомса', ' самса', ' pishiriq', ' пиширик', ' выпеч', ' pirog', ' пирог', ' пирож', ' belyash', ' беляш', ' chebur', ' чебур']],
  ['manti', [' manti', ' манти', ' chuchvara', ' чучвара', ' pelmen', ' пельмен', ' xinkal', ' хинкал', ' dumpling', ' вареник', ' varenik']],
  ['fish', [' baliq', ' балик', ' рыб', ' fish', ' sushi', ' суши', ' roll', ' ролл', ' dengiz']],
  ['breakfast', [' nonushta', ' нонушта', ' завтрак', ' tuxum', ' тухум', ' яйц', ' breakfast', ' omlet', ' омлет', ' quymoq', ' куймок', ' блин', ' blin']],
  ['bread', [' non ', ' нон ', ' нонлар', ' nonlar', ' хлеб', ' bread', ' patir', ' патир', ' lepyosh', ' лепеш', ' obi non']],
  ['coffee', [' kofe', ' qahva', ' кофе', ' кахва', ' choy', ' чой', ' чай', ' coffee', ' tea ', ' issiq ichimlik', ' иссик ичимлик', ' капучино', ' kapuchino', ' latte', ' латте']],
  ['drink', [' ichimlik', ' ичимлик', ' напит', ' sok ', ' soklar', ' сок', ' kompot', ' компот', ' limonad', ' лимонад', ' cola', ' кола', ' suv ', ' сув ', ' вода', ' drink', ' mojito', ' мохито', ' kokteyl', ' коктейл', ' sharbat', ' шарбат', ' ayron', ' айрон', ' айран', ' milkshake', ' милкшейк', ' energetik', ' энергетик']],
  ['icecream', [' muzqaymoq', ' музкаймок', ' морожен', ' ice cream', ' icecream', ' plombir', ' пломбир']],
  ['chocolate', [' shokolad', ' шоколад', ' chocolate', ' nutella', ' нутелл', ' pasta ', ' пасты', ' pastalar']],
  ['candy', [' konfet', ' конфет', ' candy', ' marmelad', ' мармелад', ' lolipop', ' chupa', ' жвачк', ' saqich', ' сакич']],
  ['dessert', [' shirinlik', ' ширинлик', ' desert', ' десерт', ' dessert', ' tort', ' торт', ' pirojn', ' пирожн', ' cake', ' keks', ' кекс', ' chizkeyk', ' чизкейк', ' sladost', ' сладост', ' sweets', ' pechene', ' печень', ' vafli', ' вафл']],
  ['main', [' 2 chi ', ' 2 ovqat', ' ikkinchi', ' иккинчи', ' втор', ' garnir', ' гарнир', ' asosiy', ' асосий', ' основн', ' taom', ' таом', ' ovqat', ' овкат', ' блюд', ' milliy', ' миллий', ' горяч', ' biznes lanch', ' бизнес ланч', ' lunch']],
];

export function normalizeCategoryName(name: string): string {
  return ' ' + name
    .toLowerCase()
    .replace(/[‘’ʼʻ`'´]/g, '')
    .replace(/ў/g, 'у').replace(/қ/g, 'к').replace(/ғ/g, 'г').replace(/ҳ/g, 'х')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim() + ' ';
}

/** Which picture a category gets, from its name. Unknown names get a covered dish. */
export function categoryArtKey(name: string): ArtKey {
  const s = normalizeCategoryName(name);
  for (const [key, words] of [...SHOP_RULES, ...RULES]) if (words.some(w => s.includes(w))) return key;
  return 'dish';
}

/**
 * A shop (Tinchlik market, Asl Market) and not a restaurant: at least three of its groups hold goods no kitchen sells. The server has no such field.
 * A shop's menu says "mahsulot" instead of "taom" and an unknown group gets a basket instead of the covered dish.
 */
export function isShopMenu(names: readonly string[]): boolean {
  let goods = 0;
  for (const name of names) if (SHOP_ONLY.has(categoryArtKey(name)) && ++goods >= 3) return true;
  return false;
}
// Every shop picture except the ones a restaurant's own menu may use too (Turon has "Mevalar", a cafe may have "Choylar" or "Yogurtlar").
const SHOP_ONLY: ReadonlySet<ArtKey> = new Set((Object.keys(SHOP_ART) as ShopArtKey[])
  .filter(k => !['fruit', 'tea', 'water', 'soda', 'energy', 'yogurt', 'cheese', 'cookie', 'wafer', 'croissant', 'honey', 'sausage', 'pasta', 'nuts', 'chips'].includes(k)));

/** Card colours: [left (darker, under the text), right]. White text stays readable on the left colour. */
// Owner 2026-12-02: no candy colours (pink/purple looked like a kids' app); calm tones that sit next to the brand green #087f5b and the dark
// teal #1b3031, warm and cool in turn so two neighbours never look alike.
export const CARD_COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#066a4c', '#0e9369'], // brand green
  ['#a8701c', '#cf9636'], // saffron (osh rice)
  ['#1b3031', '#335a5b'], // dark teal (brand ink)
  ['#9c4527', '#c2663e'], // terracotta
  ['#4a6531', '#6f8f48'], // olive
  ['#135e6b', '#23808c'], // petrol
];
export const PROMO_COLORS: readonly [string, string] = ['#b3202c', '#d93b3b'];
/** The n-th (non-offer) card's colours: green, saffron, dark teal, terracotta, olive, petrol, then again. */
export const cardColors = (n: number): readonly [string, string] => CARD_COLORS[((n % CARD_COLORS.length) + CARD_COLORS.length) % CARD_COLORS.length] ?? ['#066a4c', '#0e9369'];

// ---- the pictures (viewBox 0 0 120 120; may reach past the card's top edge) ----

const PLATE = (cy: number, rx = 54, ry = 22) =>
  `<ellipse cx="60" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff"/><ellipse cx="60" cy="${cy}" rx="${rx - 6}" ry="${ry - 4.5}" fill="none" stroke="#2f6fd0" stroke-width="2.6" stroke-dasharray="5 4"/><ellipse cx="60" cy="${cy}" rx="${rx - 12}" ry="${ry - 7}" fill="#e9eef4"/>`;

const STEAM = (y: number, xs: number[]) =>
  `<g fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="3.4" stroke-linecap="round">${xs.map(x => `<path d="M${x} ${y}c-5-5 5-9 0-15"/>`).join('')}</g>`;

const dots = (fill: string, pts: Array<[number, number, number?]>) =>
  `<g fill="${fill}">${pts.map(([x, y, r = 1.6]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`;

const grains = (fill: string, pts: Array<[number, number, number]>) =>
  `<g fill="${fill}">${pts.map(([x, y, a]) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="1.2" transform="rotate(${a} ${x} ${y})"/>`).join('')}</g>`;

function star(cx: number, cy: number, spikes: number, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI * i) / spikes - Math.PI / 2;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

const badge = (text: string, size: number) =>
  `<polygon points="${star(60, 62, 14, 52, 44)}" fill="#ffd23a"/><circle cx="60" cy="62" r="38" fill="#fff3bf"/><circle cx="60" cy="62" r="38" fill="none" stroke="#f5b400" stroke-width="2" stroke-dasharray="3 4"/>` +
  `<text x="60" y="${62 + size * 0.35}" text-anchor="middle" font-family="Onest Variable, system-ui, sans-serif" font-size="${size}" font-weight="900" fill="#c8202f">${text}</text>`;

const dumpling = (x: number, y: number, s = 1) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0-22c9 5 20 11 20 22 0 9-9 13-20 13S-20 9-20 0c0-11 11-17 20-22z" fill="#f8eedb"/><path d="M0-22c9 5 20 11 20 22 0 9-9 13-20 13 7-3 12-8 12-15S7-17 0-22z" fill="#eadcbf"/>` +
  `<g fill="none" stroke="#d8c39a" stroke-width="1.6" stroke-linecap="round"><path d="M0-21c-2 6-7 10-12 12M0-21c2 6 7 10 12 12M0-21v12"/></g><circle cx="0" cy="-22" r="2.4" fill="#eadcbf"/></g>`;

const drumstick = (x: number, y: number, a: number) =>
  `<g transform="translate(${x} ${y}) rotate(${a})"><rect x="-3.5" y="-40" width="7" height="24" rx="3.5" fill="#f6efe2"/><circle cx="-4.5" cy="-41" r="5" fill="#f6efe2"/><circle cx="4.5" cy="-41" r="5" fill="#f6efe2"/>` +
  `<path d="M0-20c15 0 23 12 21 27-2 12-12 18-21 18S-19 19-21 7c-2-15 6-27 21-27z" fill="#d98126"/><path d="M-12-10c3-5 8-7 13-7" stroke="#f3ac4f" stroke-width="4" stroke-linecap="round" fill="none"/>` +
  `${dots('#b9661a', [[-8, 4], [6, 0], [10, 12], [-2, 16], [-12, 14], [2, 7, 1.3], [-6, -4, 1.3], [12, 2, 1.2]])}</g>`;

const candy = (x: number, y: number, a: number, fill: string, stripe: string) =>
  `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M-31-12l15 12-15 12z" fill="${fill}"/><path d="M31-12L16 0l15 12z" fill="${fill}"/><ellipse rx="18" ry="13" fill="${fill}"/>` +
  `<g stroke="${stripe}" stroke-width="3.4" stroke-linecap="round"><path d="M-6-10l-5 18M3-12l-5 24M11-9l-4 18"/></g><ellipse cx="-7" cy="-6" rx="5" ry="2.4" fill="#fff" fill-opacity=".45"/></g>`;

export const CATEGORY_ART: Record<ArtKey, string> = {
  ...SHOP_ART,

  promo: badge('%', 46),
  oneplus: badge('1+1', 32),

  osh: PLATE(84) +
    `<path d="M18 82C20 56 39 40 60 40s40 16 42 42c-15 9-69 9-84 0z" fill="#f0b443"/><path d="M18 82c15 9 69 9 84 0-1-6-3-11-5-15-17 8-57 8-74 0-2 4-4 9-5 15z" fill="#de9628"/>` +
    grains('#fff1c4', [[34, 66, -20], [44, 58, 15], [52, 70, -10], [64, 62, 30], [74, 70, -25], [84, 64, 10], [40, 74, 5], [70, 76, -15], [58, 52, 20], [86, 74, 25], [30, 76, -5], [48, 64, 40], [78, 56, -30], [62, 74, 0]]) +
    `<g fill="#f2661b"><rect x="36" y="60" width="18" height="3.6" rx="1.8" transform="rotate(-24 45 62)"/><rect x="64" y="66" width="18" height="3.6" rx="1.8" transform="rotate(18 73 68)"/><rect x="46" y="72" width="16" height="3.4" rx="1.7" transform="rotate(8 54 74)"/><rect x="76" y="58" width="14" height="3.4" rx="1.7" transform="rotate(-30 83 60)"/><rect x="28" y="70" width="14" height="3.2" rx="1.6" transform="rotate(22 35 72)"/></g>` +
    `<path d="M44 48c3-8 15-10 21-4 4 5 1 11-6 13-7 2-17-1-15-9z" fill="#874322"/><path d="M47 47c3-4 9-5 13-3" stroke="#b5683a" stroke-width="3" stroke-linecap="round" fill="none"/>` +
    `<path d="M62 46c4-6 13-6 16-1 3 5-1 10-7 10-6 1-11-3-9-9z" fill="#7a3a1c"/>` +
    `<ellipse cx="80" cy="50" rx="9" ry="7" fill="#fff"/><circle cx="80" cy="50" r="4.2" fill="#f7a900"/>` +
    dots('#e9c27a', [[36, 54, 2.4], [90, 66, 2.4], [56, 80, 2.2]]),

  burger:
    `<path d="M18 92h84c0 6-4 10-10 10H28c-6 0-10-4-10-10z" fill="#d9822f"/>` +
    `<rect x="14" y="77" width="92" height="16" rx="8" fill="#6a341b"/>` + dots('#4f250f', [[28, 85], [44, 83], [60, 87], [76, 83], [92, 86]]) +
    `<path d="M14 74h92v6L96 90l-6-7-10 10-8-9-12 8-8-8-10 9-8-8-10 7-8-9z" fill="#ffc21f"/>` +
    `<rect x="18" y="66" width="84" height="10" rx="5" fill="#e8402a"/><rect x="24" y="67.6" width="22" height="2.6" rx="1.3" fill="#ff8066"/>` +
    `<path d="M10 64c6-6 10 2 16-3s10 2 16-3 10 2 16-3 10 2 16-3 10 2 16-3 6 2 10 6c-2 6-9 7-13 4-6 4-10-1-16 3-6-4-10 1-16-3-6 4-10-1-16 3-6-4-10 1-16-3-6 3-12 0-13-4z" fill="#5dbb3f"/>` +
    `<path d="M12 60c0-22 21-38 48-38s48 16 48 38c0 4-3 6-7 6H19c-4 0-7-2-7-6z" fill="#f0a33c"/><path d="M12 58c5 4 91 4 96 0v2c0 4-3 6-7 6H19c-4 0-7-2-7-6z" fill="#d8862a"/>` +
    `<path d="M26 42c6-9 18-14 30-14" stroke="#ffd08a" stroke-width="5" stroke-linecap="round" fill="none"/>` +
    grains('#fff3d6', [[40, 36, -20], [56, 30, 10], [72, 34, 30], [86, 42, -15], [48, 46, 25], [66, 44, -30], [80, 52, 10], [32, 52, -10], [94, 52, 20]]),

  pizza:
    `<circle cx="60" cy="62" r="50" fill="#d98c3a"/><circle cx="60" cy="62" r="44" fill="#e2552f"/><circle cx="60" cy="62" r="41" fill="#ffd25c"/>` +
    `<g stroke="#f0b440" stroke-width="2"><path d="M60 21v82M19 62h82M31 33l58 58M89 33L31 91"/></g>` +
    dots('#ffe8a3', [[40, 70, 3], [72, 44, 3.4], [78, 76, 2.6], [50, 40, 2.4], [62, 86, 3]]) +
    `<g fill="#c3332a"><circle cx="44" cy="46" r="8"/><circle cx="76" cy="60" r="8"/><circle cx="52" cy="78" r="8"/><circle cx="80" cy="86" r="6.5"/><circle cx="34" cy="66" r="6"/><circle cx="64" cy="34" r="6.5"/></g>` +
    dots('#9b231c', [[42, 44, 1.4], [46, 49, 1.2], [74, 58, 1.4], [79, 62, 1.2], [50, 76, 1.4], [55, 80, 1.2]]) +
    `<g fill="#2b2b2b"><circle cx="62" cy="58" r="4"/><circle cx="40" cy="86" r="4"/><circle cx="86" cy="44" r="4"/></g>` + dots('#ffd25c', [[62, 58, 1.8], [40, 86, 1.8], [86, 44, 1.8]]) +
    `<g fill="#3f9a3a"><path d="M58 64c4-6 12-6 14 0-4 4-10 4-14 0z"/><path d="M28 54c3-5 10-5 12 0-3 4-9 4-12 0z"/><path d="M68 94c3-5 10-5 12 0-3 4-9 4-12 0z"/></g>`,

  lavash:
    `<g transform="rotate(-16 60 66)"><rect x="34" y="24" width="52" height="88" rx="24" fill="#eec27c"/>` +
    `<g stroke="#cf9447" stroke-width="3" stroke-linecap="round"><path d="M42 58l12-7M42 72l16-9M62 52l12-7"/></g>` +
    `<path d="M30 70l7.5 5 7.5-5 7.5 5 7.5-5 7.5 5 7.5-5 7.5 5 7.5-5v32c0 9-6 13-14 13H44c-8 0-14-4-14-13z" fill="#fff"/>` +
    `<g stroke="#e23b3b" stroke-width="3.4"><path d="M30 86h60M30 97h60"/></g>` +
    `<ellipse cx="60" cy="28" rx="27" ry="11" fill="#f7dca6"/><ellipse cx="60" cy="28" rx="22" ry="8" fill="#97502c"/>` +
    `<path d="M40 27c4-6 9-1 13-4 3 4 8 1 11 5-7 4-18 5-24-1z" fill="#5cb840"/><circle cx="70" cy="26" r="4.4" fill="#e8402a"/><circle cx="62" cy="31" r="3.4" fill="#e8402a"/>` +
    `<rect x="48" y="29" width="11" height="3.2" rx="1.6" fill="#ffcf3f"/><path d="M50 22c3-2 6 1 9-1s5 1 8-1" stroke="#fff6e0" stroke-width="2.4" fill="none" stroke-linecap="round"/></g>`,

  shashlik:
    `<g transform="rotate(-30 60 60)">` +
    [46, 76].map(y =>
      `<rect x="2" y="${y - 1.5}" width="116" height="3" rx="1.5" fill="#a7b0ba"/><circle cx="4" cy="${y}" r="4.6" fill="none" stroke="#a7b0ba" stroke-width="2.6"/>` +
      [20, 44, 68, 92].map(x => `<rect x="${x}" y="${y - 10}" width="18" height="20" rx="6" fill="#8e4521"/><rect x="${x + 3}" y="${y - 7}" width="9" height="5" rx="2.5" fill="#bb6631"/><path d="M${x + 4} ${y + 5}l9-3" stroke="#5d2a12" stroke-width="2" stroke-linecap="round"/>`).join('') +
      [38.5, 62.5, 86.5].map(x => `<rect x="${x}" y="${y - 8}" width="5" height="16" rx="2.5" fill="#f5e9f5" stroke="#b46cc1" stroke-width="1.4"/>`).join('')).join('') +
    `</g>` + `<g fill="#4fae3b"><circle cx="20" cy="104" r="3"/><circle cx="27" cy="108" r="2.6"/><circle cx="98" cy="22" r="2.6"/></g>`,

  meat: PLATE(82) +
    `<path d="M26 76c0-10 10-16 20-13 8 2 10 12 4 17-8 6-24 4-24-4z" fill="#8f431d"/><path d="M46 62c2-10 16-14 24-8 6 5 4 15-4 18-9 3-22-1-20-10z" fill="#7b3818"/>` +
    `<path d="M70 74c2-9 14-12 21-6 5 5 2 13-6 15-8 2-17-2-15-9z" fill="#94481f"/><path d="M44 82c3-6 12-7 16-2 3 5-2 10-8 10-6 0-10-3-8-8z" fill="#a4532a"/>` +
    `<g stroke="#c97a45" stroke-width="2.6" stroke-linecap="round" fill="none"><path d="M32 68c3-2 7-3 10-2M53 56c4-3 9-3 12-1M76 68c3-2 7-2 9 0"/></g>` +
    `<g fill="none" stroke="#f4e6f7" stroke-width="3"><ellipse cx="38" cy="60" rx="8" ry="4.4"/><ellipse cx="82" cy="58" rx="7" ry="4"/><ellipse cx="62" cy="86" rx="7" ry="3.6"/></g>` +
    `<g fill="none" stroke="#b57bc4" stroke-width="1.2"><ellipse cx="38" cy="60" rx="8" ry="4.4"/><ellipse cx="82" cy="58" rx="7" ry="4"/><ellipse cx="62" cy="86" rx="7" ry="3.6"/></g>` +
    dots('#4fae3b', [[30, 84, 2.2], [34, 88, 2], [90, 80, 2.2], [86, 84, 2], [60, 52, 2]]),

  salad:
    `<path d="M10 64h100c0 26-22 44-50 44S10 90 10 64z" fill="#fff"/><path d="M14 80c22 8 70 8 92 0" stroke="#2f6fd0" stroke-width="3.2" stroke-dasharray="5 4" fill="none"/>` +
    `<ellipse cx="60" cy="64" rx="50" ry="12" fill="#3d9533"/>` +
    `<path d="M14 64c0-14 12-24 26-22 6-10 26-14 36-4 14-2 28 10 30 26-28 8-64 8-92 0z" fill="#5cbd45"/>` +
    `<g fill="#7fd45f"><path d="M24 56c4-8 12-10 18-6-4 6-10 8-18 6z"/><path d="M60 40c6-6 14-6 18 0-6 4-12 4-18 0z"/><path d="M84 52c4-6 12-6 16 0-4 4-12 4-16 0z"/></g>` +
    `<g><circle cx="44" cy="50" r="8" fill="#e8402a"/><circle cx="44" cy="50" r="5" fill="#ff6a4f"/>${dots('#ffd8a8', [[42, 49, 1.1], [46, 51, 1.1], [44, 53, 1]])}</g>` +
    `<g><circle cx="80" cy="44" r="7" fill="#e8402a"/><circle cx="80" cy="44" r="4.4" fill="#ff6a4f"/></g>` +
    `<g><circle cx="64" cy="58" r="7.5" fill="#2f8a3a"/><circle cx="64" cy="58" r="6" fill="#c3e78e"/>${dots('#8fc35e', [[62, 57, 1], [66, 59, 1], [64, 55, 1]])}</g>` +
    `<g><circle cx="28" cy="62" r="6.5" fill="#2f8a3a"/><circle cx="28" cy="62" r="5" fill="#c3e78e"/></g>` +
    `<g fill="#fffbea"><rect x="52" y="44" width="8" height="8" rx="2" transform="rotate(14 56 48)"/><rect x="88" y="58" width="8" height="8" rx="2" transform="rotate(-10 92 62)"/></g>` +
    `<path d="M70 50c4-4 10-4 14 0" stroke="#a24bb5" stroke-width="2.6" fill="none" stroke-linecap="round"/>`,

  soup:
    STEAM(34, [44, 60, 76]) +
    `<path d="M44 102h32l-3 9H47z" fill="#dfe4ea"/><path d="M8 58h104c0 28-23 46-52 46S8 86 8 58z" fill="#fff"/><path d="M12 74c22 8 74 8 96 0" stroke="#2f6fd0" stroke-width="3.2" stroke-dasharray="5 4" fill="none"/>` +
    `<ellipse cx="60" cy="58" rx="52" ry="13" fill="#eef1f4"/><ellipse cx="60" cy="59" rx="46" ry="10" fill="#e89a2e"/><ellipse cx="52" cy="57" rx="26" ry="4.4" fill="#f5b950"/>` +
    `<g fill="#f6dc95"><rect x="34" y="54" width="7" height="6" rx="1.6"/><rect x="70" y="58" width="7" height="6" rx="1.6"/></g>` +
    dots('#f2701f', [[48, 61, 3.2], [82, 56, 3], [60, 63, 2.8]]) + `<path d="M56 52c4-3 10-3 12 1-3 3-9 3-12-1z" fill="#874322"/>` + dots('#3aa13a', [[40, 62, 1.6], [66, 55, 1.6], [76, 62, 1.6], [52, 56, 1.4], [88, 60, 1.4]]) +
    `<path d="M90 58l14-30" stroke="#c9d0d8" stroke-width="5" stroke-linecap="round"/>`,

  noodles:
    `<path d="M44 102h32l-3 9H47z" fill="#dfe4ea"/><path d="M8 56h104c0 28-23 46-52 46S8 84 8 56z" fill="#fff"/><path d="M12 72c22 8 74 8 96 0" stroke="#2f6fd0" stroke-width="3.2" stroke-dasharray="5 4" fill="none"/>` +
    `<ellipse cx="60" cy="56" rx="52" ry="13" fill="#eef1f4"/><ellipse cx="60" cy="57" rx="46" ry="10" fill="#c9562a"/>` +
    `<g fill="none" stroke="#f7dc8c" stroke-width="3" stroke-linecap="round"><path d="M20 58c6-4 10 4 16 0s10 4 16 0 10 4 16 0"/><path d="M30 63c6-4 10 4 16 0s10 4 16 0 10 4 16 0"/><path d="M50 52c6-4 10 4 16 0s10 4 16 0"/></g>` +
    `<path d="M40 40c4-8 14-10 22-6 6 3 6 10 0 14-8 4-24 2-22-8z" fill="#7b3a1a"/>` +
    `<g stroke-width="4" stroke-linecap="round"><path d="M66 44l14-6" stroke="#e23b2b"/><path d="M70 50l16-4" stroke="#3fa53a"/><path d="M32 50l10-6" stroke="#3fa53a"/><path d="M80 54l12 2" stroke="#e23b2b"/></g>` +
    STEAM(30, [50, 70]),

  somsa:
    `<g transform="translate(-14 -6) rotate(-10 60 60) scale(.86)"><path d="M56 20q4-6 8 0l36 68q4 8-4 8H24q-8 0-4-8z" fill="#cf8429"/><path d="M58 30q2-3 4 0l26 52q2 4-2 4H34q-4 0-2-4z" fill="#e5a040"/></g>` +
    `<g transform="translate(10 10)"><path d="M56 20q4-6 8 0l36 68q4 8-4 8H24q-8 0-4-8z" fill="#e1952f"/><path d="M58 30q2-3 4 0l26 52q2 4-2 4H34q-4 0-2-4z" fill="#f3b853"/>` +
    `<path d="M40 64c6-10 12-18 18-28" stroke="#ffd58a" stroke-width="4" stroke-linecap="round" fill="none"/>` +
    grains('#fff4d6', [[52, 56, 30], [64, 66, -20], [58, 78, 10], [72, 82, 40], [46, 80, -30], [62, 48, 0]]) + grains('#3b2a20', [[56, 66, -40], [68, 74, 20], [50, 86, 0]]) + `</g>`,

  manti: PLATE(86) + dumpling(40, 80, 0.95) + dumpling(80, 80, 0.95) + dumpling(60, 70, 1.05) + dumpling(60, 92, 0.8) +
    `<path d="M84 92c4-4 12-4 14 1-3 4-11 4-14-1z" fill="#fff"/>` + dots('#d63b2b', [[88, 91, 1.2], [92, 92, 1.1], [94, 90, 1]]) + dots('#3faa3a', [[22, 92, 2], [26, 95, 1.8], [96, 78, 2]]),

  hotdog:
    `<g transform="rotate(-14 60 64)"><path d="M14 60c0-8 6-12 14-12h64c8 0 14 4 14 12z" fill="#dc9140"/>` +
    `<rect x="4" y="52" width="112" height="18" rx="9" fill="#c4512a"/><rect x="12" y="55" width="74" height="4" rx="2" fill="#e57b50"/>` +
    `<path d="M16 59l8 5 8-5 8 5 8-5 8 5 8-5 8 5 8-5 8 5 8-5 8 5" stroke="#ffd12e" stroke-width="3.4" fill="none" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<path d="M12 66h96c0 12-8 19-18 19H30c-10 0-18-7-18-19z" fill="#f0a94f"/><path d="M24 75h56" stroke="#ffcf87" stroke-width="3.4" stroke-linecap="round"/></g>`,

  fries:
    `<g fill="#ffcf3f" stroke="#eab02a" stroke-width="1.4"><rect x="34" y="20" width="9" height="44" rx="2" transform="rotate(-14 38 42)"/><rect x="46" y="12" width="9" height="50" rx="2" transform="rotate(-5 50 38)"/>` +
    `<rect x="57" y="10" width="9" height="52" rx="2" transform="rotate(3 61 36)"/><rect x="68" y="14" width="9" height="48" rx="2" transform="rotate(10 72 38)"/><rect x="78" y="22" width="9" height="42" rx="2" transform="rotate(18 82 44)"/>` +
    `<rect x="52" y="22" width="8" height="40" rx="2" transform="rotate(-18 56 42)"/><rect x="63" y="24" width="8" height="38" rx="2" transform="rotate(16 67 42)"/></g>` +
    `<path d="M24 48c6 10 20 10 26 0 6 10 20 10 26 0 6 10 14 10 20 0l-10 60H34z" fill="#e2312d"/><path d="M96 48c-2 4-5 6-8 7l-8 53h6z" fill="#c22521"/>` +
    `<path d="M33 78h54l-1.4 11H34.4z" fill="#fff" fill-opacity=".92"/><circle cx="60" cy="83.5" r="3" fill="#ffcf3f"/>` +
    `<ellipse cx="100" cy="102" rx="15" ry="6.4" fill="#fff"/><ellipse cx="100" cy="101" rx="11" ry="4" fill="#d6261f"/>`,

  chicken: PLATE(90, 54, 18) + drumstick(36, 80, -28) + drumstick(84, 80, 28) + drumstick(60, 86, 0),

  drink:
    `<path d="M32 32h56l-7 76c-.5 4-3 6-7 6H46c-4 0-6.5-2-7-6z" fill="#fff" fill-opacity=".3" stroke="#fff" stroke-width="2.6"/>` +
    `<path d="M35 48h50l-5.6 59c-.4 3-2.4 4.5-5.4 4.5H46c-3 0-5-1.5-5.4-4.5z" fill="#ff7a2a"/><path d="M35 48h50l-1 11H36z" fill="#ffad4a"/>` +
    `<g fill="#fff" fill-opacity=".62"><rect x="41" y="52" width="14" height="14" rx="3" transform="rotate(-12 48 59)"/><rect x="58" y="60" width="13" height="13" rx="3" transform="rotate(16 64 66)"/></g>` +
    dots('#fff', [[50, 88, 1.8], [62, 96, 1.4], [70, 84, 1.6], [56, 102, 1.2]]) +
    `<path d="M66 54L86 6" stroke="#fff" stroke-width="5.4" stroke-linecap="round"/><path d="M66 54L86 6" stroke="#e8402a" stroke-width="5.4" stroke-dasharray="4 5"/>` +
    `<circle cx="88" cy="34" r="13" fill="#ffe14d"/><circle cx="88" cy="34" r="10.5" fill="#fff6a8"/><g stroke="#ffe14d" stroke-width="1.6"><path d="M88 24v20M78 34h20M81 27l14 14M95 27L81 41"/></g>` +
    `<path d="M28 34c-2-8 6-12 12-8-2 7-6 9-12 8z" fill="#4fbf4a"/>`,

  coffee:
    STEAM(34, [46, 60, 74]) +
    `<ellipse cx="58" cy="100" rx="48" ry="12" fill="#fff"/><ellipse cx="58" cy="99" rx="30" ry="6" fill="#e6e9ee"/>` +
    `<path d="M90 56c15-3 19 20 1 24" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round"/>` +
    `<path d="M18 46h80c0 30-15 52-40 52S18 76 18 46z" fill="#fff"/><path d="M22 66c20 7 52 7 72 0" stroke="#2f6fd0" stroke-width="3.2" stroke-dasharray="5 4" fill="none"/>` +
    `<ellipse cx="58" cy="46" rx="40" ry="9.5" fill="#eef1f4"/><ellipse cx="58" cy="47" rx="34" ry="7" fill="#7a4428"/>` +
    `<path d="M58 52c-8-4-10-8-6-10 3-1 5 1 6 3 1-2 3-4 6-3 4 2 2 6-6 10z" fill="#e7c29a"/>`,

  dessert:
    `<ellipse cx="62" cy="100" rx="50" ry="12" fill="#fff"/><ellipse cx="62" cy="99" rx="34" ry="6.4" fill="#e9eef4"/>` +
    `<path d="M16 64L104 54V94L16 104z" fill="#f2c26b"/><path d="M16 76L104 66V72L16 82z" fill="#fff8ee"/><path d="M16 90L104 80V86L16 96z" fill="#fff8ee"/>` +
    `<path d="M16 64L86 38 104 54z" fill="#ff8fb0"/>` +
    `<path d="M16 64L104 54v6c-3 0-3 7-6 7s-3-6-6-5-3 9-6 9-3-7-6-6-3 5-6 5-3-8-6-7-3 6-6 6-3-5-6-4-3 8-6 8-3-6-6-5-3 4-6 4-3-6-6-5-2 3-4 3z" fill="#ff8fb0"/>` +
    `<path d="M66 40c2-8 14-8 16 0 6 1 6 8 0 9-4 2-12 2-16 0-6-1-6-8 0-9z" fill="#fff"/>` +
    `<path d="M74 22c8 0 12 6 10 14-2 6-8 10-10 10s-8-4-10-10c-2-8 2-14 10-14z" fill="#e8302f"/>` + dots('#ffd3a0', [[70, 30, 1], [76, 28, 1], [79, 34, 1], [72, 37, 1], [76, 41, 1]]) +
    `<path d="M68 22l6 4 6-4-3 6h-6z" fill="#3fa53a"/>`,

  chocolate:
    `<g transform="rotate(-14 60 62)"><rect x="30" y="12" width="60" height="70" rx="5" fill="#6b3518"/>` +
    [0, 1, 2].map(c => [0, 1, 2].map(r => `<rect x="${34 + c * 19}" y="${16 + r * 21}" width="15" height="17" rx="2.6" fill="#7d4120"/><path d="M${35 + c * 19} ${31 + r * 21}v-13.6h13" stroke="#985331" stroke-width="2" fill="none"/>`).join('')).join('') +
    `<path d="M26 62l6.2-5 6.2 5 6.2-5 6.2 5 6.2-5 6.2 5 6.2-5 6.2 5 6.2-5 6.2 5 5.6-5V72H26z" fill="#d7dde4"/>` +
    `<rect x="26" y="68" width="68" height="46" rx="4" fill="#b3262d"/><rect x="26" y="78" width="68" height="5" fill="#f2c14e"/><rect x="38" y="90" width="44" height="14" rx="7" fill="#fff" fill-opacity=".92"/></g>` +
    `<g transform="rotate(20 100 96)"><rect x="92" y="86" width="16" height="18" rx="2.6" fill="#7d4120"/><path d="M93 102v-14h14" stroke="#985331" stroke-width="2" fill="none"/></g>`,

  candy:
    `<g transform="translate(86 34)"><rect x="-2.5" y="8" width="5" height="44" rx="2.5" fill="#f4efe6" transform="rotate(24)"/><circle r="20" fill="#ff6fa3"/>` +
    `<path d="M0 0a4 4 0 0 1 8 0 8 8 0 0 1-16 0 12 12 0 0 1 24 0 16 16 0 0 1-32 0" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round"/></g>` +
    candy(46, 62, -18, '#ffcf2e', '#ff7a2a') + candy(64, 94, 10, '#3fb4ff', '#fff'),

  icecream:
    `<defs><clipPath id="dsca-cone"><path d="M36 64h48L60 118z"/></clipPath></defs>` +
    `<path d="M36 64h48L60 118z" fill="#e3a253"/><g clip-path="url(#dsca-cone)" stroke="#c4832f" stroke-width="2.2"><path d="M30 64l50 50M44 60l50 50M16 64l50 50M90 64l-50 50M76 60l-50 50M104 64l-50 50"/></g>` +
    `<circle cx="44" cy="58" r="16" fill="#8fe0c0"/><circle cx="76" cy="58" r="16" fill="#ff8fb1"/>` +
    `<path d="M30 64c4 5 8 5 10 0 2 6 7 6 9 0l1 4c2 4 6 2 6-2" fill="#8fe0c0"/><path d="M66 66c2 5 6 5 8 0 2 6 8 5 9-1" fill="#ff8fb1"/>` +
    `<circle cx="60" cy="38" r="18" fill="#7a4a2e"/><path d="M44 46c4 5 8 4 10 0 2 6 8 6 10 0 2 4 7 5 10-1" fill="#7a4a2e"/>` +
    `<g stroke-width="2.6" stroke-linecap="round"><path d="M52 32l4 2" stroke="#ffd23a"/><path d="M64 28l3-3" stroke="#ff5d8f"/><path d="M68 40l4 1" stroke="#7ad7ff"/><path d="M54 44l2-4" stroke="#fff"/><path d="M60 36l-3 3" stroke="#7ee081"/></g>` +
    `<ellipse cx="38" cy="52" rx="5" ry="3" fill="#fff" fill-opacity=".4"/><path d="M62 20c0-6 4-10 10-12" stroke="#3b7d2e" stroke-width="2" fill="none"/><circle cx="62" cy="20" r="6" fill="#e3242b"/><circle cx="60" cy="18" r="1.8" fill="#fff" fill-opacity=".6"/>`,

  bread:
    `<ellipse cx="60" cy="66" rx="54" ry="42" fill="#c97832"/><ellipse cx="60" cy="63" rx="52" ry="39" fill="#df9846"/>` +
    `<path d="M20 46c10-15 26-21 42-21" stroke="#f2b868" stroke-width="5.4" stroke-linecap="round" fill="none"/>` +
    `<ellipse cx="60" cy="66" rx="29" ry="21" fill="#f1cf92"/><ellipse cx="60" cy="66" rx="29" ry="21" fill="none" stroke="#d49650" stroke-width="2"/>` +
    dots('#c58440', [0, 1, 2, 3, 4, 5, 6, 7].map(i => [60 + 9 * Math.cos((i * Math.PI) / 4), 66 + 6.6 * Math.sin((i * Math.PI) / 4), 1.6] as [number, number, number])
      .concat([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => [60 + 19 * Math.cos((i * Math.PI) / 6), 66 + 14 * Math.sin((i * Math.PI) / 6), 1.6] as [number, number, number]))
      .concat([[60, 66, 2.2]])) +
    grains('#3b2a1f', [[30, 70, 20], [40, 92, -10], [88, 84, 30], [92, 56, -20], [24, 58, 0], [72, 98, 15]]) + grains('#fff2d6', [[34, 82, -30], [82, 96, 0], [96, 70, 20], [46, 36, 10], [78, 36, -15]]),

  fish: PLATE(84) +
    `<path d="M14 72C28 52 60 48 82 64L102 52Q107 68 102 84L82 74C60 90 28 90 14 72Z" fill="#e8a05a"/><path d="M18 76c16 12 44 12 62 0-20 8-44 8-62 0z" fill="#f6c98a"/>` +
    `<g stroke="#b86a2a" stroke-width="2.6" stroke-linecap="round"><path d="M42 60l-6 20M54 58l-6 24M66 60l-6 22"/></g>` +
    `<path d="M28 62c4 4 4 14 0 18" stroke="#c77b36" stroke-width="2" fill="none"/><circle cx="22" cy="68" r="3.6" fill="#fff"/><circle cx="22" cy="68" r="1.8" fill="#222"/>` +
    `<path d="M80 96a10 10 0 0 1 20 0z" fill="#ffe14d"/><path d="M83 96a7 7 0 0 1 14 0z" fill="#fff6a8"/>` + dots('#3faa3a', [[30, 94, 2.2], [36, 96, 2], [26, 98, 1.8]]),

  breakfast:
    `<rect x="88" y="70" width="34" height="10" rx="5" fill="#3a3f47" transform="rotate(-22 88 75)"/>` +
    `<ellipse cx="52" cy="70" rx="48" ry="36" fill="#2f343b"/><ellipse cx="52" cy="67" rx="42" ry="30" fill="#4a525d"/>` +
    `<path d="M22 62c0-12 14-18 24-12 10-4 20 4 16 14 4 10-8 16-18 12-12 4-24-2-22-14z" fill="#fff"/><circle cx="40" cy="62" r="8" fill="#ffb300"/><circle cx="37.5" cy="59.5" r="2.6" fill="#ffd86b"/>` +
    `<path d="M54 76c0-10 12-14 20-9 9-2 16 6 12 13 2 9-9 13-16 9-10 3-18-4-16-13z" fill="#fff"/><circle cx="70" cy="78" r="7.4" fill="#ffb300"/><circle cx="67.6" cy="75.6" r="2.4" fill="#ffd86b"/>` +
    `<path d="M64 46a9 9 0 0 1 18 0z" fill="#e8402a"/>` + dots('#3faa3a', [[30, 82, 2], [34, 85, 1.8], [80, 60, 1.8]]),

  main: PLATE(82) +
    `<path d="M20 80c0-15 10-24 23-24s23 9 23 24c-10 6-36 6-46 0z" fill="#fbe5a2"/><path d="M28 66c4-5 10-7 16-6" stroke="#fff6d6" stroke-width="4" stroke-linecap="round" fill="none"/>` +
    `<path d="M56 76c0-12 12-18 24-16 12 2 18 10 16 18-4 8-36 8-40-2z" fill="#86421f"/><path d="M62 70c6-5 16-6 24-2" stroke="#b35c32" stroke-width="3.6" stroke-linecap="round" fill="none"/>` +
    `<g><circle cx="44" cy="90" r="6.5" fill="#e8402a"/><circle cx="44" cy="90" r="4.4" fill="#ff6a4f"/></g><g><circle cx="58" cy="92" r="6.5" fill="#2f8a3a"/><circle cx="58" cy="92" r="5" fill="#c3e78e"/></g>` +
    `<path d="M84 90c2-6 8-8 12-4-2 5-7 6-12 4z" fill="#3faa3a"/><path d="M90 86c3-5 9-5 12 0-3 4-9 4-12 0z" fill="#5cbd45"/>`,

  dish:
    `<ellipse cx="60" cy="98" rx="54" ry="12" fill="#fff"/>` +
    `<path d="M14 92c0-30 20-50 46-50s46 20 46 50z" fill="#e3e8ee"/><path d="M60 42c26 0 46 20 46 50H84c0-28-11-46-24-50z" fill="#c9d0d9"/>` +
    `<path d="M26 82c2-16 12-28 26-32" stroke="#fff" stroke-width="5.4" stroke-linecap="round" fill="none"/>` +
    `<rect x="9" y="88" width="102" height="8" rx="4" fill="#b6bfca"/><circle cx="60" cy="38" r="7" fill="#b6bfca"/><circle cx="58" cy="36" r="2.2" fill="#fff" fill-opacity=".7"/>`,
};
