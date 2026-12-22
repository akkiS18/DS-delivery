export type HeaderSeason = 'winter' | 'default';

/** Winter mode runs during December (11), January (0), and February (1). */
export function isWinterSeason(now: Date = new Date()): boolean {
  const month = now.getMonth();
  return month === 11 || month === 0 || month === 1;
}

const SNOWFLAKE_AXES = [0, 60, 120] as const;

function Snowflake({ transform }: { transform: string }) {
  return (
    <g transform={transform} fill="none" stroke="#dff4ff" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
      {SNOWFLAKE_AXES.map(deg => (
        <g key={deg} transform={deg ? `rotate(${deg})` : undefined}>
          <line x1="0" y1="-10.5" x2="0" y2="10.5" />
          <path d="M-3 -6 L0 -8.8 L3 -6" />
          <path d="M-3 6 L0 8.8 L3 6" />
        </g>
      ))}
      <circle cx="0" cy="0" r="1.5" fill="#dff4ff" stroke="none" />
    </g>
  );
}

/**
 * Faint seasonal background pattern behind green screen headers (Home, Profile, Support, ReservationTicket).
 * `id` must be unique per screen. Defaults to crystalline snowflakes in winter and cotton bolls otherwise.
 */
export function CottonPattern({ id, season }: { id: string; season?: HeaderSeason }) {
  const mode: HeaderSeason = season ?? (isWinterSeason() ? 'winter' : 'default');

  return (
    <svg className="home-head-pattern" data-season={mode} aria-hidden width="100%" height="100%" focusable={false}>
      <defs>
        <pattern id={id} width="64" height="64" patternUnits="userSpaceOnUse">
          {mode === 'winter' ? (
            <g>
              <Snowflake transform="translate(17 17) rotate(12)" />
              <Snowflake transform="translate(49 49) scale(0.86) rotate(28)" />
              <circle cx="49" cy="17" r="1.3" fill="#dff4ff" />
              <circle cx="17" cy="49" r="1.3" fill="#dff4ff" />
            </g>
          ) : (
            <g fill="#b8e8cf">
              <circle cx="13" cy="13" r="4.5" /><circle cx="21" cy="13" r="4.5" /><circle cx="17" cy="8" r="4.5" /><circle cx="17" cy="17" r="4.5" />
              <path d="M17 21l-4.5 7h9z" />
              <circle cx="45" cy="45" r="4.5" /><circle cx="53" cy="45" r="4.5" /><circle cx="49" cy="40" r="4.5" /><circle cx="49" cy="49" r="4.5" />
              <path d="M49 53l-4.5 7h9z" />
            </g>
          )}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} opacity={mode === 'winter' ? '0.18' : '0.13'} />
    </svg>
  );
}
