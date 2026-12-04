// Courier on a delivery scooter (vector, same drawing as round-asl-market.html). c: m main, d dark, l light, k line colour; boxLogo = picture on the box (default: DS logo).
function scooterSVG(c) {
  c = { m: '#D60A1C', d: '#AE0716', l: '#F23A4C', k: '#7D0410', ...c };
  return `<svg viewBox="0 0 640 490" style="width:100%;height:100%;display:block;overflow:visible">
    <!-- speed -->
    <g stroke="${c.m}" stroke-width="9" stroke-linecap="round"><path d="M34 300H74"/><path d="M20 338H66" stroke-opacity=".65"/><path d="M44 376H92" stroke-opacity=".45"/></g>
    <!-- wheels -->
    <g id="w1"><circle cx="186" cy="402" r="62" fill="#1E2430"/><circle cx="186" cy="402" r="36" fill="#E9EDF2"/><circle cx="186" cy="402" r="25" fill="#AEB7C4"/><circle cx="186" cy="402" r="9" fill="#1E2430"/></g>
    <circle cx="526" cy="402" r="62" fill="#1E2430"/><circle cx="526" cy="402" r="36" fill="#E9EDF2"/><circle cx="526" cy="402" r="25" fill="#AEB7C4"/><circle cx="526" cy="402" r="9" fill="#1E2430"/>
    <!-- fork -->
    <path d="M526 402L476 232" stroke="#4A5362" stroke-width="18" stroke-linecap="round"/>
    <!-- far leg -->
    <path d="M318 290Q400 292 418 310L424 384" fill="none" stroke="#17223A" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>
    <!-- body -->
    <path d="M92 330Q88 286 132 282H338Q356 284 360 306Q366 352 398 372H452Q462 372 458 358L432 236Q430 222 444 218H466Q480 218 484 232L512 338Q516 352 504 366L476 404Q468 416 452 416H262Q256 338 186 336Q128 336 112 372Q96 360 92 330Z" fill="${c.m}"/>
    <path d="M92 330Q90 306 104 292Q230 300 338 340Q356 384 398 396H482L476 404Q468 416 452 416H262Q256 338 186 336Q128 336 112 372Q96 360 92 330Z" fill="${c.d}"/>
    <path d="M444 218H466Q480 218 484 232L512 338Q516 352 504 366L494 378Q500 360 494 340L462 228Q458 218 444 218Z" fill="${c.l}"/>
    <path d="M262 416Q256 338 186 336" fill="none" stroke="${c.k}" stroke-width="5"/>
    <!-- exhaust -->
    <path d="M96 420L150 432H262" fill="none" stroke="#8B95A3" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>
    <!-- front fender -->
    <path d="M456 400Q462 326 530 324Q584 326 596 376Q566 350 528 352Q486 356 476 402Z" fill="${c.m}"/>
    <!-- lamp -->
    <ellipse cx="494" cy="252" rx="20" ry="25" fill="#fff" stroke="${c.d}" stroke-width="6"/>
    <path d="M512 246L600 222V296L512 264Z" fill="#FFE27A" opacity=".55"/>
    <!-- seat -->
    <path d="M196 262H336Q360 264 354 286H190Q176 270 196 262Z" fill="#1E2430"/>
    <!-- delivery box -->
    <path d="M60 262H236V282H60Z" fill="#4A5362"/>
    <rect x="34" y="70" width="218" height="196" rx="18" fill="#fff" stroke="${c.d}" stroke-width="7"/>
    <path d="M34 112V88Q34 70 52 70H234Q252 70 252 88V112Z" fill="${c.m}" stroke="${c.d}" stroke-width="7" stroke-linejoin="round"/>
    <rect x="126" y="58" width="36" height="16" rx="6" fill="${c.d}"/>
    ${c.boxLogo ? `<image href="${c.boxLogo}" x="46" y="128" width="194" height="71"/><image href="assets/logo-color.png" x="98" y="212" width="92" height="42"/>` : `<image href="assets/logo-color.png" x="62" y="140" width="162" height="100"/>`}
    <!-- courier: near leg, torso, arm, head -->
    <path d="M304 270Q392 262 420 300L410 378" fill="none" stroke="#24345A" stroke-width="52" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M386 372H428Q462 374 464 396H386Z" fill="#fff" stroke="#AEB7C4" stroke-width="4"/>
    <path d="M270 292Q256 208 290 160Q314 130 352 138Q384 148 378 190L358 292Q312 306 270 292Z" fill="${c.m}"/>
    <path d="M270 292Q256 208 290 160Q300 147 314 141Q286 196 300 298Q284 297 270 292Z" fill="${c.d}"/>
    <path d="M338 178Q356 246 398 246L466 212" fill="none" stroke="${c.k}" stroke-width="48" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M338 178Q356 246 398 246L466 212" fill="none" stroke="${c.m}" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M424 233L442 224" stroke="#fff" stroke-width="40"/>
    <circle cx="470" cy="210" r="22" fill="#1E2430"/>
    <path d="M446 196L486 206" stroke="#1E2430" stroke-width="13" stroke-linecap="round"/>
    <path d="M470 196L486 156" stroke="#4A5362" stroke-width="6" stroke-linecap="round"/><ellipse cx="490" cy="148" rx="17" ry="13" fill="#4A5362"/>
    <!-- neck + face + helmet -->
    <path d="M332 112H372V152Q350 164 332 148Z" fill="#E7AE86"/>
    <path d="M342 62H408Q420 84 412 106Q406 130 380 132Q350 132 342 110Z" fill="#F4C29C"/>
    <path d="M384 114Q394 121 403 114" fill="none" stroke="#8C4A2B" stroke-width="5" stroke-linecap="round"/>
    <circle cx="396" cy="96" r="5.2" fill="#2A1A12"/>
    <path d="M298 96Q292 24 358 18Q418 16 424 72Q424 80 414 80H368Q354 82 354 98V118Q348 128 330 126Q302 124 298 96Z" fill="#fff" stroke="${c.d}" stroke-width="7" stroke-linejoin="round"/>
    <path d="M316 48Q336 22 372 22Q392 24 404 36Q352 34 304 74Q306 60 316 48Z" fill="${c.m}"/>
    <path d="M414 78Q440 78 446 64Q436 56 420 58Z" fill="${c.d}"/>
  </svg>`;
}
const OS_ICONS = {
  android: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.5C3.4 13 5.6 10.2 8.2 8.9L6.5 6C6.2 5.4 7 4.9 7.4 5.5L9.2 8.5C11 7.8 13 7.8 14.8 8.5L16.6 5.5C17 4.9 17.8 5.4 17.5 6L15.8 8.9C18.4 10.2 20.6 13 21 17.5Z"/><circle cx="8.2" cy="13.8" r="1.05" fill="var(--eye, #C80A1A)"/><circle cx="15.8" cy="13.8" r="1.05" fill="var(--eye, #C80A1A)"/></svg>`,
  apple: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>`,
};
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.dsdelivery.customer';
const BOT_URL = 'https://t.me/ds_dostavka_bot';
// The two ways to order on a small card: Android -> Play Market, iPhone -> the bot (botUrl may open one place straight away).
// Level Q, not H: fewer, bigger squares on a 20 mm code; the icon covers about 4 %.
function twoWays(botUrl) {
  const way = (icon, os, url, logo, name) => `<div class="way"><div class="os">${OS_ICONS[icon]}${os}</div><div class="box"><div data-qr="${url}" data-logo="${logo}" data-logo-square data-level="Q"></div></div><div class="nm">${name}</div></div>`;
  return way('android', 'Android', PLAY_URL, 'assets/qr-play.svg', 'DS Delivery') + way('apple', 'iPhone', botUrl, 'assets/qr-telegram.svg', '@ds_dostavka_bot');
}
