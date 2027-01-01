import { describe, expect, it } from 'vitest';
import { findByAddress } from '../src/lib/addressSearch';
import { chosenPoint, TOWN_CENTER } from '../src/lib/mapConfig';
import type { Landmark } from '../src/lib/landmarks';

/** Real names of the town's landmarks; every place is far from the others unless said otherwise. */
const NAMES = [
  '102 POLICE', '21-MAKTAB', '22-MAKTAB', '25-MAKTAB', 'AGROBANK', 'ASL MARKET', 'BAXODIR AKA MAGAZIN', 'BAXT', 'BOBUR OSH', 'BOBOSH OSH', 'ERKIN AKA GAZON',
  'SARDOR AKA GAZON', 'HOKIMIYAT', 'MARKAZIY SHIFOXONA', 'MASJID', 'MED kollej', 'MIKROKREDIT BANK', 'MOSHIN USTAXONA (Erkin)', 'Musiqa maktab (25-sonli)',
  'MUSLIMA restoran', "PARK (Yoshlar bog'i)", 'Paxtachi Dehqon Bozori', 'Paxtakor stadioni (Katta stadion)', 'PAXTA ZAVOD', 'PED kollej', 'Ped kollej domlari',
  'PEREZD', 'PEREZD (Sverlov)', 'POLIKLINKA', 'RTZ DOMLARI', 'SIFAT FOOD', 'SVERLOV CHORRAHA', 'TENGSIZ FOOD', 'TURON', 'UN ZAVOD', 'XALQ BANKI',
];
const list: Landmark[] = NAMES.map((name, i) => ({ id: String(i), name, kind: 'OTHER', lat: 40.0 + i * 0.01, lng: 65.6 }));
const find = (text: string) => findByAddress(list, text)?.name ?? null;

describe('findByAddress', () => {
  it.each([
    ['Ped kollej yonida, 3-uy', 'PED kollej'],
    ['PED kollejining orqasi', 'PED kollej'],
    ['ped kollej domlari 2-qavat', 'Ped kollej domlari'],
    ['педколледж', null],
    ['Пед коллеж ёнида', 'PED kollej'],
    ['21-maktab ro‘parasida', '21-MAKTAB'],
    ['21maktab', '21-MAKTAB'],
    ['25-sonli maktab', '25-MAKTAB'],
    ['bozor yonida', 'Paxtachi Dehqon Bozori'],
    ['Dehqon bozorining orqasida', 'Paxtachi Dehqon Bozori'],
    ['kasalxona oldida', 'MARKAZIY SHIFOXONA'],
    ['больница', 'MARKAZIY SHIFOXONA'],
    ['politsiya yonida', '102 POLICE'],
    ['poliklinika', 'POLIKLINKA'],
    ['stadion orqasida', 'Paxtakor stadioni (Katta stadion)'],
    ['Yoshlar bog‘i', "PARK (Yoshlar bog'i)"],
    ['sverlov perezd', 'PEREZD (Sverlov)'],
    ['Xokimiyat yaqinida', 'HOKIMIYAT'],
    ['rtz dom 5', 'RTZ DOMLARI'],
    ['Paxta zavodi', 'PAXTA ZAVOD'],
    ['Erkin aka gazon', 'ERKIN AKA GAZON'],
  ])('%s -> %s', (text, name) => { expect(find(text)).toBe(name); });

  it.each([
    '', 'uy', 'Navoiy ko‘chasi, 12-uy', 'Paxtachi tumani, Ziyovuddin', 'Turon ko‘chasi 5', 'Paxtakor ko‘chasi, 7-uy', 'Baxtiyor akaning uyi', 'Erkin akaning uyi',
    'Baxodir aka', 'Sardor', 'maktab yonida', '21-uy, maktab yonida', 'kollej', 'zavod', 'markaz', '4-qavat 21-xonadon', 'bank',
  ])('%s names no single place', text => { expect(find(text)).toBeNull(); });

  it('two places that fit equally: nothing when far apart, either when side by side', () => {
    const two = (lat: number): Landmark[] => [{ id: 'a', name: 'ELEKTROMARKET', kind: 'SHOP', lat: 40, lng: 65.6 }, { id: 'b', name: 'Elektromarket (jihozlar)', kind: 'SHOP', lat, lng: 65.6 }];
    expect(findByAddress(two(40.02), 'elektromarket')).toBeNull();
    expect(findByAddress(two(40.001), 'elektromarket')).not.toBeNull();
  });
});

describe('chosenPoint', () => {
  it('the place where the map opens is nobody’s choice', () => {
    expect(chosenPoint(TOWN_CENTER)).toBeNull();
    expect(chosenPoint({ lat: 40.0304, lng: 65.6672 })).toBeNull();
    expect(chosenPoint(null)).toBeNull();
    expect(chosenPoint({ lat: 40.03042, lng: 65.6672 })).toEqual({ lat: 40.03042, lng: 65.6672 });
  });
});
