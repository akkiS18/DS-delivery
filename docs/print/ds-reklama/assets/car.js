// Passenger car in DS colours (vector, side view, facing right), parked like a showroom car: no driver.
// viewBox 0 0 600 260, the tyres stand on y 256. c: body colours, stripe, line, logo (doors; no roof box, so it does not look like a taxi).
function carSVG(c) {
  c = { top: '#FFFFFF', mid: '#F1F6F3', low: '#CFDCD6', stripe: '#FFC72C', line: '#07805A', logo: 'assets/logo-color.png', ...c };
  const BODY = 'M34 214Q18 214 18 198V158Q18 138 40 134L150 120Q166 118 178 104L208 70Q220 56 240 55H326Q350 55 366 70L404 112L520 126Q566 132 580 156Q590 174 588 198Q588 214 572 214Z';
  const wheel = (x) => `<path d="M${x - 56} 214A56 56 0 0 1 ${x + 56} 214Z" fill="#163A2E"/>
    <circle cx="${x}" cy="212" r="44" fill="#1E2430"/><circle cx="${x}" cy="212" r="29" fill="#E9EDF2"/>
    <g stroke="#AEB7C4" stroke-width="7" stroke-linecap="round">${[0, 72, 144, 216, 288].map((a) => `<path d="M${x} 212L${x + 22 * Math.cos(a * Math.PI / 180)} ${212 + 22 * Math.sin(a * Math.PI / 180)}"/>`).join('')}</g>
    <circle cx="${x}" cy="212" r="8" fill="#5B6573"/>`;
  return `<svg viewBox="0 0 600 260" style="width:100%;height:100%;display:block;overflow:visible">
  <defs>
    <linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.top}"/><stop offset=".6" stop-color="${c.mid}"/><stop offset="1" stop-color="${c.low}"/></linearGradient>
    <linearGradient id="carGlass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#244457"/><stop offset="1" stop-color="#4E7C95"/></linearGradient>
    <clipPath id="carClip"><path d="${BODY}"/></clipPath>
  </defs>
  <ellipse cx="303" cy="254" rx="282" ry="8" fill="#000" opacity=".28"/>
  <!-- body -->
  <path d="${BODY}" fill="url(#carBody)"/>
  <g clip-path="url(#carClip)">
    <rect x="0" y="170" width="600" height="14" fill="${c.stripe}"/>
    <rect x="0" y="184" width="600" height="4" fill="${c.line}"/>
  </g>
  <!-- windows -->
  <path d="M182 110L212 74Q220 66 234 66H284V110Z" fill="url(#carGlass)"/>
  <path d="M296 66H328Q344 66 356 78L392 110H296Z" fill="url(#carGlass)"/>
  <path d="M232 66H252L220 110H200Z M312 66H324L294 106V88Z" fill="#fff" opacity=".28"/>
  <!-- doors, handles, mirror -->
  <path d="M290 112V200M178 112Q174 160 182 200M412 118Q402 160 410 200" fill="none" stroke="#B7C6BF" stroke-width="3"/>
  <rect x="252" y="120" width="24" height="6" rx="3" fill="#9FB0A9"/><rect x="368" y="122" width="24" height="6" rx="3" fill="#9FB0A9"/>
  <path d="M394 104L414 98Q422 106 416 116L398 116Z" fill="${c.top}" stroke="#B7C6BF" stroke-width="3"/>
  <!-- logo on the doors -->
  <image href="${c.logo}" x="214" y="128" width="160" height="40" preserveAspectRatio="xMidYMid meet"/>
  <!-- lamps, bumpers -->
  <path d="M546 140Q572 145 580 164L550 162Z" fill="#FFF3B0" stroke="#D9B200" stroke-width="3"/>
  <rect x="566" y="190" width="24" height="14" rx="6" fill="#2C3E50"/>
  <path d="M20 146L46 140L44 160L20 162Z" fill="#E5484D"/>
  <rect x="16" y="190" width="22" height="14" rx="6" fill="#2C3E50"/>
  ${wheel(142)}${wheel(470)}
  </svg>`;
}
