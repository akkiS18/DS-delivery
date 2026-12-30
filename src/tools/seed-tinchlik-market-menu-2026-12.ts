import { db } from '../lib/db.js';

/**
 * Owner request 2026-12-30: first menu of the shop "Tinchlik market" (slug tinchlik-market). Source: the shop's stock report 2912.xlsx
 * (balance on 29.12.2026, 5 816 goods rows), names and groups worked out by hand, row by row.
 *
 * Reading notes:
 * - Taken: rows with stock > 0, and rows with a negative balance that moved in the last 14 days (bread, eggs, milk: sold every day, the till
 *   is only behind). Not taken: rows with no stock.
 * - The price is the shop's selling price from the report, rounded to 100 so'm. Cost prices are NOT in this file.
 * - Loose goods (unit "kg") are "(1 kg)" items at the per-kg price; under 0.5 kg left = not taken.
 * - Rows with the same name are one dish; when their prices differ, the row that moved last gives the price. Where the prices show two real
 *   sizes and the report does not say the size, the dearer one is named "(katta)".
 * - Left out on purpose: the shop's own bags, fireworks, names nobody could read, prices that look wrong (below cost, or swapped).
 * - Each line is price|barcode(s)|name. The barcode goes to the catalog event, so a later stock report or picture folder can be matched.
 *
 * Idempotent: a group or dish that exists by name (case-insensitive) is kept untouched. One transaction. Prints the plan unless --apply is given;
 * --list prints every dish in the plan. No release needed:
 * bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/seed-tinchlik-market-menu-2026-12.ts [--apply]
 */
const APPLY = process.argv.includes('--apply');
const LIST = process.argv.includes('--list');
const ACTOR = 'owner-menu-import-20261230';
const SLUG = 'tinchlik-market';
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

const MENU: Array<[category: string, lines: string]> = [
  ['Mevalar va sabzavotlar', `
70000|2900029|Achchiq qalampir (1 kg)
45000|2100000052516|Ananas 1 dona
18000|2900006|Anor (1 kg)
25000|2900017|Apelsin (1 kg)
30000|2900005|Banan (1 kg)
50000|2900025|Bodring (1 kg)
35000|2900195|Bolgar qalampiri (1 kg)
32000|2900150|Bolgar qalampiri qizil-sariq (1 kg)
50000|2900035|Greypfrut (1 kg)
8000|2900406|Karam uzun (pekin) (1 kg)
25000|2900015|Kivi (1 kg)
40000|2900133|Koreyscha karam (tuzlangan) (1 kg)
25000|2900007|Limon (1 kg)
30000|2900034|Loviya (1 kg)
35000|2900013|Mandarin medovka (1 kg)
30000|2900345|Mandarin yirik (1 kg)
22000|2900014|Nok (1 kg)
25000|2900003|Olma Gold (1 kg)
25000|2900002|Olma Saltanat
8000|2900019|Piyoz (1 kg)
12000|2900239|Piyoz oq-qizil (1 kg)
35000|2900012|Pomidor (1 kg)
30000|2900026|Pomidor pushti (1 kg)
8000|2900295|Qizil karam (1 kg)
9000|2900180|Qora kartoshka (1 kg)
5000|2900164|Qovoq (kadi) (1 kg)
35000|2100000050031|Qovun 1 dona
30000|2100000050093|Qovun katta 1 dona
35000|4834000072035|Qo‘ziqorin 300 g
8000|2900020|Sabzi (1 kg)
28000|2900024|Sarimsoq (1 kg)
10000|2100000052097|Sarimsoq (qadoqda)
2000|4604695359885|Tarvuz bo‘lagi
40000|2100000050123|Tarvuz katta 1 dona
8000|5|Tarvuz kichik 1 dona
50000|2900212|Uzum (1 kg)
40000|2900065|Uzum arzon (1 kg)
6000|2100000052042|Yangi sabzi 1 dona
`],
  ['Non va bulochkalar', `
8000|4612754070190|Bublik
6000|2100000051281|Bulochka
12000|2100000052479|Bulochka "Bobur" nachinkali
12000|4780086300176|Bulochka "YJF Best" qulupnay 300+20 g
12000|4780086300077|Bulochka "YJF Best" quyultirilgan sutli
12000|4780086300039|Bulochka "YJF Best" zavarnoy kremli
10000|4780094070078|Gamburger bulochkasi "Kifcake" 4 dona
10000|4780094070030|Hot-dog bulochkasi "Kifcake"
12000|8|Lavash xamiri
5000|2|Non "Bobur"
3000|3|Non "Farrux" buxanka
10000|4780094070047|Non "Kifcake" assorti
6000|4780094070115|Non "Kifcake" Borodinskiy
6000|4780094070245|Non "Kifcake" kunjutli
8000|4780094070023|Non "Kifcake" nemis baton
8000|4780094070160|Non "Kifcake" nordon-shirin
8000|4780094070238|Non "Kifcake" toster
6000|4780032330035|Non "Lazzat"
8000|4601780026486|Non "Makfa" Borodinskiy
10000|4780060950236|Non "Mister Bakery" Saxovat
10000|4780060950083|Non "Mister Bakery" toster
10000|4780087780120|Non "Tasty Bread" kesilgan
10000|4780087780113|Non "Tasty Bread" toster
10000|4780087780175|Non "Tasty Bread" xamirturushsiz
10000|7|Patir "Oygul" tandir
12000|6|Patir "Zulxumor"
10000|4780087780076|Shirin bulochka "Tasty Bread"
16000|4780159570055|Toster non "Mehr"
`],
  ['Sut mahsulotlari va tuxum', `
15000|4780047222066|Ayron "Musaffo" 1 L
15000|4780071901258|Ayron "Sofin" 1%
24000|4780071902101|Ayron "Sofin" 1,5 L
20000|4780071901432|Ayron "Sofin" kanistr 1%
20000|4780071900794|Ayron "Sofin" yog‘i kam
3000|4780111820020|Bio qurt "Marvarid"
12000|4780160290058|Bio qurt "Saber" 55 g
12000|4780160290027|Bio qurt "Saber" 60 g
7000|4780160290089|Bio qurt "Saber" rayhonli 30 g
12000|4780160290119|Bio qurt "Saber" tosh qurt
18000|2900174|Chakki suzma (1 kg)
16000|2100000051328|Chakki suzma (qadoqda)
8000|4780071900275,4780071901449|Kefir "Sofin" 1% 450 ml
15000|4780071900664|Kefir "Sofin" 1% 950 ml
10000|4780071900619|Kefir "Sofin" 2,5% 450 ml
16000|4780071900336|Kefir "Sofin" 2,5% 950 ml
11000|4780071901364|Kefir "Sofin" 3,2% 400 g
18000|4780071901371|Kefir "Sofin" 3,2% 950 ml
5000|20|Kefir 0,5 L
10000|18|Qatiq
18000|4780071901180|Qatiq "Sofin" 3% 1000 g
17000|4780024160695|Qaymoq "Pure Milky" 45% 180 g
29000|4780080131288|Qaymoq "Pure Milky" 45% 360 g
17000|4780071900091|Qaymoq "Sofin" 180+8 g
32000|4780071900114|Qaymoq "Sofin" 45%
6000|4780090310055|Qurt "Crystal"
2000|4780022250510|Qurt "Ermak" 10 g
8000|4780022250220|Qurt "Ermak" bio 30 g
12000|4780022250237|Qurt "Ermak" bio 47 g
14000|4780022250244|Qurt "Ermak" bio 60 g
6000|4784538947360|Qurt "Goldnuts" 6 dona
1000|16|Qurt 1 dona
4000|2100000051052|Qurt katta 1 dona
10000|2100000050604|Qurt oq
15000|4780071902200|Slivki "Sofin"
14000|4780024160664|Smetana "Pure Milky" 20% 180 g
15000|4780071900138|Smetana "Sofin" 180+8 g
21000|4780071900145|Smetana "Sofin" 20%
30000|4780071902187|Smetana "Sofin" 900 g
4000|19|Sut
20000|6260161504913|Sut "Kalleh" 3%
16000|4780042470202|Sut "Nestle" 1% 1 L
17000|4780042470011|Sut "Nestle" 2% 1 L
16000|4780080131363|Sut "Pure Milky" 2,5%
9000|40084725|Sutli bo‘lak "Kinder" sut va asal 28 g
25000|2900211|Suzma yog‘li (1 kg)
42000|2100000050994|Tabiiy qaymoq
25000|2100000051557|Tabiiy qaymoq 400 g
42000|2100000050215|Tabiiy qaymoq 500 g
14000|2100000051335|Tabiiy qaymoq kichik
1900|51|Tuxum 1 dona
16000|4780080130694|Tvorog "Pure Milky" 5% 200 g
17000|4780080130700|Tvorog "Pure Milky" 9% 200 g
17000|4780080130892|Tvorog "Pure Milky" donador 5% 200 g
18000|4780080130908|Tvorog "Pure Milky" donador 9% 200 g
17000|4780071901135|Tvorog "Sofin" 5%
21000|4780071901821|Tvorog "Sofin" 5% (katta)
17000|4780071901173|Tvorog "Sofin" 9%
14000|478005667708|Tvorog "Sofin" malina va mayiz
6000|4780015595468|Tvorog "Sofin" xaltachali
`],
  ['Pishloq va sariyog‘', `
75000|2900240|Brinza "Sofin" (1 kg)
15000|8691375671746|Margarin "Ona" 200 g
48000|4601576001321|Margarin "Shchedroye Leto" qaymoqli 1000 g
15000|4601576014833|Margarin "Shchedroye Leto" qaymoqli 250 g
11000|4780160720074|Margarin "Zastolye" 200 g
10000|4780102261351|Margarin "Zastolye" pishiriq uchun 200 g
13000|4780102261368|Margarin "Zastolye" pishiriq uchun 250 g
115000|2900070|Pishloq "Alpinor" Tilzit (1 kg)
30000|4607004891083|Pishloq "Hochland" maasdam tilim 150 g
26000|4607004892783|Pishloq "Hochland" qaymoqli
38000|4607004890147|Pishloq "Hochland" qaymoqli 200 g
28000|4607004892653|Pishloq "Hochland" qaymoqli tilim 150 g
26000|4607004892943|Pishloq "Hochland" qo‘ziqorinli
30000|4607004890079|Pishloq "Hochland" qo‘ziqorinli 150 g
38000|4607004890185|Pishloq "Hochland" qo‘ziqorinli 200 g
30000|4607004890093|Pishloq "Hochland" sendvich uchun tilim 150 g
26000|6260161554130|Pishloq "Kalleh" eritilgan
75000|2900336|Pishloq "Master Sirovar" kolbasniy (1 kg)
60000|2900339|Pishloq "Master Sirovar" rossiyskiy kolbasniy (1 kg)
78000|2900315|Pishloq "Master Sirovar" shayba (1 kg)
60000|2900310|Pishloq "Miru" sharqona (1 kg)
26000|4607004892936|Pishloq "President" assorti
23000|4607037122604|Pishloq "President" pishloq kolleksiyasi 45% 140 g
34000|4780080131554|Pishloq "Pure Milky" gollandskiy 240 g
34000|4780080131516|Pishloq "Pure Milky" Samarqand
138000|2900069|Pishloq "Sofin" gollandskiy (1 kg)
100000|2900420|Pishloq "Sofin" motsarella (1 kg)
38000|4780071901517|Pishloq "Sofin" motsarella 250 g
53000|4780071901524|Pishloq "Sofin" motsarella 400 g
4000|4780111820082|Pishloq tayoqchasi "Best"
85000|2900208|Pishloq tayoqchasi "Shoxona" (1 kg)
6000|4780104241450|Pishloq tayoqchasi 40 g
10000|4780104241467|Pishloq tayoqchasi 75 g
25000|4780034560614|Sariyog‘ "Bon Debut" 82,5% 200 g
40000|4810268052095|Sariyog‘ "Brest-Litovsk" 82,5% 180 g
33000|6260161560094|Sariyog‘ "Kalleh" 180 g
35000|6260161579065|Sariyog‘ "Kalleh" 82% 200 g
22000|4780031851036|Sariyog‘ "Landor" 82,5% 200 g
45000|4780031851050|Sariyog‘ "Landor" Traditional 82,5% 450 g
35000|2900235|Sariyog‘ "Milter" (1 kg)
18000|4780031850930|Sariyog‘ "N’Medov" 7 Utra
38000|4780031850626|Sariyog‘ "N’Medov" 7 Utra 82,5% 500 g
20000|4780031850138|Sariyog‘ "N’Medov" Finland Butter 82,5% 200 g
42000|4780018180685|Sariyog‘ "N’Medov" Finland Butter kam tuzli 82% 500 g
18000|4780031850022|Sariyog‘ "N’Medov" Kiyevskoye 82% 200 g
38000|4780031850275|Sariyog‘ "N’Medov" Kiyevskoye 82% 500 g
18000|4780031850251|Sariyog‘ "N’Medov" shokoladli 62% 200 g
18000|4780031850473|Sariyog‘ "N’Medov" shved 82% 200 g
38000|4780031850206|Sariyog‘ "N’Medov" shved 82% 500 g
17000|4780040060573|Sariyog‘ "Piller" 82,5%
25000|4780040060559|Sariyog‘ "Piller" 82,5% (katta)
60000|4780040060511|Sariyog‘ "Piller" 82,5% binafsha 500 g
40000|4780040060528|Sariyog‘ "Piller" 82,5% qizil 500 g
95000|3228022970195|Sariyog‘ "President" 82% 400 g
40000|4780131220046|Sariyog‘ "Pure Milky" an’anaviy 500 g
45000|6260161569974|Sariyog‘ "Sorima" 82,5% 1 kg
`],
  ['Yogurtlar', `
15000|4606779667503|Yogurt "Alpenland" ichiladigan shaftoli-marakuyya 290 g
5000|4606779970603|Yogurt "Alpenland" kivi-ananas 0,3%
5000|4605627011987|Yogurt "Alpenland" qulupnay
5000|4606779450501|Yogurt "Alpenland" qulupnay-marakuyya 0,3% 95 g
5000|4606779450709|Yogurt "Alpenland" rezavor-olma-nok 0,3% 95 g
6000|4780066740459|Yogurt "Anjeer" banan 120 g
6000|4780066740466|Yogurt "Anjeer" qulupnay 120 g
19000|4606779682308|Yogurt "Ehrmann" ichiladigan qulupnay-kivi 290 g
5000|4780047222547|Yogurt "Engil" ananas
5000|4780047222554|Yogurt "Engil" banan
10000|4780047222769|Yogurt "Engil" banan 0,8%
5000|4780047222561|Yogurt "Engil" qulupnay
10000|4780047222776|Yogurt "Engil" qulupnay (katta)
10000|4780047222745|Yogurt "Engil" shaftoli
18000|4606779682100|Yogurt "Ermigurt" ichiladigan o‘rmon mevalari 1,2% 290 g
18000|4606779682407|Yogurt "Ermigurt" ichiladigan qulupnay-banan 1,2% 290 g
7000|4606779900600|Yogurt "Ermigurt" qulupnay 3,2% 115 g
8000|4606779910104|Yogurt "Ermigurt" qulupnay-zemlyanika 7,5% 115 g
6000|4605627012168|Yogurt "Fruttis" banan
9000|4605627003265|Yogurt "Fruttis" gilos-chernika 5% 115 g
24000|4605627007904|Yogurt "Fruttis" malina-chernika 2,5% 180 g
6000|4605627008024|Yogurt "Fruttis" mayin qulupnay 0,1% 95 g
6000|4605627008567|Yogurt "Fruttis" mayin shaftoli 0,1% 95 g
10000|4605627007409|Yogurt "Fruttis" olcha-nok-vanil 8% 115 g
10000|4605627003166|Yogurt "Fruttis" olma-nok va qulupnay 8% 115 g
10000|4605627007485|Yogurt "Fruttis" pinakolada 8% 115 g
9000|4605627007355|Yogurt "Fruttis" qovun-banan-qulupnay 5% 115 g
24000|4605627006747|Yogurt "Fruttis" qulupnay, donli 2,5% 180 g
21000|4605627006624|Yogurt "Fruttis" shaftoli 5% 290 g
19000|4605627009540|Yogurt "Fruttis" yengil qulupnay 0,1% 320 g
19000|4605627009564|Yogurt "Fruttis" yengil shaftoli 0,1% 320 g
7500|6260161577054|Yogurt "Kalleh" ananas
10000|6260161585295|Yogurt "Kalleh" Greek Style
9000|6260161587145|Yogurt "Kalleh" marakuyya
9000|6260161587114|Yogurt "Kalleh" olcha
7500|6260161581327|Yogurt "Kalleh" o‘rmon mevalari
7500|6260161577085|Yogurt "Kalleh" qulupnay
7500|6260161514110|Yogurt "Kalleh" shaftoli
12000|4870207314516|Yogurt "Lactel" nok
12000|4870207314509|Yogurt "Lactel" qulupnay
12000|4870207314523|Yogurt "Lactel" shaftoli
10000|4780139340173,4780066740435|Yogurt "Miro" qulupnay
5000|4780139340111|Yogurt "Molli" nok
6000|4780047222622|Yogurt "Musaffo" banan
11000|4780047222516|Yogurt "Musaffo" banan (katta)
6000|4780047222592|Yogurt "Musaffo" o‘rmon mevalari
6000|4780047222639|Yogurt "Musaffo" qulupnay
11000|4780047222530|Yogurt "Musaffo" qulupnay (katta)
18000|4605627012182|Yogurt "Nejniy" banan
7000|4605627007447|Yogurt "Nejniy" banan-qulupnay 1,2% 100 g
6000|4605627009601|Yogurt "Nejniy" kokos-banan 0,1% 95 g
18000|4605627008185|Yogurt "Nejniy" malina-zemlyanika 285 g
7000|4605627011130|Yogurt "Nejniy" malina-zemlyanika 5% 100 g
7000|4605627000912|Yogurt "Nejniy" olcha sharbatli 1,2% 100 g
18000|4605627008321|Yogurt "Nejniy" qulupnay 285 g
19000|4605627006662|Yogurt "Nejniy" qulupnay sharbatli 1,2% 320 g
7000|4605627011192|Yogurt "Nejniy" qulupnay sharbatli 5% 100 g
7000|4605627007621|Yogurt "Nejniy" rezavor muzqaymoq 1,2% 100 g
19000|4605627006686|Yogurt "Nejniy" shaftoli sharbatli 1,2% 320 g
18000|4606779972607|Yogurt "Nejniy" sutli kokteyl
10000|4780080131752|Yogurt "Pure Milky" ananas
11000|4780080131608,4780080131714|Yogurt "Pure Milky" banan
11000|4780080131615,4780080131622|Yogurt "Pure Milky" qulupnay
10000|4780080131691|Yogurt "Pure Milky" qulupnay Panda
10000|4780071901692|Yogurt "Sofin" ananas
12000|4780071901722|Yogurt "Sofin" banan
10000|4780071901746|Yogurt "Sofin" malina
10000|4780071901715|Yogurt "Sofin" olcha
12000|4780071901753|Yogurt "Sofin" o‘rmon mevalari
6000|4780071901906|Yogurt "Sofin" qulupnay
`],
  ['Glazurli siroklar', `
6000|4820245528765|Sirok "Alpinor" tuzli karamel
5000|4780047222684,4780047222714,4780047222820|Sirok "Engil" banan
5000|4780047222813|Sirok "Engil" kakao
5000|4780047222790|Sirok "Engil" qulupnay
5000|4780047222806|Sirok "Engil" vanil
6000|4820217240978|Sirok "Ferma" qulupnay
5000|4780139341088|Sirok "Millo"
5000|4780139341057|Sirok "Miro"
5000|4780139341033|Sirok "Miro" qulupnay
5000|4780139341101|Sirok "Molli" vanil
5000|4780023400174|Sirok "Musa Servis"
5000|4780023400136|Sirok "Musa Servis" shokolad glazurli 45 g
5000|4780023400129|Sirok "Musa" banan
5000|4780023400167|Sirok "Musa" olma
5000|4780023400181|Sirok "Musa" olxo‘ri
6000|4780047221069|Sirok "Musaffo" kakao 23% 40 g
6000|4780047221052|Sirok "Musaffo" kokos 23% 40 g
6000|4780047221007|Sirok "Musaffo" olcha 23% 40 g
6000|4780047221045|Sirok "Musaffo" vanil 23% 40 g
5000|4780080131165|Sirok "Panda" shokolad
6000|4780080131424|Sirok "Pure Milky" banan
6000|4780080130410|Sirok "Pure Milky" kakao 23% 40 g
5000|4780080131073|Sirok "Pure Milky" kokos 23% 40 g
5000|4780080131097|Sirok "Pure Milky" qulupnay
6000|4780080130427|Sirok "Pure Milky" vanil 23% 40 g
6000|4820245524422|Sirok "Ro‘zmetov" gilos
6000|4820245525689|Sirok "Ro‘zmetov" kokos
6000|4820245524385|Sirok "Ro‘zmetov" sutli
11000|4602014007714|Sirok "Sofin"
11000|4602014024971,4602014025275|Sirok "Sofin" Bubble Gum
11000|4602014024964|Sirok "Sofin" chernika
8000|4810397011994|Sirok "Sofin" kakao-shokolad
16000|4602014024674|Sirok "Sofin" katta
11000|4602014023462|Sirok "Sofin" mango
16000|4602014020065|Sirok "Sofin" Palermo
8000|4780015595338,4780015595345,4780015595352|Sirok "Sofin" Sitiy dom
6000|4602014015399|Sirok "Svitlogorye" vanil 23% 30 g
`],
  ['Kolbasa va sosiskalar', `
85000|4780032404910|Kolbasa "Alpomish" varyonaya
98000|2900056|Kolbasa "Andalus" doktorskaya (1 kg)
95000|2900391|Kolbasa "Azizon" delikates Armavir (1 kg)
90000|2900408|Kolbasa "Azizon" doktorskaya (1 kg)
240000|2900397|Kolbasa "Azizon" dudlangan dumba (1 kg)
110000|2900392|Kolbasa "Azizon" kurka-zira vakuumli (1 kg)
88000|2900394|Kolbasa "Azizon" lyubitelskaya (1 kg)
65000|2900390|Kolbasa "Azizon" mol go‘shtli varyonaya (1 kg)
75000|2900407|Kolbasa "Azizon" nonushta uchun (1 kg)
97000|2900395|Kolbasa "Azizon" okorochka dudlangan (1 kg)
110000|2900413|Kolbasa "Azizon" Prima (1 kg)
98000|2900412|Kolbasa "Azizon" salyami (1 kg)
92000|2900410|Kolbasa "Azizon" servelat (1 kg)
110000|2900409|Kolbasa "Azizon" Tilloccha (1 kg)
65000|2900393|Kolbasa "Azizon" tovuqli varyonaya (1 kg)
80000|2900411|Kolbasa "Azizon" ukrainskaya (1 kg)
82000|2900203|Kolbasa "Nishon Baxt" salyami setka (1 kg)
89000|2900201|Kolbasa "Nishon Baxt" servelat Osiyo (1 kg)
44000|2900043|Kolbasa "Nur" doktorskaya nakleyka (1 kg)
50000|2900225|Kolbasa "Parvoz" Shedevr doktorskaya (1 kg)
155000|2900338|Kolbasa "Ro‘zmetov" Alpiyskaya (1 kg)
83000|2100000052400|Kolbasa "Ro‘zmetov" Alpomish 1+1
140000|2900031|Kolbasa "Ro‘zmetov" Asl Farhod (1 kg)
84000|4780032401063|Kolbasa "Ro‘zmetov" Asl Farhod (stakan) (1 kg)
75000|4780032400011|Kolbasa "Ro‘zmetov" Asl Farhod mini 500 g
28000|4780042080746|Kolbasa "Ro‘zmetov" Boyarskiy vakuumli 500 g
25000|4780042081057|Kolbasa "Ro‘zmetov" Boyarskiy Xon 470 g
80000|2900222|Kolbasa "Ro‘zmetov" Chupa-chups (1 kg)
55000|2900260|Kolbasa "Ro‘zmetov" doktorskaya (1 kg)
45000|4780032403890|Kolbasa "Ro‘zmetov" doktorskaya Osobaya 455 g
83000|4780032403906|Kolbasa "Ro‘zmetov" doktorskaya Osobaya 855 g
43000|2100000051885|Kolbasa "Ro‘zmetov" Dumbok 700 g
115000|4780032404125|Kolbasa "Ro‘zmetov" Ekstra 855 g
295000|2900316|Kolbasa "Ro‘zmetov" go‘sht rulet (1 kg)
80000|2900296|Kolbasa "Ro‘zmetov" Kun-tun yangilik (1 kg)
170000|2900226|Kolbasa "Ro‘zmetov" Lazgi salyami (1 kg)
125000|2900294|Kolbasa "Ro‘zmetov" Logo (1 kg)
115000|4780032404187|Kolbasa "Ro‘zmetov" molochnaya 855 g
160000|2900332|Kolbasa "Ro‘zmetov" Moskovskaya (1 kg)
90000|2900224|Kolbasa "Ro‘zmetov" Oilaviy salyami setka (1 kg)
120000|2900279|Kolbasa "Ro‘zmetov" Pukon mini (1 kg)
117000|2900223|Kolbasa "Ro‘zmetov" salyami setka (1 kg)
130000|2900304|Kolbasa "Ro‘zmetov" salyami silliq (1 kg)
185000|2900280|Kolbasa "Ro‘zmetov" til rulet (1 kg)
28000|4780042080524|Kolbasa "Ro‘zmetov" Yegerskiye 400 g
135000|2900288|Kolbasa "Ro‘zmetov" Zolotoy slitok
92500|2900036|Kolbasa "Sherin" Bomba (1 kg)
95000|2900044|Kolbasa "Sherin" doktorskaya Andalus (1 kg)
130000|2900049|Kolbasa "Sherin" Krakovskaya (1 kg)
100000|2100000052004|Kolbasa "Sherin" Lyubitelskaya Andalus 0,7
98000|2900059|Kolbasa "Sherin" Mazali (1 kg)
40000|2900041|Kolbasa "Sherin" nonushta uchun Shodlik (1 kg)
65000|2900067|Kolbasa "Sherin" Oq Tim doktorskaya (1 kg)
115000|2900037|Kolbasa "Sherin" ot go‘shti molochnaya kichik (1 kg)
98000|2900038|Kolbasa "Sherin" ot go‘shti Moskovskaya (1 kg)
105000|2900039|Kolbasa "Sherin" ot go‘shti salyami (1 kg)
110000|2900040|Kolbasa "Sherin" ot go‘shti telyachya (1 kg)
128000|2900084|Kolbasa "Sherin" Pokon (1 kg)
97000|2900076|Kolbasa "Sherin" Pokon Andalus yangi (1 kg)
112000|2900139|Kolbasa "Sherin" sardelka gazda (1 kg)
120000|4780016110837|Kolbasa "Sherin" Senator
90000|2100000050901|Kolbasa "Sherin" Senator 0,33
60000|2900322|Kolbasa "Sherin" Tim doktorskaya (1 kg)
40000|2900053,2900265|Kolbasa "Shodlik" doktorskaya oranjevaya (1 kg)
39000|2900068|Kolbasa "Shodlik" nonushta uchun (1 kg)
45000|29000335|Kolbasa "Xon" Shedevr (1 kg)
105000|2900047|Kurka go‘shti "Sherin" vakuumli (1 kg)
34000|4780032401148|Ovchi kolbaskalari "Ro‘zmetov" chili 200 g
35000|4780032401100|Ovchi kolbaskalari "Ro‘zmetov" klassik 200 g
40000|4780032401124|Ovchi kolbaskalari "Ro‘zmetov" pishloqli 200 g
15000|4780035832529|Ovchi kolbaskalari "Savr" 100 g
20000|2100000052332|Ovchi sosiskalari "Parvoz"
60000|2900066|Pishloqli kolbasa "Sofin" (1 kg)
385000|2900050|Qazi "Ro‘zmetov" vakuumli (1 kg)
205000|2900264|Qazi "Ro‘zmetov" vakuumli N2 (1 kg)
238000|2900048|Qazi "Sherin" (1 kg)
55000|2900199|Sosiska "Nishon Baxt" sardelka Jonboy (1 kg)
65000|4780032401575|Sosiska "Ro‘zmetov" Kids Sardelio bolalar uchun 500 g
46000|4780032403319|Sosiska "Ro‘zmetov" mol go‘shtli 400 g
50000|4780032403333|Sosiska "Ro‘zmetov" molochniye 400 g
49000|4780032401247|Sosiska "Ro‘zmetov" pishloqli 400 g
54000|2900228|Sosiska "Ro‘zmetov" Raduga (1 kg)
20000|4780042080616|Sosiska "Ro‘zmetov" Raduga 400 g
38000|4780032404958|Sosiska "Ro‘zmetov" sutli 400 g
45000|4780032400356|Sosiska "Ro‘zmetov" Yegerskiye 400 g
110000|2900324|Sosiska "Sherin" molochniye Ekstra (1 kg)
125000|2900325|Sosiska "Sherin" pishloqli (1 kg)
77000|2900214|Sosiska "Sherin" salyami mini Ukrainskaya (1 kg)
65000|2900323|Sosiska "Sherin" tovuqli sariq Tim (1 kg)
100000|2900419|Til xolodesi (1 kg)
75000|2900396|Tovuq sosiska "Azizon" vakuumli (1 kg)
`],
  ['Go‘sht, tovuq va baliq', `
72000|4780014550079|Baliq "Van Food" 1000 g
48000|2900263|Butun tovuq "Sherin" (1 kg)
60000|4780128110060|Go‘sht "Ro‘zmetov" Myasnoy sunduk
135000|2900001|Mol go‘shti (1 kg)
215000|2900251|Mol tili "Sherin" (1 kg)
48000|4810168055769|Seld "Santa Bremor" 500 g
38000|4810168052447|Seld filesi "Matias" piyozli
30000|4780014550024|Seld filesi "Van Food" 190 g
42000|2900008|Tovuq boldiri "Safi" quruq sovuq (1 kg)
56000|2900376|Tovuq filesi "Sherin" quruq sovuq (1 kg)
36000|2900192|Tovuq okorochkasi "Sherin" quruq sovuq (1 kg)
150000|2900230|Tovuq qanotchalari "Ro‘zmetov" sharqona (1 kg)
72000|2900378|Tovuq qanotchalari "Sherin" uchisiz marinadlangan (1 kg)
48000|2900377|Tovuq qanotchalari "Sherin" uchisiz quruq sovuq (1 kg)
`],
  ['Muzlatilgan mahsulotlar', `
50000|2900167|Chuchvara (pelmen) (1 kg)
28000|4780111190192|Frikadelka "Visola" 300 g
32000|4780035832918|Kotlet "Kulinar" kurka go‘shtli parhez 450 g
35000|4780032520290|Kotlet "Musa" 6 dona 300 g
42000|4780035833588|Kotlet "Nishon Baxt" mol go‘shtli 400 g
34000|4780035831928|Kotlet "Nishon Baxt" tovuqli 400 g
38000|4780050640598|Kotlet "Safi" tovuqli pishloqli 500 g
38000|4780111190475|Kotlet "Visola" pishloqli
18000|4780111190345|Lag‘mon xamiri "Visola" 1 kg
10000|4780111190338|Lag‘mon xamiri "Visola" 500 g
18000|4780032520344|Pelmen "Adnan" 500 g
45000|4780032520917|Pitsa "Musa" pepperoni
31000|4780032520092|Teftel "Musa" 300 g
`],
  ['Sendvich va burgerlar', `
14000|4784412478663|Burger "Chempion" 5 dona
3000|6975043141574|Burger stik shashlik ta’mli
78000|2100000052417|Go‘shtli assorti "Zafran" (sosiska, kolbasa, go‘sht) (1 kg)
12000|4784569741563|Hot-dog "Chempion" 4 dona
12000|4786897351028|Sendvich "Chempion" chili
14000|4780156770120|Sendvich "Chempion" ketchupli
12000|4780159570017|Sendvich "Mehr" katta
6000|4780159570048|Sendvich "Mehr" kichkina
8000|470154730164|Sendvich "Sharqona" Kids
12000|4780154730157|Sendvich "Sharqona" Klassik
18000|4780154730065|Sendvich "Shoxona" qiymali
18000|4780154730133|Toster sendvich "Shoxona"
`],
  ['Yormalar va dukkaklilar', `
18000|4601780010003|Grechka "Makfa" 5x80 g
25000|4601780005399|Grechka "Makfa" yadritsa 800 g
18000|2900129|Grechka (1 kg)
17000|2900128|Guruch Alanga (1 kg)
19000|2900128010005|Guruch Alanga 1 kg (qadoqda)
23000|2900124|Guruch Lazir (1 kg)
23000|2900124010009|Guruch Lazir 1 kg (qadoqda)
13000|2900123|Guruch Super (1 kg)
6000|4780146520018|Manniy yorma "Kichkintoy" 300 g
19000|4601780006211|Manniy yorma "Makfa" 700 g
15000|4780014280341|Manniy yorma "Makiz" 700 g
12000|4780141650338|Manniy yorma "Millagro" 700 g
17000|4780141650536|Mosh "Millagro" 700 g
20000|4780141650192|Mosh "Millagro" 800 g
16000|2900125|Mosh (1 kg)
19000|4601780005436|No‘xat "Makfa" maydalangan 800 g
9000|4673729377287|No‘xat "Naturella"
10000|2900127|No‘xat (gorox) (1 kg)
15000|4601780010690|Perlovka "Makfa" 800 g
8000|2900126|Perlovka (1 kg)
16000|4780141650451|Qizil yasmiq "Millagro" 700 g
19000|4601780005443|Tariq "Makfa" 800 g
17000|4601780013493|Yorma parchalari "Makfa" 4 xil don 400 g
17000|4601780013592|Yorma parchalari "Makfa" 5 xil don 400 g
`],
  ['Un, shakar va xamir mahsulotlari', `
33000|4607013790018|Fruktoza "Nova Sweet" 250 g
10000|6262029100114|Ichimlik sodasi "Asian National" 500 g
7000|2100000051878|Ichimlik sodasi "Bashkir"
8000|4640001890031|Ichimlik sodasi "Unversal" 500 g
28000|2100000051014|Medovik xamiri "Baraka Sweets"
28000|2100000051229|Medovik xamiri katta 4 dona
19000|2900191|Oq qand (1 kg)
15000|4602112505426|Pishiriq aralashmasi "Pechyom doma" shokoladli
22000|4440201379622|Pitsa asosi "Aynur"
26000|4780157060015|Pitsa asosi "Visola"
25000|4780111190277|Qatlama xamir "Visola" 1000 g
20000|4780111190444|Qatlama xamir "Visola" 24 dona
18000|2900131|Shakar "Angren" (1 kg)
10000|4780079041468|Shakar kukuni "Grand"
15000|4607046120059|Shakar-rafinad "Chaykofskiy" 500 g
10000|4607046122794|Shakar-rafinad "Chaykofskiy" choy va kofe uchun 250 g
11000|2900052|Un "Korona" oliy nav (1 kg)
26000|4870200920608|Un "Korona" oliy nav 2 kg
24000|4601780014759|Un "Makfa" 2 kg
60000|4601780017835|Un "Makfa" 5 kg
13000|4601780014735|Un "Makfa" oliy nav 1 kg
10000|2900143|Un "Mo‘tabar" oliy (1 kg)
55000|4780086230121|Un "Mo‘tabar" oliy nav 5 kg
90000|4780029480330|Un "Sam Pasta" oliy nav 10 kg
13000|4780044890190|Un "Turon" oliy nav 1 kg
120000|4780044890091|Un "Turon" oliy nav 10 kg
60000|4780044890107|Un "Turon" oliy nav 5 kg
9000|2900142|Un non uchun (1 kg)
2000|8694587101186|Vanilli shakar "Kent" 5 g
3000|4780080190124|Vanilli shakar "Torto"
22000|4780111750020|Xamir "Aynur" 1000 g
3000|6917790980389|Xamir ko‘pirtirgich "Angel" 18 g
2000|8694587102176|Xamir ko‘pirtirgich "Kent" 10 g
3000|4780041660406|Xamir ko‘pirtirgich "Master" 18 g
7000|4680024090131|Xamirturush "Angel" 100 g
3000|4680024090186|Xamirturush "Angel" 15 g
3000|4680024090193|Xamirturush "Angel" 20 g
`],
  ['Makaronlar', `
16000|4870209681289|Jayma "Granum" milliy 300 g
8000|4690329012912|Makaron "Bottega del Sole" fettuchine
7000|4690329010765|Makaron "Bottega" rojki
8000|4690329010932|Makaron "Bottega" spagetti
7000|4690329010772|Makaron "Bottega" vitki
15000|4780014760416|Makaron "Davanti" assorti 700 g
6000|4780059320064|Makaron "Foods Makaron" spagetti 400 g
12000|4601780009922|Makaron "Makfa" chig‘anoq 400 g
18500|4601780026646|Makaron "Makfa" fettuchine
13000|4601780008956|Makaron "Makfa" kapalakcha 400 g
18500|4601780008154|Makaron "Makfa" kapellini uya 450 g
11000|4601780009885|Makaron "Makfa" pero lyubitelskiye 400 g
11000|4601780009861|Makaron "Makfa" rojki 400 g
11000|4601780006990|Makaron "Makfa" spiral 400 g
13000|4601780017149|Makaron "Makfa" svitki 400 g
15000|4601780007706|Makaron "Makfa" talyatelle uya 450 g
11000|4601780000578|Makaron "Makfa" triolli 400 g
11000|4601780007010|Makaron "Makfa" ulitka 400 g
12000|4601780006976|Makaron "Makfa" vermishel pautinka 400 g
11000|4601780007072|Makaron "Makfa" vitki 400 g
7000|4601780011390|Makaron "Makfa" yulduzcha 250 g
17000|4780014283526|Makaron "Makiz"
8000|4780014283465,4780014281096|Makaron "Makiz" 400 g
8000|4780014283366|Makaron "Makiz" lapsha 400 g
10000|4780014282598|Makaron "Makiz" makaron mahsuloti 400 g
16000|4780014281119|Makaron "Makiz" pautinka 500 g
10000|4780014283403|Makaron "Makiz" pero 400 g
16000|4780014283472|Makaron "Makiz" pero 700 g
16000|4780014283533|Makaron "Makiz" prujina 700 g
10000|4780014283458|Makaron "Makiz" rojki
16000|4780014283502,4780014280785,4780014283519|Makaron "Makiz" rojki 700 g
9000|4780014283427|Makaron "Makiz" spiral 400 g
20000|4780014281904|Makaron "Makiz" uya 500 g
6000|4780125870059|Makaron "Marjona" lapsha
12000|4870227270212|Makaron "Rollton" pero 400 g
12000|4870227270229|Makaron "Rollton" rojki 400 g
12000|4605496018285|Makaron "Rollton" spagetti 400 g
12000|4870227270236|Makaron "Rollton" spiral 400 g
12000|4870227270144|Makaron "Rollton" vermishel 400 g
12000|4870227270243|Makaron "Rollton" vitki 400 g
15000|2900148|Makaron "Tinchlik" Oliy (1 kg)
7000|4690329010741|Makaron "Yashkino" pero
7000|4690329010758|Makaron "Yashkino" spiral
`],
  ['Tez tayyor lapsha', `
7000|4780076940115|Funchoza "Amoy" 200 g
12000|4780031550014|Funchoza "Asl" 400 g
10000|2100000050482|Funchoza "Unversal" katta
8000|2100000050451|Funchoza "Unversal" kichkina
9000|4700000200252|Lapsha "Alkoni" Kimchi ramen 120 g
3000|4870227275163|Lapsha "Big Bon" mol go‘shti
11000|4605496013105|Lapsha "Big Bon" mol go‘shti 95 g
5000|4605496003991|Lapsha "Big Bon" mol go‘shti, tomat-bazilik sousli 75 g
6000|4605496019336|Lapsha "Big Bon" salsa 95 g
3000|4870227275156|Lapsha "Big Bon" tovuq go‘shti
5000|4605496020028|Lapsha "Big Bon" tovuq go‘shti (katta)
5000|4605496003984|Lapsha "Big Bon" tovuq, salsa sousli 75 g
11000|4870227274814|Lapsha "Big Bon" wok yakisoba 85 g
5000|4780030393919|Lapsha "Bistro" 90 g
4000|4780127370267|Lapsha "Bon Zon"
3500|4780127370182|Lapsha "Bon Zon" achchiq 90 g
3500|4780127370168|Lapsha "Bon Zon" tovuq go‘shti 90 g
12000|4607065581701|Lapsha "Chan Ramen"
12000|4607065581695|Lapsha "Chan Ramen" chili
14000|4670518270026|Lapsha "Chan Ramen" Kimchi
12000|4607065581725|Lapsha "Chan Ramen" koreyscha an’anaviy
12000|4607065581732|Lapsha "Chan Ramen" tovuqli
5000|4780029512451,4780029512468|Lapsha "Chef" gurmanlar uchun 75 g
10000|4780029512925|Lapsha "Chef" stakan
9000|4607065581619|Lapsha "Doshirak" mol go‘shti lotok
3000|4607065581657|Lapsha "Doshirak" tovuq go‘shti 60 g
9000|4607065581589|Lapsha "Doshirak" tovuq lotok 90 g
4000|4780029511980|Lapsha "Hot Lunch" achchiq mol go‘shti
4000|4780029510044|Lapsha "Hot Lunch" achchiq tovuq 90 g
5000|4780029512437|Lapsha "Hot Lunch" koreyscha ramen
5000|4780029511393|Lapsha "Hot Lunch" sousli
7000|4780029511553|Lapsha "Hot Lunch" sousli 90 g
5000|4780029511409|Lapsha "Hot Lunch" sousli achchiq
4000|4780029510020|Lapsha "Hot Lunch" tovuqli 90 g
12000|4601780018757|Lapsha "Makfa" 450 g
5000|4780030393636|Lapsha "MMM" 90 g
5000|4870227273039|Lapsha "Rollton" achchiq mol go‘shti
9000|4605496021698|Lapsha "Rollton" achchiq mol go‘shti 100 g
5000|4870227273022|Lapsha "Rollton" achchiq tovuq
8000|4605496022497|Lapsha "Rollton" halol qo‘y go‘shti lotok 90 g
9000|4605496022374|Lapsha "Rollton" halol tovuq lotok 100 g
5000|4870227273015|Lapsha "Rollton" mol go‘shti
3000|4870227273640|Lapsha "Rollton" mol go‘shti 60 g
9000|4605496022367|Lapsha "Rollton" mol go‘shti lotok 100 g
5000|4870227273008|Lapsha "Rollton" tovuq go‘shti
3000|4870227273657|Lapsha "Rollton" tovuq go‘shti 60 g
8000|4605496016687|Lapsha "Rollton" tovuq lotok 90 g
9000|4605496021704|Lapsha "Rollton" tovuq o‘tkir chili lotok 100 g
6000|4605496019442|Lapsha "Rollton" tovuqli 70 g
8000|2100000050055|Lapsha "Sam Pasta" kuksi 300 g
6000|4870227271516|Pyure "Rollton" suxarikli 40 g
8000|4870227271493|Pyure "Rollton" tovuq ta’mli 40 g
`],
  ['O‘simlik yog‘i', `
48000|4780052611268|Kungaboqar moyi "Lazzat" 1,8 L
93000|4607083554428|Kungaboqar moyi "Makfa" oleina 2,7 L
30000|4607083550482|Kungaboqar moyi "Oleyna" 1 L
88000|4607083550505|Kungaboqar moyi "Oleyna" 3 L
135000|4607083550529|Kungaboqar moyi "Oleyna" 5 L
110000|4780052611749|Kungaboqar moyi "Pazanda" 4,75 L
27000|4601576005480|Kungaboqar moyi "Shchedroye Leto" 1 L
23000|4660129560197|Kungaboqar moyi "Vivid" 1 L
46000|4780052611824|Kungaboqar moyi "Xozyayka" 1,8 L
25000|4780065751739|O‘simlik yog‘i "Milter" 1 L
48000|4780065751746|O‘simlik yog‘i "Milter" 2 L
26000|4620017750321|Paxta moyi "Bestin" oliy nav 1 L
25000|4780160140049|Paxta moyi "Bon Debut" 1 L
23000|4780140000011|Paxta moyi "Kattaqo‘rg‘on" 1 L
23000|4780084170047|Paxta moyi "Kattaqo‘rg‘on" 1 L (yangi)
65000|8690133006967|Zaytun moyi "Kent Boringer"
40000|8682759633764|Zaytun moyi "Oasis" Extra Virgin
45000|8684862336020|Zaytun moyi "Oasis" Veranda
9000|2100000050536|Zig‘ir moyi "Unversal"
`],
  ['Ziravorlar, tuz va sirka', `
1000|8694587110515|Bulyon kubik "Kent" mol go‘shti 10 g
2000|2100000051366|Kraxmal "Omega"
5000|4680024090803|Limon kislotasi "Angel" 50 g
7000|4780079041406|Qizil qalampir "Grand" 130 g
30000|4780079041437|Qora qalampir "Grand"
10000|4780022470758|Sirka "RIM"
5000|2100000050512,2100000052790|Sirka "Unversal" 70%
5000|4780017910269|Tuz "Lotus" 100 g
7000|2100000052806|Tuz "Lotus" 200 g
1000|6901377000508,4780126520083|Tuz "Lotus" koreys
5000|4780040980062|Tuz "Lotus" o‘rtacha
4000|2100000053391|Tuz "Saodat"
2000|4780022920062|Tuz "Saodat" osh tuzi mayda
4000|4780033870066|Tuz "Sifat" oliy nav
4000|4780053060041|Uzum sirkasi "Unversal"
4000|4780099950719|Zanjabil ziravori
3000|4780019769896|Zira "Asil"
15000|4780079041345|Zira "Grand"
3000|2100000052202|Ziravor "Aeco" dafna yaprog‘i
4000|4780056410843|Ziravor "Aeco" qora qalampir
12000|4780079041567|Ziravor "Grand"
20000|4780079041369|Ziravor "Grand" 160 g
12000|4780079041598|Ziravor "Grand" 170 g
12000|4780079041581|Ziravor "Grand" 200 g
11000|4780079041413|Ziravor "Grand" palov uchun mayiz 160 g
12000|4780079041451|Ziravor "Grand" qora sedana
8000|4780079041390|Ziravor "Grand" Spice
3000|4780099950696|Ziravor "LTZ" dolchin
3000|4780012487964|Ziravor "LTZ" go‘sht uchun 20 g
3000|4780012487971|Ziravor "LTZ" jarkop uchun 20 g
2000|4780012488015|Ziravor "LTZ" Korol priprav universal 20 g
2000|4780012488053|Ziravor "LTZ" manti uchun 20 g
2000|4780012487995|Ziravor "LTZ" okorochka uchun 25 g
3000|4780012482099|Ziravor "LTZ" rozmarin 15 g
2000|4780012487896|Ziravor "LTZ" salat uchun 20 g
3000|4780012488039|Ziravor "LTZ" shashlik uchun 20 g
2000|4780012488046|Ziravor "LTZ" sho‘rva uchun 20 g
2000|4780012487940|Ziravor "LTZ" somsa uchun 20 g
3000|4780012487957|Ziravor "LTZ" universal plus 20 g
2000|4603673680188|Ziravor "Omega"
2000|4780021590914|Ziravor "Omega" funchoza uchun 25 g
3000|4780021590136|Ziravor "Omega" go‘sht uchun 30 g
2000|4780021590884|Ziravor "Omega" koreyscha sabzi uchun 25 g
2000|4780021590839|Ziravor "Omega" lag‘mon uchun 25 g
2000|4780056410737|Ziravor "Omega" manti uchun
2000|4780021590822|Ziravor "Omega" manti uchun 25 g
3000|4780021592215|Ziravor "Omega" o‘zbekcha palov uchun 25 g
2000|4780056410591|Ziravor "Omega" palov uchun
3000|4780021590099|Ziravor "Omega" palov uchun 20 g
3000|4870144010014|Ziravor "Omega" qalampir
3000|4780021590129|Ziravor "Omega" qora qalampir hind 50 g
2000|4780056411529|Ziravor "Omega" qozon-kabob uchun
3000|4780021592178|Ziravor "Omega" qozon-kabob uchun 25 g
2000|4780021590112|Ziravor "Omega" shashlik uchun
10000|4780021591188|Ziravor "Omega" shashlik uchun 170 g
3000|4780021590877|Ziravor "Omega" sho‘rva uchun 25 g
10000|4780056411208|Ziravor "Omega" somsa uchun
10000|4780021591218|Ziravor "Omega" universal 100 taom 170 g
2000|4780021590891|Ziravor "Omega" universal 25 g
2000|4603673881455|Ziravor "Pripravich" dafna yaprog‘i 20 g
2000|4870001420079|Ziravor "Pripravich" qalampir
3000|4610000822159|Ziravor "Pripravich" zira 10 g
6000|4870227270267|Ziravor "Rollton" mol go‘shti 90 g
6000|4870227270274|Ziravor "Rollton" tovuq 90 g
3000|4870006480429|Ziravor "Royal" qora qalampir
`],
  ['Ketchup, mayonez, souslar', `
13000|4780046630251|Adjika "Ajr" 325 g
18000|4604248014797|Adjika "Maheev" achchiq 190 g
8000|4780065754280|Chili sous "Milter" qalampirli 200 g
10000|4640174750194|Ketchup "Admiral"
6000|4780041690083|Ketchup "Admiral" 300 ml
24000|4640174750712|Ketchup "Baltimor" sarimsoqli 700 g
24000|4640174750729|Ketchup "Baltimor" shashlik uchun 700 g
10000|4640174750217|Ketchup "Baltimor" tomatli
12000|4640174750019|Ketchup "Calve" cherri
12000|4640174750309|Ketchup "Calve" tabasko qalampirli
16000|4780012600431|Ketchup "Elena" achchiq 0,5 L
15000|4604248032180|Ketchup "Maheev" achchiq 300 g
15000|4604248020743|Ketchup "Maheev" chili 300 g
23000|4604248003050|Ketchup "Maheev" chili 500 g
15000|4604248020750|Ketchup "Maheev" lecho 300 g
23000|4604248003043|Ketchup "Maheev" shashlik uchun 500 g
15000|4604248020804|Ketchup "Maheev" tatarcha 300 g
7000|4780012451088|Ketchup "Maks"
6000|4780012451101|Ketchup "Maks" 300 g
14000|4780012451071|Ketchup "Maks" juda achchiq 1 kg
16000|4640174750033|Mayonez "Calve" klassik 400 g
17000|4640174750507|Mayonez "Calve" provansal
17000|4640174750538|Mayonez "Calve" zaytunli 400 g
16000|4780012601315|Mayonez "Elena" bedana tuxumli
16000|4780012600417|Mayonez "Elena" pishloqli 500 g
41000|4604248003098|Mayonez "Maheev" bedana tuxumli 770 ml
33000|4604248003326|Mayonez "Maheev" bedana tuxumli chelakcha 800 g
24000|4604248030285|Mayonez "Maheev" provansal
21000|4604248000349|Mayonez "Maheev" provansal 400 g
22000|4604248000851|Mayonez "Maheev" provansal limon sharbatli 400 ml
15000|4604248002404|Mayonez "Maheev" provansal limon sharbatli 67% 200 g
39000|4604248002640|Mayonez "Maheev" provansal limon sharbatli 800 ml
14000|4604248002411|Mayonez "Maheev" zaytunli 200 g
8000|4780012450494|Mayonez "Maks" 300 g
9000|4780012450920|Mayonez "Maks" qaymoqli
10000|4780041121754|Mayonez "Maselko" bedana tuxumli
28000|4780041121761|Mayonez "Maselko" bedana tuxumli 770 g
17000|4780065751999|Mayonez "Milter" uy mayonezi 380 g
30000|4780065752002|Mayonez "Milter" uy mayonezi 750 g
35000|6262004907585|Sous "Kalleh" balzamik anor 400 g
16000|4604248018276|Sous "Maheev" pishloqli 200 ml
16000|4604248018290|Sous "Maheev" qaymoq-sarimsoqli 200 ml
16000|4604248018269|Sous "Maheev" sezar 200 ml
12000|8681030127411|Sous "Veranda" limonli
18000|4780030690186|Tomat pasta "Marinelle" 430 ml
32000|4780023060125|Tomat pasta "O‘rikzor" 1 L
19000|4780023060132|Tomat pasta "O‘rikzor" 500 ml
25000|4780042230011|Tomat pasta "Tanais" 1 L
36000|4870237753569|Xalapeno "Hi Food" 550 g
23000|4870237752890|Xalapeno "Hi Food" achchiq 250 g
16000|4604248012632|Xantal "Maheev" donador 190 g
16000|4604248012618|Xantal "Maheev" russkaya 190 g
`],
  ['Konservalar', `
20000|4780030690070|Assorti "Marinelle" N6 720 ml
32000|4232290678|Assorti "Mazza" 1,8 L
30000|2100000050758|Assorti "Zuhro" 1,8 L
14000|4780082180031|Assorti marinadlangan "Shahram Gold" 550 ml
25000|4751017404270,4751017402825|Baliq konservasi "Salmon" Atlantic
25000|4751017402849|Baliq konservasi "Salmon" zaytunli
19000|4780037060418|Baqlajon halqa sousda "Marinelle" 500 ml
19000|4780037060463|Baqlajon sousda "Marinelle" 500 ml
19000|4780037060128|Baqlajon tomat va sarimsoqli "Marinelle" 500 ml
26000|4234567890|Bodring "Mazza"
20000|4780037060302|Bodring sarimsoq va ukropli "Marinelle" 720 ml
25000|4751017402924|Kilka "Banga" salmon
15000|4814900003421|Kilka "King" tomat sousida
30000|4750265001057,4750265001071|Kilka "Riga Gold" Delicatesse
18000|4607175487214|Kilka "Sweet Life" tomat sousida qovurilgan 240 g
22000|4607175487443|Kilka "Tasty Tins" tomat sousida 240 g
22000|4620016640548|Kilka "Tradisii Kachestva" eksklyuziv 240 g
20000|4751001583790|Kilka tomat sousida "Riga Gold" 240 g
18000|2100000050765|Konserva "Zuhro" Samo 1 L
18000|4780041112639|Kornishon "Foodmaxx" adjikali 430 g
17000|2100000051939|Kornishon "Golden" 1 L
18000|4780072120061|Kornishon "Orzu" 1 L
18000|4780041450205|Kornishon "Unversal"
45000|2100000052493|Kornishon assorti "Ezoz" 3 L
23000|4788651674561|Lecho "Hikmat" 750 g
35000|4780108260372|Losos "MoeMore" o‘z sharbatida 160 g
10000|6985351253630|Makkajo‘xori "Naturale" shirin
10000|4820055372145|Makkajo‘xori "Naturella"
12000|6920066731257|Makkajo‘xori "Naturella" shakarli
12000|4780024700037|Makkajo‘xori "Retro Seriya" shirin
18000|4606530001898|Makkajo‘xori "Veranda" 340 g
16000|4780030690049|Pomidor marinadlangan "Marinelle" 720 ml
19000|4606530001317|Qizil loviya "Safa"
20000|4780068930032|Qo‘ziqorin marinadlangan "Selest" 0,5 L
18000|4780037060111|Sabzavot ikrasi "Marinelle" 500 ml
20000|4780144700061|Shampinyon "Hi Food" 430 g
30000|2100000050499|Shampinyon "Meranda" 0,5 L
40000|4750616000258|Shprot moyda "Brivais Vilnis" yirik 190 g
29000|4607175485210|Shprot qovurilgan "Fried Sprats" 260 g
48000|4751001585343|Shprot tomat sousida "Riga Gold" shisha 250 g
68000|4780144700351|Tushonka "RIM" Premium Gold 325 g
43000|4780144700344|Tushonka "RIM" qizil 430 g
34000|4780144700153|Tushonka "RIM" qora 325 g
43000|4780144700337|Tushonka "RIM" qora 430 g
48000|4607017616680|Tushonka mol go‘shti "Ova"
13000|2100000050970|Tuzlama assorti "Sohib aka"
8000|4603406000870|Yashil no‘xat "Kanada Grin"
10000|4620405701218|Yashil no‘xat "Naturale"
12000|4603406004489|Yashil no‘xat "Naturella"
32000|8435761500704|Zaytun danaksiz "Santarrita"
`],
  ['Murabbo, shokolad pasta, quyultirilgan sut', `
24000|4607073976896|Chernika shakar bilan "Buzdyakskiy"
38000|4604248006938|Jem "Maheev" apelsin 400 g
22000|4604248017712|Jem "Maheev" limon-zanjabil 300 g
38000|4604248017767|Jem "Maheev" limon-zanjabil 400 g
21000|4604248006877|Jem "Maheev" malina 300 g
38000|4604248016272|Jem "Maheev" olcha 400 g
21000|4604248013240|Jem "Maheev" o‘rmon mevalari 300 g
21000|4604248006204|Jem "Maheev" qulupnay 300 g
20000|4780065755225|Jem "Milter" smorodina 900 g
55000|123456789128|Jem "RIM" malina 1 L
25000|4780127480119|Jem "RIM" malina 470 g
24000|4607073976919|Malina shakar bilan "Buzdyakskiy"
50000|4870237751602|Murabbo "Hi Food" chernika 900 g
50000|4870237750803|Murabbo "Hi Food" maymunjon (yejemalina) 900 g
50000|4870237750735|Murabbo "Hi Food" olcha 900 g
50000|4870237753316|Murabbo "Hi Food" olxo‘ri 900 g
50000|4870237750742|Murabbo "Hi Food" o‘rik 900 g
17000|4780037460591|Murabbo "Mumtoz" o‘rik
25000|123456789128|Murabbo "Natural" malina 500 g
20000|2100000051465|Murabbo "Safo" malina 450 g
24000|4607073977831|Qora smorodina shakar bilan "Buzdyakskiy"
24000|4607073976926|Qulupnay shakar bilan "Buzdyakskiy"
19000|4640019492715|Quyultirilgan sut "Ahmatboy" 450 g
31000|4600452000267|Quyultirilgan sut "Babyfox" shokoladli
45000|9557727929219|Quyultirilgan sut "Doreen" 1000 g
18000|9557727929202|Quyultirilgan sut "Doreen" 390 g
22000|9557727929288|Quyultirilgan sut "Doreen" 505 g
12000|4780041123017|Quyultirilgan sut "Maselko" Lakomka 8,5%
30000|4780041120733|Quyultirilgan sut "Maselko" Lakomka 8,5% chelakcha 900 g
30000|4780041123352|Quyultirilgan sut "Maselko" qulupnay 8,5%
12000|4780041123000|Quyultirilgan sut "Maselko" Zayka 8,5%
10000|4780041120641|Quyultirilgan sut "Maselko" Zayka 8,5% 250 g
30000|4780041120719|Quyultirilgan sut "Maselko" Zayka 8,5% chelakcha 900 g
36000|4870222376391|Quyultirilgan sut "Moo Moo" 1100 g
16000|4870222376407|Quyultirilgan sut "Moo Moo" 450 g
28000|2100000051588|Quyultirilgan sut "Moo Moo" 850 g
18000|4600452025680|Quyultirilgan sut "Nut Story" yeryong‘oqli
15000|4640019492524|Quyultirilgan sut "Ochen Vkusnaya" 330 g
31000|4620007395617|Quyultirilgan sut "Vesna" 900 ml
14000|4780037460140|Shaqaroq murabbosi "Mumtoz"
26000|4780033020546|Shokolad pastasi "Chococream" 190 g
25000|4780033020584|Shokolad pastasi "Chococream" 200 ml
31000|4780033020034|Shokolad pastasi "Chococream" 300 g
35000|4780033020591|Shokolad pastasi "Chococream" 300 ml
50000|4780033020539|Shokolad pastasi "Chococream" 500 g
54000|4780033020096|Shokolad pastasi "Chococream" 600 g
72000|4780033020133|Shokolad pastasi "Chococream" 900 g
40000|4780033020058|Shokolad pastasi "Chococream" chelakcha 400 g
40000|4780033021789|Shokolad pastasi "Chococream" gitara 400 g
36000|4780033020065|Shokolad pastasi "Chococream" kvadrat 400 g
6000|4780029511737|Shokolad pastasi "Chococream" Strobar
40000|4780033020140|Shokolad pastasi "Chocotella" yong‘oqli 330 g
65000|8000500365007|Shokolad pastasi "Ferrero Rocher" 75 g
10000|8694587148150|Shokolad pastasi "Kent" tayoqchali
15000|4780030393674|Shokolad pastasi "Krember" Chocoland 150 ml
22000|4780030393681|Shokolad pastasi "Krember" Chocoland 250 ml
34000|4780030393698|Shokolad pastasi "Krember" Chocoland 400 g
31000|4780021280877|Shokolad pastasi "Krember" Chocoland 400 ml
14000|4780021281201|Shokolad pastasi "Krember" Well Nut 150 g
42000|7622202245640|Shokolad pastasi "Milka" yong‘oqli 180 g
60000|7622202237171|Shokolad pastasi "Milka" yong‘oqli 350 g
48000|80177425|Shokolad pastasi "Nutella" 180 g
20000|2100000050833|Zig‘ir moyi 0,5 L
`],
  ['Quruq nonushta va bo‘tqalar', `
22000|5900020031587|Quruq nonushta "Nesquik" 125 g
30000|5900020013491,5900020023698|Quruq nonushta "Nesquik" 225 g
43000|5900020036797|Quruq nonushta "Nesquik" 310 g
36000|4600680025575|Quruq nonushta "Xrutka" 460 g
18000|4606272023776|Quruq nonushta "Xrutka" multizlak 230 g
34000|4600680029382|Quruq nonushta "Xrutka" qulupnay va vanil 375 g
20000|4606272023752|Quruq nonushta "Xrutka" shokoladli halqachalar 210 g
59000|2900417|Shokoladli xlopya "Sladus" Choko xrust (1 kg)
10000|4600680029726|Suli bo‘tqasi "Bistrov" brusnika va asal
34000|4600680029641|Suli bo‘tqasi "Bistrov" gurmanlar uchun assorti
10000|4600680029702|Suli bo‘tqasi "Bistrov" mayiz va yong‘oq
10000|4600680251363|Suli bo‘tqasi "Bistrov" o‘rmon mevalari
10000|4600680251387|Suli bo‘tqasi "Bistrov" qulupnay
10000|4600680016108|Suli bo‘tqasi "Bistrov" shaftoli va olma
27000|4601780019730|Suli bo‘tqasi "Makfa" assorti
`],
  ['Choylar', `
28000|54881004718|Choy "Ahmad Tea" Jasmine ko‘k 25x2 g
35000|54881017534|Choy "Ahmad Tea" kardamon 200 g
35000|54881003971|Choy "Ahmad Tea" ko‘k mevali to‘plam 20x2 g
35000|54881006989|Choy "Ahmad Tea" mango 20x2 g
35000|54881017862|Choy "Ahmad Tea" mango va lichi 20x2 g
20000|4780061092881|Choy "Bayce" 93-68 ko‘k
10000|4780061091495|Choy "Bayce" 95 Secret ko‘k
10000|4780061092010|Choy "Bayce" ko‘k limon 25 paket
10000|4780061091624|Choy "Bayce" ko‘k limon 80 g
10000|4780061091501|Choy "Bayce" ko‘k malina 80 g
10000|4780061091525|Choy "Bayce" ko‘k olma 80 g
10000|4780061091518|Choy "Bayce" ko‘k qulupnay 80 g
10000|4780061091532|Choy "Bayce" ko‘k shaftoli 80 g
10000|4780061091549|Choy "Bayce" ko‘k smorodina
15000|4780061091617|Choy "Bayce" qora limon
12000|4780061091921|Choy "Bayce" qora limon 25x2 g
15000|4780061091563|Choy "Bayce" qora malina 80 g
15000|4780061091587|Choy "Bayce" qora olma 80 g
15000|4780061091570|Choy "Bayce" qora qulupnay 80 g
15000|4780061091594|Choy "Bayce" qora shaftoli 80 g
15000|4780061091600|Choy "Bayce" qora smorodina
23000|4780039051575|Choy "Bruckner" ko‘k
10000|4780039050516|Choy "Bruckner" ko‘k mevali limon
10000|4780039050530|Choy "Bruckner" ko‘k mevali malina
10000|4780039050547|Choy "Bruckner" ko‘k mevali shaftoli
10000|4780039050721|Choy "Bruckner" qora mevali bergamot
10000|4780039050660|Choy "Bruckner" qora mevali olma
10000|4780039050707|Choy "Bruckner" qora mevali shaftoli
18000|4780039051728|Choy "Bruckner" qora qulupnay
18000|4620015858579|Choy "Curtis" Beauty 25 g
18000|4620015852553|Choy "Curtis" Blueberries Blues 20x1,8 g
18000|4620015851051|Choy "Curtis" Delicate Mango 20x1,8 g
18000|4620015850351|Choy "Curtis" Hugo Cocktail 20x1,8 g
18000|4620015858531|Choy "Curtis" Immuno 25 g
18000|4620015851952|Choy "Curtis" Strawberry Mojito
18000|4607051158672|Choy "Curtis" Summer Berries 20x1,7 g
18000|4607051158269|Choy "Curtis" Sunny Lemon 20x1,7 g
25000|4791021963240,4791021963257|Choy "Impra" assorti qora 25+5
25000|4791021915218|Choy "Impra" Black Leaf 100 g
20000|4791021002796|Choy "Impra" Green Gun Powder 100 g
22000|4791021963202|Choy "Impra" limon qora 25+5
22000|4791021963233|Choy "Impra" malina qora 25+5
22000|4791021963172|Choy "Impra" olma qora 25+5
25000|4791021915171|Choy "Impra" Pure Ceylon 100 g
22000|4791021963226|Choy "Impra" qulupnay qora 25+5
25000|4791021915249|Choy "Impra" Red yirik bargli 100 g
25000|4791021963219|Choy "Impra" shaftoli qora 25+5
22000|4791021963189|Choy "Impra" smorodina qora 25+5
8000|4780128621269|Choy "Istiqlol" CTC qora 80 g
8000|4780128621221|Choy "Istiqlol" olma qora
8000|4780128621214|Choy "Istiqlol" shaftoli 80+5 g
15000|4870002325304|Choy "Piala" kechki
15000|4870002320477|Choy "Piala" Keniya klassik 25 paket
13000|4870002320392|Choy "Piala" Keniya qora
10000|4870001571795|Choy "Piala" ko‘k o‘rta bargli 100 g
15000|4870001571993|Choy "Piala" ko‘k saralangan 25 paket
18000|4870001572419|Choy "Piala" Lux Citrus Blend ko‘k 25 paket
13000|4870002323164|Choy "Piala" qora granulali kechki 100 g
10000|4791021948957|Choy "Royal Elixir" granulali
10000|4780073980411|Choy "Silver" Milk Oolong ko‘k 90 g
10000|4780073980664|Choy "Silver" qora Earl Grey
16000|4780073980657|Choy "Silver" qora Pekoe
40000|2900145|Choy "Tinchlik" ajdar (1 kg)
48000|2900144|Choy "Tinchlik" qo‘rg‘oshin (1 kg)
40000|2900146|Choy "Tinchlik" Yaxshi choy (1 kg)
20000|608410919617|Choy "Tudor" ko‘k jasminli 25x2 g
20000|608410919631|Choy "Tudor" limon 25x2 g
20000|4813785000440|Sikoriy "Stoletov" chernika 100 g
20000|4813785000242|Sikoriy "Stoletov" klassik 100 g
20000|4813785002246|Sikoriy "Stoletov" qaymoqli 100 g
20000|4813785000518|Sikoriy "Stoletov" Utro s sikoriyem 100 g
`],
  ['Kofe va kakao', `
10000|4780146520056|Kakao "G-Nur"
40000|4607085683898|Kakao "K-Grand" Grand Mix
8000|8694587102305|Kakao "Kent" 25 g
65000|8445290452979|Kakao "Nesquik" 420 g
5000|8991002103085|Kapuchino "Good Day" 25 g
5000|8996001414002|Kapuchino "Torabika" 25 g
5000|8998666001948|Kapuchino "Torabika" Mocchato 25 g
6000|6261249800040|Kofe "Batsam" 3in1
6000|6261249800026|Kofe "Batsam" Cappuccino
6000|6261249800200|Kofe "Batsam" Hot Chocolate
3000|4607024898215|Kofe "Bridge" 3in1 latte
3000|4607024898086|Kofe "Bridge" mokkachino
5000|8711000546581|Kofe "Carte Noire" oq
3000|8714599516966|Kofe "Carte Noire" Original 1,8 g
5000|8996001431054|Kofe "Choco Lotto" kapuchino
15000|4780051071384|Kofe "Chortoq" kapuchino
4000|8711000545539|Kofe "Jacobs" 3in1
3000|8714599630310|Kofe "Jacobs" Barista Americano 1,8 g
4000|8714599108475|Kofe "Jacobs" Cappuccino Classic
4000|8714599108505|Kofe "Jacobs" Caramel Latte
76000|8711000579510|Kofe "Jacobs" Caramel Latte (katta)
76000|8711000524589|Kofe "Jacobs" Choco Cappuccino 500 g
28000|8714599515921|Kofe "Jacobs" Classic 33 g
5000|8711000692493|Kofe "Jacobs" Dubai
4000|8711000600795|Kofe "Jacobs" Gold
4000|8711000545546|Kofe "Jacobs" Hazelnut
4000|8711000601129|Kofe "Jacobs" Intense
4000|8711000601082|Kofe "Jacobs" kapuchino
5000|8711000601105|Kofe "Jacobs" karamel
5000|8714599412497|Kofe "Jacobs" Latte
5000|8711000701171|Kofe "Jacobs" Milka
3000|8711000545522|Kofe "Jacobs" Monarch 1 dona
3000|8714599518830|Kofe "Jacobs" Monarch 1,8 g
65000|8714599512074|Kofe "Jacobs" Monarch 150 g
220000|8714599103463|Kofe "Jacobs" Monarch 500 g
108000|8711000578483|Kofe "Jacobs" Monarch 95 g
34000|8714599107515|Kofe "Jacobs" Monarch shisha 47,5 g
60000|8714599107492|Kofe "Jacobs" Monarch shisha 95 g
4000|8711000601167|Kofe "Jacobs" Original
2000|8711000545621|Kofe "Jacobs" Original 3in1
155000|4780158570018|Kofe "Jacobs" to‘plam 190 g + krujka
87000|4607001771043|Kofe "Jacobs" Velvet 95 g
3500|8887290002240|Kofe "MacCoffee"
2000|8887290101004|Kofe "MacCoffee" 3in1 20 g
2000|8887290080002|Kofe "MacCoffee" 3in1 Max Classic 16 g
2000|8887290087001|Kofe "MacCoffee" 3in1 Max kuchli
3500|8886300800029|Kofe "MacCoffee" Cafe Pho 24 g
2000|8887290101905|Kofe "MacCoffee" Caramel 18 g
4000|8887290002141|Kofe "MacCoffee" Di Torino 25,5 g
4000|8887290002233|Kofe "MacCoffee" Di Torino dolchinli 25,5 g
2000|8887290101707|Kofe "MacCoffee" Hazelnut 18 g
15000|8887290112024|Kofe "MacCoffee" Milk Original banka 240 ml
3000|8711000590263|Kofe "Maxwell House" 3in1
7000|9556001228345|Kofe "Milo"
2000|46284006,46284044|Kofe "Nescafe" 1 dona
3000|46226938|Kofe "Nescafe" 3in1 karamel 16 g
5000|46220721|Kofe "Nescafe" Cappuccino 18 g
5000|8445290980380|Kofe "Nescafe" choko latte
2000|46284020|Kofe "Nescafe" Classic 1 dona
17000|4600680010564|Kofe "Nescafe" Classic 34 g
26000|4600680010588|Kofe "Nescafe" Classic 60 g
26000|46226686|Kofe "Nescafe" Classic shisha 47,5 g
27000|4600680000497|Kofe "Nescafe" Gold 40 g
42000|4600680038186|Kofe "Nescafe" Gold 70 g
47000|4600680000534|Kofe "Nescafe" Gold 75 g
90000|4600680000640|Kofe "Nescafe" Gold shisha 190 g
32000|49500595,46204837|Kofe "Nescafe" Gold shisha 47,5 g
5000|46220714|Kofe "Nescafe" Latte 18 g
5000|8445290980915|Kofe "Nescafe" latte vanil
3000|46226921|Kofe "Nescafe" Rich & Creamy 14,5 g
50000|4607001771005|Kofe "Nescafe" Velvet 95 g
3000|4607024898079|Kofe "Yashkino" kapuchino 20 g
3000|4600452023341|Kofe "Yashkino" karamel
3000|4600452023358|Kofe "Yashkino" o‘rmon yong‘og‘i
20000|4813785000501|Kofe ichimligi "Stoletov" arpa 100 g
50000|8887290140003|Quruq slivki "MacCoffee" Creme 300 g
45000|8801037014327|Quruq sut "Frima" 500 g
30000|8801814000703|Quruq sut "Klassik Ledi" 500 g
72000|2900178|Quruq sut "Non Dairy Creamer" (1 kg)
15000|4780049390145|Slivki "Dave" 150 ml
`],
  ['Suv', `
6000|4780069000093|Mineral suv "BonAqua"
3000|4780069000086,4780069000055|Mineral suv "BonAqua" 0,5 L
5000|4780069001137,4780069001120|Mineral suv "BonAqua" 1 L
6000|4780069000062|Mineral suv "BonAqua" 1,5 L
18000|4860019001346|Mineral suv "Borjomi" 0,5 L
23000|4860019001360|Mineral suv "Borjomi" PET 1 L
7000|4780051070158|Mineral suv "Chortoq" 0,25 L
9000|4780051070066|Mineral suv "Chortoq" 0,33 L
12000|4780051070011|Mineral suv "Chortoq" 0,5 L
15000|4780051070073|Mineral suv "Chortoq" 0,75 L
5000|4780051070943|Mineral suv "Chortoq" anor
9000|4780051070691|Mineral suv "Chortoq" bazilik-rayhon 0,33 L
11000|4780051070431|Mineral suv "Chortoq" gazli 1 L
14000|4780051070448|Mineral suv "Chortoq" gazli 1,5 L
5000|4780051071025|Mineral suv "Chortoq" limon 0,5 L
5000|4780051070929|Mineral suv "Chortoq" nok ta’mli
5000|4780051071063|Mineral suv "Chortoq" yalpiz
2000|4780111550705|Suv "Chernogolovka" mineral 0,5 L
4000|4865602000027|Suv "Chortoq" gazlangan 1 L
6000|4780051070653|Suv "Chortoq" gazlangan 1,5 L
7000|4780051270039|Suv "Eco" 5 L
4000|4780012960061|Suv "Hydrolife" gazli 1 L
5000|4780012960078|Suv "Hydrolife" gazli 1,5 L
5000|4780012960092|Suv "Hydrolife" gazsiz 1,5 L
12000|4780012960214|Suv "Hydrolife" gazsiz 10 L
8000|4780012960108|Suv "Hydrolife" gazsiz 5 L
3000|4780012960153|Suv "Hydrolife" gazsiz Eco 0,5 L
4000|4780012960177|Suv "Hydrolife" gazsiz Eco 1 L
3000|4780042470509|Suv "Santal" 0,5 L
4000|4780042470516|Suv "Santal" 1 L
5000|4780030113029|Suv "Santal" 1,5 L
4000|4780042470547|Suv "Santal" gazli 1 L
5000|4780042470554|Suv "Santal" gazli 1,5 L
5000|4780042470523|Suv "Santal" gazsiz 1,5 L
2000|4780075180109|Suv "Sip" gazsiz 0,5 L
4000|4780143140295|Suv "Tibet" gazli 1 L
5000|4780143140301|Suv "Tibet" gazli 1,5 L
12000|4780066860164|Suv "Zam-zam" 5 L
`],
  ['Gazli ichimliklar', `
12000|4600068058010|"Moxito" klassik
6000|4780068439399|"Moxito" kokteyl
4000|4780015532777|"Moxito" laym, yalpiz va mango
6000|4780068439214|"Moxito" laym-mango-yalpiz
12000|4600068058058|"Moxito" qulupnay
6000|4780068439207|"Moxito" qulupnay-laym
6000|4780068439535|"Moxito" rezavor miks va laym
11000|4780069000147|Coca-Cola 1 L
16000|5449000000439|Coca-Cola 1,5 L
19000|4780069000734|Coca-Cola 2 L
5000|2100000052301|Coca-Cola 250 ml banka
6000|4780069000482|Coca-Cola Classic banka 250 ml
10000|4780069000987|Coca-Cola Classic banka 450 ml
9000|4780069000017|Coca-Cola Classic shisha 0,25 L
9000|4780069000659|Coca-Cola Zero 0,25 L
12000|4780069000697|Coca-Cola Zero Sugar 1 L
9000|64780069000024|Fanta
7000|4780069000178|Fanta 0,5 L
11000|4780069000185|Fanta 1 L
16000|4780069000192|Fanta 1,5 L
19000|4780069000741|Fanta 2 L
10000|4780069001250|Fanta anor 450 ml
6000|4780069000499|Fanta apelsin 250 ml
15000|4780069001069|Fanta dyushes 1,5 L
9000|8681049027030|Fanta portakal 1 L
9000|4780069000024|Fanta shisha 0,25 L
6000|4780026620630|Ichimlik "Al Anaar" anor 2 L
22000|4602009028014|Ichimlik "Moon Berry" aloe 1,5 L
10000|4602009028007|Ichimlik "Moon Berry" aloe bo‘lakli 0,5 L
28000|4610092260204|Ichimlik "Rayan" Aloe Vera 1,5 L
10000|4780028203794|Ichimlik "Reverem" barbaris
10000|4780028203824|Ichimlik "Reverem" zanjabil-limon 0,33 L
12000|4780080580147|Ichimlik "Rivo" kivi
12000|4780080580154|Ichimlik "Rivo" mango
12000|4780080580178|Ichimlik "Rivo" qulupnay
12000|4780080580192|Ichimlik "Rivo" shotut
12000|4780080580208|Ichimlik "Rivo" uzum
14000|4780151700078|Ichimlik "Rootz" mango va marakuyya 1,5 L
10000|010478007266053621POJGoyTanD1.93KzEx|Ichimlik "Saber" apelsin
10000|4780072660215|Ichimlik "Saber" Vitamin C+
6000|4870002326172|Limonad "Asu" limon 1 L
6000|4870001571535|Limonad "Asu" shaftoli 0,5 L
8000|4870001573416|Limonad "Ava"
10000|4870001573195|Limonad "Ava" Citron
18000|4860019003340|Limonad "Borjomi" klassik
18000|4860019003302|Limonad "Borjomi" mandarin
18000|4860019003326|Limonad "Borjomi" nok
18000|4860019003364|Limonad "Borjomi" tarxun
10000|4780111550293|Limonad "Chernogolovka" anor 1 L
13000|4780111550224|Limonad "Chernogolovka" anor 1,5 L
16000|4780111550156|Limonad "Chernogolovka" anor 2 L
10000|4780111550330|Limonad "Chernogolovka" Buratino 1 L
13000|4780111550170|Limonad "Chernogolovka" Buratino 1,5 L
12000|4780111550477|Limonad "Chernogolovka" Buratino shisha 0,5 L
13000|4780111550163|Limonad "Chernogolovka" dyushes
10000|4780111553430|Limonad "Chernogolovka" dyushes 1 L
13000|4780111553447|Limonad "Chernogolovka" dyushes 1,5 L
13000|4780111550989|Limonad "Chernogolovka" kola-laym-yalpiz 1,5 L
13000|4780111552402|Limonad "Chernogolovka" laym-yalpiz
12000|4780111553270|Limonad "Chernogolovka" limonad
12000|4780111550491|Limonad "Chernogolovka" limonad 0,5 L
10000|4780111553553|Limonad "Chernogolovka" limonad 1 L
13000|4780111553560,4780111550194|Limonad "Chernogolovka" limonad 1,5 L
16000|4780111553577,4780111550095|Limonad "Chernogolovka" limonad 2 L
16000|4780111551399|Limonad "Chernogolovka" moxito 2 L
13000|4780111551184|Limonad "Chernogolovka" olcha 1,5 L
13000|4780111552891|Limonad "Chernogolovka" qora smorodina 1,5 L
13000|4780111552099|Limonad "Chernogolovka" qulupnay-mango
20000|4780111553331|Limonad "Chernogolovka" shisha
10000|4780111553515|Limonad "Chernogolovka" tarxun
10000|4780111550347|Limonad "Chernogolovka" tarxun 1 L
13000|4780111550187,4780111553522|Limonad "Chernogolovka" tarxun 1,5 L
16000|4780111553539|Limonad "Chernogolovka" tarxun 2 L
18000|4780051071322|Limonad "Chortoq" apelsin
18000|4780051071346|Limonad "Chortoq" olcha
18000|4780051071315|Limonad "Chortoq" olma
12000|4780019901116|Limonad "Dinay"
8000|4780019900060|Limonad "Dinay" 0,5 L
9000|4780019901203|Limonad "Dinay" anor 0,5 L
12000|4780019900138|Limonad "Dinay" nok
5000|4780016312279|Limonad "Fensi" apelsin 1,5 L
10000|4780139160153|Limonad "Flavis" 1,25 L
12000|4780044572447|Limonad "Flavis" anor 1,25 L
12000|4780016313382|Limonad "Flavis" Blue Raspberry 1,5 L
12000|4780044573109|Limonad "Flavis" nok 1,25 L
8000|4780044573703|Limonad "Flavis" Redfire
12000|4780016313467|Limonad "Flavis" smorodina 1,25 L
11000|6973048150027|Limonad "Marakuya"
11000|6973484852011|Limonad "Marakuya" anor 250 ml
10000|4780032052814|Limonad "Muzy" nok 1 L
15000|4780022620115|Mirinda apelsin 1,5 L
6000|4780166210159|Moxito 2 L
5000|4780068439337|Moxito kokteyl 0,5 L
3000|4780068439078|Moxito laym 0,5 L
6000|4780026620586|Moxito limon-laym-yalpiz 2 L
6000|4780026620548|Moxito mango-laym-yalpiz 2 L
3000|4780068439092|Moxito mango-yalpiz 0,5 L
3000|4780068439085|Moxito qulupnay 0,5 L
3000|4780068439504|Moxito rezavor miks 0,5 L
7000|4780022620139|Pepsi 0,5 L
11000|4780022620153|Pepsi 1 L
16000|4780022622379,4780022620177|Pepsi 1,5 L
18000|4780022622584,4780022622362|Pepsi 2 L
20000|4780022622645|Pepsi 2,25 L
6000|4780022620948|Pepsi banka 0,25 L
8000|4780022621303|Pepsi banka 0,449 L
3000|4780022621068|Pepsi shisha 0,25 L
18000|4870001574161|Salom Cola 2 L
8000|4870001573836|Salom Cola Premium
7000|54491069|Sprite 0,5 L
11000|5449000050939|Sprite 1 L
16000|4780069000239|Sprite 1,5 L
20000|4780069001021|Sprite 2,5 L
6000|4780069000505|Sprite banka 250 ml
7000|4780069001182|Sprite moxito 0,5 L
11000|4780069001199|Sprite moxito 1 L
9000|4780069000031|Sprite shisha 0,25 L
`],
  ['Sharbatlar va kokteyllar', `
12000|4780169930047|Sharbat "Akademik" Kantalupa 500 ml
17000|6260567100818|Sharbat "Behamad" ananas katta
4000|6260567101297|Sharbat "Behamad" ananas kichik
4000|6260567102157|Sharbat "Behamad" anor
17000|6260567101082|Sharbat "Behamad" anor Juice
4000|6260567101389|Sharbat "Behamad" apelsin 0,2 L
17000|6260567101068|Sharbat "Behamad" apelsin 1 L
10000|6260567102089|Sharbat "Behamad" Granat
4000|6260567101273|Sharbat "Behamad" mango
4000|6260567101501|Sharbat "Behamad" multifrukt
4000|6260567101525|Sharbat "Behamad" shaftoli 0,2 L
3500|4780030112381|Sharbat "Bliss" olcha 200 ml
13000|4780030110035|Sharbat "Bliss" olma 1 L
3500|4780030112411|Sharbat "Bliss" o‘rmon mevalari
10000|4780069001175|Sharbat "Cappy Pulpy" 0,5 L
17000|4780069000376|Sharbat "Cappy Pulpy" 1 L
12000|4870001573089|Sharbat "Dada" Leto nok
15000|4780016371030|Sharbat "Dena" anor 1 L
15000|4780016370644|Sharbat "Dena" behi-olma 1 L
15000|4780016370095|Sharbat "Dena" shaftoli 1 L
15000|4780016370064|Sharbat "Dena" tomat 1 L
14000|4607174577787|Sharbat "Dobriy Pulpy" apelsin 0,45 L
20000|4607174577794|Sharbat "Dobriy Pulpy" apelsin 0,9 L
13000|4607174579729|Sharbat "Dobriy Pulpy" tropik 0,45 L
40000|4607174578005|Sharbat "Dobriy" malina 2 L
40000|4607042431333|Sharbat "Dobriy" multifrukt 2 L
40000|4670155800952|Sharbat "Dobriy" olma
6000|932157631823|Sharbat "Fardad" anor 0,33 L
4000|4780030112350|Sharbat "Meva" yashil olma
6000|932157631830|Sharbat "Pomegranate" anor
4000|4780032051145|Sharbat "Pro 100 Sok" multifrukt 0,2 L
12000|4780032052722|Sharbat "Pro 100 Sok" olcha
3000|4780032052777|Sharbat "Pro 100 Sok" qulupnay
10000|4780032052715|Sharbat "Pro Sok" olma
4000|4780032053514|Sharbat "Sochnaya Dolina" 250 ml
6000|4780032053293|Sharbat "Sochnaya Dolina" ananas
18000|4780032050315|Sharbat "Sochnaya Dolina" ananas 1 L
3000|4780032052784|Sharbat "Sochnaya Dolina" banan-karamel
15000|4780032050391|Sharbat "Sochnaya Dolina" behi 1 L
15000|4780032051091|Sharbat "Sochnaya Dolina" limon-laym-yalpiz 1 L
15000|4780032050360|Sharbat "Sochnaya Dolina" multifrukt 1 L
4000|4780032051220|Sharbat "Sochnaya Dolina" multifrukt 200 ml
15000|4780032050346|Sharbat "Sochnaya Dolina" olcha 1 L
15000|4780032050261|Sharbat "Sochnaya Dolina" olma 1 L
15000|4780032053330|Sharbat "Sochnaya Dolina" olma-barbaris
15000|4780032053323|Sharbat "Sochnaya Dolina" oltin olma
15000|4780032050292|Sharbat "Sochnaya Dolina" o‘rik 1 L
15000|4780032050377|Sharbat "Sochnaya Dolina" qora smorodina 1 L
4000|4780032052630|Sharbat "Sochnaya Dolina" qulupnay-banan
8000|4780032053316|Sharbat "Sochnaya Dolina" rezavor miks 0,45 L
15000|4780032050308|Sharbat "Sochnaya Dolina" shaftoli-olma 1 L
15000|4780032050278|Sharbat "Sochnaya Dolina" tomat 1 L
15000|4780032052692|Sharbat "Sochnaya Dolina" Vitamix immuno
3000|4780032051817|Sharbat "Up" multifrukt 0,125 L
3000|4780032051787|Sharbat "Up" olcha 0,125 L
3000|4780032051770|Sharbat "Up" olma 0,125 L
3000|4780032051800|Sharbat "Up" o‘rik 0,125 L
3000|4780032051794|Sharbat "Up" shaftoli 0,125 L
7000|4780032053217|Sharbat "Viko" ananas
7000|4780032053200|Sharbat "Viko" anor
16000|4780032050971|Sharbat "Viko" anor 1 L
15000|4780032052623|Sharbat "Viko" multifrukt
16000|4780032050964|Sharbat "Viko" olcha 1 L
7000|4780032053187|Sharbat "Viko" olma
16000|4780032051053|Sharbat "Viko" olma 1 L
15000|4780032052616|Sharbat "Viko" rezavor mevalar
10000|4780074171382|Sharbat "Yurtim" Al Rayan 1,5 L
12000|4780022122800|Sharbat "Yurtim" Dovcha
12000|4780022124163|Sharbat "Yurtim" Jiyda
6000|4780040430383,4780040430987|Sharbat Mors
5000|4780026620463|Sharbat Mors 2 L
6000|4780040430437|Sharbat Mors mango
7000|6260161568106|Sutli kokteyl "Dono" banan
7000|6260161568090|Sutli kokteyl "Dono" kakao
21000|4780042470691|Sutli kokteyl "Lactel" Loko Moko shokolad 1 L
8000|4780042470080|Sutli kokteyl "Nesquik" 2% 0,2 L
24000|4780042470097|Sutli kokteyl "Nesquik" 2% 1 L
24000|4780042470110|Sutli kokteyl "Nesquik" qulupnayli 1 L
`],
  ['Sovuq choy va energetiklar', `
10000|4780022620931|Energetik ichimlik "Adrenalin" 0,25 L
15000|4780022621099|Energetik ichimlik "Adrenalin" 0,449 L
11000|4780068020047|Energetik ichimlik "Flash" 0,45 L
12000|4870022003305,4780168480017|Energetik ichimlik "Gorilla"
12000|4780101734276|Energetik ichimlik "Plus 18+" 450 ml
35000|9002490276539|Energetik ichimlik "Red Bull" 0,473 L
19000|90415258|Energetik ichimlik "Red Bull" 250 ml
26000|9002490223908|Energetik ichimlik "Red Bull" 355 ml
10000|4780022621594|Energetik ichimlik "Rockstar"
7000|4780022622355|Energetik ichimlik "Sting" 0,5 L
12000|4780111551696|Energetik ichimlik "X Turbo" mango 0,45 L
10000|0.478006900084|Fuse Tea "Coca-Cola"
10000|4780069000956|Fuse Tea 0,45 L
7000|4780069000840,4780069001304,4780069001281|Fuse Tea 0,5 L
11000|4780069000871|Fuse Tea ko‘k choy ananas-yalpiz
12000|4780069000321|Fuse Tea ko‘k choy mango-moychechak 1 L
16000|4780069001144|Fuse Tea ko‘k choy mango-moychechak 1,5 L
12000|4780069001311|Fuse Tea limon va asal
11000|4780069000307|Fuse Tea mango-ananas
12000|4780069000260|Fuse Tea qora choy shaftoli
12000|4780069001298|Fuse Tea tarvuz 1 L
7000|4780022620498|Lipton ko‘k choy limon 0,5 L
10000|4780022620504|Lipton ko‘k choy limon 1 L
14000|4780022620856|Lipton ko‘k choy limon 1,5 L
10000|4780022622546|Lipton mango
7000|4780022620559|Lipton qora choy malina 0,5 L
10000|4780022620566|Lipton qora choy malina 1 L
14000|4780022620849|Lipton qora choy malina 1,5 L
7000|4780022620535|Lipton qora choy shaftoli 0,5 L
2000|4780137480116|Sovuq choy "Baya" 0,5 L
2000|4780166210043|Sovuq choy "Ice Tea" 0,5 L
2000|4780037540552|Sovuq choy "Man Tea"
2000|4780037540538|Sovuq choy "Man Tea" ko‘k limon 0,5 L
2000|4780037540521|Sovuq choy "Man Tea" ko‘k shaftoli 0,5 L
2000|4780037540545|Sovuq choy "Man Tea" qora limon 0,5 L
2000|4781015000396|Sovuq choy "Tesco" 0,5 L
`],
  ['Shokolad va batonchiklar', `
6000|4823077632259,4823077639852|Batonchik "Roshen" sutli shokolad
6000|4620017459590|Batonchik "Yashkino" Nutgo
14000|7622202035494,7622201700553|Shokolad "Alpen Gold" chernika-yogurt
25000|7622202260575,7622202260636|Shokolad "Alpen Gold" Duo funduk
14000|7622202395697|Shokolad "Alpen Gold" Hazelnut Spread 38,3 g
28000|7622202397509|Shokolad "Alpen Gold" Max Fun
14000|7622202395659|Shokolad "Alpen Gold" Milk Chocolate
14000|7622202394898|Shokolad "Alpen Gold" pechenye bo‘lakli
10000|7622201711825|Shokolad "Alpen Gold" Picnic
15000|7622201706289|Shokolad "Alpen Gold" qulupnay
14000|7622202035463|Shokolad "Alpen Gold" qulupnay-yogurt
25000|7622202314988|Shokolad "Alpen Gold" Super Nuts
14000|7622202397318|Shokolad "Alpen Gold" sutli funduk
14000|7622201696078|Shokolad "Alpen Gold" yeryong‘oq
15000|7622202204371|Shokolad "Alpen Gold" yubiley 240 g
18000|4600300098552,4600823651517|Shokolad "Alyonka" sutli
62000|2900370|Shokolad "Amiri" kofega (1 kg)
62000|2900369|Shokolad "Amiri" Magnoliya (1 kg)
2000|4620017451426|Shokolad "Bon Time" batonchik 20 g
3000|4607015239430|Shokolad "Bondi" gematogen
9000|4011100977624|Shokolad "Bounty" sutli 55 g
12000|5000159381178|Shokolad "Bounty" Trio 82,5 g
3000|4607109843741|Shokolad "Chio Rio" 30 g
18000|4820075501778|Shokolad "Disney" Mikki Maus 100 g
3000|4607109845714|Shokolad "Furor" 45 g
3000|4607109843598|Shokolad "Jet’s" karamel 42 g
3000|6260161559906|Shokolad "Kalleh" Jijis
26000|40084701|Shokolad "Kinder Chocolate" 100 g
15000|80177609|Shokolad "Kinder Chocolate" 50 g
14000|80052760|Shokolad "Kinder" Bueno 43 g
14000|80761761|Shokolad "Kinder" Bueno White 39 g
14000|80867067|Shokolad "Kinder" Dark
6000|40084077|Shokolad "Kinder" Maxi 21 g
150000|2900351|Shokolad "KitKat" (1 kg)
10000|8000300440881|Shokolad "KitKat" 29 g
9000|3800020453438|Shokolad "KitKat" 40 g
10000|40052403|Shokolad "KitKat" 41,5 g
12000|3800020453445|Shokolad "KitKat" Chunky Duo 64 g
27000|3800020491577|Shokolad "KitKat" Hazelnut
27000|3800020411087|Shokolad "KitKat" Salted Caramel
175000|2900243|Shokolad "Konti" Ksyusha (1 kg)
3000|4780030392134|Shokolad "Krember" Blum 1 dona
2000|4607109843895|Shokolad "Krokant" bodomli 28 g
500|4780034811143|Shokolad "Lindo" 1 dona
52000|4820075503345|Shokolad "Lyubimov" assorti 225 g
10000|4820075501792|Shokolad "Lyubimov" Mikki Maus 50 g
10000|4607065000868|Shokolad "M&M’s" 45 g
10000|4607065000790|Shokolad "M&M’s" yeryong‘oq 45 g
9000|4011100091108|Shokolad "Mars" 50 g
28000|7622202397448|Shokolad "Max Fun" meva bo‘lakli
28000|7622202397530|Shokolad "Max Fun" Popping Caramel
28000|7622202397479|Shokolad "Max Fun" qulupnay-malina
20000|7622202396045|Shokolad "Milka"
18000|7622202395956|Shokolad "Milka" Alpine Milk
18000|7622202272332|Shokolad "Milka" butun o‘rmon yong‘og‘i
74000|7622210750495|Shokolad "Milka" Oreo 300 g
18000|7622202396014|Shokolad "Milka" o‘rmon yong‘og‘i
74000|7622210694331|Shokolad "Milka" Peanut Caramel 276 g
74000|7622210679376|Shokolad "Milka" Strawberry Cheesecake 300 g
6000|4011100091993|Shokolad "Milky Way" 26 g
26000|4820240031666,4820005192946|Shokolad "Millennium Gold"
26000|4820240031505|Shokolad "Millennium Gold" bodomli
26000|4820005193073|Shokolad "Millennium Gold" butun funduk 100 g
10000|4820240037088|Shokolad "Millennium Gold" Kids
26000|4820005194124|Shokolad "Millennium Gold" sutli bodomli
26000|4820005193059|Shokolad "Millennium Gold" sutli o‘rmon yong‘og‘i 100 g
26000|4820005195848|Shokolad "Millennium" Brut ekstra qora 80% 100 g
26000|4820005198597|Shokolad "Millennium" Brut qora 74% 100 g
28000|4820075508883|Shokolad "Millennium" Favorite Rose
17000|4820075505523,4820075505547|Shokolad "Millennium" g‘ovak oq 90 g
17000|4820075505561|Shokolad "Millennium" g‘ovak qora 90 g
64000|4820075502515|Shokolad "Millennium" Riviera 250 g
13000|4600680034560|Shokolad "Nestle" achchiq 70%
13000|4600680035130|Shokolad "Nestle" bodom va mayiz
13000|4600680035093|Shokolad "Nestle" bodom vafli
13000|4600680035253|Shokolad "Nestle" karamel-yeryong‘oq
13000|4600680035178|Shokolad "Nestle" kokos vafli
13000|4600680038544|Shokolad "Nestle" malina deserti
13000|4600680035222|Shokolad "Nestle" Milky
13000|4600680035239,400680035239|Shokolad "Nestle" o‘rmon yong‘og‘i
13000|4600680035116|Shokolad "Nestle" pufakchali
13000|4600680035451|Shokolad "Nestle" pufakchali oq
13000|4600680035192|Shokolad "Nestle" pufakchali sutli
13000|4600680034607|Shokolad "Nestle" qora
13000|4600680035215|Shokolad "Nestle" sutli
6000|4680167312435|Shokolad "Nutgo"
5000|4680167312558|Shokolad "Nutgo" 36 g
6000|4620017455806|Shokolad "Nutgo" karamel
6000|4620017459934|Shokolad "Nutgo" kokos
12000|4610082668362|Shokolad "Pobeda Vkusa" 32%
28000|4607005400901|Shokolad "Pobeda Vkusa" achchiq 72% 100 g
13000|4660013941224|Shokolad "Pobeda Vkusa" g‘ovak sutli 65 g
15000|4610082661448|Shokolad "Pobeda Vkusa" sutli
13000|4660013947097|Shokolad "Pobeda" g‘ovak qora 65 g
12000|4605142042411|Shokolad "Pobeda" Step
78000|2900380|Shokolad "Raxat" Furshet (1 kg)
30000|4870036001205|Shokolad "Raxat" Kazakhstan 100 g
115000|2900379|Shokolad "Raxat" Pink Coffee (1 kg)
35000|4000417237002|Shokolad "Ritter Sport" qulupnay-yogurt 100 g
35000|4000417022004|Shokolad "Ritter Sport" Trauben Nuss
12000|48211789|Shokolad "Roshen" 25 g
45000|4823077611940|Shokolad "Roshen" Assortment Classic 154 g
45000|4823077611933|Shokolad "Roshen" Assortment Elegant 145 g
4000|4823077629785|Shokolad "Roshen" Candy Nut 1 dona
15000|4823077626241|Shokolad "Roshen" Caramel Bubble 80 g
45000|4823077625879|Shokolad "Roshen" Compliment 145 g
15000|4823077626227|Shokolad "Roshen" Milk Bubble 80 g
12000|48209687|Shokolad "Roshen" quyoncha 25 g
6000|4823077613630|Shokolad "Roshen" sutli batonchik 43 g
45000|4823077651526|Shokolad "Roshen" tryufel 148 g
6000|6294001813316|Shokolad "Sneckers" 32 g
10000|5900951359347|Shokolad "Sneckers" Creamy 18,25 g
8000|4607065001445|Shokolad "Snickers" 50,5 g
10000|4660085515163|Shokolad "Snickers" Super
3000|4680003335062|Shokolad "Sprint" 50 g
8000|4780029511713|Shokolad "Strobar" Max
6000|4780029512116|Shokolad "Strobar" yong‘oq
3000|4607109843260|Shokolad "Super" 40 g
9000|6221134032598|Shokolad "Twix"
12000|6221134012873|Shokolad "Twix" 72 g
7000|8690504035909|Shokolad "Ulker" Metro
3000|4607109843857|Shokolad "Yarche" karamel 50 g
16000|4607010743123|Shokolad "Yashkino"
16000|4690329018648|Shokolad "Yashkino" 90 g
25000|4607010743109|Shokolad "Yashkino" Babyfox funduk 130 g
25000|4690329018440|Shokolad "Yashkino" Babyfox Galaxy 130 g
25000|4607010743086|Shokolad "Yashkino" Babyfox karamel 130 g
25000|4607109844700|Shokolad "Yashkino" Belaya cheremuxa 500 g
11000|4680167315085|Shokolad "Yashkino" Glaze 200 g
15000|4607109843352|Shokolad "Yashkino" Kartoshka 180 g
6000|4607010743055,4690329014077|Shokolad "Yashkino" kichik
2000|6976685700945|Shokolad 1 dona
1000|4780050930385|Shokolad tanga
`],
  ['Konfetlar', `
65000|2900241|Iris "Raxat" Kis Myau (1 kg)
5000|4607109846902|Karamel "Yashkino" Kremka kofeli 70 g
88000|2900085|Konfet "Akkond" Donko (1 kg)
150000|2900081|Konfet "Akkond" Yest kontakt (1 kg)
3000|8935001727996|Konfet "Alpenliebe" karamel
70000|2900361|Konfet "Alyonka" (1 kg)
114000|2900077|Konfet "Essen" Berlingo sutli (1 kg)
120000|2900091|Konfet "Essen" Zolushka sutli (1 kg)
7000|4602606011242|Konfet "Fruittella" assorti 41 g
7000|4602606011259|Konfet "Fruittella" tabiiy sharbatli 41 g
75000|4660016188770|Konfet "Jako" figurali bochka 0,7
65000|2900347|Konfet "Kalleh" sufle (1 kg)
58000|2900267|Konfet "KDV" Dvoryanka (1 kg)
52000|2900086|Konfet "KDV" Fensi (1 kg)
42000|2900103|Konfet "KDV" Kremka (1 kg)
40000|2900082|Konfet "KDV" Zolotaya strekoza (1 kg)
128000|2900120|Konfet "Konti" Mone (1 kg)
68000|2900100|Konfet "Konti" Sladkoye sozvuchiye (1 kg)
85000|2900094|Konfet "Konti" Zolotaya liliya (1 kg)
95000|2900238|Konfet "Konti" Zolotoy step (1 kg)
48000|2900298|Konfet "Krember" Almerre (1 kg)
50000|2900080|Konfet "Krember" Alpina (1 kg)
63000|2900328|Konfet "Krember" Blum (1 kg)
60000|2900089|Konfet "Krember" Marvarid, Geneva, Sato, Crispy, Cream assorti (1 kg)
60000|8000500078617|Konfet "Raffaello" 100 g
55000|8000500023976|Konfet "Raffaello" 150 g
100000|4607086410493|Konfet "Raffaello" 200 g
140000|2900368|Konfet "Raxat" Altin Kum (1 kg)
45000|2900096|Konfet "Raxat" Dub, Mu-mu, Barbaris, Karakand assorti (1 kg)
45000|2900092|Konfet "Roshen" Bim-Bom, Dyushes, Barbaris assorti (1 kg)
60000|2900099|Konfet "Roshen" CoffeeLike, Molochnaya kaplya
57000|2900087|Konfet "Roshen" CoffeeLike, Molochnaya kaplya, Crazy Bee assorti (1 kg)
47000|2900282|Konfet "Roshen" evkalipt-mentol (1 kg)
52000|2900093|Konfet "Roshen" Minky Binky, Crazy Bee assorti (1 kg)
59000|2900173|Konfet "Roshen" Shokolapki (1 kg)
80000|2900362|Konfet "Rot Front" batonchiki (1 kg)
70000|2900073|Konfet "Savinov" Yujanka (1 kg)
46000|2900276|Konfet "Shirin" Eclairs (1 kg)
37000|2900274|Konfet "Shirin" Toffee Fruit Mix (1 kg)
8000|5000159376655|Konfet "Skittles" mevali
8000|5000159376792|Konfet "Skittles" nordon miks
8000|4009900460187|Konfet "Skittles" o‘rmon mevalari
8000|4009900581943|Konfet "Skittles" Smoothies
52000|2900418|Konfet "Sladus" Dollux (1 kg)
6000|4605627008048|Konfet "Sladus" Sweet draje
79000|2900415|Konfet "Sladus" Sweet draje Park (1 kg)
65000|2900416|Konfet "Sladus" Sweet Takti (1 kg)
155000|2900389|Konfet "Toffee" Devyatiy kalibr (1 kg)
35000|4883000300440|Konfet "Toffee" Fruit Mix
76000|2900381|Konfet "Toffee" Mishanya qulupnay (1 kg)
85000|2900383|Konfet "Toffee" Shokonatka yeryong‘oqli (1 kg)
70000|2900382|Konfet "Toffee" Zvyozdniy vals (1 kg)
5000|8684097390460|Konfet "Twinings" assorti 1 dona
28000|4607109844731|Konfet "Yarche" yeryong‘oq 500 g
35000|4680167315597|Konfet "Yashkino" apelsin 500 g
75000|4630026561412|Konfet "Yashkino" Babyfox 500 g
28000|4680167310400|Konfet "Yashkino" Berry Art 500 g
32000|4680167312664|Konfet "Yashkino" Bon Time 500 g
35000|4607109844779|Konfet "Yashkino" Chio Rio
65000|2900028|Konfet "Yashkino" Chio Rio (1 kg)
38000|4607109844298|Konfet "Yashkino" Chio Rio 500 g
30000|4630026562273|Konfet "Yashkino" Derevenskiye slivki 500 g
32000|4620017454748|Konfet "Yashkino" Dvoryanka 500 g
28000|4620017454892|Konfet "Yashkino" Fensi 500 g
170000|2900058|Konfet "Yashkino" Funduk Petrovich (1 kg)
55000|2900308|Konfet "Yashkino" Furor (1 kg)
30000|4607109845684|Konfet "Yashkino" Furor 500 g
25000|4620017454847|Konfet "Yashkino" Glaze 500 g
25000|4680167315078|Konfet "Yashkino" Glaze apelsin
25000|4620017454915|Konfet "Yashkino" Glaze kokos 500 g
50000|2900175|Konfet "Yashkino" iris Molochniy xit (1 kg)
25000|4620017459705|Konfet "Yashkino" jeleli apelsin 500 g
26000|4620017454908|Konfet "Yashkino" jeleli olcha 500 g
46000|2900030|Konfet "Yashkino" Jets (1 kg)
26000|4620017454939|Konfet "Yashkino" Jets 500 g
32000|4607109844618|Konfet "Yashkino" Kartoshka 500 g
35000|4680167315580|Konfet "Yashkino" Kokoslik 500 g
22000|4607109844649,4607109844656|Konfet "Yashkino" Kremka 500 g
60000|2900021|Konfet "Yashkino" Krokant (1 kg)
35000|4607109844717|Konfet "Yashkino" Krokant 500 g
40000|2900270|Konfet "Yashkino" Krut Frut kofega, plombir ta’mli (1 kg)
11000|4630026562471|Konfet "Yashkino" Lusso 190 g
28000|4630026561214|Konfet "Yashkino" Lusso 500 g
130000|2900266|Konfet "Yashkino" mango (1 kg)
33000|4620017454700|Konfet "Yashkino" Mexicana 500 g
172000|2900057|Konfet "Yashkino" Mindal Ivanovich (1 kg)
22000|4620017459811|Konfet "Yashkino" Nessi
45000|2900268|Konfet "Yashkino" Nota Bum (1 kg)
22000|4607109844786|Konfet "Yashkino" Nota Bum 500 g
19000|4620017454786|Konfet "Yashkino" Red Berry
25000|4607109845677|Konfet "Yashkino" Rodeo 500 g
135000|2900290|Konfet "Yashkino" shaftoli yeryong‘oqli (1 kg)
26000|4630026561221|Konfet "Yashkino" Top-shlyop 500 g
36000|4620017454717|Konfet "Yashkino" Versailles 500 g
18000|4620017454762|Konfet "Yashkino" yalpiz 500 g
25000|4607109844748|Konfet "Yashkino" Yarche semechka yumshoq karamelda 500 g
48000|2900309|Konfet "Yashkino" Yarche yeryong‘oq (1 kg)
13000|4680167314996|Konfet "Yashkino" Yarche yeryong‘oq 200 g
35000|4607109844632|Konfet "Yashkino" Yevgesha 500 g
52000|2900054|Konfet "Yashkino" Zagorskaya qaymoqli (1 kg)
10000|4680021888250|Konfet "Yashkino" Zolotaya strekoza 180 g
25000|4620017454878|Konfet "Yashkino" Zolotaya strekoza 500 g
140000|2900101|Konfet Snickers, Bounty, Twix, Mars, Milky Way assorti (1 kg)
`],
  ['Marmelad, zefir, jele', `
2000|8856267248387|Jele "Fish Jelly" 1 dona
3000|6973033800005|Jele "Sevinch" burger
5000|2000000000251|Jele "Sonfindo" shashlik
4000|4780027072759|Jele "Zizi" shokoladli
3000|6948874601414|Jele 1 dona
2000|792649261989|Jele chupa-chups
1000|8852634634821|Jele kartoshka
2000|4604695235967|Jele ko‘zcha
2000|6976709661085|Jele muzqaymoq
3000|6976709661139|Jele Spender
4000|6976499100245|Jele tilcha-ko‘zcha
2000|8869754166466|Jele vitamin-roll
3000|6941874536605|Jele xo‘rozqand
3000|4620017451907|Marmelad "Babyfox" begemot 30 g
5000|4620017451914|Marmelad "Babyfox" begemot 70 g
3000|4620017452607|Marmelad "Babyfox" vitaminli assorti 30 g
6000|4600680038155|Marmelad "Bon Pari" miks chaynaladigan
5000|4680167313029,4607010743475|Marmelad "Krut Frut"
5000|4620017451686|Marmelad "Krut Frut" 70 g
3000|4620017452683|Marmelad "Krut Frut" ayiqchalar 30 g
3000|4620017455547|Marmelad "Krut Frut" Bondi
5000|4620017455554|Marmelad "Krut Frut" Bondi (katta)
5000|4620017454052|Marmelad "Krut Frut" ilonchalar 70 g
3000|4620017452867|Marmelad "Krut Frut" malina va yalpiz 30 g
5000|4690329015425|Marmelad "Krut Frut" miya
7000|4680167310363|Marmelad "Yashkino"
5000|4690329010277|Marmelad "Yashkino" bobchki 70 g
26000|4607010743468|Marmelad "Yashkino" bobochki 500 g
7000|4690329013582|Marmelad "Yashkino" Bondi
5000|4690329009424|Marmelad "Yashkino" ilonchalar 70 g
5000|4620017451754|Marmelad "Yashkino" kola
5000|4680167310387|Marmelad "Yashkino" ko‘zcha
28000|4690329011601|Marmelad "Yashkino" Mayami 500 g
24000|4690329015456|Marmelad "Yashkino" miya 500 g
7000|4690329015418|Marmelad "Yashkino" qurbaqa
24000|4690329015449|Marmelad "Yashkino" qurbaqalar 500 g
22000|4690329011564|Marmelad "Yashkino" quvnoq shisha 500 g
54000|2900291|Marmelad "Yashkino" sendvich shokolad-yong‘oq (1 kg)
5000|4680167310349|Marmelad "Yashkino" shaftoli
23000|4680167310356|Marmelad "Yashkino" shaftoli halqa 500 g
23000|4680167310370|Marmelad "Yashkino" yulduzcha 500 g
9000|4690329016613|Marshmellou "Yashkino" chernika-qovun
8000|4607010742935|Marshmellou "Yashkino" jemli
10000|4607010742928|Marshmellou "Yashkino" qulupnay
8000|4607010742911|Marshmellou "Yashkino" qulupnay-vanil
6500|4690329018037|Marshmellou "Yashkino" Solo
44000|2900010|Zefir "Muroo" Sharm liora (1 kg)
8000|4690329013407|Zefir "Yashkino" Duo
8000|4690329013414|Zefir "Yashkino" Trio
`],
  ['Saqich, draje, chupa-chups', `
5000|7622202051234,7622202049392|"Halls"
5000|7622202049439|"Halls" cherry
2000|4602606016919|Chupa-chups "Chupa Chups" miks
5000|46234964|Chupa-chups "Chupa Chups" XXL 29 g
10000|4780064300020|Chupa-chups "Sevinch" 40 g
2000|4780054326801|Chupa-chups "Sfad" Mario
4000|4780136070172|Chupa-chups "Trindi Lindi" shashlik
1000|14|Chupa-chups 1 dona
2000|13|Chupa-chups parrak
12000|4603766425511|Draje "Scandic" shakarsiz achchiq kola
12000|4610274540049|Draje "Scandic" shakarsiz achchiq olma
12000|4610274540018|Draje "Scandic" shakarsiz arktik yalpiz
12000|4603766426075|Draje "Scandic" shakarsiz mango sheyk
12000|4610274540155|Draje "Scandic" shakarsiz rus rezavorlari
12000|4610274540025|Draje "Scandic" shakarsiz sitrus miks
12000|4610274540056|Draje "Scandic" shakarsiz Smeshariki
12000|4610274540452|Draje "Scandic" shakarsiz yalpiz
12000|4610274540032|Draje "Scandic" shakarsiz yovvoyi rezavorlar
9000|80050025|Draje "Tic Tac" apelsin 16 g
9000|42378587|Draje "Tic Tac" meva miks 16 g
9000|8000500191712|Draje "Tic Tac" qulupnay miks 16 g
9000|42378594|Draje "Tic Tac" rezavor miks 16 g
8000|4600452001844|Draje "Yota" bodom, malina va chernika
8000|4607010743185|Draje "Yota" ikki qavatli shokolad
8000|4600452020982|Draje "Yota" malina va oq shokolad 40 g
6000|4680021888793|Draje "Yota" rangli glazur
6000|4680021880629|Draje "Yota" yeryong‘oq sutli glazur 40 g
10000|46161833|Saqich "5" Cyclone tarvuz
10000|46161826|Saqich "5" Electro yalpiz
10000|46207739|Saqich "5" shirin rezavor
4000|2100000051731|Saqich "500" shashlik
500|6908681000460|Saqich "Bubble Gum" 1 dona
6000|46162069|Saqich "Chupa Chups" Babol banan 21 g
5000|46103611,57027913|Saqich "Dirol"
5000|46187857|Saqich "Dirol" Bubble Gum
5000|46103451,46078483|Saqich "Dirol" Fresh shirin yalpiz 13,6 g
5000|46090812|Saqich "Dirol" muzli yalpiz 13,6 g
5000|57027906|Saqich "Dirol" qulupnay
5000|46103550|Saqich "Dirol" tarvuz 25 g
5000|46103536|Saqich "Dirol" tarvuz tarovati
5000|46190369|Saqich "Dirol" White yalpiz 13,6 g
5000|46103499|Saqich "Dirol" yalpiz
2000|4780027070403|Saqich "Element" assorti 13,6 g
1000|4780039880472|Saqich "Formula" assorti
1000|4606157006382,4606157004555|Saqich "Frutti" Elektroshok
1500|4606157006603|Saqich "Frutti" olcha va shokolad
1500|4606157004449|Saqich "Frutti" qulupnay
1000|6971127080937|Saqich "GIGO" 1 dona
2000|4780050930460|Saqich "GIGO" Fruit Mix 1 dona
3000|2100000052264|Saqich "Ham Burg"
3000|6972911261761|Saqich "Ham Burg" laym-yalpiz
3000|4620017451846|Saqich "Impulse" multifrukt 14 g
3000|4620017451785|Saqich "Impulse" qulupnay 14 g
3000|4620017451808|Saqich "Impulse" yalpiz 14 g
300|4780120480017|Saqich "Jeep" 1 dona
4000|6948210602567|Saqich "Kalleh" Langa shlanga
2000|4780102221270,4780102221256|Saqich "Kango" assorti 1 dona
3000|6922996520321|Saqich "Kiss" gum
1000|57028040,57028064,57028071,57027937,57028057|Saqich "Love is"
5000|46260888|Saqich "Mentos" olcha
25000|46260864|Saqich "Mentos" olcha banka
5000|46214614|Saqich "Mentos" Pure Fresh 15,5 g
1000|46226617|Saqich "Mentos" Pure White 2 g
5000|46227737|Saqich "Mentos" tarvuz 15,5 g
1000|46231529|Saqich "Mentos" tarvuz 2 g
5000|462277220|Saqich "Mentos" uzum
5000|46289254|Saqich "Mentos" yalpiz
5000|46290588|Saqich "Mentos" yangi yalpiz
7000|4009900367356,46289636,46289643,46289650,46289629|Saqich "Orbit"
5000|42113164|Saqich "Orbit" mayin yalpiz 13,6 g
5000|46288653|Saqich "Orbit" mevali
5000|46284273|Saqich "Orbit" olcha
5000|46249876|Saqich "Orbit" tarvuz-yalpiz 13,6 g
5000|42069942|Saqich "Orbit" tetiklantiruvchi yalpiz 13,6 g
5000|50173822|Saqich "Orbit" yalpiz 13,6 g
500|4780128490025|Saqich "Popito" 1 dona
3000|4780102221454|Saqich "Styx"
3000|4780102221492|Saqich "Styx" ananas
3000|4780102223274|Saqich "Styx" olma
3000|4780102221416|Saqich "Styx" tarvuz
3000|4780102223359|Saqich "Styx" uzum
3000|4780102221478|Saqich "Styx" yalpiz
500|4833003330678|Saqich "Well" Bubble Gum 1 dona
500|4833003330647|Saqich "Well" tarvuz 1 dona
500|4833003330654|Saqich "Well" yalpiz 1 dona
1500|4780102221379|Saqich "You & Me" 1 dona
500|4780027071837,4780027072704,8680949321118,6971146720012|Saqich "Zizi" 1 dona
2000|4780027070069|Saqich "Zizi" assorti 13 g
2000|4780027070083|Saqich "Zizi" Heroes 21,5 g
500|6978279180096|Saqich "Zizi" qulupnay 1 dona
1000|6975043142908,15|Saqich 1 dona
2000|6971486427039|Saqich Gamburger
500|8693323738105|Saqich qulupnay 1 dona
`],
  ['Pechenye va pryaniklar', `
10000|4607132826094|Kozinak "Timosha" semechkali 150 g
12000|4603290005531|Kreker "Yashkino"
10000|4607035654466|Kreker "Yashkino" klassik 180 g
9000|4607010743413|Kreker "Yashkino" tuz va kunjutli
15000|4670161190900|Mini-pryanik "Yashkino" quyultirilgan sutli
70000|2900079|Pechenye "Akkond" Kariba (1 kg)
3000|4680167311230|Pechenye "Babyfox" 18,2 g
14000|4603290003681|Pechenye "Bondi" kalsiyli 180 g
14000|4603290003667|Pechenye "Bondi" temirli 180 g
14000|4603290003674|Pechenye "Bondi" yodli 180 g
35000|2900122|Pechenye "Candy Gold" Rohat Xrustik (1 kg)
42000|2900252|Pechenye "Chashka" Kremiki (1 kg)
45000|2900113|Pechenye "Deya" shakarli sendvich (1 kg)
48000|2900206|Pechenye "Kifcake" kunjutli (1 kg)
20000|4780094070351|Pechenye "Kifcake" yong‘oqcha
8000|4600495000019|Pechenye "Konti" Super Kontik shokoladli 100 g
57000|2900161|Pechenye "Krember" 5+ (1 kg)
13000|4780030392059|Pechenye "Krember" 5+ 200 g
48000|2900162|Pechenye "Krember" Hazel (1 kg)
15000|4780030393742|Pechenye "Krember" Hazel 255 g
32000|2900363|Pechenye "Krember" Kritz pishloqli (1 kg)
47000|2900107|Pechenye "Krember" Moon (1 kg)
12000|4780030391779|Pechenye "Krember" Moon 200 g
12000|4780030391762|Pechenye "Krember" Moon Cake
7000|4780030391434|Pechenye "Krember" Nini 180 g
46000|2900158|Pechenye "Krember" Ole (1 kg)
9000|4780030392400|Pechenye "Krember" Ole 182 g
29000|2900236|Pechenye "Krember" Piknik, tvorogli, sutli assorti (1 kg)
21000|2900157|Pechenye "Krember" Yubileynoye (1 kg)
13000|4620017459019|Pechenye "Krut Frut" olma
53000|2900331|Pechenye "Lazzat" Okey shokoladli (1 kg)
30000|2900299|Pechenye "Lazzat" Oycha qumli (1 kg)
22000|2900153|Pechenye "Lazzat" pryanik (1 kg)
30000|2900209|Pechenye "Lazzat" suli (1 kg)
36000|2900119,2900254|Pechenye "Lazzat" trubochka (1 kg)
39000|2900083|Pechenye "Lazzat" tvorogli (1 kg)
40000|2900156|Pechenye "Lazzat" Venskiye (1 kg)
32000|2900074|Pechenye "Lolita" Oycha (1 kg)
15000|4780072820060|Pechenye "Lolita" qumli assorti
29000|2900016|Pechenye "Mansi" (1 kg)
62000|2900293|Pechenye "Mexxi" (1 kg)
24000|7622201753207|Pechenye "Milka" Sticks
28000|7622202206160|Pechenye "Oreo"
6000|7622210375735|Pechenye "Oreo" Original 38 g
75000|2900375|Pechenye "Orion" Choco Pie (1 kg)
17000|4607084351378|Pechenye "Orion" Choco Pie 180 g
33000|4607084351385,4607084352115|Pechenye "Orion" Choco Pie 360 g
34000|4607084357561|Pechenye "Orion" Choco Pie Chocochip
17000|4607084352108,4607084357585|Pechenye "Orion" Choco Pie Chocochip 180 g
34000|4607084353150|Pechenye "Orion" Choco Pie karamel 360 g
34000|4607084357202|Pechenye "Orion" Choco Pie matcha 360 g
3000|4780031850497|Pechenye "Pankie" qulupnay nachinkali 40 g
36000|2900097|Pechenye "Robi" sendvich (1 kg)
38000|2900340|Pechenye "Sfad" Avalon (1 kg)
45000|2900360|Pechenye "Sfad" Mimino (1 kg)
48000|2900179|Pechenye "Sfad" qo‘ziqorincha (1 kg)
28000|2900121|Pechenye "Sfad" Sezam (1 kg)
34000|2900176|Pechenye "Sfad" shirin yostiqcha (1 kg)
42000|2900181|Pechenye "Sfad" shokolad-marshmellou (1 kg)
28000|2900112|Pechenye "Sfad" Sunon, bukvashka, tvorogli assorti (1 kg)
40000|2900182|Pechenye "Sfad" tayoqcha (1 kg)
13000|7622202203565|Pechenye "TUC" pishloqli
8000|4870112003956|Pechenye "Ulker" Albeni 55 g
6000|4870112007619|Pechenye "Ulker" banan
6000|4870112007633|Pechenye "Ulker" Dark
6000|4870112007626|Pechenye "Ulker" qulupnay
6000|4870112007640|Pechenye "Ulker" vanil
12000|4603290005494|Pechenye "Yashkino"
15000|4680021880490|Pechenye "Yashkino" amerikancha tomchili 200 g
12000|4607015235760|Pechenye "Yashkino" apelsin shokolad glazurli 137 g
14000|4630026562358|Pechenye "Yashkino" bananli
13000|4680021887758|Pechenye "Yashkino" Bonfetti 200 g
16000|4620017455592|Pechenye "Yashkino" Choco Pie
15000|4620017458395|Pechenye "Yashkino" Choco Pie banan
16000|4680167312404|Pechenye "Yashkino" Choco Pie kakao
15000|4620017459378|Pechenye "Yashkino" Choco Pie qulupnay
12000|4603290004855,4603290004862|Pechenye "Yashkino" Forsite 220 g
10000|4680167315825|Pechenye "Yashkino" mini-pay
22000|4680167310905|Pechenye "Yashkino" mini-pay 12 dona
12000|4680167314309|Pechenye "Yashkino" olcha
12000|4607015235777|Pechenye "Yashkino" olcha 137 g
45000|2900011|Pechenye "Yashkino" qaymoq va qulupnay (1 kg)
10000|4603290004824|Pechenye "Yashkino" qaymoqli
12000|4607015235784|Pechenye "Yashkino" qulupnay 137 g
55000|2900102|Pechenye "Yashkino" quyultirilgan sutli (1 kg)
55000|2900271|Pechenye "Yashkino" shakarli, shokoladli, qaymoqli assorti (1 kg)
12000|4603290006552|Pechenye "Yashkino" vanilli
18000|7622201639198|Pechenye "Yubileynoye" 403 g
15000|4780163570010|Pechenye "Zatyajnoye" Lunnoye
15000|4780101741403,4780163570027|Pechenye "Zatyajnoye" Panda
13000|2100000051076|Pryanik
15000|4780148000020|Pryanik "Shirin Shakar" Asil Bliss
18000|4607015235333|Pryanik "Yashkino" quyultirilgan sutli 350 g
15000|4607015235388|Pryanik yalpizli glazurda 350 g
8000|4870254130268|Sushka "Hroom" klassik 150 g
8000|4870254130244|Sushka "Hroom" ko‘knorili 150 g
8000|4870254130251|Sushka "Hroom" tuzli 150 g
9000|4607010743383|Tuzli tayoqcha "Yashkino"
`],
  ['Vaflilar', `
38000|2900253|Vafli "Chashka" (1 kg)
55000|2900155|Vafli "Deya" Enso (1 kg)
15000|4780029697714|Vafli "Deya" Enso 200 g
55000|2900109|Vafli "Deya" Miller assorti (1 kg)
80000|2900346|Vafli "Kalleh" assorti (karamel, dolchin, asal) (1 kg)
35000|2900163|Vafli "Krember" Ben banan-qulupnay (1 kg)
9000|4780030391441|Vafli "Krember" Cubes banan
14000|4780030393049|Vafli "Krember" Hazel
15000|4780030393247|Vafli "Krember" Lemer
50000|2900237|Vafli "Krember" Lemer (1 kg)
5000|4780030390307|Vafli "Krember" limonli 125 g
5000|4780030390291|Vafli "Krember" qaymoqli 125 g
11000|4780030391083|Vafli "Krember" qaymoqli 280 g
5000|4780030391243|Vafli "Krember" quyultirilgan sutli 125 g
11000|4780030391014|Vafli "Krember" quyultirilgan sutli 280 g
7000|4780030390314|Vafli "Krember" shokoladli 150 g
13000|4780030391052|Vafli "Krember" shokoladli 300 g
42000|2800335|Vafli "Krember" Vechernie ogni kakao (1 kg)
38000|2900165|Vafli "Krember" Vechernie ogni vanil (1 kg)
67000|2900106|Vafli "Raxat" Syurpriz (1 kg)
11000|4823077641688|Vafli "Roshen" Wafers Sandwich
33000|2900177|Vafli "Sfad" choko krem (1 kg)
39000|2900183|Vafli "Sfad" Vafless (1 kg)
14000|4607015232868|Vafli "Yashkino" glazurli 200 g
85000|2900246|Vafli "Yashkino" glazurli karamel, sendvich, yong‘oq va mayiz assorti (1 kg)
67000|2900245|Vafli "Yashkino" glazurli yong‘oqli (1 kg)
13000|4607015234497|Vafli "Yashkino" glazurli yong‘oqli 200 g
11000|4630026562402|Vafli "Yashkino" gollandcha
18000|4607035653513|Vafli "Yashkino" gollandcha karamel 290 g
10000|4680021889318|Vafli "Yashkino" kakao va vanil
16000|4680021889301|Vafli "Yashkino" kakao va vanil 300 g
16000|4607015234633|Vafli "Yashkino" limon-laym 300 g
11000|4607015232592|Vafli "Yashkino" pishirilgan quyultirilgan sutli 200 g
18000|4607035653582|Vafli "Yashkino" pishirilgan quyultirilgan sutli 290 g
16000|4607015232677|Vafli "Yashkino" pishirilgan quyultirilgan sutli 300 g
10000|4607015232585|Vafli "Yashkino" qaymoqli 200 g
15000|4607015232660|Vafli "Yashkino" qaymoqli 300 g
53000|2900247|Vafli "Yashkino" qaymoqli zebra, limon-laym (1 kg)
18000|4607015232653|Vafli "Yashkino" shokoladli 300 g
11000|4680021889431|Vafli "Yashkino" Tondi 138 g
10000|4680021889417|Vafli "Yashkino" Tondi qaymoqli 167 g
11000|4680021889400|Vafli "Yashkino" Tondi shokoladli 167 g
10000|4680021889394|Vafli "Yashkino" Tondi yong‘oqli 167 g
16000|4680021880377|Vafli "Yashkino" torti yong‘oqli 250 g
21000|4670161190580|Vafli "Yashkino" vafli tort 250 g
12000|4670161192133,4670161190887|Vafli "Yashkino" vafli-sendvich
14000|4607035653957|Vafli "Yashkino" vafli-sendvich 180 g
18000|4607015232622|Vafli "Yashkino" xolvali 300 g
11000|4607015232561|Vafli "Yashkino" yong‘oqli 200 g
16000|4607015232646|Vafli "Yashkino" yong‘oqli 300 g
9000|4680021881855|Vafli "Yashkino" yumshoq quyultirilgan sutli 120 g
10000|4680021887321|Vafli "Yashkino" yupqa kakaoli
8000|4680021887307|Vafli "Yashkino" yupqa kokosli
5000|4607015239485|Vafli "Zebra" sutli glazur 40 g
4000|4607035654565|Vafli Tvist 22,5 g
`],
  ['Keks, rulet, kruassan', `
35000|2900367|Biskvit "Cardel" assorti (1 kg)
3000|4780054326436|Biskvit olad "Sfad" Ponti 1 dona
42000|7622201701826|Biskvit pirojnoye "Barni" shokoladli 8 dona
32000|7622210762481|Biskvit pirojnoye "Milka" shokoladli 175 g
20000|2100000051205,4780094070290|Keks "Kifcake"
2000|4780030392776|Keks "Krember" Biskvi gilos
2000|4780030392875|Keks "Krember" Biskvi kakao
2000|4780030392684|Keks "Krember" Kidi qulupnay 35+3 g
38000|2900118|Keks "Lazzat" (1 kg)
24000|4780032330134|Keks "Lazzat" halqa, qadoqda
42000|2900194|Keks "Lazzat" svetofor (1 kg)
15000|4362248629457|Keks "Samir"
38000|2900319|Keks "Yubileynie" malina, shaftoli, qulupnay, sutli (1 kg)
22000|4780024714164|Keks "Yubileynie" sutli 500 g
18000|2100000051038|Keks-pryanik "Lazzat" qadoqda
13000|2100000050024|Korjik-pryanik "Samir" assorti
20000|5201360543472|Kruassan "7 Days" quyultirilgan sutli 200 g
6000|5201360553457|Kruassan "7 Days" quyultirilgan sutli 65 g
27000|5201360543700|Kruassan "7 Days" vanil 200 g
6000|5201360523795|Kruassan "7 Days" vanil 65 g
65000|2900188|Kruassan "Deya" assorti (1 kg)
20000|4780029697332|Kruassan "Deya" malinali 252 g
70000|2900185|Kruassan "Deya" shokoladli (1 kg)
22000|4780029697349|Kruassan "Deya" shokoladli 252 g
25000|2100000051847|Kruassan "Lazzat" qadoqda
16000|4607015236323|Kruassan "Yashkino" qaymoq kremli 180 g
17000|4607015236316|Kruassan "Yashkino" qulupnay jemli 180 g
17000|4607015236309|Kruassan "Yashkino" shokolad kremli 180 g
22000|4680167310912,4620012622562|Mini-pay "Yashkino"
12000|4620017457992|Mini-pay "Yashkino" malinali
12000|4620017457985|Mini-pay "Yashkino" olmali 180 g
18000|4603290005500|Mini-rulet "Yashkino" glazurli
16000|4603290004114|Mini-ruletlar qulupnayli 175 g
40000|2900216|Pankeyk "Lazzat" (1 kg)
4000|4780031850558|Pankeyk "N’Medov" banan 40 g
4000|4780031850503|Pankeyk "N’Medov" olma 40 g
4000|4780031850527|Pankeyk "N’Medov" yong‘oq-shokolad 40 g
37000|2100000050949|Rulet "Ideal" assorti
45000|2900386|Rulet "Nozim" paxlava (1 kg)
16000|4603290005524|Rulet "Yashkino" kakao 200 g
13000|4603290002912|Rulet "Yashkino" olchali 200 g
13000|4603290003285|Rulet "Yashkino" qulupnay-qaymoqli 200 g
13000|4603290002882|Rulet "Yashkino" quyultirilgan sutli 200 g
16000|4603290004749|Rulet "Yashkino" Red Cap
13000|4603290003889|Rulet "Yashkino" shokoladli 200 g
50000|2900297|Rulet-keks "Krember" Bisi/Kidi kivi va kakao (1 kg)
48000|2800333|Rulet-keks "Krember" Kidi qulupnay (1 kg)
16000|4362248630453|Rulet-keks "Samir" sutli
55000|2900159|Shokoladli keks "Krember" Bruni glazurli (1 kg)
12200|4780030391571|Shokoladli keks "Krember" Bruni glazurli (quti)
3000|4780030392417|Shokoladli keks "Krember" Bruni glazurli 1 dona
3400|4780030391656|Shokoladli keks "Krember" Bruni glazurli 40 g
3000|4780030391632|Shokoladli keks "Krember" Cake Up
3000|4780030391625|Shokoladli keks "Krember" Mr. Donut
4000|4780033020232|Vena vaflisi "Velona" bananli 40 g
4000|4780033020263|Vena vaflisi "Velona" yogurtli
`],
  ['Tort va pirojnoyelar', `
35000|2100000052912|Asalli pirojnoye "Ideal" assorti (1 kg)
55000|2100000050857|Bento tort "Kifcake"
50000|2900186|Bezketlar "Nozim" (1 kg)
65000|2900033|Biskvit pirojnoye "Kifcake" shokoladli (1 kg)
64000|2900373|Biskvit pirojnoye "Mishanya" assorti (1 kg)
55000|2900169|Medovik-Napoleon "Kifcake" (1 kg)
50000|2900327|Medoviy "Lazzat" (1 kg)
42000|2900284|Napoleon qatlama tort "Pokiza" (1 kg)
55000|2900352|Napoleon va pirojnoye "Ideal" assorti (1 kg)
20000|2100000051373|Pirog "Lolita"
58000|2900220|Pirojnoye "Kifcake" Arimki (1 kg)
58000|2900168|Pirojnoye "Kifcake" assorti (1 kg)
27000|4780094070276|Pirojnoye "Kifcake" assorti (qutida)
15000|2100000051236|Pirojnoye "Kifcake" Piramida
16000|2100000051519|Pirojnoye "Lolita"
46000|2900217|Pirojnoye "Lolita" assorti (1 kg)
47000|2900387|Pirojnoye "Micler" Snikers, Bruni (1 kg)
46000|2900349|Pirojnoye "Mister Bakery" assorti (1 kg)
16000|2100000050017|Pirojnoye "Samir" assorti
26000|2900219|Qumli korjik "Kifcake" (1 kg)
40000|2100000050932|Rulet "Ideal" Donaga
170000|2100000051571|Tort "Kifcake" o‘rtacha
130000|2100000050598|Tort kichkina
15000|6976328570096|Tortcha "Van Vanchi"
30000|2100000051243|Trayfl "Kifcake"
14000|2100000050840|Trayfl "Samir"
65000|2900170|Trubochka, tvorojniy, paxlava, smetannik "Ideal" assorti (1 kg)
40000|2900171|Tvorojniy "Lolita" (1 kg)
36000|2900350|Tvorojniy "Mister Bakery" (1 kg)
50000|2900172|Zavarnoy pirojnoye "Ideal" (1 kg)
20000|4780033022007|Zavarnoy pirojnoye "Sladok" oq glazurli
`],
  ['Sharq shirinliklari va asal', `
50000|2900187|Afg‘on paxlavasi "Kifcake" (1 kg)
16000|4780122240022|Asal 450+10 g
10000|4780022471052|Asal qiyomi "RIM" Mazali 300 g
18000|4780022471021|Asal qiyomi "RIM" Mazali 500 g
36000|2900317|Assorti shirinlik "Kattaqo‘rg‘on" (1 kg)
22000|2100000050796|Chak-chak "Lazzat" qadoqda
26000|6263914900901|Novvot "Saffron Rock Candy" assorti 900 g
21000|2900130|Novvot (1 kg)
8000|4780122240046|Oltin asal 200 g
26000|2900141|Parvarda (1 kg)
50000|2900353|Paxlava "Ideal" (1 kg)
40000|2900088|Paxlava "Kattaqo‘rg‘on" assorti (1 kg)
60000|2900257|Paxlava "Kifcake" (1 kg)
18000|4607132829637|Rahat-lukum "Timosha" assorti 250 g
18000|4650128030753|Rahat-lukum "Timosha" olcha va anor 250 g
30000|4780082710054|Turkcha paxlava "Al Hilol"
12000|2100000051397|Xolva
30000|4620004252050|Xolva "Azovskaya" semechkali
22000|2900234|Xolva "Golden" semechkali (1 kg)
25000|2100000052448,2100000052455|Xolva "Halvachi Bola" Qo‘qon
28000|4780059100116|Xolva "Mix Holva"
25000|4780077840292|Xolva "Tolib" Samarqand
12000|2100000050789|Xolva semechkali
`],
  ['Muzqaymoqlar', `
2000|4780100062349,4780100061236|Muzqaymoq "Agro Bravo" 1 dona
34000|4780100062790,4780100062653|Muzqaymoq "Agro Bravo" 1 kg
7000|4780100061632|Muzqaymoq "Agro Bravo" 70 g
6000|4720165530896|Muzqaymoq "Agro Bravo" CCCP
6000|4780165530180|Muzqaymoq "Agro Bravo" Deelim
6000|4780033901975|Muzqaymoq "Agro Bravo" Diva
6000|4780100060628|Muzqaymoq "Agro Bravo" eskimo yeryong‘oqli shokoladda
4000|4780100060215|Muzqaymoq "Agro Bravo" Fishka
6000|4780643214960,4780100061922,4780100061502|Muzqaymoq "Agro Bravo" Gazeta
5000|4780121450040|Muzqaymoq "Agro Bravo" Grand
8000|4780033901913|Muzqaymoq "Agro Bravo" Grand karamel
10000|4780100063056|Muzqaymoq "Agro Bravo" Grand katta
2000|4780090640121,4780100061212|Muzqaymoq "Agro Bravo" Kivi
6000|4780034070243|Muzqaymoq "Agro Bravo" Magnum
6000|4780121450606|Muzqaymoq "Agro Bravo" Millenice
12000|4780090750622|Muzqaymoq "Agro Bravo" plombir
3000|4780100061526|Muzqaymoq "Agro Bravo" Pobeda
6000|4780165530197|Muzqaymoq "Agro Bravo" Smile
2000|4780100060239|Muzqaymoq "Agro Bravo" Xochu
17000|4823097811702|Muzqaymoq "Bahroma" Millennium Golden
17000|4823097813294|Muzqaymoq "Bahroma" oq shokolad
20000|4870233468535|Muzqaymoq "Bahroma" o‘rik (kuraga)
15000|4870233461185|Muzqaymoq "Bahroma" tryufel
6000|4780033902125|Muzqaymoq "Bosses" CCCP
3000|4780062220023|Muzqaymoq "Bosses" Dunyo
8000|4780106720519|Muzqaymoq "Bosses" Gold Dairy
9000|34780106720021|Muzqaymoq "Dairy Classic"
18000|2100000052141|Muzqaymoq "Dairy Classic" 0,5 kg
32000|2100000052134|Muzqaymoq "Dairy Classic" 1 kg
18000|4781032000386|Muzqaymoq "Dairy Classic" briket 140 g
8000|4781032000126|Muzqaymoq "Dairy Classic" Creamica Premium 120 g
7000|4781032001321|Muzqaymoq "Dairy Classic" konus qulupnay 70 g
9000|4780106720021|Muzqaymoq "Dairy Classic" qaymoq
5000|4780071371433|Muzqaymoq "Dairy Classic" rojok
20000|4780090640107|Muzqaymoq "Dairy Classic" sovg‘a
8000|4781032000416|Muzqaymoq "Dairy Classic" Super Choc 102 g
8000|4781032000409|Muzqaymoq "Dairy Classic" Vega 102 g
5000|8682134080046|Muzqaymoq "Dippo" Choco Cornet
5000|8682134081630|Muzqaymoq "Dippo" Cornet
5000|48745246|Muzqaymoq "Dippo" Yakar soyabon
24000|4780039680188|Muzqaymoq "Future Fruit" assorti 500 g
6000|4780106720137|Muzqaymoq "Gold Dairy" Qora qum
10000|4780106720755|Muzqaymoq "Gold Dairy" Shariki Pop
5000|4780106720298|Muzqaymoq "Gold Dairy" Super
12000|47800199223359|Muzqaymoq "Gold"
10000|4780166510068|Muzqaymoq "Gold" ananas
20000|4780031011287|Muzqaymoq "Gold" banka
13000|4780019923533|Muzqaymoq "Gold" Classic 5 dona
8000|4780019923434|Muzqaymoq "Gold" Gold mini
10000|4780019924141|Muzqaymoq "Gold" svetofor
13000|4780062220726|Muzqaymoq "Hoshimiy" banan
7000|4780019921409|Muzqaymoq "Ice & Gold" Leningradskoye eskimo 100 g
7000|4780039680294|Muzqaymoq "Musa"
10000|4780039680089|Muzqaymoq "Musa" Alfetto
10000|4780039680256|Muzqaymoq "Musa" assorti 100 g
6000|4780023400938|Muzqaymoq "Musa" Bliss Go
6000|4780023401287|Muzqaymoq "Musa" mini briket
10000|4780039680249|Muzqaymoq "Musa" o‘rmon mevalari
8000|4780023400655|Muzqaymoq "Musa" Rais
75000|2900166|Muzqaymoq "Navoiy" mevali (1 kg)
18000|4870233465190|Muzqaymoq "Shin-Line"
10000|4780015590029|Muzqaymoq "Shin-Line" Bomba
15000|4870004909939|Muzqaymoq "Shin-Line" Bomba konus qulupnay 145 g
5000|4780039680102|Muzqaymoq "Snickers"
17000|4780071371716|Muzqaymoq "Twice" 500 g
20000|4780090640862|Muzqaymoq "Vazira" 500 ml
14000|4780016592749|Muzqaymoq "Vazira" CCCP plombir 240 g
9000|4780019922505|Muzqaymoq "Vazira" pulya
7000|4780016592664|Muzqaymoq "Vazira" qora qulupnay
10000|4780037074538|Muzqaymoq "Vazira" Snejinka pulya
6000|4780033900688|Muzqaymoq "Yuna" Bek
7000|4780033901548|Muzqaymoq "Yuna" Bomba
8000|4780033902118|Muzqaymoq "Yuna" briket
8000|4780033902033|Muzqaymoq "Yuna" Cheesecake
6000|4780033902132|Muzqaymoq "Yuna" Le Mazza
6000|4780106720724|Muzqaymoq "Yuna" Oreo
6000|4780033901869|Muzqaymoq "Yuna" Tatli
6000|4780090640305|Muzqaymoq "Zuhro" bodomli glazur
6000|4780090640541|Muzqaymoq "Zuhro" O‘zbegim
6000|4780090640510|Muzqaymoq "Zuhro" Trend
5000|64|Muzqaymoq 1 dona
9000|4780062220986|Muzqaymoq Chokova
5000|8682134085751|Muzqaymoq korneti "Oreo"
3000|4780039680447|Muzqaymoq plombir 2x2
8000|4780039680607|Muzqaymoq plombir Sulton 90 g
7000|4780039680461|Muzqaymoq plombir Terry
4000|4780039680508|Muzqaymoq plombir yozgi desert
26000|4780111071903|Vafli plombir "Crafers" 400 g
`],
  ['Chipslar va popkorn', `
8000|4780047860923,4780047861401,4780047862033|Chips "Cheers"
7000|4780047861838,4780047861845,4780047861487|Chips "Cheers" Dropz
8000|4780047861418|Chips "Cheers" ko‘k piyoz
5000|4780047861135|Chips "Cheers" ko‘k piyoz 27 g
10000|4780047860831|Chips "Cheers" pishloq 70 g
5000|4780047861197|Chips "Cheers" shashlik
20000|4780047860442|Chips "Cheers" shashlik 100 g
8000|4780047861449|Chips "Cheers" shashlik 45 g
12000|4780047860862|Chips "Cheers" shashlik 70 g
5000|4780047861111|Chips "Cheers" smetana
12000|4780047860749|Chips "Cheers" smetana va ko‘kat
25000|4780047860510|Chips "Cheers" smetana va ko‘kat 220 g
5000|4780047861159|Chips "Cheers" smetana va piyoz
5000|4780047861470|Chips "Cheers" sneklar shirin miks 20 g
28000|4780047862064|Chips "Cheers" steyk burger
10000|4870235681062|Chips "Grizzly" grill kolbasa, xantal sousli
15000|4870254132569|Chips "Grizzly" krab 100 g
10000|4870235681543|Chips "Grizzly" pishloq 55 g
10000|4870235681567|Chips "Grizzly" shashlik 55 g
5000|4780137640145|Chips "Grizzly" shashlik 60 g
7000|4870235681932|Chips "Grizzly" shirin chili
15000|4870254132668|Chips "Grizzly" shirin chili 100 g
10000|4870235681079|Chips "Grizzly" shirin chili 55 g
10000|4870235681574|Chips "Grizzly" smetana va piyoz 55 g
8000|4780073120350|Chips "Hrus Team" 95 g
8000|4780073120336|Chips "Hrus Team" smetana
10000|4690388119614|Chips "Lay’s" ko‘k piyoz
25000|4690388111199|Chips "Lay’s" ko‘k piyoz 140 g
5000|4690388057329|Chips "Lay’s" ko‘k piyoz 20 g
15000|4690388119133,4690388120955|Chips "Lay’s" ko‘k piyoz 70 g
10000|4690388122539|Chips "Lay’s" krab
33000|4690388106645|Chips "Lay’s" krab (katta)
15000|4690388119096|Chips "Lay’s" krab 70 g
5000|4690388123789|Chips "Lay’s" pishloq
33000|4690388122379|Chips "Lay’s" pishloq (katta)
25000|4690388111359|Chips "Lay’s" pishloq 140 g
10000|4690388122577|Chips "Lay’s" pishloq 50 g
25000|4690388111335|Chips "Lay’s" shashlik 140 g
15000|4690388121068|Chips "Lay’s" shashlik 70 g
25000|4690388111250|Chips "Lay’s" smetana va ko‘kat 140 g
5000|4690388050825|Chips "Lay’s" smetana va ko‘kat 20 g
33000|4690388050535|Chips "Lay’s" smetana va ko‘kat 225 g
10000|4690388122515|Chips "Lay’s" smetana va ko‘kat 50 g
25000|4690388111441|Chips "Lay’s" smetana va piyoz 140 g
33000|4690388050474|Chips "Lay’s" smetana va piyoz 225 g
10000|4780047861371,4780047862170|Chips "Nachos" 70 g
10000|4780047861289|Chips "Nachos" kolbasniy chili 70 g
16000|5053990107339|Chips "Pringles" Original 40 g
38000|5053990101580|Chips "Pringles" Salt & Vinegar 165 g
16000|5053990107384|Chips "Pringles" smetana va piyoz 40 g
5000|4607156603367|Chips "Real Chips"
70000|2900262|Chips "Sancho" (1 kg)
6000|4670161190788,4620017452119|Chips "Yashkino"
70000|2900348|Chips grenki (1 kg)
32000|4620017458494|Makkajo‘xori sharchalari "Leonardo"
26000|4690329010871|Makkajo‘xori tayoqchalari "Leonardo"
10000|4780135550101|Makkajo‘xori tayoqchalari "Mazza" Sladkiye romashki
8000|4780092260877|Makkajo‘xori tayoqchalari "Nasr Corn"
2000|4780092260891|Makkajo‘xori tayoqchalari "Nasr Corn" 30 g
3000|4780064450091|Makkajo‘xori tayoqchalari "Nasr Corn" choko
3000|4780064450442|Makkajo‘xori tayoqchalari "Nasr Corn" Milky 50 g
10000|4780092261201|Makkajo‘xori tayoqchalari "Nasr Corn" qizcha sumkasi
2000|4780064450015|Makkajo‘xori tayoqchalari "Nasr Corn" Simba 35 g
10000|4780044520011|Makkajo‘xori tayoqchalari "Xam Xam" 80 g
12000|4780068940666|Makkajo‘xori tayoqchalari "Zoom"
26900|4780040110209|Popkorn "Bez chaya ya skuchayu" amerikancha irisli 150 g
38000|2900255|Popkorn "Unversal" (1 kg)
66000|2900287|Popkorn (1 kg)
`],
  ['Suxariklar', `
38000|2900356|Suxarik "Ali" (1 kg)
18000|2900197|Suxarik "Baton" (1 kg)
7000|4870254130022|Suxarik "Flint"
13000|4870254130718|Suxarik "Flint" pishloq 190 g
1000|4870209743178|Suxarik "Flint" pishloq 20 g
5000|4780137640114|Suxarik "Flint" pishloq 60 g
8000|4870254130749|Suxarik "Flint" shashlik
8000|4780137640152|Suxarik "Flint" shashlik 100 g
5000|4780137640084|Suxarik "Flint" smetana va ko‘kat 60 g
5000|4870254132255|Suxarik "Flint" xren
5000|4870254130039|Suxarik "Grenki" baget krab 60 g
5000|4870254130053|Suxarik "Grenki" baget pishloq 60 g
7000|4870254130435|Suxarik "Grenki" buzoq go‘shti 100 g
13000|4870254130442|Suxarik "Grenki" buzoq go‘shti 180 g
8000|4780137640244|Suxarik "Grenki" buzoq go‘shti adjikali 100 g
5000|4780137640237,4870254130428|Suxarik "Grenki" buzoq go‘shti adjikali 60 g
7000|4780137640121|Suxarik "Grenki" pishloq
8000|4780137640183,4870254130367|Suxarik "Grenki" qoqlangan ot go‘shti 100 g
13000|4870254130374,4870209746803|Suxarik "Grenki" qoqlangan ot go‘shti 180 g
5000|4780137640176|Suxarik "Grenki" qoqlangan ot go‘shti 60 g
8000|4780137640213|Suxarik "Grenki" salyami
5000|4870209745417|Suxarik "Grenki" salyami neapolitano 60 g
8000|4780137640091|Suxarik "Grenki" smetana va ko‘kat
7000|4870254132347|Suxarik "Grenki" tay qalampiri 45 g
8000|4780137640275|Suxarik "Grenki" tomat spaysi 100 g
5000|4780137640268|Suxarik "Grenki" tomat spaysi 60 g
8000|4780137640305|Suxarik "Grenki" yosh sarimsoq 100 g
3000|4780073120282,4780073120220,4780073120268|Suxarik "Hrus Team" 27 g
3000|4780073120237|Suxarik "Hrus Team" buzoq grill 27 g
5000|4780073120763|Suxarik "Hrus Team" patir qaymoq ta’mli 60 g
3000|4780073120251|Suxarik "Hrus Team" pishloq 27 g
9000|4780073120299|Suxarik "Hrus Team" shashlik 95 g
5000|4780073120404|Suxarik "Hrus Team" smetana 60 g
8000|4620017455684|Suxarik "Kirieshki" chizburger
7000|4620017457350|Suxarik "Kirieshki" lobster
4000|4607010748616|Suxarik "Kirieshki" ovchi kolbaskasi 40 g
3000|4607010740191|Suxarik "Kirieshki" salyami 40 g
8000|4690329005259|Suxarik "Kirieshki" sarimsoq pishloq sousli 60 g
6000|4620017459460|Suxarik "Kirieshki" semga
8000|4690329005266|Suxarik "Kirieshki" semga pishloqli 60 g
4000|4690329000476|Suxarik "Kirieshki" shashlik 40 g
8000|4690329003378|Suxarik "Kirieshki" shashlik ketchupli 60 g
8000|4690329005808|Suxarik "Kirieshki" steyk barbekyu sousli 60 g
3000|4607010740085|Suxarik "Kirieshki" tovuq 40 g
3000|4607010740078|Suxarik "Kirieshki" vetchina va pishloq 40 g
3000|4607010742027|Suxarik "Kirieshki" xolodes xrenli 40 g
10000|4607976511521|Suxarik "Lutobskie" kimchi
10000|4607976511583|Suxarik "Lutobskie" mol go‘shti
10000|4607976510081|Suxarik "Lutobskie" tay qalampiri
5000|4780047862453|Suxarik "Pekariki" krab
8000|4780092261225|Suxarik "Sticks" sarimsoqli grenki 100 g
48000|2900114|Suxarik "Visola" (1 kg)
`],
  ['Semechka, yong‘oq, quruq meva', `
150000|2900135|Bodom (1 kg)
18000|4780079042564|Chia urug‘i "Grand"
85000|2900138|Danak mag‘zi (1 kg)
15000|4780079040416|Danak sho‘r "Grand" 200 g
20000|4780079040270|Funduk "Grand" 200 g
42000|4780079040393|Keshyu "Grand" 200 g
160000|2900400|Keshyu (1 kg)
12000|4780079041420|Koreys lotusi "Grand" 210 g
55000|2900404,2100000053094|Makadamiya yong‘og‘i (qadoqda)
22000|4780079040782|Mayiz "Grand"
15000|4780079040348|Mayiz "Grand" 200 g
65000|2900137|Mayiz (1 kg)
45000|2900140|No‘xat (sho‘r) (1 kg)
75000|2900405|O‘rik qoqi (1 kg)
70000|2900403,2100000053087|Pekan yong‘og‘i (qadoqda)
28000|4780013610934|Pista "Ermak" tuzli 200 g
15000|4780013610729|Pista (fistashka) "Ermak" tuzli 30 g
55000|4780079040379|Pista (fistashka) "Grand" 200 g
195000|2900399|Pista (fistashka) (1 kg)
10000|4785876785775|Qurt "Qichu"
45000|2900184|Semechka "Algoritm" (1 kg)
5000|2100000051298|Semechka "Algoritm" (qadoqda)
10000|4605362006187|Semechka "Babkini Semechki" 100 g
18000|4605362008501|Semechka "Babkini Semechki" 190 g
20000|4605362006217|Semechka "Babkini Semechki" 300 g
10000|4605362006965|Semechka "Babkini Semechki" tuzli 100 g
20000|4605362007115|Semechka "Babkini Semechki" tuzli 300 g
10000|4605362009430|Semechka "Babkini Semechki" yo‘l-yo‘l 90 g
10000|4605362009478|Semechka "Babkini Semechki" yo‘l-yo‘l tuzli 90 g
8000|4630007400358|Semechka "Djinn" 70 g
8000|4630007400655|Semechka "Djinn" dengiz tuzli 70 g
15000|4780013611467|Semechka "Ermak" oq
14000|4780013610781|Semechka "Ermak" pista tuzli 100 g
28000|4780013610903|Semechka "Ermak" pista tuzli 200 g
14000|4780013610835|Semechka "Ermak" qora tuzsiz 100 g
20000|4780013611498|Semechka "Ermak" tuzli 150 g
20000|4780013611504|Semechka "Ermak" tuzsiz
28000|4780013610910|Semechka "Ermak" tuzsiz 200 g
18000|4870254132880,4870254132903|Semechka "Grenki" Salom
11000|4780146950129|Semechka "Sardor" 100 g
16000|4780146950143|Semechka "Sardor" 150 g
2000|4780146950259|Semechka "Sardor" 20 g
10000|4780066511240|Semechka "Yess" tuzli
10000|4780066511257|Semechka "Yess" tuzsiz
55000|2900136|Sho‘r danak (1 kg)
20000|4780079040447|Turshak (kuraga) "Grand" 200 g
37000|231243236|Xurmo "Mazafati Dates" Amin 100 g
190000|2900215,2900221|Xurmo "Medjoul" Fresh (1 kg)
12000|4780079040423|Yeryong‘oq "Grand" 200 g
10000|4780079040805|Yeryong‘oq "Grand" glazurli
35000|2900272,2900401|Yeryong‘oq (1 kg)
12000|4780079041918|Yeryong‘oqli draje "Grand" 200 g
25000|4780079040478|Yong‘oq "Grand" 200 g
85000|2900256|Yong‘oq (1 kg)
28000|4780079040850|Yong‘oqlar "Grand" 200 g
38000|4780048510728|Yong‘oqlar assorti "Grand" 200 g
`],
  ['Bolalar ozuqasi va parvarishi', `
69000|4820199501913|Bolalar aralashmasi "Malyuk" 1 Standart 300 g
74000|4820199501739|Bolalar aralashmasi "Malyuk" Premium 1 0-6 oy
71000|4820199501951|Bolalar aralashmasi "Malyuk" Standart 12 oydan
69000|4820199501937|Bolalar aralashmasi "Malyuk" Standart 6-12 oy
280000|8445291257139|Bolalar aralashmasi "Nan" 1 Optipro 1-6 oy 1200 g
190000|8445291004450|Bolalar aralashmasi "Nan" 4 Optipro 18 oydan
140000|8445290419835|Bolalar aralashmasi "Nan" kislomolochniy 400 g
280000|8445291032675|Bolalar aralashmasi "Nestle Nan" 1200 g
125000|8445291009875|Bolalar aralashmasi "Nestle Nan" 2 400 g
207000|8445291009158|Bolalar aralashmasi "Nestle Nan" 2 800 g
124000|8445291009110|Bolalar aralashmasi "Nestle Nan" 3 400 g
200000|8445291004795|Bolalar aralashmasi "Nestle Nan" 3 800 g
120000|8445291004818|Bolalar aralashmasi "Nestle Nan" 4 400 g
185000|7613031251728|Bolalar aralashmasi "Nestle Nan" gipoallergen 1 400 g
185000|7613031568147|Bolalar aralashmasi "Nestle Nan" laktozasiz 400 g
125000|7613032024918|Bolalar aralashmasi "Nestle Nan" Optipro 1 400 g
207000|7613032405700|Bolalar aralashmasi "Nestle Nan" Optipro 1 800 g
260000|8445291032644|Bolalar aralashmasi "Nestle" 3 Optipro 12-18 oy 1200 g
256000|8445291031920|Bolalar aralashmasi "Nestle" 4 Optipro 18-24 oy 1200 g
124000|4600680029955|Bolalar aralashmasi "Nestogen" 1 oydan 600 g
189000|4600680029962|Bolalar aralashmasi "Nestogen" 1 tug‘ilgandan 1050 g
72000|4600680029948|Bolalar aralashmasi "Nestogen" 1 tug‘ilgandan 300 g
69000|4600680022239|Bolalar aralashmasi "Nestogen" 12 oydan 300 g
189000|4600680029993|Bolalar aralashmasi "Nestogen" 2 1050 g
72000|44320759|Bolalar aralashmasi "Nestogen" 2 300 g
120000|4600680037141|Bolalar aralashmasi "Nestogen" 3
115000|4600680030012|Bolalar aralashmasi "Nestogen" 3 12 oydan 600 g
150000|4600680030029|Bolalar aralashmasi "Nestogen" 3 12 oydan 900 g
130000|4600680037165|Bolalar aralashmasi "Nestogen" 4
65000|4600680030036|Bolalar aralashmasi "Nestogen" 4 18 oydan
150000|4600680030050|Bolalar aralashmasi "Nestogen" 4 18 oydan 900 g
124000|4600680029986|Bolalar aralashmasi "Nestogen" 6 oydan 600 g
70000|4600490621363|Bolalar aralashmasi "Nutrilak" 1 tug‘ilgandan 300 g
100000|4600490620700|Bolalar aralashmasi "Nutrilak" 1 tug‘ilgandan 600 g
52000|4600490621349|Bolalar aralashmasi "Nutrilak" 12 oydan
100000|4600490620731|Bolalar aralashmasi "Nutrilak" 3 12 oydan 600 g
100000|600490621585|Bolalar aralashmasi "Nutrilak" 4 12 oydan 600 g
126000|4600490620434|Bolalar aralashmasi "Nutrilak" Premium 1 tug‘ilgandan 600 g
126000|4600490620441|Bolalar aralashmasi "Nutrilak" Premium 2 6 oydan 600 g
70000|4600490621387|Bolalar aralashmasi "Nutrilak" Premium 3
121000|34600490620458|Bolalar aralashmasi "Nutrilak" Premium 3 12 oydan
126000|4600490620458|Bolalar aralashmasi "Nutrilak" Premium 3 12 oydan 600 g
120000|4600490620953|Bolalar aralashmasi "Nutrilak" Premium 4 18 oydan 600 g
32000|4600338012803|Bolalar bo‘tqasi "FrutoNyanya" 200 g
30000|4600338015521|Bolalar bo‘tqasi "FrutoNyanya" guruch 4+ oy
33000|4600338012513|Bolalar bo‘tqasi "FrutoNyanya" mango va pechenye
30000|4600338015668|Bolalar bo‘tqasi "FrutoNyanya" shaftoli
30000|4600338015507|Bolalar bo‘tqasi "FrutoNyanya" suli 5+ oy
25000|4600680023472,8445290453075|Bolalar bo‘tqasi "Nestle"
32000|4600680036564|Bolalar bo‘tqasi "Nestle" asal va o‘rik 9 oydan
32000|4600680036557|Bolalar bo‘tqasi "Nestle" banan va zemlyanika
45000|8445290521408|Bolalar bo‘tqasi "Nestle" kakao
30000|4600680036465|Bolalar bo‘tqasi "Nestle" nok va banan
30000|4600680036533,4600680023465|Bolalar bo‘tqasi "Nestle" nok va shaftoli
32000|4600680036649|Bolalar bo‘tqasi "Nestle" olma va anor
30000|4600680036427|Bolalar bo‘tqasi "Nestle" olma va guruch
30000|4600680036595|Bolalar bo‘tqasi "Nestle" olma, zemlyanika va shaftoli
30000|4600680036618,4600680023533|Bolalar bo‘tqasi "Nestle" Shagayka
29000|4600680023410|Bolalar bo‘tqasi "Nestle" suli, banan, nok 6 oydan
30000|4605416004848|Bolalar bo‘tqasi "Vinni" guruch 4 oydan 200 g
30000|4605416004862|Bolalar bo‘tqasi "Vinni" sutli 3 don mevali 200 g
30000|6971233886355|Bolalar butilkasi "Aveat" 240 ml
5000|6911146104016|Bolalar butilkasi "Camera" mini 125 ml
28000|8003670031581|Bolalar butilkasi "Chicco" AA-70
8000|4780077240023|Bolalar butilkasi "Small Baby" 125 ml
60000|2100000050406|Bolalar kiyimchasi
45000|8710908658075,8710908657399|Bolalar moyi "Johnson’s Baby"
45000|3574661895802|Bolalar moyi "Johnson’s Baby" 200 ml
50000|3574661728131|Bolalar pudrasi "Johnson’s Baby" 200 ml
8000|4813163008174|Bolalar pyuresi "Bondi" mevali salat 90 g
8000|4813163008181|Bolalar pyuresi "Bondi" mevali salat multizlak 90 g
8000|4813163008167|Bolalar pyuresi "Bondi" olma-chernika 90 g
8000|4813163008150|Bolalar pyuresi "Bondi" olma-nok 90 g
10000|4602441019168|Bolalar pyuresi "Chernogolovka" olma-nok-shaftoli
12000|4600338006161|Bolalar pyuresi "FrutoNyanya" olma-banan tvorogli 90 g
8000|4600338012223|Bolalar pyuresi "FrutoNyanya" pechenye
11000|4600680251639|Bolalar pyuresi "Nestle" olma 90 g
11000|4600680251578|Bolalar pyuresi "Nestle" olma va qulupnay 90 g
11000|4600680021812|Bolalar pyuresi "Nestle" olma-banan-malina
32000|3574661879598|Bolalar shampuni "Johnson’s Baby" 200 ml
49000|3574661520476|Bolalar shampuni "Johnson’s Baby" 500 ml
54000|3574669909198|Bolalar shampuni "Johnson’s" aloe 300 ml
10000|4780013805330|Bolalar shampuni "Limpopo" Stepashka 200 ml
14000|4780013807761|Bolalar shampuni "Pepelino" ayiqcha 265 ml
5000|4780023582276|Bolalar sovuni "Charmelle" krem 90 g
5000|4780023582269|Bolalar sovuni "Charmelle" sut va asal 90 g
8000|4801010561309|Bolalar sovuni "Johnson’s Baby" Blossoms 75 g
8000|4780023582610,4780023582627|Bolalar sovuni "Olivia"
65000|2100000050291|Bolalar to‘plami
18000|4780098340016|Bo‘tqa "Akmaloff" bug‘doyli 400 g
20000|4780098340023|Bo‘tqa "Akmaloff" guruchli 400 g
120000|2100000050352|Kenguru (bola ko‘tarish uchun)
7000|4780078340333|Prisipka "Baby Silicone" gipoallergen
7000|6261670805973|So‘rg‘ich "Aillin" dumaloq
3000|4780023111223|So‘rg‘ich "Panda" Baby Soother
18000|6954971893281|So‘rg‘ich "Teddy"
12000|4780078341408|So‘rg‘ich zanjiri "Teddy"
`],
  ['Tagliklar (pampers)', `
68000|5029053548005|Taglik "Huggies" Elite Soft N0 3,5 kg gacha 25 dona
68000|5029053549453|Taglik "Huggies" Elite Soft N1
68000|5029053549460|Taglik "Huggies" Elite Soft N2 19 dona
95000|5029053545288|Taglik "Huggies" Elite Soft N4 8-14 kg 19 dona
95000|5029053549507|Taglik "Huggies" Elite Soft N5 21 dona
38000|5029053543086|Taglik "Huggies" N3 4-9 kg 16 dona
38000|5029053543161|Taglik "Huggies" N5 11-25 kg 11 dona
92000|5029053591926|Taglik "Huggies" N6
70000|5029053543536|Taglik "Huggies" Ultra Comfort N3 o‘g‘il bolalar uchun 21 dona
72000|5029053543543|Taglik "Huggies" Ultra Comfort N3 qizlar uchun 21 dona
72000|5029053543550|Taglik "Huggies" Ultra Comfort N4 o‘g‘il bolalar uchun 19 dona
72000|5029053543574|Taglik "Huggies" Ultra Comfort N5 o‘g‘il bolalar uchun 15 dona
28000|4780041800307|Taglik "Smart Baby" N2 22 dona
28000|4780041800314|Taglik "Smart Baby" N3 18 dona
28000|4780041800321|Taglik "Smart Baby" N4 16 dona
28000|4780041800338|Taglik "Smart Baby" N5 14 dona
2000|44|Taglik donalab "Evy Baby" N2
2000|45|Taglik donalab "Evy Baby" N3
3500|46|Taglik donalab "Evy Baby" N4
3000|47|Taglik donalab "Evy Baby" N5
4000|48|Taglik donalab "Evy Baby" N6
2000|37|Taglik donalab "Huggies Classic" N3
3000|40|Taglik donalab "Huggies Ultra Comfort" N3
3500|42|Taglik donalab "Huggies Ultra Comfort" N5/6
4000|43|Taglik donalab "Huggies" trusik N6
2000|29|Taglik donalab "Lalaku" lipuchka N3
2000|30|Taglik donalab "Lalaku" lipuchka N4
1500|21|Taglik donalab "Lalaku" trusik N1
1500|22|Taglik donalab "Lalaku" trusik N2
2500|23|Taglik donalab "Lalaku" trusik N3
3300|31|Taglik donalab "Lalaku" trusik N5
3500|32|Taglik donalab "Lalaku" trusik N6
4000|67|Taglik donalab "Lalaku" trusik N7
1800|49|Taglik donalab "Monno" N4-5-6
3000|26|Taglik donalab "Monno" trusik N6
7000|50|Taglik donalab "Peony" kattalar uchun M/L
2700|27|Taglik donalab "Yoyoki" N3
3000|34|Taglik donalab "Yoyoki" N5
4500|35|Taglik donalab "Yoyoki" N6
`],
  ['Nam salfetkalar', `
9000|4780137530590,4780137530804|Nam salfetka "Aroma" 120 dona
2000|4780075690431,4780075690332|Nam salfetka "Aroma" 15 dona
6000|4780137530620,4780137530613|Nam salfetka "Aroma" 72 dona
9000|4780137530606|Nam salfetka "Aroma" Site 120 dona
1500|4780080520839|Nam salfetka "Baccarat" 8 dona
5000|4780016313597|Nam salfetka "Eleviva" nok
5000|4780016313528|Nam salfetka "Eleviva" olma
1500|4780080520952|Nam salfetka "Excite" 8 dona
10000|4780075690073|Nam salfetka "Flovell" 120 dona
7000|4780075690646|Nam salfetka "Flovell" zaytun 72 dona
3000|4780120150156|Nam salfetka "For You" 15 dona
10000|4780120150026|Nam salfetka "For You" quyoncha
12000|4780030031453|Nam salfetka "Natural Fresh" oshxona uchun 48 dona
2000|4780080520556|Nam salfetka "Nature" 15 dona
5000|4780086501924|Nam salfetka "Nature" 20 dona
1500|4780080520914,4780080520938|Nam salfetka "Nature" 8 dona
10000|4780139110035|Nam salfetka "Nushi" 120 dona
7000|4780139110042|Nam salfetka "Nushi" 72 dona
2000|4780072080662|Nam salfetka "Nushi" apelsin 15 dona
2000|4780072080631|Nam salfetka "Nushi" kivi 15 dona
2000|4780072080648|Nam salfetka "Nushi" olma 15 dona
16000|8681146512354|Nam salfetka "Pancy" komfort 13 dona
16000|8681146512323|Nam salfetka "Pancy" sovg‘a 3 dona
8000|780074390752|Nam salfetka "Picco" 72 dona
1500|4780030033778|Nam salfetka "Sunlight" 9 dona
8000|4780080520587|Nam salfetka "Vel Nur" 72 dona
10000|4780016781747|Nam salfetka "Vel Nur" Boy 120 dona
5000|4780080520181|Nam salfetka "Vel Nur" Boy 20 dona
1500|4780080520884|Nam salfetka "Vel Nur" Dior 8 dona
10000|4780032312154|Nam salfetka "Vel Nur" Moon 120 dona
1500|4780016782010|Nam salfetka "Vel Nur" Nature 12 dona
5000|4780080520266|Nam salfetka "Vel Nur" o‘rmon ahli 20 dona
1500|4780016782027|Nam salfetka "Vel Nur" Parfume 12 dona
1500|4780080520860|Nam salfetka "Vel Nur" Polo 8 dona
9000|4780111080035|Nam salfetka "XNS" 120 dona
7000|4780111080028|Nam salfetka "XNS" 72 dona
`],
  ['Qog‘oz mahsulotlari', `
9000|2100000050710,4780082370043|Hojatxona qog‘ozi "7777"
22000|4780076660099|Hojatxona qog‘ozi "Aydin" sellyuloza 8 dona
16000|4780096960032|Hojatxona qog‘ozi "Bahor"
16000|4780066320019|Hojatxona qog‘ozi "Belka"
17000|4780015350753|Hojatxona qog‘ozi "Dora"
16000|2100000051250|Hojatxona qog‘ozi "Lux"
18000|4780068990036|Hojatxona qog‘ozi "Lux" 8 dona
18000|2100000050727|Hojatxona qog‘ozi "Maksi Maksi"
16000|4780015350777|Hojatxona qog‘ozi "Max-Max" 6 dona
35000|4780105700116|Hojatxona qog‘ozi "Pero" atirgul hidli
35000|4780105700314|Hojatxona qog‘ozi "Pero" olma hidli
15000|2100000050734|Hojatxona qog‘ozi "Soft"
35000|4780039110036|Hojatxona qog‘ozi "Sunlight" 2 qavatli 8 dona
20000|5900516039158|Paxta disk "Evita" 120 dona
6000|4751023297057|Paxta tayoqcha "Aquella" 100 dona
10000|5900516403638|Paxta tayoqcha "Bella" 100 dona
12000|5900516402259|Paxta tayoqcha "Bella" 56 dona
12000|5900516402266|Paxta tayoqcha "Bella" bolalar uchun 56 dona
35000|6955280831933|Qog‘oz "Bamboozy"
8000|4780161470039|Qog‘oz salfetka "Eco" 20 dona
11000|4780105700086|Qog‘oz sochiq "Pero" 2 qavatli
17000|4780105700291|Qog‘oz sochiq "Pero" 2 qavatli 1 dona
15000|4780105700093|Qog‘oz sochiq "Pero" 3 qavatli
13000|4780105700352|Qog‘oz sochiq "Pero" tarvuz hidli
6000|6955280831681|Quruq salfetka "Bamboozy"
3000|2100000050284|Salfetka
5000|4780017060421|Salfetka "Polo" 100 dona
4000|4780017060162|Salfetka "Polo" 50 dona
6000|4780017060360|Salfetka "Selen" 20 dona
4000|2100000050635|Salfetka "Unversal"
10000|2100000051342|Salfetka 5 dona
13000|2100000051472|Salfetka rulon katta
`],
  ['Kir yuvish vositalari', `
40000|4602984020911|Kir yuvish geli "Aroma"
92000|9000101830620|Kir yuvish geli "Persil" 2,47 L
55000|9000101597547|Kir yuvish geli "Persil" Power Gel 1,04 L
115000|4780165600104|Kir yuvish geli "Presidents" Fresh Scent 3 L
5000|58|Kir yuvish kapsulasi "Kopum" 1 dona
32000|4780034220174|Kir yuvish kukuni "Aprel" Color 1800 g
17000|4780034220150|Kir yuvish kukuni "Aprel" Color 900 g
5000|4780034220242|Kir yuvish kukuni "Aprel" qo‘lda yuvish uchun 450 g
82000|5413149333437|Kir yuvish kukuni "Ariel" avtomat Color Style 3 kg
22000|5413149193987|Kir yuvish kukuni "Ariel" avtomat Color Style 450 g
55000|5413149333529|Kir yuvish kukuni "Ariel" Color 1,5 kg
177000|5413149273122|Kir yuvish kukuni "Ariel" Color avtomat 6 kg
86000|5413149601413|Kir yuvish kukuni "Ariel" Lenor Fresh 3 kg
18000|5413149032224|Kir yuvish kukuni "Ariel" qo‘lda yuvish uchun 450 g
28000|4780014990400|Kir yuvish kukuni "Donya" qo‘lda yuvish uchun 1,8 kg
125000|8800288480332,8800288480325,8800288480103|Kir yuvish kukuni "Kopum" 3 kg
70000|8800288480318|Kir yuvish kukuni "Kopum" Blossom Veil 1,5 kg
70000|8800288480301|Kir yuvish kukuni "Kopum" Dewy Fantasy 1,5 kg
70000|8800288480097|Kir yuvish kukuni "Kopum" Lush Serenity 1,5 kg
5000|4780034220310|Kir yuvish kukuni "Marta" qo‘lda yuvish uchun 450 g
52000|5413149352858|Kir yuvish kukuni "Mif" avtomat ayozli tarovat 2 kg
154000|5413149352902|Kir yuvish kukuni "Mif" avtomat ayozli tarovat 6 kg
13000|5413149109858|Kir yuvish kukuni "Mif" avtomat yorqin rang 400 g
66000|8006540156711|Kir yuvish kukuni "Mif" Color 2,9 kg
50000|5413149354128|Kir yuvish kukuni "Mif" Color avtomat 2 kg
15000|5413149097988|Kir yuvish kukuni "Mif" qo‘lda yuvish uchun 400 g
154000|5413149785564|Kir yuvish kukuni "Mif" yorqin rang 6 kg
12000|4780074630735|Kir yuvish kukuni "Multi" Color 900 g
275000|9000101582062,9000101582093|Kir yuvish kukuni "Persil" 10 kg
225000|9000101584240|Kir yuvish kukuni "Persil" 7,5 kg
50000|9000101585773|Kir yuvish kukuni "Persil" Color 1,5 kg
82000|9000101584196|Kir yuvish kukuni "Persil" Color 3 kg
19000|9000101559255|Kir yuvish kukuni "Persil" Vernel avtomat 450 g
85000|9000101411195|Kir yuvish kukuni "Persil" Vernel Color avtomat 3 kg
126000|4780165600036|Kir yuvish kukuni "Presidents" liliya 3 kg
126000|4780165600081|Kir yuvish kukuni "Presidents" orxideya 3 kg
20000|0.5413149359031|Kir yuvish kukuni "Tide" Alp tarovati
15000|5413149359031|Kir yuvish kukuni "Tide" Alp tarovati qo‘lda yuvish uchun 400 g
82000|5413149343672|Kir yuvish kukuni "Tide" avtomat Alp tarovati 3 kg
86000|5413149871342|Kir yuvish kukuni "Tide" Color 3 kg
50000|5413149343702|Kir yuvish kukuni "Tide" Color avtomat 1,5 kg
22000|5413149003958|Kir yuvish kukuni "Tide" Color avtomat 450 g
64000|8001090828569|Kir yuvish kukuni "Tide" Lenor 2,5 kg
20000|4600697010113|Kir yuvish kukuni "Ushastiy Nyan" bolalar uchun 400 g
35000|4600697010120|Kir yuvish kukuni "Ushastiy Nyan" bolalar uchun 800 g
25000|4780148710110|Kislorodli oqartirgich "Presidents" 250 g
8000|4780148710103|Kislorodli oqartirgich "Presidents" 60 g
50000|8690637530906|Kiyim spreyi "Yumos" Lavanda 500 ml
44000|8683130095423|Kiyim spreyi "Yumos" Lotus 450 ml
45000|9000101427448|Konditsioner "Vernel" Aroma Terapiya
48000|9000101842210|Konditsioner "Vernel" atirgul
45000|9000101075113|Konditsioner "Vernel" bolalar uchun 910 ml
48000|9000101842333|Konditsioner "Vernel" briz tarovati
48000|9000101842258|Konditsioner "Vernel" lavanda tarovati
65000|8683130013694|Konditsioner "Yumos" Amber
42000|8683130065051|Konditsioner "Yumos" Amber 450 ml
65000|8683130121917|Konditsioner "Yumos" liliya 1440 ml
42000|8683130024164|Konditsioner "Yumos" Lilyum 450 ml
65000|8683130125052|Konditsioner "Yumos" Manolya
44000|8683130119648|Konditsioner "Yumos" Mavi Gelincik 450 ml
65000|8683130038864|Konditsioner "Yumos" Sakayuk
45000|8682539004760|Suv yumshatgich "Calgon"
52000|9000101582215,9000101829914|Suyuq kukun "Persil" 1,3 L
155000|9000101597721|Suyuq kukun "Persil" Turk atirguli 3,9 L
4000|8690570531114|Tabletka "Calgon" kir mashinasi uchun 1 dona
`],
  ['Tozalash vositalari', `
75000|3141360050001|"Calgon" gel 750 ml
50000|4640018994845|"Calgon" gel kirga qarshi
27000|4780140570026|Antijir "Grass" 600 ml
27000|4780140570019|Antijir "Grass" Azelit 600 ml
20000|4780018910695|Antijir (yog‘ ketkazuvchi)
4000|4780047710075|Artish lattasi "Carona" 3 dona
8000|8925822600387|Artish lattasi "Carona" 3 pcs
3000|2100000051496|Artish lattasi "Carona" mashina uchun
5000|4780065260095|Artish lattasi "Carona" pol uchun 100x75 cm
9000|4780024520109|Artish lattasi "Delfin" universal
5000|4780064060016|Artish lattasi "Euro House" pol uchun 100x75 cm
21000|6972572345671|Artish lattasi "Fresh" idish uchun 38x50 cm
4000|2450158003725|Artish lattasi "Mr. Clean" 3 dona
11000|httpwww.salixangroup.com|Artish lattasi "Niso"
11000|4780024520017|Artish lattasi "Niso" Delfin
12000|4780024521298|Artish lattasi "Niso" Delfin sariq
10000|4780024520567|Artish lattasi "Verita" 3 dona
13000|8699621485697|Dixlofos "Atoks" 200 ml
26000|4650056496652|Dixlofos "Eko"
20000|4600171530588|Dixlofos "Varan" suvarak va chumoliga qarshi 230 ml
52000|4640018995002|Dog‘ ketkazuvchi "Vanish"
40000|5903267109323|Dog‘ ketkazuvchi "Vanish" kiyim uchun 450 ml
10000|4660120112654|Gilam tozalagich vositasi
5000|4700041320032|Gubka "Dish Cloth"
3000|6923706658686|Idish gubkasi "Carona"
8000|4780065260057|Idish gubkasi "Carona" 5 dona
12000|4780065250058|Idish gubkasi "Carona" 5+2
10000|4780024520314|Idish gubkasi "Delfin" 5 dona
5000|4780159040077|Idish gubkasi "Garnet"
2000|8699971791677|Idish gubkasi "Parex Trend" rangli 10 dona
5000|4780114310047|Idish gubkasi "Silver Star"
1500|4780065250041|Idish gubkasi "Unversal" 10 dona
10000|4780137530422|Idish yuvish geli "Aroma"
22000|4780066430138|Idish yuvish geli "Billur" universal 1 kg
5500|4780066431098|Idish yuvish geli "Billur" universal 200 g
10000|4780066432521|Idish yuvish geli "Billur" universal 400 g
17000|4670013301140|Idish yuvish geli "Chirton" olma
18000|4780092980171|Idish yuvish geli "NBS" universal
8000|4780156540266|Idish yuvish geli "Soffi" limon 200 g
17000|4780063650188,4780063650201|Idish yuvish geli "Tozza"
12000|4780034220723|Idish yuvish vositasi "Aprel" olma 500 g
55000|8006530334822|Idish yuvish vositasi "Fairy" 900 ml + 450 ml
20000|4015400869504|Idish yuvish vositasi "Fairy" limon 500 ml
20000|8697713821170|Idish yuvish vositasi "Peros" limon 728 ml
10000|4620739975521|Machalka "Ideal" bantik
21000|4780083290623|Mebel tozalagich "NK"
3000|4750158003626|Metall qirg‘ich "Karona" zanglamas po‘lat
6000|4780138740042|Oqartirgich "Bavi" 60 g
15000|4780066431067|Oshxona vositasi "Billur" yog‘ va kirga qarshi 500 g
19000|4780083290302|Parda va jalyuzi tozalagich "NK"
15000|4780066432279|Pol yuvish vositasi "Billur" lavanda 1 kg
21000|4780066431180|Qozon tozalagich "Billur" 500 g
5000|2100000051021|Quvur tozalagich Krot "Alma Dom"
5000|4780066431234|Quvur tozalagich Krot "Billur" 50 g
13000|4780027840860|Tozalagich "Ecotab" 100 g
28000|8714100913338|Tozalash geli "Domestos" archa tozaligi
28000|8714100911839|Tozalash geli "Domestos" kristall tozalik
28000|8714100911891|Tozalash geli "Domestos" mevali tozalik
28000|4605922035299|Tozalash geli "Domestos" oqartiruvchi
8000|4780034220341|Tozalash vositasi "Aprel" limon
15000|9000101820454|Tozalash vositasi "Bref" okean
55000|4640018992612|Tozalash vositasi "Calgon" gel
35000|8000630720233|Tozalash vositasi "Cif" antinalyot
35000|8710908602733|Tozalash vositasi "Cif" antipyatna
27000|8712561454131|Tozalash vositasi "Cif" ilang-ilang 500 ml
28000|8717163044698|Tozalash vositasi "Cif" limon 500 ml
35000|8710447447369|Tozalash vositasi "Cif" oyna va ko‘zgu uchun
27000|8714100738801|Tozalash vositasi "Cif" ultra oq
35000|8714100775721|Tozalash vositasi "Cif" universal 500 ml
48000|8714100783801,8714100797525|Tozalash vositasi "Domestos" Atlantika tarovati
22000|4601726007593|Tozalash vositasi "Domestos" Atlantika tarovati 500 ml
34000|8714100707876|Tozalash vositasi "Domestos" dozatorli 1000 ml
34000|8717163094921|Tozalash vositasi "Domestos" limon tarovati 1000 ml
26000|4602984004584|Tozalash vositasi "Sanfor" ultra oq
34000|4602984003273|Tozalash vositasi "Sanfor" vanna uchun 750 g
30000|4602984004614|Tozalash vositasi "Sanfor" WC gel Special Black 750 g
34000|4602984011261|Tozalash vositasi "Sanfor" WC gel Super Power 750 g
34000|4602984002498|Tozalash vositasi "Sanfor" zangga qarshi
40000|5000204326222|Tozalash vositasi "Utyonok" antinalyot
38000|4620000435457|Tozalash vositasi "Utyonok" antipyatna 900 ml
27000|5000204326284|Tozalash vositasi "Utyonok" dengiz 500 ml
38000|5000204326161|Tozalash vositasi "Utyonok" dengiz 900 ml
38000|5000204326192|Tozalash vositasi "Utyonok" sitrusli
30000|9000101821192|Tualet bloki "Bref" Freshness
28000|8690572412053|Unitaz vositasi "Bref" aktiv 100 g
42000|5000204326130|Unitaz vositasi "Utyonok" ko‘rinadigan natija 900 ml
6000|4780090890151|Universal gel "Fo" 200 g
35000|6935483060132|Universal tozalagich "Presidents"
`],
  ['Havo xushbo‘ylagichi', `
15000|780035710438|Havo xushbo‘ylagich "Air Time" arab kechasi
15000|4780035710421|Havo xushbo‘ylagich "Air Time" landish 300 ml
45000|8410104156664|Havo xushbo‘ylagich "Air Wick" 70 kun 250 ml
42000|4640018996160,4640018996085,4640018996191|Havo xushbo‘ylagich "Air Wick" almashtiriladigan flakon
130000|6295120006092|Havo xushbo‘ylagich "Air Wick" atirgul 250 ml
145000|4640018995620|Havo xushbo‘ylagich "Air Wick" gulcha 30
45000|8410104155711|Havo xushbo‘ylagich "Air Wick" gullar 250 ml
130000|4640018996412|Havo xushbo‘ylagich "Air Wick" ipak va liliya 250 ml
145000|4640018995613|Havo xushbo‘ylagich "Air Wick" magniy ta’siri
45000|3059943009066|Havo xushbo‘ylagich "Air Wick" yozgi tong 250 ml
15000|4620029245624|Havo xushbo‘ylagich "By Provence" dengiz
15000|4607152940411|Havo xushbo‘ylagich "By Provence" tamaki hidiga qarshi 300 ml
15000|4620029245709|Havo xushbo‘ylagich "By Provence" tetiklantiruvchi
15000|4607152940398|Havo xushbo‘ylagich "By Provence" yomg‘irdan keyin 300 ml
15000|8684051104171,8684051104133,8684051104256|Havo xushbo‘ylagich "Doro"
45000|8682665341807|Havo xushbo‘ylagich "Loreva"
14000|4600171166473|Havo xushbo‘ylagich "Romantica" Ocean 300 ml
14000|4600171395750|Havo xushbo‘ylagich "Romantica" Tropic 300 ml
15000|6976766131088|Havo xushbo‘ylagich "Sanix" dolchin hidi
`],
  ['Shampun va balzamlar', `
16000|4780024921975|Balzam "Carbon" Special Bright 550 ml
65000|3600542427456|Balzam "Garnier Fructis" 700 g
28000|3600541981003|Balzam "Garnier Fructis" kokos balansi 200 ml
39000|3600542106979|Balzam "Garnier Fructis" O‘sish 387 ml
30000|3600541285699|Balzam "Garnier Fructis" SOS 200 ml
45000|3600542115988|Balzam "Garnier Fructis" SOS tiklash 387 ml
33000|5059018227300|Shampun "Avon Senses" 500 ml
36000|4605922008293|Shampun "Clear Vita Abe" kaktus ekstrakti 400 ml
36000|8717644165867|Shampun "Clear Vita Abe" Volume 400 ml
23000|8683130075319|Shampun "Clear"
35000|8683130075135|Shampun "Clear" asosiy parvarish
40000|8720633006553|Shampun "Clear" Ax
40000|4605922032472|Shampun "Clear" Derma Expert
36000|4605922008132|Shampun "Clear" ko‘k choy va sitrus 400 ml
35000|8683130075302|Shampun "Clear" soch to‘kilishiga qarshi
40000|8720633014244|Shampun "Clear" tarovat va hajm
40000|8714100890646|Shampun "Clear" ultra tarovat
35000|8683130075166|Shampun "Clear" yumshoq
35000|8683130032602|Shampun "Dove"
38000|8683130022269|Shampun "Dove" Aloe Vera
48000|3600524135157|Shampun "Elseve" Gialuron balans 72 soat 400 ml
33000|3600524196592|Shampun "Elseve" Gialuron to‘ldiruvchi 250 ml
48000|3600524196608|Shampun "Elseve" Gialuron to‘ldiruvchi 400 ml
48000|3600524289041|Shampun "Elseve" Kollagen hajm 400 ml
33000|3600523583331|Shampun "Elseve" orzudagi uzunlik 250 ml
48000|3600523586356|Shampun "Elseve" orzudagi uzunlik 400 ml
48000|3600523931453|Shampun "Elseve" rang eksperti 400 ml
48000|3600523968596|Shampun "Elseve" to‘liq tiklash 5 400 ml
33000|3600524155711|Shampun "Elseve" Ultra mustahkamlik 250 ml
48000|...01.03600524087760,3600524155698|Shampun "Elseve" Ultra mustahkamlik 400 ml
26000|8690506546823,8690506547844|Shampun "Fax"
26000|8690506348694|Shampun "Fax" Egg Protein 400 ml
30000|3600542623162|Shampun "Garnier Fructis" aloe gialuron kuchi
43000|3600542617611|Shampun "Garnier Fructis" aloe kuchi
30000|3600542142816|Shampun "Garnier Fructis" barqaror rang 200 ml
30000|3600542142823|Shampun "Garnier Fructis" barqaror rang 250 ml
43000|3600542142809|Shampun "Garnier Fructis" barqaror rang 400 ml
30000|3600541970670|Shampun "Garnier Fructis" bodring tarovati 250 ml
30000|3600542153805|Shampun "Garnier Fructis" kokos balansi 250 ml
43000|3600541980983|Shampun "Garnier Fructis" kokos balansi 400 ml
38000|3600540380821|Shampun "Garnier Fructis" kuch va yaltiroqlik 2in1 400 ml
38000|3600542649872|Shampun "Garnier Fructis" laminatsiya va yaltiroqlik
39000|3600542549127|Shampun "Garnier Fructis" O‘sish 10in1 400 ml
30000|3600541775848|Shampun "Garnier Fructis" O‘sish 250 ml
43000|3600541775855|Shampun "Garnier Fructis" O‘sish 400 ml
30000|3600541285811|Shampun "Garnier Fructis" SOS 250 ml
38000|3600541285774|Shampun "Garnier Fructis" SOS 400 ml
65000|3600542427449|Shampun "Garnier Fructis" tiklash 700 ml
30000|5601059062534|Shampun "Head & Shoulders" 2in1 Classic Clean 200 ml
30000|5000174028447|Shampun "Head & Shoulders" 2in1 mentol 200 ml
42000|8700216351379|Shampun "Head & Shoulders" asosiy parvarish
42000|8700216587099|Shampun "Head & Shoulders" kompleks parvarish
40000|8700216351546|Shampun "Head & Shoulders" mentol 360 ml
40000|20245398|Shampun "Head & Shoulders" okean quvvati
40000|8700216587181|Shampun "Head & Shoulders" oziqlantiruvchi 360 ml
40000|8006530171144|Shampun "Head & Shoulders" qalin va kuchli 360 ml
30000|5000174194289|Shampun "Head & Shoulders" sitrus tarovati 200 ml
42000|8700216586771|Shampun "Head & Shoulders" sitrus tarovati 360 ml
70000|8801046886120|Shampun "Kerasys" Anti-Dandruff 680 ml
70000|8801046886113|Shampun "Kerasys" Damage Care 680 ml
63000|8801046877388|Shampun "Kerasys" Deep Cleansing 550 ml
72000|8801046439371|Shampun "Kerasys" Intensive Repair 600 ml
65000|8801046992708|Shampun "Kerasys" Lovely & Romantic 600 ml
65000|8801046428542,8801046460207|Shampun "Kerasys" Man Menthol 400 ml
75000|8801046870990|Shampun "Kerasys" Oriental Premium 600 ml
65000|8801046992722|Shampun "Kerasys" Pure & Charming 600 ml
63000|8801046877395|Shampun "Kerasys" Scalp Care 550 ml
17000|4780095370627|Shampun "Magic"
35000|6942644333851|Shampun "Meidu" jenshen (Xitoy)
30000|4780026390403|Shampun "New York" 1800 ml
17000|4780095370481,4780095370610|Shampun "Nur Hayot" Line
41000|8006540944660|Shampun "Old Spice" Bearglove 400 ml
42000|8700216232746|Shampun "Old Spice" Rockstar 3in1 400 ml
41000|8006540842454|Shampun "Old Spice" Wolfthorn 400 ml
20000|8718951694538|Shampun "Palmolive" barcha soch turlari uchun
37000|5000174651249|Shampun "Pantene Pro-V" qalin va kuchli 400 ml
36000|5011321857018,8700216084468|Shampun "Pantene" intensiv tiklash 400 ml
38000|8700216939317|Shampun "Pantene" namlik zaryadi 400 ml
38000|5000174211900|Shampun "Pantene" rang yorqinligi 400 ml
38000|4084500146679|Shampun "Pantene" soch to‘kilishidan himoya 400 ml
25000|3800010520447|Shampun "Prestige" Blond
25000|3800010520485|Shampun "Prestige" Dark Brilliance
25000|3800010520478|Shampun "Prestige" Passion
25000|3800010520461|Shampun "Prestige" Red
17000|4780095370771|Shampun "Prestige" romashka 1000+10 ml
50000|4780010140922|Shampun "Repair" Garlic
54000|8904023009632|Shampun "Trichup" qazg‘oqqa qarshi
54000|8904023009571|Shampun "Trichup" qora sedana
32000|8904023008529|Shampun "Trichup" soch to‘kilishiga qarshi
54000|8904023008963|Shampun "Trichup" soch to‘kilishiga qarshi (katta)
32000|8904023008673|Shampun "Trichup" sog‘lom, uzun va kuchli
9000|4780024921968|Soch balzami "Carbon" Special 250 ml
35000|8904023013127|Soch niqobi "Garnier" O‘sish 10in1 400 ml
`],
  ['Sovun va dush geli', `
26000|8683130029459|Antiseptik gel "Cif"
30000|4005808166022|Dush geli "Nivea Men" karambola 250 ml
38000|4005900515124|Dush geli "Nivea Men" Ultra 250 ml
111000|8006540818824|Dush geli "Old Spice" Captain 1 L
110000|8006540818862|Dush geli "Old Spice" Whitewater 1 L
111000|8700216452588|Dush geli "Old Spice" Wolfthorn 1 L
28000|4607099642881|Dush geli "Tune" Hibiscus namlovchi
28000|4602984031573|Dush geli "Tune" Magnoliya namlovchi
35000|4600999056062|Dush geli "Ya Samaya" atirli
8000|34780034221225|Krem-sovun "Aprel" mango
20000|6977689202534,6977689202565,6977689202558,6977689202589|Sovun "Better" yuraksimon koreys
20000|6931965603873,6976082191780|Sovun "Better" yuraksimon xaltachali
8000|4780066431739|Sovun "Billur" 4 dona 520 g
16000|11111611641,11111010734|Sovun "Dove" assorti
16000|11111610156|Sovun "Dove" assorti 106 g
12000|8712561306577|Sovun "Dove" Coconut Milk 135 g
12000|8717163607268|Sovun "Dove" Soft Peeling 100 g
15000|7506306230507|Sovun "Dove" Vanilla 135 g
28000|8690506521912|Sovun "Duru" 4 dona 120 g
28000|8690506507077|Sovun "Duru" glitserinli 4x110 g
32000|8690506393670|Sovun "Duru" lavanda 700 g
32000|8690506522001|Sovun "Duru" limon
32000|8690506517977|Sovun "Duru" Ocean Fresh
40000|8690506494605|Sovun "Duru" okean shabadasi 600 g
12000|4780014702720|Sovun "Fox" Juice Apple 5x50 g
15000|4780014703703|Sovun "Fox" olma 270 g
15000|4780014703710|Sovun "Fox" qulupnay 270 g
12000|4780014702768|Sovun "Fox" Sunny Peach 5x50 g
18000|4780129380288|Sovun "Jardin" Bleu
8000|4780129380165|Sovun "Jasmine Care" anor
8000|4780129380172|Sovun "Jasmine Care" atirgul
8000|4780129380158|Sovun "Jasmine Care" shaftoli
10000|4780023584348|Sovun "Olivia" laym-mentol
10000|4780023584300|Sovun "Olivia" maymunjon muss
10000|4780023584379|Sovun "Olivia" olcha smuzi
10000|4780023580838|Sovun "Olivia" orxideya 150 g
10000|4780023584386|Sovun "Olivia" qulupnay jem
10000|4780023584362|Sovun "Olivia" shirin tarvuz
8000|8693495051125,8693495051163,8693495051149,8693495051101|Sovun "Palmolive" 90 g
13000|8718951693777|Sovun "Palmolive" aroma massaj
13000|8693495052801|Sovun "Palmolive" sitrus 150 g
15000|8693495052764|Sovun "Palmolive" zaytun 150 g
8000|4703721033017|Sovun "Prada" Milano
8000|4780014703000|Sovun "Royal" Lover
5000|36|Sovun kir uchun (xo‘jalik)
12000|4780034220563|Suyuq sovun "Aprel" iris 500 ml
10000|4780023589053|Suyuq sovun "Olivia" atirgul
10000|4780023589084|Suyuq sovun "Olivia" Vintage
20000|4015600716004|Suyuq sovun "Safeguard" aloe 225 ml
12000|4780156540099|Suyuq sovun "Soffi" 1000 g
`],
  ['Tish pastasi va cho‘tkalar', `
8000|6261670803788|Tish cho‘tkasi "Chistaya Liniya"
6000|4780072940010|Tish cho‘tkasi "Coldent"
5000|4780072940737|Tish cho‘tkasi "Coldent" koreys
18000|4606144006487|Tish cho‘tkasi "Colgate" 5+
12000|4606144002618|Tish cho‘tkasi "Colgate" bolalar uchun 2+
23000|8718951508897|Tish cho‘tkasi "Colgate" Extra Density
10000|8850006330449|Tish cho‘tkasi "Colgate" Premier oqartirish 1 dona
8000|8590232000050|Tish cho‘tkasi "Colgate" Professional 1 dona
15000|8718951149922|Tish cho‘tkasi "Colgate" Zig Zag ko‘mirli 1 dona
10000|2100000050611|Tish cho‘tkasi "Unversal"
5000|4780072940744|Tish cho‘tkasi "Uzbeco" DA 7
7000|6936805452512|Tish kovlagich
24000|8801046846087|Tish pastasi "2080" Dental Clinic 120 g
25000|8801046898338|Tish pastasi "2080" Dental Pro Clinic 125 g
25000|8801046898260|Tish pastasi "2080" Dental Pro Mild 125 g
18000|6920354840661|Tish pastasi "Colgate"
18000|6920354839979|Tish pastasi "Colgate" 1+1
18000|4606144005374|Tish pastasi "Colgate" bolalar uchun qulupnay 50 ml
50000|8718951352704|Tish pastasi "Colgate" Charcoal Clean
32000|6920354838033,6920354838057|Tish pastasi "Colgate" Max Fresh
23000|6920354837746|Tish pastasi "Colgate" Max White
25000|8718951727397|Tish pastasi "Colgate" shifobaxsh o‘tlar 146 g
36000|8718951738409|Tish pastasi "Colgate" Total 1+1
32000|6920354816871|Tish pastasi "Colgate" toza yalpiz 75 ml
16000|8718951770003|Tish pastasi "Colgate" uch ta’sirli 125 ml
10000|7891024128954|Tish pastasi "Colgate" uch ta’sirli 50 ml
16000|6920354824326|Tish pastasi "Colgate" uch ta’sirli ekstra oqartirish 100 ml
18000|4603014038678|Tish pastasi "Splat" milk himoyasi
18000|4603014038661|Tish pastasi "Splat" mustahkamlovchi oqartirish
26000|4603014022240|Tish pastasi "Splat" shifobaxsh o‘tlar
`],
  ['Dezodorantlar', `
25000|5059018015914|Dezodorant "Avon On Duty" Individual Blue 50 ml
25000|8714100804919|Dezodorant "Axe" charm va pechenye
25000|8717644277539|Dezodorant "Axe" Dark Temptation
25000|8690506556426|Dezodorant "Blade"
28000|4600104035418|Dezodorant "Deonica Men" antibakterial 200 ml
28000|4600104037450|Dezodorant "Deonica Men" faol himoya 200 ml
28000|4600104033391|Dezodorant "Deonica Men" ko‘rinmas 200 ml
28000|4600104030079|Dezodorant "Deonica Men" tabiiy himoya 200 ml
25000|4600104029837|Dezodorant "Deonica" gipoallergen 200 ml
28000|4600104033704|Dezodorant "Deonica" ipak nafisligi 200 ml
28000|4600104032264|Dezodorant "Deonica" pudra yengilligi 200 ml
28000|4600104029813|Dezodorant "Deonica" tabiiy himoya 200 ml
28000|4600104035432|Dezodorant "Deonica" vitaminlar quvvati 200 ml
42000|3600542385077|Dezodorant "Garnier Men" magniy ta’siri 150 ml
42000|3600540889379|Dezodorant "Garnier Mineral Men" ekstrim 150 ml
42000|3600541181830|Dezodorant "Garnier Mineral Men" ko‘rinmas himoya 150 ml
35000|3600541991941|Dezodorant "Garnier Mineral" antibakterial 150 ml
35000|3600541739963|Dezodorant "Garnier Mineral" faol nazorat termohimoya 150 ml
35000|3600542085786|Dezodorant "Garnier Mineral" himoya 6 150 ml
35000|3600541256408|Dezodorant "Garnier Mineral" ko‘rinmas (qora, oq, rangli) ayollar uchun 150 ml
35000|3600542475075|Dezodorant "Garnier Mineral" Magnesium 150 ml
35000|3600542342612|Dezodorant "Garnier Mineral" qora-oq aloe 150 ml
35000|3600542216609,3600540794390|Dezodorant "Garnier" ayollar uchun faol nazorat 150 ml
40000|8001841587684|Dezodorant "Gillette" Aloe
40000|7702018978120|Dezodorant "Gillette" Cool Wave
40000|4015600810849|Dezodorant "Gillette" Power Rush
40000|7702018271788|Dezodorant "Gillette" Sport Triumph
30000|4005900088031|Dezodorant "Nivea" Antibacterial
30000|42240563|Dezodorant "Nivea" Black & White
33000|4005808828838,8999777016784|Dezodorant "Nivea" Cool Kick
30000|42349822|Dezodorant "Nivea" Dark Wood
33000|4005900517982|Dezodorant "Nivea" Deep
30000|4005900700766|Dezodorant "Nivea" Espresso
30000|8999777009281|Dezodorant "Nivea" Extra Bright
30000|4005900088062|Dezodorant "Nivea" Fresh Active
35000|4005800306945|Dezodorant "Nivea" gel
30000|8999777014209|Dezodorant "Nivea" Hijab Active
32000|4605698000491|Dezodorant "Nivea" jannat kokosi 150 ml
32000|4605698000156,4005900035622|Dezodorant "Nivea" ko‘rinmas 150 ml
32000|4605698000576|Dezodorant "Nivea" ko‘rinmas Pure 150 ml
32000|4605698000231|Dezodorant "Nivea" marvarid go‘zalligi 150 ml
30000|42299929|Dezodorant "Nivea" Pearl & Beauty
34000|8700216605809|Dezodorant "Old Spice" Bearglove 150 ml
33000|21446883|Dezodorant "Old Spice" Bearglove stik 50 ml
38000|8700216605908|Dezodorant "Old Spice" Captain 150 ml
33000|8001090999191|Dezodorant "Old Spice" Captain 50 ml
33000|8700216607339|Dezodorant "Old Spice" Epic Legend 50 ml
33000|21451669|Dezodorant "Old Spice" Legend stik
42000|8006540377208|Dezodorant "Old Spice" Tigerclaw
34000|8700216605878|Dezodorant "Old Spice" Whitewater 150 ml
33000|8001090999030|Dezodorant "Old Spice" Whitewater 70 ml
33000|4084500490581|Dezodorant "Old Spice" Whitewater stik 50 ml
38000|8700216605830|Dezodorant "Old Spice" Wolfthorn 150 ml
32000|4084500019195|Dezodorant "Old Spice" Wolfthorn 50 ml
33000|21456306|Dezodorant "Old Spice" Wolfthorn stik 50 ml
26000|4605922007425|Dezodorant "Rexona Men" antibakterial 150 ml
25000|46197504|Dezodorant "Rexona Men" chempionlar 50 ml
25000|46249234|Dezodorant "Rexona Men" ekstremal himoya 50 ml
30000|87340686|Dezodorant "Rexona Men" Invisible 50 ml
26000|4605922007395|Dezodorant "Rexona Men" paxta yengilligi
25000|46274922|Dezodorant "Rexona Men" paxta yengilligi 40 ml
26000|4605922006770|Dezodorant "Rexona Men" qora va oq kiyim uchun 200 ml
25000|46274915|Dezodorant "Rexona Men" qora va oq kiyim uchun 50 ml
26000|4605922006763|Dezodorant "Rexona Men" shaffof muz
35000|8714100019801|Dezodorant "Rexona Men" Xtra Cool 200 ml
25000|30056640|Dezodorant "Rexona Women" bambuk va aloe 40 ml
25000|96003435|Dezodorant "Rexona Women" dush tarovati 40 ml
25000|54024502|Dezodorant "Rexona Women" paxta yengilligi 40 ml
25000|8710908760044|Dezodorant "Rexona" 48 soat
28000|8683130078914|Dezodorant "Rexona" 72 soat
28000|96116715|Dezodorant "Rexona" Cotton Dry
25000|8683130019405|Dezodorant "Rexona" Natural
25000|8690637886508|Dezodorant "Rexona" quruq ishonch 150 ml
18000|4607152941531|Dezodorant "Sportstar" Outpace 175 ml
`],
  ['Ayollar gigiyenasi', `
32000|4600999032080|Intim gigiyena geli "Ya Samaya" komfort va namlash
32000|4600999020728|Intim gigiyena geli "Ya Samaya" kundalik parvarish
32000|4650001689122|Intim gigiyena geli "Ya Samaya" sezgir teri uchun
32000|4600999060427|Intim gigiyena geli "Ya Samaya" tarovat va yengillik
10000|4780102023584|Prokladka "Always" kundalik
25000|5900516306113|Prokladka "Bella" 8 dona
24000|5900516302405|Prokladka "Bella" For Teens Ultra Energy 10 dona
24000|5900516302375|Prokladka "Bella" For Teens Ultra Relax Deo 10 dona
24000|5900516302344|Prokladka "Bella" For Teens Ultra Sensitive 10 dona
10000|5900516312091|Prokladka "Bella" Herbs Panty Tilia 20 dona
21000|5900516312107|Prokladka "Bella" Herbs Panty Tilia 60 dona
10000|5900516312114|Prokladka "Bella" Herbs Panty Verbena 20 dona
24000|5900516305956|Prokladka "Bella" Perfecta Ultra Blue 8 dona
28000|5900516305918|Prokladka "Bella" Perfecta Ultra Rose Deo Fresh 10 dona
13000|4780028201639|Prokladka "Dielux" 3D
41000|8001090170354|Prokladka "Discreet" Deo Water Lily 60 dona
45000|8001090162076|Prokladka "Discreet" Normal 0% Perfume 60 dona
12000|4780102023300|Prokladka "FreeStyle"
9000|4780102023454|Prokladka "FreeStyle" 8 dona
10000|4780102021870|Prokladka "FreeStyle" Atirgul Sensitive 10 dona
10000|4780102023522|Prokladka "Gulli"
20000|5029053591797,5029053585024|Prokladka "Kotex"
22000|5029053590981|Prokladka "Kotex" Bio Care ekstra yupqa 20 dona
25000|5029053590868|Prokladka "Kotex" Bio Care Normal 8 dona
25000|5029053575360|Prokladka "Kotex" gipoallergen tungi 6 dona
23000|5029053591476|Prokladka "Kotex" Maxi Protect Super+ 9 dona
25000|5029053575322|Prokladka "Kotex" nafas oluvchi paxta
35000|5029053548050|Prokladka "Kotex" Normal 56 dona
35000|5029053548098|Prokladka "Kotex" Normal Deo 56 dona
15000|5029053548241|Prokladka "Kotex" Normal Deo kundalik 20 dona
28000|5029053542621|Prokladka "Kotex" Normal Ultra Dry 10 dona
24000|5029053542669|Prokladka "Kotex" Normal Ultra Soft 10 dona
24000|5029053542683|Prokladka "Kotex" Super 8 dona
24000|5029053542645|Prokladka "Kotex" Super Ultra 8 dona
25000|5029053592251|Prokladka "Kotex" tungi 5 dona
24000|5029053540108|Prokladka "Kotex" Ultra Dry & Soft Night 7 dona
25000|5029053585017|Prokladka "Kotex" Young
16000|4780028202070,4780028202087|Prokladka "Monno" 10 dona
8000|4780102022853|Prokladka "Onajon" Classic 10 dona
14000|4833009780255|Prokladka "Sen Comfort" Ultra
26000|5900516320331|Tampon "Bella" Super Premium Comfort 8 dona
45000|5029053534565|Tampon "Kotex" Normal 16 dona
29000|5029053534534|Tampon "Kotex" Normal 8 dona
45000|5029053534572|Tampon "Kotex" Super 16 dona
`],
  ['Soch bo‘yog‘i va parvarishi', `
250000|6951523600120|Fen "JRM Styler" HD012
21000|4820197009282|Soch bo‘yog‘i "Acme Color" maxagon
21000|4820197009190|Soch bo‘yog‘i "Acme Color" och rusiy
21000|4820197008896|Soch bo‘yog‘i "Acme Color" to‘q rusiy
18000|4780023323640|Soch bo‘yog‘i "Eclair" 5.7
18000|4780023323473|Soch bo‘yog‘i "Eclair" 6.0
18000|4780023323688|Soch bo‘yog‘i "Eclair" 6.73
18000|4780023323671|Soch bo‘yog‘i "Eclair" 7.07
18000|4780023323664|Soch bo‘yog‘i "Eclair" 7.7
20000|4780071150021|Soch bo‘yog‘i "Eleonce" 6.61
20000|4780071150335|Soch bo‘yog‘i "Eleonce" 6.76
20000|4780071150076|Soch bo‘yog‘i "Eleonce" 7.71
20000|4780071150342|Soch bo‘yog‘i "Eleonce" 8.00
32000|3600540168344|Soch bo‘yog‘i "Garnier Color Naturals" 1 qora
32000|3600540168641|Soch bo‘yog‘i "Garnier Color Naturals" 111 platina blond
32000|3600541678781|Soch bo‘yog‘i "Garnier Color Naturals" 3.23 to‘q shokolad
32000|3600542033527|Soch bo‘yog‘i "Garnier Color Naturals" 4 kashtan
32000|3600542033534|Soch bo‘yog‘i "Garnier Color Naturals" 5 1/2 mokko
29000|3600542033541|Soch bo‘yog‘i "Garnier Color Naturals" 5 och kashtan
32000|3600542336079|Soch bo‘yog‘i "Garnier Color Naturals" 5.12 muzli och shaten
32000|3600540999016|Soch bo‘yog‘i "Garnier Color Naturals" 5.15 achchiq espresso
32000|3600541678774|Soch bo‘yog‘i "Garnier Color Naturals" 5.23 pushti daraxt
32000|3600541111189|Soch bo‘yog‘i "Garnier Color Naturals" 5.25 issiq shokolad
32000|3600540168382|Soch bo‘yog‘i "Garnier Color Naturals" 6 o‘rmon yong‘og‘i
32000|3600540168481|Soch bo‘yog‘i "Garnier Color Naturals" 6.25 shokolad
32000|3600540181510|Soch bo‘yog‘i "Garnier Color Naturals" 6.34 karamel
32000|3600540168443|Soch bo‘yog‘i "Garnier Color Naturals" 7.1 olxa
32000|3600541914902|Soch bo‘yog‘i "Garnier Color Naturals" 7.132 rusiy
29000|3600540168450|Soch bo‘yog‘i "Garnier Color Naturals" 8.1 qumli qirg‘oq
35000|3600541135659|Soch bo‘yog‘i "Garnier Color Sensation" 5.62
32000|3600540335630|Soch bo‘yog‘i "Garnier"
32000|3600542214797|Soch bo‘yog‘i "Garnier" 3.61 suvli maymunjon
32000|3600542600095|Soch bo‘yog‘i "Garnier" 5.34
32000|3600540168399|Soch bo‘yog‘i "Garnier" 7 kapuchino
25000|4015100811216|Soch bo‘yog‘i "Palette" 5.0
25000|4015100203677|Soch bo‘yog‘i "Palette" 7-2 sovuq rusiy
25000|4015100811179|Soch bo‘yog‘i "Palette" 8-1
24000|4015100185089|Soch bo‘yog‘i "Palette" C1 ko‘kish qora
25000|4015100185072|Soch bo‘yog‘i "Palette" C6 sovuq o‘rta rusiy
24000|4015100185096|Soch bo‘yog‘i "Palette" G3 oltin tryufel
25000|4015100809930|Soch bo‘yog‘i "Palette" kulrang to‘q rusiy
24000|4015100185232|Soch bo‘yog‘i "Palette" N1 qora
25000|4015100185140|Soch bo‘yog‘i "Palette" N3 kashtan
25000|4015100185164|Soch bo‘yog‘i "Palette" N5 to‘q rusiy
25000|4015100185225|Soch bo‘yog‘i "Palette" N6 o‘rta rusiy
24000|4015100185188|Soch bo‘yog‘i "Palette" N7 rusiy
24000|4015100185157|Soch bo‘yog‘i "Palette" qizil anor
24000|4015100185119|Soch bo‘yog‘i "Palette" R2 qizil daraxt
24000|4015100185126|Soch bo‘yog‘i "Palette" R4 kashtan
24000|4015100185133|Soch bo‘yog‘i "Palette" RFE3 baqlajon
25000|4015100185195|Soch bo‘yog‘i "Palette" W2 to‘q shokolad
24000|4015100185201|Soch bo‘yog‘i "Palette" WN3 oltin kofe
22000|4650092450687|Soch bo‘yog‘i "Studio" krem-bo‘yoq
5000|8904023007157|Soch bo‘yog‘i "Trichup" Black
6000|8904023007164|Soch bo‘yog‘i "Trichup" Brown
60000|2100000052615|Soch dazmoli "FBT" NO-838
290000|6921882000367|Soch dazmoli "MAC Styler" MC-2021
110000|8435411536374|Soch dazmoli Plancha Alisadora BN3637
250000|6921888221810|Soch gofre "MAC Styler" MC-2016C
25000|4620029240186|Soch loki "Hairspray" Hydro Complex 265 ml
25000|4620029240162|Soch loki "Hairspray" Multi Vitamins 265 ml
28000|4600104010705|Soch loki "Prelest" kuchli fiksatsiya 160 ml
85000|4605966014007|Soch loki "Syoss" Max Hold 400 ml
120000|6986571670085|Soch olish mashinkasi "BaByverse" VS-7008
120000|6986571670245|Soch olish mashinkasi "BaByverse" VS-7024
250000|6955549318663|Soch olish mashinkasi "Kemei" KM-1866
30000|2100000052714,2100000052721|Taroq "Bohua" Salon
5000|2100000052769|Taroq "Magic Comb" nachyos
5000|2100000052776|Taroq "Magic Comb" nachyos sariq
30000|2099877965015|Taroq "Rainbow"
20000|2100000052738|Taroq "Seung Lee Brush"
25000|2044881872620|Taroq "Seung Lee Brush" bolalar uchun
15000|2100000050642|Taroq "Unversal" massajli
`],
  ['Yuz va tana parvarishi', `
15000|4780094510413|"Blanc Bleu" Duchess
23000|5907582908876|Depilyatsiya "Belle Jardin" aloe 100 ml
23000|5907582908890|Depilyatsiya "Belle Jardin" gialuron 100 ml
25000|6971072790134|Depilyatsiya "Dely" aloe vera
20000|6971072790837|Depilyatsiya "Dely" issiq mum (hot wax) 200 g
15000|6970437140027|Depilyatsiya "Dely" poloska pushti
15000|6970437140041|Depilyatsiya "Dely" poloska sariq
60000|2100000053155|Depilyatsiya "Dely" qozoncha
25000|8021515001728|Depilyatsiya "RICA" aloe vera 100 ml
25000|8021515001223|Depilyatsiya "RICA" azulen 100 ml
35000|2100000053179|Depilyatsiya "Wax Warmer" qozoncha
28000|5901964016302|Depilyatsiya kremi "Eveline" 9in1 125 ml
8000|6971072790042|Depilyatsiya mumi "Eveline" 100 g
25000|4780034411084|Depilyatsiya shugaring aloe 150 g
15000|2100000053162|Depilyatsiya shugaring tayoqcha 100 dona
38000|4600936252878|Krem "Alisa" qulupnayli muzqaymoq 350 g
100000|8809180015772|Krem "B.B" Bergamo Magic
80000|8809435400667|Krem "B.B" Snail
18000|8901248333061|Krem "Boro Plus" hidsiz 25 ml
60000|6970183711199|Krem "Emelie" Comfort Lift
80000|6951196265183|Krem "Emelie" Foundation
60000|3600542456661|Krem "Garnier" aloe
70000|3600542570596|Krem "Garnier" vitamin C
30000|42163190|Krem "Nivea" namlovchi 75 ml
100000|8809605870962|Krem "Premium Peptide Line" 8 Peptide
60000|8809195819174|Krem "Whitening" Prorance
58000|4605319011417|Quyoshdan himoya kremi "Beauty Sun" SPF 100 75 ml
60000|6974107610919|Tana spreyi "Vinecya’s Secret" Fruit Crush
60000|6974107612234|Tana spreyi "Vinecya’s Secret" Love Spell
60000|6974107612203|Tana spreyi "Vinecya’s Secret" New York
60000|6974107605663|Tana spreyi "Vinecya’s Secret" Pure Seduction
55000|8806194005157|Yuvinish ko‘pigi "Clean Dew" Acerola 180 ml
55000|8806358531218|Yuvinish ko‘pigi "Clean Dew" Lemon 180 ml
55000|8806194005133|Yuvinish ko‘pigi "Clean Dew" Red Grapefruit 180 ml
12000|6971764155944|Yuz niqobi "Dr. Rashel" Aloe Vera
15000|6971764159263|Yuz niqobi "Dr. Rashel" Bio Collagen
12000|6971764155951|Yuz niqobi "Dr. Rashel" Gold Collagen
12000|6971764155968|Yuz niqobi "Dr. Rashel" Hyaluronic Acid
15000|6971764159676|Yuz niqobi "Dr. Rashel" Niacinamide
12000|6971764155937|Yuz niqobi "Dr. Rashel" Whitening Fade Spots
32000|3600523823079|Yuz niqobi "L’Oreal" Gialuron ekspert 30 ml
10000|8800350600095|Yuz niqobi "Neo Nea" Hyaluronic Complex
10000|8800350600071|Yuz niqobi "Neo Nea" PDRN Regenerating
10000|8800350600118|Yuz niqobi "Neo Nea" Peptide Retinol
10000|8800350600149|Yuz niqobi "Neo Nea" Rice Extract
10000|8800350600132|Yuz niqobi "Neo Nea" Snail Essence
10000|8800350600088|Yuz niqobi "Neo Nea" Vitamin C
35000|6291107220185|Yuz niqobi-plyonka "Himalaya" limonli
37000|8901138831059|Yuz yuvish vositasi "Himalaya" Lemon
`],
  ['Kosmetika', `
25000|2100000052691|Kiprik "Sanishi" T50 Mix
28000|4690302779948|Kiprik tushi "Faberlic" Glam Team
50000|4710945589039|Kiprik tushi "Ffleur" M560
3000|2100000053193|Kosmetik qalam "Anna Roze" kontur
7000|2100000053186|Kosmetik qalam "Feleur" qora
5000|6972533697801|Kosmetik qalam "KIKO"
3000|4620746517882,4620746517820,4620746550858,4620746551008,4620746550919,4620746550667,4620746507951,4620746550834|Kosmetik qalam "Miss Tais" Mix
3000|6972533960417|Kosmetik qalam "Morgan Girl" ko‘z uchun
30000|6972038416068|Ko‘z podvodkasi "Browliner" 2in1
30000|6933495864229|Ko‘z soyasi "Anylady" 8208
20000|6956245615650|Ko‘z soyasi "Dely"
50000|3348901720328|Ko‘z soyasi "Dior" Glow Face Palette
30000|6972285321870|Ko‘z soyasi "Matte" 02
30000|6972422808431|Ko‘z soyasi "Matte" MY1238
20000|8025272604031|Lab bo‘yog‘i "KIKO" 17
20000|8025272604178|Lab bo‘yog‘i "KIKO" 31
20000|8025272604215|Lab bo‘yog‘i "KIKO" 35
20000|8059385005027|Lab bo‘yog‘i "KIKO" 43
20000|8026544898530|Lab bo‘yog‘i "KIKO" B9
5000|6902025122917|Lab bo‘yog‘i "Lip Stick" mevali
20000|6971204782884|Lab bo‘yog‘i "Romantic Bird" RB288L
15000|16975948980015|Lab bo‘yog‘i "Romantic Matte"
15000|2100000052707|Lab bo‘yog‘i "Romantic Tale"
30000|6928119801056|Makiyaj bazasi "TUZ"
10000|2100000052752,2100000052745|Makiyaj sponji "Anguoer"
20000|6971453264636|Pinset "Jane Iredale" J-1463
20000|6971453265794|Pinset "Jane Iredale" J-1579
100000|6976045070114|Pudra "Cushion" Drawshe
60000|8806185765015|Pudra "Cushion" Magic Cushion Moisture SPF 50+
60000|6952465721157|Pudra "Easy Peach" Chrisseven
40000|6914902339615|Pudra "Emelie" Paris Girls
110000|4712826232898|Pudra "Fleur" TK12N1
110000|4712826232928|Pudra "Fleur" TK12N2
150000|8809298739874|Pudra "Lillykay" Q10
39000|4600936184070|Pudra "Tik Tak" aloe vera
20000|6971453263745,6971453264629|Tirnoq egovi "Jane Iredale"
5000|4780016390024|Tirnoq lokini ketkazuvchi "Gostomel"
50000|5903416017752|Tonal krem "Eweline" Wonder Match
`],
  ['Atirlar', `
150000|4690302796723|Atir "Faberlic" Alatan
100000|4690302785123|Atir "Faberlic" Aromania
60000|4690302788094|Atir "Faberlic" Trendy
300000|6291103660466|Atir "For Man" Epic Adventure 100 ml
300000|6291108521847|Atir "For Man" Epic Adventure Bleu 100 ml
110000|2100000052608|Atir "For Men" Pheromone 50 ml
400000|8681982212289|Atir "Good Girl Gone Bad" MW-5502
5000|2100000051656|Atir "Lola Flowers"
10000|2100000051663|Atir "Lola Flowers" katta
250000|6296900000996|Atir "Loui Martin" Chance de Fleur
210000|6294848548952|Atir "Loui Martin" Falora Garden 100 ml
220000|6290418965440|Atir "Loui Martin" Marc London
215000|6297485951253|Atir "Loui Martin" Megamore 100 ml
230000|2100000050772|Atir "Oriflame" Eclat
120000|6231638921731|Atir "Toomford" 100 ml
240000|6291106486414|Atir "Toomford" EAU DE PARFUM 100 ml
210000|6291106486919|Atir 020 Free Deo Spray Inside 100 ml
100000|8405876555814|Atir Chupa Chups
250000|6291106481563|Atir Dear Cherry 100 ml
250000|6291106480788|Atir Excite 100 ml
230000|6423080728864|Atir Floral Narcose 100 ml
280000|6295199790946|Atir Hayaati 100 ml
250000|6295199790953|Atir Hayaati Women 100 ml
210000|6290361918876|Atir JB Loves Fragrances 100 ml
210000|6291106480184|Atir Magie Noire 100 ml
220000|6290360412528|Atir Marouf
280000|6290360375953|Atir Nectar of Ecstasy
400000|6290360370217|Atir Roses d’Emotion
220000|6291106486315|Atir Suave 100 ml
250000|6291108326503|Atir Ur Way
280000|3296584201873|Atir Veritas
`],
  ['Soqol olish vositalari', `
4000|4601236000718|Lezviya "Rapira"
3000|4601236000701|Lezviya "Rapira" 10 dona
40000|4650056499271|Soqol ko‘pigi "Deonica" Men faol himoya
40000|4600104035616|Soqol ko‘pigi "Deonica" namlovchi
40000|4600104035609|Soqol ko‘pigi "Deonica" sovituvchi
40000|4600104035623|Soqol ko‘pigi "Deonica" tinchlantiruvchi
35000|8690506395995|Soqoldan keyingi loson "Arko" Cologne Comfort 250 ml
25000|8690506347659|Soqoldan keyingi loson "Arko" Cologne Fresh 250 ml
25000|8690506396015|Soqoldan keyingi loson "Arko" Cologne Power 250 ml
5000|3086126718798|Ustara "Big" Metal 1 dona
5000|6952337300268|Ustara "Derby"
5000|8690885224213|Ustara "Derby" Samurai 3 1 dona
8000|8801038514895|Ustara "Dorco" TG-2 Plus 5 dona
6000|6937754086384|Ustara "Econom"
10000|3014260282707|Ustara "Gillette" 1 dona
10000|8006540745465,7702018490622|Ustara "Gillette" Blue 3
7000|6972950813006|Ustara "Komfort"
8000|6924565922000|Ustara "Max" 3 Pro
7000|6937754002803|Ustara "Medium 31"
5000|6972518493688|Ustara "Wetell 3"
`],
  ['Uy-ro‘zg‘or buyumlari', `
25000|4680018170122|"Volshebnaya duxovka" 500 ml
15000|2100000052967|Abadok (rim) chiroqli
10000|2100000052950|Abadok (rim) chiroqsiz
10000|2100000052660|Axlat paketi
12000|2100000052677|Axlat paketi 90x110 7 dona
10000|4650186111333,4650186111296|Batareyka "Alkalin" 2 dona
1500|6971337240114|Batareyka "Pobeda" katta
1500|12,6971337240121|Batareyka "Pobeda" kichkina
1500|6971337240077|Batareyka "Sony" katta
1500|6971337240084|Batareyka "Sony" kichkina
35000|8338024037477|Bokal "Zepter" 1 dona
10000|9780201379204|Briket "Max Fire" o‘t oldirish uchun
22000|4780084300017|Briket ko‘mir "Brikket House" hidsiz 1,5 kg
28000|4780084300055|Briket ko‘mir "Brikket House" hidsiz 2 kg
42000|4780084300062|Briket ko‘mir "Brikket House" hidsiz 2,5 kg
17000|4780084300048|Briket ko‘mir "Brikket House" kabob uchun
10000|6953937186245|Chivin va pashsha spirali
100000|2100000051182|Choynak "Zepter"
45000|2100000051007|Choynak to‘plami "Zepter" 4+1
13000|4780048480021|Folga "Niso" 10 m
7000|4780048480250|Folga "Niso" plita uchun 50x60 cm
10000|2100000052547|Folga "Silver"
75000|2100000050222|Fujer "Zepter" 6 dona
7000|2100000052998|Gilam tozalagich cho‘tka "Unversal"
45000|6260412507243|Grafin "Zepter"
13000|4650056491077,4650056491091|Gubka "Divi-Dik" Classic
300|4607027800048|Gugurt "Fesko" 1 dona
300|4780039700015|Gugurt "Millennium Light" 1 dona
400|9|Gugurt 1 dona
2000|2100000052646|Ikki tomonlama skotch
3000|6925576290034|Izolenta
8000|4820035900184|Kalamushga qarshi vosita "Dolphin"
10000|2100000050321|Ko‘mir briketi "Max Fire" shashlik uchun
12000|4780115630175|Lampochka "Veral"
6000|6011000001014|Lampochka "Zinger"
13000|2100000050260|LED lampa "Navigate" 5 W
15000|2100000050307|LED lampa "Navigate" 9 W
1000|6920053500019|Lipuchka "Chameleon"
5000|4006428080668,2100000050925|Manikyur qaychisi "Zinger"
80000|6982556530184|Martini to‘plami "Zepter"
110000|6975380008820|Moxito to‘plami "Zepter"
6000|8445290149282|Mushuk ozuqasi "Felix" mol go‘shti
6000|8445290149527|Mushukcha ozuqasi "Felix"
18000|6935825998611|Oshxona qaychisi "Rizk"
15000|2100000051786|Ovqat suzgich "Rizk"
10000|4780123456781|O‘t oldirish suyuqligi "Magma"
13000|4780048480991|Pishiriq qog‘ozi "Niso"
15000|4780048480410|Pishiriq qog‘ozi "Niso" 6 m
32000|4607191690636|Poyabzal bo‘yog‘i "Gecko" qora
22000|4650056490377|Poyabzal gubkasi "Divi-Dik" dozatorli
8000|4607191691947|Poyabzal krem-bo‘yog‘i "Gecko" qora
4000|6907175200119|Poyabzal kremi "Aurora" qora
7000|6907175102253|Poyabzal kremi "Aurora" qora 68 g
8000|6952060270067|Poyabzal kremi "Renovator"
20000|4620089349812|Poyabzal kremi "Salton" jigarrang
5000|2100000052080|Qaychi
700|62|Qopqoq "Talamus" 1 dona
700|4780108120010|Qopqoq (Rossiya) 1 dona
1000|63|Qopqoq burama 1 dona
8000|6948166000295|Qo‘lqop "Super" malina L
7000|6973337960559|Rezina qo‘lqop "Garnet"
8000|2100000053032|Rezina qo‘lqop sariq
5000|57|Ro‘molcha
6000|6946714186170|Sichqonga qarshi yelim "Mouse Glue"
10000|6972590290243|Sim gubka "Garnet" 3 dona
1000|4780114310054|Sim gubka "Silver Star"
7000|2100000050628,2100000050888,2100000051199,4700069910191|Skotch "Unversal"
1500|2100000050567|Skotch "Unversal" 30 cm
5000|2100000050505|Sovun qutisi
15000|4780061460130|Strech plyonka "Eco"
6000|4780048480106|Strech plyonka "Niso" 300
7000|4780048480113|Strech plyonka "Niso" 500
70000|2100000050048|Strech plyonka katta (Xitoy)
5000|2100000052271|Super yelim
3000|2100000050895|Super yelim "Unversal"
3000|4700047016687|Super yelim "Xayan" universal
8000|6953937103587|Suyuqlik "Mosquitall" hidsiz (chivinga qarshi)
25000|2100000050581|Svetilnik "Unversal"
9000|6973390711242|Tasbeh "Jixin"
55000|2100000050871|Termos "Sport" Be Brave
8000|6593120359010|Tirnoq olgich "Unversal"
5000|2100000051861|Tozalash cho‘tkasi "Universal"
15000|2100000051779|Uxlovcha "Rizk"
15000|6976147256317|Venchik (ko‘pirtirgich) "Rizk"
30000|6921497880163|Yelim
8000|6932456872228|Yuvinish gubkasi "Sunday" 1 dona
`],
  ['Daftar va ruchkalar', `
10000|4780012871640|Akvarel "Alfa"
36000|6927291615673|Bloknot kalkulyatorli
3000|9789943707580|Daftar
1000|4780035370021|Daftar "Aloma"
1000|4780019550043|Daftar "Arena" 12 varaq
5000|4780052000123|Daftar "Banner" 5x5
6000|4780035370090|Daftar "Banner" 5x5 mm
4000|4780031001295|Daftar "BPS" 36 dona varaq
5000|4789671019622|Daftar "BPS" 36 varaq
4000|4780052000055|Daftar "Copybook" 48 varaq
10000|2019434999567|Daftar "Office" 96 varaq
4000|4780034400446|Daftar "Star" 36 varaq
5000|4780034400385|Daftar "Star" 96 varaq
3000|4784271079625|Daftar "Toshkent" 96 varaq
6000|9789943688179|Daftar "Zukko bolajon"
4000|4780086950029|Daftar 48 varaq
5000|4780086950036|Daftar 96 varaq
2000|107778|Husnixat daftari "Dolphin"
9000|2100000052073|Jurnal
12000|6940694888369|Kundalik "Diary" Notebook 36 varaq
3000|6970677920144|Marker
300|61|Oq qog‘oz (list) 1 dona
3000|4780138970012|Papka "Delo"
8000|4780038070201|Papka "Display Book" 20 varaq
4000|6976078342240|Plastilin "Super Clay" 12 rang
18000|6993414622361|Qalam "Marad" 12x12
25000|6981451412120|Rangli qalam "Color Pencils" 120 Jumbo
8000|8917235501474|Rangli qalam "Dolphin" 12+1
5000|2983|Rasm chizish albomi
1000|4780012870650,4780012870582,4780012873750|Ruchka "Alfa" 1 dona
2000|8029177001513,8904106873952|Ruchka "Linc" 1 dona
3000|8801748035123|Yelim "Dolphin" 8 g
`],
  ['O‘yinchoqlar va kinder tuxumlar', `
5000|4870202158801|"Yakar" Vil Pop
300000|2100000050178|Ayiqcha "Asal"
250000|2100000050208|Ayiqcha "Asalcha"
50000|2100000050239,2100000050246|Ayiqcha "Baby Ayiq"
200000|2100000050192|Ayiqcha "Bozor"
220000|2100000050185|Ayiqcha "Bubon"
12000|4780075520318|Kinder "Sevinch" Marvel Kids
20000|4780075520165|Kinder "Sevinch" ZooBa
5000|8281977698113|Kinder "Spider-Man"
7000|4780064300679|Kinder "Tuk-tuk"
20000|4780028040184|Kinder ko‘ptok
20000|2100000052431|Kinder o‘yinchoq katta
18000|2100000052424|Kinder o‘yinchoq kichik
30000|4780084710816|Lego "Toys Group" 45 dona
48000|4780084710779|Lego "Toys Group" 85 dona
50000|2100000052226|Lego 60
25000|2100000052936|Meykap to‘plami "Sevinch" (o‘yinchoq sumka)
70000|2100000052233|O‘g‘il bolalar uchun to‘plam (avtomat)
35000|6975674115999|O‘yinchoq "Barbi" Treyler
5000|4780075520370|O‘yinchoq "Fresh Toys"
6000|4780028040030|O‘yinchoq "Sevinch" Chiki Tella
20000|2100000053216|O‘yinchoq "Sevinch" Extreme Off-Road
10000|6545632456466|O‘yinchoq "Sevinch" fonus
20000|2100000053223|O‘yinchoq "Sevinch" kanot
12000|4780107560169|O‘yinchoq "Sevinch" Kiki Biki
30000|2100000053230|O‘yinchoq "Sevinch" Kobalt
45000|2100000053261|O‘yinchoq "Sevinch" mashina kran
20000|2100000053247|O‘yinchoq "Sevinch" mashina mini
28000|2100000053254|O‘yinchoq "Sevinch" mashina mix
28000|2100000052929|O‘yinchoq "Sevinch" mikrofon
15000|2100000052578|O‘yinchoq chiroq
25000|2100000052394|O‘yinchoq mashina "Gelik"
22000|2100000051960|O‘yinchoq mashina "Rolls-Royce"
35000|2100000052219|O‘yinchoq mashina 070
3000|6971049712121|O‘yinchoq mashincha
4000|6920280800036|O‘yinchoq pufakcha
10000|6796780340185|Plastilin "Jin Xi" 10 rang
35000|6969315261800|Qizlar uchun o‘yinchoq to‘plami
120000|2100000052240|Qizlar uchun to‘plam (kolyaska)
5000|4780063960010|Sehrli pufak 35 cm
60000|2100000052981|Shifokor to‘plami (o‘yinchoq sumka)
5000|4780020830035|Shokolad tuxum "Fanatik" 25+5 g
7000|4780014000017|Shokolad tuxum "Kiki" Choco Toys 20 g
16000|40084107|Shokolad tuxum "Kinder" Applaydu
16000|80741251|Shokolad tuxum "Kinder" Fiksiki
16000|80741244|Shokolad tuxum "Kinder" Natoons
16000|54088191|Shokolad tuxum "Kinder" Niespodzianka 20 g
12000|2100000051533|Slaym "Kukila"
15000|2100000051540,2100000051977|Slaym o‘yinchoq
6000|2100000052899|Smayl slaym
8000|6897125487977,6888888888880|Sovun pufagi "Bubble"
60000|4780107560091|Tuxum o‘yinchoq katta
4000|4780050930118,4780050930156|Tuxum-syurpriz "Sweet Egg" 1 dona
7000|6894537810027|Varrak
10000|2100000053100|Zar (narda uchun)
`],
  ['Paypoq, sochiq va kiyim', `
35000|2100000051618,2100000051625,2100000051632,2100000051649,2100000051694|Ayollar bosh kiyimi "Dior"
30000|2100000051830|Ayollar ichki kiyimi "Bella"
80000|2100000050703|Ko‘rpa "Unversal"
25000|2100000050383|Mayka erkaklar uchun oq
5000|4733564486886|Paypoq "Ahmad"
12000|4780981177774|Paypoq "Briz"
8000|6929000325590|Paypoq "Fashion"
11000|6935891119811|Paypoq "Kaniyabu"
8000|2100000053063|Paypoq "Limaxs"
7000|2100000051168|Paypoq "Mango"
5000|4707701230335|Paypoq "Mega"
20000|6972044985251|Paypoq "Sosoxana"
12000|4747589777720|Paypoq "Sosoxana" fetis
15000|6972044987934|Paypoq "Sosoxana" Qorbobo
5000|4789169733665|Paypoq "Tong" erkaklar uchun
6000|4758414596850,2100000051175|Paypoq "Trendy"
4500|2100000050680|Paypoq "Unversal" bolalar uchun
10000|2100000050666|Paypoq "Unversal" Next Gucci roza
7000|4780058490041|Paypoq "Vestal" 36-40
25000|2100000053414|Paypoq angorka
15000|2100000053407|Paypoq biznesmen
6000|2100000053070|Paypoq katta Qorbobo
120000|2100000050369,2100000050376,2100000050659|Prostina (choyshab)
15000|2100000050420,2100000051687|Sochiq
30000|2100000050673|Sochiq "Unversal"
85000|2100000052035|Sochiq "Unversal" katta 2 dona
25000|2100000050390|Yostiq
`],
  ['Sovg‘a va bayram', `
15000|2100000052974|Qorbobo tayoqchasi
9000|2100000052288|Raqamli shapka
5000|6682838968727,6682838966655|Shamcha "Unversal"
5000|2100000050475|Shar "Balloon"
500|8021886090918|Shar "Home Premium" 1 dona
1000|52|Shar 1 dona
10000|6920220609088|Shar lentalari
50000|4680021889776|Shirinlik to‘plami "Yashkino"
175000|8000500449813|Shokolad to‘plami "Kinder" Nutella Socks
15000|8969620226325|Sovg‘a paketi "Roza"
12000|6599178352119,6599178327124,2100000052523|Sovg‘a paketi "Unversal"
3000|2100000051915|Sovg‘a paketi katta
25000|2100000053278|Sovg‘a to‘plami (25 000 so‘mlik)
35000|2100000053285|Sovg‘a to‘plami (35 000 so‘mlik)
5000|6976767130134|Yangi yil salfetkasi 15 dona
10000|6972528395316,6972528395187,6972528395026|Yangi yil sovg‘a paketi
9000|6972528395439|Yangi yil sovg‘a paketi 3D o‘rtacha
11000|2100000052622|Yangi yil sovg‘a qopi
12000|6972528395064|Yangi yil sovg‘a qutisi
20000|2100000053360|Yangi yil sovg‘asi (20 000 so‘mlik)
35000|2100000053308|Yangi yil sovg‘asi (35 000 so‘mlik)
360000|2100000053452|Yangi yil sovg‘asi (360 000 so‘mlik)
40000|2100000053315|Yangi yil sovg‘asi (40 000 so‘mlik)
400000|2100000053475|Yangi yil sovg‘asi (400 000 so‘mlik)
45000|2100000053339|Yangi yil sovg‘asi (45 000 so‘mlik)
50000|2100000053384|Yangi yil sovg‘asi (50 000 so‘mlik)
500000|2100000053476|Yangi yil sovg‘asi (500 000 so‘mlik)
55000|2100000053377|Yangi yil sovg‘asi (55 000 so‘mlik)
565000|2100000053438|Yangi yil sovg‘asi (565 000 so‘mlik)
610000|2100000053445|Yangi yil sovg‘asi (610 000 so‘mlik)
70000|2100000053322|Yangi yil sovg‘asi (70 000 so‘mlik)
85000|2100000053346|Yangi yil sovg‘asi (85 000 so‘mlik)
95000|2100000053353|Yangi yil sovg‘asi (95 000 so‘mlik)
20000|2100000053131|Yulduzchali shamcha oq
15000|2100000053124|Yulduzchali shamcha qora
`],
];

type Dish = { name: string; priceSom: number; barcodes: string[] };

function parse(lines: string): Dish[] {
  return lines.trim().split('\n').map(line => {
    const [price, bars, name] = line.split('|');
    const priceSom = Number(price);
    if (!name || name.length < 2 || name.length > 100 || !Number.isInteger(priceSom) || priceSom <= 0) throw new Error(`bad line: ${line}`);
    return { name, priceSom, barcodes: (bars ?? '').split(',') };
  });
}

async function main(): Promise<void> {
  const menu = MENU.map(([category, lines]) => ({ category, dishes: parse(lines) }));
  const seen = new Set<string>();
  for (const d of menu.flatMap(g => g.dishes)) {
    if (seen.has(d.name.toLowerCase())) throw new Error(`duplicate name in MENU: ${d.name}`);
    seen.add(d.name.toLowerCase());
  }

  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, name: true, isActive: true, isPaused: true } });
  if (!r) { log(`no restaurant with slug "${SLUG}": nothing written`); return; }
  log(`${r.name}: active=${r.isActive} paused=${r.isPaused}`);

  await db.$transaction(async tx => {
    const cats = new Map((await tx.category.findMany({ where: { restaurantId: r.id }, select: { id: true, name: true } })).map(c => [c.name.toLowerCase(), c.id]));
    const have = new Set((await tx.product.findMany({ where: { restaurantId: r.id, archivedAt: null }, select: { name: true } })).map(p => p.name.toLowerCase()));
    let position = ((await tx.category.aggregate({ where: { restaurantId: r.id }, _max: { position: true } }))._max.position ?? -1) + 1;
    let newGroups = 0; let made = 0; let kept = 0;
    for (const { category, dishes } of menu) {
      const fresh = dishes.filter(d => !have.has(d.name.toLowerCase()));
      kept += dishes.length - fresh.length;
      made += fresh.length;
      let categoryId = cats.get(category.toLowerCase());
      log(`${categoryId ? '=' : '+'} ${category}: ${fresh.length} new, ${dishes.length - fresh.length} already there`);
      if (LIST) for (const d of fresh) log(`     ${d.name} — ${d.priceSom}`);
      if (!categoryId) {
        newGroups++;
        if (APPLY) categoryId = (await tx.category.create({ data: { restaurantId: r.id, name: category, position }, select: { id: true } })).id;
        position++;
      }
      if (!APPLY || !categoryId || fresh.length === 0) continue;
      const cid = categoryId;
      const rows = await tx.product.createManyAndReturn({ data: fresh.map(d => ({ restaurantId: r.id, categoryId: cid, name: d.name, priceSom: d.priceSom })), select: { id: true, name: true } });
      const byName = new Map(fresh.map(d => [d.name, d]));
      await tx.catalogEvent.createMany({ data: rows.map(p => {
        const d = byName.get(p.name)!;
        return { restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_CREATED', actorSessionId: ACTOR, after: { name: d.name, priceSom: d.priceSom, barcodes: d.barcodes } };
      }) });
    }
    log(`${r.name}: ${newGroups} new groups, ${made} new dishes, ${kept} already there (kept)`);
    if (APPLY && (made > 0 || newGroups > 0)) {
      await tx.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'MENU_IMPORT', targetType: 'Restaurant', targetId: r.id, details: { source: '2912.xlsx', groups: newGroups, dishes: made, kept } } });
    }
  }, { timeout: 120_000, maxWait: 10_000 });
  if (!APPLY) console.log('Nothing written. Add --apply to write.');
}

main().catch(e => { console.error('[FAILED]', e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
